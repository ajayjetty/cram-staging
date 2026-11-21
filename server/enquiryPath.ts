/**
 * "WHERE DO PEOPLE DROP OFF" (New feature 6, the day and the numbers): the enquiries in a window,
 * each followed by its own email or phone to the contact book, then a booking, then the visit.
 * A read from the records; nothing changes. The counts are given as they are and Claude says
 * where the drop is.
 *
 * What a customer paid is not recorded on any account, so "which enquiries became money" is said
 * as not on file: the visit is the furthest an enquiry can be followed.
 */
import { getCustomersByBusinessId, getLeadsByBusinessId } from "./db";
import { appointmentRows } from "./appointmentBook";
import { couldNotRead } from "./notRead";

const DAY = 86_400_000;

/** An email lower-cased, a phone as its last ten digits. Reading fixed formats; nothing judged. */
export function contactKeys(email?: string | null, phone?: string | null): string[] {
  const out: string[] = [];
  const e = (email ?? "").trim().toLowerCase();
  if (e.includes("@")) out.push(e); // parse-only: email syntax
  const d = (phone ?? "").replace(/\D/g, "").slice(-10); // parse-only: digits of a phone
  if (d.length >= 7) out.push(d);
  return out;
}

type Lead = { id: number; source: string | null; name: string | null; email: string | null; phone: string | null; createdAt: Date | string };
type Contact = { id: number; email: string | null; phone: string | null };
type Booking = { id: number; customerId: number | null; customerEmail: string | null; customerPhone: string | null; startsAt: Date | string; status: string; createdAt: Date | string };

export type Step = "came_in" | "upcoming" | "did_not_come" | "not_marked" | "not_booked" | "not_in_contacts" | "unreachable";
export type Followed = { lead: Lead; step: Step; booking?: Booking };

const ms = (d: Date | string) => new Date(d).getTime();

/**
 * Each enquiry to the furthest step its records show. A booking counts when it matches the
 * enquiry's email or phone (on the booking, or on its contact) and was made no earlier than the
 * day before the enquiry: a booking from before they enquired is not where the enquiry went.
 */
export function followEnquiries(leads: Lead[], contacts: Contact[], bookings: Booking[], nowMs: number, days: number): Followed[] {
  const since = nowMs - days * DAY;
  const contactsByKey = new Map<string, Contact[]>();
  for (const c of contacts) for (const k of contactKeys(c.email, c.phone)) contactsByKey.set(k, [...(contactsByKey.get(k) ?? []), c]);
  const contactKeysById = new Map(contacts.map((c) => [c.id, contactKeys(c.email, c.phone)]));

  return leads
    .filter((l) => ms(l.createdAt) >= since && ms(l.createdAt) <= nowMs)
    .sort((a, b) => ms(b.createdAt) - ms(a.createdAt))
    .map((lead): Followed => {
      const keys = contactKeys(lead.email, lead.phone);
      if (!keys.length) return { lead, step: "unreachable" };
      const inContacts = keys.some((k) => contactsByKey.has(k));
      const mine = bookings.filter((b) => {
        if (ms(b.createdAt) < ms(lead.createdAt) - DAY) return false;
        const bKeys = [...contactKeys(b.customerEmail, b.customerPhone), ...(b.customerId != null ? contactKeysById.get(b.customerId) ?? [] : [])];
        return bKeys.some((k) => keys.includes(k)); // parse-only: membership in a typed list, our own keys or ids
      });
      if (!mine.length) return { lead, step: inContacts ? "not_booked" : "not_in_contacts" };
      const first = (xs: Booking[]) => xs.sort((a, b) => ms(a.startsAt) - ms(b.startsAt))[0];
      const done = mine.filter((b) => b.status === "completed");
      if (done.length) return { lead, step: "came_in", booking: first(done) };
      const open = (b: Booking) => b.status === "scheduled" || b.status === "confirmed";
      const ahead = mine.filter((b) => open(b) && ms(b.startsAt) > nowMs);
      if (ahead.length) return { lead, step: "upcoming", booking: first(ahead) };
      const missed = mine.filter((b) => b.status === "no_show" || b.status === "cancelled");
      if (missed.length) return { lead, step: "did_not_come", booking: first(missed) };
      return { lead, step: "not_marked", booking: first(mine) };
    });
}

