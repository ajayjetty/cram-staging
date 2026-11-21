/**
 * EMAIL IN (customer support push 3; New features 29 and 36;
 * Next Phase - Planning Phase/PLAN-customer-support.md).
 *
 * The owner's decision (09-28): each account gets its own forwarding address, picked up
 * internally. The owner forwards the business's customer inbox to it; a customer's email
 * becomes a conversation in Customer chats, Sam answers it by email from what the business
 * knows, and anything that commits the owner waits for them, exactly as on the website.
 *
 * THE ADDRESS names the account and proves it: `<name>.<id>.<sig>@<INBOUND_EMAIL_DOMAIN>`,
 * where sig is an HMAC of the id under the server's JWT secret. The account is found from
 * the address the mail was sent TO, never from who sent it (a sender can be faked), and a
 * guessed id without its sig reaches nobody. No table, no migration. Rotating JWT_SECRET
 * changes every address, so the owners would have to forward again.
 *
 * THE WIRE: Resend receives the mail (an MX record on INBOUND_EMAIL_DOMAIN) and posts an
 * `email.received` webhook, signed with Svix, carrying only metadata; the body is fetched
 * from Resend's API. Either setting unset: the route rejects everything and no address is
 * shown, so nothing is promised before the owner has done the DNS.
 *
 * WHAT IS NEVER ANSWERED: mail marked automatic (RFC 3834 Auto-Submitted, Precedence bulk,
 * mailing lists), no-reply senders, mail that fails DMARC, mail from the owner's own
 * addresses (kept for New feature 29's import, not built), and mail from our own domain.
 * These are header and address checks, not a reading of what the email says. Sam answers at
 * most three times an hour in one conversation, so two robots can never talk forever.
 *
 * HIS REPORTS ADDRESS (plan item d, the owner's order 10-24: "email-in first"): a second address of the account,
 * `<name>.reports.<id>.<sig>@<INBOUND_EMAIL_DOMAIN>`, its sig an HMAC of `reports:<id>`, so neither address opens the other.
 * Mail to it is never answered and never a conversation: each attachment it carries is added to his files as an upload of
 * his own (business.addDocument, uploadedVia email), and from there it goes the way every upload goes (Claude names it in the
 * background; a report or a flyer is read, overnight when he set that). Taken only from his own address, his business's, or a
 * team member's on file, and only when the mail passes DMARC (a From can be faked); anything else is not read, and he is told on
 * his phone who sent it. Address and header checks only; nothing reads what the email says.
 */
import { withBusinessScope } from "./tenant";
import crypto from "crypto";
import express, { type Express, type Request, type Response } from "express";
import { ENV } from "./_core/env";
import { invokeLLM } from "./_core/llm";
import { getBusinessById, getUserById } from "./db";
import { liveOffers } from "./offers";
import { getLivePage } from "./livePage";
import { addMessage, conversationFor, messagesOf, noteContact, promptTail, setStatus, whoOf } from "./customerChats";
import { sendPush } from "./push";
import { verifySvixSignature } from "./resendWebhook";
import { buildSamEmailPrompt, parseSamReply, samRateAllow, SAM_LIMITS } from "./samChat";
import { sendToContacts } from "./sendDoor";
import { recordTurn } from "./chatTrace";
import { withTurn } from "./_core/turnScope";
import { withTurnTally } from "./_core/otel";
import { withoutEmDashes } from "../shared/noDashes";
import { linkSecret } from "./_core/settings";
import { FAIR_HOUSING_RULES } from "./fairHousing";
import { backgroundWriteFailed } from "./notRead";

// ── The address ──────────────────────────────────────────────────────────────

function sigFor(businessId: number, secret = linkSecret(ENV.jwtSecret)): string {
  return crypto.createHmac("sha256", secret).update(`inbox:${businessId}`).digest("hex").slice(0, 10);
}

