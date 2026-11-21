/**
 * CUSTOMER CONVERSATIONS (New feature 36, website chat first; Next Phase - Planning Phase/
 * PLAN-customer-support.md).
 *
 * The owner's decisions (09-28): the agent answers a business's customers by itself, from what
 * the business knows; anything that commits the owner (a price, a booking, a repair) goes to
 * Waiting for you; the conversation is kept and reaches the owner in Cram, who can answer
 * it there, and the customer sees the answer where they asked.
 *
 * Kept apart from the owner's own chat on purpose: a customer's words are data, never the
 * owner's instructions. Shared code: it names no trade.
 */
import { and, eq, gt } from "drizzle-orm";
import { customerConversations, customerMessages, type CustomerConversation } from "../drizzle/schema";
import { getDb } from "./db";
import { CUSTOMER_CONVERSATION, CUSTOMER_MESSAGE } from "./entities/horizontal/enquiries";
import { rowOf, rowsOf } from "./entities/store";

type CustomerMessage = typeof customerMessages.$inferSelect;

export type Sender = "visitor" | "agent" | "owner";
export type Channel = "web" | "sms" | "email";

/** A visitor key is the random id the widget keeps in the visitor's browser. */
export function isVisitorKey(k: unknown): k is string {
  // parse-only: the shape of our own random visitor key
  return typeof k === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(k);
}

/** This visitor's conversation with this business, if there is one. */
export async function findConversation(businessId: number, channel: Channel, visitorKey: string): Promise<CustomerConversation | null> {
  const db = await getDb();
  if (!db) return null;
  const [c] = await db.select().from(customerConversations)
    .where(and(eq(customerConversations.businessId, businessId), eq(customerConversations.channel, channel), eq(customerConversations.visitorKey, visitorKey))).limit(1);
  return c ?? null;
}

/** This visitor's conversation with this business, started on its first message. */
export async function conversationFor(
  businessId: number, channel: Channel, visitorKey: string,
): Promise<{ conversation: CustomerConversation; started: boolean } | null> {
  const db = await getDb();
  if (!db) return null;
  const where = and(eq(customerConversations.businessId, businessId), eq(customerConversations.channel, channel), eq(customerConversations.visitorKey, visitorKey));
  const [found] = await db.select().from(customerConversations).where(where).limit(1);
  if (found) return { conversation: found, started: false };
  const [made] = await db.insert(customerConversations).values({ businessId, channel, visitorKey })
    .onConflictDoNothing().returning();
  if (made) return { conversation: made, started: true };
  const [raced] = await db.select().from(customerConversations).where(where).limit(1);
  return raced ? { conversation: raced, started: false } : null;
}

/** A message added, and the conversation's time moved. Returns the message id. */
export async function addMessage(conversation: { id: number; businessId: number }, sender: Sender, body: string): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;
  const text = body.trim(); // whole: a visitor's own length is held where the public chat takes it
  if (!text) return null;
  const [row] = await db.insert(customerMessages).values({ conversationId: conversation.id, businessId: conversation.businessId, sender, body: text })
    .returning({ id: customerMessages.id });
  await db.update(customerConversations).set({ lastMessageAt: new Date() })
    .where(and(eq(customerConversations.id, conversation.id), eq(customerConversations.businessId, conversation.businessId)));
  return row?.id ?? null;
}

/**
 * A conversation's messages, oldest first: every one of them, or every one after `afterId` (the page's poll). It read
 * the OLDEST 200 until 10-13 (the desk's order 3), so on a long thread the newest were never shown or read.
 */
export async function messagesOf(businessId: number, conversationId: number, afterId = 0) {
  const rows = await rowsOf<CustomerMessage>(CUSTOMER_MESSAGE, businessId, { conversationId: [conversationId] }, { where: [gt(customerMessages.id, afterId)] });
  return rows.reverse();
}

/**
 * What the agent reads: the newest of the stored conversation, the customer as "user" and everything said to
 * them as "assistant", with how many came before said. The owner's own replies are marked as the owner's, so the agent never
 * contradicts them or claims them as its own.
 */
