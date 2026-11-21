/**
 * Sending domains, mail that leaves as the BUSINESS, not as us.
 *
 * The back half of "stop being the glue": a broker who sends a client an offering
 * memorandum from example.dev has gained nothing. He needs it to arrive from
 * sam@tarrowrealty.example. So each business verifies its own domain with Resend, adds
 * three DNS rows at its registrar, and from then on everything the crew sends goes
 * out as them.
 *
 * Safety posture:
 *  - Sending as a domain is only allowed once the PROVIDER says it is verified. We
 *    never take the owner's word for it, because a forged From is a deliverability
 *    and trust catastrophe that outlives the feature.
 *  - Unverified or absent domain silently falls back to the platform sender, so
 *    nothing that works today breaks.
 *  - The owner's mailbox is untouched. This is domain authentication (SPF/DKIM),
 *    not access to their email.
 */
import { withBusinessScope } from "./tenant";
import { optionalRead, backgroundWriteFailed } from "./notRead";
import { ENV } from "./_core/env";
import { getPendingSendingDomains, getSendingDomainForBusiness, insertActivityLog, insertFeedItem, upsertSendingDomain } from "./db";

export type DnsRecord = { type: string; name: string; value: string; ttl?: string; priority?: number };

export type DomainStatus = "pending" | "verified" | "failed";

const API = "https://api.resend.com/domains";

/** A domain, as an owner might type it: "https://Tarrow Realty .com/" → null. */
export function normalizeDomain(raw: string): string | null {
  if (!raw) return null;
  let d = raw.trim().toLowerCase();
  // parse-only: URL scheme and www
  d = d.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].split("?")[0].trim();
  // parse-only: a domain has no space
  if (!d || d.includes(" ")) return null;
  // Two-plus labels, letters/digits/hyphens, a real-looking TLD.
  // parse-only: domain name syntax
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(d)) return null;
  return d;
}

/** Resend reports per-record status; the domain is only usable when it says verified. */
export function mapStatus(providerStatus: unknown): DomainStatus {
  const s = String(providerStatus ?? "").toLowerCase();
  if (s === "verified") return "verified";
  if (s === "failed" || s === "temporary_failure") return "failed";
  return "pending";
}

export function parseRecords(raw: unknown): DnsRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r: any) => r && typeof r.type === "string" && typeof r.name === "string")
    .map((r: any) => ({
      type: String(r.type).toUpperCase(),
      name: String(r.name),
      value: String(r.value ?? ""),
      ttl: r.ttl ? String(r.ttl) : undefined,
      priority: typeof r.priority === "number" ? r.priority : undefined,
    }));
}

type Fetcher = typeof fetch;

