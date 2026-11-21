/**
 * The no-show ladder, catalog rows 95 ("no-show reduction") and 117 ("no-show killer",
 * dental/medical). One engine; 117 is 95 with a clinic's wording.
 *
 * WHAT WE ADOPTED. The clinic evidence is consistent: a 72-hour reminder is the one that
 * actually saves the slot (it is far enough out that the patient can move it and the desk
 * can refill it), a 24-hour reminder is the one that gets them through the door, text beats
 * email on open rate, and a one-tap reply to reschedule converts far better than "call us".
 * Practices running a real ladder report no-show rates roughly halving.
 *
 * WHAT WE ADDED, the ladder is RISK-WEIGHTED, not fixed. Sending three texts to everyone is
 * how a reminder system trains its own customers to ignore it, and the same-day rung is the
 * one that annoys a reliable regular. So the third rung fires only for the bookings that
 * actually carry risk, scored from the business's own history: a first-ever appointment, a
 * customer who has no-showed before, a booking made more than two weeks out, or one with no
 * phone number to text. Everyone gets 72h and 24h; only the risky get the 2h nudge.
 *
 * ⚠️ Every number on the card is counted from `appointments`, who is on the ladder, which
 * rungs have gone, and the no-show rate against the month before. Nothing is estimated, and
 * the rungs are recorded per appointment (`appointments.rungsSent`, drizzle's reminderRungs) so a restart or a
 * second scheduler never double-texts anybody.
 */
import { insertActivityLog, insertFeedItem } from "../db";
import { appointmentRows } from "../appointmentBook";
import { addTurnCard } from "../_core/turnPayload";
import { couldNotRead, backgroundWriteFailed } from "../notRead";
import { safeZone } from "../timezone";
import type { ScheduleCard } from "../../shared/cards";

export type NoShowBiz = { id: number; name: string };

export type ApptRow = {
  id: number; customerId?: number | null; customerName: string;
  customerPhone?: string | null; customerEmail?: string | null;
  service?: string | null; startsAt: Date | string; status: string;
  createdAt?: Date | string; reminderRungs?: string[] | null; reminderSentAt?: Date | string | null;
  /** The start time the customer was last told, and how many times that has changed (Bug 171): typed columns (step 6). */
  toldStartsAt?: Date | string | null; toldChanges?: number | null;
};

export const RUNGS = [
  { key: "72h", hoursBefore: 72, label: "3 days before", risky: false },
  { key: "24h", hoursBefore: 24, label: "The day before", risky: false },
  { key: "2h", hoursBefore: 2, label: "2 hours before", risky: true },
] as const;
export type RungKey = (typeof RUNGS)[number]["key"];

const HOUR = 3_600_000;
const ms = (d: Date | string | null | undefined): number => (d ? new Date(d).getTime() : NaN);
const LIVE = new Set(["scheduled", "confirmed"]);

/**
 * Rungs already sent for an appointment: what `reminderRungs` records, and nothing else.
 *
 * `reminderSentAt` alone used to be read as "the day-before reminder has gone" (the one stamp
 * there was before the ladder, kept so an appointment mid-flight at that deploy, 09-10, was
 * not reminded twice). That reading outlived its reason and did harm: a reminder the owner
 * sent BY HAND stamps `reminderSentAt` too, so a reminder he sent five days out switched the
 * automatic day-before one off for good (Bug 167). The stamp is now only the mark on the
 * Appointments screen; which rungs have gone is `reminderRungs` alone.
 */
export function sentRungs(a: Pick<ApptRow, "reminderRungs" | "reminderSentAt">): Set<string> {
  return new Set(a.reminderRungs ?? []);
}

/**
 * WHICH TIME THE CUSTOMER WAS LAST TOLD (Bug 171).
 *
 * Move an appointment to another time and back within two or three days, and the customer's
 * last text named the time it is no longer at: the reminder for the first time had gone
 * before the move, a reminder for the other time went in between, and the first one is not
 * sent twice with the same words. So the appointment remembers the start time its last
 * reminder NAMED, and how many times that has changed. A reminder for a time that is not the
 * one the customer was last told is a new send (its occasion says "told again n"); one for
 * the time they were last told is not, so a move undone before any reminder named the other
 * time does not remind twice. Kept in typed columns of its own beside the rungs (step 6, 10-19: toldStartsAt, the moment,
 * and toldChanges, the count); an appointment with nothing told on record has neither.
 */
