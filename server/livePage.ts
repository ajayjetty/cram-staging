// The Live Page: one hosted, embeddable public page per business that the owner edits
// BY TALKING, "publish this offer on my site" in the Assistant puts a block on it,
// no editor, no builder. Even a business with its own website embeds this page
// (an iframe, like the review badge) and then changes it forever by chat.
//
// Storage is deliberately tiny: ONE typed row per block (liveBlocks, 0045; they were one JSON
// list on `businesses`), read and written only through the block's store (entities/horizontal/
// page.ts LIVE_BLOCK_ENTITY): every block published, edited or taken down is a line on the record
// of changes, and "undo" of it is that line's undo. A block is a dated statement the owner chose to publish, an
// offer, an announcement, an update, not a CMS document. Rendering lives in
// livePagePublic.ts; the orchestrator action (`publish_to_site`) lives in routers.ts
// and calls `publishToLivePage` below.
//
// TWO RULES, both enforced here rather than in the prompt (CLAUDE.md: anything that
// must ALWAYS happen belongs in server code):
//   1. Claude decides from the owner's words whether to publish; no word rule reads
//      the message (owner, 10-05).
//   2. THE OWNER'S WORDS SHIP; THE CREW'S WORDS WAIT. When the block's body is
//      drawn from what the owner actually typed, it publishes directly. When the
//      crew composed copy beyond their words, it is HELD for a yes via the existing
//      confirmation gateway, invented copy never goes public unapproved.
//      `ownerSuppliedBody` is that decision, pure and unit-tested.

import { count, eq, isNull, max } from "drizzle-orm";
import { liveBlocksTable } from "../drizzle/schema";
import { getDb } from "./db";
import { LIVE_BLOCK_ENTITY, LIVE_BLOCK_STORE, type LiveBlock } from "./entities/horizontal/page";
import { rowsOf, type StoreCtx, type Written } from "./entities/store";
import { nullsStated } from "./entities/stated";

export type LivePageBlockKind = LiveBlock["kind"];

/** One dated block on the Live Page (the Live Page contract's own type). */
export type LivePageBlock = LiveBlock;

