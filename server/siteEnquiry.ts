/**
 * THE WEBSITE'S CONTACT FORM (Improvement 48, the app's half).
 *
 * www.example.com is a separate site with no form. This is the address it posts to
 * (`POST /api/public/enquiry`, no login), and what happens then: the enquiry is kept, it
 * shows in /staff for superadmins, their phones ring and the shared inbox gets it (New
 * feature 59's path). NOTHING is sent to the enquirer by the app, and no account is made: a
 * person answers.
 *
 * WHERE IT IS KEPT, AND WHY NOT WITH THE VISITOR CHAT. An enquirer has no account. The first
 * build kept enquiries in the website visitor's chat tables, and an independent read (10-01)
 * found that those tables have a public API with no login that reads, writes and escalates any
 * chat by its number: an enquiry there could be read by anyone, forged, or sent to the model.
 * So an enquiry is its own row in `jobs` (kind "enquiry", business 0, status "open" or "done"),
 * its fields typed in the row's `result`. Nothing public reads `jobs`; every reader of jobs
 * reads by business and never sees business 0. No database change.
 *
 * SAFE AGAINST JUNK.
 *   - A small body only (20,000 characters), read before the app's 75 MB parser.
 *   - Every field cleaned and capped; characters that hide or reverse text are removed.
 *   - Five posts from one visitor address in ten minutes. An address is a weak key (the header
 *     it is read from can be forged), so it only slows an honest flood.
 *   - What holds: 40 kept an hour and 200 a day from everyone, counted in the database so a
 *     restart does not reset it; and our phones ring for the first 10 an hour and 40 a day
 *     only. The rest are kept and wait in /staff without a ring.
 *   - Two traps a person never trips (a field a person cannot see; a post sent under two
 *     seconds after the form was shown), each answered "ok" and dropped.
 *   - The same enquiry twice is kept once.
 *   - A browser may post only from our own site.
 *
 * No model call, and nothing a stranger typed is ever handed to one.
 */
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { sql } from "drizzle-orm";
import { ENV } from "./_core/env";
import { addressOf, makeLimiter } from "./_core/rateLimit";
import { getDb, getSuperAdmins } from "./db";
import { sendPushToUsers } from "./push";
import { supportReplyTo } from "./sendgrid";
import { asText, sendSupportMail } from "./support";
import { backgroundWriteFailed, optionalRead } from "./notRead";

export const ENQUIRY_PATH = "/api/public/enquiry";

export type EnquiryForm = { name: string; business: string; trade: string; email: string; phone: string; wants: string };

const CAPS = { name: 120, business: 160, trade: 80, email: 320, phone: 40, wants: 2000 } as const;
/** A person takes longer than this to fill six fields. */
const TOO_FAST_MS = 2000;
/** The field a person cannot see. Named so that no browser's autofill thinks it knows it. */
export const TRAP_FIELD = "oj_leave_blank";

export const KEEP_PER_HOUR = 40;
export const KEEP_PER_DAY = 200;
export const TELL_PER_HOUR = 10;
export const TELL_PER_DAY = 40;

// ── The form, cleaned ────────────────────────────────────────────────────────

/** Characters that show nothing or turn the text round: never part of what a person typed on purpose. */
const HIDDEN = /[​-‏‪-‮⁠-⁩﻿]/g;
const whole = (s: string): string => (s as string & { toWellFormed?: () => string }).toWellFormed?.() ?? s;

