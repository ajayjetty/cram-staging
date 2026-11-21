/**
 * Event promotion pack, catalog row 46, the first SCHEDULE card.
 *
 * WHAT IT DOES. For an event the owner names, creates the event and drafts the pack the Events
 * feature already writes, announce, reminder, day-of, plus the follow-up after (a thank-you
 * with a review ask, New feature 28), as campaign drafts in the Marketer. With a date, each
 * later message is a to-do on the owner's Today on its day (server/eventRun.ts). The card shows
 * them as a schedule against the event date. Nothing sends.
 *
 * ⚠️ OWNER-INPUT. Which event? An announcement of an event nobody named is an invention, so
 * with no name this step asks and creates nothing; the row sits in NEEDS_OWNER_INPUT and is
 * never auto-composed. From chat or a preset, the owner's words supply it.
 */
import { backgroundWriteFailed } from "../notRead";
import { createBusinessEvent, insertActivityLog, insertFeedItem } from "../db";
import { draftEventCampaign, saveEventCampaign } from "../routers/retention";
import { addTurnCard } from "../_core/turnPayload";
import type { ScheduleCard } from "../../shared/cards";
import { datedTodos, draftFollowUp } from "../eventRun";
import { forClaude } from "../whichOne";
import { HOW_TO_TYPE_A_DAY, readDayTime } from "../timezone";

export type EventBiz = { id: number; name: string; vertical?: string | null; industry?: string; timezone?: string | null };
export type EventArgs = { name?: string; eventDate?: string; description?: string };

const ASK = `Nothing was drafted: no event name was passed.\n\n${forClaude("event_promotion_pack takes name and eventDate, the event he names; it drafts the announcement, the reminder and the day-of message.")}`;

const fmt = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** Pure: the schedule card and result. Exported for tests. */
export function eventPackCard(name: string, eventDate: Date | null, campaigns: Array<{ id: number; title: string }>, now = Date.now()): { card: ScheduleCard; result: string } {
  const dayBefore = eventDate ? new Date(eventDate.getTime() - 86400000) : null;
  const dayAfter = eventDate ? new Date(eventDate.getTime() + 86400000) : null;
  const whens = [
    "now",
    dayBefore ? (dayBefore.getTime() > now ? fmt(dayBefore) : "day before") : "day before",
    eventDate ? fmt(eventDate) : "day of",
    dayAfter ? fmt(dayAfter) : "day after",
  ];
  const labels = ["Announce", "Reminder", "Day of", "Follow-up"];
  const steps: ScheduleCard["steps"] = campaigns.slice(0, 4).map((c, i) => ({ when: whens[i] ?? "", title: `${labels[i] ?? "Message"}: ${c.title}`, status: "draft", tone: "plain" }));
  const card: ScheduleCard = {
    kind: "schedule",
    title: `"${name}": ${campaigns.length === 4 ? "four" : "three"} messages, ready for your yes`,
    subtitle: eventDate ? `event on ${fmt(eventDate)}` : "no date yet, add one and the reminder lands the day before",
    steps,
    next: campaigns.length ? "as soon as you approve the announcement in the Marketer" : undefined,
    actions: [{ label: "Review the drafts", prompt: "Show me the campaign drafts waiting for approval." }],
    agent: "marketer",
  };
  const result = [
    `Drafted the "${name}" pack: ${campaigns.length} message${campaigns.length === 1 ? "" : "s"} (${labels.slice(0, campaigns.length).join(", ").toLowerCase()}) waiting in the Marketer.${eventDate ? ` Event on ${fmt(eventDate)}.` : ""}`,
    ``,
    ...steps.map((s) => `• ${s.when}: ${s.title}`),
  ].join("\n");
  return { card, result };
}

export async function execEventPromotionPack(biz: EventBiz, userId: number, args: EventArgs = {}): Promise<string> {
  const name = (args.name ?? "").trim();
  if (!name) return ASK;
  // ONLY THE DAY HE GAVE (the desk, 10-10; timezone.ts readDayTime): the event's day went to the language's own
  // loose reader, so "Oct 14" was saved as October 14 of the year 2001, and a day it could not read at all was
  // saved as no date with a card that read as if none had been given. A day that is not understood drafts and
  // saves nothing; with no day given the pack is drafted with none, as before.
  const daySaid = String(args.eventDate ?? "").trim();
  const validDate = daySaid ? readDayTime(daySaid, biz.timezone)?.at ?? null : null;
  if (daySaid && !validDate) {
    return `Nothing was drafted: the event's day could not be understood.\n\n`
      + forClaude(`eventDate came as "${daySaid.slice(0, 80)}". Pass the day like 2026-10-14 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day, ask him. Then call event_promotion_pack again now with the same arguments and that eventDate.`);
  }
  const eventDate = validDate;
  const fields = { businessId: biz.id, name, description: args.description ?? null, eventDate: validDate };
  // Claude drafts the messages BEFORE the event is saved: a failed draft throws its own error
  // and saves no event and no campaign (the owner, 10-05).
  const messages = await draftEventCampaign(biz, fields);
  const event = await createBusinessEvent(fields as never);
  const campaigns: Array<{ id: number; title: string }> = await saveEventCampaign(biz, event, messages);
  // The follow-up after, and each later message on the owner's Today on its day (New feature 28).
  if (campaigns.length) {
    const follow = await draftFollowUp(biz, event);
    if (follow) campaigns.push(follow);
  }
  // A Today entry that could not be written is said, never left out quietly (G8, 10-17).
  const todos = await datedTodos(biz, event).catch((e: unknown) => {
    console.error(`[event_pack] biz=${biz.id} event #${event.id}: the dated Today entries could not be written: ${(e as Error)?.message ?? e}`);
    return null;
  });
  const { card, result: drafted } = eventPackCard(name, validDate, campaigns);
  const result = [
    drafted,
    "",
    `This is event #${event.id}. A landing page made for it with its event # takes sign-ups; the invite goes to your customers through the campaign send; the reminder, the day-of note and the follow-up go to the people who sign up, each only when you say go.${todos === null ? ` They could not be put on your Today just now; nothing reminds you of them there.` : todos ? ` Each is on your Today on its day.` : ""}`,
  ].join("\n");
  if (!addTurnCard(card)) {
    await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "marketer", content: card.title, metadata: { kind: "crew_answer", cards: [card], link: "/marketer", cta: "Open in Marketer" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  await insertActivityLog({ businessId: biz.id, actorType: "ai", actorId: userId, action: "event_pack_drafted", details: `"${name}" → ${campaigns.length} draft(s)` }).catch((e) => backgroundWriteFailed("the activity log line (event_pack_drafted)", e));
  return result;
}
