/**
 * EVERY WRITE OF AN APPOINTMENT, THROUGH ITS STORE (entity contracts, G3.6, 10-17).
 *
 * The appointment's contract is entities/horizontal/appointment.ts; this file is its domain doors, the only code that writes
 * the `appointments` table (retiredLegacy.test.ts holds it):
 *  - `createAppointmentRecord`: a new booking (routers/appointments.ts bookAppointment is the one door that books, for the
 *    chat, the screen, a call, a vacancy's showing and a deal's showing), logged as "book";
 *  - `writeAppointment`: a change of its own columns by a domain door (a move, a status, a stamp of what the customer was
 *    told), each logged under its op, one line per field that actually changed;
 *  - when the time or the status changes, the trade's own record of it (a showing on a vacancy or a deal) follows in the
 *    same transaction (verticals/types.ts appointmentFollows): a failure in either leaves both as they were.
 *
 * What waits for his yes (appointmentHold.ts) is withdrawn and held again by the doors that move or cancel, as before; this
 * file never sends anything.
 */
import type { Appointment } from "../drizzle/schema";
import type { SQL } from "drizzle-orm";
import { APPOINTMENT, APPOINTMENT_STORE, type AppointmentStatus } from "./entities/horizontal/appointment";
import { RefusedWrite, rowsOf } from "./entities/store";
import { inOneTransaction } from "./tenant";
import { nullsStated } from "./entities/stated";
import { forClaude } from "./whichOne";

/**
 * HIS APPOINTMENTS, AS THE READERS READ THEM (G3.14c): through the appointment's store, scoped to his business, each
 * handed back as the row it is (store.ts columnsOf), soonest first. Every reader of his book reads here. `where`: only those
 * of the caller's own conditions on the table (a booking's clashes: those near its time; the whole-account reads, 10-23).
 */
export async function appointmentRows(businessId: number, where: SQL[] = []): Promise<Appointment[]> {
  const rows = (where.length ? await rowsOf(APPOINTMENT, businessId, {}, { where }) : await APPOINTMENT_STORE.rows(businessId)) as Appointment[];
  return rows.sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() || a.id - b.id);
}

export type BookFacts = {
  customerName: string; contactId?: number | null; /** The deal it is for, by #id (RC1, 0129). */ dealId?: number | null; customerPhone?: string | null; customerEmail?: string | null;
  service?: string | null; startsAt: Date; durationMin?: number | null; notes?: string | null; status?: AppointmentStatus;
};

/** A value given as none (null, undefined, nothing typed) is left out: a new booking keeps no column for it. Pure. */
const given = (v: unknown) => v !== null && v !== undefined && !(typeof v === "string" && !v.trim());

/**
 * A NEW BOOKING, THROUGH THE STORE: checked against the contract (his facts, their types), written with its line on the record
 * of changes in one transaction (the caller's, when it is in one). A refusal is thrown (RefusedWrite) with its words.
 */
export async function createAppointmentRecord(businessId: number, input: BookFacts, ctx: { said?: string; idempotencyKey?: string } = {}): Promise<Appointment> {
  // ON ITS DEAL AT CREATION, ON EVERY PATH (Flow 11, 10-23): a booking whose caller decided no deal (no dealId key at all) takes the one
  // link rule (dealOfBooking: the one deal this turn read, else the contact's one deal in play); a caller that decided passes dealId.
  const linked = "dealId" in input ? input : await (async () => {
    const tie = await dealOfBooking(businessId, null, input.contactId ?? null);
    return "refused" in tie || tie.dealId == null ? input : { ...input, dealId: tie.dealId };
  })();
  // ITS LENGTH ONLY AS SAID (the owner's plan 11-02, S9: "minutes never a made-up 30"): a length not given is written to the column as
  // none, so the column's stored default (30) never stands in for it. The contract's facts take a length or nothing, so the none goes on
  // the row's columns, as the store writes them beside the facts.
  const facts = Object.fromEntries(Object.entries({ ...linked, startsAt: linked.startsAt instanceof Date ? linked.startsAt.toISOString() : linked.startsAt }).filter(([, v]) => given(v)));
  const w = await APPOINTMENT_STORE.create(businessId, facts, { op: "book", said: ctx.said, ...(given(linked.durationMin) ? {} : { columns: { durationMin: null } }), ...(ctx.idempotencyKey ? { idempotencyKey: ctx.idempotencyKey } : {}) });
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w.row as unknown as Appointment;
}