/** node:crypto without an import cycle risk, randomUUID exists on globalThis in Node 19+. */
function cryptoRandomId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `b_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

type BlockRow = { id: number; blockKey: string; kind: string; title: string; body: string; publishedAt: Date; expiresAt: Date | null };
const asBlock = (r: BlockRow): LivePageBlock => ({
  id: r.blockKey, kind: r.kind as LivePageBlockKind, title: r.title, body: r.body,
  publishedAt: new Date(r.publishedAt).toISOString(), expiresAt: r.expiresAt ? new Date(r.expiresAt).toISOString() : null,
});

/** The blocks on file (not taken down), in the order they were put on, with their row ids. A read that fails throws. */
async function blockRows(businessId: number): Promise<BlockRow[]> {
  const rows = await rowsOf<typeof liveBlocksTable.$inferSelect>(LIVE_BLOCK_ENTITY, businessId);
  return rows.sort((a, b) => a.position - b.position);
}

/** The Live Page's blocks as kept, typed, from their rows. None on file: none. A read that fails throws. */
export async function liveBlocks(businessId: number): Promise<LivePageBlock[]> {
  return (await blockRows(businessId)).map(asBlock);
}

/** How many blocks each business's Live Page holds (taken down ones left out), every business at once: the sitemap's read. */
export async function liveBlockCounts(): Promise<Map<number, number>> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ businessId: liveBlocksTable.businessId, n: count() }).from(liveBlocksTable).where(isNull(liveBlocksTable.removedAt)).groupBy(liveBlocksTable.businessId);
  return new Map(rows.map((r) => [r.businessId, Number(r.n)] as const));
}

/** What a write of the blocks did: the last line it wrote on the record of changes (null: nothing moved). */
export type BlocksWritten = { ok: true; changeId: number | null };

const wrote = (w: Written): number | null => {
  if (!w.ok) throw new Error(w.refused);
  return w.changeId;
};

/**
 * THE LIVE PAGE'S BLOCKS WRITTEN AS GIVEN, THROUGH THE BLOCK'S STORE: a block on file whose words, kind or days moved is
 * updated, a new one is added after the others, and one no longer given is taken down (marked, never deleted). Each is a
 * line on the record of changes, undone like any change.
 */
export async function saveLiveBlocks(businessId: number, blocks: LivePageBlock[], ctx: StoreCtx = {}): Promise<BlocksWritten> {
  const onFile = await blockRows(businessId);
  const byKey = new Map(onFile.map((r) => [r.blockKey, r] as const));
  const given = new Set(blocks.map((b) => b.id));
  let changeId: number | null = null;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  for (const b of blocks) {
    const was = byKey.get(b.id);
    const facts = { kind: b.kind, title: b.title, body: b.body, publishedAt: b.publishedAt, expiresAt: b.expiresAt ?? null };
    if (was) {
      const a = asBlock(was);
      if (a.kind === b.kind && a.title === b.title && a.body === b.body && a.publishedAt === new Date(b.publishedAt).toISOString() && (a.expiresAt ?? null) === (b.expiresAt ? new Date(b.expiresAt).toISOString() : null)) continue;
      changeId = wrote(await LIVE_BLOCK_STORE.update(businessId, was.id, facts, { op: "edit", ...ctx, clear: nullsStated(facts) })) ?? changeId;
      continue;
    }
    const [{ top }] = await db.select({ top: max(liveBlocksTable.position) }).from(liveBlocksTable).where(eq(liveBlocksTable.businessId, businessId));
    const made = Object.fromEntries(Object.entries({ ...facts, blockKey: b.id, position: (top ?? -1) + 1 }).filter(([, v]) => v !== null));
    // Logged as a create, so its undo takes the block down again.
    changeId = wrote(await LIVE_BLOCK_STORE.create(businessId, made, { ...ctx, op: undefined })) ?? changeId;
  }
  for (const r of onFile) if (!given.has(r.blockKey)) changeId = wrote(await LIVE_BLOCK_STORE.remove(businessId, r.id, { op: "take_down", ...ctx })) ?? changeId;
  return { ok: true, changeId };
}

/**
 * Insert or replace a block. Matched by `id` (a re-publish of the same block edits it
 * in place, keeping its position honest via the new publishedAt); a new id goes in
 * alongside. Always returns the list sorted newest-first, the ONE ordering every
 * reader relies on, so it is re-established on every write rather than trusted.
 */
export function upsertBlock(blocks: LivePageBlock[], block: LivePageBlock): LivePageBlock[] {
  const rest = blocks.filter((b) => b.id !== block.id);
  return [...rest, block].sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0));
}

/**
 * Drop expired blocks. An expired offer still on the page is a promise the business
 * no longer honours, worse than an empty page, so expiry is enforced at READ time
 * on every render, not by a job that could lag. No expiresAt = never expires.
 */
export function expireBlocks(blocks: LivePageBlock[], now: Date = new Date()): LivePageBlock[] {
  const t = now.getTime();
  return blocks.filter((b) => {
    if (!b.expiresAt) return true;
    const exp = Date.parse(b.expiresAt);
    return Number.isNaN(exp) ? true : exp > t; // unparseable expiry → keep (never hide silently)
  });
}

/**
 * Put one block on the business's Live Page. Returns the published block.
 * A block with the same id on file is edited in its own row (saveLiveBlocks); a new one is a new row.
 */
export async function publishToLivePage(
  businessId: number,
  input: { kind: LivePageBlockKind; title: string; body: string; expiresAt?: string | null; id?: string },
): Promise<LivePageBlock> {
  const block: LivePageBlock = {
    id: input.id ?? cryptoRandomId(),
    kind: input.kind,
    title: input.title.trim(),
    body: input.body.trim(),
    publishedAt: new Date().toISOString(),
    expiresAt: input.expiresAt ?? null,
  };
  await saveLiveBlocks(businessId, upsertBlock(await liveBlocks(businessId), block), { op: "publish" });
  return block;
}

/** The page as a reader should see it: expired blocks gone, newest first. */
export async function getLivePage(businessId: number): Promise<LivePageBlock[]> {
  const blocks = await liveBlocks(businessId);
  // upsertBlock writes newest-first; the read sorts again, the order every reader relies on.
  return expireBlocks(blocks).sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0));
}

/** One block taken off the Live Page (unpublish_content); the record of changes keeps it, and its undo puts it back. */
export async function removeLivePageBlock(businessId: number, blockId: string, ctx: StoreCtx = {}): Promise<BlocksWritten> {
  return saveLiveBlocks(businessId, (await liveBlocks(businessId)).filter((b) => b.id !== blockId), ctx);
}
