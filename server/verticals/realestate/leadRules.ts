/**
 * A LEAD'S RULES, READ BY EVERY PART OF THE APP THAT SHOWS ONE (New feature 63; moved here from leads.ts when the lead
 * tool was rebuilt on the descriptions, 10-18): a lead's name, its line, when it is quiet or due, its steps said, who sends
 * him work, its row on Today, its gaps for "what's waiting on me", a task on a lead's day taken as its next step, and the
 * lead written through its stores. Nothing here is a tool: the lead's own operations are on its description
 * (entities/leadOps.ts), its lists its views (entities/leadViews.ts).
 */
import { addContact } from "../../contacts";
import { isoLocalTime } from "./isoDay";
import { retryNote } from "./typedArgs";
import { forClaude as claudeNote } from "../../whichOne";
import { namePossessive } from "../../../shared/possessive";
import type { Who } from "../../today";
import { LEAD_STEPS, LEAD_SOURCES, type LeadSource, type LeadStep } from "./entities/lead";
import { OPEN_STEPS, leadRows, saveLead as saveLeadRow, type Lead, type OpenLead } from "./leadStore";
import { DEAL_KIND_SAID } from "./entities/vocabularies";
/** A read or write here that failed: logged with what it was, and handed back as null for the caller to SAY (G8). */
export const failedTo = (what: string) => (e: unknown): null => {
  console.error(`[lead] ${what}: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  return null;
};

export const LEAD_PREFIX = "Lead: ";
export { LEAD_STEPS, LEAD_SOURCES, type LeadStep, type LeadSource };
export type { Lead, OpenLead };
/** Days with no touch before an open lead has gone quiet. */
export const LEAD_QUIET_DAYS = 14;
const DAY_MS = 86_400_000;

export const STEP_SAY: Record<LeadStep, string> = {
  new: "new", first_call: "first call", meeting: "meeting", proposal: "proposal", signed: "signed", lost: "lost",
};
export const SOURCE_SAY: Record<LeadSource, string> = {
  referral: "a referral", relationship: "a relationship", sign: "a sign", inbound: "came in on its own", prospecting: "prospecting", repeat: "a repeat client",
};
/** A deal's kind in his words: the one list (vocabularies.ts DEAL_KIND_SAID, from shared/dealWords.ts). */
export const KIND_SAY: Record<string, string> = DEAL_KIND_SAID;

// ── Pure ─────────────────────────────────────────────────────────────────────────

export const isOpenLead = (l: Pick<Lead, "step"> & { closed?: boolean }) => !l.closed && l.step !== "signed" && l.step !== "lost";
export const days = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
export const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
/** "14:00" as "2:00 PM". Pure. */
export const sayClock = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
/** The next step's day, and its time when one is kept. Pure. */
export const sayNextOn = (l: Pick<Lead, "nextStepOn" | "nextStepAt">) =>
  l.nextStepOn ? `${sayDay(l.nextStepOn)}${l.nextStepAt ? ` at ${sayClock(l.nextStepAt)}` : ""}` : "";
/**
 * The next step's day and time as he reads it, in the business's zone: "Tue, Oct 13 at 2:00 PM PDT",
 * or "Tue, Oct 13" for a day alone. Pure.
 */
export function sayNextWhen(l: Pick<Lead, "nextStepOn" | "nextStepAt">, tz: string): string {
  if (!l.nextStepOn) return "";
  const day = new Date(`${l.nextStepOn}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const at = l.nextStepAt ? isoLocalTime(`${l.nextStepOn}T${l.nextStepAt}`, tz) : null;
  if (!at) return day;
  return `${day} at ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: tz })}`;
}


// rule4-ok: a lead's name in a line: its company with its person, else whichever is named; a line's words
export const leadName = (l: Pick<Lead, "client" | "company">) => (l.company && l.client ? `${l.company} (${l.client})` : l.company || l.client);

/** Quiet: open, and no touch for `quietDays` or more. Pure. */
export function isQuietLead(l: Lead & { closed?: boolean }, today: string, quietDays = LEAD_QUIET_DAYS): boolean {
  return isOpenLead(l) && days(l.lastTouchOn, today) >= quietDays;
}
/** A next step whose day has come. Pure. */
export function isDueLead(l: Lead & { closed?: boolean }, today: string): boolean {
  return isOpenLead(l) && !!l.nextStepOn && l.nextStepOn <= today;
}

/**
 * THE NEXT STEPS OF OPEN LEADS WHOSE DAY FALLS IN A WINDOW (the bridge's new-name Flow 3, 10-08: "ping me Tuesday
 * to chase him" put the chase on the lead for Tuesday, and "what's due next week?" listed only a task and said
 * one thing "with no due date could not be placed": the lead itself). Each as one line, earliest first. Days
 * compared as YYYY-MM-DD; nothing is read from words.
 */
/**
 * A TASK FOR A LEAD'S DEAL ON THE LEAD'S NEXT-STEP DAY IS THAT STEP (the realtor's #3525 and #3526: a follow-up made as a
 * task and kept as the lead's next step was listed twice on Today). The open lead of that deal whose next step falls on
 * the task's day takes the task's words (and its time, when one was given) as its next step; nothing else is filed.
 * Null when the deal has no open lead or its step is on another day. Compared by the deal's id and the day only.
 */
export async function taskAsLeadStep(businessId: number, dealId: number, task: { title: string; day: string; at?: string }, tz: string): Promise<string | null> {
  const lead = (await leadsOf(businessId, { dealId: [dealId], step: OPEN_STEPS })).find((l) => isOpenLead(l));
  if (!lead || lead.nextStepOn !== task.day) return null;
  // Claude said it IS the lead's step (#101): the step stays as it is on file, his words never written over it; nothing more is filed.
  return `"${lead.nextStep ?? task.title}" is already the next step on the lead ${leadName(lead)}, ${sayNextWhen(lead, tz)}, so no second reminder was made.`;
}

/** One line: the lead, its step, the last touch, what is next. Pure. */
export function leadLine(l: Lead, today: string): string {
  const quiet = days(l.lastTouchOn, today);
  return [
    `${leadName(l)}: ${STEP_SAY[l.step]}`,
    l.referrer ? `referred by ${l.referrer.name}` : l.source ? SOURCE_SAY[l.source] : "",
    quiet <= 0 ? "touched today" : `last touch ${quiet} day${quiet === 1 ? "" : "s"} ago`,
    l.nextStep ? `next: ${l.nextStep}${l.nextStepOn ? ` (${sayNextOn(l)})` : ""}` : "",
    agreementSpan(l),
  ].filter(Boolean).join(", ");
}

/** The agreement's days as he reads them: "agreement from Oct 1, 2026 to Sep 30, 2027"; "" with neither. Pure. */
export function agreementSpan(l: Pick<Lead, "agreement">): string {
  const days = agreementDays(l);
  return days ? `agreement ${days}` : "";
}
/** The agreement's days alone: "from Oct 1, 2026 to Sep 30, 2027"; "" with neither. Pure. */
export function agreementDays(l: Pick<Lead, "agreement">): string {
  const a = l.agreement;
  const say = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  if (!a?.startsOn && !a?.endsOn) return "";
  return [a.startsOn ? `from ${say(a.startsOn)}` : "", a.endsOn ? `to ${say(a.endsOn)}` : ""].filter(Boolean).join(" ");
}

/** Who sends him work: each referrer, the leads they sent, how many signed, how many won. Pure. */
export function referralsFrom(leads: Lead[], won: Set<number>): Array<{ name: string; sent: string[]; signed: number; won: number }> {
  const by = new Map<string, { name: string; sent: string[]; signed: number; won: number }>();
  for (const l of leads) {
    if (!l.referrer) continue;
    const key = l.referrer.contactId != null ? `c${l.referrer.contactId}` : `n${l.referrer.name.trim().toLowerCase()}`;
    const row = by.get(key) ?? { name: l.referrer.name, sent: [], signed: 0, won: 0 };
    row.sent.push(leadName(l));
    if (l.steps.some((s) => s.step === "signed")) row.signed++;
    if (won.has(l.dealId)) row.won++;
    by.set(key, row);
  }
  return Array.from(by.values()).sort((a, b) => b.sent.length - a.sent.length || b.won - a.won || a.name.localeCompare(b.name));
}

/**
 * A step said: the step itself, dated. A step backward is kept and said, so the history stays
 * honest; a step that is the one it is at already changes nothing. The next step he set (a meeting
 * on its day and time) is KEPT: a step moved is not that meeting done (the test lane's Flow 3, 10-14:
 * "sent them the proposal" wiped Tuesday's 2:00 PM meeting and never said so). The caller says it is kept. Pure.
 */
export function withStep(l: Lead, step: LeadStep, on: string): { lead: Lead; said: string } {
  if (step === l.step) return { lead: l, said: "" };
  const back = LEAD_STEPS.indexOf(step) < LEAD_STEPS.indexOf(l.step) && step !== "lost" && l.step !== "lost";
  return {
    lead: { ...l, step, steps: [...l.steps, { step, on }], lastTouchOn: on > l.lastTouchOn ? on : l.lastTouchOn },
    said: back ? `moved back from ${STEP_SAY[l.step]} to ${STEP_SAY[step]}` : `now at ${STEP_SAY[step]}`,
  };
}


// ── Rows ─────────────────────────────────────────────────────────────────────────

/** Every lead on file, newest first, read through its stores (leadStore.ts). A failed read throws, for every caller (G8;
 *  the sweep, the lead tool: a lead on file unread was taken as none, and a SECOND lead record was made for it).
 *  `filter`: the lead contract's own typed search (its step, its deal...). */
export async function leadsOf(businessId: number, filter: Record<string, unknown> | boolean = {}): Promise<OpenLead[]> {
  return leadRows(businessId, typeof filter === "object" ? filter : {});
}

/** A lead's task's title: what he reads on his list. */
export const titleOf = (l: Lead) => `${LEAD_PREFIX}${leadName(l)}`.slice(0, 512);

/**
 * The lead written through its stores (leadStore.ts saveLead): its task and its rows in one transaction; a lead signed or
 * lost finishes its task through the one door to done (one Done line, who and when). False: another write came first,
 * nothing was written (the caller says so; he asks again).
 */
export async function saveLead(businessId: number, lead: Lead, existing: OpenLead | null, close: boolean,
  /** Who closed it, when it closes (today.ts Who): kept on the task and its Done line, as every other completion is. */
  who: Who | null,
  deal: { id: number; title: string },
  said?: string,
): Promise<boolean> {
  const saved = await saveLeadRow(businessId, lead, existing, { close, who, title: titleOf(lead), deal, said });
  return saved.ok;
}


export const same = (a: string | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();

export type Contact = { id: number; name: string; email?: string | null; phone?: string | null };

/**
 * THE PERSON ON A LEAD IS TIED TO THE COMPANY HE NAMED WITH THEM (the realtor's #3764): through the contact entities
 * (contactEntities.ts, migration 0030), by record ids. The company is the contact with exactly that whole name, or
 * added. Says what landed, plainly, and what did not; the lead is kept either way.
 */
export async function tieToCompany(businessId: number, person: Contact, personNew: boolean, company: string, contacts: Contact[]): Promise<string> {
  const inBook = `${person.name} is ${personNew ? "now " : ""}in your contacts`;
  const named = contacts.filter((c) => c.id !== person.id && same(c.name, company));
  if (named.length > 1) return `- ${inBook}, not tied to ${company}: more than one contact is called ${company}.`;
  let entity = named[0] ?? null;
  let entityNew = false;
  if (!entity) {
    const made = await addContact(businessId, { name: company }, { source: "manual" }).catch(failedTo(`biz=${businessId}: the company could not be added to contacts`)) as { id?: number } | null;
    if (!made?.id) return `- ${inBook}, not tied to ${company}: ${company} could not be added to your contacts just now.`;
    entity = { id: made.id, name: company };
    entityNew = true;
  }
  const { setEntityLink } = await import("../../contactEntities");
  const ok = await setEntityLink(businessId, person.id, entity.id, "", false, undefined, null).catch(failedTo(`biz=${businessId}: the tie to the company could not be saved`));
  return ok ? `- ${inBook}, tied to ${entity.name}${entityNew ? " (added to your contacts as a company)" : ""}.`
    : `- ${inBook}, not tied to ${entity.name}: the tie could not be saved just now.`;
}


// ── Today and the cross-book reader ─────────────────────────────────────────────

/** A lead's row on Today: one line, from the lead as read through its store (todayContext). */
export function leadTodayLine(lead: Lead, today: string): string {
  return `Lead: ${leadLine(lead, today)}`;
}

/** Quiet leads and next steps that are due, for "what's waiting on me". Counted from the rows. */
export async function leadGaps(businessId: number, today: string): Promise<Array<{ key: string; priority: "overdue" | "aging"; count: number; said: string; names: string[]; next: { tool: string | null; say: string; press?: string; label?: string } }>> {
  const open = (await leadsOf(businessId, { step: OPEN_STEPS })).filter((l) => isOpenLead(l));
  const out = [];
  const due = open.filter((l) => isDueLead(l, today));
  if (due.length) out.push({
    key: "lead-step-due", priority: "overdue" as const, count: due.length,
    said: `${due.length} lead${due.length === 1 ? " has" : "s have"} a next step due`, names: due.map(leadName),
    next: { tool: "change_record", say: claudeNote("change_record kind lead op record on the lead's #id, with note (what happened) and nextStep, as he gives them, records it.") },
  });
  const quiet = open.filter((l) => isQuietLead(l, today) && !isDueLead(l, today));
  if (quiet.length) out.push({
    key: "lead-quiet", priority: "aging" as const, count: quiet.length,
    said: `${quiet.length} lead${quiet.length === 1 ? " has" : "s have"} gone ${LEAD_QUIET_DAYS} days without a touch`, names: quiet.map(leadName),
    next: { tool: "change_record", say: claudeNote(`change_record kind lead op record on the lead's #id, with step "lost" and note (why), closes one he says is lost.`), press: "Which leads have gone quiet?", label: "Quiet leads" },
  });
  return out;
}

