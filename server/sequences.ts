/**
 * The sequence runner, catalog rows 61 (welcome), 67 (abandoned inquiry), 103
 * (re-engagement), later 96 (quote follow-up). ONE engine, four rows.
 *
 * WHAT WAS HERE BEFORE. `sequences`, `sequenceSteps` and `contactEvents` have existed since
 * the schema was drawn, with no runner and no way to record that a person is IN a sequence.
 * That missing record is `sequenceEnrolments`, added with this module: without it "who is on
 * touch two, and when is it due" has nowhere to live, and a drain would have to re-derive it
 * from an event log every minute and hope.
 *
 * WHAT WE ADOPTED, and why each rule is here.
 *
 *  1. **Short, fixed ladders.** Welcome 0/2/6, re-engagement 0/7/21, quote 1/4/10. Three
 *     touches, then stop. Continuing past the ladder is the single most reliable way to
 *     wreck a small sender's deliverability, so the runner has no "and then keep trying"
 *     branch, `finished` is a terminal state.
 *  2. **The exit condition is checked before EVERY touch, not only at the start.** The whole
 *     failure mode of an automated ladder is the second email arriving after the customer
 *     already replied or booked. Each ladder names one exit, and it is evaluated against real
 *     records at send time (an appointment made after enrolment, a visit, an inbound call).
 *  3. **Approved once, per sequence, not per send.** The owner approves the ladder's copy;
 *     after that each touch is that approved copy with the recipient's name merged. Same gate
 *     as a campaign, applied once instead of N times.
 *  4. **Quiet hours are law, not manners.** US telemarketing rules put SMS between 8am and
 *     9pm in the RECIPIENT's local time. A touch due at 3am is not skipped (that would drop
 *     it silently), it is pushed to the next 8am. Email has no such rule and goes when due.
 *
 * ⚠️ Nothing here sends to anyone who did not opt in to that channel, and a customer can
 * only be enrolled in a given sequence once. Every send writes a `contactEvents` row, so the
 * ladder's own history is auditable from the same table campaigns use.
 */
import { and, eq, lte } from "drizzle-orm";
import { getDb } from "./db";
import { sequenceEnrolments, type Sequence, type SequenceEnrolment, type SequenceStep } from "../drizzle/schema";
import { SEQUENCE, SEQUENCE_ENROLMENT_STORE, SEQUENCE_STEP_STORE, SEQUENCE_STORE } from "./entities/horizontal/sequence";
import { columnsOf } from "./entities/store";
import { safeZone, zoneParts, wallClockToUtc } from "./timezone";
import { nullsStated } from "./entities/stated";

const DAY = 86_400_000;

// ── The ladders ──────────────────────────────────────────────────────────────────────
export type LadderKind = "welcome" | "reengagement" | "quote";

export type LadderStep = { delayDays: number; channel: "email" | "sms"; purpose: string };
export type Ladder = {
  kind: LadderKind;
  name: string;
  /** The one thing that means "stop" for this ladder. Checked before every touch. */
  exit: ExitCondition;
  steps: LadderStep[];
  /** One line the owner reads before approving. */
  rationale: string;
};

/**
 * Fixed and small on purpose. The delays are the ones the flow literature converges on;
 * the exits are the events this codebase can actually observe.
 */
export const LADDERS: Record<LadderKind, Ladder> = {
  welcome: {
    kind: "welcome",
    name: "Welcome sequence",
    exit: "booked",
    steps: [
      { delayDays: 0, channel: "email", purpose: "welcome them and say what to expect" },
      { delayDays: 2, channel: "email", purpose: "what people come to you for, in their words" },
      { delayDays: 6, channel: "email", purpose: "an easy first step, invite them to book" },
    ],
    rationale: "Three emails over a week, stopping the moment they book. New contacts are warmest in the first days and cold by the second week.",
  },
  reengagement: {
    kind: "reengagement",
    name: "Re-engagement sequence",
    exit: "visited",
    steps: [
      { delayDays: 0, channel: "email", purpose: "we've missed you, no offer, just the door held open" },
      { delayDays: 7, channel: "email", purpose: "a reason to come back this month" },
      { delayDays: 21, channel: "email", purpose: "last note, and we stop after this" },
    ],
    rationale: "Three emails over three weeks, stopping the moment they come in. The last one says it is the last, quietly dropping people who never open is what keeps the rest deliverable.",
  },
  quote: {
    kind: "quote",
    name: "Quote follow-up",
    exit: "replied",
    steps: [
      { delayDays: 1, channel: "email", purpose: "check the quote arrived and offer to talk it through" },
      { delayDays: 4, channel: "sms", purpose: "a short nudge with a question they can answer in a word" },
      { delayDays: 10, channel: "email", purpose: "close the loop, still interested, or shall we park it?" },
    ],
    rationale: "Day 1, day 4, day 10, stopping the moment they reply. Most quotes are won or lost inside a fortnight.",
  },
};

// ── Exit conditions ──────────────────────────────────────────────────────────────────
export type ExitCondition = "booked" | "visited" | "replied";

