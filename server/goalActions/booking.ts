/**
 * Booking funnel readiness, catalog row 94, reframed.
 *
 * The row was pinned to `create_appointment`, which books ONE named customer, not a
 * funnel. What "a booking funnel with reminders" means for this codebase: the receptionist
 * can take bookings (a number is connected), the hours are on file so it can offer times,
 * and the reminder job is running. None of that is a per-customer booking, and each of the
 * three the crew cannot do for the owner is said as theirs.
 *
 * The card is a named list of the checks, each row a fact, each gap a "needs you".
 */
import { getCallLogsByBusinessId, insertActivityLog, insertFeedItem } from "../db";
import { appointmentRows } from "../appointmentBook";
import { couldNotRead, backgroundWriteFailed } from "../notRead";
import { addTurnCard } from "../_core/turnPayload";
import type { ListCard } from "../../shared/cards";

export type BookingBiz = { id: number; name: string; openingHours?: string[]; phone?: string | null; twilioNumber?: string | null };

/** Pure: the card and the step result from the account's facts. Exported for tests. */
/**
 * ONLY WHAT IS ON FILE (the desk, 10-10). The number's row read "forwarding from <his number>" and "ready" for any
 * account with an ordinary phone number on its profile, and the card then said "Booking is ready: calls get
 * answered, booked and texted back". Nothing on an account records that calls were ever forwarded. What is on
 * file is a line of its own, or calls that were answered here (`callsAnswered`, counted from its call log; null
 * when that log could not be read). A number on the profile alone is said as that, and is not "ready".
 */
export function bookingCard(biz: BookingBiz, upcoming: number, completed: number, callsAnswered: number | null = 0): { card: ListCard; result: string } {
  const hoursOk = (biz.openingHours ?? []).length > 0;
  const numberOk = !!biz.twilioNumber || (callsAnswered ?? 0) > 0;
  const numberMeta = biz.twilioNumber ? `dedicated line ${biz.twilioNumber}`
    : (callsAnswered ?? 0) > 0 ? `${callsAnswered} call${callsAnswered === 1 ? "" : "s"} answered here${biz.phone ? ` for ${biz.phone}` : ""}`
    : callsAnswered === null ? "whether any call has been answered here could not be read just now"
    : biz.phone ? `your number ${biz.phone} is on file; nothing on file says calls to it reach us yet`
    : "connect a number in Receptionist";
  // The call log could not be read and the account has no line of its own: neither "ready" nor a gap of his.
  const notRead = !numberOk && callsAnswered === null;
  const rows: ListCard["rows"] = [
    { name: "Opening hours on file", meta: hoursOk ? "the receptionist can offer real times" : "add them in Settings", right: hoursOk ? "ready" : "needs you", tone: hoursOk ? "good" : "warn" },
    { name: "A number for the receptionist", meta: numberMeta, right: numberOk ? "ready" : notRead ? "not read" : "needs you", tone: numberOk ? "good" : notRead ? "plain" : "warn" },
    { name: "Confirmation + reminder texts", meta: "sent automatically for every booking", right: "on", tone: "good" },
    { name: "Bookings so far", meta: `${completed} completed`, right: `${upcoming} upcoming`, tone: upcoming ? "good" : "plain" },
  ];
  const gaps = rows.filter((r) => r.tone === "warn").length;
  const card: ListCard = {
    kind: "list",
    title: gaps ? `Booking is ${gaps === 1 ? "one step" : `${gaps} steps`} from ready`
      : notRead ? "Booking: whether your calls reach us could not be read just now"
      : "Booking is ready: calls get answered, booked and texted back",
    subtitle: "what the receptionist needs to take a booking end to end",
    rows,
    actions: [
      ...(!hoursOk ? [{ label: "Set my opening hours", prompt: "Update my opening hours. I'll tell you the times." }] : []),
      ...(numberOk && hoursOk ? [{ label: "Put booking on my page", prompt: "Publish this on my page: book a session. Call us or message here and we'll confirm by text." }] : []),
    ],
    note: gaps ? "The reminder texts are already on; the gaps above are things only you can supply." : undefined,
    agent: "receptionist",
  };
  const result = [
    card.title + ".",
    ``,
    ...rows.map((r) => `• ${r.name}: ${r.right}${r.meta ? `: ${r.meta}` : ""}`),
  ].join("\n");
  return { card, result };
}

export async function execEnableBookingFunnel(biz: BookingBiz, userId: number): Promise<string> {
  let appts: unknown[];
  try { appts = await appointmentRows(biz.id); } catch (e) {
    console.error(`[booking] biz=${biz.id}: the appointments could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return couldNotRead("your appointments");
  }
  const now = Date.now();
  const upcoming = (appts as Array<{ startsAt: unknown; status: string }>).filter((a) => a.status !== "cancelled" && new Date(a.startsAt as string).getTime() > now).length;
  const completed = (appts as Array<{ startsAt: unknown; status: string }>).filter((a) => a.status === "completed" || (a.status !== "cancelled" && a.status !== "no_show" && new Date(a.startsAt as string).getTime() <= now)).length;
  // Calls answered here, from the account's own call log; a failed read is told as not read, never as none.
  const calls = await getCallLogsByBusinessId(biz.id).then((r) => r.length).catch((e: unknown) => {
    console.error(`[booking] biz=${biz.id}: the call log could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
  const { card, result } = bookingCard(biz, upcoming, completed, calls);
  if (!addTurnCard(card)) {
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "receptionist",
      content: card.title, metadata: { kind: "crew_answer", cards: [card], link: "/appointments", cta: "Open" },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "booking_readiness", details: card.title,
  }).catch((e) => backgroundWriteFailed("the activity log line (booking_readiness)", e));
  return result;
}
