/**
 * LEASING A VACANCY: ITS RULES, SHARED BY EVERY PART OF THE APP THAT SHOWS ONE (New features 47 and 48; the leasing tools'
 * operations moved to the descriptions, 10-18: a vacancy's and a prospect's ops are entities/leasingOps.ts, their lists
 * entities/leasingViews.ts). What stays here: reading and saving a vacancy through its stores, what is hot, quiet and due,
 * a signing's release of the others and its undoing, the held message to a prospect, and a showing following its calendar
 * entry. EVERY PROSPECT, FROM FIRST ENQUIRY TO SIGNED LEASE, AND THEIR SHOWINGS
 * (New features 47 and 48; the plan is
 * Next Phase - Planning Phase/PLAN-new-features-47-48-leasing-a-vacancy.md).
 *
 * One task per vacancy ("Leasing: Suite B, 1290 Raywood"), the way a move-in is kept: it sits
 * on Today, on the web and the phone, until the suite is leased. The vacancy, its prospects, their
 * notes and their showings are rows of their own, every fact a typed column (G3.5 R2: entities/leasing.ts,
 * written and read only through leasingStore.ts). Claude fills typed fields; a stage or a prospect that
 * is not on the list is said, never guessed, and only what the owner said is kept.
 *
 * NOTHING HERE SENDS. A confirmation, a reminder or a follow-up is a HELD draft on a task of its
 * own: it goes only when the owner's yes is read by approve_send, for the one draft that yes
 * names, on an account armed to send (heldSend.ts). Nothing is timed. The calendar entry a
 * showing makes carries no email and no number, so nothing can be sent from it either.
 *
 * A prospect is not added to Customers: a stranger asking about a suite is not a marketing
 * contact, and a campaign to "all customers" must never reach them.
 */
import { backgroundWriteFailed } from "../../notRead";
import { zoneOf as zoneOfBiz } from "./zone";
import { forClaude } from "../../whichOne";
import { randomUUID } from "node:crypto";
import { getBusinessById, insertFeedItem } from "../../db";
import { setAppointmentStatus } from "../../appointmentBook";
import type { AppointmentStatus } from "../../entities/horizontal/appointment";
import { RefusedWrite } from "../../entities/store";
import { inOneTransaction } from "../../tenant";
import { LEASING_STAGES, SHOWING_STATUSES } from "./entities/leasing";
import { addToLog, closeHeld, createVacancy, heldForProspects, heldTasks, readVacancies, saveVacancy, tieToProspect, type ProspectHeld } from "./leasingStore";
import { formatInZone, safeZone, wallClockToUtc } from "../../timezone";
import { agentTypeFor } from "../../../shared/workOwners";
import { withoutEmDashes } from "../../../shared/noDashes";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { heldRowsOf, insertHeldTask } from "./heldSendStore";
import { unitKey } from "./units";

export type Biz = { id: number; name: string; timezone?: string | null; email?: string | null };

export const LEASING_TITLE_PREFIX = "Leasing: ";
/** Where a prospect stands, and where a showing stands: the contracts' own lists (entities/leasing.ts), never a second spelling. */
export const STAGES = LEASING_STAGES;
export type Stage = (typeof STAGES)[number];
export const SHOWING_STATES = SHOWING_STATUSES;
export type ShowingState = (typeof SHOWING_STATES)[number];
export const VIEWS = ["all", "hot", "quiet", "due", "enquiries"] as const;
export type View = (typeof VIEWS)[number];

export type Showing = {
  id: number; at: string; minutes: number; status: ShowingState; access?: string; feedback?: string;
  /** Its entry on the calendar, kept in step with its status. */
  appointmentId?: number;
  /** The task holding its confirmation, withdrawn when the showing is cancelled or moved. */
  holdTaskId?: number;
  /** The day it was cancelled because another prospect leased the vacancy (Bug 235): said if the vacancy opens again. */
  releasedOn?: string;
  /** Its row's #id (leasingStore.ts); none on a showing not yet written. */
  rowId?: number;
};
export type Prospect = {
  id: number; name: string; company?: string; email?: string; phone?: string;
  /** What they need and how they heard, in the owner's words (or the web form's own). */
  need?: string; source?: string; leadId?: number;
  stage: Stage; nextStep?: string; nextStepOn?: string;
  addedOn: string; lastTouchOn: string; lostWhy?: string;
  notes: Array<{ on: string; text: string }>;
  showings: Showing[];
  /** Written onto the vacancy by a signing, for a company that never enquired there: the signing itself, not an enquiry. */
  bySigning?: boolean;
  /**
   * Marked lost because another prospect signed for the vacancy (break 62, 10-05): who signed, and
   * where this one stood before, so a signing that falls through puts them back as they were.
   */
  releasedBy?: { signerId: number; stage: Stage; lostWhy?: string; nextStep?: string; nextStepOn?: string };
  /** The listing deal whose signing marked them signed (typed: never read from the note it also writes). */
  signedDealId?: number;
  /** The listing deal whose signing of them fell through. */
  fellThroughDealId?: number;
  /** Their row's #id (leasingStore.ts): what the messages held for them are tied to. None on a prospect not yet written. */
  rowId?: number;
};
export type Leasing = { propertyId: number; propertyLabel: string; unit: string; prospects: Prospect[] };
/** A vacancy as read from its store: `recordId` and `version` are what its write checks (none on one built in memory). */
export type OpenLeasing = Leasing & { taskId: number; closed: boolean; recordId?: number; version?: number };

/** Days without a touch before an open prospect counts as quiet. */
export const QUIET_DAYS = 7;
/** A showing within this many days makes a prospect hot. */
export const HOT_SHOWING_DAYS = 7;
/** How far back a web enquiry not yet on a vacancy is listed. */
export const ENQUIRY_DAYS = 14;
export const DAY_MS = 86_400_000;
export const DEFAULT_MINUTES = 30;

// ── Reading (pure) ───────────────────────────────────────────────────────────────


/** The next step we set ourselves when a showing is booked. Only this one is ever cleared by us. */
export const AUTO_FOLLOW_UP = "Follow up after the showing";

/** Still in play: not signed, not lost. */
export const isOpen = (p: Prospect): boolean => p.stage !== "signed" && p.stage !== "lost";

/**
 * WHETHER A VACANCY'S ENQUIRER IS A COMPANY ON A DEAL. A vacancy's prospects are kept in the leasing task's own data
 * with no contact id (a prospect added to a vacancy is added to nobody's contacts), so only here is a company still compared by its name:
 * the same words once punctuation, case, a leading "the" and a company ending are set aside, or the shorter's two or
 * more words in a row inside the other's. Used only to mark the signer's own row signed and to not write to one
 * company twice; never to pick a deal, a contact or a party (g9a). Pure.
 */
