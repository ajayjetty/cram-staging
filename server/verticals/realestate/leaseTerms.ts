/**
 * READ A LEASE AND KEEP ITS TERMS (New feature 72).
 *
 * The model reads the lease with the file reader it already has (the whole file), then calls
 * `lease_terms` with typed fields, each carrying the lease's own words it came from. Code keeps
 * a value only when those words are in the lease's stored text and the value is in those words
 * (quoted.ts, the rule every figure follows). Nothing is filled in by guess; a term the lease
 * does not state is "not in the lease". No second model.
 *
 *   kept on         the tenancy (its lease as read, typed rows: leaseRecordStore.ts; `tenancies.leaseDocumentId`)
 *   start, end, rent  fill the tenancy's own fields when they were empty; when they were not and
 *                   the lease says otherwise, both are shown and nothing is overwritten
 *   dates on Today  a reminder for each coming date at the start of its window: an option's
 *                   notice date 90 days before, a rent step 30, the lease end 180, an insurance
 *                   renewal 30 (the owner's picks, 10-02)
 *   read again      the same lease saved again adds to the kept terms or corrects one; it never
 *                   removes one (Bug 349)
 *   an amendment    its terms go on top, each marked as from it; a term it changes is shown both
 *                   ways, the newest in force
 *   the read        with no terms passed, the kept terms with their quoted words: "who fixes the
 *                   roof at 640 Harbor Way" is answered from the lease itself
 *   said, no file   terms he states himself, with no lease file named, are checked against his own
 *                   sentence the same way and kept with the same reminders (Bug 367)
 */
import { namedExactly } from "../../resolver";
import { and, eq, isNotNull, isNull, notInArray, or } from "drizzle-orm";
import { safeZone } from "../../timezone";
import { businessDocuments, tasks } from "../../../drizzle/schema";
import { getDb, writeBusinessDocument } from "../../db";
import { createTask, markMerged, onList, removeTask, reopenTask, setTaskStatus, taskById, unmergeTask, writeTask } from "../../taskStore";
import { inOneTransaction } from "../../tenant";
import { leaseState } from "./leaseDay";
import { SCAN_CHECK, scannedRow } from "../../documentLimits";
// A day Claude passed as YYYY-MM-DD is said as a person reads it, with its year (t6a: "notice by 2031-06-30").
// The terms are said with no zone to hand; only a bare day is said here, which needs none.
import { isoDay, sayIsoForPeople } from "./isoDay";
import { getProperty } from "./deals";
import { forClaude } from "../../whichOne";
import { madeFromValues, type TaskMadeFrom } from "../../taskTies";
import { sayUnit } from "./units";
import { leaseDaySaid } from "../../../shared/leaseDaySaid";
import { byDay, rentByYear, rentYears } from "./entities/leaseYears";
import { namePossessive } from "../../../shared/possessive";
import { sameValue } from "../../../shared/sameValue";
import { writeLeaseRecord, type LeaseRecord } from "./leaseRecordStore";

type Biz = { id: number; name: string; timezone?: string | null };

/** The owner's picks, 10-02: how many days ahead each kind of date comes up on Today. */
/** A lease whose tenant is not found: what finds one, and what adds one (audit D, 10-06). */
const TENANT_NOTE = "lease_terms with tenancyId records it on that tenant; a name only lists the tenants it could be, each with its id; change_record {\"kind\":\"tenancy\",\"op\":\"add\"} puts a new one on first.";
export const WINDOWS = { optionNotice: 90, rentStep: 30, leaseEnd: 180, insurance: 30 } as const;

/** A rent step's figures beside its words (the realtor's #3544): Claude's typed reading of the amount, its period, and a fixed yearly increase. */
export type RentFigures = { amount: number; per: "month" | "year"; yearlyRisePct?: number };

/** `source`: "amendment" when an amendment stated it; absent for the lease itself. */
/**
 * `origin`: where the term came from, as a fact of the read that kept it (the owner's #58, 10-12): "upload" when it was read
 * from an uploaded file, "chat" when he stated it in chat (terms agreed by phone before signing). Whether it is signed is
 * `signed`, never this. Never
 * guessed from the words; a term kept before this was stored has neither, and no mark is shown for it.
 */
/** `scanned`: read by Claude off a scanned page, with no stored text to hold its words (SCAN_CHECK). */
/**
 * `signed`: SIGNED AS CLAUDE PASSED IT (the desk, 10-15, on the realtor's #3759): lease_terms' typed `signed`, true only when
 * the document or he says it is signed. Absent is not signed. A file coming with the call says nothing about it.
 */
/** `readOn`: the day a term read from a file was read (YYYY-MM-DD in his zone), kept on the term from 10-15; older terms have none. */
/**
 * `verified`: TYPED WHEN THE TERM IS KEPT (the realtor's #3762): true for a term quoted from a file passed as signed, with its
 * page; false for every other term this read keeps (his words, a file not passed as signed, a quote with no page). A term kept
 * before this has none. A proposed term is in the proposed list, not here.
 */
export type Quoted = { value: string; quote: string; page?: number; source?: "lease" | "amendment"; origin?: "upload" | "chat"; scanned?: true; signed?: true; readOn?: string; verified?: boolean };

/** Every term of a read, marked by where it came from (the owner's #58). Pure. */
export function markFrom(t: LeaseTerms, origin: "upload" | "chat", scanned = false, signed = false, /** The day of this read, kept on a term read from a file. */ on = ""): LeaseTerms {
  const mark = <T extends Quoted>(x: T): T => ({ ...x, origin, ...(scanned ? { scanned: true as const } : {}), ...(signed ? { signed: true as const } : {}), ...(origin === "upload" && on ? { readOn: on } : {}),
    verified: signed && origin === "upload" && x.page != null });
  const out: LeaseTerms = { ...t };
  for (const k of ["start", "end", "nnn", "deposit", "insurance", "premises"] as const) if (out[k]) (out as Record<string, unknown>)[k] = mark(out[k] as Quoted);
  for (const k of ["rentSteps", "options", "repairs"] as const) if (out[k]) (out as Record<string, unknown>)[k] = (out[k] as Quoted[]).map(mark);
  return out;
}

/**
 * A TENANCY NO FILE WAS EVER READ INTO HOLDS ONLY WHAT HE SAID (the desk, 10-12, after stable-33): terms kept from chat
 * before #58 carry no origin, so they read with no mark. Where the tenancy's own row has no lease document, nothing
 * signed is behind any of them, and each unmarked term reads as agreed, not signed yet. Where a document is on the row,
 * chat and the upload cannot be told apart for an old term, and it stays unmarked. A term's own origin is never changed. Pure.
 */
export function unsignedWhereNoFile(t: LeaseTerms, leaseDocumentId: number | null | undefined): LeaseTerms {
  if (leaseDocumentId != null) return t;
  const mark = <T extends Quoted>(x: T): T => (x.origin ? x : { ...x, origin: "chat" });
  const out: LeaseTerms = { ...t };
  for (const k of ["start", "end", "nnn", "deposit", "insurance", "premises"] as const) if (out[k]) (out as Record<string, unknown>)[k] = mark(out[k] as Quoted);
  for (const k of ["rentSteps", "options", "repairs"] as const) if (out[k]) (out as Record<string, unknown>)[k] = (out[k] as Quoted[]).map(mark);
  return out;
}

/** `on`: the day itself, YYYY-MM-DD, as Claude typed it beside the lease's words (g5-rent); what goes on the tenant. */
export type LeaseTerms = {
  start?: Quoted & { on?: string }; end?: Quoted & { on?: string };
  /**
   * `replaces`: on an amendment's step, the lease's steps it replaces, by their "from" as kept (Claude's
   * reading of the amendment). `replacedBy`: on a lease's step, the "from" of the amendment's step that
   * replaced it; it is kept as history and no longer in force (Flow 4 regression, 10-06).
   */
  /** `fromOn`: the day the step starts, YYYY-MM-DD, as Claude typed it beside the lease's words (g11); what every date reads. */
  rentSteps?: Array<Quoted & { from: string; fromOn?: string; replaces?: string[]; replacedBy?: string; figures?: RentFigures }>;
  /** `noticeBy`: the notice day, YYYY-MM-DD, as Claude typed it. */
  options?: Array<Quoted & { kind: string; noticeDays?: number; noticeBy?: string }>;
  nnn?: Quoted & { cap?: string };
  deposit?: Quoted;
  /** `renewBy`: the day, YYYY-MM-DD, as Claude typed it. */
  insurance?: Quoted & { renewBy?: string };
  repairs?: Array<Quoted & { item: string; who: string }>;
  /** The premises as the lease or an amendment states them (Flow 4 on the bridge, 10-06: an amendment's added mezzanine was dropped): what they are, and their square feet when written. */
  premises?: Quoted & { sf?: number };
  /** The day the lease is dated, as he said it for a notice on his form (value the day, quote his words; Flow 2 row 11, 10-14). */
  dated?: Quoted;
  /**
   * A TERM REPLACED IS KEPT, NEVER WIPED (the test lane's wander, W41, 10-14: the $18,400 deposit was gone from the lease
   * record once an amendment set a new one): each one an amendment or a later read replaced, as it was, with the day.
   */
  replaced?: Array<{ term: "start" | "end" | "nnn" | "deposit" | "insurance" | "premises" | "optionNotice"; was: Quoted; on: string }>;
};

/** The single terms a new value replaces, each kept as it was with the day (LeaseTerms.replaced). Pure. */
function keepReplaced(base: LeaseTerms, out: LeaseTerms, on: string): LeaseTerms {
  const gone = (["start", "end", "nnn", "deposit", "insurance", "premises"] as const)
    .filter((k) => base[k] && out[k] && (base[k] as Quoted).value !== (out[k] as Quoted).value)
    .map((k) => ({ term: k, was: base[k] as Quoted, on }));
  return gone.length ? { ...out, replaced: [...(base.replaced ?? []), ...gone] } : out;
}
/**
 * `proposed`: AN AMENDMENT NOT SIGNED SITS BESIDE THE LEASE (the realtor's #3759, 10-15: an amendment he said was agreed and
 * not signed, with no file, replaced the lease's end and notice and made eight ordinary tasks). Its signed state is the typed
 * fact of the call, lease_terms' `signed` (Quoted.signed): with it absent, the amendment is kept here as said, each with the
 * day; the lease's terms and dates stand, and no reminder is made from them. An amendment passed with signed: true is what
 * moves the dates and makes the reminders. Whether a file came with it decides nothing.
 */
/** The lease as read (leaseRecordStore.ts LeaseRecord): kept as typed rows of its own (step 6, 10-19). */
type Kept = LeaseRecord;

/** How a term's signed state is said: signed as passed; else where it came from, never signed for having a file. Pure. */
// A term read from a file says that fact and its day when the day is kept (Quoted.readOn), no claim of signed or not (the desk, 10-15).
export const signedSaid = (x: Quoted): string => (x.signed ? ", signed" : x.origin === "chat" ? ", agreed, not signed yet" : x.origin === "upload" ? `, read from the lease file${x.readOn ? ` on ${leaseDaySaid(x.readOn)}` : ""}` : "")
  // Verified or not, as typed when it was kept (Quoted.verified); a term kept before the mark says neither.
  + (x.verified === true ? `, verified (signed file, page ${x.page})` : x.verified === false ? ", unverified" : "");

