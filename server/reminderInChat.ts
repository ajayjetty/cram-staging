/**
 * A REMINDER RINGS IN THE CHAT TOO (the owner, 10-01).
 *
 * The owner, on Summit: "can u remind in chat?" and the answer was no: "I only write here
 * when you send me a message." He had just watched a reminder not arrive: the account has no
 * phone app signed in, the ring went to an inbox he was not reading, and the one screen he
 * was looking at said nothing. "If it's unreachable you can just remind the chat, no? Like
 * how GPT does."
 *
 * The ring already wrote a line to the feed, as a task update, which the conversation does
 * not show. Now it also says it in the conversation the reminder was set in, as the crew's
 * own message: the chat reads itself every few seconds, so it appears without a refresh, and
 * it is in the model's history, so "done" or "snooze it an hour" right after is understood.
 * The phone and the inbox ring as before; this is one more place, and the only one that is
 * always there.
 */
import { and, desc, eq, sql, isNotNull } from "drizzle-orm";
import { dashboardFeed } from "../drizzle/schema";
import { getDb, insertChatMessage, insertFeedItem } from "./db";

export type RingReached = { pushed: number; emailed: boolean; /** Kept from his phone by his own notification choices (push.ts sendPushTold). */ byChoice?: boolean };

/** What the chat says when a reminder or a due task rings. */
export function ringChatText(task: { title: string; description?: string | null }, reminder: boolean, reached: RingReached): string {
  const also = reached.pushed > 0
    ? "It rang on your phone too."
    : reached.emailed
      ? "I emailed it to you too."
      : reached.byChoice
        ? "It did not ring on your phone: your notification settings keep it quiet now."
        : "This is the only place it could ring: no phone app is signed in on this account, and no email went.";
  const what = `${task.title}${task.description ? `: ${task.description}` : ""}`.trim().replace(/[.!?]+$/, ""); // parse-only: trailing punctuation
  const where = reminder ? "Reminders" : "Tasks";
  return `⏰ **${reminder ? "Reminder" : "Due now"}: ${what}.** ${also} It stays under ${where} on Today until you say it's done or snooze it.`;
}

/**
 * The conversation a task was made in: the thread of the feed row that announced it ("Reminder
 * set", whose link names the task). Null is the first conversation, which is also where a
 * task made outside a chat (on Today, by a goal) is said.
 */
export async function threadOfTask(businessId: number, taskId: number): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select({ threadId: dashboardFeed.threadId })
    .from(dashboardFeed)
    .where(and(
      eq(dashboardFeed.businessId, businessId),
      eq(dashboardFeed.feedType, "task_update"),
      sql`${dashboardFeed.metadata}->>'link' like ${`%focus=${taskId}`}`,
      // The row written in a conversation, not the scheduler's own row of an earlier ring
      // (which has none): a snoozed reminder's second ring went to the default conversation.
      isNotNull(dashboardFeed.threadId),
    ))
    .orderBy(desc(dashboardFeed.id))
    .limit(1);
  return rows[0]?.threadId ?? null;
}

/** Say the ring in the conversation. Never throws: a ring must not fail for this. */
export async function ringInChat(
  task: { id: number; businessId: number; title: string; description?: string | null },
  reminder: boolean, reached: RingReached,
): Promise<boolean> {
  try {
    const content = ringChatText(task, reminder, reached);
    const threadId = await threadOfTask(task.businessId, task.id);
    const thread = threadId == null ? {} : { threadId };
    await insertFeedItem({
      businessId: task.businessId, feedType: "assistant_message", agentType: "system", content,
      metadata: { kind: "reminder_ring", taskId: task.id, reminder, link: `/app/today?tab=${reminder ? "reminders" : "tasks"}&focus=${task.id}` },
      ...thread,
    } as never);
    // And in the history the model reads, so the next thing they say about it is understood.
    await insertChatMessage({ businessId: task.businessId, role: "assistant", content, ...thread } as never);
    return true;
  } catch (err) {
    console.error(`[Reminder] could not say task #${task.id} in the chat:`, err);
    return false;
  }
}