export type Told = { at: string; n: number };
const isoOf = (t: Date | string): string => { const d = new Date(t); return Number.isFinite(d.getTime()) ? d.toISOString() : ""; };

/** What the appointment records of the last time told, or null. Pure. */
export function toldOf(a: Pick<ApptRow, "toldStartsAt" | "toldChanges">): Told | null {
  if (a.toldStartsAt == null || a.toldChanges == null) return null;
  return { at: isoOf(a.toldStartsAt), n: a.toldChanges };
}

/** What the ladder keeps on the appointment, each in its column: the rungs gone and the last time told. */
export type Ladder = { reminderRungs: RungKey[]; toldStartsAt: Date | null; toldChanges: number | null };

/** What to store: the rungs that have gone, in the ladder's order, and the last time told. Pure. */
export function withTold(rungs: Iterable<string>, told: Told | null): Ladder {
  const gone = new Set(rungs);
  return { reminderRungs: RUNGS.map((r) => r.key).filter((k) => gone.has(k)), toldStartsAt: told ? new Date(told.at) : null, toldChanges: told ? told.n : null };
}

/** After a reminder naming `startsAt` went: the same record when that is the time already told; else that time, one change on. Pure. */
export function tellNow(a: Pick<ApptRow, "toldStartsAt" | "toldChanges">, startsAt: Date | string): Told | null {
  const at = isoOf(startsAt);
  if (!at) return toldOf(a);
  const told = toldOf(a);
  return !told ? { at, n: 0 } : told.at === at ? told : { at, n: told.n + 1 };
}

/**
 * The number that makes a reminder for `startsAt` its own send: WHICH TELLING of the time this
 * is. Told this time already: the telling on record; told another time: the next one. So the
 * number is the same before and after the reminder is stamped (the first cut counted from what
 * was told BEFORE, and the stamp changed it: the same rung for the same time then computed a
 * new occasion and went a second time; found by review, 10-01). The first telling (n = 0, and
 * every appointment with nothing on record) is the plain occasion, as it always was. Pure.
 */
export function retoldOf(a: Pick<ApptRow, "toldStartsAt" | "toldChanges">, startsAt: Date | string): number | null {
  const told = toldOf(a);
  if (!told) return null;
  const telling = told.at === isoOf(startsAt) ? told.n : told.n + 1;
  return telling > 0 ? telling : null;
}

/**
 * A REMINDER THE OWNER SENDS BY HAND, AND THE LADDER (Bug 167, the desk's decision 10-01).
 *
 * "It counts for a rung only when it goes on the DAY that rung is due; on any other day the
 * ladder is untouched." A rung's day is the calendar day, in the business's own zone, of its
 * moment (three days, one day or two hours before the start). A reminder he sends on that day
 * stands for that rung, so the automatic one does not follow it with the same words later the
 * same day; one he sends on any other day leaves every rung to ring as it would. (Measuring
 * "due" by the scheduler's own test would never count: the scheduler sends a rung within a
 * minute of its moment, so a rung is "due and unsent" for seconds. Found by review, 10-01.)
 * The same-day rung is only ever for a booking the history marks at risk, as in the ladder.
 * Pure: what to write on the appointment after his reminder went. `history` null (it could not
 * be read) marks the screen's stamp and no rung.
 */
export function afterHandReminder(appt: ApptRow, history: ApptRow[] | null, tz: string, now = Date.now()): Ladder & { reminderSentAt: Date } {
  const sent = sentRungs(appt);
  // His reminder named this start time: that is what the customer was last told (Bug 171).
  const write = (rungs: Iterable<string>) => ({ reminderSentAt: new Date(now), ...withTold(rungs, tellNow(appt, appt.startsAt)) });
  const start = ms(appt.startsAt);
  if (!history || !LIVE.has(appt.status) || !Number.isFinite(start) || start <= now) return write(sent);
  const day = (t: number): string => {
    return new Date(t).toLocaleDateString("en-CA", { timeZone: safeZone(tz) });
  };
  const risk = noShowRisk(appt, history, now);
  const today = day(now);
  const stoodFor = RUNGS.filter((r) => !sent.has(r.key) && (!r.risky || risk.score >= 2) && day(start - r.hoursBefore * HOUR) === today).map((r) => r.key as string);
  return write([...Array.from(sent), ...stoodFor]);
}

