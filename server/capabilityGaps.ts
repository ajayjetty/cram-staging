/**
 * Asked for. What the product could not do, kept in the owner's words.
 *
 * Horizontal: every account gets it. A gap is logged from the one place the product
 * already admits one (the capability-gap reply in chatRouter.ts) and from any turn where
 * the model declined on its own. The same topic asked twice by one account is one row
 * asked twice; the same topic across accounts is the count shown beside it. That count
 * is all another account ever learns about another's asks: not who, not their words.
 *
 * OUR PUBLISHED LIST (New feature 8; the desk's decision 09-30, the owner may overrule). What
 * our team marks "On the list" (planned) or "Built" in the staff view becomes a list every
 * account sees and votes on: our own title and one line, never an account's words or who
 * asked. It is kept on rows of a reserved business id, 0 (no business has it: ids start at 1),
 * so no new table was needed: that row's `asked` is our title and `ran` our one line. An
 * account's one vote on an item is its own row for the topic with `votes` 1; a row it only
 * voted on has `timesAsked` 0 and is not one of its asks.
 */
import { and, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { inList } from "./inList";
import { capabilityGaps, publishedFeatures } from "../drizzle/schema";
import { getDb } from "./db";
import { outsideScope } from "./tenant";
import { FEATURE_REQUEST } from "./entities/horizontal/featureRequest";
import { rowsOf } from "./entities/store";

/** The reserved business id our published list lived on, and still marks a published row in groupAsks. */
export const PUBLISHED = 0;
export type ListStatus = "open" | "planned" | "built";
const SHOWN: ListStatus[] = ["planned", "built"];

// ── Where our published list is kept ──────────────────────────────────────────────
//
// In its own table, `publishedFeatures`, once migration 0015 has run (Improvement 44); until
// then, on the rows of the reserved business id 0, as before. The code works on either, so it
// does not matter whether the push or the migration comes first. A database without the
// table is looked at again after a minute, so the list moves over without a restart.

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
/** A published item, in the old row's shape (its `asked` is our title, its `ran` our one line). */
export type PublishedRow = { id: number; businessId: number; topic: string; asked: string; ran: string | null; timesAsked: number; votes: number; status: string; updatedAt: Date | string };

let ownTable: { there: boolean; at: number } | null = null;
const RECHECK_MS = 60_000;

/** "relation does not exist": the table of its own is not on this database yet. */
const tableMissing = (e: unknown): boolean => {
  const err = e as { code?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  // parse-only: a database error code and message (missing table)
  return [err?.code, err?.cause?.code].includes("42P01") || /publishedFeatures.*does not exist/i.test(`${err?.message ?? ""} ${err?.cause?.message ?? ""}`);
};

/** Run `own` on the new table when the database has it, `legacy` on the old rows when it does not. */
async function onPublished<T>(db: Db, own: () => Promise<T>, legacy: () => Promise<T>): Promise<T> {
  if (ownTable && !ownTable.there && Date.now() - ownTable.at < RECHECK_MS) return legacy();
  try {
    const out = await own();
    ownTable = { there: true, at: Date.now() };
    return out;
  } catch (e) {
    if (!tableMissing(e)) throw e;
    ownTable = { there: false, at: Date.now() };
    return legacy();
  }
}

const asRow = (p: typeof publishedFeatures.$inferSelect): PublishedRow =>
  ({ id: p.id, businessId: PUBLISHED, topic: p.topic, asked: p.title, ran: p.line ?? null, timesAsked: 0, votes: 0, status: p.status, updatedAt: p.updatedAt });

/** Our published items: all of them, or only those with these statuses. */
async function publishedRows(db: Db, statuses?: ListStatus[]): Promise<PublishedRow[]> {
  return onPublished(db,
    async () => (await db.select().from(publishedFeatures).where(statuses ? inArray(publishedFeatures.status, statuses) : sql`true`)).map(asRow),
    async () => (await db.select().from(capabilityGaps)
      .where(and(eq(capabilityGaps.businessId, PUBLISHED), statuses ? inArray(capabilityGaps.status, statuses) : sql`true`))) as PublishedRow[],
  );
}

/** The published item for a topic, or null. */
export async function publishedByTopic(topic: string): Promise<PublishedRow | null> {
  const db = await getDb();
  if (!db) return null;
  const key = topicKey(topic);
  if (!key) return null;
  return onPublished(db,
    async () => { const [p] = await db.select().from(publishedFeatures).where(eq(publishedFeatures.topic, key)).limit(1); return p ? asRow(p) : null; },
    async () => { const [r] = await db.select().from(capabilityGaps).where(and(eq(capabilityGaps.businessId, PUBLISHED), eq(capabilityGaps.topic, key))).limit(1); return (r as PublishedRow | undefined) ?? null; },
  );
}

/** Lower-cased, single-spaced, capped. The judge already normalises the phrase; this only keeps it comparable. */
export const topicKey = (s: string): string => s.toLowerCase().split(" ").filter(Boolean).join(" ").slice(0, 200);

export async function logGap(businessId: number, gap: { topic: string; asked: string; ran?: string | null }) {
  const db = await getDb();
  if (!db) return null;
  const topic = topicKey(gap.topic || gap.asked); // rule4-ok: a dedupe key from the caller's arguments, not a record value
  if (!topic) return null;
  const [existing] = await db.select().from(capabilityGaps)
    .where(and(eq(capabilityGaps.businessId, businessId), eq(capabilityGaps.topic, topic))).limit(1);
  if (existing) {
    await db.update(capabilityGaps).set({ timesAsked: existing.timesAsked + 1, updatedAt: new Date() } as never)
      .where(eq(capabilityGaps.id, existing.id));
    return { ...existing, timesAsked: existing.timesAsked + 1 };
  }
  const [row] = await db.insert(capabilityGaps)
    .values({ businessId, topic, asked: gap.asked.trim(), ran: gap.ran ?? null } as never)
    .returning();
  return row ?? null;
}

/** How many OTHER businesses asked each topic (asked, not only voted; never our list). */
async function othersAsking(businessId: number, topics: string[]): Promise<Map<string, number>> {
  if (!topics.length) return new Map();
  // A count across accounts, on purpose, and only a count: outside the wall (Improvement 36).
  const rows = await outsideScope(async () => {
    const db = await getDb();
    if (!db) return [] as Array<{ topic: string; n: number }>;
    return db.select({ topic: capabilityGaps.topic, n: sql<number>`count(distinct ${capabilityGaps.businessId})::int` })
      .from(capabilityGaps)
      .where(and(inArray(capabilityGaps.topic, topics), ne(capabilityGaps.businessId, businessId), ne(capabilityGaps.businessId, PUBLISHED), gt(capabilityGaps.timesAsked, 0)))
      .groupBy(capabilityGaps.topic);
  });
  return new Map(rows.map((o) => [o.topic, Number(o.n)]));
}

/** The business's own asks, each with how many OTHER businesses asked the same. One vote each. */
export async function listGaps(businessId: number) {
  // His asks (asked at least once, not only voted), voted first, then most asked, then newest.
  const own = (await rowsOf<typeof capabilityGaps.$inferSelect>(FEATURE_REQUEST, businessId, { timesAskedMin: 1 }))
    .sort((a, b) => b.votes - a.votes || b.timesAsked - a.timesAsked || b.createdAt.getTime() - a.createdAt.getTime());
  if (!own.length) return [];
  const count = await othersAsking(businessId, Array.from(new Set(own.map((g) => g.topic))));
  // A vote was a +1 per tap before New feature 8; one account's vote is one, however often pressed.
  return own.map((g) => ({ ...g, votes: Math.min(g.votes, 1), others: count.get(g.topic) ?? 0 }));
}

/** Whether the Asked-for place has anything to show: the account's own asks, or our list. */
export async function countGaps(businessId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const own = await rowsOf(FEATURE_REQUEST, businessId, { timesAskedMin: 1 });
  const shared = await publishedRows(db, SHOWN);
  return own.length + shared.length;
}

/** One vote per ask per account: pressing again changes nothing. */
export async function voteGap(businessId: number, id: number) {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.update(capabilityGaps)
    .set({ votes: 1, updatedAt: new Date() } as never)
    .where(and(eq(capabilityGaps.id, id), eq(capabilityGaps.businessId, businessId), ne(capabilityGaps.businessId, PUBLISHED)))
    .returning();
  return row ?? null;
}

export type SharedItem = { id: number; title: string; description: string; status: ListStatus; votes: number; voted: boolean };

/** Order for the shared list: on the list before built, then by votes. */
export function sharedOrder(a: SharedItem, b: SharedItem): number {
  if (a.status !== b.status) return a.status === "planned" ? -1 : 1;
  return b.votes - a.votes || a.title.localeCompare(b.title);
}

/** Our published list, as every account sees it: our words, a count of accounts voting, and whether this one did. */
export async function listShared(businessId: number): Promise<SharedItem[]> {
  const db = await getDb();
  if (!db) return [];
  const items = await publishedRows(db, SHOWN);
  if (!items.length) return [];
  const topics = items.map((i) => i.topic);
  // How many accounts voted, across accounts, on purpose, and only a count: outside the wall.
  const voters = await outsideScope(async () => (await getDb())!.select({ topic: capabilityGaps.topic, n: sql<number>`count(distinct ${capabilityGaps.businessId})::int` })
    .from(capabilityGaps)
    .where(and(inArray(capabilityGaps.topic, topics), ne(capabilityGaps.businessId, PUBLISHED), gt(capabilityGaps.votes, 0)))
    .groupBy(capabilityGaps.topic));
  // His own votes, through his asks' contract: the topic is matched as our list keeps it (topicKey), in SQL.
  const mine = await rowsOf<typeof capabilityGaps.$inferSelect>(FEATURE_REQUEST, businessId, { votesMin: 1 }, { where: [inArray(capabilityGaps.topic, topics)] });
  const n = new Map(voters.map((v) => [v.topic, Number(v.n)]));
  const voted = new Set(mine.map((m) => m.topic));
  return items
    .map((i) => ({ id: i.id, title: i.asked, description: i.ran ?? "", status: i.status as ListStatus, votes: n.get(i.topic) ?? 0, voted: voted.has(i.topic) }))
    .sort(sharedOrder);
}

/** An account's one vote on an item of our list. Built items take no votes. */
export async function voteShared(businessId: number, itemId: number): Promise<{ voted: true } | null> {
  const db = await getDb();
  if (!db || businessId === PUBLISHED) return null;
  const item = (await publishedRows(db, ["planned"])).find((p) => p.id === itemId);
  if (!item) return null;
  const [own] = await db.select().from(capabilityGaps)
    .where(and(eq(capabilityGaps.businessId, businessId), eq(capabilityGaps.topic, item.topic))).limit(1);
  if (own) {
    await db.update(capabilityGaps).set({ votes: 1, updatedAt: new Date() } as never).where(eq(capabilityGaps.id, own.id));
  } else {
    await db.insert(capabilityGaps)
      .values({ businessId, topic: item.topic, asked: item.asked, ran: null, timesAsked: 0, votes: 1, status: item.status } as never);
  }
  return { voted: true };
}

// ── The staff view ────────────────────────────────────────────────────────────────

export type StaffAsk = {
  topic: string;
  /** Accounts that asked (not only voted). */
  accounts: number;
  times: number;
  /** Accounts that voted, on their ask or on our list. */
  voters: number;
  /** Up to three of the owners' own wordings, newest first. Our team only. */
  wording: string[];
  lastAt: string | null;
  published: { id: number; title: string; description: string; status: ListStatus } | null;
};

type Row = { id: number; businessId: number; topic: string; asked: string; ran: string | null; timesAsked: number; votes: number; status: string; updatedAt: Date | string };

/** Rows in, one line per topic out: what was asked, by how many accounts, and what we published. */
export function groupAsks(rows: Row[]): StaffAsk[] {
  const by = new Map<string, { accounts: Set<number>; voters: Set<number>; times: number; asks: Row[]; published: Row | null; lastAt: number }>();
  for (const r of rows) {
    const g = by.get(r.topic) ?? { accounts: new Set<number>(), voters: new Set<number>(), times: 0, asks: [], published: null, lastAt: 0 };
    if (r.businessId === PUBLISHED) g.published = r;
    else {
      if (r.timesAsked > 0) { g.accounts.add(r.businessId); g.times += r.timesAsked; g.asks.push(r); }
      if (r.votes > 0) g.voters.add(r.businessId);
      g.lastAt = Math.max(g.lastAt, new Date(r.updatedAt).getTime() || 0);
    }
    by.set(r.topic, g);
  }
  return Array.from(by.entries())
    .map(([topic, g]) => ({
      topic,
      accounts: g.accounts.size,
      times: g.times,
      voters: g.voters.size,
      wording: g.asks.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).map((a) => a.asked),
      lastAt: g.lastAt ? new Date(g.lastAt).toISOString() : null,
      published: g.published ? { id: g.published.id, title: g.published.asked, description: g.published.ran ?? "", status: g.published.status as ListStatus } : null,
    }))
    .sort((a, b) => b.accounts - a.accounts || b.voters - a.voters || b.times - a.times || a.topic.localeCompare(b.topic));
}

/** Every ask on these accounts (all, for a superadmin), grouped by topic, with our list beside it. */
export async function staffAsks(accountIds: number[] | "all"): Promise<StaffAsk[]> {
  const db = await getDb();
  if (!db) return [];
  const own = await db.select().from(capabilityGaps)
    .where(accountIds === "all" ? ne(capabilityGaps.businessId, PUBLISHED) : accountIds.length ? inList(capabilityGaps.businessId, accountIds) : sql`false`);
  const published = await publishedRows(db);
  return groupAsks([...own, ...published] as Row[]);
}

/**
 * Put a topic on our list, mark it built, or take it off ("open"). Our own title and one line
 * are what every account sees. The accounts that asked it see the same status on their ask.
 */
export async function publishAsk(input: { topic: string; title: string; description?: string; status: ListStatus }) {
  const db = await getDb();
  if (!db) return null;
  const topic = topicKey(input.topic);
  const title = input.title.trim();
  if (!topic || !title) return null;
  const description = (input.description ?? "").trim() || null;
  const row = await onPublished<PublishedRow | undefined>(db,
    async () => {
      const [p] = await db.insert(publishedFeatures)
        .values({ topic, title, line: description, status: input.status } as never)
        .onConflictDoUpdate({ target: publishedFeatures.topic, set: { title, line: description, status: input.status, updatedAt: new Date() } as never })
        .returning();
      return p ? asRow(p) : undefined;
    },
    async () => {
      const [existing] = await db.select().from(capabilityGaps)
        .where(and(eq(capabilityGaps.businessId, PUBLISHED), eq(capabilityGaps.topic, topic))).limit(1);
      return (existing
        ? (await db.update(capabilityGaps).set({ asked: title, ran: description, status: input.status, updatedAt: new Date() } as never)
            .where(eq(capabilityGaps.id, existing.id)).returning())[0]
        : (await db.insert(capabilityGaps)
            .values({ businessId: PUBLISHED, topic, asked: title, ran: description, timesAsked: 0, votes: 0, status: input.status } as never).returning())[0]) as PublishedRow | undefined;
    },
  );
  await db.update(capabilityGaps).set({ status: input.status, updatedAt: new Date() } as never)
    .where(and(eq(capabilityGaps.topic, topic), ne(capabilityGaps.businessId, PUBLISHED)));
  return row ?? null;
}
