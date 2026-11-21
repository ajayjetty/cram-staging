/**
 * EVENTS, START TO FINISH (New feature 28).
 *
 * The pack (goalActions/eventPack.ts) makes the event and drafts its messages: the invite, the
 * reminder, the day-of note and, now, the follow-up (a thank-you with a review ask). The page is
 * a draft landing page linked to the event (the old landing page maker, with its eventId); people sign up
 * on it, and those sign-ups are the event's guest list (the page's leads). This file is the rest:
 *
 *   - an event's status is the event door's view (entities/horizontal/eventViews.ts, query_records kind event).
 *   - event_send: the reminder, the day-of note or the follow-up, to the people who signed up
 *     on the event's page. Held for the owner's yes (band 3). The invite goes to customers
 *     through send_campaign and its recipient picker, as every campaign does.
 *   - the pack's dated to-dos: each message on the owner's Today on its day, so nothing is
 *     missed and nothing goes without their word.
 *
 * Nothing sends on a timer: a scheduled step has no person behind it, and it is held anyway.
 */
import { backgroundWriteFailed } from "./notRead";
import {
  getBusinessEventsByBusinessId,
  insertActivityLog,
} from "./db";
import { createTask } from "./taskStore";
import { personalizeEmail } from "./sendgrid";
import { draftCampaign } from "./campaigns";
import { sendCampaign } from "./campaignSend";
import { reviewPageUrl } from "./reviewLinks";
import { wallClockToUtc } from "./timezone";
import { forClaude } from "./whichOne";
// The event's messages and guests are read by the event door's own readers (an event's status is its view now).
import { guestsOf, messagesOf, type MESSAGES } from "./entities/horizontal/eventViews";

export type Which = "reminder" | "day_of" | "follow_up";
const LABEL: Record<Which, (typeof MESSAGES)[number]> = { reminder: "Reminder", day_of: "Day-of", follow_up: "Follow-up" };

type Biz = { id: number; name: string; email?: string | null; timezone?: string | null };
type Event = { id: number; name: string; eventDate: Date | string | null; micrositeId: number | null };

const day = (d: Date | string, tz: string) => new Date(d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: tz });

/** The follow-up draft: a thank-you, and a review ask through our review page. No model call. */
export async function draftFollowUp(biz: Biz, event: Event): Promise<{ id: number; title: string }> {
  const title = `${event.name}: Follow-up`;
  const content = `Subject: Thank you for coming to ${event.name}\n\nHi {customer_name},\n\nThank you for coming to ${event.name}. It was good to see you.\n\nIf you enjoyed it, a short review helps other people find us: ${reviewPageUrl(biz.id)}\n\n${biz.name}`;
  const id = await draftCampaign(biz.id, { name: title, channel: "email", words: content });
  return { id, title };
}

/**
 * Each message on the owner's Today on its day, at nine in their time: the reminder the day
 * before, the day-of note that morning, the follow-up the day after. Nothing is sent by these.
 */
export async function datedTodos(biz: Biz, event: Event): Promise<number> {
  if (!event.eventDate) return 0;
  const d = new Date(event.eventDate);
  // Rule 4: a time zone not on file is never guessed; nine in his time cannot be set, and the caller says the Today entries were not put there.
  if (!biz.timezone) throw new Error("his time zone is not on file, so nine in the morning his time could not be set");
  const tz = biz.timezone;
  const at = (offsetDays: number) => {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + offsetDays));
    return wallClockToUtc(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), 9, 0, tz);
  };
  const steps: Array<[number, Which, string]> = [
    [-1, "reminder", "the reminder"],
    [0, "day_of", "the day-of note"],
    [1, "follow_up", "the thank-you and review ask"],
  ];
  let n = 0;
  for (const [offset, which, what] of steps) {
    const due = at(offset);
    if (due.getTime() < Date.now()) continue;
    await createTask(biz.id, {
      title: `${event.name}: send ${what} to the people who signed up`,
      description: `${what[0].toUpperCase()}${what.slice(1)} for event #${event.id} goes to everyone who signed up on the event's page, once you say go.`,
      kind: "needs_you", priority: "medium", status: "pending", dueAt: due,
    });
    n++;
  }
  return n;
}