async function call(path: string, init: RequestInit, fetchImpl: Fetcher): Promise<any> {
  if (!ENV.resendApiKey) throw new Error("Email provider not configured.");
  const res = await fetchImpl(`${API}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${ENV.resendApiKey}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  // A success that cannot be read is a failure; an error body that is not JSON still reports the status below.
  const data = await res.json().catch((e) => { if (res.ok) throw e; return optionalRead("the email provider's error body", e); });
  if (!res.ok) {
    throw new Error((data as any)?.message || (data as any)?.name || `Email provider error (${res.status})`);
  }
  return data;
}

/** Register the domain and return the DNS rows the owner must add. */
export async function createDomain(
  domain: string,
  fetchImpl: Fetcher = fetch,
): Promise<{ providerId: string; status: DomainStatus; records: DnsRecord[] }> {
  const data = await call("", { method: "POST", body: JSON.stringify({ name: domain }) }, fetchImpl);
  return {
    providerId: String(data?.id ?? ""),
    status: mapStatus(data?.status),
    records: parseRecords(data?.records),
  };
}

/** Ask the provider to re-check DNS, then report where it stands. */
export async function verifyDomain(
  providerId: string,
  fetchImpl: Fetcher = fetch,
): Promise<{ status: DomainStatus; records: DnsRecord[] }> {
  await call(`/${providerId}/verify`, { method: "POST" }, fetchImpl).catch((e) => optionalRead("the domain re-check request (its status is read next)", e));
  const data = await call(`/${providerId}`, { method: "GET" }, fetchImpl);
  return { status: mapStatus(data?.status), records: parseRecords(data?.records) };
}

// ─── Who the mail goes out as ───────────────────────────────────────────────────

export type Sender = { fromEmail: string; fromName?: string; replyTo?: string; usingOwnDomain: boolean };

/**
 * The sender for a business: its own verified address when it has one, otherwise the
 * platform address. Callers never decide this, they pass a businessId and take what
 * they are given, which is how an unverified domain can never leak into a From line.
 */
export async function senderFor(
  businessId: number,
  defaultName?: string | null,
): Promise<Sender> {
  const platform: Sender = {
    fromEmail: ENV.resendFromEmail,
    fromName: defaultName ?? undefined,
    usingOwnDomain: false,
  };
  try {
    const row = await getSendingDomainForBusiness(businessId);
    if (!row || row.status !== "verified" || !row.fromEmail) return platform;
    // Belt and brace: the address must actually live on the verified domain.
    const at = row.fromEmail.split("@")[1]?.toLowerCase();
    if (!at || at !== row.domain.toLowerCase()) return platform;
    return {
      fromEmail: row.fromEmail,
      fromName: row.fromName ?? defaultName ?? undefined,
      replyTo: row.fromEmail,
      usingOwnDomain: true,
    };
  } catch {
    return platform;
  }
}

// ─── The automatic check ─────────────────────────────────────────────────────────

/** How often a pending domain is re-checked, and for how long before we stop. */
export const DOMAIN_CHECK_EVERY_MS = 15 * 60_000;
export const DOMAIN_CHECK_FOR_DAYS = 14;

export function domainCheckDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // parse-only: an env flag value
  return /^(1|true|yes|on)$/i.test((env.DOMAIN_CHECK_DISABLED ?? "").trim());
}

type PendingRow = { id: number; status: string; providerId: string | null; lastCheckedAt: Date | null; createdAt: Date };

/**
 * Which pending domains to ask the provider about now. Pure, so the spacing rule is
 * testable: every 15 minutes, for two weeks after the domain was added. After that the
 * owner presses Check themselves, a domain nobody set up in a fortnight is not one we
 * should keep billing calls against for ever.
 */
export function domainsDueForCheck<T extends PendingRow>(rows: T[], now = Date.now()): T[] {
  return rows.filter((r) => {
    if (r.status !== "pending" || !r.providerId) return false;
    if (now - new Date(r.createdAt).getTime() > DOMAIN_CHECK_FOR_DAYS * 86_400_000) return false;
    const last = r.lastCheckedAt ? new Date(r.lastCheckedAt).getTime() : 0;
    return now - last >= DOMAIN_CHECK_EVERY_MS;
  });
}

/**
 * Re-check every pending domain the owner is still waiting on, and tell them the moment
 * it verifies. Before this the only check was the Check button, so an owner who added the
 * records and walked away never found out it had worked.
 */
export async function checkPendingDomains(now = Date.now()): Promise<number> {
  if (domainCheckDisabled()) return 0;
  const due = domainsDueForCheck(await getPendingSendingDomains(), now);
  let verified = 0;
  for (const row of due) await withBusinessScope(row.businessId, async () => {
    let result: { status: DomainStatus; records: DnsRecord[] };
    try {
      result = await verifyDomain(row.providerId!);
    } catch (e: any) {
      console.error(`[sendingDomain] check failed for ${row.domain}:`, e?.message);
      return;
    }
    await upsertSendingDomain({
      businessId: row.businessId, domain: row.domain, providerId: row.providerId,
      status: result.status, fromEmail: row.fromEmail, fromName: row.fromName,
      records: result.records.length ? result.records : (row.records as never),
      lastCheckedAt: new Date(now),
      verifiedAt: result.status === "verified" ? (row.verifiedAt ?? new Date(now)) : null,
    } as never).catch((e: any) => console.error(`[sendingDomain] save failed for ${row.domain}:`, e?.message));
    if (result.status !== "verified") return;
    verified++;
    await insertFeedItem({
      businessId: row.businessId, feedType: "task_update", agentType: "system",
      content: `✅ ${row.domain} is verified. Everything the crew sends now goes out as ${row.fromEmail ?? row.domain}, campaigns, review requests, reminders, all of it.`,
      metadata: { link: "/settings#sending", cta: "See sending" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    await insertActivityLog({
      businessId: row.businessId, actorType: "system", action: "sending_domain_verified",
      details: `${row.domain} verified by the provider; sending as ${row.fromEmail ?? row.domain}`,
    } as never).catch((e) => backgroundWriteFailed("the activity log line (sending_domain_verified)", e));
    console.log(`[sendingDomain] ${row.domain} verified for business #${row.businessId}`);
  });
  return verified;
}