/** The observable facts a customer's exit is judged on, all from records we already keep. */
export type CustomerSignals = {
  /** Appointment created (or starting) after they were enrolled. */
  bookedAtMs?: number | null;
  /** A completed visit after they were enrolled. */
  visitedAtMs?: number | null;
  /** An inbound call, form or chat from them after they were enrolled. */
  repliedAtMs?: number | null;
  optInEmail?: boolean;
  optInSms?: boolean;
  email?: string | null;
  phone?: string | null;
};

/**
 * Pure: has this person done the thing that means "stop"? Compared against the ENROLMENT
 * time, so an appointment they had booked before they were enrolled never counts.
 */
export function hasExited(exit: ExitCondition, s: CustomerSignals, enrolledAtMs: number): boolean {
  const after = (t?: number | null) => typeof t === "number" && t > enrolledAtMs;
  switch (exit) {
    case "booked": return after(s.bookedAtMs);
    // A visit is the stronger signal, but a booking means the ladder has done its job too.
    case "visited": return after(s.visitedAtMs) || after(s.bookedAtMs);
    case "replied": return after(s.repliedAtMs) || after(s.bookedAtMs);
    default: return false;
  }
}

export const EXIT_LABEL: Record<ExitCondition, string> = {
  booked: "they book",
  visited: "they come in",
  replied: "they reply",
};

// ── Quiet hours ──────────────────────────────────────────────────────────────────────
/** SMS may only land between these hours in the RECIPIENT's local time. */
export const SMS_EARLIEST_HOUR = 8;
export const SMS_LATEST_HOUR = 21;

/**
 * Pure: when this touch may actually be sent. Email is due when it is due; an SMS due
 * outside the legal window is pushed forward to the next 8am local, never dropped, and
 * never sent at 3am because a delay happened to land there.
 */
export function sendableAt(dueMs: number, channel: "email" | "sms", tz: string | null | undefined): number {
  if (channel !== "sms") return dueMs;
  const zone = safeZone(tz);
  const p = zoneParts(new Date(dueMs), zone);
  if (p.h >= SMS_EARLIEST_HOUR && p.h < SMS_LATEST_HOUR) return dueMs;
  // Too late in the evening → tomorrow morning. Too early → this morning.
  const dayShift = p.h >= SMS_LATEST_HOUR ? 1 : 0;
  const base = zoneParts(new Date(dueMs + dayShift * DAY), zone);
  return wallClockToUtc(base.y, base.mo, base.d, SMS_EARLIEST_HOUR, 0, zone).getTime();
}

/** Pure: when step `n` of a ladder is due, from the enrolment instant. */
export function stepDueAt(ladder: Ladder, stepNumber: number, enrolledAtMs: number, tz?: string | null): number | null {
  const step = ladder.steps[stepNumber - 1];
  if (!step) return null;
  return sendableAt(enrolledAtMs + step.delayDays * DAY, step.channel, tz);
}

export type EnrolmentStatus = "active" | "completed" | "exited";

/**
 * Pure: what to do with one enrolment right now. The whole decision, in one testable place -
 * the drain below only carries it out.
 */
export type StepDecision =
  | { do: "wait"; until: number }
  | { do: "exit"; reason: ExitCondition }
  | { do: "skip"; reason: "no_channel" | "opted_out"; stepNumber: number }
  | { do: "send"; stepNumber: number; channel: "email" | "sms" }
  | { do: "finish" };

export function decideNextStep(input: {
  ladder: Ladder;
  stepNumber: number;
  enrolledAtMs: number;
  nextRunAtMs: number;
  signals: CustomerSignals;
  now?: number;
}): StepDecision {
  const now = input.now ?? Date.now();
  // 1. The exit is checked FIRST, every time, this is the rule the whole engine exists for.
  if (hasExited(input.ladder.exit, input.signals, input.enrolledAtMs)) {
    return { do: "exit", reason: input.ladder.exit };
  }
  const step = input.ladder.steps[input.stepNumber - 1];
  if (!step) return { do: "finish" };
  if (input.nextRunAtMs > now) return { do: "wait", until: input.nextRunAtMs };
  // 2. Channel reachability, per touch, a ladder does not fall over because one touch is SMS.
  if (step.channel === "sms") {
    if (!input.signals.phone) return { do: "skip", reason: "no_channel", stepNumber: input.stepNumber };
    if (input.signals.optInSms === false) return { do: "skip", reason: "opted_out", stepNumber: input.stepNumber };
  } else {
    if (!input.signals.email) return { do: "skip", reason: "no_channel", stepNumber: input.stepNumber };
    if (input.signals.optInEmail === false) return { do: "skip", reason: "opted_out", stepNumber: input.stepNumber };
  }
  return { do: "send", stepNumber: input.stepNumber, channel: step.channel };
}

// ── Persistence ──────────────────────────────────────────────────────────────────────

export type EnrolResult = { enrolled: number; alreadyIn: number; unreachable: number };

