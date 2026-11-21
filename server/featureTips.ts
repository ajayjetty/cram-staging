/**
 * WHAT HE CAN DO, AS FLOWS, AND ONE TO TRY EACH DAY (Improvements 110 and 112).
 *
 * The owner, 10-03: a user should know the features he has. One list: every business's front of
 * house flows here, and a trade's own in its module (`flows`). Each is one sentence he could say,
 * and the tool that sentence runs. Today offers one he has not tried, a new one each day; "what
 * can you do" answers from the same list once the model is told of it (that needs room in what
 * every message carries: the size-room change).
 *
 * No model call. What he has used is read from his own turns' records.
 */
import { moduleOn } from "./_core/modules";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { chatTraces } from "../drizzle/schema";
import { getDb } from "./db";
import type { FlowStart, FlowTip } from "../shared/flowTip";

export const SHARED_FLOWS: FlowTip[] = [
  { flow: "Front of house: reviews", say: "Ask my customers from last month for a Google review", tool: "draft" },
  { flow: "Front of house: campaigns", say: "Draft an email to customers I have not heard from in 90 days", tool: "create_campaign" },
  { flow: "Front of house: search", say: "How do I show up when people ask ChatGPT or Google about my kind of business?", tool: "run_geo_analysis" },
  { flow: "Front of house: social", say: "Draft a post about what we did this week", tool: "draft" },
  { flow: "The numbers", say: "How is the business doing this month?", tool: "query_records" },
  { flow: "Getting customers", say: "How do I get more customers?", tool: "query_records" },
];

const DAY_MS = 86_400_000;

/** Every business's ways to start something new on a new chat, after its trade's own (Improvement 127). */
export const SHARED_STARTS: FlowStart[] = [
  { label: "A campaign", say: "Draft a campaign to my customers" },
  { label: "Ask for reviews", say: "Ask my recent customers for a review" },
  { label: "Find new people", say: "Find new people to write to about my business" },
];

/** The starts of this business: its trade's first, then every business's, at most five. Pure. */
export function startsFor(trade: FlowStart[] | undefined): FlowStart[] {
  // The shared starts are all front of house (a campaign, review asks, outreach): offered only while that module is on.
  return [...(trade ?? []), ...(moduleOn("front-of-house") ? SHARED_STARTS : [])].slice(0, 5);
}

/** The flows of this business: its trade's first, then every business's. Pure. */
export function flowsFor(trade: FlowTip[] | undefined): FlowTip[] {
  return [...(trade ?? []), ...SHARED_FLOWS];
}

/**
 * Today's one thing to try: among the flows whose tool he has not used and which are safe to
 * press from Today, a different one each day, in the list's order. Null when there is none. Pure.
 */
export function tipOfTheDay(flows: FlowTip[], used: ReadonlySet<string>, safe: (tool: string) => boolean, nowMs: number): FlowTip | null {
  const left = flows.filter((f) => !used.has(f.tool) && safe(f.tool));
  if (!left.length) return null;
  return left[Math.floor(nowMs / DAY_MS) % left.length];
}

/** The tools his turns ran in the last 60 days. A read that fails is an empty set. */
export async function toolsUsed(businessId: number, nowMs = Date.now()): Promise<Set<string>> {
  try {
    const db = await getDb();
    if (!db) return new Set();
    const rows = await db.select({ tools: sql<unknown>`jsonb_path_query_array(coalesce(${chatTraces.steps}, '[]'::jsonb), '$[*].tool')` }).from(chatTraces)
      .where(and(eq(chatTraces.businessId, businessId), gte(chatTraces.createdAt, new Date(nowMs - 60 * DAY_MS)))).orderBy(desc(chatTraces.id)).limit(400);
    return new Set(rows.flatMap((r) => (Array.isArray(r.tools) ? (r.tools as unknown[]).map((x) => String(x ?? "")).filter(Boolean) : [])));
  } catch {
    return new Set();
  }
}