/** One line: control characters and line breaks become a space. Cut to length, then trimmed. */
const oneLine = (v: unknown, max: number): string =>
  // parse-only: control characters and whitespace in a form field
  typeof v === "string" ? whole(v.replace(HIDDEN, "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max)).trim() : "";

/** Several lines: line breaks are kept (at most two together), other control characters go. */
const lines = (v: unknown, max: number): string =>
  typeof v === "string"
    // parse-only: control characters, line breaks and whitespace in a form field
    ? whole(v.replace(HIDDEN, "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").replace(/[ \t]+/g, " ")
        // parse-only: line breaks and blank lines in a form field
        .replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max)).trim()
    : "";

/**
 * An address we can put in a mail's reply line: plain letters, digits and the usual marks, one
 * @, a dotted name after it. Strict on purpose: it goes into a mail header.
 */
export const looksLikeEmail = (s: string): boolean =>
  // parse-only: an email address's format
  s.length <= CAPS.email && !s.includes("..") &&
  // parse-only: an email address's format
  /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/.test(s);

export type Cleaned =
  | { ok: true; form: EnquiryForm }
  | { ok: false; error: string }
  /** A trap was tripped: the sender is told "ok" and nothing is kept. */
  | { ok: "dropped"; why: string };

export function cleanEnquiry(body: unknown): Cleaned {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  if (oneLine(b[TRAP_FIELD], 200)) return { ok: "dropped", why: "the hidden field was filled" };
  // How long the form was open, when the page said: a number (or digits) from 0 up. Anything
  // else (missing, a clock that stepped back, a restored page) is not a reason to drop a person.
  // parse-only: a number sent as text
  const t = typeof b.t === "number" ? b.t : typeof b.t === "string" && /^\d+(\.\d+)?$/.test(b.t.trim()) ? Number(b.t) : NaN;
  if (Number.isFinite(t) && t >= 0 && t < TOO_FAST_MS) return { ok: "dropped", why: "sent within two seconds of the form being shown" };
  const form: EnquiryForm = {
    name: oneLine(b.name, CAPS.name),
    business: oneLine(b.business, CAPS.business),
    trade: oneLine(b.trade, CAPS.trade),
    email: oneLine(b.email, CAPS.email).toLowerCase(),
    phone: oneLine(b.phone, CAPS.phone),
    wants: lines(b.wants ?? b.message, CAPS.wants),
  };
  if (!form.name) return { ok: false, error: "Please add your name." };
  if (!looksLikeEmail(form.email)) return { ok: false, error: "Please add an email address we can reply to." };
  if (!form.wants) return { ok: false, error: "Please say what you would like help with." };
  return { ok: true, form };
}

/** A stored form read back with the same care: the row is ours, and it is still only text. */
export function formOf(raw: unknown): EnquiryForm | null {
  const f = (raw && typeof raw === "object" ? raw : null) as Record<string, unknown> | null;
  if (!f || typeof f.name !== "string" || typeof f.email !== "string" || typeof f.wants !== "string") return null;
  return {
    name: oneLine(f.name, CAPS.name), business: oneLine(f.business, CAPS.business), trade: oneLine(f.trade, CAPS.trade),
    email: oneLine(f.email, CAPS.email), phone: oneLine(f.phone, CAPS.phone), wants: lines(f.wants, CAPS.wants),
  };
}

// ── Limits ───────────────────────────────────────────────────────────────────

/** One visitor address: five in ten minutes. Every post counts, kept or not, so a trap tells a script nothing. */
const perVisitor = makeLimiter(5, 10 * 60_000);

/** The same enquiry (address, number and words) inside an hour is kept once. In this server's memory. */
export function makeRepeats(now: () => number = Date.now) {
  const seen = new Map<string, number>();
  const HOUR = 60 * 60_000;
  const keyOf = (f: EnquiryForm) => `${f.email}|${f.phone}|${f.wants}`;
  return {
    is(f: EnquiryForm): boolean { const at = seen.get(keyOf(f)); return at !== undefined && now() - at < HOUR; },
    /** Called only once the enquiry is kept: a save that failed must not swallow the retry. */
    kept(f: EnquiryForm): void { if (seen.size > 2000) seen.clear(); seen.set(keyOf(f), now()); },
  };
}
const repeats = makeRepeats();

export type Counts = { keptHour: number; keptDay: number; toldHour: number; toldDay: number };

/**
 * What to do with one more enquiry, from what the database already holds. Kept up to 40 an
 * hour and 200 a day; our phones ring for the first 10 an hour and 40 a day, and the last ring
 * says it is the last. Pure.
 */
export function decide(c: Counts): { keep: boolean; tell: boolean; lastRing: boolean } {
  if (c.keptHour >= KEEP_PER_HOUR || c.keptDay >= KEEP_PER_DAY) return { keep: false, tell: false, lastRing: false };
  const tell = c.toldHour < TELL_PER_HOUR && c.toldDay < TELL_PER_DAY;
  return { keep: true, tell, lastRing: tell && (c.toldHour + 1 >= TELL_PER_HOUR || c.toldDay + 1 >= TELL_PER_DAY) };
}

// ── Kept, counted, listed, taken, done ────────────────────────────────────────

const rowsOf = (out: unknown): Array<Record<string, unknown>> => (Array.isArray(out) ? out : ((out as { rows?: unknown[] } | null)?.rows ?? [])) as Array<Record<string, unknown>>;

/** How many were kept, and how many rang, in the last hour and day. Counted where a restart cannot reset it. */
export async function enquiryCounts(): Promise<Counts> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [r] = rowsOf(await db.execute(sql`
    select
      count(*) filter (where "createdAt" > now() - interval '1 hour')::int as "keptHour",
      count(*)::int as "keptDay",
      count(*) filter (where ("result"->>'told') = 'true' and "createdAt" > now() - interval '1 hour')::int as "toldHour",
      count(*) filter (where ("result"->>'told') = 'true')::int as "toldDay"
    from "jobs" where "businessId" = 0 and "kind" = 'enquiry' and "createdAt" > now() - interval '24 hours'`));
  return { keptHour: Number(r?.keptHour ?? 0), keptDay: Number(r?.keptDay ?? 0), toldHour: Number(r?.toldHour ?? 0), toldDay: Number(r?.toldDay ?? 0) };
}