/**
 * AFTER AN APPOINTMENT IS MOVED, THE REMINDERS STILL AHEAD OF THE NEW TIME RING AGAIN (Bug 162).
 *
 * Moving an appointment wrote the new time and nothing else: the rungs already stamped stayed
 * stamped, so a booking moved from tomorrow to next week got no reminder for next week. A rung
 * is "still ahead" when its moment for the NEW time has not come (three days before, the day
 * before, two hours before): those are cleared and ring again. A rung whose moment has already
 * passed for the new time keeps its stamp, so moving a booking a few hours never sets off a
 * burst. Pure: what to write beside the new time.
 */
export function rungsAfterMove(
  a: Pick<ApptRow, "reminderRungs" | "reminderSentAt" | "toldStartsAt" | "toldChanges">, newStart: Date | string, now = Date.now(),
): Ladder & { reminderSentAt?: null } {
  const hoursOut = (ms(newStart) - now) / HOUR;
  const sent = sentRungs(a);
  const kept = RUNGS.filter((r) => sent.has(r.key) && !(hoursOut > r.hoursBefore)).map((r) => r.key);
  // The mark on the Appointments screen ("reminded") is about the old time once the
  // day-before reminder is to ring again: cleared with it. Which time the customer was last
  // told is kept through the move: it is what decides whether they are told again (Bug 171).
  // parse-only: checks a typed reminder-rung key
  return { ...withTold(kept, toldOf(a)), ...(a.reminderSentAt && !kept.includes("24h") ? { reminderSentAt: null } : {}) };
}

/**
 * AFTER A MOVE, DOES THE CUSTOMER STILL HOLD THE OLD TIME? (Bug 226, the desk's decision 10-01)
 *
 * A booking for tomorrow 2:00 PM, already reminded, moved to tomorrow 5:00 PM: no reminder's
 * moment is still ahead of the new time (Bug 162 clears only those), so nothing rings, and the
 * customer's last message says 2:00 PM. The ladder is not bent for it: no automatic reminder
 * is added. The move's reply says they have not been told and offers the reminder, which
 * waits for his yes like any other.
 *
 * Returns what they hold when we told them a time that is not the new one, and nothing tells
 * them the new one NOW. Whether a reminder goes now is the scheduler's own rule, asked of the
 * appointment as the move leaves it (`dueRung`): moved from three days out to tomorrow with
 * the day-before reminder not yet gone, it rings within the minute and nothing is said (found
 * by review, 10-01: the reply said "no reminder is left" and his yes sent the same time twice).
 * A reminder that only goes LATER does not help them until it goes: moved from 2:00 to 5:00,
 * the two-hour reminder for 5:00 arrives an hour after they showed up for 2:00. So they are
 * still untold, and `next` names that reminder so the reply can say when it goes; null when
 * none is left. `lastTold` is the time they were told when it is on record, else null.
 * "Told" is a confirmation or a reminder that went, never a rung that was only stamped. Pure.
 */