function slugOf(name: string | null | undefined): string {
  // parse-only: a slug from a name for an address
  const s = (name ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  // parse-only: trailing dashes in a slug
  return s.replace(/-+$/g, "") || "inbox";
}

/** The sig of an account's reports address: its own purpose, so the reports address and the support address never open each other. */
function reportsSigFor(businessId: number, secret = linkSecret(ENV.jwtSecret)): string {
  return crypto.createHmac("sha256", secret).update(`reports:${businessId}`).digest("hex").slice(0, 10);
}

/** The account's reports address (plan item d), or null while email in is not set up. */
export function reportsAddressFor(
  biz: { id: number; name?: string | null },
  domain = ENV.inboundEmailDomain,
  secret = linkSecret(ENV.jwtSecret),
): string | null {
  if (!domain) return null;
  return `${slugOf(biz.name)}.reports.${biz.id}.${reportsSigFor(biz.id, secret)}@${domain}`;
}

/** Which account a reports address belongs to: its id, only when it is a reports address with its sig right. */
export function reportsBusinessIdFromAddress(address: string, domain = ENV.inboundEmailDomain, secret = linkSecret(ENV.jwtSecret)): number | null {
  if (!domain) return null;
  const addr = bareAddress(address);
  const at = addr.lastIndexOf("@");
  if (at < 0 || addr.slice(at + 1) !== domain) return null;
  const parts = addr.slice(0, at).split(".");
  if (parts.length < 4 || parts[parts.length - 3] !== "reports") return null;
  const sig = parts[parts.length - 1];
  const id = Number(parts[parts.length - 2]);
  if (!Number.isInteger(id) || id <= 0) return null;
  const want = reportsSigFor(id, secret);
  if (sig.length !== want.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) ? id : null;
}

/** The first address in To, Cc or Received-for that is an account's reports address. */
export function reportsAccountOf(addresses: Array<string | null | undefined>, domain = ENV.inboundEmailDomain, secret = linkSecret(ENV.jwtSecret)): number | null {
  for (const a of addresses) {
    if (!a) continue;
    const id = reportsBusinessIdFromAddress(a, domain, secret);
    if (id) return id;
  }
  return null;
}

/** The account's own forwarding address, or null while email in is not set up. */
export function inboxAddressFor(
  biz: { id: number; name?: string | null },
  domain = ENV.inboundEmailDomain,
  secret = linkSecret(ENV.jwtSecret),
): string | null {
  if (!domain) return null;
  return `${slugOf(biz.name)}.${biz.id}.${sigFor(biz.id, secret)}@${domain}`;
}

/** "Dana K <Dana@Example.com>" → "dana@example.com". */
export function bareAddress(s: string | null | undefined): string {
  const raw = String(s ?? "").trim();
  const lt = raw.lastIndexOf("<");
  const gt = raw.lastIndexOf(">");
  return (lt >= 0 && gt > lt ? raw.slice(lt + 1, gt) : raw).trim().toLowerCase();
}

/** "Dana K <dana@example.com>" → "Dana K"; a bare address has no name. */
export function displayName(s: string | null | undefined): string | null {
  const raw = String(s ?? "").trim();
  const lt = raw.lastIndexOf("<");
  if (lt <= 0) return null;
  // parse-only: quotes around a display name in an address header
  const name = raw.slice(0, lt).trim().replace(/^"(.*)"$/, "$1").trim();
  return name || null;
}

/** Which account this address belongs to: its id, and only when its sig is right. */
export function businessIdFromAddress(address: string, domain = ENV.inboundEmailDomain, secret = linkSecret(ENV.jwtSecret)): number | null {
  if (!domain) return null;
  const addr = bareAddress(address);
  const at = addr.lastIndexOf("@");
  if (at < 0 || addr.slice(at + 1) !== domain) return null;
  const parts = addr.slice(0, at).split(".");
  if (parts.length < 3) return null;
  const sig = parts[parts.length - 1];
  const id = Number(parts[parts.length - 2]);
  if (!Number.isInteger(id) || id <= 0) return null;
  const want = sigFor(id, secret);
  if (sig.length !== want.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) ? id : null;
}

/** The first address in To, Cc or Received-for that names an account. */
export function accountOf(addresses: Array<string | null | undefined>, domain = ENV.inboundEmailDomain, secret = linkSecret(ENV.jwtSecret)): number | null {
  for (const a of addresses) {
    if (!a) continue;
    const id = businessIdFromAddress(a, domain, secret);
    if (id) return id;
  }
  return null;
}

// ── What is never answered ───────────────────────────────────────────────────

const NO_REPLY_LOCALS = ["noreply", "no-reply", "donotreply", "do-not-reply", "mailer-daemon", "postmaster"];

/**
 * Why this mail gets no answer, or null when Sam may answer it. Headers are Resend's, keyed
 * by lowercase name. Protocol and address checks only.
 */
export function whyNotAnswered(input: {
  from: string;
  headers?: Record<string, unknown> | null;
  dmarc?: string | null;
  ownerAddresses: Array<string | null | undefined>;
  domain?: string;
}): string | null {
  const from = bareAddress(input.from);
  // parse-only: an address has an @
  if (!from || !from.includes("@")) return "no sender";
  const h = (k: string) => {
    const v = input.headers?.[k];
    return typeof v === "string" ? v.trim().toLowerCase() : Array.isArray(v) ? String(v[0] ?? "").trim().toLowerCase() : "";
  };
  const auto = h("auto-submitted");
  if (auto && auto !== "no") return "automatic mail (Auto-Submitted)";
  // parse-only: the Precedence mail header's standard values
  if (["bulk", "junk", "list", "auto_reply"].includes(h("precedence"))) return "bulk mail (Precedence)";
  if (h("list-id") || h("list-unsubscribe")) return "a mailing list";
  if (h("x-autoreply") || h("x-autorespond")) return "an autoreply";
  const local = from.slice(0, from.indexOf("@"));
  if (NO_REPLY_LOCALS.some((n) => local === n || local.startsWith(`${n}+`) || local.startsWith(`${n}.`))) return "a no-reply sender";
  if (input.dmarc === "fail") return "the sender failed DMARC";
  const domain = input.domain ?? ENV.inboundEmailDomain;
  if (domain && from.endsWith(`@${domain}`)) return "our own address";
  const owners = input.ownerAddresses.map((a) => bareAddress(a)).filter(Boolean);
  // parse-only: address equality with the owner's own
  if (owners.includes(from)) return "the owner's own address (New feature 29's import, not built)";
  return null;
}

// ── The body ─────────────────────────────────────────────────────────────────

/** Plain text from an HTML body, for mail that has no text part. */
export function htmlToText(html: string): string {
  return html
    // parse-only: HTML to text
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    // parse-only: HTML to text
    .replace(/<br\s*\/?>/gi, "\n")
    // parse-only: HTML to text
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    // parse-only: HTML to text
    .replace(/<[^>]+>/g, "")
    // parse-only: HTML entities
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    // parse-only: HTML entities
    .replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    // parse-only: collapses blank lines
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A conversation key for a sender: their address, hashed to fit and to keep it out of URLs. */
export function senderKey(address: string): string {
  return crypto.createHash("sha256").update(bareAddress(address)).digest("base64url").slice(0, 43);
}

/** "Re: " once, never "Re: Re: ". */
export function replySubject(subject: string | null | undefined, businessName: string): string {
  const s = String(subject ?? "").trim();
  if (!s) return `Your message to ${businessName}`;
  // parse-only: the mail Re: prefix, so it is not doubled
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

// ── The fuse: at most three answers an hour in one conversation ──────────────

export const EMAIL_REPLIES_PER_HOUR = 3;

export function repliesInLastHour(rows: Array<{ sender: string; createdAt: Date | string }>, now = Date.now()): number {
  const hourAgo = now - 60 * 60 * 1000;
  return rows.filter((r) => r.sender === "agent" && new Date(r.createdAt).getTime() > hourAgo).length;
}

// ── The route ────────────────────────────────────────────────────────────────

type Received = {
  email_id?: string;
  from?: string;
  to?: string[];
  cc?: string[];
  received_for?: string[];
  subject?: string;
  message_id?: string;
};

type FullEmail = {
  text?: string | null;
  html?: string | null;
  subject?: string | null;
  headers?: Record<string, unknown> | null;
  authentication?: { dmarc?: string | null } | null;
  message_id?: string | null;
};

async function fetchReceived(emailId: string): Promise<FullEmail | null> {
  const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
    headers: { authorization: `Bearer ${ENV.resendApiKey}` },
  });
  if (!r.ok) {
    console.error(`[emailIn] could not read email ${emailId}: HTTP ${r.status}`);
    return null;
  }
  return (await r.json()) as FullEmail | null;
}

/** Resend delivers at least once; the same event handled twice would answer twice. */
const seen = new Set<string>();
function firstTime(id: string): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  if (seen.size > 2000) seen.delete(seen.values().next().value as string);
  return true;
}