/** The kept lease with an unsigned amendment's terms put beside it as proposed; the lease's terms untouched. Pure. */
export function withProposed(kept: Kept, terms: LeaseTerms, on: string): Kept {
  return { ...kept, proposed: [...(kept.proposed ?? []), { terms, on }] };
}

/** The reply for an amendment kept as proposed (Kept.proposed): what was kept, and that nothing else moved. Pure. */
function proposedReply(name: string, place: string, terms: LeaseTerms, on: string, left: string[], unread: string[]): string {
  return [
    `The amendment terms you gave for ${name} at ${place} are kept as proposed, agreed and not signed yet, beside the lease. The lease's own terms and dates stand, nothing on the tenant was changed, and no reminder was made from them:`,
    ...sayTerms(terms, [], true),
    ...notKeptLines(left, unread),
    "",
    forClaude(`these terms are not in force and are not on Today; never say they are. They go into force only when the document or he says the amendment is signed: lease_terms with amendment: true and signed: true. Proposed on ${on}.`),
  ].map(oneStop).join("\n") + (unread.length ? SHAPE_FOR_CLAUDE(unread) : "");
}

/** A signed amendment read while proposed terms stand beside the lease: they are left as they are, and Claude is told. "" otherwise. Pure. */
function proposedStillNote(kept: Kept | null | undefined): string {
  const days = (kept?.proposed ?? []).map((p) => leaseDaySaid(p.on));
  return days.length ? `\n\n${forClaude(`proposed terms said ${days.join(", ")} still stand beside the lease as proposed, unchanged. Whether this signed amendment is the one proposed is his to say; ask him, never assume it.`)}` : "";
}

