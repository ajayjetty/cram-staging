/**
 * The Daily Briefing, Feature C of the goals spec (see "Next Phase - Planning
 * Phase/daily-briefing.html" for the mockup this renders).
 *
 * One deterministic PAYLOAD, two renderings: the in-app card
 * (client/src/components/DailyBriefing.tsx reads the payload off the feed row's
 * metadata) and the morning email (renderBriefingEmail here). Every fact in the
 * sections comes straight from data the product already records, the dashboard
 * feed, the pending-approvals queue, the scheduler, the active goals, and the
 * snapshot stats. The ONLY model-written sentence is the opener. When the model call
 * fails the opener carries the direct error instead of canned words; a section with no
 * data says so honestly ("Quiet day, nothing new since yesterday") instead of
 * inventing activity.
 */
import type { Business } from "../drizzle/schema";
import { getFeedByBusinessId, getTasksByBusiness } from "./db";
import { listMissions } from "./missions";
import { pendingActionsForBusiness } from "./pendingActions";
import { snapshotForBusiness } from "./snapshot";
import { invokeLLM } from "./_core/llm";
import { safeZone } from "./timezone";
import { ACTION_AGENT } from "../shared/actionAgents";
import { computeTaskUrgency } from "../shared/urgency";
import { crewByAgentType } from "../shared/crew";
import type { EmailBrand } from "./mail";
import { ENV } from "./_core/env";
import { MORNING_ASK } from "../shared/knowledge";

// ─── The payload ──────────────────────────────────────────────────────────────

type BriefingPayload = {
  /** The briefing's local date, "YYYY-MM-DD" in the owner's zone. */
  dateISO: string;
  /** The one warm sentence up top, model-written from the facts below. Empty when the
   *  model was not asked (nothing to say); the direct error when the call failed.
   *  Never carries a fact the sections don't. */
  opener: string;
  /** What the crew did since the last briefing (or the last 24h, whichever is shorter). */
  since: Array<{ agentType: string; line: string; outcome?: string }>;
  /** The approvals queue, same items as dashboard.getPendingActions. */
  needsYes: Array<{ icon: string; label: string; link: string }>;
  /** Today's plan: scheduled items due today + each active goal's next move. */
  today: Array<{ agentType: string; line: string }>;
  /**
   * Your list, the open tasks, ranked by the same deterministic urgency the Task Queue
   * uses (shared/urgency.ts), including everything capture heard the owner commit to.
   *
   * This is the section brokers ask for: "people like clicking buttons and executing
   * functions." Each row carries its task id so the card can put a Do-it-now button on
   * it, and `reason` is the urgency rule in plain words, so nothing is ranked by a
   * hidden weight the owner cannot argue with.
   */
  yourList?: Array<{ taskId: number; title: string; level: "urgent" | "soon" | "normal"; reason: string; captured: boolean }>;
  /** The week so far (7-day window; rating is lifetime), from the snapshot. */
  week: { newCustomers?: number; callsHandled?: number; rating?: number | null; promosSent?: number };
};

// NO COUNT OF LINES (the owner's rule 1, 10-19): "since yesterday" was six lines and two a crew member, today's plan four
// and his list five; each section now carries every line it has.

// ─── Pure helpers (tested in briefing.test.ts) ────────────────────────────────

/** The local calendar date ("YYYY-MM-DD") and 0–23 hour of `at` in `tz`. */
function localDateAndHour(at: Date, tz: string): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
  }).formatToParts(at);
  const p: Record<string, string> = {};
  for (const x of parts) p[x.type] = x.value;
  // Some ICU builds render midnight as "24" in hour12:false mode.
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +(p.hour === "24" ? "0" : p.hour) };
}

/**
 * Is the morning briefing due? PURE, the scheduler calls this per business per tick.
 * True when the owner's LOCAL time is past `hour` (8am by default) AND the last
 * briefing did not already go out on the same LOCAL date. Comparing local dates (not
 * UTC dates, not "24h elapsed") is what makes this DST-sane: the day after a clock
 * change is 23 or 25 hours long, but it is still exactly one calendar date.
 */
export function isBriefingDue(now: Date, tz: string, lastBriefingAt: Date | null, hour = 8): boolean {
  const zone = safeZone(tz);
  const cur = localDateAndHour(now, zone);
  if (cur.hour < hour) return false;
  if (!lastBriefingAt) return true;
  return localDateAndHour(lastBriefingAt, zone).date !== cur.date;
}

