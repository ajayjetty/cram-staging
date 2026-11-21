/**
 * WHAT THE APP DID ON ITS OWN, KEPT AS FACTS, NEVER AS LINES IN HIS CHAT (the owner, 10-05, in the
 * bug lane's chat: goal steps, scheduled and autopilot steps, the goal cap, the restart notice and a
 * file's answer "write nothing into my chat; store it as a fact Claude mentions when relevant").
 *
 * Each is one row in the activity log (action "app_fact:<kind>"), with what happened in plain facts.
 * Claude reads the last two days of them with every message (chatRouter.ts readBrainState) and says
 * what matters in its own words when it is relevant. Shared code: no trade's words.
 */
import { and, desc, eq, gte, like } from "drizzle-orm";
import { activityLogs } from "../drizzle/schema";
import { getDb, insertActivityLog } from "./db";

export const APP_FACT = "app_fact:";
/** How far back Claude is shown them. */
const SHOWN_FOR_MS = 2 * 24 * 60 * 60 * 1000;

/** Keep one fact. Never throws: a fact that cannot be kept is logged, and nothing else changes. */
export async function noteFact(businessId: number, kind: string, what: string): Promise<void> {
  // parse-only: collapses whitespace
  const text = what.replace(/\s+/g, " ").trim();
  if (!text) return;
  try { await insertActivityLog({ businessId, actorType: "ai", action: `${APP_FACT}${kind}`.slice(0, 100), details: text } as never); }
  catch (e) { console.warn(`[appFacts] biz=${businessId} could not keep a fact:`, (e as Error)?.message); }
}

/** The facts Claude is shown: the last two days, newest first, each with when. */
export async function recentFacts(businessId: number, now = new Date()): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({ details: activityLogs.details, createdAt: activityLogs.createdAt, action: activityLogs.action }).from(activityLogs)
    .where(and(eq(activityLogs.businessId, businessId), like(activityLogs.action, `${APP_FACT}%`), gte(activityLogs.createdAt, new Date(now.getTime() - SHOWN_FOR_MS))))
    .orderBy(desc(activityLogs.createdAt)); // every one in the window
  return rows.map((r) => `${new Date(r.createdAt).toISOString()} (${r.action.slice(APP_FACT.length)}): ${r.details ?? ""}`);
}