const SOURCE: Record<string, string> = { web_assistant: "the website assistant", landing_page: "a landing page", audit_tool: "the free audit" };

export function enquiryPathText(rows: Followed[], days: number, anyBookings: boolean, tz: string | null): string {
  if (!rows.length) {
    return `No enquiries came in over the last ${days} days. Enquiries are recorded from the website assistant, landing page forms and the free audit.`;
  }
  // Rule 4: his time zone not on file is not guessed: the day is said in UTC, and says so.
  const day = (d: Date | string) => `${new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz ?? "UTC" })}${tz ? "" : " UTC"}`;
  const n = (s: Step) => rows.filter((r) => r.step === s).length;
  const bySource = new Map<string, number>();
  for (const r of rows) { const s = SOURCE[r.lead.source ?? ""] ?? "other"; bySource.set(s, (bySource.get(s) ?? 0) + 1); }
  const who = (r: Followed) => `- enquiry #${r.lead.id} ${(r.lead.name ?? "").trim() || r.lead.email || r.lead.phone}, ${day(r.lead.createdAt)} (${SOURCE[r.lead.source ?? ""] ?? "other"})`;
  const missed = rows.filter((r) => r.step === "did_not_come");
  const counts = [
    `Enquiries in the last ${days} days: ${rows.length} (${Array.from(bySource.entries()).map(([s, c]) => `${s} ${c}`).join(", ")}).`,
    ...(anyBookings ? [
      `- Came in: ${n("came_in")}`,
      `- Booked, still to come: ${n("upcoming")}`,
      `- Booked, did not come (no-show or cancelled): ${missed.length}`,
      `- Booked, the day has passed and it is not marked came or not: ${n("not_marked")}`,
      `- In your contacts, never booked: ${n("not_booked")}`,
    ] : [`- In your contacts: ${n("not_booked")}`]),
    `- Never became a contact: ${n("not_in_contacts")}`,
    `- Left no email or phone, so I can't follow them: ${n("unreachable")}`,
  ];
  const list = (title: string, xs: Followed[]) => (xs.length ? [`${title} (${xs.length}):`, ...xs.map(who)] : []);
  return [
    ...counts,
    ...(anyBookings ? [] : ["No bookings are recorded on this account, so an enquiry can be followed only as far as the contact book."]),
    ...list("Never became a contact", rows.filter((r) => r.step === "not_in_contacts")),
    ...(anyBookings ? list("In your contacts, never booked", rows.filter((r) => r.step === "not_booked")) : []),
    ...list("Booked and did not come", missed),
    "What anyone paid is not recorded on this account, so I can't say which enquiries became money; the visit is as far as I can follow them.",
  ].join("\n");
}

export async function execEnquiryPath(biz: { id: number; timezone?: string | null }, args: { days?: unknown } = {}): Promise<string> {
  const days = Math.max(1, Math.round(Number(args.days)) || 90); // as far back as asked
  // All three are the answer: one unread and the path cannot be followed, so it is said, never "none".
  let leads, contacts, bookings;
  try {
    [leads, contacts, bookings] = await Promise.all([
      getLeadsByBusinessId(biz.id),
      getCustomersByBusinessId(biz.id),
      appointmentRows(biz.id),
    ]);
  } catch (e) {
    console.error(`[enquiryPath] biz=${biz.id}: ${(e as Error)?.message}`);
    return couldNotRead("your enquiries, contacts and bookings");
  }
  const rows = followEnquiries(leads as Lead[], contacts as Contact[], bookings as Booking[], Date.now(), days);
  return enquiryPathText(rows, days, bookings.length > 0, biz.timezone || null);
}