/** Keep one enquiry. Returns its id. */
export async function fileEnquiry(form: EnquiryForm, told: boolean): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [r] = rowsOf(await db.execute(sql`
    insert into "jobs" ("businessId", "kind", "label", "status", "result")
    values (0, 'enquiry', ${form.name.slice(0, 240)}, 'open', ${JSON.stringify({ form, told })}::jsonb)
    returning "id"`));
  const id = Number(r?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error("The enquiry was not kept.");
  return id;
}

export type EnquiryRow = EnquiryForm & { id: number; at: string; done: boolean; takenBy: { id: number; name: string } | null };

/** Every enquiry still open (the newest 500), newest first, and the last twenty that are done. */
export async function listEnquiries(): Promise<EnquiryRow[]> {
  const db = await getDb();
  if (!db) return [];
  const pick = (status: "open" | "done", limit: number) => db.execute(sql`
    select "id", "status", "result", "createdAt" from "jobs"
    where "businessId" = 0 and "kind" = 'enquiry' and "status" = ${status}
    order by "id" desc limit ${limit}`);
  const out: EnquiryRow[] = [];
  for (const r of [...rowsOf(await pick("open", 500)), ...rowsOf(await pick("done", 20))]) {
    const result = (r.result ?? {}) as { form?: unknown; takenBy?: { id?: unknown; name?: unknown } | null };
    const form = formOf(result.form);
    if (!form) continue;
    const by = result.takenBy;
    const at = new Date(r.createdAt as string | Date);
    out.push({
      ...form, id: Number(r.id), at: Number.isFinite(at.getTime()) ? at.toISOString() : new Date(0).toISOString(), done: r.status === "done",
      takenBy: by && typeof by.id === "number" ? { id: by.id, name: oneLine(by.name, 120) || `#${by.id}` } : null,
    });
  }
  return out;
}

