/**
 * ONE ROW PER CUSTOMER, for /staff (New feature 60, part 2).
 *
 * What our team needs to see about an account without opening it: when its owner last wrote,
 * how much they wrote this week, how many turns did not finish this week, and whether a support
 * thread is open. Its model cost against the cap is Cost 10's (server/modelCredit.ts) and its
 * tasks for our team are the queue's; this file adds the rest. Three reads for all the accounts
 * together, never one per account. No model call.
 *
 * "Plan and what they pay" is not here: nothing records it yet.
 */
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { inList } from "./inList";
import { chatMessages, chatTraces, notes } from "../drizzle/schema";
import { getDb } from "./db";
import { SUPPORT_SUBJECT_TYPE, threadStatus } from "./support";

const WEEK_MS = 7 * 86_400_000;

/**
 * A turn that did not finish: the model could not be reached, ran out of rounds, handed the
 * turn back, or the account was at its cap. Each of those answered "I did not manage to do
 * that" or the outage line, and ran nothing.
 */
export const UNFINISHED = ["defer"] as const;

export type RowFacts = {
  /** The owner's last message to the assistant, or null when they never wrote. */
  lastActive: string | null;
  messagesWeek: number;
  failedWeek: number;
  /** An open support thread: waiting on us, or answered and not yet done. Null: none open. */
  support: "waiting" | "answered" | null;
};

export const NO_FACTS: RowFacts = { lastActive: null, messagesWeek: 0, failedWeek: 0, support: null };

type SupportRow = { businessId: number; subjectLabel: string | null; body: string | null };

/** Where each account's support thread stands, from its rows oldest first. A done thread is not open. */
export function openSupport(rows: SupportRow[]): Map<number, "waiting" | "answered"> {
  const by = new Map<number, SupportRow[]>();
  for (const r of rows) {
    const list = by.get(r.businessId);
    if (list) list.push(r);
    else by.set(r.businessId, [r]);
  }
  const out = new Map<number, "waiting" | "answered">();
  by.forEach((list, businessId) => {
    const status = threadStatus(list as never);
    if (status !== "closed") out.set(businessId, status);
  });
  return out;
}

/** The facts for these accounts. An account with nothing recorded is simply absent from the map. */
export async function rowFacts(ids: number[], nowMs = Date.now()): Promise<Map<number, RowFacts>> {
  const db = await getDb();
  const out = new Map<number, RowFacts>();
  if (!db || !ids.length) return out;
  const since = new Date(nowMs - WEEK_MS);
  const at = (id: number): RowFacts => {
    let f = out.get(id);
    if (!f) { f = { ...NO_FACTS }; out.set(id, f); }
    return f;
  };

  const [said, failed, support] = await Promise.all([
    db.select({
      businessId: chatMessages.businessId,
      last: sql<string | null>`max(${chatMessages.createdAt})`,
      // A date goes into raw SQL as text: the driver does not serialise a Date there.
      week: sql<number>`count(*) filter (where ${chatMessages.createdAt} >= ${since.toISOString()}::timestamptz)::int`,
    }).from(chatMessages)
      .where(and(inList(chatMessages.businessId, ids), eq(chatMessages.role, "user")))
      .groupBy(chatMessages.businessId),
    db.select({ businessId: chatTraces.businessId, n: sql<number>`count(*)::int` }).from(chatTraces)
      .where(and(inList(chatTraces.businessId, ids), inArray(chatTraces.outcome, [...UNFINISHED]), gte(chatTraces.createdAt, since)))
      .groupBy(chatTraces.businessId),
    db.select({ businessId: notes.businessId, subjectLabel: notes.subjectLabel, body: notes.body }).from(notes)
      .where(and(inList(notes.businessId, ids), eq(notes.subjectType, SUPPORT_SUBJECT_TYPE)))
      .orderBy(notes.id),
  ]);

  for (const r of said) {
    const f = at(Number(r.businessId));
    f.lastActive = r.last ? new Date(r.last).toISOString() : null;
    f.messagesWeek = Number(r.week) || 0;
  }
  for (const r of failed) at(Number(r.businessId)).failedWeek = Number(r.n) || 0;
  openSupport(support as SupportRow[]).forEach((status, businessId) => { at(businessId).support = status; });
  return out;
}