/** An attachment of a received email, as Resend lists it (GET /emails/receiving/{id}/attachments). */
type ReceivedAttachment = { id: string; filename?: string | null; size?: number | null; content_type?: string | null; content_disposition?: string | null; download_url?: string | null };

async function attachmentsOf(emailId: string): Promise<ReceivedAttachment[] | null> {
  const out: ReceivedAttachment[] = [];
  let after: string | null = null;
  for (;;) {
    const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}/attachments?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`, {
      headers: { authorization: `Bearer ${ENV.resendApiKey}` },
    });
    if (!r.ok) { console.error(`[emailIn] could not list the attachments of ${emailId}: HTTP ${r.status}`); return null; }
    const page = (await r.json()) as { data?: ReceivedAttachment[]; has_more?: boolean };
    out.push(...(page.data ?? []));
    if (!page.has_more || !page.data?.length) return out;
    after = page.data[page.data.length - 1].id;
  }
}

/** How an attachment becomes an upload of his: business.addDocument run as him (set by the server, _core/index.ts). */
export type ReportUploader = (user: { id: number }, input: { fileName: string; mimeType?: string; contentBase64: string; uploadedVia: "email" }) => Promise<{ id?: number; said?: string } | unknown>;
let reportUploader: ReportUploader | null = null;
export function setReportUploader(run: ReportUploader): void { reportUploader = run; }

/** Why mail to his reports address is not read, or null when it is: his own, his business's or a team member's address, DMARC passed. Pure. */
export function whyReportNotRead(input: { from: string; dmarc: string | null | undefined; allowed: Array<string | null | undefined> }): string | null {
  const allowed = input.allowed.map((a) => bareAddress(a)).filter(Boolean);
  // parse-only: address equality with his own and his team's addresses on file
  if (!allowed.includes(bareAddress(input.from))) return "it is not from your own address or a team member's on file";
  if (String(input.dmarc ?? "").toLowerCase() !== "pass") return "its sender could not be checked (it did not pass the mail provider's check), so it may not be from them";
  return null;
}

/** One email to his reports address, end to end: each attachment added to his files as an upload of his, or he is told why not. */
async function handleReportMail(data: Received, businessId: number): Promise<void> {
  return withBusinessScope(businessId, async () => {
    const biz = await getBusinessById(businessId);
    if (!biz || !data.email_id) return;
    const full = await fetchReceived(data.email_id);
    if (!full) return;
    const fromHeader = typeof full.headers?.from === "string" ? String(full.headers.from) : data.from ?? "";
    const from = bareAddress(fromHeader || data.from);
    const owner = await getUserById(biz.userId);
    const { TEAM_MEMBER_STORE } = await import("./entities/horizontal/teamMember");
    const team = await TEAM_MEMBER_STORE.find(businessId, {});
    if (!Array.isArray(team)) throw new Error(team.refused);
    const ring = (title: string, body: string) => void sendPush(businessId, { title, body, data: { tab: "knowledge" } }).catch((e) => backgroundWriteFailed("the reports email alert to his phone", e));
    const why = whyReportNotRead({ from, dmarc: full.authentication?.dmarc ?? null, allowed: [owner?.email, biz.email, ...team.map((m) => m.facts.email as string | null)] });
    if (why) {
      console.log(`[emailIn] biz=${businessId} ${data.email_id} to his reports address from ${from}: not read, ${why}`);
      ring("A report email was not read", `From ${from}: ${why}.`);
      return;
    }
    const listed = await attachmentsOf(data.email_id);
    if (listed == null) { ring("A report email could not be read", `From ${from}: its attachments could not be fetched just now.`); return; }
    // Pictures shown in the body (a signature's logo) are part of the message, not a file he sent.
    const files = listed.filter((a) => a.content_disposition !== "inline" && a.download_url);
    if (!files.length) { ring("A report email had no file", `From ${from}: nothing was attached, so nothing was added.`); return; }
    if (!reportUploader || !owner) { console.error(`[emailIn] biz=${businessId} ${data.email_id}: no uploader set; ${files.length} attachments not added`); return; }
    const added: string[] = [], failed: string[] = [];
    for (const a of files) {
      const name = (a.filename ?? "").trim() || `attachment-${a.id}`;
      try {
        const r = await fetch(a.download_url!);
        if (!r.ok) throw new Error(`the download answered HTTP ${r.status}`);
        const bytes = Buffer.from(await r.arrayBuffer());
        await reportUploader(owner, { fileName: name, ...(a.content_type ? { mimeType: a.content_type } : {}), contentBase64: bytes.toString("base64"), uploadedVia: "email" });
        added.push(name);
      } catch (e) {
        console.error(`[emailIn] biz=${businessId} ${data.email_id} "${name}": not added: ${(e as Error)?.message ?? e}`);
        failed.push(`${name} (${(e as Error)?.message ?? "it could not be added"})`);
      }
    }
    console.log(`[emailIn] biz=${businessId} ${data.email_id} from ${from}: ${added.length} added, ${failed.length} not`);
    ring(added.length ? `${added.length} file${added.length === 1 ? "" : "s"} from your email added` : "A report email's files were not added",
      [`From ${from}:`, added.length ? `${added.join(", ")}.` : "", failed.length ? `Not added: ${failed.join("; ")}.` : ""].filter(Boolean).join(" "));
  });
}

/** One received email, end to end. */
async function handleReceived(data: Received): Promise<void> {
  // To his reports address: its attachments are his uploads, never a conversation (plan item d).
  const reportsOf = reportsAccountOf([...(data.to ?? []), ...(data.cc ?? []), ...(data.received_for ?? [])]);
  if (reportsOf) return handleReportMail(data, reportsOf);
  const businessId = accountOf([...(data.to ?? []), ...(data.cc ?? []), ...(data.received_for ?? [])]);
  if (!businessId) {
    console.log(`[emailIn] ${data.email_id}: no account's address in To/Cc; dropped`);
    return;
  }
  // ONE EMAIL, ONE TURN, ONE TRACE ROW (G3.14c): its model call's aiUsage row and its chatTraces row carry the same turn id,
  // with what the call cost; the row is the inbound caller's, so nothing it did is carried into the owner's next turn.
  const turnId = `inbound-email-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return withBusinessScope(businessId, () => withTurn(turnId, () => withTurnTally(async (tally) => {
  // What the turn did, written to its trace row once it is over, whichever way it ended (once the email was kept).
  const trace: { said: string | null; outcome: "spoke" | "defer"; reason: string; ms: number; model?: string | null; tokens?: { prompt?: number; completion?: number; cached?: number } } = { said: null, outcome: "defer", reason: "inbound email: not answered", ms: 0 };
  const t0 = Date.now();
  try {
  const biz = await getBusinessById(businessId);
  if (!biz || !data.email_id) return;
  const full = await fetchReceived(data.email_id);
  if (!full) return;

  const fromHeader = typeof full.headers?.from === "string" ? String(full.headers.from) : data.from ?? "";
  const from = bareAddress(fromHeader || data.from);
  // The owner's own address keeps him from being auto-answered: unread, nothing is answered (it throws).
  const owner = await getUserById(biz.userId);
  const why = whyNotAnswered({
    from,
    headers: full.headers,
    dmarc: full.authentication?.dmarc ?? null,
    ownerAddresses: [owner?.email, biz.email],
  });
  if (why) {
    console.log(`[emailIn] biz=${businessId} ${data.email_id} from ${from}: not answered, ${why}`);
    return;
  }

  const subject = (full.subject ?? data.subject ?? "").trim();
  // The email as sent, whole, quoted history and all: Sam reads which words are new (rule 1, 10-19: it was cut at 4,000 characters).
  // parse-only: line endings
  const words = (full.text?.trim() ? full.text : htmlToText(full.html ?? "")).replace(/\r\n/g, "\n").trim();
  const name = displayName(fromHeader);
  const kept = await conversationFor(businessId, "email", senderKey(from));
  if (!kept) return;
  const conv = kept.conversation;
  await noteContact(businessId, conv.id, { email: from, ...(name ? { name } : {}) });
  const said = kept.started && subject ? `${subject}\n\n${words}` : words || subject;
  if (!said) return;
  await addMessage(conv, "visitor", said);
  trace.said = said;
  const who = whoOf({ visitorName: name ?? conv.visitorName, visitorEmail: from });
  const ring = (title: string, body: string) =>
    void sendPush(businessId, { title, body: `${who}: ${body.slice(0, 120)}`, data: { tab: "chats", conversationId: conv.id } }).catch((e) => backgroundWriteFailed("the email alert to his phone", e));
  const holdForHim = () => setStatus(businessId, conv.id, "waiting").catch((e) => backgroundWriteFailed(`marking conversation ${conv.id} as waiting on him`, e));

  // The conversation so far holds the hourly fuse: unread, nothing is answered and he is rung.
  let told: Awaited<ReturnType<typeof messagesOf>>;
  try { told = await messagesOf(businessId, conv.id); }
  catch (e) {
    await holdForHim();
    ring("An email needs you: it was not answered", said);
    console.error(`[emailIn] biz=${businessId} conv=${conv.id}: not answered, the conversation could not be read: ${(e as Error)?.message}`);
    trace.reason = "inbound email: not answered, the conversation could not be read";
    return;
  }
  // The fuses: three answers an hour here, and the website chat's daily spend fuse per account.
  if (repliesInLastHour(told) >= EMAIL_REPLIES_PER_HOUR || !samRateAllow(`email:${from}`, businessId)) {
    await holdForHim();
    ring("An email needs you", said);
    console.log(`[emailIn] biz=${businessId} conv=${conv.id}: not answered, the hourly fuse`);
    trace.reason = "inbound email: not answered, the hourly fuse";
    return;
  }

  let parsed: ReturnType<typeof parseSamReply>;
  try {
    // His page and offers are what Sam answers from: unread, Sam does not answer (the catch below rings him).
    const [blocks, offers] = await Promise.all([getLivePage(businessId), liveOffers(businessId)]);
    const system = buildSamEmailPrompt(biz as never, blocks as never, offers as never, { name, email: from });
    const llmRes = await invokeLLM({ factsOnly: true,
      messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: system }, ...promptTail(told, biz.name ?? "The owner", SAM_LIMITS.promptTail)],
    } as never);
    const got = llmRes as { model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } }; choices?: Array<{ message?: { content?: unknown } }> };
    trace.model = got?.model ?? null;
    trace.tokens = { prompt: got?.usage?.prompt_tokens, completion: got?.usage?.completion_tokens, cached: got?.usage?.prompt_tokens_details?.cached_tokens };
    const raw = got?.choices?.[0]?.message?.content ?? "";
    parsed = parseSamReply(typeof raw === "string" ? raw : "", { sent: true });
  } catch (e) {
    // Nothing goes to the customer; the owner is rung with the email and the direct error.
    const why = String((e as { message?: string })?.message ?? e).slice(0, 300);
    await holdForHim();
    ring("An email needs you: Sam could not answer it", `the error: ${why}`);
    console.error(`[emailIn] biz=${businessId} conv=${conv.id}: not answered: ${why}`);
    trace.reason = `inbound email: not answered, the model call failed: ${why}`;
    return;
  }
  const reply = withoutEmDashes(parsed.reply.trim());
  // A lead that was not saved is said to him in the alert, never left silent.
  const leadSaved = parsed.lead
    ? await noteContact(businessId, conv.id, { ...parsed.lead, email: from }).then(() => true, (e) => { console.error(`[emailIn] biz=${businessId} conv=${conv.id}: the contact was not saved: ${(e as Error)?.message}`); return false; })
    : true;

  // An answer that could not be read is thrown by parseSamReply and never emailed to a customer.
  let answered = false;
  if (reply) {
    const messageId = full.message_id ?? data.message_id ?? null;
    // THROUGH THE ONE SEND DOOR (G3.14c, rule 6): the yes is the email itself (written to his inbox, which he forwards to
    // us), typed by its own id; the door leaves out a sender who asked not to be emailed. Plain: an answer, not a mailing.
    const out = await sendToContacts({ id: businessId, name: biz.name ?? "", email: biz.email }, {
      approval: { by: "wrote_in", emailId: data.email_id }, channel: "email", to: [{ to: from, ...(name ? { name } : {}) }],
      compose: { subject: replySubject(subject, biz.name ?? "us"), text: () => reply, plain: true },
      replyTo: biz.email?.trim() || inboxAddressFor(biz) || undefined,
      headers: {
        "Auto-Submitted": "auto-replied",
        ...(messageId ? { "In-Reply-To": messageId, References: messageId } : {}),
      },
    });
    const sent = { success: !!out.tries[0]?.success, error: out.refused ?? (out.notConfigured ? "email is not set up on our side" : out.tries[0]?.error) };
    if (sent.success) {
      answered = true;
      // The reply went; if it was not kept in the chat he is told, never left thinking the chat is whole.
      await addMessage(conv, "agent", reply).catch((e) => {
        console.error(`[emailIn] biz=${businessId} conv=${conv.id}: the sent reply was not saved to the chat: ${(e as Error)?.message}`);
        ring("An email was answered but the reply was not saved to the chat", reply);
      });
    } else {
      console.error(`[emailIn] biz=${businessId} conv=${conv.id}: the reply did not send (${(sent as { error?: string }).error})`);
    }
  }

  if (parsed.action !== "none" || !answered || !leadSaved) {
    await holdForHim();
    ring(
      parsed.action === "escalate" ? "A customer needs you" : parsed.action === "lead" ? "A booking request by email" : "An email needs you",
      `${leadSaved ? "" : "Not saved to your contacts. "}${parsed.lead?.message ?? said}`,
    );
  } else if (kept.started) {
    ring("New email from a customer", said);
  }
  console.log(`[emailIn] biz=${businessId} conv=${conv.id}: action=${parsed.action} answered=${answered}`);
  trace.outcome = answered ? "spoke" : "defer";
  trace.reason = `inbound email: ${answered ? "answered" : "not answered"}; ${parsed.action}`;
  } finally {
    if (trace.said) {
      trace.ms = Date.now() - t0;
      await recordTurn({
        businessId, caller: "inbound", message: trace.said, outcome: trace.outcome, steps: [], model: trace.model ?? null, ms: trace.ms,
        ...(trace.tokens ? { tokens: trace.tokens } : {}), reason: trace.reason, turnId, costMicros: tally.micros,
      });
    }
  }
  })));
}

export function registerEmailInbox(app: Express) {
  app.post("/api/email/inbound", express.raw({ type: "*/*", limit: "1mb" }), async (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    const v = verifySvixSignature(rawBody, {
      id: req.header("svix-id") ?? undefined,
      timestamp: req.header("svix-timestamp") ?? undefined,
      signature: req.header("svix-signature") ?? undefined,
    }, ENV.resendInboundSecret);
    if (!v.ok || !ENV.inboundEmailDomain) {
      res.status(401).json({ error: "unverified" });
      return;
    }
    // Acknowledge first: Resend retries anything slow or failed, and the model call is slow.
    res.status(200).json({ ok: true });
    let event: { type?: string; data?: Received } | null = null;
    try { event = JSON.parse(rawBody); } catch { return; }
    if (event?.type !== "email.received" || !event.data) return;
    if (!firstTime(req.header("svix-id") ?? event.data.email_id ?? "")) return;
    handleReceived(event.data).catch((e) => console.error("[emailIn]", e?.message ?? e));
  });
}
