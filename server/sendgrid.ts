/**
 * Email delivery for Cram, now via RESEND (migrated off SendGrid).
 *
 * Uses Resend's REST API directly (no SDK dependency). The provider call itself lives in sendDoor.ts and is private
 * to it (MASTER "11-03 night, 7" item 2: every email goes out by the one door); this file keeps the options, the
 * branding and the helpers the door and its callers read. Config:
 *   RESEND_API_KEY    , Resend API key (re_…)
 *   RESEND_FROM_EMAIL , an address on the Resend-verified domain (e.g. hello@example.com)
 */
import { ENV } from "./_core/env";
import { claimSend, settleSend, skippedOutcome } from "./sendLedger";
import { senderFor } from "./sendingDomain";
import { optionalRead } from "./notRead";

export interface SendEmailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
  fromName?: string;
  replyTo?: string;
  /** Files to attach, already in hand. Resend takes them base64. */
  attachments?: Array<{ filename: string; content: Buffer }>;
  /** Extra headers, e.g. In-Reply-To and Auto-Submitted on a reply to a customer's email. */
  headers?: Record<string, string>;
  /** Send AS this address. Only ever set from senderFor(), which requires the
   *  business's domain to be verified with the provider, never from user input. */
  fromEmail?: string;
  /** When set (and no explicit html), the body is wrapped in the business's
   *  branded email shell, logo/name header in brand color + footer. See ①c. */
  brand?: EmailBrand;
  /**
   * Whose mail this is. When set, the From line is decided by senderFor(): the
   * business's own verified domain when it has one, the platform address otherwise.
   * Every customer-facing send passes it, so a verified domain applies everywhere at
   * once, it used to apply to Vic's follow-ups only, and a broker who had done the
   * DNS work still saw our address on every campaign.
   */
  businessId?: number;
  /**
   * What this send IS, when the same words go to the same person more than once ON PURPOSE:
   * the reminder three days before an appointment and the one the day before read the same.
   * It is part of the duplicate check and never part of the message. With none, the same
   * words to the same address are one send, as before.
   */
  occasion?: string;
}

export interface EmailBrand {
  businessName: string;
  logoUrl?: string | null;
  colorPrimary?: string | null;
  colorSecondary?: string | null;
  address?: string | null;
}

const isHexColor = (s: unknown): boolean => /^#[0-9a-fA-F]{6}$/.test(String(s ?? "")); // parse-only: hex colour
const escHtml = (s: unknown): string =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)); // parse-only: HTML escaping

/**
 * Where mail meant for the OWNER goes (the daily briefing, task reminders): the business
 * email they set in Settings, falling back to their login address only when that is empty.
 * Decided 2026-09-13, owners read the address they typed into Settings; the login is often
 * an account someone else created for them. Customer-facing mail is unaffected: it goes to
 * the customer, with the business email as Reply-To.
 */
/**
 * Where a reply to one of OUR OWN emails to an owner should land (Bug 132): a person on our
 * team. The from-address is not a mailbox anyone reads, so a reply to a briefing bounced.
 * SUPPORT_EMAIL when set; the support inbox otherwise.
 */
export const supportReplyTo = (): string => (process.env.SUPPORT_EMAIL ?? "").trim() || "support@example.com";

export function ownerInbox(
  biz: { email?: string | null } | null | undefined,
  owner: { email?: string | null } | null | undefined,
): string | null {
  const settings = biz?.email?.trim();
  if (settings) return settings;
  return owner?.email?.trim() || null;
}

/** Pull the branding fields off a business row for renderBrandedEmail. */
export function emailBrandFromBusiness(biz: {
  name?: string | null; logoUrl?: string | null; brandColorPrimary?: string | null;
  brandColorSecondary?: string | null; address?: string | null;
}): EmailBrand {
  return {
    businessName: biz?.name ?? "",
    logoUrl: biz?.logoUrl ?? null,
    colorPrimary: biz?.brandColorPrimary ?? null,
    colorSecondary: biz?.brandColorSecondary ?? null,
    address: biz?.address ?? null,
  };
}

/** Wrap a plain-text email body in the business's branded HTML shell: a header
 *  with the logo (or business name) on the brand color, a readable body, and a
 *  footer with the business name + address. The plain `text` is still sent alongside it. */