/** First non-empty line of a feed item, markdown + status-emoji decoration stripped. */
function briefingLine(content: string): string {
  const first = (content ?? "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
  return first
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")           // images // parse-only: markdown syntax
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")        // links → their text // parse-only: markdown syntax
    .replace(/(\*\*|__)(.*?)\1/g, "$2")             // bold // parse-only: markdown syntax
    .replace(/(\*|_)(?=\S)(.*?)(?<=\S)\1/g, "$2")   // emphasis // parse-only: markdown syntax
    .replace(/`+/g, "")                              // code ticks // parse-only: markdown syntax
    .replace(/^#{1,6}\s+/, "")                       // headings // parse-only: markdown syntax
    .replace(/^(?:[-*+]|\d+[.)])\s+/, "")            // list markers // parse-only: markdown syntax
    // ⚠️ An ALTERNATION of whole emoji, never a character class.
    //
    // This was `[\s✅⚠️🗓️📌🏷️⏰🎉📣📈🔔›✳️•·]+`, and it broke the Daily Briefing for every
    // business, on every tick, silently. A character class holds UTF-16 CODE UNITS, so it
    // did not contain "🗓️" and "📈", it contained their halves, including \ud83d, the lead
    // unit most emoji share. A feed line starting "📝 Drafted a response…" lost its lead
    // unit and began with a LONE low surrogate: a string that cannot be encoded as JSON,
    // and an insert Postgres refuses outright -
    //
    //   invalid input syntax for type json
    //   Unicode low surrogate must follow a high surrogate
    //
    // The `u` flag would fix the class, but it needs an ES6 target this project does not
    // set. Listing each decoration as its own branch works on any target and can only match
    // a complete sequence.
    .replace(/^(?:[\s\u203A\u2022\u00B7]|✅|⚠️|🗓️|📌|🏷️|⏰|🎉|📣|📈|🔔|✳️)+/, "") // parse-only: leading bullet and emoji characters
    .trim()
    // A stranded half of a pair is dropped rather than ship an unencodable string. Nothing is cut (rule 1, 10-19).
    .replace(/[\uD800-\uDBFF]$/, "") // parse-only: a broken surrogate pair
    .replace(/^[\uDC00-\uDFFF]+/, ""); // parse-only: a broken surrogate pair
}

/** Second non-empty line, if any, feed receipts often carry the outcome there. */
function briefingOutcome(content: string): string | undefined {
  const lines = (content ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return undefined;
  const out = briefingLine(lines[1]);
  return out || undefined;
}

/** The minimal feed-row shape the since-mapper needs (so tests need no DB rows). */
type BriefingFeedRow = {
  feedType: string;
  agentType: string;
  content: string;
  metadata: unknown;
  createdAt: Date | string;
};

/**
 * Map feed rows (newest first) to the "Since yesterday" section: rows at/after
 * `sinceStartMs`, excluding the owner's own messages and earlier briefings, one
 * clean line each, every one of them. Deterministic.
 */
function mapFeedToSince(rows: BriefingFeedRow[], sinceStartMs: number): BriefingPayload["since"] {
  const out: BriefingPayload["since"] = [];
  for (const r of rows) {
    if (new Date(r.createdAt).getTime() < sinceStartMs) continue;
    if (r.feedType === "user_message") continue;
    if ((r.metadata as { kind?: string } | null)?.kind === "daily_briefing") continue;
    const line = briefingLine(r.content);
    if (!line) continue;
    out.push({ agentType: r.agentType, line, outcome: briefingOutcome(r.content) });
  }
  return out;
}

const crewName = (agentType: string): string => crewByAgentType(agentType)?.name ?? "The crew";

// ─── The builder ──────────────────────────────────────────────────────────────

/**
 * Assemble the day's briefing for a business. Deterministic except for the opener,
 * which is ONE optional LLM call constrained to the facts already in the payload
 * (pass `skipOpenerLlm` to leave the opener empty, e.g. from tests).
 */
export async function buildBriefingPayload(
  biz: Business,
  opts?: { now?: Date; skipOpenerLlm?: boolean },
): Promise<BriefingPayload> {
  const now = opts?.now ?? new Date();
  const zone = safeZone(biz.timezone);
  const today = localDateAndHour(now, zone).date;

  // (a) Since yesterday, feed rows since the LATER of the last briefing and 24h ago,
  // so a briefing that missed a day never claims three days of work as "yesterday".
  const lastMs = biz.lastBriefingAt ? new Date(biz.lastBriefingAt).getTime() : 0;
  const sinceStartMs = Math.max(lastMs, now.getTime() - 24 * 3600_000);
  const feed = await getFeedByBusinessId(biz.id); // newest first
  const since = mapFeedToSince(feed, sinceStartMs);

  // (b) Needs your yes, the exact pending-approvals queue the Cockpit card shows.
  const pending = await pendingActionsForBusiness(biz.id);
  const needsYes = pending.items.map(({ icon, label, link }) => ({ icon, label, link }));

  // (c) Today's plan, scheduled items due today (the Scheduler panel's data, read-only)
  // plus each ACTIVE goal's next move.
  const timeFmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
  const tasks = await getTasksByBusiness(biz.id);
  const scheduledToday = tasks
    .filter((t) => t.scheduledActionName != null && t.status !== "done" && t.dueAt
      && localDateAndHour(new Date(t.dueAt), zone).date === today)
    .sort((a, b) => (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0))
    .map((t) => {
      return {
        agentType: (t.scheduledActionName && ACTION_AGENT[t.scheduledActionName]) || "system",
        line: `${briefingLine(t.title)}, scheduled for ${timeFmt.format(t.dueAt!)}`,
      };
    });
  const goals = await listMissions(biz.id);
  const goalMoves = goals
    .filter((s) => s.mission.status === "active" && s.next)
    .map((s) => ({
      // rule4-ok: the briefing's group key for a step with no crew member on file, never stored or said as his value
      agentType: s.next!.agentType ?? "system",
      line: `Next on "${s.mission.title}": ${s.next!.title}`,
    }));
  const todayPlan = [...scheduledToday, ...goalMoves];

  // (d) Your list, every open task, ranked by the shared urgency rules. Scheduled
  // items are excluded: they already appear in today's plan with their time, and a
  // thing appearing twice in one briefing reads as two things.
  const yourList = tasks
    .filter((t) => t.status !== "done" && t.scheduledActionName == null)
    .map((t) => {
      const u = computeTaskUrgency(t as never, now.getTime());
      return {
        taskId: t.id,
        title: briefingLine(t.title),
        level: u.level,
        reason: u.reason,
        captured: !!(t as { capturedFrom?: string | null }).capturedFrom,
        score: u.score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ score: _score, ...row }) => row);

  // (e) The week so far, the same snapshot the dashboard card renders (7-day window).
  const snap = await snapshotForBusiness(biz.id, "7d");
  const week: BriefingPayload["week"] = {
    newCustomers: snap.newContacts,
    callsHandled: snap.calls,
    rating: snap.avgRating,
    promosSent: snap.campaigns,
  };

  const payload: BriefingPayload = { dateISO: today, opener: "", since, needsYes, today: todayPlan, yourList, week };
  payload.opener = await writeOpener(biz, payload, opts?.skipOpenerLlm);
  return payload;
}

/**
 * The one optional LLM call: a warm 1–2 sentence opener over the payload's facts.
 * Anything invented beyond the facts is the exact failure the deterministic sections
 * exist to prevent, so the prompt forbids new facts. No canned opener stands in for
 * the model: when the call fails, the opener is the direct error (what failed and the
 * message), and when there is nothing to say the model is not asked and the opener is
 * empty. Exported for tests.
 */
async function writeOpener(biz: Pick<Business, "name">, p: BriefingPayload, skip?: boolean): Promise<string> {
  // Nothing happened and nothing is waiting: there is nothing to be warm about, and a
  // model asked to be warm about nothing invents something. The sections say "quiet".
  if (skip || (!p.since.length && !p.needsYes.length && !p.today.length)) return "";
  try {
    const facts = [
      p.since.length ? `Done since yesterday:\n${p.since.map((s) => `- ${crewName(s.agentType)}: ${s.line}${s.outcome ? ` (${s.outcome})` : ""}`).join("\n")}` : "Nothing new since yesterday.",
      p.needsYes.length ? `Waiting on the owner's yes (${p.needsYes.length}):\n${p.needsYes.map((n) => `- ${n.label}`).join("\n")}` : "Nothing waiting on the owner.",
      p.today.length ? `Today's plan:\n${p.today.map((t) => `- ${crewName(t.agentType)}: ${t.line}`).join("\n")}` : "Nothing scheduled today.",
    ].join("\n\n");
    const response = await invokeLLM({ factsOnly: true,
      messages: [
        { role: "system", content: "You are Jett, the AI account manager for a business. You write the single warm opening line of the owner's morning briefing." },
        {
          role: "user",
          content: `Business: ${biz.name}.\n\n${facts}\n\nWrite the briefing's opener: 1-2 warm, plain sentences that highlight the best outcome above and, if anything needs the owner's yes, say how many things do. Use ONLY the facts above, no new numbers, names, or claims. No bullet points, no greetings like "Dear", no sign-off.`,
        },
      ],
    });
    const content = (response.choices[0]?.message?.content as string | undefined)?.trim() ?? "";
    return content || "Opener not written: the model returned no text.";
  } catch (err) {
    return `Opener not written: ${err instanceof Error ? err.message : String(err)}`;
  }
}