export function untoldAfterMove(
  a: Pick<ApptRow, "reminderRungs" | "reminderSentAt" | "toldStartsAt" | "toldChanges" | "startsAt" | "customerPhone" | "customerEmail"> & { confirmationSentAt?: Date | string | null },
  newStart: Date | string, risk: Risk, now = Date.now(),
): { lastTold: string | null; next: RungKey | null } | null {
  const hoursOut = (ms(newStart) - now) / HOUR;
  if (!Number.isFinite(hoursOut) || hoursOut <= 0) return null;
  // What we told them: a time on record, or a telling from before the time was kept.
  const told = toldOf(a);
  if (told ? told.at === isoOf(newStart) : (!a.reminderSentAt && !a.confirmationSentAt) || isoOf(a.startsAt) === isoOf(newStart)) return null;
  // The reminders the ladder still has for the new time, by its own windows; none with nobody to send to.
  const kept = new Set<string>(rungsAfterMove(a, newStart, now).reminderRungs);
  // rule4-ok: a presence check only: any way to reach them on file
  const counted = a.customerPhone || a.customerEmail ? RUNGS.filter((r) => !r.risky || risk.score >= 2) : [];
  const windowOpens = (i: number) => counted[i].hoursBefore, windowShuts = (i: number) => counted[i + 1]?.hoursBefore ?? 0;
  const left = counted.map((r, i) => ({ r, i })).filter(({ r, i }) => !kept.has(r.key) && hoursOut > windowShuts(i));
  // One whose window is open goes on the scheduler's next tick: they are told now.
  if (left.some(({ i }) => hoursOut <= windowOpens(i))) return null;
  return { lastTold: told ? told.at : null, next: left[0]?.r.key ?? null };
}

export type Risk = { score: number; reasons: string[] };

/**
 * Pure: how likely this booking is to be missed, from the business's OWN history with this
 * customer. Exported for tests. Score ≥ 2 earns the same-day rung.
 */
export function noShowRisk(appt: ApptRow, history: ApptRow[], now = Date.now()): Risk {
  const reasons: string[] = [];
  let score = 0;
  const mine = appt.customerId == null
    ? []
    : history.filter((h) => h.customerId === appt.customerId && h.id !== appt.id && ms(h.startsAt) < now);
  const priorNoShows = mine.filter((h) => h.status === "no_show").length;
  if (priorNoShows > 0) { score += 3; reasons.push(`missed ${priorNoShows} before`); }
  const attended = mine.filter((h) => h.status === "completed" || h.status === "confirmed").length;
  if (mine.length === 0) { score += 2; reasons.push("first visit"); }
  else if (attended >= 3 && priorNoShows === 0) { score -= 1; reasons.push("regular"); }
  const booked = ms(appt.createdAt);
  if (Number.isFinite(booked) && ms(appt.startsAt) - booked > 14 * 24 * HOUR) { score += 1; reasons.push("booked far ahead"); }
  if (!appt.customerPhone) { score += 1; reasons.push("no phone to text"); }
  return { score, reasons };
}

/**
 * Pure: the rung due for this appointment right now, or null. A rung is due once the
 * appointment is inside its window and the next rung's window has not opened, so a booking
 * made 12 hours out never gets a retroactive burst of three messages, it just joins at 24h.
 */
export function dueRung(appt: ApptRow, now: number, risk: Risk): RungKey | null {
  if (!LIVE.has(appt.status)) return null;
  const start = ms(appt.startsAt);
  if (!Number.isFinite(start) || start <= now) return null;
  const hoursOut = (start - now) / HOUR;
  const sent = sentRungs(appt);
  for (let i = 0; i < RUNGS.length; i++) {
    const r = RUNGS[i];
    if (r.risky && risk.score < 2) continue;
    if (sent.has(r.key)) continue;
    const nextWindow = RUNGS.slice(i + 1).find((n) => !n.risky || risk.score >= 2)?.hoursBefore ?? 0;
    if (hoursOut <= r.hoursBefore && hoursOut > nextWindow) return r.key;
  }
  return null;
}

/**
 * THE REMINDERS A BOOKING'S OWN CONFIRMATION STANDS FOR (Bug 532, a tester 10-06, read from the provider's own
 * record of one booking two days out: the confirmation at 03:27:13 and "reminder: your appointment ..." at
 * 03:27:49). A booking made inside a reminder's window had that reminder due at once (dueRung), so the minute's
 * next pass sent it on the heels of the confirmation. The rungs whose moment had already passed when the
 * confirmation went (or was held for his yes) are counted as dealt with by it; the next one rings in its own
 * time. A booking with no confirmation is as before: its first reminder is the first word the customer gets.
 * Pure: the rungs, from the start time and the moment alone.
 */