export function renderBrandedEmail(brand: EmailBrand, bodyText: string): string {
  const primary = isHexColor(brand.colorPrimary) ? String(brand.colorPrimary) : "#4f46e5";
  const logo = brand.logoUrl && /^https?:\/\//.test(brand.logoUrl) ? brand.logoUrl : ""; // parse-only: URL syntax
  const name = escHtml(brand.businessName || "");
  // Split into real, sibling <p> paragraphs (no invalid <p>-in-<p> nesting).
  const paras = escHtml(bodyText)
    .split(/\r?\n\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 16px">${p.replace(/\r?\n/g, "<br>")}</p>`) // parse-only: whitespace and line breaks
    .join("");
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;background:#f4f5f7">
  <div style="background:${primary};padding:24px;text-align:center">
    ${logo ? `<img src="${escHtml(logo)}" alt="${name}" style="max-height:44px;max-width:200px;object-fit:contain">` : `<span style="color:#ffffff;font-size:20px;font-weight:700;letter-spacing:.2px">${name}</span>`}
  </div>
  <div style="background:#ffffff;padding:28px 28px 8px;color:#1f2937;font-size:15px;line-height:1.6">
    ${paras}
  </div>
  <div style="padding:20px 28px;color:#8a94a6;font-size:12px;line-height:1.5;text-align:center">
    ${name ? `<div style="font-weight:600;color:#6b7280">${name}</div>` : ""}
    ${brand.address ? `<div>${escHtml(brand.address)}</div>` : ""}
    <div style="margin-top:8px">You're receiving this because you're a customer of ${name || "this business"}. Reply to this email to unsubscribe.</div>
  </div>
</div>`;
}

/** True for a refusal that is about our account or our rate, not about the message itself. Pure. */
export function refusalIsAboutUs(status: unknown): boolean {
  return [401, 403, 429].includes(Number(status)); // parse-only: membership in a typed list, our own keys or ids
}

/** True for a status with which a provider REFUSES a message (4xx, except 408 "request timeout"). 5xx is no answer about the message. Pure. */
export function statusIsRefusal(status: unknown): boolean {
  const n = Number(status);
  return Number.isInteger(n) && n >= 400 && n < 500 && n !== 408;
}

/**
 * What the duplicate check is made on: the subject and the words, and the occasion when the
 * caller names one. Pure. Without an occasion it is what it always was, so every send already
 * in the ledger is still recognised.
 */
export function claimedBody(opts: Pick<SendEmailOptions, "subject" | "text" | "occasion">): string {
  const occasion = (opts.occasion ?? "").trim();
  return `${opts.subject}\n${opts.text}${occasion ? `\n[occasion: ${occasion}]` : ""}`;
}

/**
 * Whether email sending is configured (Resend API key present). Name kept for
 * backward-compat with existing importers.
 */
/** Said when email cannot be sent because of our own server's settings: never a setting's name (Bug 192). */
export const EMAIL_CANNOT_GO = "Email cannot be sent just now, for a reason on our side, not yours";
/** Said when the mail service gave no answer at all (Bug 272): it may have gone, so it is not tried again by itself. */
export const EMAIL_NO_ANSWER = "it could not be sent just now: the mail service did not answer, so it may or may not have gone, and it will not be sent twice";

export function isSendGridConfigured(): boolean {
  return !!ENV.resendApiKey;
}

/**
 * Personalize an email body for one recipient using their real name from the
 * customer list. Our generators emit ONE token, `{customer_name}`, and it is the only
 * placeholder: it becomes the recipient's first name, or "there". Nothing else in the
 * copy is read as a placeholder; the copy is Claude's as written.
 */
export function personalizeEmail(content: string, name?: string | null): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return content.split("{customer_name}").join(first || "there");
}

/**
 * Merge the customer's own last visit into a body, the review-request email (catalog row
 * 88) invites them to say what they came in for, and the one thing we can name honestly is
 * the service on their most recent appointment. The generator writes ONE `{visit}` token;
 * this becomes "your teeth-cleaning visit" or, with nothing on file, "your visit". Never a
 * phrase for the review itself, that stays the customer's.
 */
export function personalizeVisit(content: string, service?: string | null): string {
  const s = (service ?? "").trim().replace(/\s+/g, " "); // parse-only: whitespace and line breaks
  const visit = s ? `your ${s.toLowerCase()} visit` : "your visit";
  return content.replace(/\{\{?\s*visit\s*\}?\}/gi, visit); // parse-only: our own {{visit}} template placeholder
}

/**
 * Extract a subject line from campaign content.
 * Uses the first non-empty line, whole.
 */
export function extractSubject(content: string, businessName?: string): string {
  const firstLine = content.split("\n").find((l) => l.trim().length > 0) ?? "";
  const cleaned = firstLine.replace(/^(subject:|#{1,6})\s*/i, "").trim(); // parse-only: markdown or "subject:" prefix on a generated first line
  // Whole: the subject he saw is the subject that goes (the owner's rule 1, 10-13).
  const subject = cleaned || `Message from ${businessName ?? "Cram"}`;
  return subject;
}