const ENDING_WORDS = ["llc", "inc", "incorporated", "corp", "corporation", "co", "company", "ltd", "limited", "lp", "llp", "pllc", "pc"];
const enquirerWords = (s: string | null | undefined): string[] => {
  // remaining: a typed contactId on each vacancy prospect (task JSON, group A) replaces comparing an enquirer's name to a deal's company
  const all = String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  const words = [...all];
  // remaining: a typed contactId on each vacancy prospect (task JSON, group A) replaces comparing an enquirer's name to a deal's company
  while (words.length > 1 && ENDING_WORDS.includes(words[words.length - 1])) words.pop();
  if (words.length > 1 && words[0] === "the") words.shift();
  return words;
};
export function enquirerIsCompany(enquirer: string | null | undefined, company: string | null | undefined): boolean {
  const [x, y] = [enquirerWords(enquirer), enquirerWords(company)];
  if (!x.length || !y.length) return false;
  if (x.length === y.length) return x.every((w, i) => y[i] === w);
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (short.length < 2) return false;
  for (let i = 0; i + short.length <= long.length; i++) if (short.every((w, k) => long[i + k] === w)) return true;
  return false;
}

/** A day ("2026-10-01") in a time zone, from an instant. */
export const dayIn = (at: Date | number, tz: string): string => new Date(at).toLocaleDateString("en-CA", { timeZone: tz });
const daysBetween = (fromDay: string, toDay: string): number => Math.round((Date.parse(`${toDay}T12:00:00Z`) - Date.parse(`${fromDay}T12:00:00Z`)) / DAY_MS);

/** The next showing still booked and ahead of now. */
export function nextShowing(p: Prospect, nowMs: number): Showing | null {
  return p.showings.filter((s) => s.status === "booked" && Date.parse(s.at) >= nowMs).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] ?? null;
}
/** A showing whose time has passed with no outcome recorded. */
export function showingsAwaitingOutcome(p: Prospect, nowMs: number): Showing[] {
  return p.showings.filter((s) => s.status === "booked" && Date.parse(s.at) < nowMs);
}

/** Hot: touring, applied or negotiating, or a showing within the week (or the days Claude passed). */
export function isHot(p: Prospect, nowMs: number, showingDays = HOT_SHOWING_DAYS): boolean {
  if (!isOpen(p)) return false;
  if (p.stage === "touring" || p.stage === "applied" || p.stage === "negotiating") return true;
  const next = nextShowing(p, nowMs);
  return !!next && Date.parse(next.at) - nowMs <= showingDays * DAY_MS;
}
/** Quiet: open, nothing for a week (or the days Claude passed), and no showing ahead. */
export function isQuiet(p: Prospect, today: string, nowMs: number, quietDays = QUIET_DAYS): boolean {
  return isOpen(p) && daysBetween(p.lastTouchOn, today) >= quietDays && !nextShowing(p, nowMs);
}
/** Due: a next step whose day is today or has passed. */
export function isDue(p: Prospect, today: string): boolean {
  return isOpen(p) && !!p.nextStepOn && p.nextStepOn <= today;
}

export const sayDay = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
export const STAGE_WORD: Record<Stage, string> = { new: "new", contacted: "contacted", touring: "touring", applied: "applied", negotiating: "negotiating", signed: "signed", lost: "lost" };

/** One prospect as the owner reads it. Pure. */
export function sayProspect(p: Prospect, tz: string, nowMs: number): string {
  const who = `${p.name}${p.company ? ` (${p.company})` : ""}`;
  const next = nextShowing(p, nowMs);
  const parts = [
    STAGE_WORD[p.stage],
    // The day they enquired, on file as the day they were added (the test lane's T3 Q3, 10-13: the list had no day).
    p.addedOn ? `enquired ${sayDay(p.addedOn)}` : "",
    p.need ? `needs: ${p.need}` : "",
    p.source ? `heard: ${p.source}` : "",
    next ? `showing ${formatInZone(new Date(next.at), tz)}` : "",
    p.nextStep ? `next: ${p.nextStep}${p.nextStepOn ? ` (${sayDay(p.nextStepOn)})` : ""}` : "",
    `last touch ${sayDay(p.lastTouchOn)}`,
    p.stage === "lost" && p.lostWhy ? `why: ${p.lostWhy}` : "",
    [p.phone, p.email].filter(Boolean).join(", "),
  ].filter(Boolean);
  return `- prospect ${p.id}: ${who} · ${parts.join(" · ")}`;
}

/**
 * "Suite 200, 100 Test Way". When the building's row was opened from a listing's address that
 * already names the suite ("100 Test Way, Suite 200"), the suite is said once, not twice (Bug 299).
 */