export function rungsPastAt(startsAt: Date | string, at = Date.now()): RungKey[] {
  const hoursOut = (ms(startsAt) - at) / HOUR;
  return Number.isFinite(hoursOut) && hoursOut > 0 ? RUNGS.filter((r) => hoursOut <= r.hoursBefore).map((r) => r.key) : [];
}

/**
 * What a booking records when its confirmation went, or was held for his yes: the reminders it stands for
 * (rungsPastAt), and, only when it went, when it went and the time the customer was told. One place for both
 * doors of bookAppointment, so the two cannot drift. Pure.
 */
export function afterConfirmation(startsAt: Date | string, how: "sent" | "held", now = Date.now()): Ladder & { confirmationSentAt?: Date } {
  const past = rungsPastAt(startsAt, now);
  return how === "sent"
    ? { confirmationSentAt: new Date(now), ...withTold(past, tellNow({}, startsAt)) }
    : withTold(past, null);
}

export type LadderStat = { rung: RungKey; label: string; sent: number; due: number };

/** Pure: the schedule card and the step result. Exported for tests. */
export function ladderCard(
  biz: { name: string },
  input: {
    upcoming: Array<{ appt: ApptRow; risk: Risk }>;
    stats: LadderStat[];
    noShowThisMonth: number;
    noShowLastMonth: number;
    completedThisMonth: number;
    nextSend: { at: number; who: string; rung: RungKey } | null;
    smsReady: boolean;
    /** This business's reminders are drafted and HELD for his yes, not sent (Improvement 70). A rung counted here was dealt with (drafted, or stood in for by a confirmation still waiting), which is not "sent". */
    held?: boolean;
    now?: number;
  },
): { card: ScheduleCard; result: string } {
  const now = input.now ?? Date.now();
  const risky = input.upcoming.filter((u) => u.risk.score >= 2);
  // In the business's own zone: the server's is UTC, and "next reminder" read hours off (Bug 161).
  const fmt = (at: number) => new Date(at).toLocaleString("en-US", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: safeZone((biz as { timezone?: string | null }).timezone) });
  const rate = input.completedThisMonth + input.noShowThisMonth > 0
    ? Math.round((input.noShowThisMonth / (input.completedThisMonth + input.noShowThisMonth)) * 100)
    : null;

  const steps: ScheduleCard["steps"] = input.stats.map((s) => ({
    when: RUNGS.find((r) => r.key === s.rung)!.label,
    title: s.rung === "2h" ? "Same-day nudge: only where there's risk" : `Text${s.rung === "24h" ? ": reply C to confirm, R to reschedule" : ": reply R to reschedule"}`,
    status: s.due > 0 ? `${s.due} due` : s.sent > 0 ? `${s.sent} ${input.held ? "dealt with" : "sent"}` : "nothing due",
    tone: s.due > 0 ? "plain" : s.sent > 0 ? "good" : "plain",
  }));
  steps.push({
    when: "This month",
    title: rate == null ? "No completed appointments yet to measure" : `${input.noShowThisMonth} no-show${input.noShowThisMonth === 1 ? "" : "s"}: ${rate}% of visits`,
    status: input.noShowLastMonth ? `was ${input.noShowLastMonth} last month` : "no misses last month",
    tone: input.noShowThisMonth > input.noShowLastMonth ? "warn" : input.noShowThisMonth < input.noShowLastMonth ? "good" : "plain",
  });

  const card: ScheduleCard = {
    kind: "schedule",
    title: input.upcoming.length
      ? `Reminder ladder is on: ${input.upcoming.length} appointment${input.upcoming.length === 1 ? "" : "s"} coming up`
      : "Reminder ladder is on: nothing booked yet",
    subtitle: input.smsReady
      ? `text first, then email${risky.length ? ` · ${risky.length} flagged as likely to slip: ${Array.from(new Set(risky.flatMap((r) => r.risk.reasons))).join(", ")}` : ""}`
      : "no texting number connected yet, reminders go by email only",
    steps,
    next: input.nextSend ? `${fmt(input.nextSend.at)}: ${input.nextSend.who}` : undefined,
    actions: input.upcoming.length
      ? [{ label: "Who's coming up?", prompt: "Show me my upcoming appointments and who is most likely to miss theirs." }]
      : [{ label: "Turn on booking", prompt: "Set up my booking funnel." }],
    agent: "receptionist",
  };

  const result = [
    card.title + ".",
    card.subtitle ?? "",
    ...steps.map((s) => `• ${s.when}: ${s.title}, ${s.status}`),
    input.nextSend ? `Next reminder${input.held ? " (it will wait for your yes)" : ""}: ${fmt(input.nextSend.at)} to ${input.nextSend.who}.` : "",
  ].filter(Boolean).join("\n");
  return { card, result };
}