/**
 * One of us takes it. "taken" when it is now theirs; "has" with who has it when someone else
 * took it first (two people pressing at once are not both told "it is yours") and `over` was
 * not said; "gone" when it is done or is not an enquiry.
 */
export async function takeEnquiry(id: number, who: { id: number; name: string }, over = false): Promise<{ state: "taken" } | { state: "has"; name: string } | { state: "gone" }> {
  const db = await getDb();
  if (!db) return { state: "gone" };
  const mine = JSON.stringify({ takenBy: { id: who.id, name: who.name.slice(0, 120) } });
  const out = rowsOf(await db.execute(sql`
    update "jobs" set "result" = coalesce("result", '{}'::jsonb) || ${mine}::jsonb
    where "id" = ${id} and "businessId" = 0 and "kind" = 'enquiry' and "status" = 'open'
      and (${over}::boolean or "result"->'takenBy' is null or "result"->'takenBy' = 'null'::jsonb or ("result"->'takenBy'->>'id') = ${String(who.id)})
    returning "id"`));
  if (out.length) return { state: "taken" };
  const [row] = rowsOf(await db.execute(sql`select "status", "result"->'takenBy'->>'name' as "name" from "jobs" where "id" = ${id} and "businessId" = 0 and "kind" = 'enquiry'`));
  return row && row.status === "open" && row.name ? { state: "has", name: String(row.name) } : { state: "gone" };
}

/** Done, or open again. False when it is not an enquiry. */
export async function setEnquiryDone(id: number, done: boolean): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const out = rowsOf(await db.execute(done
    ? sql`update "jobs" set "status" = 'done', "finishedAt" = now() where "id" = ${id} and "businessId" = 0 and "kind" = 'enquiry' returning "id"`
    : sql`update "jobs" set "status" = 'open', "finishedAt" = null where "id" = ${id} and "businessId" = 0 and "kind" = 'enquiry' returning "id"`));
  return out.length > 0;
}

// ── Our team is told. The enquirer is not. ────────────────────────────────────

// parse-only: trailing slash on a URL
export const staffEnquiryLink = (id: number): string => `${(ENV.appUrl || "https://app.example.com").replace(/\/+$/, "")}/staff?enquiry=${id}`;

/** What our people are sent: the push to superadmins' phones, and one mail to the shared inbox. */
export function teamNotice(id: number, f: EnquiryForm, lastRing = false): {
  push: { title: string; body: string; data: Record<string, unknown> };
  mail: { subject: string; text: string; html: string; replyTo?: string; headers: Record<string, string> };
} {
  const link = staffEnquiryLink(id);
  const from = f.business ? `${f.name}, ${f.business}` : f.name;
  const facts = [
    `Name: ${f.name}`, f.business && `Business: ${f.business}`, f.trade && `Trade: ${f.trade}`,
    `Email: ${f.email}`, f.phone && `Phone: ${f.phone}`,
  ].filter((x): x is string => !!x);
  const closing = "Nothing has been sent to them. Replying to this email goes to them.";
  const last = lastRing ? "This is the last ring for now: several came in close together. Any more are kept and wait in /staff without a ring." : "";
  const inbox = supportReplyTo();
  return {
    // parse-only: collapses whitespace
    push: { title: `Website enquiry: ${from}`.slice(0, 80), body: f.wants.replace(/\s+/g, " ").slice(0, 140), data: { url: link, staffEnquiry: id } },
    mail: {
      subject: `[Enquiry] ${from}`.slice(0, 150),
      text: `${facts.join("\n")}\n\n${f.wants}\n\n${closing}${last ? `\n${last}` : ""}\nIn /staff: ${link}`,
      // Their words are shown as words: markup in a message must not become a link or a button.
      html: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto">${facts.map(asText).join("<br>")}<br><br>${asText(f.wants)}<br><br>${asText(closing)}${last ? `<br>${asText(last)}` : ""}<br>In /staff: <a href="${link}">${link}</a></div>`,
      // Their address goes on the reply line only when it is one a header can carry safely.
      ...(looksLikeEmail(f.email) ? { replyTo: f.email } : {}),
      // "Unsubscribe" in a mail program must never write to a stranger's address: it goes to us.
      headers: { "List-Unsubscribe": `<mailto:${inbox}?subject=unsubscribe>` },
    },
  };
}