export const vacancyLabel = (l: Pick<Leasing, "unit" | "propertyLabel">): string => {
  if (!l.unit) return l.propertyLabel;
  const key = unitKey(l.unit);
  const parts = l.propertyLabel.split(",").map((x) => x.trim());
  // parse-only: address format: a suite part of the label
  const rest = parts.filter((x) => !(/^(?:suite|ste\.?|unit|apt\.?|#)\s*\S/i.test(x) && unitKey(x) === key));
  return `${l.unit}, ${rest.join(", ")}`;
};

// ── The day and the time of a showing ────────────────────────────────────────────

const realDay = (y: number, mo: number, d: number): boolean => { const t = new Date(Date.UTC(y, mo - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d; };

/**
 * WHEN A SHOWING IS: CLAUDE'S DATE AND TIME, CHECKED FOR SHAPE (the owner, 10-05: no pattern code reads
 * his words). Claude turns "Thursday at 2pm" into the local date and time, YYYY-MM-DDTHH:MM, in his time
 * zone; code checks only that it is that shape, a real day, and not past, and books exactly it. Pure.
 */
export function showingAt(when: string, tz: string, now: Date = new Date()): { ok: true; at: Date } | { ok: false; ask: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(when.trim());
  // He reads that nothing was booked; how the time came and the form it takes are for Claude alone (notKept.ts).
  if (!m) return { ok: false, ask: `Nothing was booked: the time of the showing could not be kept.\n\n${forClaude(`when came as "${when.trim()}". Pass when as the showing's local date and time, YYYY-MM-DDTHH:MM in his time zone (for "Thursday at 2pm": that Thursday, T14:00). A day or a time he did not say is asked of him, never filled. Then call change_record kind leasingProspect op book again now with it.`)}` };
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (!realDay(y, mo, d) || h > 23 || mi > 59) return { ok: false, ask: `${when} is not a real date and time. Nothing was booked.` };
  const at = wallClockToUtc(y, mo, d, h, mi, tz);
  if (at.getTime() <= now.getTime()) return { ok: false, ask: `${when} has already passed. Nothing was booked.` };
  return { ok: true, at };
}

/** A map link for directions: a plain link, it costs nothing. */
export const mapLink = (address: string): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

// ── What is outstanding (pure) ───────────────────────────────────────────────────

/** The shared shape of an outstanding item (server/gaps.ts): past due, or gone quiet. */
export type LeasingGap = { key: string; priority: "overdue" | "aging"; count: number; said: string; names: string[]; next: { tool: string; say: string } };

/**
 * Counted from the rows: a showing that is past with no outcome, a next step that is due, a
 * prospect gone quiet. A showing that is still ahead is not outstanding: it is on the calendar.
 * `said` states the count; the names are the renderer's to print, once (server/gaps.ts).
 */
export function leasingGapsFrom(leasings: OpenLeasing[], nowMs: number, tz: string): LeasingGap[] {
  const today = dayIn(nowMs, tz);
  const open = leasings.filter((l) => !l.closed);
  const each = <T>(pick: (p: Prospect, l: OpenLeasing) => T[]): T[] => open.flatMap((l) => l.prospects.flatMap((p) => pick(p, l)));
  const who = (p: Prospect, l: OpenLeasing) => `${p.name} on ${vacancyLabel(l)}`;
  const out: LeasingGap[] = [];

  // One line for each showing, so two past showings on one prospect are two.
  const past = each((p, l) => (isOpen(p) ? showingsAwaitingOutcome(p, nowMs).map((sh) => `${who(p, l)}, ${formatInZone(new Date(sh.at), tz)}`) : []));
  if (past.length) out.push({
    key: "showing-no-outcome", priority: "overdue", count: past.length, names: past,
    said: `${past.length} showing${past.length === 1 ? " has" : "s have"} happened with no outcome recorded:`,
    next: { tool: "change_record", say: forClaude(`change_record kind leasingProspect op update on the prospect's #id, with showing "done", feedback and the next step he gives, records how it went.`) },
  });
  const due = each((p, l) => (isDue(p, today) ? [`${who(p, l)}: ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ p.nextStep ?? "next step"}`] : []));
  if (due.length) out.push({
    key: "prospect-step-due", priority: "overdue", count: due.length, names: due,
    said: `${due.length} prospect next step${due.length === 1 ? " is" : "s are"} due:`,
    next: { tool: "query_records", say: forClaude(`draft_prospect_message with each prospect's #id drafts each message, held for his yes.`) },
  });
  const quietOnes = each((p, l) => (isQuiet(p, today, nowMs) && !isDue(p, today) ? [{ p, l }] : []));
  const quiet = quietOnes.map(({ p, l }) => who(p, l));
  if (quiet.length) out.push({
    key: "prospect-quiet", priority: "aging", count: quiet.length, names: quiet,
    said: `${quiet.length} prospect${quiet.length === 1 ? " has" : "s have"} gone quiet (no touch in ${QUIET_DAYS} days):`,
    // By ids, never a name (G3.14d).
    next: { tool: "draft_prospect_message", say: forClaude(`draft_prospect_message {"prospectId":${/* rule4-ok: an id that matches no record when none is kept, never said */ quietOnes[0].p.rowId ?? 0},"kind":"follow_up","message":"<the message>"} drafts a follow-up to ${quietOnes[0].p.name}, held for his yes.`) },
  });
  return out;
}

// ── The store ────────────────────────────────────────────────────────────────────

/**
 * Every vacancy on file. A read that fails THROWS, always (G8, the owner, 10-17): a moment's database trouble read
 * as "no vacancies" and a second one was opened for the same suite. `_strict` is kept for callers that still pass it.
 */
export async function leasings(businessId: number, _strict?: boolean): Promise<OpenLeasing[]> {
  // Its own rows only, through its stores (G3.5 R2): the vacancy, its prospects, their notes and showings, typed.
  return readVacancies(businessId);
}

/**
 * A vacancy written back through its stores (leasingStore.ts saveVacancy): only what moved, each change logged, only on the
 * version read (a write since is refused, nothing written), and the task done while one of its prospects is signed.
 */
export async function save(businessId: number, l: OpenLeasing, op = "leasing"): Promise<void> {
  await saveVacancy(businessId, l, op);
}

/** The note a prospect is given when a listing's deal signed them, for him to read; the deal itself is typed (signedDealId). */
const signedBy = (dealId: number) => `signed on deal #${dealId}`;
/** A prospect a signing wrote onto the vacancy (the company that signed was not on it): the signing itself, not someone who enquired. Pure. */
export const madeBySigning = (p: Partial<Pick<Prospect, "bySigning">>): boolean =>
  // Typed, on every prospect (G3.5 R2): a row from before the mark existed is typed once by the copy script
  // (drizzle/pending/g3-5-leasing-copy.ts), never told apart here by the words of its note.
  p.bySigning === true;

/**
 * A LISTING'S DEAL WAS SIGNED (Improvement 66): its vacancy is leased to that company. The
 * company's own prospect on the vacancy is marked signed when it is there (`same` says whether
 * a prospect is that company); otherwise one is added, so the vacancy says who took it. The
 * mark names the deal. A vacancy with a signed prospect is closed (save, above).
 */
export async function leaseVacancyTo(businessId: number, l: OpenLeasing, who: string, dealId: number, today: string, same: (name: string) => boolean): Promise<void> {
  const theirs = l.prospects.find((p) => isOpen(p) && (same(p.name) || (!!p.company && same(p.company))));
  if (theirs) {
    theirs.stage = "signed";
    theirs.lastTouchOn = today;
    // Our own follow-up ends with the signing (Bug 181; break 62, 10-05: the one who signed kept "Follow up after the showing").
    if (theirs.nextStep === AUTO_FOLLOW_UP) { delete theirs.nextStep; delete theirs.nextStepOn; }
    theirs.notes.push({ on: today, text: signedBy(dealId) });
    theirs.signedDealId = dealId;
  } else {
    l.prospects.push({ id: Math.max(0, ...l.prospects.map((x) => x.id)) + 1, name: who, stage: "signed", addedOn: today, lastTouchOn: today, notes: [{ on: today, text: signedBy(dealId) }], showings: [], bySigning: true, signedDealId: dealId });
  }
  await save(businessId, l, "lease_vacancy");
}

/** The signing fell through: the prospect that deal marked signed is back in negotiation, and the vacancy reopens. False when this vacancy holds no such mark. */
export async function unleaseVacancy(businessId: number, l: OpenLeasing, dealId: number, today: string): Promise<boolean> {
  // The deal that signed them, typed (G3.5 R2): never found by the note it also wrote.
  const marked = l.prospects.filter((p) => p.stage === "signed" && p.signedDealId === dealId);
  if (!marked.length) return false;
  for (const p of marked) {
    p.stage = "negotiating";
    p.lastTouchOn = today;
    p.notes.push({ on: today, text: `the signing on deal #${dealId} fell through` });
    delete p.signedDealId;
    p.fellThroughDealId = dealId;
  }
  await save(businessId, l, "unlease_vacancy");
  return true;
}

/**
 * A NEW VACANCY: its task and its row, made together through their stores (leasingStore.ts createVacancy), the task's id
 * the one its create returned. A refusal or a failed write THROWS (G8): nothing is half-made.
 */
export async function newVacancy(businessId: number, fresh: Leasing): Promise<OpenLeasing> {
  return createVacancy(businessId, fresh, {
    title: `${LEASING_TITLE_PREFIX}${vacancyLabel(fresh)}`,
    description: `Everyone who has enquired about ${vacancyLabel(fresh)}, with where each stands and the next step. It stays here until the space is leased.`,
  });
}

/**
 * A VACANCY OPENED WITH NOBODY ON IT YET (New feature 73): a unit that has been turned goes on
 * the market before anyone enquires. The one already open for that unit is that vacancy, not a
 * second one (the same unit match adding a prospect uses). Null when it could not be read or
 * written; nothing is half-made.
 */
export async function openVacancy(businessId: number, p: { id: number; address: string }, unit: string): Promise<{ taskId: number; recordId?: number; label: string; fresh: boolean; /** The one found is the building's, with no suite on it. */ wholeBuilding?: boolean } | null> {
  let all: OpenLeasing[];
  try { all = await leasings(businessId, true); } catch { return null; }
  const inBuilding = all.filter((x) => !x.closed && x.propertyId === p.id);
  // "Suite 100", "suite 100" and "100" are one unit (units.ts), so a turn never opens a second vacancy for it.
  const here = inBuilding.find((x) => same(x.unit, unit) || unitKey(x.unit) === unitKey(unit));
  if (here) return { taskId: here.taskId, recordId: here.recordId, label: vacancyLabel(here), fresh: false };
  // A vacancy open for the building with no suite said may be this space: a second is not opened
  // beside it without his word, the rule adding a prospect follows.
  const whole = unit ? inBuilding.find((x) => !x.unit.trim()) : undefined;
  if (whole) return { taskId: whole.taskId, recordId: whole.recordId, label: vacancyLabel(whole), fresh: false, wholeBuilding: true };
  const fresh: Leasing = { propertyId: p.id, propertyLabel: p.address, unit, prospects: [] };
  // A failed write THROWS (G8), as the insert before it did: never "opened" with nothing written.
  const task = await newVacancy(businessId, fresh);
  return { taskId: task.taskId, recordId: task.recordId, label: vacancyLabel(fresh), fresh: true };
}

/** The business's own time zone. The chat hands a tool only the id and the name (the review, 10-01). */
async function zoneOf(biz: Biz): Promise<string> {
  const tz = biz.timezone ?? ((await getBusinessById(biz.id)) as { timezone?: string | null } | null)?.timezone;
  return safeZone(tz);
}

export async function leasingGaps(businessId: number, nowMs: number, tz?: string): Promise<LeasingGap[]> {
  return leasingGapsFrom(await leasings(businessId), nowMs, tz ?? await zoneOf({ id: businessId, name: "" }));
}

/** What the Properties screen shows of a vacancy, on the web and the phone. Read only. */
export type ScreenVacancy = {
  taskId: number; propertyId: number; unit: string; label: string;
  prospects: Array<{
    id: number; name: string; company: string | null; stage: Stage; need: string | null;
    nextStep: string | null; nextStepOn: string | null; lastTouchOn: string; nextShowingAt: string | null;
    hot: boolean; quiet: boolean; due: boolean;
  }>;
};

/** The open vacancies with their open prospects, the ones that need him first. Pure. */
export function vacanciesForScreen(all: OpenLeasing[], nowMs: number, tz: string): ScreenVacancy[] {
  const today = dayIn(nowMs, tz);
  const rank = (p: ScreenVacancy["prospects"][number]): number => (p.due ? 0 : p.hot ? 1 : p.quiet ? 3 : 2);
  return all.filter((l) => !l.closed).map((l) => ({
    taskId: l.taskId, propertyId: l.propertyId, unit: l.unit, label: vacancyLabel(l),
    prospects: l.prospects.filter(isOpen).map((p) => ({
      id: p.id, name: p.name, company: p.company ?? null, stage: p.stage, need: p.need ?? null,
      nextStep: p.nextStep ?? null, nextStepOn: p.nextStepOn ?? null, lastTouchOn: p.lastTouchOn,
      nextShowingAt: nextShowing(p, nowMs)?.at ?? null,
      hot: isHot(p, nowMs), quiet: isQuiet(p, today, nowMs), due: isDue(p, today),
    })).sort((a, b) => rank(a) - rank(b) || a.id - b.id),
  }));
}


const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();



// ── A showing's calendar entry and its held confirmation ──────────────────────────

/** What the calendar calls each outcome of a showing. */
const CALENDAR: Record<ShowingState, string> = { booked: "scheduled", done: "completed", cancelled: "cancelled", no_show: "no_show" };

/** The showing's calendar entry follows it, and a confirmation that is no longer true is withdrawn. */
export async function follow(businessId: number, sh: Showing): Promise<void> {
  // Through the appointment's store (G3.6), logged as the showing's; the showing itself is this record, so it does not follow back.
  // ALL OR NOTHING (G3.6): inside the tool's change set, a calendar entry that cannot follow fails the call, said in plain
  // words, and the showing's change is not kept either.
  if (sh.appointmentId) {
    await setAppointmentStatus(businessId, sh.appointmentId, CALENDAR[sh.status] as AppointmentStatus, "showing", { follow: false }).catch((e: unknown) => {
      console.error(`[leasing] biz=${businessId}: the showing's calendar entry was not changed: ${(e as Error)?.message}`);
      throw new RefusedWrite("The showing's calendar entry could not be changed just now, so nothing was changed.");
    });
  }
}

/**
 * A HELD CONFIRMATION DOES NOT OUTLIVE ITS SHOWING (Bug 183). A showing was booked and its
 * confirmation text waited for his yes; the prospect did not show and was marked lost; the
 * confirmation still waited, and "send it" would have texted a lost prospect that a missed
 * showing is confirmed. Only a cancelled showing withdrew it. Now: a showing that was
 * cancelled or missed, and every showing of a prospect who is lost (the row's own list; a
 * showing that took place keeps its message, which is his to send or skip).
 * Returns how many confirmations that were still WAITING were withdrawn, so the reply can
 * say so; one already sent is left as it is.
 *
 * WHAT WAITS IS READ STRICTLY, AND A SHOWING KEEPS ITS LINK UNTIL ITS WITHDRAW LANDED (the sweep, the desk, 10-10).
 * Softened, a failed read found nothing waiting, and every showing's link to its held confirmation was dropped
 * anyway; a withdraw whose write failed was counted. So the confirmation for a showing that is off stayed waiting for
 * his yes, unlinked, and nothing was said. Now one not withdrawn keeps its link and is returned in `left`.
 */
export async function withdrawConfirmations(businessId: number, showings: Showing[], /** Why, kept on the withdrawn message's own record. */ why = ""): Promise<{ withdrawn: number; left: number[] }> {
  const held = showings.filter((sh) => sh.holdTaskId != null);
  if (!held.length) return { withdrawn: 0, left: [] };
  // The held confirmations by their own #ids (taskStore.ts), not every task the account has.
  const tasks = await heldTasks(businessId, held.map((sh) => sh.holdTaskId!)).catch((e: unknown) => {
    console.error(`[leasing] biz=${businessId}: the showing confirmations waiting could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
  if (!tasks) return { withdrawn: 0, left: held.map((sh) => sh.holdTaskId!) };
  let withdrawn = 0;
  const left: number[] = [];
  for (const sh of held) {
    const task = tasks.find((t) => t.id === sh.holdTaskId);
    if (task?.status === "pending") {
      const ok = await closeHeld(businessId, task, why).then(() => true, () => false);
      if (!ok) { left.push(sh.holdTaskId!); continue; }
      withdrawn += 1;
    }
    delete sh.holdTaskId;
  }
  return { withdrawn, left };
}

/** A vacancy showing's state when its calendar entry is at a status (G3.6; CALENDAR read the other way). Pure. */
const SHOWING_AT: Record<string, ShowingState> = { requested: "booked", scheduled: "booked", confirmed: "booked", completed: "done", cancelled: "cancelled", no_show: "no_show" };

/**
 * A VACANCY'S SHOWING FOLLOWS ITS CALENDAR ENTRY (G3.6; the audit's divergence: a change_record cancel or move left the
 * showing booked at the old time, its held confirmation still naming it). The showing with that appointment takes its new
 * time or state; a confirmation of it still waiting for his yes no longer says what is true, so it is withdrawn (Bug 183's
 * rule), and one that cannot be is thrown, so the appointment's change is not made either. Saved in the caller's transaction.
 */
export async function vacancyShowingsFollow(businessId: number, appointmentId: number, change: { startsAt?: Date; status?: string }): Promise<void> {
  for (const l of await leasings(businessId, true)) {
    const moot: Showing[] = [];
    let touched = false;
    for (const p of l.prospects) for (const sh of p.showings) {
      if (sh.appointmentId !== appointmentId) continue;
      if (change.startsAt && Date.parse(sh.at) !== change.startsAt.getTime()) { sh.at = change.startsAt.toISOString(); touched = true; moot.push(sh); }
      const next = change.status ? SHOWING_AT[change.status] : undefined;
      if (next && next !== sh.status) { sh.status = next; touched = true; if (next === "cancelled" || next === "no_show") moot.push(sh); }
    }
    if (!touched) continue;
    const { left } = await withdrawConfirmations(businessId, moot, change.startsAt ? "the showing was moved on the calendar." : "the showing is off the calendar.");
    if (left.length) throw new Error(`the showing's confirmation could not be withdrawn (#${left.join(", #")})`);
    await save(businessId, l, "calendar_follow");
  }
}

/** A showing confirmation that could not be withdrawn, said by its number. Pure. */
export const confirmationsLeft = (left: number[]): string =>
  `${left.length === 1 ? "the showing confirmation" : `${left.length} showing confirmations`} waiting for your yes could not be withdrawn just now and still ${left.length === 1 ? "waits" : "wait"} (${left.map((id) => `#${id}`).join(", ")})`;

/** The display heading of a held "no longer available" message. Written only; its row is found by kind "vacancyNotice". */
const NO_LONGER = "No longer available: ";
/** A message held for a prospect: its task, tied to the prospect by #id (leasingStore.ts). */
type HeldRow = ProspectHeld;
/** The #ids of this vacancy's prospects (one of them, when its number is passed). Pure. */
const prospectRows = (l: OpenLeasing, prospectId?: number): Set<number> =>
  new Set(l.prospects.filter((p) => prospectId == null || p.id === prospectId).map((p) => p.rowId).filter((n): n is number => n != null));
/** A message held for this vacancy's prospect (any of them, when none is passed), by the task's typed tie. Pure. */
const isHeldFor = (l: OpenLeasing, prospectId?: number) => (t: HeldRow): boolean => prospectRows(l, prospectId).has(t.prospectRowId);
/** A "no longer available" held for this vacancy (and this prospect, when one is passed): its kind and its tie, typed. Pure. */
const isNoticeFor = (l: OpenLeasing, prospectId?: number) => (t: HeldRow): boolean => t.notice && isHeldFor(l, prospectId)(t);
/** Every message held for the prospects of this vacancy. Throws when unread. */
const heldOn = (businessId: number, l: OpenLeasing): Promise<HeldRow[]> => heldForProspects(businessId, Array.from(prospectRows(l)));

/**
 * A PROSPECT WHO SIGNS IS NOT TOLD THE SPACE IS GONE (Bug 336). When another prospect signed
 * first, a "no longer available" was held for this one; now that this one has signed, it is
 * withdrawn, kept with why, and the line for the reply says so. "" when none was waiting.
 */
export async function withdrawOwnNoLonger(businessId: number, l: OpenLeasing, p: Prospect): Promise<string> {
  // NOT SOFTENED (the desk, 10-10). A failed read came back as none waiting: the "no longer available" held for the
  // very person who had just SIGNED stayed waiting for his yes, and nothing was said. It is thrown now, and the
  // caller says what could not be read (ownNotRead). And "withdrawn" is said only for a write that landed.
  const waiting = (await heldOn(businessId, l)).filter((t) => t.status === "pending" && isNoticeFor(l, p.id)(t));
  let gone = 0;
  for (const t of waiting) {
    if (await closeHeld(businessId, t, `${p.name} signed for ${vacancyLabel(l)}.`).then(() => true, (e) => { console.error(`[leasing] biz=${businessId} #${t.id}: not withdrawn: ${(e as Error)?.message}`); return false; })) gone += 1;
  }
  return [
    gone ? `The message telling ${p.name} that ${vacancyLabel(l)} is no longer available, which was waiting for your yes, is withdrawn: it will not be sent.` : "",
    gone < waiting.length ? `The message telling ${p.name} that ${vacancyLabel(l)} is no longer available could not be withdrawn just now: it is still waiting for your yes, and it is no longer true.` : "",
  ].filter(Boolean).join(" ");
}

/** Said when what is waiting for the person who signed could not be read (the desk, 10-10). */
export const ownNotRead = (businessId: number, l: OpenLeasing, p: Prospect) => (e: unknown): string => {
  console.error(`[leasing] biz=${businessId}: what is waiting for the one who signed could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  return `What is waiting for your yes to ${p.name} could not be read just now, so nothing of it was withdrawn: a message telling them ${vacancyLabel(l)} is no longer available may still be waiting, and it is no longer true.`;
};

/** What a LISTING DEAL's signing tells the release of the others on its vacancy (Bug 259). All optional: a vacancy signed by its own prospect passes none. */
export type ByDeal = {
  /** "sold" on a sale listing: the message does not say "leased". */
  how?: "leased" | "sold";
  /** Another person of the company that signed: left as they are. */
  withSigner?: (other: Prospect) => boolean;
  /** A prospect whose company's own deal on the listing is already written to. `hadShowing`: a showing of theirs was just cancelled. */
  toldByDeal?: (other: Prospect, hadShowing: boolean) => boolean;
  /** Who took the space, as the deal names them (the company), for why each other prospect is lost. */
  winner?: string;
};

/**
 * WHEN A VACANCY IS LEASED, THE OTHERS ON IT ARE NOT LEFT WITH A SHOWING (Bug 235, the desk's
 * decision 10-01; the owner's rule for a listing: "it closes, and then it freezes that
 * address"). Another prospect signed and the vacancy closed, and the prospects still open on
 * it kept their booked showings and their confirmations waiting for his yes: "send it" would
 * have confirmed a showing for a suite that was gone. For each of them: a showing still to
 * come is cancelled (on the prospect and on the calendar), a confirmation still waiting is
 * withdrawn (kept, marked with why), and a message that the space is no longer available is
 * drafted and HELD for his yes. Anything else still waiting for his yes to them about this
 * vacancy is withdrawn the same way. Nothing is sent. Each of them is marked LOST with why
 * ("leased to ..."), and their next step ends (break 62, the coordinator's call of 10-05: the
 * leased vacancy still showed three in play, two "touring" with follow-ups due); where they stood
 * is kept, and a signing that falls through puts them back (reopenOthers). Returns one line a
 * prospect, for the reply.
 */
export async function releaseOthers(biz: Biz, l: OpenLeasing, signed: Prospect, tz: string, nowMs: number, by: ByDeal = {}): Promise<string[]> {
  const out: string[] = [];
  const today = dayIn(nowMs, tz);
  const how = by.how ?? "leased";
  const why = `${vacancyLabel(l)} was ${how} to ${signed.name} on ${sayDay(today)}.`;
  // Another person of the company that signed is not told the space is gone: their company has it (the sixth read).
  for (const other of l.prospects.filter((x) => x.id !== signed.id && isOpen(x) && !by.withSigner?.(x))) {
    // One prospect's trouble does not leave the others unsaid (the review, 10-01): what was done is still reported and saved.
    try {
      const coming = other.showings.filter((sh) => sh.status === "booked" && Date.parse(sh.at) > nowMs);
      for (const sh of coming) { sh.status = "cancelled"; sh.releasedOn = today; await follow(biz.id, sh); }
      const { withdrawn, left: confLeft } = await withdrawConfirmations(biz.id, other.showings, why);
      // Anything else still waiting for his yes to this prospect about this vacancy (a reminder
      // he drafted, a follow-up) is about a suite that is gone: withdrawn, kept, marked with why.
      //
      // WHAT IS WAITING, READ ONCE AND NOT SOFTENED (the desk, 10-10). Softened, a failed read came back as none
      // waiting: a reminder or follow-up about the suite stayed waiting, now untrue, and a second "no longer
      // available" was held beside one already there. Unreadable, nothing of theirs is withdrawn, NO new message
      // is held for them, and their line says so. And a withdraw is counted only when its write landed.
      const tasksNow = await heldOn(biz.id, l).catch((e: unknown) => {
        console.error(`[leasing] biz=${biz.id}: what is waiting for ${other.name} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        return null;
      });
      // Every message held for them (a "no longer available", a confirmation, a follow-up), by the task's typed tie to
      // them (G3.5 R2); a "no longer available" by its kind as well.
      const notices = (tasksNow ?? []).filter(isNoticeFor(l, other.id));
      const noticeIds = new Set(notices.map((t) => t.id));
      const waiting = (tasksNow ?? []).filter((t) => t.status === "pending" && isHeldFor(l, other.id)(t));
      const already = waiting.find((t) => noticeIds.has(t.id));
      const mootAll = waiting.filter((t) => t !== already);
      const moot: HeldRow[] = [];
      for (const t of mootAll) {
        if (await closeHeld(biz.id, t, why).then(() => true, (e) => { console.error(`[leasing] biz=${biz.id} #${t.id}: not withdrawn: ${(e as Error)?.message}`); return false; })) moot.push(t);
      }
      // parse-only: typed enum keys / digits / whitespace / ids
      const mootLeft = mootAll.filter((t) => !moot.includes(t));
      const body = [
        `Hi ${other.name}, this is ${biz.name}. ${vacancyLabel(l)} has been ${how} and is no longer available.`,
        ...(coming.length ? [`Your showing on ${coming.map((sh) => formatInZone(new Date(sh.at), tz)).join(" and ")} is cancelled.`] : []),
        "Thank you for your interest. Reply here if you would like to hear about other space.",
      ].join("\n");
      // Leased, corrected and leased again: the message already waiting is the message, not a second one.
      // A prospect whose company's deal is already written to gets no second message, unless a showing of their own was just cancelled: the deal's message does not say that.
      const viaDeal = !already && !!by.toldByDeal?.(other, coming.length > 0);
      // One that already WENT to them (leased, reopened, leased again): said, so he can skip the new one if he never told them it was back.
      // What went is the held rows marked sent (heldSendStore.ts). A failed read is thrown: this prospect's line says it could not finish.
      const sentOn = new Set((await heldRowsOf(biz.id, { status: ["sent"] })).map((r) => r.taskId));
      const went = notices.filter((t) => t.status === "done" && sentOn.has(t.id));
      const held = already ? { taskId: already.id } : viaDeal || tasksNow === null ? { taskId: null } : await hold(biz, l, other, { heading: `${NO_LONGER}${vacancyLabel(l)},`, subject: `${vacancyLabel(l)} is no longer available`, body, taken: true });
      const reachable = [other.email, other.phone].some(Boolean);
      // Lost with why; where they stood is kept for a signing that falls through.
      const lostWhy = `${how} to ${by.winner || signed.company || signed.name}`;
      other.releasedBy = { signerId: signed.id, stage: other.stage, ...(other.lostWhy ? { lostWhy: other.lostWhy } : {}), ...(other.nextStep ? { nextStep: other.nextStep } : {}), ...(other.nextStepOn ? { nextStepOn: other.nextStepOn } : {}) };
      other.stage = "lost";
      other.lostWhy = lostWhy;
      other.lastTouchOn = today;
      delete other.nextStep; delete other.nextStepOn;
      out.push(`${other.name}: ${[
        `marked lost (${lostWhy})${other.releasedBy.nextStep ? `, and the next step "${other.releasedBy.nextStep}" is closed` : ""}`,
        coming.length ? `${coming.length === 1 ? "the showing" : `${coming.length} showings`} on ${coming.map((sh) => formatInZone(new Date(sh.at), tz)).join(" and ")} ${coming.length === 1 ? "is" : "are"} cancelled` : "",
        withdrawn ? `the confirmation waiting for your yes is withdrawn${withdrawn > 1 ? ` (${withdrawn} of them)` : ""}` : "",
        confLeft.length ? confirmationsLeft(confLeft) : "",
        moot.length ? `${moot.length === 1 ? "one other message" : `${moot.length} other messages`} waiting for your yes to them ${moot.length === 1 ? "is" : "are"} withdrawn (${moot.map((t) => `#${t.id}`).join(", ")})` : "",
        mootLeft.length ? `${mootLeft.length === 1 ? "one message" : `${mootLeft.length} messages`} waiting for your yes to them could not be withdrawn just now and still ${mootLeft.length === 1 ? "waits" : "wait"} (${mootLeft.map((t) => `#${t.id}`).join(", ")})` : "",
        // Unreadable: said in place of everything that rests on it. The one held for their deal is still the one (it does not rest on this read).
        tasksNow === null ? `${viaDeal ? "the message that it is no longer available is the one held for their deal, above; " : ""}what ${viaDeal ? "else " : ""}is waiting for your yes to them could not be read just now, so nothing of it was withdrawn${viaDeal ? "" : " and no new message was held"}`
          : already ? `the message that it is no longer available is already held as #${already.id}`
          : viaDeal ? "the message that it is no longer available is the one held for their deal, above"
          : held.taskId ? `a message that it is no longer available is held as #${held.taskId}${went.length ? ` (one already went to them, #${went.map((t) => t.id).join(", #")}: there is no need to send this one if you never told them the space was back)` : ""}`
            : reachable ? "the message that it is no longer available could not be held just now, so none is waiting"
              : "no message was drafted: there is no email and no number on file for them",
      ].filter(Boolean).join("; ")}.`);
    } catch {
      out.push(`${other.name}: I could not finish this one just now. Check their showing and what is waiting for your yes to them.`);
    }
  }
  return out;
}

/**
 * THE VACANCY IS OPEN AGAIN (the review of Bug 235, 10-01). A signing corrected ("she is back
 * to negotiating") reopened the vacancy and said only "stage: negotiating". The "no longer
 * available" messages still waited for his yes, now untrue, and the showings cancelled when it
 * was leased stayed cancelled with nothing said. Now: those messages still waiting are
 * withdrawn (kept, marked with why), and each prospect whose showing was cancelled is named
 * with its time. No showing is booked again: whether they still want it is his to find out.
 */
export async function reopenOthers(biz: Biz, l: OpenLeasing, unsigned: Prospect, tz: string): Promise<string[]> {
  const why = `${vacancyLabel(l)} is open again: ${unsigned.name} is no longer marked signed.`;
  // A failed read THROWS (G8): the caller says what is waiting could not be looked at, never that nothing was.
  const all = (await heldOn(biz.id, l)).filter(isNoticeFor(l));
  const pendingNow = all.filter((t) => t.status === "pending");
  // Said as withdrawn only when the write landed (G8b); one that could not be is said as still waiting.
  const waiting: typeof pendingNow = [];
  const stillWaiting: typeof pendingNow = [];
  for (const t of pendingNow) {
    const ok = await closeHeld(biz.id, t, why).then(() => true, (e: unknown) => {
      console.error(`[leasing] biz=${biz.id}: notice #${t.id} could not be withdrawn: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return false;
    });
    (ok ? waiting : stillWaiting).push(t);
  }
  // ONE THAT ALREADY WENT cannot be withdrawn: they have been told the suite is gone. Named, so
  // he can tell them it is back (the reader, 10-01: the reply did not mention them at all).
  // Said once: the record is marked when it is.
  const REOPENED = "The vacancy opened again on ";
  // What went is the held rows marked sent (heldSendStore.ts). A failed read is thrown to the caller, which says it.
  const sentOn = new Set((await heldRowsOf(biz.id, { status: ["sent"] })).map((r) => r.taskId));
  const went = all.filter((t) => t.status === "done"
    // remaining: a typed reopened flag on the task (our own marker is read)
    && sentOn.has(t.id) && !(t.description ?? "").includes(REOPENED));
  for (const t of went) await addToLog(biz.id, t, `${REOPENED}${sayDay(dayIn(Date.now(), tz))}.`).catch((e) => backgroundWriteFailed("marking the sent notice as reopened", e));
  const out: string[] = [];
  for (const other of l.prospects.filter((x) => x.id !== unsigned.id)) {
    // Marked lost by that signing (break 62): back where they stood, with their next step.
    const back = other.stage === "lost" && other.releasedBy?.signerId === unsigned.id ? other.releasedBy : null;
    if (back) {
      other.stage = back.stage;
      if (back.lostWhy) other.lostWhy = back.lostWhy; else delete other.lostWhy;
      // His own step comes back; our follow-up after a showing does not: the showing stays cancelled.
      if (back.nextStep && back.nextStep !== AUTO_FOLLOW_UP) { other.nextStep = back.nextStep; if (back.nextStepOn) other.nextStepOn = back.nextStepOn; }
      delete other.releasedBy;
    }
    const was = other.showings.filter((sh) => sh.releasedOn);
    const mine = waiting.filter(isNoticeFor(l, other.id));
    const told = went.filter(isNoticeFor(l, other.id));
    if (!back && !was.length && !mine.length && !told.length && !stillWaiting.some(isNoticeFor(l, other.id))) continue;
    out.push(`${other.name}: ${[
      back ? `back to ${STAGE_WORD[back.stage]}${back.nextStep && back.nextStep !== AUTO_FOLLOW_UP ? `, next: ${back.nextStep}` : ""}` : "",
      told.length ? `the message that it is no longer available already went to them (${told.map((t) => `#${t.id}`).join(", ")}), so you will want to tell them it is open again` : "",
      mine.length ? `the message that it is no longer available (${mine.map((t) => `#${t.id}`).join(", ")}) is withdrawn and will not be sent` : "",
      stillWaiting.filter(isNoticeFor(l, other.id)).length ? `the message that it is no longer available (${stillWaiting.filter(isNoticeFor(l, other.id)).map((t) => `#${t.id}`).join(", ")}) could not be withdrawn just now and is still waiting for your yes: do not send it` : "",
      was.length ? `${was.length === 1 ? "the showing" : "the showings"} on ${was.map((sh) => formatInZone(new Date(sh.at), tz)).join(" and ")} ${was.length === 1 ? "was" : "were"} cancelled when it was leased and ${was.length === 1 ? "is" : "are"} not booked again` : "",
    ].filter(Boolean).join("; ")}.`);
    // Said once: the showing stays cancelled, as a showing he cancelled himself would.
    for (const sh of was) delete sh.releasedOn;
  }
  return out;
}

/**
 * THE SAME WHEN A LISTING DEAL'S SIGNING CLOSED THE VACANCY (Bug 259). A deal closed as won
 * leased the vacancy (leaseVacancyTo) and left the other prospects on it with their booked
 * showings and their confirmations waiting for his yes: Bug 235 through the deal's door. The
 * prospect that deal marked signed is the signer; the rest are released as above, and the
 * record is saved. `toldByDeal` names a prospect whose company's own deal on the listing is
 * already being written to, so nobody is told twice. Nothing is sent.
 */
export async function releaseOthersOn(biz: Biz, l: OpenLeasing, dealId: number, tz: string, nowMs: number, by: ByDeal = {}): Promise<string[]> {
  // The one that deal signed, by the typed deal on them (G3.5 R2), never by the note it also wrote.
  const signed = l.prospects.find((p) => p.stage === "signed" && p.signedDealId === dealId);
  if (!signed) return [];
  const lines = await releaseOthers(biz, l, signed, tz, nowMs, by);
  await save(biz.id, l, "release_others");
  return lines;
}

/** And when that signing fell through (unleaseVacancy reopened the vacancy): what was held for the others is withdrawn, and a cancelled showing is named. */
export async function reopenOthersOn(biz: Biz, l: OpenLeasing, dealId: number, tz: string): Promise<string[]> {
  const unsigned = [...l.prospects].reverse().find((p) => p.fellThroughDealId === dealId);
  if (!unsigned) return [];
  const lines = await reopenOthers(biz, l, unsigned, tz);
  await save(biz.id, l, "reopen_others");
  return lines;
}



// ── Holding a message ────────────────────────────────────────────────────────────

/**
 * A message to a prospect, HELD on a task of its own. Email when there is an address, a text
 * when there is only a number; neither, and nothing is drafted. `heading` names it apart from
 * every other held message (a confirmation carries its showing's time), so the yes cannot pick
 * up an old one by its name.
 */
/**
 * Whether a prospect's held "no longer available" may still go (Bug 299): null when it may, else
 * why not, for the reply. The vacancy is still let (someone on it signed), and the prospect is
 * still on it and is not the one who signed. Read at the moment of sending (heldSend.ts).
 */
export async function noLongerStands(businessId: number, taken: { vacancyId: number; prospectId: number }): Promise<string | null> {
  const l = (await leasings(businessId, true)).find((x) => x.taskId === taken.vacancyId);
  if (!l) return "the vacancy it was written for is no longer on file, so it was not sent";
  const p = l.prospects.find((x) => x.id === taken.prospectId);
  if (!p) return "that prospect is no longer on the vacancy, so it was not sent";
  if (p.stage === "signed") return `${p.name} is now the one who signed for ${vacancyLabel(l)}, so it was not sent`;
  if (!l.prospects.some((x) => x.stage === "signed")) return `${vacancyLabel(l)} is available again, so it was not sent`;
  return null;
}

export async function hold(biz: Biz, l: OpenLeasing, p: Prospect, o: { heading: string; subject: string; body: string; taken?: true }): Promise<{ lines: string[]; taskId: number | null }> {
  const channel: "email" | "sms" | null = p.email ? "email" : p.phone ? "sms" : null;
  if (!channel) return { lines: [`No message was drafted: ${p.name} has no email and no number on file. Say one and I will add it.`], taskId: null };
  const to = channel === "email" ? p.email! : p.phone!;
  const replyTo = biz.email ?? ((await getBusinessById(biz.id)) as { email?: string | null } | null)?.email ?? null;
  // No long dashes in what goes out, and none at the start of a line: a line that opens with
  // one reads as the start of a new held block and the draft is cut in two.
  // parse-only: typed enum keys / digits / whitespace / ids
  const body = withoutEmDashes(o.body).replace(/^\s*[—–]\s*/gm, "");
  const draft: HeldDraft = {
    id: randomUUID(), kind: "prospect_message",
    title: `${o.heading} to ${p.name}`,
    description: `${o.heading} about ${vacancyLabel(l)}`,
    channel, to, body,
    ...(channel === "email" ? { subject: withoutEmDashes(o.subject) } : {}),
    recipients: [{ id: 0, name: p.name, email: p.email ?? "", phone: p.phone }],
    held: true,
    ...(o.taken ? { taken: { vacancyId: l.taskId, prospectId: p.id } } : {}),
    ...(replyTo ? { replyTo } : {}),
  };
  const prospectRow = p.rowId;
  if (prospectRow == null) throw new Error(`hold: prospect ${p.id} on vacancy #${l.taskId} is not written yet`);
  const zone = await zoneOfBiz(biz.id);
  // The task, its held row and its typed tie to the prospect (madeFromKind/madeFromId, G3.5 R2), together: both or
  // neither. A "no longer available" is its own kind (vacancyNotice); found by kind and tie, never by a title or a line.
  const id = await inOneTransaction(biz.id, async () => {
    const made = await insertHeldTask(biz.id, {
      title: draft.title,
      description: [`Vacancy: ${vacancyLabel(l)} (vacancy #${l.taskId}, prospect ${p.id})`, `To: ${p.name} (${to})`, "", heldDraftsBlock([draft], `${o.heading} drafted`, zone)].join("\n"),
      ...(o.taken ? { recordKind: "vacancyNotice" } : {}),
    }, [draft]);
    await tieToProspect(biz.id, made, prospectRow);
    return made;
  }).catch((e: unknown) => { console.error(`[leasing] biz=${biz.id} vacancy #${l.taskId}: the held message could not be kept: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); return null; });
  if (id == null) return { lines: ["I could not hold that message just now. Nothing was sent."], taskId: null };
  const task = { id };
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `💬 Drafted a ${channel === "email" ? "message" : "text"} to ${p.name} about ${vacancyLabel(l)}: held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId: task.id },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return {
    taskId: task.id,
    lines: [
      `**To ${p.name}** (${channel === "email" ? `email ${to}` : `text ${to}`})${channel === "email" ? `, subject "${draft.subject}"` : ""}:`,
      `"${body}"`,
      `Nothing has been sent. It is held as #${task.id}. It waits for your yes, here in chat or under Waiting for you on Today.`,
    ],
  };
}
