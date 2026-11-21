/**
 * WHAT EACH MESSAGE COST, AND EACH ACCOUNT EACH DAY (Telemetry 1), for our team.
 *
 * Every model call is on aiUsage with its account, what it was for and its cost (billed when the
 * provider says, list price when not: server/_core/usage.ts). A call carries no id of the turn it
 * served, and adding one is a migration (the owner's call), so a message's cost is the account's
 * chat calls from that message until its next one, capped at ten minutes. Every call a turn
 * makes runs inside that window, whether it came from the web or the phone. Work that runs on
 * its own (jobs, the scheduler, the autopilot) is not chat: it is a line of its own per day and
 * is never put on a message.
 */
import { and, eq, gte, like, lt, sql } from "drizzle-orm";
import { inList } from "./inList";
import { aiUsage } from "../drizzle/schema";
import { getDb } from "./db";
import { TEAM_ZONE } from "./timezone";

/** Our team's day: costs per day are Pacific days. */
export const TEAM_TZ = TEAM_ZONE;
/** Our own constant, written into the SQL as it is, so the day in the select and the grouping is one expression. */
const TZ = sql.raw(`'${TEAM_TZ}'`);
const WINDOW_MS = 10 * 60_000;
const DAY_MS = 86_400_000;

export type Cost = { micros: number; calls: number };

/**
 * Each call to the latest message at or before it, while that message's window is open: until
 * the next message, and never more than ten minutes. Calls outside every window are nobody's.
 */
export function attributeCalls(
  messages: Array<{ id: number; at: Date | string }>,
  calls: Array<{ at: Date | string; micros: number }>,
): Map<number, Cost> {
  const ms = messages.map((m) => ({ id: m.id, t: new Date(m.at).getTime() })).sort((a, b) => a.t - b.t);
  const out = new Map<number, Cost>(ms.map((m) => [m.id, { micros: 0, calls: 0 }]));
  for (const c of calls) {
    const t = new Date(c.at).getTime();
    let i = -1;
    for (let k = 0; k < ms.length && ms[k].t <= t; k++) i = k;
    if (i < 0) continue;
    const end = Math.min(ms[i + 1]?.t ?? Infinity, ms[i].t + WINDOW_MS);
    if (t >= end) continue;
    const cost = out.get(ms[i].id)!;
    cost.micros += c.micros;
    cost.calls += 1;
  }
  return out;
}

/** "$0.12", "under a cent", from millionths of a dollar. */
export function dollars(micros: number): string {
  if (micros <= 0) return "$0.00";
  if (micros < 5_000) return "under a cent";
  return `$${(micros / 1e6).toFixed(2)}`;
}

/** The chat calls behind these owner messages, each message's cost. */
export async function costOfMessages(businessId: number, messages: Array<{ id: number; at: Date | string }>): Promise<Map<number, Cost>> {
  const db = await getDb();
  if (!db || !messages.length) return new Map();
  const times = messages.map((m) => new Date(m.at).getTime());
  const calls = await db.select({ at: aiUsage.createdAt, micros: aiUsage.costMicros }).from(aiUsage)
    .where(and(
      eq(aiUsage.businessId, businessId),
      like(aiUsage.feature, "chat%"),
      gte(aiUsage.createdAt, new Date(Math.min(...times))),
      lt(aiUsage.createdAt, new Date(Math.max(...times) + WINDOW_MS)),
    ));
  return attributeCalls(messages, calls);
}

export type DayCost = { day: string; chat: number; other: number; calls: number };

/** One account's cost by Pacific day, chat apart from work that ran on its own, newest first. */
export async function costByDay(businessId: number, days = 14, nowMs = Date.now()): Promise<DayCost[]> {
  const db = await getDb();
  if (!db) return [];
  const day = sql<string>`to_char(${aiUsage.createdAt} at time zone ${TZ}, 'YYYY-MM-DD')`;
  const rows = await db.select({
    day,
    chat: sql<number>`coalesce(sum(case when ${aiUsage.feature} like 'chat%' then ${aiUsage.costMicros} else 0 end), 0)::bigint`,
    other: sql<number>`coalesce(sum(case when ${aiUsage.feature} like 'chat%' then 0 else ${aiUsage.costMicros} end), 0)::bigint`,
    calls: sql<number>`count(*)::int`,
  }).from(aiUsage)
    .where(and(eq(aiUsage.businessId, businessId), gte(aiUsage.createdAt, new Date(nowMs - (days + 1) * DAY_MS))))
    .groupBy(day)
    .orderBy(sql`1 desc`);
  return rows.slice(0, days).map((r) => ({ day: String(r.day), chat: Number(r.chat), other: Number(r.other), calls: Number(r.calls) }));
}

/** Each account's cost today (Pacific) and over the last seven days. */
export async function costByAccount(ids: number[], nowMs = Date.now()): Promise<Map<number, { today: number; week: number }>> {
  const db = await getDb();
  if (!db || !ids.length) return new Map();
  const today = sql`(${aiUsage.createdAt} at time zone ${TZ})::date = (now() at time zone ${TZ})::date`;
  const rows = await db.select({
    businessId: aiUsage.businessId,
    today: sql<number>`coalesce(sum(case when ${today} then ${aiUsage.costMicros} else 0 end), 0)::bigint`,
    week: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)::bigint`,
  }).from(aiUsage)
    .where(and(inList(aiUsage.businessId, ids), gte(aiUsage.createdAt, new Date(nowMs - 7 * DAY_MS))))
    .groupBy(aiUsage.businessId);
  return new Map(rows.map((r) => [Number(r.businessId), { today: Number(r.today), week: Number(r.week) }]));
}