/** The proposed terms kept beside the lease, said each with its day, only the terms it states. Pure. */
export function sayProposed(kept: Pick<Kept, "proposed"> | null | undefined): string[] {
  return (kept?.proposed ?? []).flatMap((p) => [
    `Proposed, agreed and not signed yet (said ${leaseDaySaid(p.on)}); not in force, the lease's own terms above stand:`,
    ...sayTerms(p.terms, [], true).map((l) => `  ${l}`),
  ]);
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const idOf = (v: unknown): number | null => { const n = Number(String(v ?? "").trim().replace(/^#/, "")); return Number.isInteger(n) && n > 0 ? n : null; }; // parse-only: our own #id
/** Each item of a list term as sent: an item that is not an object is kept in the list, so it is named as unread, never dropped (Flow 4 row 3). */
const sent = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v : v != null ? [v] : []) as Array<Record<string, unknown>>;
const arr = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v : v && typeof v === "object" ? [v] : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/**
 * Nothing kept and no reason to give (Bug 346): Claude is told the form each term takes, in a paragraph
 * the owner never sees (chatRouter.ts forTheOwner), so the next call carries them.
 */
const SHAPE_FOR_CLAUDE = (unread: string[]) => `\n\n[For you, not the owner: ${unread.length ? `${unread.join(", ")} came in a form I could not read. ` : ""}Pass each term the lease states as {"value":"<the value as written: a date, a figure>","quote":"<the lease's exact words that state it>"}, rentSteps and options and repairs as lists of those (a rent step with "from", an option with "kind" and "noticeDays", a repair with "item" and "who", the premises with "sf" when written). Then call lease_terms again with the same uploadId.]`;

/** Terms he said with no file (Bug 367): the reply speaks of what he said, not of a lease read. */
const NOTHING_SAID = "Nothing was recorded: no lease file was named, and no term came with words you said.\n\n[For you, not the owner: if the terms are in a lease file, call lease_terms again with its uploadId. If he said them, pass each with his exact words as its quote.]";
const heard = (lines: string[]) => lines.map((l) => l.replace(/: not recorded from the lease yet$/, ": not said")); // parse-only: our own fixed line ending

/** Today's date in his zone, YYYY-MM-DD (Flow 4 row 4: "read October 6" on his October 5). */
export const todayIn = (biz: { timezone?: string | null }, at = new Date()): string => at.toLocaleDateString("en-CA", { timeZone: safeZone(biz.timezone) });

/** What was sent and not kept, each with why: a term in a form that could not be read is named too (Flow 4 row 3). Pure. */
export function notKeptLines(left: string[], unread: string[]): string[] {
  const lines = [...left, ...unread.map((u) => `${u}: came in a form I could not read`)];
  return lines.length ? ["Not kept:", ...lines.map((l) => `- ${l}`)] : [];
}

const flagged = (v: unknown) => v === true || (typeof v === "string" && ["true", "yes"].includes(v.trim().toLowerCase())); // parse-only: coercing a typed boolean-ish arg

/**
 * One value as Claude passed it, with the lease's words it read it from (the owner, 10-05: nothing
 * checks them against the lease or each other). `why` says what was left out, for the reply. Pure.
 */
export function checkQuoted(input: Record<string, unknown> | string | null | undefined, _lease: string, label: string, /** A term the lease's words state whole (a rent step, an option): its words stand as its value when no value came (Flow 4 row 3). */ wordsAreValue = false): { kept: Quoted | null; why?: string; unread?: boolean } {
  if (!input) return { kept: null };
  // READ AS CLAUDE SENDS IT (Bug 346): a term with the lease's words under another name ("words",
  // "text") is read; a term whose value cannot be told (words alone, another form) was taken as no
  // term at all, with no reason. It is never guessed: a sentence is not a start day. It is named,
  // and Claude is told the form (SHAPE_FOR_CLAUDE).
  if (typeof input === "string") return { kept: null, unread: true };
  const raw = input;
  const quote = str(raw.quote) || str(raw.words) || str(raw.text) || str(raw.clause) || str(raw.exact);
  // A RENT STEP OR AN OPTION SENT WITH ITS WORDS AND NO "value" (Flow 4 row 3): it was dropped, and
  // the reply then said "not in the lease", which was false. What Claude passed is kept: the lease's
  // own words are the term as written.
  const value = str(raw.value) || str(raw.asWritten) || str(raw.as_written) || (wordsAreValue ? quote : "");
  if (!value) return { kept: null, unread: Object.keys(raw).length > 0 };
  if (!quote) return { kept: null, why: `${label}: no words from the lease were given for it` };
  const page = Number(raw.page);
  // WHAT HE TOLD IT IS KEPT WHOLE (the owner's order from the limits audit, 10-13): each term and its quote from the lease, whole.
  return { kept: { value, quote, ...(Number.isInteger(page) && page > 0 ? { page } : {}) } };
}

/** Every term Claude sent, as sent, shape checked. Pure. */
export function readTerms(args: Record<string, unknown>, lease: string): { terms: LeaseTerms; left: string[]; unread: string[]; notKept: Array<keyof LeaseTerms> } {
  const left: string[] = [];
  const one = (raw: unknown, label: string, wordsAreValue = false) => {
    const r = checkQuoted(raw as Record<string, unknown> | string | null, lease, label, wordsAreValue);
    if (r.why) left.push(r.why);
    if (r.unread) unread.push(label);
    return r.kept;
  };
  const unread: string[] = [];
  const t: LeaseTerms = {};
  // The day of each, as Claude typed it (YYYY-MM-DD) beside the lease's words; a start or end with none keeps its words only.
  const dayOf = (raw: unknown) => isoDay(raw && typeof raw === "object" ? str((raw as Record<string, unknown>).on) : null);
  const start = one(args.start, "the start"); if (start) { const on = dayOf(args.start); t.start = { ...start, ...(on ? { on } : {}) }; }
  const end = one(args.end, "the end"); if (end) { const on = dayOf(args.end); t.end = { ...end, ...(on ? { on } : {}) }; }
  const steps = sent(args.rentSteps).map((r, i) => {
    const k = one(r, `rent step ${i + 1}`, true);
    if (!k) return null;
    const from = str(r.from);
    if (k && !from) { left.push(`rent step ${i + 1}: no day it starts`); return null; }
    // The lease's steps this one replaces, as Claude named them by their "from": one, or a list.
    const replaces = (Array.isArray(r.replaces) ? r.replaces : r.replaces != null ? [r.replaces] : []).map(str).filter(Boolean);
    // ITS FIGURES, TYPED BESIDE THE WORDS (the realtor's #3544): the amount, per month or year, and a fixed yearly
    // increase in percent. Kept only when the amount is a number; the words stay the lease's own.
    const fromOn = isoDay(str(r.fromOn) || null) ?? undefined;
    if (r.fromOn != null && !fromOn) left.push(`rent step ${i + 1}: its day ("${str(r.fromOn).slice(0, 40)}") did not come as a day (YYYY-MM-DD)`);
    const amount = Number(r.amount), per = r.per === "year" ? "year" : r.per === "month" ? "month" : null, rise = Number(r.yearlyRisePct);
    const figures: RentFigures | null = Number.isFinite(amount) && amount > 0 && per ? { amount, per, ...(Number.isFinite(rise) && rise > 0 && rise <= 50 ? { yearlyRisePct: rise } : {}) } : null;
    return k ? { ...k, from, ...(fromOn ? { fromOn } : {}), ...(replaces.length ? { replaces } : {}), ...(figures ? { figures } : {}) } : null;
  }).filter((x): x is Quoted & { from: string; replaces?: string[] } => !!x);
  if (steps.length) t.rentSteps = steps;
  const options = sent(args.options).map((r, i) => {
    const k = one(r, `option ${i + 1}`, true);
    if (!k) return null;
    const kind = (["renew", "expand", "terminate", "purchase", "other"].includes(str(r.kind).toLowerCase()) ? str(r.kind).toLowerCase() : "other"); // parse-only: membership in a typed list, our own keys or ids
    const days = Number(r.noticeDays);
    const noticeDays = Number.isInteger(days) && days > 0 ? days : undefined;
    // The notice day as Claude typed it, YYYY-MM-DD (g11): nothing reads a day out of words.
    const noticeBy = isoDay(str(r.noticeBy) || null) ?? undefined;
    if (str(r.noticeBy) && !noticeBy) left.push(`option ${i + 1}: the notice day ("${str(r.noticeBy).slice(0, 40)}") did not come as a day (YYYY-MM-DD)`);
    if (r.noticeDays != null && !noticeDays) left.push(`option ${i + 1}: the notice days are not a whole number`);
    return { ...k, kind, ...(noticeDays ? { noticeDays } : {}), ...(noticeBy ? { noticeBy } : {}) };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  if (options.length) t.options = options;
  const nnn = one(args.nnn, "the triple-net terms"); if (nnn) t.nnn = { ...nnn, ...(str((args.nnn as Record<string, unknown>)?.cap) ? { cap: str((args.nnn as Record<string, unknown>).cap) } : {}) };
  const deposit = one(args.deposit, "the deposit"); if (deposit) t.deposit = deposit;
  const ins = one(args.insurance, "the insurance"); if (ins) {
    const said = str((args.insurance as Record<string, unknown>)?.renewBy);
    const by = isoDay(said || null);
    if (said && !by) left.push(`the insurance renewal day ("${said.slice(0, 40)}") did not come as a day (YYYY-MM-DD)`);
    t.insurance = { ...ins, ...(by ? { renewBy: by } : {}) };
  }
  const repairs = arr(args.repairs).map((r, i) => {
    const k = one({ ...r, value: str(r.item) }, `repair ${i + 1}`);
    const who = str(r.who).toLowerCase();
    return k && (who === "landlord" || who === "tenant") ? { ...k, item: k.value, who } : null;
  }).filter((x): x is NonNullable<typeof x> => !!x);
  if (repairs.length) t.repairs = repairs;
  const premises = one(args.premises, "the premises", true);
  if (premises) {
    const raw = (args.premises && typeof args.premises === "object" ? (args.premises as Record<string, unknown>).sf : undefined);
    // Square feet as Claude typed them: 5470, "5,470" (parse-only: digits and commas). Anything else is said as not kept.
    const sf = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.trim().replace(/,/g, "")) : NaN;
    if (raw != null && !(Number.isFinite(sf) && sf > 0)) left.push(`the premises' square feet ("${str(raw)}"): not a number`);
    t.premises = { ...premises, ...(Number.isFinite(sf) && sf > 0 ? { sf: Math.round(sf) } : {}) };
  }
  // A term Claude sent that nothing of was kept: said as that, never as "not in the lease".
  const notKept = TERM_KEYS.filter((k) => args[k] != null && !(Array.isArray(t[k]) ? (t[k] as unknown[]).length : t[k]));
  return { terms: t, left, unread, notKept };
}

const TERM_KEYS: Array<keyof LeaseTerms> = ["start", "end", "rentSteps", "options", "nnn", "deposit", "insurance", "repairs", "premises"];

/** A rent step's day as a key: its typed day (fromOn), else its words as kept. */
const stepDay = (s: { from: string; fromOn?: string }) => s.fromOn ?? s.from.trim().toLowerCase();
export { rentByYear, rentYears };

/** Kept terms with an amendment's on top: a term it states replaces the lease's, marked as from it. Pure. */
export function withAmendment(base: LeaseTerms, amend: LeaseTerms, on = ""): LeaseTerms {
  return noticeFollowsEnd(base, keepReplaced(base, amendedTerms(base, amend), on), amend, on);
}

/**
 * AN OPTION'S NOTICE DAY FOLLOWS THE END WHEN THE END MOVES (the test lane's Flow 4, 10-15: an amendment moved the end from
 * October 31, 2031 to March 31, 2032 and the renewal notice stayed January 31, 2031, a fixed day worked from the old end).
 * The stored notice term is how far before the old end the stored day fell, both typed days: whole months when the two days
 * sit on the same day of the month (or both on a month's last day), else days. That same distance before the new end is the
 * new day. An option this read states itself keeps its own day. The old day is kept, marked replaced. Nothing is read from
 * words. Pure.
 */
function noticeFollowsEnd(base: LeaseTerms, out: LeaseTerms, read: LeaseTerms, on: string): LeaseTerms {
  const oldEnd = base.end?.on ?? null, newEnd = out.end?.on ?? null;
  if (!oldEnd || !newEnd || oldEnd === newEnd || !out.options?.length) return out;
  const gone: NonNullable<LeaseTerms["replaced"]> = [];
  const options = out.options.map((o) => {
    if (!o.noticeBy || read.options?.some((a) => a.kind === o.kind)) return o;
    const was = o.noticeBy;
    const moved = sameDistanceBefore(oldEnd, was, newEnd);
    if (moved === was) return o;
    gone.push({ term: "optionNotice", was: { value: was, quote: o.quote, ...(o.page ? { page: o.page } : {}) }, on });
    return { ...o, noticeBy: moved };
  });
  return gone.length ? { ...out, options, replaced: [...(out.replaced ?? []), ...gone] } : out;
}

/** Each option notice day this save moved with the end (noticeFollowsEnd), said with its new day and its old. Pure. */
export function noticeMovedLines(before: LeaseTerms, after: LeaseTerms): string[] {
  const fresh = (after.replaced ?? []).slice((before.replaced ?? []).length).filter((r) => r.term === "optionNotice");
  return fresh.flatMap((r) => {
    const o = (after.options ?? []).find((x) => x.quote === r.was.quote && x.noticeBy);
    return o?.noticeBy ? [`The option's notice day moves to ${sayIsoForPeople(o.noticeBy, "UTC", { year: true })} (it was ${sayIsoForPeople(r.was.value, "UTC", { year: true })}), the same distance before the new end as it was before the old one.`] : [];
  });
}

/** The day as far before `newEnd` as `day` was before `oldEnd`: in months when the days of the month line up, else in days. Pure. */
export function sameDistanceBefore(oldEnd: string, day: string, newEnd: string): string {
  const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
  const last = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const [ey, em, ed] = parts(oldEnd), [dy, dm, dd] = parts(day), [ny, nm, nd] = parts(newEnd);
  const endLast = ed === last(ey, em), dayLast = dd === last(dy, dm);
  if (ed === dd || (endLast && dayLast)) {
    const months = (ey - dy) * 12 + (em - dm);
    const t = ny * 12 + (nm - 1) - months, y = Math.floor(t / 12), m = (t % 12) + 1;
    const d = endLast && dayLast && nd === last(ny, nm) ? last(y, m) : Math.min(nd, last(y, m));
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  return addDays(newEnd, -Math.round((Date.parse(`${oldEnd}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000));
}
function amendedTerms(base: LeaseTerms, amend: LeaseTerms): LeaseTerms {
  const mark = <T extends Quoted>(q: T): T => ({ ...q, source: "amendment" });
  const out: LeaseTerms = { ...base };
  for (const k of ["start", "end", "nnn", "deposit", "insurance", "premises"] as const) if (amend[k]) (out as Record<string, unknown>)[k] = mark(amend[k] as Quoted);
  // AN AMENDMENT CHANGES ONLY THE STEPS IT NAMES (Flow 4 on the bridge, 10-06): its one step replaced the
  // lease's whole schedule, and the months before it and the steps after it were gone. A step on the same
  // day is replaced; a step on a new day is added; every other step stays.
  if (amend.rentSteps?.length) {
    const list = [...(base.rentSteps ?? [])];
    // A STEP THE AMENDMENT REPLACES IS MARKED, NOT DROPPED (Flow 4 regression, 10-06: the lease's steps from
    // month 13 read as still in force beside the amendment's). Which steps it replaces is Claude's reading,
    // passed on the amendment's step (replaces, by each step's "from" as kept); the lease's step stays as history.
    const sameFrom = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase(); // parse-only: whitespace and line breaks
    for (const a of amend.rentSteps) {
      for (const r of a.replaces ?? []) {
        const i = list.findIndex((x) => x.source !== "amendment" && !x.replacedBy && sameFrom(x.from, r));
        if (i >= 0) list[i] = { ...list[i], replacedBy: a.from };
      }
      const at = list.findIndex((x) => !x.replacedBy && stepDay(x) === stepDay(a));
      if (at < 0) list.push(mark(a)); else list[at] = mark(a);
    }
    out.rentSteps = byDay(list);
  }
  if (amend.options?.length) out.options = [...(base.options ?? []).filter((o) => !amend.options!.some((a) => a.kind === o.kind)), ...amend.options.map(mark)];
  if (amend.repairs?.length) out.repairs = [...(base.repairs ?? []).filter((r) => !amend.repairs!.some((a) => a.item.toLowerCase() === r.item.toLowerCase())), ...amend.repairs.map(mark)];
  return out;
}

/**
 * An amendment's rent steps passed with no `replaces`, beside lease steps still in force: Claude is told
 * which lease steps stand, so it says which the amendment replaces (Flow 4 regression, 10-06). "" otherwise. Pure.
 */
export function replacesNote(base: LeaseTerms, amend: LeaseTerms): string {
  if (!amend.rentSteps?.length || amend.rentSteps.some((a) => a.replaces?.length)) return "";
  const standing = (base.rentSteps ?? []).filter((x) => x.source !== "amendment" && !x.replacedBy && !amend.rentSteps!.some((a) => stepDay(a) === stepDay(x)));
  if (!standing.length) return "";
  return `\n\n${forClaude(`the lease's own rent steps still in force beside the amendment's: ${standing.map((x) => `from "${x.from}" (${x.value})`).join("; ")}. If the amendment replaces any of them, call lease_terms again with amendment: true and the same rent step with replaces: ["<each replaced step's from, as written here>"]; they are kept as history, marked replaced. If it replaces none, nothing more is needed.`)}`;
}

/**
 * The same lease read again (Bug 349): what this read states is added to the kept terms, or
 * corrects the same term; a kept term this read leaves out stays. A second save once replaced the
 * first, so a call that only added a missed repair wiped the dates, rent, option and deposit. A
 * term an amendment put on top is never taken back by a read of the lease under it. Pure.
 */
export function withReread(base: LeaseTerms, again: LeaseTerms, on = ""): LeaseTerms {
  return noticeFollowsEnd(base, keepReplaced(base, rereadTerms(base, again), on), again, on);
}
function rereadTerms(base: LeaseTerms, again: LeaseTerms): LeaseTerms {
  const fromAmendment = (q: Quoted | undefined) => q?.source === "amendment";
  const out: LeaseTerms = { ...base };
  for (const k of ["start", "end", "nnn", "deposit", "insurance", "premises"] as const) if (again[k] && !fromAmendment(base[k])) (out as Record<string, unknown>)[k] = again[k];
  const merge = <T extends Quoted>(kept: T[] | undefined, read: T[] | undefined, key: (x: T) => string): T[] | undefined => {
    if (!read?.length) return kept;
    const list = [...(kept ?? [])];
    for (const r of read) {
      const at = list.findIndex((x) => key(x) === key(r));
      if (at < 0) list.push(r);
      else if (!fromAmendment(list[at])) list[at] = r;
    }
    return list;
  };
  out.rentSteps = merge(base.rentSteps, again.rentSteps, stepDay);
  if (out.rentSteps?.length) out.rentSteps = byDay(out.rentSteps);
  out.options = merge(base.options, again.options, (o) => o.kind);
  out.repairs = merge(base.repairs, again.repairs, (r) => r.item.trim().toLowerCase());
  for (const k of ["rentSteps", "options", "repairs"] as const) if (!out[k]?.length) delete out[k];
  return out;
}

/** What a later save of the lease kept from before, for the reply: the terms it did not restate. Pure. */
export function keptFromBefore(base: LeaseTerms, again: LeaseTerms): string[] {
  const names: Record<Exclude<keyof LeaseTerms, "replaced">, string> = { start: "the start", end: "the end", rentSteps: "the rent steps", options: "the options", nnn: "the triple-net terms", deposit: "the deposit", insurance: "the insurance", repairs: "who repairs what", premises: "the premises", dated: "the day the lease is dated" };
  return (Object.keys(names) as Array<Exclude<keyof LeaseTerms, "replaced">>).filter((k) => {
    const b = base[k]; const a = again[k];
    return Array.isArray(b) ? b.length > 0 && !(Array.isArray(a) && a.length) : !!b && !a;
  }).map((k) => names[k]);
}

/** The dates the terms put on Today, each with when it comes up. Pure; days are ISO dates. */
/** `after`: what is said after the day ("the rent changes on January 1, 2027: <the step's words>"), for a step with no figures. */
/** `from`: the kept term the date comes from, with its words and where they came from (the task it makes says it). */
export type LeaseDate = { kind: string; what: string; on: string; showFrom: string; after?: string; from?: Quoted };
export function datesOf(t: LeaseTerms, today: string): LeaseDate[] {
  const out: LeaseDate[] = [];
  const end = t.end?.on ?? null;
  if (end) out.push({ kind: "leaseEnd", what: "the lease ends", on: end, showFrom: addDays(end, -WINDOWS.leaseEnd), from: t.end });
  // THE FIRST RENT OF A LEASE IS ITS RENT, NOT A CHANGE (the realtor's briefing, 10-09: a starting rent of
  // $9,240 on the day the lease begins was read as an overdue rent increase; the owner: it "should be just 9,240").
  // By the two stored days: a step that starts on the lease's own first day. No word read.
  const begins = t.start?.on ?? null;
  for (const s of (t.rentSteps ?? []).filter((x) => !x.replacedBy)) {
    const on = s.fromOn ?? null;
    // A STEP'S FIGURES, NOT ITS WORDS, IN THE LINE (the test lane on stable-38, 10-12: "the rent goes to 3% increase each
    // January 1, starting January 1, 2028 on January 1, 2028"). With typed figures the line says the amount and the rise;
    // with none, the step's words as kept.
    const f = s.figures;
    // A STEP WITH NO FIGURES HAS ITS WORDS AFTER ITS DAY (the realtor's #598, 10-15: "the rent goes to $10,000/month; annual rent
    // increases remain 3%, occurring every January 1, beginning January 1, 2028 on January 1, 2027"): the step's words carry days
    // of their own, so the day the step starts is said first and the words, as kept, after it.
    const rent = f?.amount ? `$${f.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} a ${f.per}${f.yearlyRisePct ? `, rising ${f.yearlyRisePct}% a year` : ""}` : null;
    const starts = !!begins && on === begins;
    if (on) out.push(rent
      ? { kind: "rentStep", what: starts ? `the lease starts, rent ${rent}` : `the rent goes to ${rent}`, on, showFrom: addDays(on, -WINDOWS.rentStep), from: s }
      : { kind: "rentStep", what: starts ? "the lease starts" : "the rent changes", after: `rent ${s.value}`, on, showFrom: addDays(on, -WINDOWS.rentStep), from: s });
  }
  // EACH YEAR OF A YEARLY RISE IS ITS OWN DATE (the test lane's wander, W39, 10-14: one step rising 3% a year gave a date for
  // its first year only, so an amendment's added years had none). The years and their rent as rentYears works them from the
  // stored step; nothing else is computed here.
  for (const y of rentYears(t)) {
    if (!y.worked || y.amount == null || !y.per) continue;
    out.push({ kind: "rentStep", what: `the rent goes to $${y.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} a ${y.per}`, on: y.on, showFrom: addDays(y.on, -WINDOWS.rentStep), ...(y.worked ? { from: y.worked.from } : {}) });
  }
  for (const o of t.options ?? []) {
    const on = o.noticeBy ? o.noticeBy : o.noticeDays && end ? addDays(end, -o.noticeDays) : null;
    if (on) out.push({ kind: "optionNotice", what: `notice is due for the option to ${o.kind === "other" ? "act" : o.kind}`, on, showFrom: addDays(on, -WINDOWS.optionNotice), from: o });
  }
  const ins = t.insurance?.renewBy ?? null;
  if (ins) out.push({ kind: "insurance", what: "the insurance certificate is due again", on: ins, showFrom: addDays(ins, -WINDOWS.insurance), from: t.insurance });
  return out.filter((d) => d.on >= today).sort((a, b) => a.on.localeCompare(b.on));
}

/** The terms as he reads them, each with the lease's words. Pure. */
/** A sentence joined after a name that ends in its own full stop ("Harlow Seed Co.") keeps one stop, never two. Pure. */
export const oneStop = (text: string) => text.replace(/([A-Za-z])\.\.(?!\.)/g, "$1."); // parse-only: double full stop

export function sayTerms(t: LeaseTerms, /** Terms sent this time and not kept (Flow 4 row 3): never said as "not in the lease". */ notKept: Array<keyof LeaseTerms> = [],
  /** Only the terms it states (a proposal beside the lease): nothing said for a term it does not carry. */ statedOnly = false): string[] {
  // A TERM NOT RECORDED IS NOT SAID TO BE ABSENT FROM THE LEASE (the test lane on #3544, 10-12: a lease stating a deposit
  // of $18,480 read "Deposit: not in the lease" because the deposit was not passed that time). Said as not recorded yet.
  const missing = (k: keyof LeaseTerms) => (notKept.includes(k) ? "sent, not kept (below)" : "not recorded from the lease yet"); // parse-only: membership in a typed list, our own keys or ids
  // WHERE IT CAME FROM, ON EVERY LINE (the owner's #58), AND SIGNED ONLY WHEN PASSED SO (signedSaid): "signed" for a term passed
  // with signed: true; "agreed, not signed yet" for one he stated in chat; "read from the lease file" (on its day, when kept)
  // for one read from an upload; nothing for one kept before this was stored.
  const q = (x: Quoted) => ` ("${x.quote}"${x.page ? `, page ${x.page}` : ""}${x.source === "amendment" ? ", from the amendment" : ""})${signedSaid(x)}${x.scanned ? `, ${SCAN_CHECK}` : ""}`;
  const lines: string[] = [];
  // A term the call does not carry: said as not recorded, or, for a proposal (statedOnly), not said at all.
  const absent = (line: string): string[] => (statedOnly ? [] : [line]);
  // A DAY READ FROM THE LEASE AND KEPT IN THE DATE'S OWN FORM IS SAID IN WORDS (the desk, 10-10): these lines are also
  // what stands under a building on the web and on the phone, printed as they arrive. His lease's own words stay as kept.
  lines.push(...(t.start ? [`- Start: ${leaseDaySaid(t.start.value)}${q(t.start)}`] : absent(`- Start: ${missing("start")}`)));
  lines.push(...(t.end ? [`- End: ${leaseDaySaid(t.end.value)}${q(t.end)}`] : absent(`- End: ${missing("end")}`)));
  lines.push(...(t.rentSteps?.length ? t.rentSteps.map((s) => `- Rent from ${leaseDaySaid(s.from)}: ${s.value}${q(s)}${s.replacedBy ? `, replaced by the amendment's step from ${leaseDaySaid(s.replacedBy)} (kept as history, not in force)` : ""}`) : absent(`- Rent steps: ${missing("rentSteps")}`)));
  // A proposal alone is not the lease: no year-by-year rent is worked from it.
  const yearly = statedOnly ? [] : rentByYear(t);
  if (yearly.length) lines.push(`- Rent each lease year, worked out from the terms (not written in the lease): ${yearly.join("; ")}`);
  lines.push(...(t.options?.length ? t.options.map((o) => `- Option to ${o.kind}: ${o.value}${o.noticeBy ? `, notice by ${sayIsoForPeople(o.noticeBy, "UTC", { year: true })}` : o.noticeDays ? `, notice ${o.noticeDays} days before the end` : ""}${q(o)}`) : absent(`- Options: ${missing("options")}`)));
  lines.push(...(t.nnn ? [`- Triple net: ${t.nnn.value}${t.nnn.cap ? `, cap ${t.nnn.cap}` : ""}${q(t.nnn)}`] : absent(`- Triple net: ${missing("nnn")}`)));
  lines.push(...(t.deposit ? [`- Deposit: ${t.deposit.value}${q(t.deposit)}`] : absent(`- Deposit: ${missing("deposit")}`)));
  lines.push(...(t.insurance ? [`- Insurance: ${t.insurance.value}${t.insurance.renewBy ? `, renewed by ${sayIsoForPeople(t.insurance.renewBy, "UTC", { year: true })}` : ""}${q(t.insurance)}`] : absent(`- Insurance: ${missing("insurance")}`)));
  lines.push(...(t.repairs?.length ? t.repairs.map((r) => `- Repairs, ${r.item}: the ${r.who}${q(r)}`) : absent(`- Who repairs what: ${missing("repairs")}`)));
  // The premises are said when kept or sent: a lease read before they were kept says nothing new.
  if (t.premises) lines.push(`- Premises: ${t.premises.value}${t.premises.sf ? `, ${t.premises.sf.toLocaleString("en-US")} SF` : ""}${q(t.premises)}`);
  else if (notKept.includes("premises")) lines.push(`- Premises: ${missing("premises")}`); // parse-only: membership in a typed list, our own keys or ids
  // Said only when kept: it comes from a notice, never from a read of the lease.
  if (t.dated) lines.push(`- Lease dated: ${leaseDaySaid(t.dated.value)}${q(t.dated)}`);
  // What was replaced, kept and said (LeaseTerms.replaced).
  const TERM_SAID = { start: "the start", end: "the end", nnn: "the triple-net terms", deposit: "the deposit", insurance: "the insurance", premises: "the premises", optionNotice: "the option's notice day" } as const;
  for (const r of t.replaced ?? []) lines.push(`- Replaced: ${TERM_SAID[r.term]} was ${r.term === "optionNotice" ? sayIsoForPeople(r.was.value, "UTC", { year: true }) : r.was.value}${r.on ? ` (replaced ${leaseDaySaid(r.on)}${r.term === "optionNotice" ? ", worked out again from the new end" : ""})` : ""}${q(r.was)}`);
  return lines;
}

type TenancyRow = import("./tenancyStore").Tenancy;

/**
 * The tenancy Claude named: by its id, or by the tenant's exact name on a building.
 *
 * TO RECORD A LEASE, THE CALL NAMES ITS TENANT (the owner's number one, 10-10; the test lane's sweep, row B9; the
 * desk's decision, his to reverse). With no number and no name, every tenant not past was a fit, and when that
 * was exactly one the lease's terms, dates and rent were recorded on that tenant: a lease read for a tenant not
 * yet on file landed on the one tenant he has. `recording`: with neither, nothing is recorded and he is asked
 * whose lease it is, the tenants listed, even when there is one. A read of the kept terms is as it was.
 */
async function tenancyFor(biz: Biz, args: Record<string, unknown>, recording = false): Promise<{ ok: true; t: TenancyRow } | { ok: false; say: string }> {
  // Read through the tenancy's store (G3.2): each tenant as its contract types it.
  const { tenancyById, tenancyRows } = await import("./tenancyStore");
  const id = idOf(args.tenancyId);
  if (id != null) {
    const t = await tenancyById(biz.id, id);
    return t ? { ok: true, t } : { ok: false, say: `That tenant is not on file. Nothing was recorded.\n\n${forClaude(TENANT_NOTE)}` };
  }
  // A tenant's name, whole and exactly as stored (resolver.ts namedExactly, item 2.8); never compared by its case or its words.
  const name = str(args.tenant);
  const all = await tenancyRows(biz.id);
  const pid = idOf(args.propertyId);
  const live = all.filter((t) => (pid == null || t.propertyId === pid) && t.status !== "past");
  const hits = name ? namedExactly(live, (t) => t.tenantName, name) : live;
  if (recording && !name && hits.length) {
    const lines = await Promise.all(hits.map(async (t) => `- tenant #${t.id} ${t.tenantName}${t.unit ? `, ${sayUnit(t.unit)}` : ""} at ${(await getProperty(biz.id, t.propertyId))?.address ?? "a building"}`)); // rule4-ok: names a building whose address is not on file in our line
    return { ok: false, say: [`Whose lease is this? Nothing was recorded. ${hits.length === 1 ? "The tenant on file:" : "The tenants on file:"}`, ...lines].join("\n")
      + `\n\n${forClaude("lease_terms records a lease on the tenant the call names by tenancyId. When the lease names a tenant who is not on this list, change_record {\"kind\":\"tenancy\",\"op\":\"add\"} puts them on file first. When you cannot tell from the lease, ask him.")}` };
  }
  // A name only narrows the tenants listed, each with its id (G3.13: no write takes a name for a reference). The one tenant on
  // file is not taken by itself for a read either (step 6, the owner's order 10-21): the tenant is Claude's, by tenancyId.
  if (hits.length) {
    const lines = await Promise.all(hits.map(async (t) => `- tenant #${t.id} ${t.tenantName}${t.unit ? `, ${sayUnit(t.unit)}` : ""} at ${(await getProperty(biz.id, t.propertyId))?.address ?? "a building"}`)); // rule4-ok: names a building whose address is not on file in our line
    return { ok: false, say: [`${hits.length === 1 ? "The tenant on file" : "The tenants on file"}${name ? " of that name" : ""}, by id: Nothing was read or recorded.`, ...lines].join("\n")
      + `\n\n${forClaude("lease_terms with tenancyId, the one the lease is for, records it.")}` };
  }
  if (!hits.length) {
    return { ok: false, say: `${name ? `No tenant on file is called "${str(args.tenant)}"` : "No tenant was passed"}. Nothing was recorded.\n\n${forClaude(TENANT_NOTE)}` };
  }
  const lines = await Promise.all(hits.map(async (t) => `- tenant #${t.id} ${t.tenantName}${t.unit ? `, ${sayUnit(t.unit)}` : ""} at ${(await getProperty(biz.id, t.propertyId))?.address ?? "a building"}`)); // rule4-ok: names a building whose address is not on file in our line
  return { ok: false, say: ["Which tenant? Nothing was recorded; pass its tenancyId:", ...lines].join("\n") };
}

/** Whose lease it is: a tenant in a building he manages, or a client he represented on a deal (New feature 67). */
type LeaseOwner = { key: { tenancyId: number } | { dealId: number }; name: string };

/**
 * WHEN A REMINDER FIRST SHOWS (the realtor's hour, 10-07: a November 1 rent step saved on October 6
 * had its window start October 2, already past, so it rang the second it was saved). The start of
 * its window at 16:00 UTC, as before; a window already open shows at the next 16:00 UTC after now,
 * never at once. Pure.
 */
export function showsAt(showFrom: string, now = new Date()): Date {
  const at = new Date(`${showFrom}T16:00:00Z`);
  if (at.getTime() > now.getTime()) return at;
  const next = new Date(`${now.toISOString().slice(0, 10)}T16:00:00Z`);
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/**
 * The reply's line for the reminders put on Today: each date, and the day it first shows. Pure.
 *
 * A DATE THAT COULD NOT BE PUT ON TODAY IS NAMED (the desk, 10-10). The reminders were softened: when they could
 * not be written the reply said "No coming date in it to put on Today", of a lease with an end and a notice day,
 * and he believed its dates were on Today. `missed` are the coming dates that are not on Today; with any, the
 * line never says there is no coming date, and Claude is told what puts them on. `unsure`: the failure came
 * before any date was written (the lease's older reminders could not be read or cleared), so an older reminder
 * may still stand: the dates are said as ones that MAY not be on Today, never as surely off it.
 */
/** A lease date as a line says it: what, on its day, and the step's words after the day when it has them. Pure. */
const dateLine = (d: { what: string; on: string; after?: string }) => `${d.what} on ${sayDay(d.on)}${d.after ? `: ${d.after}` : ""}`;

export function sayReminders(shown: Array<{ what: string; on: string; shows: Date; after?: string }>, missed: Array<{ what: string; on: string; after?: string }> = [], unsure = false,
  /** His reminders left as they were, and the ones moved to a new day (remindersFor). */ also: { keptAsWere?: string[]; moved?: string[]; wordsDiffer?: string[]; replaced?: string[]; made?: string[]; unchanged?: string[] } = {}): string {
  // EVERY REMINDER BY WHAT HAPPENED TO IT (the realtor's #3762): made, moved, retired, left as it was.
  const said = [
    ...(also.made?.length ? [`Reminders made: ${also.made.join("; ")}.`] : []),
    ...(also.moved?.length ? [`Moved: ${also.moved.join("; ")}.`] : []),
    // Kept, closed as replaced, never deleted (remindersFor, a signed amendment's term for the same day).
    ...(also.replaced?.length ? [`Retired, kept and closed as replaced by the amendment: ${also.replaced.join("; ")}.`] : []),
    ...(also.unchanged?.length ? [`Already on Today, unchanged: ${also.unchanged.join("; ")}.`] : []),
    ...(also.keptAsWere?.length ? [`Kept as they were, not among the lease's dates now: ${also.keptAsWere.join("; ")}.`] : []),
    ...(also.wordsDiffer?.length ? [`Kept as they were, though the lease now says otherwise: ${also.wordsDiffer.join("; ")}.`] : []),
  ];
  const note = also.keptAsWere?.length || also.wordsDiffer?.length ? `\n\n${forClaude("those reminders are untouched; whether to close or reword any of them is his to say.")}` : "";
  const withSaid = (line: string) => [line, ...said].filter(Boolean).join("\n") + note;
  const on = shown.length ? `On Today ahead of time: ${shown.map((d) => `${dateLine(d)} (shows from ${sayDay(d.shows.toISOString().slice(0, 10))})`).join("; ")}.` : "";
  if (!missed.length) return withSaid(on || "No coming date in it to put on Today.");
  return [
    ...(on ? [on] : []),
    `${unsure ? "May NOT be on Today, the reminders could not be written just now" : "NOT on Today, it could not be put there just now"}: ${missed.map(dateLine).join("; ")}. The terms are kept.`,
    ...said,
    "",
    forClaude(`the dates named ${unsure ? "may have" : "have"} no reminder. Tell him that plainly; never say the lease has no coming date, and never that these are on Today. lease_terms again with the same arguments puts them on.`),
  ].join("\n") + note;
}

/** What remindersFor did: the dates on Today, and the coming dates that could not be put there. */
type Reminded = { shown: Array<{ what: string; on: string; shows: Date; after?: string }>; missed: Array<{ what: string; on: string; after?: string }>; unsure?: boolean;
  /** His reminders from this lease whose date the lease no longer has: left as they are, and said. */
  keptAsWere?: string[]; moved?: string[];
  /** His reminders on the same day whose words the lease now says otherwise: left as they are, each with what the lease says. */
  wordsDiffer?: string[];
  /** His reminders a signed amendment's term for the same day replaced: kept, closed as replaced, each with what replaced it. */
  replaced?: string[];
  /** Each reminder this read made new, and each already on Today for its day with the same words, left as it is (the realtor's #3762). */
  made?: string[]; unchanged?: string[];
  /** Each reminder this read made, moved or retired, by id, with how it was before, so the lease change's undo can put it back. */
  touched?: TouchedReminder[] };
/** A reminder a lease read changed: made new, moved to another day, or retired as replaced; `was`, the row before (moved, retired). */
export type TouchedReminder = { id: number; how: "made" | "moved" | "retired"; title: string;
  /** The row before, as its typed columns had it (a line kept before G3.5 has no aboutDay or madeFrom*: those are left as they are). */
  /** What it came to, its typed columns (step 6); none on a line kept before step 6, whose outcome is left as it is on undo. */
  was?: { title: string; status: string; remindedAt: string | null; dueAt: string | null; description: string | null;
    outcomeStatus?: string | null; outcomeDetail?: string | null; outcomeAt?: string | null;
    aboutDay?: string | null; madeFromKind?: string | null; madeFromId?: number | null; madeFromTerm?: string | null; madeFromSaid?: string | null } };
const noneReminded = (dates: ReturnType<typeof datesOf>): Reminded => ({ shown: [], missed: dates.map(({ what, on, after }) => ({ what, on, ...(after ? { after } : {}) })), unsure: true });

/** The record a lease reminder is made from (taskTies.ts madeFrom): kind and #id, the term, and the term said with its words. Pure. */
export function madeFromLease(who: LeaseOwner, d: LeaseDate): TaskMadeFrom {
  const key = "tenancyId" in who.key ? { kind: "tenancy", id: who.key.tenancyId } : { kind: "deal", id: who.key.dealId };
  const q = d.from;
  const where = q?.source === "amendment" ? `the amendment to the lease of ${who.name}` : `the lease of ${who.name}`;
  const how = q ? signedSaid(q) : "";
  return { ...key, term: d.kind, said: q ? `${where}: "${q.quote}"${how}` : where };
}

/** Reminders for these dates, replacing the ones made from this lease before. */
async function remindersFor(biz: Biz, who: LeaseOwner, label: string, dates: ReturnType<typeof datesOf>,
  /** A signed amendment is being read: its step for a day takes that day's reminder (the old one marked replaced, a new one made). */ amendedNow = false): Promise<Reminded> {
  const db = await getDb();
  if (!db) return noneReminded(dates);
  // A LEASE'S REMINDERS ARE MOVED, NEVER DELETED AND MADE AGAIN (the realtor's account, 10-12, #3546: an amendment's read
  // deleted his renewal and lease-end reminders and made new ones, and a start reminder that had already rung was kept
  // beside a new copy of itself). Each coming date takes the reminder this lease already has for its kind and day, or
  // for its kind when there is one of that kind left: kept as it is when its day is the same, moved (its day, title and
  // ringing) when the day changed. A reminder whose date the lease no longer has is closed, marked so, never deleted.
  // THIS LEASE'S REMINDERS ARE FOUND BY THEIR TYPED COLUMNS (G3.5): the tenancy's (or the deal's) #id, the date's kind
  // (madeFromTerm) and the day it is about (aboutDay); open ones only, on his list.
  const own = "tenancyId" in who.key ? eq(tasks.tenancyId, who.key.tenancyId) : eq(tasks.dealId, who.key.dealId);
  const ownKind = "tenancyId" in who.key ? "tenancy" : "deal";
  const mine = (await db.select({ id: tasks.id, title: tasks.title, status: tasks.status, remindedAt: tasks.remindedAt, dueAt: tasks.dueAt, description: tasks.description,
    outcomeStatus: tasks.outcomeStatus, outcomeDetail: tasks.outcomeDetail, outcomeAt: tasks.outcomeAt,
    aboutDay: tasks.aboutDay, madeFromKind: tasks.madeFromKind, madeFromId: tasks.madeFromId, madeFromTerm: tasks.madeFromTerm, madeFromSaid: tasks.madeFromSaid }).from(tasks)
    .where(and(eq(tasks.businessId, biz.id), own, isNotNull(tasks.aboutDay), isNotNull(tasks.madeFromTerm), or(isNull(tasks.madeFromKind), eq(tasks.madeFromKind, ownKind)),
      notInArray(tasks.status, ["done", "merged", "cancelled"]), onList())).orderBy(tasks.id))
    .map((r) => ({ ...r, date: { kind: r.madeFromTerm as string, on: String(r.aboutDay) } }));
  const now = new Date();
  const out: Reminded = { shown: [], missed: [], touched: [] };
  // Each reminder as it was before this read changed it, for the lease change's undo (leaseChangeNote, entities/index.ts).
  const wasRow = (r: (typeof mine)[number]): TouchedReminder["was"] => ({ title: r.title, status: r.status, remindedAt: r.remindedAt ? new Date(r.remindedAt).toISOString() : null, dueAt: r.dueAt ? new Date(r.dueAt).toISOString() : null, description: r.description,
    outcomeStatus: r.outcomeStatus ?? null, outcomeDetail: r.outcomeDetail ?? null, outcomeAt: r.outcomeAt ? new Date(r.outcomeAt).toISOString() : null,
    aboutDay: r.aboutDay ?? null, madeFromKind: r.madeFromKind ?? null, madeFromId: r.madeFromId ?? null, madeFromTerm: r.madeFromTerm ?? null, madeFromSaid: r.madeFromSaid ?? null });
  const used = new Set<number>();
  const take = (kind: string, on: string) => mine.find((r) => !used.has(r.id) && r.date?.kind === kind && r.date?.on === on)
    ?? mine.find((r) => !used.has(r.id) && r.date?.kind === kind && !dates.some((d) => d.kind === kind && d.on === r.date?.on));
  for (const d of dates) {
    const shows = showsAt(d.showFrom, now);
    const title = `${who.name} at ${label}: ${dateLine(d)}`.slice(0, 512);
    // THE RECORD IT IS MADE FROM, ON THE TASK (the realtor's #3759): the lease's owner by kind and #id, the term, and the term's
    // own words said on the task's line (taskTies.ts madeFrom). Its words and where they came from are the kept term's.
    const madeFrom = madeFromLease(who, d);
    // The reminder's typed columns: whose lease, the date's kind and the day it is about (G3.5; no JSON).
    const typed = { ...("tenancyId" in who.key ? { tenancyId: who.key.tenancyId } : { dealId: who.key.dealId }), ...madeFromValues(madeFrom), aboutDay: d.on };
    const had = take(d.kind, d.on);
    // A reminder kept with other words is said as kept with what it says, never as the lease's new words (retest, 10-15).
    const differs = !!had && had.date?.on === d.on && had.title !== title;
    // A SIGNED AMENDMENT'S TERM FOR A DAY TAKES THAT DAY'S REMINDER (the test lane's final retest on -46, 10-15: the $4,223.00
    // reminder stayed, the amendment's $4,300 for the same day was said "could not be put there", and a repeat call was
    // advised, both untrue). The new one is made; the old one is kept, closed as replaced by it (status merged, mergedInto
    // the new one, never deleted), and the reply says exactly that. Only when this read is the signed amendment and the
    // date's term is the amendment's.
    if (differs && had && amendedNow && d.from?.source === "amendment") {
      used.add(had.id);
      const made = await inOneTransaction(biz.id, async () => {
        const row = await createTask(biz.id, { title, description: `From ${madeFrom.said}. Replaces the reminder "${had.title}".`, status: "pending", reminder: true, dueAt: shows, ...typed });
        // The old one kept, closed as replaced by the new one (merged into it), with the note of what replaced it.
        await writeTask(biz.id, had.id, { outcomeStatus: "replaced", outcomeDetail: `Replaced by the amendment's reminder: ${title}`, outcomeAt: new Date() }, { op: "replaced" });
        await markMerged(biz.id, had.id, row.id);
        out.touched!.push({ id: row.id, how: "made", title });
        out.touched!.push({ id: had.id, how: "retired", title: had.title, was: wasRow(had) });
        return true;
      });
      if (made) { out.shown.push({ what: d.what, on: d.on, shows, ...(d.after ? { after: d.after } : {}) }); (out.replaced ??= []).push(`${had.title} (replaced by: ${dateLine(d)})`); (out.made ??= []).push(dateLine(d)); }
      else out.missed.push({ what: d.what, on: d.on, ...(d.after ? { after: d.after } : {}) });
      continue;
    }
    // A DATE THAT CANNOT BE WRITTEN THROWS (BUG 3, the bridge's F4/02, 10-22): this runs inside the lease_terms call's one
    // transaction with the lease's own write (execLeaseTerms, clientLease), so the reminders and the terms commit together or
    // not at all. Caught here, a failed write left the transaction aborted and four reminders were kept beside a call that
    // answered "Nothing was changed".
    const done = had
      ? (used.add(had.id), had.date?.on === d.on
        // The same day: kept exactly as it is, words and all (the test lane's wander, W39, 10-14: he said not to change it,
        // and its title was rewritten).
        ? (had.title !== title ? (out.wordsDiffer ??= []).push(`${had.title} (the lease now says: ${d.what}${d.after ? `: ${d.after}` : ""})`) : (out.unchanged ??= []).push(dateLine(d)), Promise.resolve(true))
        : writeTask(biz.id, had.id, { title, dueAt: shows, ...typed, remindedAt: null, description: `From ${madeFrom.said}. Moved from ${sayDay(String(had.date?.on))}.` }, { op: "move" })
          .then(() => { out.touched!.push({ id: had.id, how: "moved", title, was: wasRow(had) }); (out.moved ??= []).push(`${d.what}, from ${sayDay(String(had.date?.on))} to ${sayDay(d.on)}`); return true; }))
      : createTask(biz.id, { title, description: `From ${madeFrom.said}.`, status: "pending", reminder: true, dueAt: shows, ...typed })
        .then((row) => { (out.made ??= []).push(dateLine(d)); out.touched!.push({ id: row.id, how: "made", title }); return true; });
    const made = await done;
    // A reminder kept as it was with other words is said in wordsDiffer, and only there: it is not a failed write.
    if (made && !differs) out.shown.push({ what: d.what, on: d.on, shows, ...(d.after ? { after: d.after } : {}) });
    else if (!made) out.missed.push({ what: d.what, on: d.on, ...(d.after ? { after: d.after } : {}) });
  }
  // A REMINDER WHOSE DATE THE LEASE NO LONGER HAS IS LEFT AS IT IS, AND SAID (the test lane's wander, W39, 10-14: four of his
  // reminders were closed and retitled "No longer in the lease", unasked and unsaid, against his own word). Closing one is his.
  const left = mine.filter((x) => !used.has(x.id));
  if (left.length) out.keptAsWere = left.map((r) => r.title);
  return out;
}

/**
 * WHEN THE ONE TRANSACTION OF A LEASE_TERMS CALL FAILED (BUG 3, 10-22): nothing of the call is kept, neither the terms nor a
 * reminder. A refusal of the write is the store's own words (RefusedWrite, thrown on); any other failure is said as that.
 */
async function leaseNotKept(biz: Biz, e: unknown, who: string): Promise<string> {
  const { RefusedWrite } = await import("../../entities/store");
  if (e instanceof RefusedWrite) throw e;
  console.error(`[lease_terms] biz=${biz.id}: the lease and its reminders were not kept: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  return `The lease of ${who} could not be kept just now. Nothing was changed: no term and no reminder was written.\n\n${forClaude("tell him that plainly. lease_terms again with the same arguments records it.")}`;
}

export type LeaseTermsArgs = Record<string, unknown>;

const termsSent = (args: Record<string, unknown>) => TERM_KEYS.some((k) => args[k] != null);

/**
 * The lease file Claude named, with its text, or what to say instead. With no file named, the terms
 * he said himself are checked against his own sentence (Bug 367): id null, nothing from a file.
 */
async function leaseFile(biz: Biz, uploadId: number | null, said = ""): Promise<{ doc: { id: number | null; fileName: string; text: string; scanned?: boolean } } | { say: string }> {
  if (uploadId == null) return said.trim() ? { doc: { id: null, fileName: "what you said", text: said } } : { say: "Which file is the lease? Nothing was recorded; pass its uploadId." };
  const db = await getDb();
  if (!db) return { say: "I could not read the lease just now. Nothing was recorded." };
  const [doc] = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName, text: businessDocuments.extractedText, mimeType: businessDocuments.mimeType, fileSize: businessDocuments.fileSize })
    .from(businessDocuments).where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, biz.id), eq(businessDocuments.id, uploadId))).limit(1);
  if (!doc) return { say: "That file is not among the uploads. Nothing was recorded. Drop the lease in the chat and ask again." };
  // A SCAN'S TERMS ARE KEPT WHEN CLAUDE READ THEM (the test lane's Flow 4, 10-14: both pages of a scanned lease were read
  // through read_file, and the terms passed were refused because the file's own stored text was under 200 characters).
  // No length decides: the terms Claude passes, each with the words it read, are kept as for any lease; nothing here
  // compares a quote with the stored text. With nothing passed, the caller says nothing could be kept.
  // Each term Claude read off a scanned page is kept marked so (SCAN_CHECK): its words cannot be held by the stored text.
  return { doc: { id: doc.id, fileName: doc.fileName, text: doc.text ?? "", scanned: scannedRow({ fileName: doc.fileName, mimeType: doc.mimeType, extractedText: doc.text, fileSize: doc.fileSize }) } };
}

/**
 * A CLIENT'S LEASE (New feature 67): a tenant or landlord he represented on a deal, not a tenant
 * in a building he manages. The same reader and the same checks; kept inside the client's
 * follow-up (followUp.ts), made for it when there is none, with no check-ins until he asks.
 */
async function clientLease(biz: Biz, args: LeaseTermsArgs, said: string): Promise<string> {
  const { clientOf, planForDeal, savePlan } = await import("./followUpRules");
  const { getDeal } = await import("./deals");
  const deal = await getDeal(biz.id, idOf(args.dealId)!);
  if (!deal) return `That deal is not on the record. Nothing was recorded.`;
  const who = await clientOf(biz.id, deal as never);
  // The client's own plan: a deal may also have one for a party he named (entities/followUpOps.ts, op set_up with contactId).
  const running = await planForDeal(biz.id, deal.id, who ? who.contactId : undefined);
  const kept = (running?.plan.lease ?? null) as Kept | null;
  const name = who?.client ?? deal.title;
  const place = who?.place ?? deal.title;
  if (!termsSent(args)) {
    if (!kept) return `No lease has been read for ${name} on ${deal.title}. Nothing was recorded.\n\n${forClaude(`once he uploads the signed lease, lease_terms with dealId: ${deal.id} and uploadId: <its #id> reads it.`)}`;
    return [`The lease terms of ${name} at ${place}, read ${sayDay(kept.readOn)}:`, ...sayTerms(kept.terms), ...sayProposed(kept)].map(oneStop).join("\n");
  }
  if (!who) return `No client is on ${deal.title} yet, so I cannot tell whose lease this is. Nothing was recorded.\n\n${forClaude(`change_record {"kind":"deal_party","op":"add","patch":{"dealId":${deal.id},"contactId":<the client's contact #id>,"role":"<the client's role>"}} puts the client on; then lease_terms again.`)}`;
  const file = await leaseFile(biz, idOf(args.uploadId), said);
  if ("say" in file) return file.say;
  const read = readTerms(args, file.doc.text);
  const { left, unread, notKept } = read;
  const terms = markFrom(read.terms, file.doc.id == null ? "chat" : "upload", !!file.doc.scanned, flagged(args.signed), todayIn(biz));
  if (!Object.keys(terms).length && file.doc.id == null) return NOTHING_SAID;
  if (!Object.keys(terms).length) return [`Nothing from ${file.doc.fileName} could be kept: no term came with its value and the lease's words for it.`, ...left.map((l) => `- ${l}`)].join("\n") + (unread.length || !left.length ? SHAPE_FOR_CLAUDE(unread) : "");
  const amendment = flagged(args.amendment) && kept;
  const plan = running?.plan ?? {
    dealId: deal.id, dealTitle: deal.title, client: who.client, contactId: who.contactId, place: who.place,
    everyDays: null, nextCheckIn: null, reviewOn: null, referralOn: null,
  };
  // AN AMENDMENT NOT PASSED AS SIGNED IS PROPOSED (Kept.proposed, the realtor's #3759): kept beside the lease; nothing moves.
  if (amendment && !flagged(args.signed)) {
    if (!(await savePlan(biz.id, { ...plan, lease: withProposed(kept, terms, todayIn(biz)) }, running?.task))) return `I could not keep the amendment of ${name} just now. Nothing was recorded; ask again in a moment.`;
    return proposedReply(name, place, terms, todayIn(biz), left, unread);
  }
  const next: Kept = amendment
    ? { ...kept, terms: withAmendment(kept.terms, terms, todayIn(biz)), readOn: todayIn(biz), amendments: [...(kept.amendments ?? []), ...(file.doc.id != null ? [file.doc.id] : [])] }
    : { terms: kept ? withReread(kept.terms, terms, todayIn(biz)) : terms, readOn: todayIn(biz), ...(kept?.amendments ? { amendments: kept.amendments } : {}), ...(kept?.proposed ? { proposed: kept.proposed } : {}) };
  const stayed = kept && !amendment ? keptFromBefore(kept.terms, terms) : [];
  const today = todayIn(biz);
  const dates = datesOf(next.terms, today);
  // The lease on the client's follow-up and its reminders, in one transaction: together or not at all (BUG 3).
  let reminded: Reminded | null;
  try {
    reminded = await inOneTransaction(biz.id, async () => {
      if (!(await savePlan(biz.id, { ...plan, lease: next }, running?.task))) return null;
      return remindersFor(biz, { key: { dealId: deal.id }, name }, place, dates, !!amendment);
    });
  } catch (e) { return await leaseNotKept(biz, e, name); }
  if (!reminded) return `I could not keep the lease of ${name} just now. Nothing was recorded; ask again in a moment.`;
  return [
    file.doc.id == null ? `The lease terms you gave for ${name} at ${place} are kept with the client's follow-up:` : `${amendment ? "The amendment" : "The lease"} of ${name} at ${place} is read and kept with the client's follow-up:`,
    ...(file.doc.id == null ? heard(sayTerms(next.terms, notKept)) : sayTerms(next.terms, notKept)),
    ...notKeptLines(left, unread),
    ...(stayed.length ? [`Added to the terms already kept; nothing kept before was removed (${stayed.join(", ")} stay as read before).`] : []),
    ...(kept ? noticeMovedLines(kept.terms, next.terms) : []),
    sayReminders(reminded.shown, reminded.missed, reminded.unsure, reminded),
    ...sayProposed(next),
    ...(running && running.plan.everyDays ? [] : [`No check-ins are set for ${name}.\n\n${forClaude(`change_record kind followUp op set_up with dealId ${deal.id} sets the check-ins and the review and referral asks, on his word (op change on a running one).`)}`]),
  ].map(oneStop).join("\n") + (unread.length ? SHAPE_FOR_CLAUDE(unread) : "") + (amendment ? replacesNote(kept.terms, terms) + proposedStillNote(kept) : "");
}

/** lease_terms: record the terms of a lease read from its file, or read the kept ones. */
/**
 * HIS FILES NAMED AS A LEASE THAT NO TENANCY HAS READ YET, as a fact for Claude (Bug 402, a tester 10-07: the
 * lease, its amendment and a form were sent with "Lease signed for ...". The tenant was put on file and the
 * lease's terms were not: nothing told Claude a lease file was waiting, and lease_terms answered "once he
 * uploads the signed lease" with the lease on file). Which file is whose lease is Claude's to judge from the
 * names; this only says which are named as leases and unread, and how one is read. "" when there are none.
 */
export async function unreadLeaseFilesNote(businessId: number, tenancyId: number, tenantName: string): Promise<string> {
  // A READ THAT FAILS HERE IS THROWN (the desk, 10-10): the caller says it was not read. The read is the tenancy's own (entities/tenancyReads.ts).
  const unread = await (await import("./entities/tenancyReads")).unreadLeaseFiles(businessId);
  if (!unread.length) return "";
  return forClaude(`${unread.length === 1 ? "a file named as a lease is" : "files named as a lease are"} on file and not yet read into any tenancy: ${unread.map((f) => `#${f.id} ${JSON.stringify(f.fileName)}`).join(", ")}. `
    + `When one is ${namePossessive(tenantName)} lease, lease_terms with tenancyId: ${tenancyId} and uploadId: <its #id> reads it and keeps its dates, rent steps, deposit, options and who repairs what, each with the lease's own words; an amendment is read after the lease, with amendment: true.`);
}

export async function execLeaseTerms(biz: Biz, args: LeaseTermsArgs, said = ""): Promise<string> {
  // A client he represented, not a tenant of his: kept on the client's follow-up (New feature 67).
  if (idOf(args.dealId) != null && idOf(args.tenancyId) == null) return clientLease(biz, args, said);
  // Terms in the call are a recording; none is a read of what is kept.
  const sent = termsSent(args);
  const found = await tenancyFor(biz, args, sent);
  if (!found.ok) return found.say;
  const t = found.t;
  const label = (await getProperty(biz.id, t.propertyId))?.address ?? "the building"; // rule4-ok: names a building whose address is not on file in our line
  const kept = (t.terms ?? null) as Kept | null;
  const uploadId = idOf(args.uploadId);

  // ── The read ──
  if (!sent) {
    if (!kept) {
      // The lease may be on file already, named as a lease and not read yet: said, with how to read it.
      // Whether a lease is already on file could not be read: said as that, never as "upload it".
      const waiting = await unreadLeaseFilesNote(biz.id, t.id, t.tenantName).catch((e: unknown) => {
        console.error(`[lease terms] biz=${biz.id}: whether a lease file is already on file could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        return forClaude(`whether a lease is already among his files could not be read just now. Tell him that plainly; do not tell him to upload it and do not say none is on file. He can ask again in a moment; lease_terms with tenancyId: ${t.id} and uploadId: <its #id> reads one.`);
      });
      return `No lease has been read for ${t.tenantName} at ${label}. Nothing was recorded.\n\n${waiting || forClaude(`once he uploads the signed lease, lease_terms with tenancyId: ${t.id} and uploadId: <its #id> reads it.`)}`;
    }
    // The notes he kept on this tenant (the note's op link, the realtor's #3762), said with its terms.
    // Unread, that is said: never left off as if he kept no notes on them.
    const linked = await (await import("./noteLinks")).linkedNotes(biz.id, { tenancyId: t.id }).catch((e: unknown) => {
      console.error(`[lease terms] biz=${biz.id}: the notes on tenancy ${t.id} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return null;
    });
    return [`The lease terms of ${t.tenantName} at ${label}, read ${sayDay(kept.readOn)}:`, ...sayTerms(unsignedWhereNoFile(kept.terms, t.leaseDocumentId)), ...sayProposed(kept),
      ...(linked === null ? [`The notes kept on ${t.tenantName} could not be read just now`] : linked.length ? [`Notes kept on ${t.tenantName}: ${linked.map((n) => `"${n.body}"`).join("; ")}.`] : [])].map(oneStop).join("\n");
  }

  // ── Recording: each value as Claude passed it, with the words it read (from the file's text or, for a scan, from what read_file gave it) ──
  const file = await leaseFile(biz, uploadId, said);
  if ("say" in file) return file.say;
  const doc = file.doc;
  const db = await getDb();
  if (!db) return "I could not read the lease just now. Nothing was recorded.";
  const { RefusedWrite } = await import("../../entities/store");
  const { TENANCY_STORE } = await import("./entities");
  /**
   * THE LEASE RECORD WRITTEN THROUGH THE TENANCY'S STORE (G3.2): the tenant's own start, end, rent and status, each field
   * that moved on one line of the record of changes, with what it was, under the call's key; the lease as read written as its
   * own typed rows in the same transaction (leaseRecordStore.ts; step 6), what it was riding on that line (undoState, with
   * the reminders this read made, moved or retired), so its undo (entities/index.ts) puts them back too. A refusal leaves
   * nothing of the call (RefusedWrite).
   */
  const leaseWrite = async (patch: Record<string, unknown> & { terms?: Kept }, touched: TouchedReminder[]) => inOneTransaction(biz.id, async () => {
    const { terms: lease, ...own } = patch;
    const w = await TENANCY_STORE.update(biz.id, t.id, own, {
      domain: true, op: "lease_terms", said: said || "lease_terms", columns: { updatedAt: new Date() },
      undoState: { lease: kept, ...(touched.length ? { reminders: touched } : {}) },
    });
    if (!w.ok) throw new RefusedWrite(w.refused);
    if (lease) await writeLeaseRecord(biz.id, "tenancy", t.id, lease);
    return w;
  });
  const read = readTerms(args, doc.text);
  const { left, unread, notKept } = read;
  const terms = markFrom(read.terms, doc.id == null ? "chat" : "upload", !!doc.scanned, flagged(args.signed), todayIn(biz));
  if (!Object.keys(terms).length && doc.id == null) return NOTHING_SAID;
  if (!Object.keys(terms).length) return [`Nothing from ${doc.fileName} could be kept: no term came with its value and the lease's words for it.`, ...left.map((l) => `- ${l}`)].join("\n") + (unread.length || !left.length ? SHAPE_FOR_CLAUDE(unread) : "");
  const amendment = flagged(args.amendment) && kept;
  // AN AMENDMENT NOT PASSED AS SIGNED IS PROPOSED (Kept.proposed, the realtor's #3759): kept beside the lease. The lease's terms,
  // the tenant's own start, end and rent, and its reminders are left exactly as they are.
  if (amendment && !flagged(args.signed)) {
    const w = await leaseWrite({ terms: withProposed(kept, terms, todayIn(biz)) }, []);
    return proposedReply(t.tenantName, label, terms, todayIn(biz), left, unread) + leaseChangeNote(w.changeId);
  }
  const next: Kept = amendment
    ? { ...kept, terms: withAmendment(kept.terms, terms, todayIn(biz)), readOn: todayIn(biz), amendments: [...(kept.amendments ?? []), ...(doc.id != null ? [doc.id] : [])] }
    : { terms: kept ? withReread(kept.terms, terms, todayIn(biz)) : terms, readOn: todayIn(biz), ...(kept?.amendments ? { amendments: kept.amendments } : {}), ...(kept?.proposed ? { proposed: kept.proposed } : {}) };
  const stayed = kept && !amendment ? keptFromBefore(kept.terms, terms) : [];

  // The tenancy's own fields: filled when empty; a different value already there is shown, never overwritten.
  // THE TENANT'S DAYS AND RENT ARE THE TYPED VALUES (g5-rent): the start's and end's day as Claude typed it (on, YYYY-MM-DD),
  // and the rent in force as its typed figures. The lease's words are never read for them; one with no typed value is said.
  const own: Record<string, string | number> = {};
  const differs: string[] = [];
  /** The tenant's own start or end an amendment moved. */
  const moved: string[] = [];
  /** A start or an end the lease gives in words with no day yet ("the date Landlord delivers possession"): said, never put on the tenant. */
  const noDayYet: string[] = [];
  const fillDay = (field: "leaseStartOn" | "leaseEndOn", term: (Quoted & { on?: string }) | undefined, what: string) => {
    if (!term) return;
    const now = (field === "leaseStartOn" ? t.leaseStartOn : t.leaseEndOn) ?? null;
    if (!term.on) { if (!now) noDayYet.push(`${what} (the lease says "${term.value}")`); return; }
    // THE TYPED DAY ONLY (d9f7a0683, 10-21): the text copies leaseStart and leaseEnd are off the tenancy's form, so a read that
    // also wrote them was refused whole ("leaseEnd is not on the tenancy's form", the bridge's Flow 4 step 2, 10-22).
    if (!now) { own[field] = term.on; return; }
    // AN AMENDMENT CHANGES WHAT IS ON FILE (the realtor's #3546): a day the amendment itself states replaces the tenant's, said as moved.
    if (amendment && term.source === "amendment" && now !== term.on) { own[field] = term.on; moved.push(`${what}: from ${leaseDaySaid(now)} to ${leaseDaySaid(term.on)} (the amendment)`); return; }
    if (now !== term.on) differs.push(`${what}: on file ${leaseDaySaid(now)}, the lease says "${term.value}"`);
  };
  // THE RENT THE LEASE SAYS IS THE STEP IN FORCE TODAY, WITH ITS DAY (the date table on the real lease, 10-09: with
  // steps from April 2023, 2024 and 2025, "the lease says $4,500.00 per month", the first step, whatever the day).
  // The last step whose own day has come; before the first step's day, the first. A step whose day cannot be read
  // is not counted as come.
  const live = (next.terms.rentSteps ?? []).filter((x) => !x.replacedBy);
  const come = live.filter((x) => !!x.fromOn && x.fromOn <= todayIn(biz));
  const inForce = come.length ? byDay(come)[come.length - 1] : live[0];
  fillDay("leaseStartOn", next.terms.start, "the start");
  fillDay("leaseEndOn", next.terms.end, "the end");
  if (inForce) {
    const f = inForce.figures;
    const monthly = f ? (f.per === "year" ? Math.round((f.amount / 12) * 100) / 100 : f.amount) : null;
    if (monthly == null) { if (t.rentMonthly == null) noDayYet.push(`the rent (the lease says "${inForce.value}", with no figure passed for it)`); }
    else if (t.rentMonthly == null) own.rentMonthly = monthly;
    else if (Number(t.rentMonthly) !== monthly) differs.push(`the rent: on file $${Number(t.rentMonthly).toLocaleString("en-US", { maximumFractionDigits: 2 })} a month, the lease says "${inForce.value}" from ${inForce.from}`);
  }
  // THE STATUS GOES BY THE DAYS (the test lane's Flow 4, 10-15): a start day written here sets it from that day; a tenancy
  // closed as past stays past.
  const status = typeof own.leaseStartOn === "string" && t.status !== "past" ? { status: leaseState({ status: t.status, leaseStartOn: own.leaseStartOn }, todayIn(biz)) } : {};
  // The reminders first, so the one change line carries what they were (its undo puts them back with the lease).
  const today = todayIn(biz);
  const dates = datesOf(next.terms, today);
  // THE REMINDERS AND THE TERMS IN ONE TRANSACTION (BUG 3, the bridge's F4/02, 10-22: a call answered "Nothing was changed"
  // after it had made four Today reminders, tasks #12-15, because they were written before the tenancy's write that was
  // refused). Both commit together or not at all; a refusal of the write leaves no reminder behind.
  let reminded: Reminded, written: Awaited<ReturnType<typeof leaseWrite>>;
  try {
    ({ reminded, written } = await inOneTransaction(biz.id, async () => {
      const r = await remindersFor(biz, { key: { tenancyId: t.id }, name: t.tenantName }, label, dates, !!amendment);
      const w = await leaseWrite({ ...own, ...status, terms: next, leaseDocumentId: doc.id == null || amendment ? (t.leaseDocumentId ?? doc.id) : doc.id }, r.touched ?? []);
      return { reminded: r, written: w };
    }));
  } catch (e) { return await leaseNotKept(biz, e, t.tenantName); }
  // A LEASE READ FOR A TENANCY IS FILED UNDER THAT TENANCY'S BUILDING (a tester, 10-07: the building's status
  // said no documents were filed under it, with its tenant's lease and amendment read). A file already
  // filed under another building is left where he put it.
  //
  // A FILING THAT FAILS IS SAID (the desk, 10-10). Softened, a failed look at where the file is left it unfiled
  // without a word, and a failed write was answered "is filed under" all the same.
  let filed = "";
  if (doc.id != null) {
    try {
      const [at] = await db.select({ propertyId: businessDocuments.propertyId }).from(businessDocuments).where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, biz.id), eq(businessDocuments.id, doc.id))).limit(1);
      if (at && (at.propertyId == null || at.propertyId === t.propertyId)) {
        await writeBusinessDocument(biz.id, doc.id, { propertyId: t.propertyId, tenancyId: t.id });
        filed = `${doc.fileName} is filed under ${label}, with ${t.tenantName}.`;
      }
    } catch (e) {
      console.error(`[lease_terms] biz=${biz.id}: the lease's file could not be filed under its building: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      filed = `${doc.fileName} could NOT be filed under ${label} just now. The terms are kept.\n\n${forClaude("the lease's file is not filed under the building. Tell him that plainly. lease_terms again with the same arguments files it.")}\n`;
    }
  }
  return [
    doc.id == null ? `The lease terms you gave for ${t.tenantName} at ${label} are kept:` : `${amendment ? "The amendment" : "The lease"} of ${t.tenantName} at ${label} is read and kept:`,
    ...(filed ? [filed] : []),
    ...(doc.id == null ? heard(sayTerms(next.terms, notKept)) : sayTerms(next.terms, notKept)),
    ...notKeptLines(left, unread),
    ...(stayed.length ? [`Added to the terms already kept; nothing kept before was removed (${stayed.join(", ")} stay as read before).`] : []),
    ...(noDayYet.length ? [`Not set on the tenant yet: ${noDayYet.join(" and ")}. It goes on when the day or figure is known.`, forClaude(`lease_terms with tenancyId ${t.id} and start or end with "on" (YYYY-MM-DD), or the rent step with amount and per, puts it on the tenant; if the lease gives no day or figure, ask him.`)] : []),
    ...(moved.length ? [`Changed on the tenant by the amendment: ${moved.join("; ")}.`] : []),
    ...(kept ? noticeMovedLines(kept.terms, next.terms) : []),
    ...(differs.length ? [`Different from what is on file, so not changed: ${differs.join("; ")}.`, "", forClaude(`lease_terms with tenancyId ${t.id} and the figure he says is right puts it on the tenant.`), ""] : []),
    sayReminders(reminded.shown, reminded.missed, reminded.unsure, reminded),
    ...sayProposed(next),
  ].map(oneStop).join("\n") + (unread.length ? SHAPE_FOR_CLAUDE(unread) : "") + (amendment ? replacesNote(kept.terms, terms) + proposedStillNote(kept) : "")
    + leaseChangeNote(written.changeId);
}

/**
 * EACH LEASE CHANGE NUMBERED, WITH ITS UNDO (the realtor's #3762): the line the tenancy's store wrote for this change, and how
 * to undo it (the store's undo, with the lease's own: entities/index.ts). "" when the write changed nothing. Pure.
 */
function leaseChangeNote(changeId: number | null): string {
  return changeId
    ? `\n\n${forClaude(`this lease change is change #${changeId}; to undo it, answer_changes {"answer":"undo","change":"${changeId}"} puts the lease record back as it was, with the reminders it made closed and the ones it moved or retired put back.`)}`
    : "";
}

/**
 * THE REMINDERS A LEASE CHANGE MADE, MOVED OR RETIRED, PUT BACK ON ITS UNDO (the desk, 10-15; moved here from the deleted
 * records.ts leaseKind): one it made is closed as replaced (kept, never deleted); one it moved goes back to its day and
 * words; one it retired is put back as it was. Each is named.
 */
export async function remindersBack(biz: number, touched: TouchedReminder[]): Promise<string[]> {
  const back: string[] = [];
  for (const r of touched) {
    if (r.how === "made") {
      // Kept, taken off his list, with the note of why (rule 5: never deleted).
      const done = await inOneTransaction(biz, async () => {
        if (!(await writeTask(biz, r.id, { outcomeStatus: "replaced", outcomeDetail: "Closed when the lease change that made it was undone", outcomeAt: new Date() }, { op: "replaced" }))) return false;
        return removeTask(biz, r.id);
      }).catch(() => false);
      back.push(done ? `closed "${r.title}" (kept, closed as replaced)` : `"${r.title}" could not be closed just now`);
    } else if (r.was) {
      const w = r.was;
      const done = await inOneTransaction(biz, async () => {
        const now = await taskById(biz, r.id);
        if (!now) return false;
        const typed = w.aboutDay !== undefined
          ? { aboutDay: w.aboutDay ?? null, madeFromKind: w.madeFromKind ?? null, madeFromId: w.madeFromId ?? null, madeFromTerm: w.madeFromTerm ?? null, madeFromSaid: w.madeFromSaid ?? null }
          : {};
        const came = w.outcomeStatus !== undefined
          ? { outcomeStatus: w.outcomeStatus ?? null, outcomeDetail: w.outcomeDetail ?? null, outcomeAt: w.outcomeAt ? new Date(w.outcomeAt) : null }
          : {};
        await writeTask(biz, r.id, { title: w.title, remindedAt: w.remindedAt ? new Date(w.remindedAt) : null, dueAt: w.dueAt ? new Date(w.dueAt) : null, description: w.description, ...came, ...typed }, { op: "undo" });
        if (now.status === "merged") return unmergeTask(biz, r.id, w.status);
        if (now.status === "done") return reopenTask(biz, r.id, w.status);
        if (now.status !== w.status && (w.status === "pending" || w.status === "in_progress" || w.status === "escalated")) return setTaskStatus(biz, r.id, w.status);
        return true;
      }).catch(() => false);
      back.push(done ? `${r.how === "moved" ? "moved back" : "put back"} "${w.title}"` : `"${w.title}" could not be put back just now`);
    }
  }
  return back;
}

/** The kept terms of a building's tenants, for the building page. */
export async function termsOfBuilding(businessId: number, propertyId: number): Promise<Array<{ tenancyId: number; tenant: string; leaseDocumentId: number | null; lines: string[] }>> {
  const rows = await (await import("./tenancyStore")).tenancyRows(businessId, { propertyId: [propertyId] });
  return rows.filter((r) => r.terms).map((r) => ({
    tenancyId: r.id, tenant: r.tenantName, leaseDocumentId: r.leaseDocumentId ?? null,
    lines: [...sayTerms(unsignedWhereNoFile(((r.terms as Kept).terms) ?? {}, r.leaseDocumentId)), ...sayProposed(r.terms as Kept)].map((l) => l.replace(/^\s*- /, "")), // parse-only: our own enum key shown as words
  }));
}