// ─── Renderers ────────────────────────────────────────────────────────────────

/** Plain-text rendering, the email's text part, and what the manual "Daily
 *  Briefing" button returns to the existing client unchanged. */
export function renderBriefingText(p: BriefingPayload): string {
  const out: string[] = p.opener ? [p.opener, ""] : [];
  out.push("Since yesterday:");
  if (p.since.length) {
    for (const s of p.since) out.push(`- ${crewName(s.agentType)}: ${s.line}${s.outcome ? `: ${s.outcome}` : ""}`);
  } else {
    out.push("- Quiet day: nothing new since yesterday.");
  }
  if (p.needsYes.length) {
    out.push("", `Needs your yes (${p.needsYes.length}):`);
    for (const n of p.needsYes) out.push(`- ${n.label}`);
  }
  out.push("", "Today's plan:");
  if (p.today.length) {
    for (const t of p.today) out.push(`- ${crewName(t.agentType)}: ${t.line}`);
  } else {
    out.push("- Nothing on the calendar today.");
  }
  // Briefings written before this section existed are still re-rendered from their
  // stored payload, so the field is read defensively rather than assumed.
  const list = p.yourList ?? [];
  if (list.length) {
    out.push("", `Your list (${list.length}):`);
    for (const t of list) out.push(`- ${t.title}: ${t.reason}`);
  }
  const weekBits: string[] = [];
  if (p.week.newCustomers !== undefined) weekBits.push(`${p.week.newCustomers} new contact${p.week.newCustomers === 1 ? "" : "s"}`);
  if (p.week.callsHandled !== undefined) weekBits.push(`${p.week.callsHandled} call${p.week.callsHandled === 1 ? "" : "s"} handled`);
  if (p.week.rating != null) weekBits.push(`${p.week.rating}★ average rating`);
  if (p.week.promosSent !== undefined) weekBits.push(`${p.week.promosSent} campaign${p.week.promosSent === 1 ? "" : "s"}`);
  if (weekBits.length) out.push("", `Your week so far: ${weekBits.join(" · ")}.`);
  // THE ONE QUESTION AT THE END (the owner's knowledge feed, 10-22): what he answers is kept in his knowledge.
  out.push("", MORNING_ASK);
  return out.join("\n");
}