export function promptTail(
  rows: Array<{ sender: string; body: string }>, ownerName: string, n = 10,
): Array<{ role: "user" | "assistant"; content: string }> {
  const tail = rows.slice(-n).map((r) => (r.sender === "visitor"
    ? { role: "user" as const, content: r.body }
    : { role: "assistant" as const, content: r.sender === "owner" ? `(${ownerName} replied personally:) ${r.body}` : r.body }));
  // THE NEWEST, AND HOW MANY CAME BEFORE (the desk's order 3, 10-13): the agent is told the conversation is longer
  // than what it reads, never left to take these as all of it.
  const older = rows.length - tail.length;
  if (older > 0 && tail.length) tail[0] = { ...tail[0], content: `[Earlier in this conversation: ${older} message${older === 1 ? "" : "s"} before these, not shown here.]\n${tail[0].content}` };
  return tail;
}

/** Set the conversation's state: "waiting" when it needs the owner, "open" once answered, "closed". */
export async function setStatus(businessId: number, conversationId: number, status: "open" | "waiting" | "closed"): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.update(customerConversations).set({ status })
    .where(and(eq(customerConversations.id, conversationId), eq(customerConversations.businessId, businessId)));
}

/** What the visitor told us about themselves, kept on the conversation for the owner. */
export async function noteContact(businessId: number, conversationId: number, c: { name?: string; email?: string; phone?: string }): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const set: Record<string, string> = {};
  if (c.name) set.visitorName = c.name.slice(0, 255);
  if (c.email) set.visitorEmail = c.email.slice(0, 320);
  if (c.phone) set.visitorPhone = c.phone.slice(0, 40);
  if (!Object.keys(set).length) return;
  await db.update(customerConversations).set(set as never)
    .where(and(eq(customerConversations.id, conversationId), eq(customerConversations.businessId, businessId)));
}

// ── The owner's side ─────────────────────────────────────────────────────────────

export type ChatRow = {
  id: number; channel: string; who: string; status: string; last: string; lastFrom: string;
  at: string; unread: boolean;
};

/** Who the customer is, as far as they said. */
export function whoOf(c: { visitorName?: string | null; visitorEmail?: string | null; visitorPhone?: string | null }): string {
  return c.visitorName || c.visitorEmail || c.visitorPhone || "A visitor"; // rule4-ok: the same visitor's own email or phone shown when no name
}

/** How many conversations this business has in all, so a list that stops can say how many more. */
export async function countFor(businessId: number): Promise<number> {
  return (await rowsOf(CUSTOMER_CONVERSATION, businessId)).length;
}

/**
 * The owner's list, newest first: who, the last thing said, and whether it waits on them.
 * `limit` null is every conversation (the screen's "N more" tap). `status` reads only that status
 * (Today's Waiting for you reads every one waiting, not the waiting ones among the newest 30).
 */
export async function listFor(businessId: number, limit: number | null = 50, status?: string): Promise<ChatRow[]> {
  // The page the screen asked for (its "N more" tap reads every one), latest message first.
  const all = (await rowsOf<CustomerConversation>(CUSTOMER_CONVERSATION, businessId, status ? { status: [status] } : {}))
    .sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
  const convs = limit == null ? all : all.slice(0, limit);
  if (!convs.length) return [];
  // Each conversation's last message: every message of these conversations, newest first (no count cut short).
  const msgs = await rowsOf<CustomerMessage>(CUSTOMER_MESSAGE, businessId, { conversationId: convs.map((c) => c.id) });
  const lastOf = new Map<number, { body: string; sender: string }>();
  for (const m of msgs) if (!lastOf.has(m.conversationId)) lastOf.set(m.conversationId, { body: m.body, sender: m.sender });
  return convs.map((c) => {
    const last = lastOf.get(c.id);
    const seen = c.ownerSeenAt ? new Date(c.ownerSeenAt).getTime() : 0;
    return {
      id: c.id, channel: c.channel, who: whoOf(c), status: c.status,
      last: last?.body ?? "", lastFrom: last?.sender ?? "",
      at: new Date(c.lastMessageAt).toISOString(),
      unread: !!last && last.sender !== "owner" && new Date(c.lastMessageAt).getTime() > seen,
    };
  });
}

export async function conversationById(businessId: number, id: number): Promise<CustomerConversation | null> {
  return rowOf<CustomerConversation>(CUSTOMER_CONVERSATION, businessId, id);
}

export async function markSeen(businessId: number, id: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.update(customerConversations).set({ ownerSeenAt: new Date() })
    .where(and(eq(customerConversations.id, id), eq(customerConversations.businessId, businessId)));
}