/** Never throws: the enquiry is already kept, and a failed notice must not fail the form. */
export async function tellTeamOfEnquiry(id: number, f: EnquiryForm, lastRing = false): Promise<{ mailed: boolean; phones: number }> {
  try {
    // Our own team's notice, optional by design: the enquiry is already kept, and the mail below still goes.
    const supers = (await getSuperAdmins().catch((e) => optionalRead("the team's logins for an enquiry notice", e))) as Array<{ id: number }> | undefined;
    const notice = teamNotice(id, f, lastRing);
    const phones = supers?.length ? (await sendPushToUsers(supers.map((u) => u.id), notice.push).catch((e) => backgroundWriteFailed(`the phone notice of enquiry #${id}`, e))) ?? 0 : 0;
    // One mail, to the shared inbox: every superadmin's phone has already rung.
    const sent = await sendSupportMail("website enquiry", { kind: "team_support_email" }, { fromName: "Cram", ...notice.mail });
    return { mailed: sent.success, phones };
  } catch (e) {
    console.error(`[Enquiry] our team was not told of enquiry #${id}: ${(e as Error)?.message ?? e}`);
    return { mailed: false, phones: 0 };
  }
}

let floodToldAt = 0;
/** The form is refusing posts because too many came: our inbox is told, once an hour, so it is never silent. */
async function tellTeamOfFlood(c: Counts): Promise<void> {
  if (Date.now() - floodToldAt < 60 * 60_000) return;
  floodToldAt = Date.now();
  const text = `The website's contact form kept ${c.keptHour} enquiries in the last hour and ${c.keptDay} in the last day, and is refusing more until that passes (the limits are ${KEEP_PER_HOUR} an hour and ${KEEP_PER_DAY} a day). A real visitor is asked to try again later or write to ${supportReplyTo()}. Look at /staff: if they are junk, mark them done.`;
  await sendSupportMail("contact form limit", { kind: "team_support_email" }, { fromName: "Cram", subject: "[Enquiry] the contact form has reached its limit", text }).catch((e) => backgroundWriteFailed("telling the team the contact form is full", e));
}

// ── The route ────────────────────────────────────────────────────────────────

const OUR_SITES = ["https://www.example.com", "https://example.com"];

/** The sites whose pages may post from a browser: ours, any ENQUIRY_ORIGINS adds, and the app itself. */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  // parse-only: trailing slash on an origin URL
  const added = (env.ENQUIRY_ORIGINS ?? "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
  let app = "";
  try { app = ENV.appUrl ? new URL(ENV.appUrl).origin : ""; } catch { app = ""; }
  return Array.from(new Set([...OUR_SITES, ...added, ...(app ? [app] : [])]));
}

/** A request with no Origin is not a browser's cross-site post. One with an Origin must be ours. */
export function originAllowed(origin: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!origin) return true;
  // An origin is short. A long one is not looked at, so nothing is spent matching it.
  if (origin.length > 200) return false;
  const o = origin.endsWith("/") ? origin.slice(0, -1) : origin;
  // parse-only: an origin URL in an allow list
  if (allowedOrigins(env).includes(o)) return true;
  // A developer's own machine, never in production.
  // parse-only: a localhost origin URL
  return env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(o);
}