async function eventById(businessId: number, id: unknown): Promise<{ event?: Event; list: Event[] }> {
  const list = (await getBusinessEventsByBusinessId(businessId)) as Event[];
  // parse-only: an id with its #
  const n = Number(String(id ?? "").trim().replace(/^#/, ""));
  return { event: Number.isInteger(n) && n > 0 ? list.find((e) => e.id === n) : undefined, list };
}

// Rule 4: with his time zone not on file, an event's day is said in UTC and said so, never in a guessed zone.
const listed = (list: Event[], tz: string | null) => list.map((e) => `- #${e.id} ${e.name}${e.eventDate ? `, ${tz ? day(e.eventDate, tz) : `${day(e.eventDate, "UTC")} (UTC: his time zone is not on file)`}` : ""}`).join("\n");

/** Held for the owner's yes (band 3): one of the event's messages to the people who signed up. */
export async function execEventSend(biz: Biz, args: { eventId?: unknown; message?: unknown }, said: string): Promise<string> {
  const tz = biz.timezone || null; // Rule 4: not on file stays unknown
  const { event, list } = await eventById(biz.id, args.eventId);
  if (!event) return list.length ? `No event was named. Nothing is sent yet.\n${listed(list, tz)}\n\n${forClaude("event_send takes eventId, the # of the one he means.")}` : "There are no events on file.";
  const which = String(args.message ?? "").trim() as Which;
  if (!(which in LABEL)) return `Which message for ${event.name}: the reminder, the day-of note or the follow-up? The invite goes to your customers through the campaign send, with its recipient list.`;
  const msg = (await messagesOf(biz.id, event)).find((m) => m.label === LABEL[which])?.campaign;
  if (!msg) return `There is no ${LABEL[which].toLowerCase()} drafted for ${event.name}. Nothing was sent.`;
  // resolver-ok: a message label said in lower case for display
  if (msg.status === "sent") return `The ${LABEL[which].toLowerCase()} for ${event.name} already went. Nothing was sent again.`;
  const guests = await guestsOf(biz.id, event);
  if (!guests.length) return `Nobody has signed up for ${event.name} yet, so there is nobody to send the ${LABEL[which].toLowerCase()} to. Nothing was sent.`;

  const [subjectLine, ...rest] = msg.content.split("\n");
  // parse-only: the Subject: line our campaign drafts are stored with
  const hasSubject = /^Subject:/i.test(subjectLine);
  // parse-only: the Subject: line our campaign drafts are stored with
  const subject = hasSubject ? subjectLine.replace(/^Subject:\s*/i, "").trim() : `${event.name}`;
  const body = (hasSubject ? rest.join("\n") : msg.content).trim();
  // THE ONE SEND DOOR (campaignSend.ts), on his word: whoever signed up and has since asked not to be contacted is left
  // out there, and the message is marked sent with what went, in one change.
  const r = await sendCampaign(biz, {
    campaign: { id: msg.id }, approval: { by: "said", said }, channel: "email",
    to: guests.map((g) => ({ to: g.email, name: g.name })),
    compose: {
      subject,
      // say-ok: words to a customer: how to stop these messages
      text: (g) => `${personalizeEmail(body, g.name)}\n\nTo stop these, reply with STOP.`,
      // parse-only: text line breaks to HTML
      html: (g) => `${personalizeEmail(body, g.name)}\n\nTo stop these, reply with STOP.`.replace(/\n/g, "<br>"),
      plain: true,
    },
  });
  if (r.refused) return r.refused;
  if (r.notConfigured) return `The ${LABEL[which].toLowerCase()} for ${event.name} was not sent: email cannot be sent just now, for a reason on our side. Nothing was sent.`;
  const { sent, failed } = r;
  // Marked sent, or said that it was not: a message that went but still reads unsent could be sent twice (G8b).
  const notMarked = !!r.notMarked;
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: 0, action: "event_message_sent",
    details: `${event.name} (#${event.id}): ${LABEL[which]} #${msg.id} to ${sent} of ${guests.length}${failed ? `, ${failed} failed` : ""}`,
  } as never).catch((e) => backgroundWriteFailed("the activity log line (event_message_sent)", e));
  return `The ${LABEL[which].toLowerCase()} for ${event.name} went to ${sent} of the ${guests.length} people who signed up${failed ? `; ${failed} could not be sent` : ""}${r.leftOut ? `; ${r.leftOut} left out because they asked not to be contacted` : ""}.${notMarked ? " It could not be marked as sent just now, so it may still show as not sent: do not send it again." : ""}`;
}
