/**
 * A SHOWING ON A COMPANY'S OWN DEAL (R11, the owner's go, 10-12). The realtor's company had its own deal on his listing;
 * "the restaurant completed their tour" had nowhere to go, so Claude opened a vacancy and put the company on it a second
 * time, and still could not log the tour without a booked time. Now the deal's own op showing (entities/dealShowingOps.ts)
 * records it on that deal: held (a day past, or no day said) or ahead (a day to come). A held showing whose day he did not say is kept with
 * no day and said as not known; a day is never made up. One ahead with its time also goes on the calendar, as a
 * vacancy's does. Nothing is sent to anyone.
 *
 * Kept with the deal's stage list (dealStages.ts DealShowing), as rows of their own (dealShowings, dealShowingAttendees;
 * step 6, dealTrackStore.ts). Every stage write reads the list whole (readTrack), so a showing is kept through them.
 */
import { resultLine } from "../../sendResult";
import { and, eq, sql } from "drizzle-orm";
import { deals } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { formatInZone } from "../../timezone";
import { getDeal, partiesWithNames } from "./deals";
import { readTrack, type DealShowing } from "./dealStages";
import { isoDay, isoLocalTime, sayIsoForPeople } from "./isoDay";

/** The day in his zone (as leasing.ts dayIn; not imported, leasing.ts imports this file). */
const dayIn = (at: Date | number, tz: string): string => new Date(at).toLocaleDateString("en-CA", { timeZone: tz });

/** The deal's showings, as stored. Pure. */
export const showingsOf = (stageTrack: unknown): DealShowing[] => readTrack(stageTrack).showings ?? [];

/** When it was or will be, as he reads it: its day and time, its day, or that its day is not known. Pure. */
export const showingWhen = (s: DealShowing, tz: string): string => (s.at ? formatInZone(new Date(s.at), tz) : s.day ? sayIsoForPeople(s.day, tz) : "day not known");

/** Who attends, as he reads it: "Dana Lee and Sam Ortiz"; "" when none was said. Pure. */
export const attendingOf = (s: DealShowing): string => {
  const n = (s.attendees ?? []).map((a) => a.name);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : n[0] ?? "";
};

/** Where a showing stands, in his words: held, ahead, cancelled or missed. Pure. */
const STANDS: Record<DealShowing["status"], string> = { held: "held", booked: "ahead", cancelled: "cancelled", no_show: "missed" };

/** How one reads to him: when, held or ahead (or cancelled, missed), and who attends. Pure. */
export function sayDealShowing(s: DealShowing, tz: string): string {
  const who = attendingOf(s);
  return `${showingWhen(s, tz)}, ${STANDS[s.status]}${who ? `, attending ${who}` : ""}${s.feedback ? `. Feedback: ${s.feedback}` : ""}`;
}

/**
 * WHO ATTENDS A SHOWING, BY CONTACT ID (the realtor's #3755, 10-15: a showing had no attendee, so nobody was listed).
 * Claude passes the ids; each must be one of the deal's parties or a person tied to a company party (the contact door's op tie).
 * An id that is neither records nothing and is said, with the people it can be. Names are the ones on file.
 */
