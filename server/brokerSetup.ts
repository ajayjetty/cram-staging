/**
 * ONBOARDING IN ONE SITTING (R3, the owner 11-04 from the investor deck; desk-feed/handoff/onboarding-r3-brief.md). A new broker sets up
 * five things in order: reports, forms, contacts, the business profile, email and social. Each step is read here by code from his own
 * records, no model call: whether it is done, what was saved (counts and a few of his own named examples) and what is not on file. The
 * steps themselves run on the paths that exist (the one upload, the forms library, the contact import, the profile, the connections);
 * nothing is imported or written here, and connecting is only connecting (rule 6).
 */
import type { RecordKind } from "./records/types";

export type SetupStep = {
  key: "reports" | "forms" | "contacts" | "profile" | "connect";
  title: string;
  done: boolean;
  /** What is on file, figures first ("1,394 spaces"). */ counts: string[];
  /** A few of his own, by name. */ examples: string[];
  /** What is not on file yet, to ask for. */ missing: string[];
};

const n = (x: number, one: string, many: string) => `${x.toLocaleString("en-US")} ${x === 1 ? one : many}`;

/** How many records of a kind he has, and the names of the newest few: a typed count and a typed read. */
async function onFile(businessId: number, kind: string, kinds: RecordKind[], tz: string, sortBy = "createdAt"): Promise<{ count: number; names: string[] }> {
  if (!kinds.some((k) => k.kind === kind && k.query)) return { count: 0, names: [] };
  const { execQueryRecordsTyped } = await import("./records/queryRecords");
  const c = await execQueryRecordsTyped(businessId, { kind, aggregate: { measure: "count" }, includeClosed: true }, kinds, tz);
  const count = "groups" in c ? c.total : 0;
  if (!count) return { count, names: [] };
  const r = await execQueryRecordsTyped(businessId, { kind, sort: [{ field: sortBy, dir: "desc" }], limit: 3 }, kinds, tz);
  return { count, names: "rows" in r ? r.rows.map((x) => String(x.label ?? "").trim()).filter(Boolean) : [] };
}

export async function brokerSetup(businessId: number, kinds: RecordKind[], tz: string): Promise<{ steps: SetupStep[]; now: SetupStep["key"] | null }> {
  const [uploads, spaces, forms, contacts] = await Promise.all([
    onFile(businessId, "upload", kinds, tz), onFile(businessId, "market_listing", kinds, tz, "firstSeenAt"),
    onFile(businessId, "template", kinds, tz), onFile(businessId, "contact", kinds, tz),
  ]);
  const { getBusinessById } = await import("./db");
  const biz = (await getBusinessById(businessId)) as { name?: string | null; phone?: string | null; email?: string | null; address?: string | null; website?: string | null } | null;
  const profileFields: Array<[string, string | null | undefined]> = [["name", biz?.name], ["phone", biz?.phone], ["email", biz?.email], ["address", biz?.address], ["website", biz?.website]];
  const { connectionsFor } = await import("./connections");
  const conns = await connectionsFor(businessId);
  const connected = conns.filter((c) => c.state === "connected" || c.state === "some");
  const steps: SetupStep[] = [
    { key: "reports", title: "Upload your reports", done: uploads.count > 0,
      counts: uploads.count ? [n(uploads.count, "report", "reports"), n(spaces.count, "space read", "spaces read")] : [], examples: spaces.names,
      missing: uploads.count ? [] : ["your listing or availability reports"] },
    { key: "forms", title: "Add your forms", done: forms.count > 0,
      counts: forms.count ? [n(forms.count, "form", "forms")] : [], examples: forms.names,
      missing: forms.count ? [] : ["your letter, lease and form templates"] },
    { key: "contacts", title: "Bring in your contacts", done: contacts.count > 0,
      counts: contacts.count ? [n(contacts.count, "contact", "contacts")] : [], examples: contacts.names,
      missing: contacts.count ? [] : ["your contacts, as a spreadsheet with a name column"] },
    { key: "profile", title: "Your business profile", done: profileFields.slice(0, 4).every(([, v]) => !!String(v ?? "").trim()),
      counts: profileFields.filter(([, v]) => !!String(v ?? "").trim()).map(([k, v]) => `${k.charAt(0).toUpperCase()}${k.slice(1)}: ${String(v).trim()}`), examples: [],
      missing: profileFields.filter(([, v]) => !String(v ?? "").trim()).map(([k]) => `your ${k}`) },
    { key: "connect", title: "Connect email and social", done: connected.length > 0,
      counts: connected.map((c) => `${c.label}: ${c.detail}`), examples: [],
      missing: connected.length ? [] : ["your email, so replies and sends go through it"] },
  ];
  return { steps, now: steps.find((s) => !s.done)?.key ?? null };
}
