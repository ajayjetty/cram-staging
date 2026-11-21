/**
 * THE ONE DOOR FOR HIS SOCIAL POSTS (G3.14c, 10-18). Every write of a post goes through SOCIAL_POST_STORE
 * (entities/horizontal/socialPost.ts), here, by its business and its #id: made, rewritten, its picture set, queued,
 * pulled back, posted. Its words and its state are facts, each change a line on the record of changes; its picture and
 * the rest are the row's bookkeeping, written in the same statement and never logged.
 *
 * A write that is refused THROWS, as the old writer did when it could not write: a post said changed must be changed.
 *
 * Shared code: it names no trade. Nothing here reads his words.
 */
import type { InsertSocialPost, SocialPost } from "../drizzle/schema";
import { SOCIAL_POST, SOCIAL_POST_STORE } from "./entities/horizontal/socialPost";
import type { StoreCtx, UpdateCtx, Written } from "./entities/store";
import { nullsStated } from "./entities/stated";

type PostValues = Partial<Omit<InsertSocialPost, "id" | "businessId">>;

/** Column-keyed values split into the contract's facts (a day and time as ISO) and the row's bookkeeping. Pure. */
function split(values: PostValues): { facts: Record<string, unknown>; columns: Record<string, unknown> } {
  const facts: Record<string, unknown> = {};
  const columns: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) continue;
    const name = SOCIAL_POST.fieldByKey[k];
    // A fact the post's own doors keep (keptByDoors) is written as its column, as before it was declared.
    if (name && !(SOCIAL_POST.keptByDoors as Record<string, string> | undefined)?.[SOCIAL_POST.fields[name].fact]) facts[name] = v instanceof Date ? v.toISOString() : v;
    else columns[k] = v;
  }
  return { facts, columns };
}

function wrote(w: Written, what: string): Extract<Written, { ok: true }> {
  if (!w.ok) throw new Error(`The post was not ${what}: ${w.refused}`);
  return w;
}

/** A new post of his business, by its columns: the row as written. */
export async function makePost(businessId: number, values: PostValues, ctx: StoreCtx = {}): Promise<SocialPost> {
  const { facts, columns } = split(values);
  const w = wrote(await SOCIAL_POST_STORE.create(businessId, facts, { ...ctx, columns }), "made");
  return (w.row ?? (await SOCIAL_POST_STORE.rows(businessId)).find((r) => r.id === w.id)) as SocialPost;
}

/** A change to a post of his business, by its columns: only what moved is written; its words and state are logged. */
export async function writePost(businessId: number, id: number, values: PostValues, ctx: UpdateCtx = {}): Promise<Extract<Written, { ok: true }>> {
  return wrote(await SOCIAL_POST_STORE.write(businessId, id, values as Record<string, unknown>, { ...ctx, clear: nullsStated(values as Record<string, unknown>) }), "changed");
}

/** The business a post belongs to, by its #id (the account manager's screen names a post only by its id); null: none. */
export async function postOwner(id: number): Promise<number | null> {
  const { getDb } = await import("./db");
  const { socialPosts } = await import("../drizzle/schema");
  const { eq } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.select({ businessId: socialPosts.businessId }).from(socialPosts).where(eq(socialPosts.id, id)).limit(1);
  return row?.businessId ?? null;
}