function cors(req: Request, res: Response): boolean {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
  if (!originAllowed(origin)) return false;
  if (origin) res.set({ "Access-Control-Allow-Origin": origin, Vary: "Origin", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" });
  return true;
}

const LATER = "Thank you. We could not take that just now; please try again later, or write to support@example.com.";
const THANKS = "Thank you. A person from our team will be in touch.";

/** A page for a form sent with scripts off: the browser shows whatever comes back. Our own words only. */
const page = (line: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Cram</title></head><body style="font-family:sans-serif;max-width:560px;margin:15vh auto;padding:0 20px;line-height:1.5"><p>${asText(line)}</p></body></html>`;

/**
 * Mounted ABOVE the app's own body parser (server/_core/index.ts): that one takes 75 MB for
 * uploads, and a public form has no business sending more than a page.
 */
export function registerEnquiryRoute(app: Express): void {
  const small = (parser: (req: Request, res: Response, next: NextFunction) => void) => (req: Request, res: Response, next: NextFunction) =>
    parser(req, res, (err?: unknown) => {
      if (!err) { next(); return; }
      cors(req, res);
      const tooBig = (err as { status?: number })?.status === 413;
      res.status(tooBig ? 413 : 400).json({ ok: false, error: tooBig ? "That is too long. Please shorten it." : "That did not arrive in a form we can read." });
    });

  app.options(ENQUIRY_PATH, (req: Request, res: Response) => { res.status(cors(req, res) ? 204 : 403).end(); });

  app.post(ENQUIRY_PATH, small(express.json({ limit: "20kb" })), small(express.urlencoded({ limit: "20kb", extended: false })), async (req: Request, res: Response) => {
    if (!cors(req, res)) { res.status(403).json({ ok: false, error: "This form can only be sent from our own site." }); return; }
    res.set("Cache-Control", "no-store");
    // A plain form post (scripts off) is answered with a page; a fetch is answered with JSON.
    const asPage = !!req.is("application/x-www-form-urlencoded") && req.accepts(["json", "html"]) === "html";
    const answer = (status: number, ok: boolean, line: string) => {
      if (asPage) res.status(status).type("html").send(page(line));
      else res.status(status).json(ok ? { ok: true } : { ok: false, error: line });
    };
    try {
      // The address is a weak key (server/_core/rateLimit.ts): it slows an honest flood. Every
      // post counts against it, kept or dropped, so a trap answers no differently from a limit.
      if (!perVisitor.allow(addressOf(req).slice(0, 64))) {
        console.warn("[Enquiry] refused: too many from one visitor address");
        answer(429, false, LATER);
        return;
      }
      const cleaned = cleanEnquiry(req.body);
      if (cleaned.ok === "dropped") {
        console.log(`[Enquiry] dropped: ${cleaned.why}`);
        answer(200, true, THANKS);
        return;
      }
      if (!cleaned.ok) { answer(400, false, cleaned.error); return; }
      if (repeats.is(cleaned.form)) { answer(200, true, THANKS); return; }

      const counts = await enquiryCounts();
      const what = decide(counts);
      if (!what.keep) {
        console.warn(`[Enquiry] refused: ${counts.keptHour} kept this hour, ${counts.keptDay} today`);
        void tellTeamOfFlood(counts);
        answer(429, false, LATER);
        return;
      }
      const id = await fileEnquiry(cleaned.form, what.tell);
      repeats.kept(cleaned.form);
      // Answered now: the visitor does not wait on our mail and our phones.
      answer(200, true, THANKS);
      if (what.tell) {
        void tellTeamOfEnquiry(id, cleaned.form, what.lastRing).then((told) =>
          console.log(`[Enquiry] #${id} kept; the inbox was ${told.mailed ? "mailed" : "NOT mailed"}, ${told.phones} phones rang${what.lastRing ? " (the last ring for now)" : ""}`));
      } else {
        console.log(`[Enquiry] #${id} kept, with no ring: ${counts.toldHour} rang this hour, ${counts.toldDay} today`);
      }
    } catch (e) {
      console.error("[Enquiry] could not be kept:", (e as Error)?.message ?? e);
      if (!res.headersSent) answer(500, false, LATER);
    }
  });
}