const esc = (s: unknown): string =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string)); // parse-only: HTML escaping

/**
 * The morning push notification's body (issue 23). Order: approvals waiting, then your
 * list, then the opener. Returns null when all three are empty so the scheduler skips
 * the push instead of sending a notification with an empty body.
 */
export function morningBriefingPushBody(
  p: Pick<BriefingPayload, "needsYes" | "yourList" | "opener">,
): string | null {
  const waiting = p.needsYes.length;
  const listCount = (p.yourList ?? []).length;
  if (waiting) {
    return `${waiting} thing${waiting === 1 ? "" : "s"} need${waiting === 1 ? "s" : ""} your yes${listCount ? `, and ${listCount} on your list` : ""}.`;
  }
  if (listCount) {
    return `${listCount} thing${listCount === 1 ? "" : "s"} on your list today.`;
  }
  const opener = p.opener.trim();
  return opener ? opener.slice(0, 120) : null;
}

/**
 * WORTH AN EMAIL? (Bug 132, the owner 09-30: every briefing was in his spam.) Only when
 * something needs a yes or something changed since yesterday. An empty briefing is still the
 * card in the app; it is never an email: a near-identical "all quiet" mail every morning is
 * how a sender earns the spam folder.
 */
export function briefingWorthEmailing(p: Pick<BriefingPayload, "needsYes" | "since">): boolean {
  return p.needsYes.length > 0 || p.since.length > 0;
}