const monthKey = (t: number) => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };

export async function execNoShowLadder(biz: NoShowBiz, userId: number, opts?: { smsReady?: boolean }): Promise<string> {
  const now = Date.now();
  // A failed read is not "no appointments" (G8): the whole answer says it could not read them.
  let all: ApptRow[];
  try { all = (await appointmentRows(biz.id)) as ApptRow[]; } catch { return couldNotRead("your appointments"); }
  const upcoming = all
    .filter((a) => LIVE.has(a.status) && ms(a.startsAt) > now)
    .sort((a, b) => ms(a.startsAt) - ms(b.startsAt))
    .map((appt) => ({ appt, risk: noShowRisk(appt, all, now) }));

  // Someone with no email and no phone (or a phone while texts are off) cannot be reminded: the
  // scheduler tries nothing for them and stamps nothing (Bug 157), so they are neither "due" nor
  // the "next reminder" here. Counting them said a reminder was about to go to someone no
  // reminder can reach, forever, and hid the real next one.
  const reachable = (a: ApptRow): boolean => !!(a.customerEmail ?? "").trim() || (!!(a.customerPhone ?? "").trim() && (opts?.smsReady ?? true));
  const stats: LadderStat[] = RUNGS.map((r) => ({
    rung: r.key, label: r.label,
    sent: upcoming.filter(({ appt }) => sentRungs(appt).has(r.key)).length,
    due: upcoming.filter(({ appt, risk }) => reachable(appt) && !sentRungs(appt).has(r.key) && (!r.risky || risk.score >= 2) && (ms(appt.startsAt) - now) / HOUR <= r.hoursBefore).length,
  }));

  const thisM = monthKey(now);
  const lastM = thisM - 1;
  const inMonth = (a: ApptRow, m: number) => monthKey(ms(a.startsAt)) === m;
  const noShowThisMonth = all.filter((a) => a.status === "no_show" && inMonth(a, thisM)).length;
  const noShowLastMonth = all.filter((a) => a.status === "no_show" && inMonth(a, lastM)).length;
  const completedThisMonth = all.filter((a) => a.status === "completed" && inMonth(a, thisM)).length;

  let nextSend: { at: number; who: string; rung: RungKey } | null = null;
  for (const { appt, risk } of upcoming) {
    if (!reachable(appt)) continue;
    const start = ms(appt.startsAt);
    const sent = sentRungs(appt);
    for (const r of RUNGS) {
      if (sent.has(r.key) || (r.risky && risk.score < 2)) continue;
      const at = Math.max(now, start - r.hoursBefore * HOUR);
      if (at < start && (!nextSend || at < nextSend.at)) nextSend = { at, who: appt.customerName, rung: r.key };
      break;
    }
  }

  const { card, result } = ladderCard(biz, {
    upcoming, stats, noShowThisMonth, noShowLastMonth, completedThisMonth, nextSend,
    smsReady: opts?.smsReady ?? true, now,
    // Whether reminders wait for his yes: a failed read is thrown, never "they go on their own" (G8).
    held: !!(await import("../verticalModule").then((m) => m.appointmentMessagesOf(biz))),
  });
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "receptionist",
      content: result, metadata: { kind: "crew_answer", cards: [card], link: "/appointments", cta: "Open appointments" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId, action: "no_show_ladder_checked",
    details: `No-show ladder: ${upcoming.length} upcoming, ${upcoming.filter((u) => u.risk.score >= 2).length} at risk, ${noShowThisMonth} missed this month`,
  }).catch((e) => backgroundWriteFailed("the activity log line (no_show_ladder_checked)", e));
  return result;
}