/**
 * AN APPOINTMENT'S OWN COLUMNS CHANGED BY A DOMAIN DOOR (a move, a cancel, a stamp), as the table keeps them: through the
 * store's domain form, logged under `op`. When its time or status moved, the trade's record of it follows in the same
 * transaction (`follow: false` for a door that is that record itself: a vacancy's showing marking its calendar entry).
 * A refusal or "not on file" is thrown (RefusedWrite); the row as written comes back.
 */
export async function writeAppointment(
  businessId: number, id: number, values: Partial<Pick<Appointment, "startsAt" | "status" | "confirmationSentAt" | "reminderSentAt" | "reminderRungs" | "toldStartsAt" | "toldChanges" | "customerId">>, op: string,
  opts: { said?: string; follow?: boolean; idempotencyKey?: string } = {},
): Promise<Appointment> {
  return inOneTransaction(businessId, async () => {
    const w = await APPOINTMENT_STORE.write(businessId, id, values as Record<string, unknown>, { domain: true, op, clear: nullsStated(values as Record<string, unknown>), said: opts.said, ...(opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : {}) });
    if (!w.ok) throw new RefusedWrite(w.refused);
    const moved = w.changed.indexOf("startsAt") >= 0, marked = w.changed.indexOf("status") >= 0;
    if (opts.follow !== false && (moved || marked)) {
      const follows = await (await import("./verticalModule")).appointmentFollowsOf(businessId);
      if (follows) await follows(businessId, id, { ...(moved ? { startsAt: new Date(String(w.after.facts.startsAt)) } : {}), ...(marked ? { status: String(w.after.facts.status) } : {}) });
    }
    return (w.row ?? {}) as unknown as Appointment;
  });
}

/** Its status, by a door of the calendar (the screen, change_record, a call's approval). */
export const setAppointmentStatus = (businessId: number, id: number, status: AppointmentStatus, op: string, opts: { said?: string; follow?: boolean } = {}) =>
  writeAppointment(businessId, id, { status }, op, opts);

/**
 * THE BOOKINGS OF A CONTACT MERGED INTO ANOTHER (customerMerge.ts): each one now names the contact kept, through the store,
 * logged as "merge". Returns how many moved.
 */
export async function moveAppointmentsToContact(businessId: number, fromContactId: number, toContactId: number): Promise<number> {
  const found = await APPOINTMENT_STORE.find(businessId, { contactId: [fromContactId] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  for (const a of found) await writeAppointment(businessId, a.id, { customerId: toContactId }, "merge");
  return found.length;
}

/**
 * THE DEAL A BOOKING IS FOR (RC1), by typed ids only: the one passed (on file, or refused); else the one deal this turn's reads named;
 * else, on a trade that keeps deals, the contact's one deal in play. Several: none, and they are said with their ids for Claude.
 * THE ONE LINK OF EVERY BOOKING PATH (Flow 11, 10-23: RC1 L76 linked the chat's book op only): createAppointmentRecord calls it for every
 * booking made with no deal decided (the screen's form, a call, a vacancy's showing), so each is on its deal at creation.
 */
export async function dealOfBooking(businessId: number, passed: number | null, contactId: number | null): Promise<{ dealId: number | null; line: string } | { refused: string }> {
  const trade = await (await import("./verticalModule")).moduleObjectFor(businessId);
  if (passed != null) {
    // On file, by the trade's own read of a deal by its #id (the one a task uses).
    const on = trade?.dealOfTask ? await trade.dealOfTask(businessId, passed) : null;
    if (!on) return { refused: `No appointment was booked: there is no deal #${passed}.` };
    return { dealId: passed, line: "" };
  }
  const { recordsReadThisTurn } = await import("./_core/turnPayload");
  const { recordsInReads } = await import("./drafts");
  const read = Array.from(new Set(recordsInReads(recordsReadThisTurn()).links.filter((l) => l.kind === "deal").map((l) => l.id)));
  if (read.length === 1) return { dealId: read[0], line: "It is on the deal this turn read." };
  if (!trade?.draftRecords || contactId == null) return { dealId: null, line: read.length > 1 ? forClaude(`this turn read ${read.length} deals (${read.map((i) => `#${i}`).join(", ")}), so it is on none: change_record op update on it with dealId ties it to the one he means.`) : "" };
  const ties = await trade.draftRecords(businessId, [{ kind: "contact", id: contactId }], []);
  const deal = ties.add.find((l) => l.kind === "deal");
  if (deal) return { dealId: deal.id, line: "" };
  return { dealId: null, line: ties.notes.length ? forClaude(`${ties.notes.join(" ")} It is on no deal: change_record op update on it with dealId ties it.`) : "" };
}