export async function attendeesFrom(businessId: number, dealId: number, raw: unknown): Promise<{ ok: true; list: NonNullable<DealShowing["attendees"]> } | { ok: false; ask: string }> {
  // parse-only: our own "#n" id form
  const ids = (Array.isArray(raw) ? raw : raw == null || raw === "" ? [] : [raw]).map((v) => Number(String(v).trim().replace(/^#/, "")));
  if (!ids.length) return { ok: true, list: [] };
  const parties = (await partiesWithNames(businessId, dealId)) as Array<{ contactId: number; name: string | null }>;
  const [{ getCustomersByBusinessId }, { tiesOf }] = await Promise.all([import("../../db"), import("../../contactEntities")]);
  const all = await getCustomersByBusinessId(businessId);
  const byId = new Map(all.map((c) => [c.id, c]));
  const ties = await tiesOf(businessId, parties.map((p) => p.contactId));
  const can = new Map<number, string>();
  for (const p of parties) {
    can.set(p.contactId, p.name ?? byId.get(p.contactId)?.name ?? "unnamed");
    for (const l of (ties.get(p.contactId) ?? []).filter((x) => x.of)) {
      const c = byId.get(l.contactId);
      if (c) can.set(c.id, c.name);
    }
  }
  const off = ids.filter((id) => !Number.isInteger(id) || !can.has(id));
  if (off.length) return { ok: false, ask: `Nothing was recorded: who attends could not be kept.

${resultLine({ notAttendees: off, attendees: Array.from(can).map(([id, n]) => ({ contactId: id, name: n })) }, [{ job: "change_a_record", kind: "deal_party", args: { op: "add" } }, { job: "change_a_record", kind: "contact", args: { op: "tie" } }])}` };
  return { ok: true, list: Array.from(new Set(ids)).map((id) => ({ contactId: id, name: can.get(id)! })) };
}

/** The deal page's showings (deals.get `showings`): the web panel and the phone draw these words as they are. Pure. */
export const showingsShown = (stageTrack: unknown, tz: string): Array<{ id: number; held: boolean; when: string; feedback?: string; attending?: string }> =>
  // One cancelled or missed says so beside its time, on the web panel and the phone alike (they draw these words as they are).
  showingsOf(stageTrack).map((s) => ({ id: s.id, held: s.status === "held", when: `${showingWhen(s, tz)}${s.status === "cancelled" || s.status === "no_show" ? `, ${STANDS[s.status]}` : ""}`, ...(s.feedback ? { feedback: s.feedback } : {}), ...(attendingOf(s) ? { attending: `Attending ${attendingOf(s)}` } : {}) }));

// parse-only: coerces a typed boolean-ish arg
const yes = (v: unknown): boolean => v === true || (typeof v === "string" && ["yes", "true"].includes(v.trim().toLowerCase()));

/**
 * What to record from Claude's typed arguments, or what to ask. `when` is a local date and time (YYYY-MM-DDTHH:MM) or a
 * day (YYYY-MM-DD), in his zone; `held` is Claude's word that it took place. Pure.
 */
export function showingFrom(args: { when?: unknown; held?: unknown; feedback?: unknown }, tz: string, now: Date): { ok: true; s: Omit<DealShowing, "id"> } | { ok: false; ask: string } {
  const when = typeof args.when === "string" ? args.when.trim() : "";
  const held = yes(args.held);
  // parse-only: collapses whitespace
  const feedback = typeof args.feedback === "string" ? args.feedback.replace(/\s+/g, " ").trim() : "";
  const today = dayIn(now, tz);
  const base = { on: today, ...(feedback ? { feedback } : {}) };
  if (!when) {
    if (held) return { ok: true, s: { ...base, status: "held" } };
    return { ok: false, ask: `Nothing was recorded: no day was passed for the showing.\n${resultLine({ missing: ["when"], takes: ["YYYY-MM-DDTHH:MM", "YYYY-MM-DD"], heldWithNoDay: { held: true } }, [{ job: "change_a_record", kind: "deal", args: { op: "showing" } }])}` };
  }
  const at = isoLocalTime(when, tz);
  const day = at ? null : isoDay(when);
  if (!at && !day) return { ok: false, ask: `Nothing was recorded: the day of the showing could not be kept.\n${resultLine({ notKept: { field: "when", came: when, takes: ["YYYY-MM-DDTHH:MM", "YYYY-MM-DD"] } }, [{ job: "change_a_record", kind: "deal", args: { op: "showing" } }])}` };
  const past = at ? at.getTime() <= now.getTime() : day! <= today;
  if (held && !past) return { ok: false, ask: `Nothing was recorded: ${at ? formatInZone(at, tz) : sayIsoForPeople(day, tz)} has not come yet, so it cannot have been held.` };
  return { ok: true, s: { ...base, status: past ? "held" : "booked", ...(at ? { at: at.toISOString() } : { day: day! }) } };
}

/** A showing's state when its calendar entry is at a status (G3.6). Pure. */
const SHOWING_AT: Record<string, DealShowing["status"]> = { requested: "booked", scheduled: "booked", confirmed: "booked", completed: "held", cancelled: "cancelled", no_show: "no_show" };

/**
 * A DEAL'S SHOWING FOLLOWS ITS CALENDAR ENTRY (G3.6; the audit's divergence: a change_record cancel or move left the deal's
 * showing booked at the old time). Every deal of this business with a showing on that appointment (found by its stored link,
 * the showing's appointmentId) gets the new time and state, written through writeDeal in the caller's transaction. Throws on a
 * failure: the appointment's change is then undone with it.
 */
export async function dealShowingsFollow(businessId: number, appointmentId: number, change: { startsAt?: Date; status?: string }): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // The deals with a showing on it, by the showing's own typed link (dealShowings.appointmentId; step 6).
  const hits = await (await import("./dealTrackStore")).dealsWithShowingOn(businessId, appointmentId);
  for (const id of hits) {
    const deal = await getDeal(businessId, id);
    if (!deal) continue;
    const stored = readTrack((deal as { stageTrack?: unknown }).stageTrack ?? null);
    const next = (stored.showings ?? []).map((s) => {
      if (s.appointmentId !== appointmentId) return s;
      const { day: _day, ...rest } = s;
      return {
        ...(change.startsAt ? rest : s),
        ...(change.startsAt ? { at: change.startsAt.toISOString() } : {}),
        ...(change.status && SHOWING_AT[change.status] ? { status: SHOWING_AT[change.status] } : {}),
      };
    });
    const { dealRec, writeDeal } = await import("./entities/dealWrites");
    const rec = await dealRec(businessId, id);
    // Bookkeeping only, and not his change: nothing kept to undo, as before (item 2.8 section 10).
    if (rec) await writeDeal(businessId, rec, {}, "showing", { undo: "none", domain: false, columns: { stageTrack: { ...stored, showings: next }, updatedAt: new Date() } });
  }
}

/**
 * A TOUR'S TASKS FOLLOW THE TOUR (fix round 4, item 3): each task kept as the call for this appointment (tasks.appointmentId) takes
 * the tour's new time as its due time when it moves, and is marked cancelled (never done) when the tour is cancelled.
 */
export async function tourTasksFollow(businessId: number, appointmentId: number, change: { startsAt?: Date; status?: string }): Promise<void> {
  const { TASK } = await import("../../entities/horizontal/task");
  const { rowsOf } = await import("../../entities/store");
  const { writeTask, cancelTask } = await import("../../taskStore");
  const mine = await rowsOf<{ id: number; status: string }>(TASK, businessId, { appointmentId: [appointmentId], status: ["pending", "in_progress", "escalated"] });
  for (const t of mine) {
    if (change.status === "cancelled") { await cancelTask(businessId, t.id, "its tour was cancelled"); continue; }
    if (change.startsAt) await writeTask(businessId, t.id, { dueAt: change.startsAt }, { op: "follow_tour" });
  }
}