/** Inboxes on our own test domains: an account whose owner's mail goes there is a fixture. */
const TEST_DOMAINS = ["example.dev", "example.com", "example.org", "example.net", "cram.test"];
/**
 * TEST ACCOUNTS GET THE CARD IN THE APP, NEVER THE EMAIL (Bug 132). Known two ways: the
 * account's own id on the off list (BRIEFING_EMAIL_OFF_BIZ, a switch that only turns the email
 * OFF; today's eval and test accounts by default), or its inbox being on one of our test
 * domains. Everyone else is emailed as before.
 */
export function briefingEmailOff(businessId: number, to: string): boolean {
  const off = (process.env.BRIEFING_EMAIL_OFF_BIZ ?? "36,38,39,41").split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n));
  if (off.includes(businessId)) return true; // parse-only: a list of business ids
  const domain = (to.split("@")[1] ?? "").trim().toLowerCase();
  return TEST_DOMAINS.includes(domain) || domain.endsWith(".test"); // parse-only: an email address's domain
}

/** A crew avatar for email clients: a solid-color disc with the initial (no images). */
function avatarHtml(agentType: string): string {
  const member = crewByAgentType(agentType);
  const color = member?.gradient[0] ?? "#64748b";
  const initial = member?.name.charAt(0) ?? "•";
  return `<span style="display:inline-block;width:24px;height:24px;line-height:24px;border-radius:50%;background:${esc(color)};color:#ffffff;font-size:11px;font-weight:700;text-align:center;vertical-align:middle;flex:none">${esc(initial)}</span>`;
}

function rowHtml(agentType: string, body: string): string {
  return `<div style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid #eef1f5;font-size:13px;color:#2a3342">${avatarHtml(agentType)}<div style="min-width:0">${body}</div></div>`;
}

const sectionLabelHtml = (label: string): string =>
  `<div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:#5b6572;margin:16px 0 4px">${label}</div>`;

/**
 * The email rendering of the briefing, structure modeled on the mockup's Email
 * view (daily-briefing.html): opener paragraph, "your crew did N things" rows with
 * initial-disc avatars, "needs your yes" rows, today's plan, the week strip, one CTA
 * into the app. Same visual language as renderBrandedEmail (server/mail.ts):
 * brand-colored header, white body, quiet footer, but hand-built because the
 * branded shell only wraps escaped plain text and this body is structured rows.
 */
