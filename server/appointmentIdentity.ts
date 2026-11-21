/**
 * THE APPOINTMENT IDENTITY RULE, THE ONE FUNCTION (RC1, widened to bookings; the owner named no rule of his own for bookings, so the
 * desk's, as his rule for reminders: only an exact repeat is a duplicate): a booking is who it is with (their contact by #id; with no
 * contact on either side, the name booked, compared whole), its start to the minute, what it is for (its service, case and spacing
 * aside, compared whole) and the deal it is on when both name one. A booking that only overlaps another is another booking (said, never
 * refused). A cancelled one is no booking. Asked by the path that books (appointmentOps.ts book). Pure: no database here.
 */
type Booked = { customerId?: number | null; customerName?: string | null; startsAt: Date | string; service?: string | null; dealId?: number | null };

const whole = (s: string | null | undefined): string => String(s ?? "").trim().split(" ").filter(Boolean).join(" ").toLowerCase(); // parse-only: a name's or a service's case and spacing, compared whole
const minuteOf = (v: Date | string): number => Math.floor(new Date(v).getTime() / 60000);

/** Whether a booking on file is the one given, by the rule: an exact repeat. Pure. */
export function sameAppointment(on: Booked & { status?: string | null }, given: Booked): boolean {
  if (on.status === "cancelled") return false;
  if (minuteOf(on.startsAt) !== minuteOf(given.startsAt)) return false;
  const c1 = on.customerId ?? null, c2 = given.customerId ?? null;
  if (c1 != null || c2 != null ? c1 !== c2 : whole(on.customerName) !== whole(given.customerName)) return false;
  if (on.dealId != null && given.dealId != null && on.dealId !== given.dealId) return false;
  return whole(on.service) === whole(given.service);
}