/**
 * Put customers on a ladder, through the enrolment's store (G3.14c). Idempotent per (sequence, customer): a second call
 * for the same person is counted, not duplicated: the unique index is the guarantee (the store's ifAbsent), this is the
 * count. A sequence that is not this business's enrols nobody.
 */
export async function enrolCustomers(
  businessId: number,
  sequenceId: number,
  ladder: Ladder,
  customers: Array<{ id: number; email?: string | null; phone?: string | null; optInEmail?: boolean; optInSms?: boolean }>,
  tz?: string | null,
  now = Date.now(),
): Promise<EnrolResult> {
  const ids = new Set(customers.map((c) => c.id));
  const on = await SEQUENCE_ENROLMENT_STORE.rows(businessId, { sequenceId: [sequenceId] });
  const already = new Set(on.map((r) => Number(r.customerId)).filter((id) => ids.has(id)));
  let enrolled = 0, unreachable = 0;
  for (const c of customers) {
    if (already.has(c.id)) continue;
    // Somebody with no usable channel at all is not "enrolled and stuck", they are told about.
    const reachable = (c.email && c.optInEmail !== false) || (c.phone && c.optInSms !== false);
    if (!reachable) { unreachable++; continue; }
    const due = stepDueAt(ladder, 1, now, tz) ?? now;
    const w = await SEQUENCE_ENROLMENT_STORE.create(businessId, {
      sequenceId, contactId: c.id, status: "active", enrolledAt: new Date(now).toISOString(),
    }, { op: "enrol", ifAbsent: true, columns: { nextStepNumber: 1, nextRunAt: new Date(due) } });
    if (w.ok) enrolled++;
    else if (w.exists) already.add(c.id); // lost the unique race: already in, not an error
    else throw new Error(`Contact #${c.id} was not enrolled: ${w.refused}`);
  }
  return { enrolled, alreadyIn: already.size, unreachable };
}

/** Active enrolments whose next touch is due, oldest first, across every business (the runner's tick reads them). */
export async function dueEnrolments(limit = 50, now = new Date()) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(sequenceEnrolments)
    .where(and(eq(sequenceEnrolments.status, "active"), lte(sequenceEnrolments.nextRunAt, now)))
    .orderBy(sequenceEnrolments.nextRunAt)
    .limit(limit);
}

/**
 * The runner's mark on an enrolment, through its store (G3.14c): where it stands and why it stopped are facts, logged
 * when they move; its place in the ladder (the next touch, when it may go, when the last went) is the row's bookkeeping.
 */
export async function markEnrolment(
  businessId: number,
  id: number,
  patch: { status?: EnrolmentStatus; nextStepNumber?: number; nextRunAt?: Date | null; lastSentAt?: Date | null; exitReason?: string | null },
): Promise<void> {
  const facts: Record<string, unknown> = {};
  if (patch.status !== undefined) facts.status = patch.status;
  if (patch.exitReason !== undefined) facts.exitReason = patch.exitReason;
  const columns: Record<string, unknown> = { updatedAt: new Date() };
  for (const k of ["nextStepNumber", "nextRunAt", "lastSentAt"] as const) if (patch[k] !== undefined) columns[k] = patch[k];
  const w = await SEQUENCE_ENROLMENT_STORE.update(businessId, id, facts, { op: "runner", columns, clear: nullsStated(facts) });
  if (!w.ok) throw new Error(`Enrolment #${id} was not marked: ${w.refused}`);
}

/** The business's sequence of this kind, if it has one (the newest). */
export async function findSequence(businessId: number, kind: LadderKind) {
  const [row] = await SEQUENCE_STORE.rows(businessId, { triggerType: [kind] });
  return row as Sequence | undefined;
}

/** One sequence of this business by its #id; undefined when it is not on file. */
export async function sequenceById(businessId: number, id: number): Promise<Sequence | undefined> {
  const p = await SEQUENCE_STORE.get(businessId, id);
  return p ? (columnsOf(SEQUENCE as never, p) as Sequence) : undefined;
}

/** A sequence's touches of its latest draft, in order; a touch a later draft replaced is none. */
export async function stepsFor(businessId: number, sequenceId: number): Promise<SequenceStep[]> {
  const rows = (await SEQUENCE_STEP_STORE.rows(businessId, { sequenceId: [sequenceId] })) as SequenceStep[];
  return rows.sort((x, y) => x.stepNumber - y.stepNumber);
}

/** Counts for the schedule card: who is on which touch. */
export async function enrolmentCounts(businessId: number, sequenceId: number): Promise<{ active: number; byStep: Map<number, number>; completed: number; exited: number }> {
  const out = { active: 0, byStep: new Map<number, number>(), completed: 0, exited: 0 };
  const rows = (await SEQUENCE_ENROLMENT_STORE.rows(businessId, { sequenceId: [sequenceId] })) as SequenceEnrolment[];
  for (const r of rows) {
    if (r.status === "active") {
      out.active++;
      out.byStep.set(r.nextStepNumber, (out.byStep.get(r.nextStepNumber) ?? 0) + 1);
    } else if (r.status === "completed") out.completed++;
    else out.exited++;
  }
  return out;
}