export function renderBriefingEmail(
  p: BriefingPayload,
  brand: EmailBrand,
): { subject: string; html: string; text: string } {
  const yes = p.needsYes.length;
  const subject = yes
    ? `Your morning briefing: ${yes} thing${yes === 1 ? "" : "s"} need${yes === 1 ? "s" : ""} your yes`
    : `Your morning briefing: ${p.since.length ? `${p.since.length} thing${p.since.length === 1 ? "" : "s"} done since yesterday` : "all quiet"}`;

  const primary = /^#[0-9a-fA-F]{6}$/.test(String(brand.colorPrimary ?? "")) ? String(brand.colorPrimary) : "#4f46e5"; // parse-only: a hex colour
  const name = esc(brand.businessName || "");
  const appUrl = ENV.publicUrl.replace(/\/+$/, ""); // parse-only: a URL's trailing slash

  const sinceRows = p.since.length
    ? p.since.map((s) => rowHtml(
        s.agentType,
        `<b>${esc(crewName(s.agentType))}</b> ${esc(s.line)}${s.outcome ? `<div style="color:#177a4a;font-weight:600;font-size:12px;margin-top:2px">${esc(s.outcome)}</div>` : ""}`,
      )).join("")
    : `<div style="padding:8px 0;font-size:13px;color:#5b6572">Quiet day: nothing new since yesterday.</div>`;

  const yesRows = yes
    ? p.needsYes.map((n2) => rowHtml("system", `${esc(n2.label)}`)).join("")
    : "";

  const todayRows = p.today.length
    ? p.today.map((t) => rowHtml(t.agentType, `<b>${esc(crewName(t.agentType))}</b> ${esc(t.line)}`)).join("")
    : `<div style="padding:8px 0;font-size:13px;color:#5b6572">Nothing on the calendar today.</div>`;

  const stat = (v: string | number, label: string) =>
    `<td style="background:#f7f9fb;border:1px solid #eef1f5;border-radius:10px;padding:10px;text-align:center"><div style="font-size:18px;font-weight:700;color:#141b26">${esc(v)}</div><div style="font-size:10.5px;color:#5b6572;margin-top:2px">${esc(label)}</div></td>`;
  const weekCells: string[] = [];
  if (p.week.newCustomers !== undefined) weekCells.push(stat(p.week.newCustomers, "New contacts"));
  if (p.week.callsHandled !== undefined) weekCells.push(stat(p.week.callsHandled, "Calls handled"));
  if (p.week.rating != null) weekCells.push(stat(`${p.week.rating}★`, "Avg rating"));
  if (p.week.promosSent !== undefined) weekCells.push(stat(p.week.promosSent, "Campaigns"));
  const weekStrip = weekCells.length
    ? `${sectionLabelHtml("Your week so far")}<table role="presentation" width="100%" cellpadding="0" cellspacing="4" style="border-collapse:separate"><tr>${weekCells.join("")}</tr></table>`
    : "";

  // Your list, in the email. Each row is a link into the queue rather than a button:
  // a one-tap execute has to be pressed inside the app where the result is visible, and
  // an execute link in an email can be fired by a scanner before the owner ever sees it.
  const listItems = p.yourList ?? [];
  const listRows = listItems.map((t) => {
    const colour = t.level === "urgent" ? "#c2410c" : t.level === "soon" ? "#b45309" : "#5b6572";
    return `<div style="padding:8px 0;border-top:1px solid #eef1f5;font-size:13px;color:#2a3342">
      <b>${esc(t.title)}</b>
      <div style="color:${colour};font-size:12px;margin-top:2px">${esc(t.reason)}${t.captured ? " · you mentioned this" : ""}</div>
    </div>`;
  }).join("");

  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;background:#f4f5f7">
  <div style="background:${primary};padding:20px 24px;text-align:center">
    <span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:.2px">${name}</span>
    <div style="color:#ffffff;opacity:.85;font-size:12px;margin-top:2px">Your morning briefing · from Jett, your Account Manager</div>
  </div>
  <div style="background:#ffffff;padding:22px 24px 10px;color:#1f2937">
    ${p.opener ? `<p style="margin:0 0 6px;font-size:14px;line-height:1.55;color:#2a3342">${esc(p.opener)}</p>` : ""}
    ${sectionLabelHtml(p.since.length ? `Your crew did ${p.since.length} thing${p.since.length === 1 ? "" : "s"}` : "Since yesterday")}
    ${sinceRows}
    ${yes ? `${sectionLabelHtml(`${yes} thing${yes === 1 ? "" : "s"} need${yes === 1 ? "s" : ""} your yes`)}${yesRows}` : ""}
    ${sectionLabelHtml("Today's plan")}
    ${todayRows}
    ${listItems.length ? `${sectionLabelHtml(`Your list (${listItems.length})`)}${listRows}` : ""}
    ${weekStrip}
    <p style="margin:18px 0 0;font-size:14px;line-height:1.55;color:#2a3342"><b>${esc(MORNING_ASK)}</b> Reply in the app and it is kept in your knowledge.</p>
    <a href="${esc(appUrl)}" style="display:block;text-align:center;background:${primary};color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:12px;border-radius:10px;margin:18px 0 8px">${yes ? "Review &amp; approve" : "Open your dashboard"} &rarr;</a>
  </div>
  <div style="padding:16px 24px;color:#8a94a6;font-size:11px;line-height:1.5;text-align:center">
    ${name ? `<div style="font-weight:600;color:#6b7280">${name}</div>` : ""}
    <div style="margin-top:6px">You're getting this because your crew runs daily. Reply to this email to reach us.</div>
  </div>
</div>`;

  return { subject, html, text: renderBriefingText(p) };
}
