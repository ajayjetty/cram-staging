import { and, desc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lte, ne, or, sql as sqlRaw, notInArray, ilike, type SQL } from "drizzle-orm";
import { inList } from "./inList";
import { currentScope, inOneTransaction, noteUndeclared, outsideScope, scopeDeclared, scopedClient, tenantMode, unscopedMode } from "./tenant";
import { sameLine } from "./phoneFormat";
import { ENV } from "./_core/env";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { currentTurnMissionId } from "./_core/turnPayload";
import { threadColumn } from "./_core/threadScope";
import { currentTurnId } from "./_core/turnScope";
import { backgroundWriteFailed, optionalRead } from "./notRead";
import { documentTitle, titleWithoutEmDashes, withoutEmDashes } from "../shared/noDashes";
import { GEO_VISIBILITY_SAID, type GeoVisibility } from "./entities/horizontal/readings";
import type { RecordKind } from "./taskRecord";
import { accountMembers, chatThreads, documentTemplates } from "../drizzle/schema";
import { currentLogin, loginColumn } from "./_core/loginScope";
import { dealTerms, recordChanges, listings as listingRows,
  referrals,
  activityLogs,
  aiTasks,
  businesses,
  businessDocuments,
  callLogs,
  callSessions,
  campaigns,
  chatMessages,
  customers,
  customerSegments,
  dashboardFeed,
  geoAuditReports,
  growthIntel,
  growthReadIdeas,
  growthReadNews,
  InsertActivityLog,
  InsertAiTask,
  InsertBusiness,
  InsertBusinessDocument,
  InsertCallLog,
  InsertCallSession,
  InsertChatMessage,
  InsertCustomer,
  InsertCustomerSegment,
  InsertDashboardFeedItem,
  InsertGeoAuditReport,
  InsertLead,
  InsertSocialConnection,
  InsertSocialPost,
  InsertSupportChatMessage,
  InsertSupportChatSession,
  InsertTask,
  InsertUser,
  InsertOffer,
  InsertLoyaltyProgram,
  InsertFeedback,
  InsertVehicle,
  InsertVehicleService,
  InsertInspection,
  InsertInspectionItem,
  contactEvents,
  campaignSends,
  InsertCampaignSend,
  feedAgentTypeEnum,
  leads,
  offers,
  loyaltyPrograms,
  loyaltyMembers,
  feedback,
  vehicles,
  vehicleServices,
  inspections,
  inspectionItems,
  reviewRequests,
  reviewResponses,
  reviews,
  socialConnections,
  socialPosts,
  supportChatMessages,
  supportChatSessions,
  tasks,
  users,
  mediaAssets,
  channelSignals,
  deliverables,
  sendingDomains,
  pushTokens,
  notes,
} from "../drizzle/schema";
import {
  strategies,
  strategyItems,
  InsertStrategy,
  InsertStrategyItem,
  businessEvents,
  InsertBusinessEvent,
  microsites,
  adStrategies,
  InsertAdStrategy,
  adAccountConnections,
  InsertAdAccountConnection,
  partnerships,
  InsertPartnership,
  partnershipMessages,
  InsertPartnershipMessage,
  coMarketingCampaigns,
  InsertCoMarketingCampaign,
  designAssets,
  designAssetBlocks,
  contactTies,
  adCreatives,
  InsertDesignAsset,
  appointments,
  InsertAppointment,
  opportunities,
  InsertOpportunity,
  Opportunity,
  missionMoves,
} from "../drizzle/schema";
import { nullsStated } from "./entities/stated";

let _db: ReturnType<typeof drizzle> | null = null;
let _client: ReturnType<typeof postgres> | null = null;

let _nothing: { db: ReturnType<typeof drizzle>; sql: unknown } | null = null;

/**
 * A query that nobody scoped and nobody declared as crossing accounts (server/tenant.ts,
 * TENANT_UNSCOPED). Returns the handle that sees nothing when the setting says so; otherwise
 * null, after writing the caller down when the setting is "log".
 */
function forgottenScope(): { db: ReturnType<typeof drizzle>; sql: unknown } | null {
  if (!_client || scopeDeclared() || tenantMode() !== "on") return null;
  const mode = unscopedMode();
  if (mode === "all") return null;
  // Said in both settings: a read that comes back empty for this reason must never be a silent one.
  noteUndeclared();
  if (mode === "log") return null;
  if (!_nothing) {
    const sql = scopedClient(_client as never, null);
    _nothing = { db: drizzle(sql as never), sql };
  }
  return _nothing;
}

/**
 * The raw postgres client, for the two places that need SQL drizzle cannot express:
 * pgvector similarity ordering and Postgres full-text ranking (server/retrieval/*).
 * Everything else should go through drizzle.
 */
export async function getSql() {
  const scoped = currentScope();
  if (scoped) return scoped.sql as typeof _client;
  await outsideScope(() => getDb());
  const forgotten = forgottenScope();
  if (forgotten) return forgotten.sql as typeof _client;
  return _client;
}

/**
 * The handle for work that crosses accounts ON PURPOSE and may run before anyone knows whose
 * request this is: sign-in, finding a login's account, a declared cross-account read. Inside an
 * account's scope it is that scope's handle, so the wall still holds. Outside one, it says so
 * (outsideScope), which is what tells it apart from a forgotten scope (TENANT_UNSCOPED).
 */
export async function crossAccountDb() {
  return currentScope() ? getDb() : outsideScope(() => getDb());
}

export async function getDb() {
  // Inside a tenant scope every query goes out in its own transaction that names the role
  // and the business (server/tenant.ts). Consulting the scope here means the hundreds of
  // existing `await getDb()` call sites are covered without one of them being edited,
  // and none of them can reach past it to the unscoped pool by accident.
  const scoped = currentScope();
  if (scoped) return scoped.db;

  if (!_db && process.env.DATABASE_URL) {
    try {
      const url = process.env.DATABASE_URL;
      const urlObj = new URL(url);
      const host = urlObj.hostname;
      const isLocal = host === "localhost" || host === "127.0.0.1";

      // SSL: required for any remote DB (Supabase), skipped for local.
      const ssl = isLocal
        ? undefined
        : process.env.DATABASE_SSL === "false"
          ? undefined
          : ("require" as const);

      // Prepared statements: enabled ONLY for a local direct Postgres. Disabled
      // for any remote/Supabase connection (session pooler 5432, transaction
      // pooler 6543, etc.). Reason: a long-running deployed instance caches query
      // plans per connection; after a `db:push` schema change those plans go
      // stale and Postgres throws "cached plan must not change result type" on
      // random pooled connections until the app restarts. Unprepared (simple)
      // queries avoid that entire failure class, a small perf cost for
      // resilience to frequent schema changes during the pilot.
      // Connection pool sizing for the Supabase SESSION pooler (port 5432),
      // whose total client budget is small (15 on the free tier). Multiple
      // long-running consumers share that budget, the deployed app AND any
      // local dev server both point at the same pooler. With `max: 10` each and
      // no idle release they collided at 20 > 15, and Postgres rejected the
      // unlucky query with EMAXCONNSESSION ("max clients reached in session
      // mode"), which surfaced to users as a random "Failed query: ..." toast.
      // Keep `max` modest so prod + a concurrent dev session fit under the cap,
      // and set `idle_timeout` so idle connections are handed back to the pool
      // instead of squatting. (For real scale, point DATABASE_URL at the
      // transaction pooler on :6543, far higher client limit; compatible since
      // we already run unprepared.)
      // A ONE-SHOT SCRIPT IS NOT A SERVER and must not take a server's share.
      //
      // The budget above assumes two long-running consumers. There are four: production,
      // Testing and a UI/UX environment all deploy this same service, five connections
      // each, and a laptop's dev server makes twenty against a cap of fifteen. Every
      // read-only script then fails with EMAXCONNSESSION and reads as a broken query.
      //
      // Scripts set DB_POOL_MAX=1 (scripts/_dbSingle.ts). One connection is all a script
      // that runs once and exits has ever needed, and it means a diagnostic still works
      // when the servers are at budget, which is exactly when you want to run one.
      const poolMax = Number(process.env.DB_POOL_MAX) || (isLocal ? 10 : 5);

      _client = postgres(url, {
        ssl,
        prepare: isLocal,
        max: poolMax,
        // Idle connections used to close after 20 seconds. Two human chat turns are
        // always more than 20 seconds apart, so EVERY turn reopened the pool from cold:
        // measured 5.3s for one TLS + session-pooler handshake from a dev machine, paid
        // up to five times over at the start of a turn before a single query ran. Ten
        // minutes keeps a working session warm and still hands the budget back over a
        // break. `max` is unchanged, so the worst case against the 15-client cap is
        // exactly what it was; only the average is higher.
        idle_timeout: isLocal ? 20 : 600,
        connect_timeout: 30,
      });
      _db = drizzle(_client);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  const forgotten = forgottenScope();
  if (forgotten) return forgotten.db;
  return _db;
}

// ─── User helpers ─────────────────────────────────────────────────────────────

export async function createUser(data: { email: string; passwordHash: string; name?: string }): Promise<void> {
  const db = await crossAccountDb();
  if (!db) throw new Error("Database not available");
  const trialEndsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000); // 14 days from now
  await db.insert(users).values({
    email: data.email,
    passwordHash: data.passwordHash,
    name: data.name ?? null,
    lastSignedIn: new Date(),
    trialEndsAt,
  });
}

export async function getUserByEmail(email: string) {
  const db = await crossAccountDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return result[0] ?? undefined;
}

export async function getUserById(id: number) {
  const db = await crossAccountDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result[0] ?? undefined;
}

export async function updateUserLastSignedIn(id: number): Promise<void> {
  const db = await crossAccountDb();
  if (!db) return;
  await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, id));
}

// ─── Business helpers ─────────────────────────────────────────────────────────

export async function createBusiness(data: InsertBusiness) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // His site's address from the business name, free across accounts (0174, sitePublic.ts); his to change in Settings.
  const { freeSlug, slugWords } = await import("./sitePublic");
  await db.insert(businesses).values({ ...data, siteSlug: data.siteSlug ?? await freeSlug(slugWords(data.name), null) });
  return (await accountView()).firstAcrossAccounts([eq(businesses.userId, data.userId)]);
}

/**
 * The account a login works in: the one it holds, or the one it was added to as a person
 *. Almost every screen finds its account through here, which is why a person
 * added to an account sees the same book as the holder without any screen knowing.
 */
export async function getBusinessByUserId(userId: number) {
  const ACCOUNT = await accountView();
  const held = await ACCOUNT.firstAcrossAccounts([eq(businesses.userId, userId)]);
  if (held) return held;
  const member = await activeMembership(userId);
  if (!member) return undefined;
  return ACCOUNT.first(member.businessId);
}

/** The account row's view (entities/horizontal/business.ts ACCOUNT), loaded when first read: the contract imports this file. */
async function accountView() {
  return (await import("./entities/horizontal/business")).ACCOUNT;
}

/**
 * A login's place on an account it does not hold: its row in accountMembers, while not removed.
 * Before migration 0018 has run there is no such table, and no login is on another's account.
 */
export async function activeMembership(userId: number): Promise<{ businessId: number; role: string; name: string } | undefined> {
  const db = await crossAccountDb();
  if (!db) return undefined;
  try {
    const [row] = await db.select({ businessId: accountMembers.businessId, role: accountMembers.role, name: accountMembers.name })
      .from(accountMembers).where(and(eq(accountMembers.userId, userId), isNull(accountMembers.removedAt))).limit(1);
    return row ?? undefined;
  } catch (e) {
    if (isMissingTable(e)) return undefined;
    throw e;
  }
}

/** Postgres's "relation does not exist", however the driver wraps it. */
export function isMissingTable(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "42P01" || err?.cause?.code === "42P01";
}

/**
 * Reduce a phone number to its comparable digits. Twilio always delivers the
 * "To" number in strict E.164 (e.g. "+16505550158"), but businesses may store
 * theirs with spaces/parens/dashes (e.g. "+1 (650) 555-0158"). We compare on the
 * last 10 digits (the national number) so formatting differences and an optional
 * country code don't cause an incoming call to silently go unlogged (#twilio).
 */
function phoneDigits(phone: string): string {
  // parse-only: phone digits
  return (phone ?? "").replace(/\D/g, "").slice(-10);
}

export async function getBusinessByPhone(phone: string) {
  // Whose number this is, across every account, on purpose: a call or a text arrives before
  // anyone knows which business it is for. Outside the wall.
  return outsideScope(() => businessByPhone(phone));
}

async function businessByPhone(phone: string) {
  // Fast path: exact match (the common case, pristine E.164 on both sides).
  const ACCOUNT = await accountView();
  const exact = await ACCOUNT.firstAcrossAccounts([eq(businesses.phone, phone)]);
  if (exact) return exact;

  // Second pass: normalize and compare digits, so a stored "+1 (650) 555-0158"
  // still matches Twilio's "+16505550158". One business per user → tiny set.
  const wanted = phoneDigits(phone);
  if (!wanted) return undefined;
  const all = await ACCOUNT.acrossAccounts([isNotNull(businesses.phone)]);
  return all.find((b) => phoneDigits(b.phone ?? "") === wanted);
}

export async function getBusinessById(id: number) {
  return (await accountView()).first(id);
}

/**
 * Resolve a business by the dedicated Twilio number that was dialed (the "To").
 * Used by the dedicated-number routing model, the number itself identifies the
 * business, so no ForwardedFrom is needed. Matches on last-10-digits like
 * getBusinessByPhone so formatting differences don't cause a miss.
 */
export async function getBusinessByTwilioNumber(twilioNumber: string) {
  // Whose dedicated number was dialed, across every account, on purpose. Outside the wall.
  return outsideScope(() => businessByTwilioNumber(twilioNumber));
}

async function businessByTwilioNumber(twilioNumber: string) {
  if (!twilioNumber) return undefined;
  const ACCOUNT = await accountView();
  const exact = await ACCOUNT.firstAcrossAccounts([eq(businesses.twilioNumber, twilioNumber)]);
  if (exact) return exact;
  const wanted = phoneDigits(twilioNumber);
  if (!wanted) return undefined;
  const all = await ACCOUNT.acrossAccounts([isNotNull(businesses.twilioNumber)]);
  return all.find((b) => phoneDigits(b.twilioNumber ?? "") === wanted);
}

export async function getAllBusinesses() {
  return (await accountView()).acrossAccounts();
}

/**
 * Businesses whose OWNER has signed in recently.
 *
 * Background work that costs money per business, the growth loop's LLM ranking, should
 * follow real usage, not row count. Most accounts in a pilot database are dormant, half-
 * finished signups or old test accounts; ranking those forever is spend on output nobody
 * will ever look at. Someone signing back in makes them eligible again on the next tick,
 * and the deterministic baseline keeps their page sensibly ordered in the meantime.
 */
export async function getActiveBusinesses(withinDays = 14) {
  const db = await getDb();
  if (!db) return [];
  const since = new Date(Date.now() - withinDays * 86400000);
  // The accounts whose holder's login signed in since: the logins read here (sign-in, no record), the accounts through their view.
  return (await accountView()).acrossAccounts([inArray(businesses.userId, db.select({ id: users.id }).from(users).where(gte(users.lastSignedIn, since)))]);
}

export async function updateBusiness(id: number, data: Partial<InsertBusiness>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(businesses).set(data).where(eq(businesses.id, id));
}

// ─── Live Page (publish-by-chat): read and written only through its store, server/livePage.ts ──────────────

// ─── Strategy (onboarding-generated plan + the two-humans-in-the-loop items) ──

export async function createStrategy(data: InsertStrategy) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.insert(strategies).values(data).returning();
  return rows[0];
}

export async function getActiveStrategy(businessId: number) {
  const { STRATEGY } = await import("./entities/horizontal/gamePlanRecords");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof strategies.$inferSelect>(STRATEGY, businessId, { status: ["active"] });
  // The newest made first, as the read was ordered (the list is newest by #id; a sort by when it was made keeps that order).
  rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return rows[0] ?? undefined;
}

export async function insertStrategyItems(items: InsertStrategyItem[]) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  if (!items.length) return [];
  return db.insert(strategyItems).values(items).returning();
}

export async function getStrategyItems(businessId: number) {
  const { PLAY } = await import("./entities/horizontal/play");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof strategyItems.$inferSelect>(PLAY, businessId);
  return rows.sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function updateStrategyItem(id: number, data: Partial<InsertStrategyItem>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(strategyItems).set(data).where(eq(strategyItems.id, id));
}

// ─── AI Tasks ─────────────────────────────────────────────────────────────────

export async function insertAiTask(data: InsertAiTask) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(aiTasks).values(data);
}

export async function getTasksByBusinessId(businessId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(aiTasks).where(eq(aiTasks.businessId, businessId));
}

export async function getEscalatedTasks() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(aiTasks).where(eq(aiTasks.status, "escalated"));
}

export async function updateAiTaskStatus(
  id: number,
  status: "pending" | "awaiting_approval" | "approved" | "rejected" | "completed" | "escalated",
  resolvedBy?: number,
  resolvedNote?: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(aiTasks).set({
    status,
    resolvedBy: resolvedBy ?? null,
    resolvedNote: resolvedNote ?? null,
    resolvedAt: resolvedBy ? new Date() : null,
  }).where(eq(aiTasks.id, id));
}

// ─── Dashboard Feed ───────────────────────────────────────────────────────────

/** Fill `missionId` from the turn scope when the caller didn't say. One choke point puts
 *  every row a goal turn writes, user message, answer card, exec receipts, in that
 *  goal's lane, instead of threading missionId through ~25 call sites. */
function withTurnMission(data: InsertDashboardFeedItem): InsertDashboardFeedItem {
  if (data.missionId !== undefined) return data;
  const missionId = currentTurnMissionId();
  return missionId === undefined ? data : { ...data, missionId };
}

/**
 * The crew's words carry no em dash, in the thread and in every line of the feed he reads
 * (Bug 362: "📅 Booked Lucia Fenwick for lease signing, Mon, Oct 5" was a feed line, not a chat
 * answer, and only chat answers were cleaned). The owner's own words are never touched.
 */
function crewWords<T extends { feedType?: unknown; content?: unknown }>(data: T): T {
  return data.feedType !== "user_message" && typeof data.content === "string"
    ? { ...data, content: withoutEmDashes(data.content) }
    : data;
}

/**
 * THE TURN A ROW OF THE CONVERSATION BELONGS TO, ON THE ROW: its message and
 * feed rows carry the turn's own id (metadata.turnId), so his delete of something he told erases exactly the turns that held it.
 * A row written outside a turn is left as it is.
 */
function withTurnId<T extends { metadata?: unknown }>(data: T): T {
  const turnId = currentTurnId();
  if (!turnId) return data;
  const m = (data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata)) ? data.metadata as Record<string, unknown> : data.metadata == null ? {} : null;
  if (!m || m.turnId != null) return data;
  return { ...data, metadata: { ...m, turnId } };
}

export async function insertFeedItem(data: InsertDashboardFeedItem) {
  data = withTurnId(crewWords(withTurnMission(data)));
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // The row comes back so a caller can hand its id to the client, that is how a chat
  // response points at the feed row that carries the same words. Callers that never
  // needed it see no change.
  const [row] = await db.insert(dashboardFeed).values({ ...data, threadId: data.threadId ?? threadColumn() }).returning();
  return row;
}

/**
 * Write a feed item that must survive a strategy turn intact (a card that IS the answer and
 * carries an interactive payload, like the partner picks). The strategy turn that folded
 * ordinary cards into its plan went with the old planner in Improvement 35, so this is now
 * the same write as `insertFeedItem`; kept for its callers.
 */
/**
 * A NOTICE ON THE OTHER ACCOUNT'S FEED, ON PURPOSE: "X wants to co-market with
 * you", "X accepted". Inside an account's scope the database refuses a row for another
 * business, and these were each swallowed by a `catch { non-fatal }`, so the partner would have
 * heard nothing. A partner notice goes outside the wall, by name, here.
 */
export async function insertPartnerFeedItem(data: InsertDashboardFeedItem) {
  return outsideScope(() => insertFeedItem(data));
}

export async function insertFeedItemDirect(data: InsertDashboardFeedItem) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const scoped = withTurnId(crewWords(withTurnMission(data)));
  await db.insert(dashboardFeed).values({ ...scoped, threadId: scoped.threadId ?? threadColumn() });
}

export async function getFeedByBusinessId(businessId: number, opts?: { missionId?: number; threadId?: number; limit?: number }) {
  const db = await getDb();
  if (!db) return [];
  /**
   * THE NEWEST ROWS ONLY, WHEN ASKED (bug 34).
   *
   * The conversation read EVERY row the business ever had, every six seconds, and the
   * phone did the same: on the test account that was millions of characters a poll, the
   * page took twenty seconds to draw, and a reply landing before it did was counted as
   * history and never opened on the right. A caller that passes `limit` gets the newest
   * rows (by id, the real sequence); one that passes nothing gets all, as before.
   */
  const limit = opts?.limit && opts.limit > 0 ? opts.limit : null;
  const base = db
    .select()
    .from(dashboardFeed)
    .where(
      // ⚠️ Two lanes, and the unscoped one is NOT "everything".
      //
      // A goal's work belongs in that goal's thread. Without the isNull below, every step of
      // every run also landed in the ordinary Assistant, so an owner who opened the
      // Assistant to ask an unrelated question found it mid-run on a goal, talking to
      // itself. The goal view asks for its own missionId; the Assistant asks for the
      // conversation that is not attached to any goal.
      and(
        opts?.missionId !== undefined
          ? and(eq(dashboardFeed.businessId, businessId), eq(dashboardFeed.missionId, opts.missionId))
          : and(eq(dashboardFeed.businessId, businessId), isNull(dashboardFeed.missionId)),
        // One conversation when asked (0: the one every account had before threads);
        // unasked, every conversation, exactly as before threads.
        opts?.threadId === undefined ? undefined
          : opts.threadId === 0 ? isNull(dashboardFeed.threadId) : eq(dashboardFeed.threadId, opts.threadId),
      ),
    );
  const items = limit ? await base.orderBy(desc(dashboardFeed.id)).limit(limit) : await base;
  // Tie-break on id, or the feed shows the answer above the question.
  //
  // A turn inserts the owner's message and its result cards within the same transaction
  // window, and `defaultNow()` is transaction time, so several rows genuinely share a
  // createdAt to the microsecond. Sorting on that alone left their order to whatever the
  // query returned, and the reply routinely rendered above the prompt that caused it.
  // `id` is monotonic per insert, so it is the real sequence.
  const sorted = items.sort((a, b) => {
    const t = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    return t !== 0 ? t : b.id - a.id;
  });
  return hydratePendingPreviews(businessId, sorted);
}

/**
 * A reply's handle for a post whose picture was still being drawn when the reply was
 * written, filled from the post row at read time.
 *
 * The write-back when the picture lands (patchFeedPreviewImage) is the normal path. This
 * is the floor under it: on the live account the write-back found no row and the reply
 * said "still drawing the picture" for good about a picture that existed (bug 27). A
 * handle can no longer disagree with the post it points at. Persisted once, in the
 * background, so the next read does not look again.
 */
async function hydratePendingPreviews<T extends { id: number; metadata: unknown }>(businessId: number, rows: T[]): Promise<T[]> {
  const pending = new Map<number, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const meta = row.metadata as { previews?: Array<Record<string, unknown>> } | null;
    if (!meta || !Array.isArray(meta.previews)) continue;
    for (const pv of meta.previews) {
      if (!pv || pv.kind !== "social_post" || !pv.imagePending) continue;
      const id = Number(pv.id);
      if (!Number.isFinite(id)) continue;
      const list = pending.get(id) ?? [];
      list.push(pv);
      pending.set(id, list);
    }
  }
  if (!pending.size) return rows;
  const { SOCIAL_POST } = await import("./entities/horizontal/socialPost");
  const { rowsOf } = await import("./entities/store");
  // The feed's posts, this business's, through the post's store.
  const posts = await rowsOf<typeof socialPosts.$inferSelect>(SOCIAL_POST, businessId, {}, { where: [inList(socialPosts.id, Array.from(pending.keys()))] })
    .catch((e) => optionalRead("finished post pictures for the feed", e));
  // Not read: the previews stay marked as still making their picture, never shown as having none.
  if (!posts) return rows;
  for (const p of posts) {
    if (p.imagePending) continue;
    for (const pv of pending.get(p.id) ?? []) {
      pv.imageUrl = p.imageUrl ?? null;
      pv.imagePending = false;
    }
    void patchFeedPreviewImage(p.businessId, "social_post", p.id, p.imageUrl ?? null).catch((e) => backgroundWriteFailed("feed preview picture", e));
  }
  return rows;
}

/**
 * A goal's lane, projected into chat-history shape (oldest first) for the LLM context of
 * a goal turn. §2.5 of the goals spec: a goal reasons over its OWN turns, never the raw
 * last-10 of the whole Assistant, one interleaved unrelated message must not steer it.
 */
/**
 * The Activity Log read: what the crew DID in a range, newest first.
 *
 * `user_message` rows are excluded in SQL, the log answers "what did my crew do",
 * and the owner's own messages are not crew work. All filters run in SQL so the
 * LIMIT keeps the right rows. Same tie-break rule as getFeedByBusinessId: rows
 * inserted in one transaction window share a createdAt to the microsecond
 * (defaultNow() is transaction time), so `id`, monotonic per insert, is the real
 * sequence; here both live in ORDER BY because a LIMIT applied on createdAt alone
 * could cut a same-timestamp group in arbitrary order.
 */
export async function getActivityByBusinessId(
  businessId: number,
  opts?: { from?: Date; to?: Date; agentType?: string; missionId?: number; limit?: number },
) {
  const db = await getDb();
  if (!db) return [];
  // An unknown agentType can match no rows, and comparing an arbitrary string against
  // the pg enum throws at the database, answer the honest empty set instead of a 500.
  // parse-only: checks a typed enum value
  if (opts?.agentType && !(feedAgentTypeEnum.enumValues as readonly string[]).includes(opts.agentType)) {
    return [];
  }
  const conds = [
    eq(dashboardFeed.businessId, businessId),
    ne(dashboardFeed.feedType, "user_message"),
  ];
  if (opts?.from) conds.push(gte(dashboardFeed.createdAt, opts.from));
  if (opts?.to) conds.push(lte(dashboardFeed.createdAt, opts.to));
  if (opts?.agentType) {
    conds.push(eq(dashboardFeed.agentType, opts.agentType as (typeof feedAgentTypeEnum.enumValues)[number]));
  }
  if (opts?.missionId !== undefined) conds.push(eq(dashboardFeed.missionId, opts.missionId));
  return db
    .select()
    .from(dashboardFeed)
    .where(and(...conds))
    .orderBy(desc(dashboardFeed.createdAt), desc(dashboardFeed.id))
    .limit(opts?.limit && opts.limit > 0 ? opts.limit : Number.MAX_SAFE_INTEGER); // every entry unless a count is asked for
}

export async function markFeedItemRead(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(dashboardFeed).set({ isRead: true }).where(eq(dashboardFeed.id, id));
}

export async function markAllFeedItemsRead(businessId: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(dashboardFeed).set({ isRead: true }).where(
    and(eq(dashboardFeed.businessId, businessId), eq(dashboardFeed.isRead, false)),
  );
}

// ─── Chat Messages ────────────────────────────────────────────────────────────

export async function insertChatMessage(data: InsertChatMessage) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Written into the conversation the turn belongs to (null: the one that exists today).
  const threadId = data.threadId ?? threadColumn();
  if (data.role === "assistant" && typeof data.content === "string") data = { ...data, content: withoutEmDashes(data.content) };
  // Who typed it, when a person did: the crew's words carry no one.
  const userId = data.userId ?? (data.role === "user" ? loginColumn() : null);
  await db.insert(chatMessages).values({ ...withTurnId(data), threadId, userId });
  // The thread list is ordered by the last word said in each.
  if (threadId !== null) {
    await db.update(chatThreads).set({ lastAt: new Date() } as never)
      .where(and(eq(chatThreads.id, threadId), eq(chatThreads.businessId, data.businessId))).catch((e) => backgroundWriteFailed("conversation last-said time", e));
  }
}

// ─── Threads (PLAN-threads.md) ───────────────────────────────────────────────────
// A thread is created by the first message sent into it, and titled by that message in
// the owner's own words. Thread 0 is the conversation every account had before threads:
// no row, a null threadId on its messages.

/**
 * A CONVERSATION'S TITLE IS HIS WORDS AND THE FILES HE SENT, NEVER OUR NOTE TO THE MODEL (the test lane's Flow 5, 10-14:
 * the sidebar read "What does this brochure say? 📎 Gannet-Row-OM.pdf (file #4) [For you, not the owner: each file he
 * sent..."). Everything from our note's fixed start on is ours (attachedTurn.ts), cut here, on a new title and on one
 * stored before. Nothing of his is read for meaning. Pure.
 */
export function titleOfTurn(text: string): string {
  // The file's id we write beside its name (attachedTurn.ts, "name (file #4)") is ours too: no id on screen (Flow 5, 10-15).
  // parse-only: cuts our own note marker and our own "(file #n)" id from a thread title
  return text.split("[For you, not the owner:")[0].replace(/ \(file #\d+\)/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
}

/** Open a thread for the message that starts it. Returns its id. */
export async function createThread(businessId: number, firstMessage: string): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const title = titleOfTurn(firstMessage) || "New conversation";
  const [row] = await db.insert(chatThreads).values({ businessId, title, userId: loginColumn() } as never).returning({ id: chatThreads.id });
  return row.id;
}

/**
 * Whose conversations the current request may see. Each person on an account
 * has their own list. The account holder also has every conversation from before people could
 * be added (no person on it, and thread 0). Work the crew does on its own sees them all.
 */
function threadsOfLogin() {
  const login = currentLogin();
  if (!login) return { where: undefined, legacy: true };
  const mine = eq(chatThreads.userId, login.userId);
  return login.holder ? { where: or(mine, isNull(chatThreads.userId)), legacy: true } : { where: mine, legacy: false };
}

/**
 * The conversations the current request may read, for a reader that filters rows itself (the
 * feed): their ids and whether thread 0 is among them. Null outside any person's request: all.
 */
export async function visibleThreads(businessId: number): Promise<{ ids: Set<number>; legacy: boolean } | null> {
  if (!currentLogin()) return null;
  const seen = threadsOfLogin();
  const db = await getDb();
  if (!db) return { ids: new Set(), legacy: seen.legacy };
  const rows = await db.select({ id: chatThreads.id }).from(chatThreads).where(and(eq(chatThreads.businessId, businessId), seen.where));
  return { ids: new Set(rows.map((r) => r.id)), legacy: seen.legacy };
}


/** Thread 0 belongs to its business's holder; any other id only to the business, and the person, that opened it. */
export async function threadBelongsTo(businessId: number, threadId: number): Promise<boolean> {
  const seen = threadsOfLogin();
  if (threadId === 0) return seen.legacy;
  const db = await getDb();
  if (!db) return false;
  const [row] = await db.select({ id: chatThreads.id }).from(chatThreads)
    .where(and(eq(chatThreads.id, threadId), eq(chatThreads.businessId, businessId), seen.where)).limit(1);
  return !!row;
}

/**
 * Every conversation this business has, newest first: { id, title, lastAt, count }.
 * Thread 0 is listed when it holds messages, titled by the owner's first message in it.
 */
/**
 * SEARCH HIS PAST CHATS: the conversations where the words were said, newest
 * first, each with the line they were said in. Only the conversations this request may read
 * (each person's chats are their own). The words are matched as they are typed, case aside.
 */
export async function searchThreads(businessId: number, q: string, limit?: number): Promise<Array<{ threadId: number; title: string; line: string; role: string; at: Date }>> {
  const db = await getDb();
  // parse-only: collapses whitespace in the words he asked to search for
  const words = q.replace(/\s+/g, " ").trim();
  if (!db || words.length < 2) return [];
  const seen = await visibleThreads(businessId);
  // parse-only: escapes SQL LIKE wildcards
  const like = `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await db.select({ threadId: chatMessages.threadId, content: chatMessages.content, role: chatMessages.role, at: chatMessages.createdAt })
    .from(chatMessages)
    .where(and(eq(chatMessages.businessId, businessId), sqlRaw`${chatMessages.content} ilike ${like}`))
    .orderBy(desc(chatMessages.createdAt));
  const threads = await listThreads(businessId);
  const titleOf = new Map(threads.map((t) => [t.id, t.title] as const));
  const out: Array<{ threadId: number; title: string; line: string; role: string; at: Date }> = [];
  const once = new Set<number>();
  for (const r of rows) {
    const id = r.threadId ?? 0; // rule4-ok: a message with no thread is the legacy thread, numbered 0 by convention
    if (once.has(id) || !titleOf.has(id)) continue;
    if (seen && !(id === 0 ? seen.legacy : seen.ids.has(id))) continue;
    once.add(id);
    // The line it was said in: the words with a little either side.
    // parse-only: collapses whitespace in a found line for display
    const text = String(r.content ?? "").replace(/\s+/g, " ");
    const at = text.toLowerCase().indexOf(words.toLowerCase());
    const from = Math.max(0, at - 60);
    const line = `${from > 0 ? "…" : ""}${text.slice(from, at + words.length + 80).trim()}${at + words.length + 80 < text.length ? "…" : ""}`;
    out.push({ threadId: id, title: titleOf.get(id)!, line, role: String(r.role), at: new Date(r.at as never) });
    if (limit && out.length >= limit) break;
  }
  return out;
}

export async function listThreads(businessId: number): Promise<Array<{ id: number; title: string; lastAt: Date; count: number }>> {
  const db = await getDb();
  if (!db) return [];
  const seen = threadsOfLogin();
  const [threads, counts] = await Promise.all([
    db.select().from(chatThreads).where(and(eq(chatThreads.businessId, businessId), seen.where)),
    db.select({ threadId: chatMessages.threadId, n: sqlRaw<number>`count(*)::int`, last: sqlRaw<string>`max(${chatMessages.createdAt})` })
      .from(chatMessages).where(eq(chatMessages.businessId, businessId)).groupBy(chatMessages.threadId),
  ]);
  const countOf = new Map(counts.map((c) => [c.threadId ?? 0, c] as const)); // rule4-ok: SQL count grouped by thread; null thread is the legacy thread 0
  const out = threads.map((t) => ({ id: t.id, title: titleOfTurn(t.title) || "New conversation", lastAt: new Date(t.lastAt as never), count: Number(countOf.get(t.id)?.n ?? 0) })); // rule4-ok: a thread with no messages has a computed count of zero
  const legacy = seen.legacy ? countOf.get(0) : undefined;
  if (legacy && Number(legacy.n) > 0) {
    const [first] = await db.select({ content: chatMessages.content }).from(chatMessages)
      .where(and(eq(chatMessages.businessId, businessId), isNull(chatMessages.threadId), eq(chatMessages.role, "user")))
      .orderBy(chatMessages.createdAt, chatMessages.id).limit(1);
    out.push({
      id: 0,
      title: titleOfTurn(first?.content ?? "") || "Conversation",
      lastAt: new Date(String(legacy.last)),
      count: Number(legacy.n),
    });
  }
  return out.sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
}

/**
 * The thread an owner opening the app lands in: the one with the latest message.
 *
 * A person added to an account has no thread 0: that is the holder's. With
 * none of their own yet, `opening` (the words about to be written) starts their first; with
 * nothing to write it is 0, which reads as an empty conversation for them.
 */
export async function newestThreadId(businessId: number, opening?: string): Promise<number> {
  const all = await listThreads(businessId);
  if (all[0]) return all[0].id;
  if (!threadsOfLogin().legacy && opening?.trim()) return createThread(businessId, opening);
  return 0;
}

/** `limit` null: every message of the conversation (the chat turn's history, the owner, 10-19). */
export async function getChatHistory(businessId: number, limit: number | null = 20) {
  const db = await getDb();
  if (!db) return [];
  // The newest `limit` rows from the database, oldest first. It used to read the whole
  // thread and slice in memory, so every chat turn paid for every message ever sent.
  // Only this conversation's messages: a model reading another thread's turns would answer
  // a question in one conversation from another (PLAN-threads.md, "must scope to it").
  const thread = threadColumn();
  // Thread 0 is the account holder's: a person added to the account reads nothing there.
  if (thread === null && !threadsOfLogin().legacy) return [];
  const newestFirst = db.select().from(chatMessages)
    .where(and(eq(chatMessages.businessId, businessId), thread === null ? isNull(chatMessages.threadId) : eq(chatMessages.threadId, thread)))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id));
  const msgs = limit === null ? await newestFirst : await newestFirst.limit(Math.max(1, limit));
  return msgs.reverse();
}

/**
 * WHICH OF HIS UPLOADS CAME WITH WHICH MESSAGE (t5a, 10-05), newest message first: his messages in
 * this conversation that carried files, each with their ids (metadata.files, written when he sent
 * them). Files from before this was kept, or sent from the Library, are on no message.
 */
export async function getFilesSentWithMessages(businessId: number, limit = 40): Promise<Array<{ messageId: number; at: Date; fileIds: number[] }>> {
  const db = await getDb();
  if (!db) return [];
  const thread = threadColumn();
  if (thread === null && !threadsOfLogin().legacy) return [];
  const rows = await db.select({ id: chatMessages.id, at: chatMessages.createdAt, metadata: chatMessages.metadata }).from(chatMessages)
    .where(and(eq(chatMessages.businessId, businessId), eq(chatMessages.role, "user"), thread === null ? isNull(chatMessages.threadId) : eq(chatMessages.threadId, thread),
      sqlRaw`${chatMessages.metadata} ? 'files'`))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(Math.max(1, limit));
  return rows.map((r) => ({
    messageId: r.id, at: r.at as Date,
    fileIds: (((r.metadata as { files?: unknown } | null)?.files ?? []) as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  })).filter((m) => m.fileIds.length);
}

// ─── Growth Intel ─────────────────────────────────────────────────────────────
// One row per business; each window ("week", "any") keeps when it was made and its country on the row, and its news and
// ideas as rows of their own, written over on each refresh (step 6, 10-19; see drizzle/schema.ts + server/growthIntel.ts).

/** One window of a growth read, as it was kept: its news and ideas in order, when it was made and the country read for it. */
export type GrowthReadWindow = {
  news: Array<{ title: string; whyItMatters: string; sourceUrl: string; publishedAt?: string }>;
  opportunities: Array<{ description: string; sourceUrl: string; tool: string }>;
  generatedAt: string;
  country?: string;
};

/** One window of the business's growth read, from its typed columns and rows; null when it was never made. */
export async function getGrowthReadWindow(businessId: number, window: "week" | "any"): Promise<GrowthReadWindow | null> {
  const { GROWTH_READ, GROWTH_READ_NEWS, GROWTH_READ_IDEA } = await import("./entities/horizontal/readings");
  const { rowsOf } = await import("./entities/store");
  // One growth read per business (its unique key).
  const [row] = await rowsOf<typeof growthIntel.$inferSelect>(GROWTH_READ, businessId);
  const at = row ? (window === "week" ? row.weekGeneratedAt : row.anyGeneratedAt) : null;
  if (!row || !at) return null;
  const country = window === "week" ? row.weekCountry : row.anyCountry;
  // The window's news and ideas still in it (none replaced), in their places.
  const inWindow = { growthIntelId: [row.id], window: [window], notStated: ["replacedAt"] };
  const news = (await rowsOf<typeof growthReadNews.$inferSelect>(GROWTH_READ_NEWS, businessId, inWindow)).sort((a, b) => a.position - b.position);
  const ideas = (await rowsOf<typeof growthReadIdeas.$inferSelect>(GROWTH_READ_IDEA, businessId, inWindow)).sort((a, b) => a.position - b.position);
  return {
    news: news.map((n) => ({ title: n.title, whyItMatters: n.whyItMatters, sourceUrl: n.sourceUrl, ...(n.publishedAt ? { publishedAt: n.publishedAt.toISOString() } : {}) })),
    opportunities: ideas.map((i) => ({ description: i.description, sourceUrl: i.sourceUrl, tool: i.tool })),
    generatedAt: at.toISOString(),
    ...(country ? { country } : {}),
  };
}

/**
 * ONE WINDOW'S READ KEPT, THE OTHER LEFT AS IT IS: when it was made and its country on the row, its news and ideas written
 * over their places in one transaction, and any place past the new read's end marked replaced (kept, never deleted: rule 5).
 * The other window's columns and rows are never touched, so a week and an any refresh at once cannot clobber each other.
 */
export async function keepGrowthReadWindow(businessId: number, window: "week" | "any", snap: GrowthReadWindow): Promise<void> {
  const now = new Date();
  await inOneTransaction(businessId, async () => {
    const db = await getDb();
    if (!db) return;
    const own = window === "week"
      ? { weekGeneratedAt: new Date(snap.generatedAt), weekCountry: snap.country ?? null }
      : { anyGeneratedAt: new Date(snap.generatedAt), anyCountry: snap.country ?? null };
    const [row] = await db.insert(growthIntel).values({ businessId, generatedAt: now, ...own })
      .onConflictDoUpdate({ target: growthIntel.businessId, set: { generatedAt: now, ...own } })
      .returning({ id: growthIntel.id });
    for (let position = 0; position < snap.news.length; position++) {
      const n = snap.news[position];
      const at = n.publishedAt ? new Date(n.publishedAt) : null;
      // A source's date that is no date is said, and the item kept with none (its source and words are what it is).
      if (at && Number.isNaN(at.getTime())) console.warn(`[growthIntel] biz=${businessId}: "${n.publishedAt}" from ${n.sourceUrl} is no date; kept with none`);
      const v = { title: n.title, whyItMatters: n.whyItMatters, sourceUrl: n.sourceUrl, publishedAt: at && !Number.isNaN(at.getTime()) ? at : null, replacedAt: null };
      await db.insert(growthReadNews).values({ businessId, growthIntelId: row!.id, window, position, ...v })
        .onConflictDoUpdate({ target: [growthReadNews.growthIntelId, growthReadNews.window, growthReadNews.position], set: v });
    }
    await db.update(growthReadNews).set({ replacedAt: now })
      .where(and(eq(growthReadNews.growthIntelId, row!.id), eq(growthReadNews.window, window), gte(growthReadNews.position, snap.news.length), isNull(growthReadNews.replacedAt)));
    for (let position = 0; position < snap.opportunities.length; position++) {
      const o = snap.opportunities[position];
      const v = { description: o.description, sourceUrl: o.sourceUrl, tool: o.tool, replacedAt: null };
      await db.insert(growthReadIdeas).values({ businessId, growthIntelId: row!.id, window, position, ...v })
        .onConflictDoUpdate({ target: [growthReadIdeas.growthIntelId, growthReadIdeas.window, growthReadIdeas.position], set: v });
    }
    await db.update(growthReadIdeas).set({ replacedAt: now })
      .where(and(eq(growthReadIdeas.growthIntelId, row!.id), eq(growthReadIdeas.window, window), gte(growthReadIdeas.position, snap.opportunities.length), isNull(growthReadIdeas.replacedAt)));
  });
}

// ─── Reviews ──────────────────────────────────────────────────────────────────
// Written only through their stores (server/entities/horizontal/reviewStores.ts, G3.9); these are the reads.

/**
 * A business's reviews WRITTEN BY CUSTOMERS: every count, average, report, public page and drafting path reads these. A
 * review made to show how the page works (isSample) is left out here by its typed column (G3.9, 10-17).
 */
export async function getReviewsByBusinessId(businessId: number) {
  const { REVIEW } = await import("./entities/horizontal/reviews");
  const { rowsOf } = await import("./entities/store");
  return rowsOf<typeof reviews.$inferSelect>(REVIEW, businessId, { sample: false });
}

/** Every review on file, samples with them (each says which): the Reputation page's list, where a sample shows its badge. */
export async function getReviewsWithSamples(businessId: number) {
  const { REVIEW } = await import("./entities/horizontal/reviews");
  const { rowsOf } = await import("./entities/store");
  return rowsOf<typeof reviews.$inferSelect>(REVIEW, businessId);
}

// ─── Review Responses ─────────────────────────────────────────────────────────

export async function getReviewResponsesByBusinessId(businessId: number) {
  const { REVIEW_REPLY } = await import("./entities/horizontal/reviews");
  const { rowsOf } = await import("./entities/store");
  return rowsOf<typeof reviewResponses.$inferSelect>(REVIEW_REPLY, businessId);
}

// ─── Campaigns ────────────────────────────────────────────────────────────────
// Every write of a campaign is its store's (entities/horizontal/campaign.ts; the doors in campaigns.ts, the send in
// campaignSend.ts). A campaign he took away is marked withdrawn, never deleted, and every list leaves it out.

export async function getCampaignsByBusinessId(businessId: number) {
  const { CAMPAIGN, CAMPAIGN_STATUSES } = await import("./entities/horizontal/campaign");
  const { rowsOf } = await import("./entities/store");
  // Every status but withdrawn (taken away by him, never deleted).
  const rows = await rowsOf<typeof campaigns.$inferSelect>(CAMPAIGN, businessId, { status: CAMPAIGN_STATUSES.filter((s) => s !== "withdrawn") });
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id);
}

// ─── Leads ────────────────────────────────────────────────────────────────────

/** A lead made through the enquiry's own store (2.10 B, website): its facts checked and logged; a fact given as none is left out. */
export async function insertLead(data: InsertLead) {
  const { ENQUIRY } = await import("./entities/horizontal/enquiries");
  const { madeRow, storeOf } = await import("./entities/store");
  const { businessId, ...values } = data;
  madeRow(storeOf(ENQUIRY), await storeOf(ENQUIRY).add(businessId, values));
}

/** Correct a lead's details in place (Sam: "sorry, wrong email"), through its store, scoped by business; a none given is cleared. */
export async function updateLead(businessId: number, id: number, data: Partial<Pick<InsertLead, "name" | "email" | "phone" | "message">>) {
  const { ENQUIRY } = await import("./entities/horizontal/enquiries");
  const { storeOf, wrote } = await import("./entities/store");
  const { nullsStated } = await import("./entities/stated");
  wrote(await storeOf(ENQUIRY).write(businessId, id, data, { clear: nullsStated(data) }));
}

export async function getLeadsByBusinessId(businessId: number) {
  const { ENQUIRY } = await import("./entities/horizontal/enquiries");
  const { rowsOf } = await import("./entities/store");
  return rowsOf<typeof leads.$inferSelect>(ENQUIRY, businessId);
}

/** Form responses captured by one microsite, newest first (owner-facing). */
export async function getLeadsByMicrosite(businessId: number, micrositeId: number) {
  const all = await getLeadsByBusinessId(businessId);
  return all
    .filter((l) => l.micrositeId === micrositeId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// ─── Feed search (mobile Chat's search box) ────────────────────────────────────

export async function searchFeedItems(businessId: number, q: string, limit?: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(dashboardFeed)
    .where(and(eq(dashboardFeed.businessId, businessId), ilike(dashboardFeed.content, `%${q}%`)))
    .orderBy(desc(dashboardFeed.createdAt))
    .limit(limit ?? Number.MAX_SAFE_INTEGER);
}

// ─── Sending domains (mail that leaves as the business) ──────────────────────

export async function upsertSendingDomain(data: import("../drizzle/schema").InsertSendingDomain) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.insert(sendingDomains).values(data)
    .onConflictDoUpdate({
      target: [sendingDomains.businessId, sendingDomains.domain],
      set: {
        providerId: data.providerId, status: data.status, records: data.records,
        fromEmail: data.fromEmail, fromName: data.fromName,
        lastCheckedAt: data.lastCheckedAt, verifiedAt: data.verifiedAt,
      },
    })
    .returning();
  return row;
}

/** The one domain a business sends from (most recent wins if several exist). */
/** Domains still waiting on DNS, for the scheduler's automatic check. */
export async function getPendingSendingDomains() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(sendingDomains).where(eq(sendingDomains.status, "pending"));
}

export async function getSendingDomainForBusiness(businessId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(sendingDomains)
    .where(eq(sendingDomains.businessId, businessId))
    .orderBy(desc(sendingDomains.id));
  return rows.find((r) => r.status === "verified") ?? rows[0] ?? null;
}

export async function deleteSendingDomain(id: number, businessId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(sendingDomains).where(and(eq(sendingDomains.id, id), eq(sendingDomains.businessId, businessId)));
}

// ─── Deliverables (the documents a business hands a client) ───────────────────

export async function insertDeliverable(data: import("../drizzle/schema").InsertDeliverable) {
  // THE RECORDS IT WAS MADE FROM, IN THEIR OWN COLUMNS (step 6, 10-19): the deal, the building, the search, the tenancy,
  // the form and the upload are each the writer's to pass as its column; nothing here works one out. A trade's own values
  // of the document are written beside it by that trade (verticals/realestate/documentValues.ts fileDocument).
  // Through its store (G3.15, entities/horizontal/document.ts), its line on the record of changes with it.
  refuseOldInputs(data);
  const { DOCUMENT_STORE } = await import("./entities/horizontal/document");
  const { madeRow } = await import("./entities/store");
  const { businessId, ...rest } = data;
  // WHAT IT IS ABOUT: the trade fills the deal, client search and building the passed ones tie it to; it changes
  // nothing that was passed. A business with no trade passes them as given.
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  const mod = moduleById(await moduleForBusiness(businessId));
  const linked = mod?.documentRecords ? await mod.documentRecords(businessId, { dealId: rest.dealId ?? null, searchId: rest.searchId ?? null, propertyId: rest.propertyId ?? null, listingId: rest.listingId ?? null, contactId: rest.contactId ?? null }) : {};
  const filled = Object.fromEntries(Object.entries(linked).filter(([k, v]) => v != null && (rest as Record<string, unknown>)[k] == null));
  return madeRow<import("../drizzle/schema").Deliverable>(DOCUMENT_STORE, await DOCUMENT_STORE.add(businessId, { ...rest, ...(typeof rest.title === "string" ? { title: documentTitle(rest.title) } : {}), ...filled, createdBy: data.createdBy ?? loginColumn() }));
}

export async function getDeliverablesByBusinessId(businessId: number) {
  // Through the document's contract (its named view DOCUMENT_ROWS: every column but the old JSON, newest first). A failed
  // read throws, never "none" (G8).
  const { DOCUMENT_ROWS } = await import("./entities/horizontal/document");
  const rows = await DOCUMENT_ROWS.rows(businessId);
  // A document can be OPENED exactly two ways: rendered from its `sections`, or handed
  // over from a stored file (its `fileKey` column). A row that claims "ready" with neither
  // put live share and PDF buttons over a public route that 404s, the list said yes,
  // the link said no, and the owner sent a client a dead URL. Report such a row as the
  // draft it still is (a status every client already renders, with no dead buttons)
  // rather than let "ready" mean "unopenable". Kind-agnostic on purpose: which kinds
  // serve from a file is each module's business, but "servable from nothing" is not.
  // Titles made before Bug 81 carry an em dash ("Survey — Main St"); read without it.
  return rows.map((row) => {
    const d = { ...row, title: documentTitle(row.title ?? "") };
    if (d.status !== "ready" || d.sections) return d;
    const hasFile = typeof d.fileKey === "string" && d.fileKey.length > 0;
    return hasFile ? d : { ...d, status: "draft" };
  });
}

/** Public read by share slug, the link a broker emails a client. */
export async function getDeliverableBySlug(slug: string) {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.select(DOCUMENT_COLUMNS).from(deliverables).where(eq(deliverables.slug, slug)).limit(1);
  return row ?? null;
}

/**
 * A DOCUMENT'S COLUMNS, ITS OLD JSON LEFT OUT (step 6, 10-19): every value it was made from is a typed column or row of its
 * own; the JSON column ("inputs", the schema's `oldInputs`) is kept as it is and never read.
 */
export const DOCUMENT_COLUMNS = (() => {
  const { oldInputs: _old, ...columns } = getTableColumns(deliverables);
  return columns;
})();

/**
 * THE OLD JSON IS NEVER WRITTEN (step 6, 10-19): a value handed under `inputs` would be dropped by the table, which has no
 * such column now, and lost without a word. Thrown, so the write fails whole and is said; every value has its typed home.
 */
function refuseOldInputs(data: object): void {
  if ("inputs" in data) throw new Error("a document's values are written to their typed columns (documentValues.ts), never as inputs");
}

/** A document's own door (made, sent, filed, replaced, withdrawn): through its store, as its domain's write. False: not on file. */
export async function updateDeliverable(businessId: number, id: number, data: Partial<import("../drizzle/schema").InsertDeliverable>, opts: { op?: string; said?: string } = {}): Promise<boolean> {
  refuseOldInputs(data);
  const { DOCUMENT_STORE } = await import("./entities/horizontal/document");
  const { wrote } = await import("./entities/store");
  return wrote(await DOCUMENT_STORE.write(businessId, id, data, { domain: true, clear: nullsStated(data), ...opts }));
}

/**
 * Write over a document only while it still has the status it was read with. True when it was
 * written. A page read as private and published a moment later must not be written over as if
 * it were still private (found by review, 10-01): the caller makes a new one instead.
 */
export async function updateDeliverableIfStatus(id: number, businessId: number, status: string, data: Partial<import("../drizzle/schema").InsertDeliverable>): Promise<boolean> {
  refuseOldInputs(data);
  const { DOCUMENT_STORE } = await import("./entities/horizontal/document");
  const { RefusedWrite } = await import("./entities/store");
  // Checked under the record's own lock by its store (StoreCtx.onlyIf): written only while it still stands so.
  const w = await DOCUMENT_STORE.write(businessId, id, data, { domain: true, clear: nullsStated(data), onlyIf: (p) => (p.facts.status === status ? null : "it has moved since it was read") });
  if (w.ok) return true;
  if (w.missing || w.unmet) return false;
  throw new RefusedWrite(w.refused);
}

// ─── Channel signals (Brain B3, server/signals.ts) ───────────────────────────

export async function upsertChannelSignals(
  businessId: number,
  rows: Array<{ channel: string; metric: string; value: number; day: string }>,
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  for (const r of rows) {
    // The day in its typed column (dayOn, a date; step 6, 10-19), one reading per business, channel, measure and day.
    await db.insert(channelSignals)
      .values({ businessId, channel: r.channel, metric: r.metric, value: r.value, dayOn: r.day })
      .onConflictDoUpdate({
        target: [channelSignals.businessId, channelSignals.channel, channelSignals.metric, channelSignals.dayOn],
        set: { value: r.value },
      });
  }
}

/** The readings since a day (YYYY-MM-DD), each with its day as YYYY-MM-DD from the typed column, as every reader takes it. */
export async function getChannelSignalsSince(businessId: number, sinceDay: string) {
  const { CHANNEL_READING } = await import("./entities/horizontal/readings");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof channelSignals.$inferSelect>(CHANNEL_READING, businessId, { dayMin: sinceDay });
  return rows.map((r) => ({ id: r.id, businessId: r.businessId, channel: r.channel, metric: r.metric, value: r.value, createdAt: r.createdAt, day: r.dayOn! }));
}

// ─── Media assets (Brain B2, server/assetLibrary.ts) ─────────────────────────

/** A picture landed: made through its store (G3.15, entities/horizontal/media.ts), its line on the record of changes with it. */
export async function insertMediaAsset(data: import("../drizzle/schema").InsertMediaAsset) {
  const { MEDIA_STORE } = await import("./entities/horizontal/media");
  const { madeRow } = await import("./entities/store");
  const { businessId, ...rest } = data;
  return madeRow<import("../drizzle/schema").MediaAsset>(MEDIA_STORE, await MEDIA_STORE.add(businessId, rest));
}

export async function getMediaAssetsByBusinessId(businessId: number) {
  const { MEDIA } = await import("./entities/horizontal/media");
  const { rowsOf } = await import("./entities/store");
  return rowsOf<typeof mediaAssets.$inferSelect>(MEDIA, businessId);
}

export async function getPendingMediaAssets(limit: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(mediaAssets)
    .where(and(eq(mediaAssets.status, "pending"), isNull(mediaAssets.removedAt)))
    .orderBy(mediaAssets.id)
    .limit(limit);
}

/** A picture's reading or its own state moved (the extraction worker, his yes to a visitor's video): through its store, as its own door's write. */
export async function updateMediaAsset(businessId: number, id: number, data: Partial<import("../drizzle/schema").InsertMediaAsset>): Promise<boolean> {
  const { MEDIA_STORE } = await import("./entities/horizontal/media");
  const { wrote } = await import("./entities/store");
  return wrote(await MEDIA_STORE.write(businessId, id, data, { domain: true, clear: nullsStated(data) }));
}

/** Taken off on his word: marked through its store, never deleted; every read leaves it out. */
export async function deleteMediaAsset(id: number, businessId: number): Promise<boolean> {
  const { MEDIA_STORE } = await import("./entities/horizontal/media");
  const { wrote } = await import("./entities/store");
  return wrote(await MEDIA_STORE.remove(businessId, id));
}

export async function insertContactEvent(data: import("../drizzle/schema").InsertContactEvent) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(contactEvents).values(data);
}

export async function getContactEventsByBusinessId(businessId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(contactEvents).where(eq(contactEvents.businessId, businessId));
}

// ─── Campaign sends (per-recipient email tracking) ────────────────────────────
/** Record one recipient's send. Best-effort: tracking must never fail a real send. */
export async function insertCampaignSend(data: InsertCampaignSend) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.insert(campaignSends).values(data).returning();
  return rows[0];
}

export async function getCampaignSendsByBusinessId(businessId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(campaignSends).where(eq(campaignSends.businessId, businessId));
}

export async function getCampaignSendsByCampaignId(campaignId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(campaignSends).where(eq(campaignSends.campaignId, campaignId));
}

/** Look up the send a Resend webhook event belongs to. */
export async function getCampaignSendByMessageId(messageId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(campaignSends).where(eq(campaignSends.messageId, messageId)).limit(1);
  return rows[0] ?? undefined;
}

/** Apply an engagement event. Idempotent on the TIMESTAMP (first event wins) while the
 *  counter still increments, so Resend retries can't fake "opened at" but repeat opens
 *  are still visible. */
export async function recordCampaignSendEngagement(
  id: number,
  kind: "opened" | "clicked" | "bounced" | "complained",
  at: Date,
  current: { openedAt?: Date | null; clickedAt?: Date | null; openCount?: number; clickCount?: number },
) {
  const db = await getDb();
  if (!db) return;
  const patch: Record<string, unknown> = {};
  if (kind === "opened") {
    if (!current.openedAt) patch.openedAt = at;
    patch.openCount = (current.openCount ?? 0) + 1;
  } else if (kind === "clicked") {
    if (!current.clickedAt) patch.clickedAt = at;
    patch.clickCount = (current.clickCount ?? 0) + 1;
    // A click implies an open even when the pixel was blocked (common in Gmail/Apple Mail).
    if (!current.openedAt) patch.openedAt = at;
  } else if (kind === "bounced") {
    patch.bouncedAt = at;
    patch.status = "failed";
  } else {
    patch.complainedAt = at;
  }
  await db.update(campaignSends).set(patch).where(eq(campaignSends.id, id));
}

// ─── Offers: their one door is server/offers.ts, through the offer's store (G3.14c) ───────────────────────────────

// ─── Feedback (review wall + private suggestions) ─────────────────────────────
export async function insertFeedback(data: InsertFeedback) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.insert(feedback).values(data).returning();
  return rows[0];
}

export async function getPublicFeedback(businessId: number, limit?: number) {
  const { FEEDBACK } = await import("./entities/horizontal/loyaltyRecords");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof feedback.$inferSelect>(FEEDBACK, businessId, { isPublic: true });
  rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return limit == null ? rows : rows.slice(0, limit);
}

/**
 * Increment the "helpful" counter on a review or a feedback item. A review's goes through its store (G3.9): the business is
 * the review's own, and the count is the row's bookkeeping, never a fact of the review.
 */
export async function markHelpful(kind: "review" | "feedback", id: number) {
  const db = await getDb();
  if (!db) return { count: 0 };
  if (kind === "review") {
    const [own] = await db.select({ businessId: reviews.businessId }).from(reviews).where(eq(reviews.id, id)).limit(1);
    if (!own) return { count: 0 };
    const { REVIEW_STORE } = await import("./entities/horizontal/reviewStores");
    const w = await REVIEW_STORE.write(own.businessId, id, { helpfulCount: sqlRaw`${reviews.helpfulCount} + 1` });
    return { count: w.ok ? Number(w.row?.helpfulCount ?? 0) : 0 }; // rule4-ok: the counter this function just incremented, not a fact
  }
  const [r] = await db.update(feedback).set({ helpfulCount: sqlRaw`${feedback.helpfulCount} + 1` }).where(eq(feedback.id, id)).returning({ c: feedback.helpfulCount });
  return { count: r?.c ?? 0 };
}

// ─── Auto (vehicles + service history) ────────────────────────────────────────
/** A vehicle added: through its store (G3.15, entities/horizontal/vehicle.ts), with its line on the record of changes. */
export async function createVehicle(data: InsertVehicle) {
  const { VEHICLE_STORE } = await import("./entities/horizontal/vehicle");
  const { madeRow } = await import("./entities/store");
  const { businessId, ...rest } = data;
  return madeRow<import("../drizzle/schema").Vehicle>(VEHICLE_STORE, await VEHICLE_STORE.add(businessId, rest));
}
export async function getVehiclesByBusinessId(businessId: number) {
  const { VEHICLE } = await import("./entities/horizontal/vehicle");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof vehicles.$inferSelect>(VEHICLE, businessId);
  return rows.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}
/** One vehicle of the business by its #id, none taken off; undefined when it has none by that id. */
export async function getVehicleById(businessId: number, id: number) {
  const { VEHICLE } = await import("./entities/horizontal/vehicle");
  const { rowOf } = await import("./entities/store");
  return (await rowOf<typeof vehicles.$inferSelect>(VEHICLE, businessId, id)) ?? undefined;
}
export async function updateVehicle(businessId: number, id: number, data: Partial<InsertVehicle>): Promise<boolean> {
  const { VEHICLE_STORE } = await import("./entities/horizontal/vehicle");
  const { wrote } = await import("./entities/store");
  return wrote(await VEHICLE_STORE.write(businessId, id, data, { clear: nullsStated(data) }));
}
/** Taken off on his word: marked through its store, never deleted; every read leaves it out. */
export async function deleteVehicle(businessId: number, id: number): Promise<boolean> {
  const { VEHICLE_STORE } = await import("./entities/horizontal/vehicle");
  const { wrote } = await import("./entities/store");
  return wrote(await VEHICLE_STORE.remove(businessId, id));
}
export async function getVehicleServices(businessId: number, vehicleId: number) {
  const { VEHICLE_SERVICE } = await import("./entities/horizontal/shopCare");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof vehicleServices.$inferSelect>(VEHICLE_SERVICE, businessId, { vehicleId: [vehicleId] });
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
export async function getDeclinedServicesByBusiness(businessId: number) {
  const { VEHICLE_SERVICE } = await import("./entities/horizontal/shopCare");
  const { rowsOf } = await import("./entities/store");
  return rowsOf<typeof vehicleServices.$inferSelect>(VEHICLE_SERVICE, businessId, { status: ["declined"] });
}
/** A shop-care contract by its name (entities/horizontal/shopCare.ts). */
async function shopCareContract(name: "vehicle_service" | "inspection" | "inspection_item") {
  const m = await import("./entities/horizontal/shopCare");
  return name === "vehicle_service" ? m.VEHICLE_SERVICE : name === "inspection" ? m.INSPECTION : m.INSPECTION_ITEM;
}
/**
 * A SHOP-CARE ROW MADE THROUGH ITS OWN STORE (2.10 part B, contacts: vehicle_service, inspection, inspection_item): the row's facts checked
 * and logged as its contract takes them, its other columns kept beside (factsOfColumns), and the row as stored returned. A refusal throws.
 */
async function madeThroughStore<T>(name: "vehicle_service" | "inspection" | "inspection_item", data: Record<string, unknown>): Promise<T> {
  const { storeOf, factsOfColumns, rowsOf } = await import("./entities/store");
  const c = await shopCareContract(name);
  const st = storeOf(c);
  const { businessId, ...values } = data as { businessId: number } & Record<string, unknown>;
  const { facts, columns } = factsOfColumns(c, values);
  // A new row takes no none: a fact passed as null is not stated (the raw insert wrote it as null; the column's own none is the same).
  const w = await st.create(businessId, Object.fromEntries(Object.entries(facts).filter(([, v]) => v != null)), { columns });
  if (!w.ok) throw new Error(w.refused);
  const [row] = await rowsOf<T>(c, businessId, {}, { where: [eq(c.idColumn as never, w.id)] });
  return row;
}
/** A shop-care row written through its own store, by its business (2.10 B): facts checked and logged, other columns beside. */
async function writtenThroughStore(name: "inspection" | "inspection_item", businessId: number, id: number, data: Record<string, unknown>): Promise<void> {
  const { storeOf } = await import("./entities/store");
  const w = await storeOf(await shopCareContract(name)).write(businessId, id, data);
  if (!w.ok) throw new Error(w.refused);
}
export async function insertVehicleService(data: InsertVehicleService) {
  return madeThroughStore<typeof vehicleServices.$inferSelect>("vehicle_service", data as Record<string, unknown>);
}

// ─── Digital Vehicle Inspections ──────────────────────────────────────────────
export async function createInspection(data: InsertInspection) {
  return madeThroughStore<typeof inspections.$inferSelect>("inspection", data as Record<string, unknown>);
}
export async function getInspectionsByBusinessId(businessId: number) {
  const { INSPECTION } = await import("./entities/horizontal/shopCare");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof inspections.$inferSelect>(INSPECTION, businessId);
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
/** PUBLIC, BY ITS SHARE LINK (the customer's report page): the token is the key and names its business, so it is read as it is. */
export async function getInspectionByToken(token: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(inspections).where(eq(inspections.shareToken, token)).limit(1);
  return rows[0];
}
export async function updateInspection(businessId: number, id: number, data: Partial<InsertInspection>) {
  await writtenThroughStore("inspection", businessId, id, data as Record<string, unknown>);
}
export async function addInspectionItem(data: InsertInspectionItem) {
  return madeThroughStore<typeof inspectionItems.$inferSelect>("inspection_item", data as Record<string, unknown>);
}
export async function getInspectionItems(businessId: number, inspectionId: number) {
  const { INSPECTION_ITEM } = await import("./entities/horizontal/shopCare");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof inspectionItems.$inferSelect>(INSPECTION_ITEM, businessId, { inspectionId: [inspectionId] });
  return rows.sort((a, b) => a.sortOrder - b.sortOrder);
}
export async function updateInspectionItem(businessId: number, id: number, data: Partial<InsertInspectionItem>) {
  await writtenThroughStore("inspection_item", businessId, id, data as Record<string, unknown>);
}
/** One inspection item of this business, by its #id, through its contract (2.10 B). */
export async function getInspectionItemById(businessId: number, id: number) {
  const { INSPECTION_ITEM } = await import("./entities/horizontal/shopCare");
  const { rowsOf } = await import("./entities/store");
  const [row] = await rowsOf<typeof inspectionItems.$inferSelect>(INSPECTION_ITEM, businessId, {}, { where: [eq(inspectionItems.id, id)] });
  return row;
}

// ─── Loyalty (punch-card program) ─────────────────────────────────────────────
export async function getLoyaltyProgram(businessId: number) {
  const { LOYALTY_PROGRAM } = await import("./entities/horizontal/loyaltyRecords");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof loyaltyPrograms.$inferSelect>(LOYALTY_PROGRAM, businessId);
  return rows[0];
}

export async function upsertLoyaltyProgram(businessId: number, data: Partial<InsertLoyaltyProgram>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await getLoyaltyProgram(businessId);
  if (existing) {
    await db.update(loyaltyPrograms).set(data).where(eq(loyaltyPrograms.id, existing.id));
    return { ...existing, ...data };
  }
  const rows = await db.insert(loyaltyPrograms).values({ businessId, ...data } as any).returning();
  return rows[0];
}

/** Members with their customer name/contact joined, ordered by who's closest to a reward. */
export async function getLoyaltyMembers(businessId: number) {
  const { LOYALTY_CARD } = await import("./entities/horizontal/loyaltyCard");
  const { CONTACT } = await import("./entities/horizontal/contact");
  const { rowsOf } = await import("./entities/store");
  const cards = await rowsOf<typeof loyaltyMembers.$inferSelect>(LOYALTY_CARD, businessId);
  // Each card's contact, read through the contact's store (one taken off the list still names his card, as before).
  const ids = Array.from(new Set(cards.map((m) => m.customerId)));
  const people = ids.length ? await rowsOf<typeof customers.$inferSelect>(CONTACT, businessId, {}, { where: [inList(customers.id, ids)] }) : [];
  const byId = new Map(people.map((c) => [c.id, c] as const));
  return cards
    .map((m) => {
      const c = byId.get(m.customerId);
      return {
        id: m.id, customerId: m.customerId, punches: m.punches, rewardsEarned: m.rewardsEarned,
        rewardsRedeemed: m.rewardsRedeemed, lastVisitAt: m.lastVisitAt,
        name: c ? c.name : null, email: c ? c.email : null, phone: c ? c.phone : null,
      };
    })
    .sort((a, b) => b.punches - a.punches);
}

async function getOrCreateMember(businessId: number, customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select().from(loyaltyMembers)
    .where(and(eq(loyaltyMembers.businessId, businessId), eq(loyaltyMembers.customerId, customerId))).limit(1);
  if (rows[0]) return rows[0];
  const created = await db.insert(loyaltyMembers).values({ businessId, customerId } as any).returning();
  return created[0];
}

/** Record one punch for a customer. Rolls over + increments rewardsEarned when the
 *  threshold is reached. Returns { member, earned } so the caller can celebrate. */
export async function recordLoyaltyVisit(businessId: number, customerId: number, threshold: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const m = await getOrCreateMember(businessId, customerId);
  let punches = m.punches + 1;
  let earned = false;
  let rewardsEarned = m.rewardsEarned;
  if (punches >= threshold) { earned = true; rewardsEarned += 1; punches -= threshold; }
  await db.update(loyaltyMembers)
    .set({ punches, rewardsEarned, lastVisitAt: new Date(), ...(earned ? { lastEarnedAt: new Date() } : {}) })
    .where(eq(loyaltyMembers.id, m.id));
  return { memberId: m.id, punches, rewardsEarned, earned };
}

export async function redeemLoyaltyReward(businessId: number, memberId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select().from(loyaltyMembers)
    .where(and(eq(loyaltyMembers.id, memberId), eq(loyaltyMembers.businessId, businessId))).limit(1);
  const m = rows[0];
  if (!m || m.rewardsEarned <= m.rewardsRedeemed) return { ok: false };
  await db.update(loyaltyMembers).set({ rewardsRedeemed: m.rewardsRedeemed + 1 }).where(eq(loyaltyMembers.id, memberId));
  return { ok: true };
}

// ─── GEO Audit Reports ────────────────────────────────────────────────────────

export async function insertGeoAuditReport(data: InsertGeoAuditReport) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(geoAuditReports).values(data);
}

export async function getGeoAuditReportsByBusinessId(businessId: number) {
  const { GEO_AUDIT } = await import("./entities/horizontal/readings");
  const { rowsOf } = await import("./entities/store");
  // Newest first, the UI shows [0] as the "latest" report. Each engine's standing and the lines from their typed columns
  // (step 6), never the words or the JSON kept beside them; the screens' and the phone's shape is kept: each engine's
  // standing as it is said, and the two lists of lines.
  const all = await rowsOf<typeof geoAuditReports.$inferSelect>(GEO_AUDIT, businessId);
  all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const rows = all.map((r) => ({
    id: r.id, businessId: r.businessId, businessName: r.businessName,
    websiteUrl: r.websiteUrl, industry: r.industry, geoScore: r.geoScore,
    reportContent: r.reportContent, leadEmail: r.leadEmail, createdAt: r.createdAt,
    chatgptStanding: r.chatgptStanding, perplexityStanding: r.perplexityStanding,
    googleAiStanding: r.googleAiStanding, topIssueLines: r.topIssueLines, quickWinLines: r.quickWinLines,
  }));
  const said = (k: string | null) => (k ? GEO_VISIBILITY_SAID[k as GeoVisibility] ?? null : null);
  return rows.map((r) => ({
    ...r,
    chatgptVisibility: said(r.chatgptStanding), perplexityVisibility: said(r.perplexityStanding), googleAiVisibility: said(r.googleAiStanding),
    topIssues: r.topIssueLines, quickWins: r.quickWinLines,
  }));
}

// ─── Call Logs ────────────────────────────────────────────────────────────────

/** A call on his line kept: through its store (G3.15, entities/horizontal/callLog.ts). */
export async function insertCallLog(data: InsertCallLog) {
  const { CALL_LOG_STORE } = await import("./entities/horizontal/callLog");
  const { madeRow } = await import("./entities/store");
  const { businessId, ...rest } = data;
  madeRow(CALL_LOG_STORE, await CALL_LOG_STORE.add(businessId, rest));
}

export async function getCallLogsByBusinessId(businessId: number) {
  const { CALL_LOG } = await import("./entities/horizontal/callLog");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof callLogs.$inferSelect>(CALL_LOG, businessId);
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id);
}

/** A business's call history cleared on his word ("clear history"): each call marked, never deleted. Returns how many. */
export async function clearCallLogsByBusinessId(businessId: number): Promise<number> {
  const { CALL_LOG_STORE } = await import("./entities/horizontal/callLog");
  const { wrote, inChangeSet, changeKeyFor } = await import("./entities/store");
  const calls = await CALL_LOG_STORE.find(businessId);
  if (!Array.isArray(calls)) throw new Error(calls.refused);
  // One change set: every call marked, or none.
  return inChangeSet(businessId, changeKeyFor(null), async () => {
    let n = 0;
    for (const c of calls) if (wrote(await CALL_LOG_STORE.remove(businessId, c.id, { said: "clear history" }))) n++;
    return n;
  });
}

/**
 * A call's summary as the line reports it, by the provider's id for the call: the call's own row (its business is the
 * row's, found by that id), written through its store.
 */
export async function updateCallLog(twilioCallSid: string, data: Partial<InsertCallLog>) {
  const db = await getDb();
  if (!db) return;
  const { CALL_LOG_STORE } = await import("./entities/horizontal/callLog");
  const { wrote } = await import("./entities/store");
  const calls = await db.select({ id: callLogs.id, businessId: callLogs.businessId }).from(callLogs).where(and(eq(callLogs.twilioCallSid, twilioCallSid), isNull(callLogs.removedAt)));
  for (const c of calls) wrote(await CALL_LOG_STORE.write(c.businessId, c.id, data, { clear: nullsStated(data) }));
}

// ─── Call Sessions (receptionist conversation state) ──────────────────────────

export async function createCallSession(data: InsertCallSession) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(callSessions).values(data);
  return getCallSessionBySid(data.twilioCallSid);
}

export async function getCallSessionBySid(twilioCallSid: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(callSessions).where(eq(callSessions.twilioCallSid, twilioCallSid)).limit(1);
  return result[0] ?? undefined;
}

export async function updateCallSession(twilioCallSid: string, data: Partial<InsertCallSession>) {
  const db = await getDb();
  if (!db) return;
  await db.update(callSessions).set(data).where(eq(callSessions.twilioCallSid, twilioCallSid));
}

// ─── Business Documents (extra knowledge for AI agents) ───────────────────────

export async function insertBusinessDocument(data: InsertBusinessDocument) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // The row THIS insert made. It used to read back the business's newest document, so two
  // inserts at once could each be handed the other's row: a vendor's upload racing the
  // manager's put the manager's file on the vendor's page (found by review, 10-01).
  // Postgres text cannot hold a NUL character, and some PDFs' extracted text carries them:
  // the realtor's market reports failed to save on 10-04 ("invalid byte sequence ... 0x00").
  // parse-only: strips NUL bytes Postgres cannot store
  const noNul = (v: unknown) => (typeof v === "string" ? v.replace(/\u0000/g, "") : v);
  const clean = { ...data, extractedText: noNul(data.extractedText), fileName: noNul(data.fileName), label: noNul(data.label) } as InsertBusinessDocument;
  // Through its store (G3.15, entities/horizontal/upload.ts), its line on the record of changes with it.
  const { UPLOAD_STORE } = await import("./entities/horizontal/upload");
  const { madeRow } = await import("./entities/store");
  const { businessId, ...rest } = clean;
  return madeRow<import("../drizzle/schema").BusinessDocument>(UPLOAD_STORE, await UPLOAD_STORE.add(businessId, { ...rest, uploadedBy: clean.uploadedBy ?? loginColumn() }));
}

/** A file's own columns moved by its own door (its kind named, filed under a building, its text read again, its row count):
 *  through its store, the facts logged, the rest its bookkeeping. False: the file is not on file. */
export async function writeBusinessDocument(businessId: number, id: number, data: Partial<InsertBusinessDocument>): Promise<boolean> {
  const { UPLOAD_STORE } = await import("./entities/horizontal/upload");
  const { wrote } = await import("./entities/store");
  return wrote(await UPLOAD_STORE.write(businessId, id, data, { clear: nullsStated(data) }));
}

/**
 * The document already on file with exactly these bytes, if any. Rows from before the
 * hash existed have none, so for those an identical size AND identical text is the match.
 */
export async function findSameDocument(businessId: number, contentHash: string, fileSize: number, text: string) {
  const db = await getDb();
  if (!db) return null;
  const [byHash] = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName, createdAt: businessDocuments.createdAt })
    .from(businessDocuments)
    .where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), eq(businessDocuments.contentHash, contentHash)))
    .limit(1);
  if (byHash) return byHash;
  const legacy = await db.select({ id: businessDocuments.id, fileName: businessDocuments.fileName, createdAt: businessDocuments.createdAt, extractedText: businessDocuments.extractedText })
    .from(businessDocuments)
    .where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), isNull(businessDocuments.contentHash), eq(businessDocuments.fileSize, fileSize)));
  const same = legacy.find((d) => d.extractedText === text);
  if (!same) return null;
  // Fingerprint it now, so the next upload matches without reading its text.
  await writeBusinessDocument(businessId, same.id, { contentHash }).catch((e) => backgroundWriteFailed("upload fingerprint", e));
  return { id: same.id, fileName: same.fileName, createdAt: same.createdAt };
}

/**
 * Handed over again, so it is the newest: every reader that takes "the latest export"
 * takes this one, which is what uploading it again meant.
 */
/** A file's text read again from its stored original: the fuller text, and how long the whole of it is. */
export async function updateBusinessDocumentText(businessId: number, id: number, extractedText: string, charCount: number) {
  // parse-only: strips NUL bytes Postgres cannot store
  await writeBusinessDocument(businessId, id, { extractedText: extractedText.replace(/\u0000/g, ""), charCount });
}

export async function touchDocument(id: number, businessId: number) {
  await writeBusinessDocument(businessId, id, { createdAt: new Date() });
}

/** The newest earlier upload under this exact name, for "this replaces …". */
export async function documentNamed(businessId: number, fileName: string) {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.select({ id: businessDocuments.id, createdAt: businessDocuments.createdAt, fileSize: businessDocuments.fileSize })
    .from(businessDocuments)
    .where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), eq(businessDocuments.fileName, fileName)))
    .orderBy(desc(businessDocuments.createdAt)).limit(1);
  return row ?? null;
}

/**
 * Every document's key, newest first, WITHOUT its text: id, name, size, hash and time, so a
 * new, changed or deleted document is known before any text is read.
 */
export async function getBusinessDocumentKeys(businessId: number) {
  return (await import("./entities/horizontal/upload")).UPLOAD_KEYS.rows(businessId);
}

/** The text of these documents only, scoped to the business. */
export async function getBusinessDocumentTexts(businessId: number, ids: number[]) {
  const db = await getDb();
  if (!db || !ids.length) return [];
  return db.select({ id: businessDocuments.id, extractedText: businessDocuments.extractedText })
    .from(businessDocuments)
    .where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, businessId), inList(businessDocuments.id, ids)));
}


/**
 * The newest documents WITHOUT their text: id, name, date, and the first few thousand
 * characters, which is enough to classify one.
 *
 * getBusinessDocuments returns every document with its whole extracted text. Measured on
 * one business: 29 rows, 1.3MB of text, 10.4 seconds over the remote link, and the chat
 * router was paying that every turn to learn the newest export's NAME. Anything that
 * needs a document's full text should ask for that document.
 */
export async function getBusinessDocumentHeads(businessId: number, limit = 15) {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: businessDocuments.id,
    fileName: businessDocuments.fileName,
    mimeType: businessDocuments.mimeType,
    createdAt: businessDocuments.createdAt,
    kind: businessDocuments.kind,
    head: sqlRaw<string>`substr(${businessDocuments.extractedText}, 1, 3000)`,
  }).from(businessDocuments)
    .where(and(eq(businessDocuments.businessId, businessId), isNull(businessDocuments.removedAt)))
    .orderBy(desc(businessDocuments.createdAt))
    .limit(Math.max(1, limit));
}

/**
 * EVERY UPLOAD WITHOUT ITS TEXT: each file's name, kind, size, label, where its
 * original is stored and what it is filed under. A document's text is kept up to 600,000
 * characters since Bug 265; a reader that needs a name, an id or a stored key read every
 * document WITH its text to get it. Those read this. Newest first, as getBusinessDocuments.
 */
export async function getBusinessDocumentRows(businessId: number) {
  // Through the upload contract's view that never reads a file's text (entities/horizontal/upload.ts UPLOAD_ROWS).
  return (await import("./entities/horizontal/upload")).UPLOAD_ROWS.rows(businessId);
}

/**
 * EACH DOCUMENT'S START, NEVER ITS WHOLE TEXT: id, name, label, kind and when it came,
 * with the first `chars` characters of its text. For a reader that classifies or skims (the file
 * classifier reads at most 100,000 characters, fileKind.ts) and then opens in full only the
 * document it uses (getBusinessDocumentOf). Newest first, as getBusinessDocuments; `limit` caps how many.
 */
export async function getBusinessDocumentStarts(businessId: number, chars: number, limit?: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available"); // G8: a failed read is never "none"
  const q = db.select({
    id: businessDocuments.id, fileName: businessDocuments.fileName, label: businessDocuments.label,
    mimeType: businessDocuments.mimeType, createdAt: businessDocuments.createdAt, charCount: businessDocuments.charCount,
    kind: businessDocuments.kind, onKnowledgeShelf: (await import("./entities/horizontal/upload")).ON_KNOWLEDGE_SHELF,
    start: sqlRaw<string>`substr(${businessDocuments.extractedText}, 1, ${Math.max(1, Math.floor(chars))})`,
  }).from(businessDocuments)
    .where(and(eq(businessDocuments.businessId, businessId), isNull(businessDocuments.removedAt)))
    .orderBy(desc(businessDocuments.createdAt));
  return limit ? q.limit(Math.max(1, limit)) : q;
}

/** The documents list as the screen shows it: each file with the first 200 characters of its text, never the whole text. */
export async function getBusinessDocumentPreviews(businessId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available"); // G8: a failed read is never "none"
  // Through the upload contract's view that cuts each text to its first 200 characters in the database (UPLOAD_PREVIEWS).
  const rows = await (await import("./entities/horizontal/upload")).UPLOAD_PREVIEWS.rows(businessId);
  // THE MESSAGE EACH FILE CAME WITH, BY ITS TYPED ID (the test lane's Flow 4, 10-15: three files each sent in its own message
  // were shown "Sent together" because they came within ten minutes). His message keeps the ids of the files sent with it
  // (metadata.files); the first message that carried a file is the one it came with. A file no message names has none.
  const sent = await db.select({ id: chatMessages.id, metadata: chatMessages.metadata }).from(chatMessages)
    .where(and(eq(chatMessages.businessId, businessId), eq(chatMessages.role, "user"), isNotNull(chatMessages.metadata)))
    .orderBy(chatMessages.id);
  const withMessage = new Map<number, number>();
  for (const m of sent) {
    const files = (m.metadata as { files?: unknown } | null)?.files;
    for (const f of Array.isArray(files) ? files : []) if (typeof f === "number" && !withMessage.has(f)) withMessage.set(f, m.id);
  }
  return rows.map((r) => ({ ...r, sentWith: withMessage.get(r.id) ?? null }));
}

/**
 * HIS UPLOADS AS A LIST, WITHOUT THEIR TEXT: what each file is, how big, when it came,
 * and how much text was kept of how much was read. The reader lists these so a file can be
 * opened by its id or its name; before, nothing told Claude what he had uploaded.
 */
export async function getBusinessDocumentList(businessId: number) {
  const db = await getDb();
  // No database is "could not be read", never "he has no files".
  if (!db) throw new Error("Database not available");
  return db.select({
    id: businessDocuments.id,
    fileName: businessDocuments.fileName,
    mimeType: businessDocuments.mimeType,
    label: businessDocuments.label,
    charCount: businessDocuments.charCount,
    fileSize: businessDocuments.fileSize,
    createdAt: businessDocuments.createdAt,
    kind: businessDocuments.kind,
    kept: sqlRaw<number>`length(${businessDocuments.extractedText})::int`,
    hasOriginal: sqlRaw<boolean>`(${businessDocuments.fileKey} is not null)`,
  }).from(businessDocuments)
    .where(and(eq(businessDocuments.businessId, businessId), isNull(businessDocuments.removedAt)))
    .orderBy(desc(businessDocuments.createdAt), desc(businessDocuments.id));
}

/** One upload with its text, by its id, of this business only. */
export async function getBusinessDocumentOf(businessId: number, id: number) {
  return (await import("./entities/horizontal/upload")).UPLOAD_WITH_TEXT.first(businessId, [eq(businessDocuments.id, id)]);
}

/**
 * Row counts only, for the write witness (chatRouter.ts readWitness), which compares a
 * before and an after. It used to fetch every note, task and document (the documents
 * WITH their text) twice per write tool to compare lengths. A count is a count.
 */
export type BusinessRowCounts = {
  notes: number; tasks: number; documents: number;
  microsites: number; socialPosts: number; campaigns: number; offers: number; media: number; customers: number;
  rounds: number; changes: number;
  /**
   * What an UPDATE moves, not only an insert (Flow 1 bridge, 10-05): a batch of a report saved
   * with more:true rewrites the existing document and writes the listings table, and the read-back
   * said NOTHING MOVED. The documents' characters summed, and the listings' count with their newest
   * update, change when such a write lands.
   */
  documentChars?: number; listings?: string;
  /**
   * A FILE NAMED OR FILED IS A CHANGE TOO (Bug 439; the realtor, 10-08, trace #3313: his title report was
   * filed under its building, the answer then failed, and "Ran before it stopped" left the filing out). Filing
   * and naming rewrite a document's own name, kind and building in place, which no count sees. One mark over
   * those three for every document: it differs when any of them changed.
   */
  documentNames?: string;
  /**
   * A CONTACT CHANGED IN PLACE IS A CHANGE TOO (the realtor's #3744, 10-15): a company tied to a person (the contact door's op tie) tied them to their
   * company, and putting a person on a deal filled a contact's empty email and number, and the read-back said NOTHING MOVED for each,
   * since no count moves. One mark over each contact's name, email, phone and ties: it differs when any changed.
   */
  contactsMark?: string;
  /**
   * A LETTER MADE OR A FORM FILED IS A CHANGE TOO (the tester's #3789, 10-16): the renewal offer form was filed and the
   * letter filled, the AI call then failed, and the reply said nothing was done, since neither table was read back.
   * The count and the latest change of the made documents (deliverables) and of his forms (documentTemplates).
   */
  madeMark?: string;
};

/**
 * Row counts for the read-back witness. Every table a chat tool can WRITE to is here.
 *
 * It counted notes, tasks and documents, what the brokerage vertical writes, and
 * nothing the horizontal tools touch. So the old landing page maker published a page, the witness
 * saw no change, the loop retried, a second page went live, and the owner was told the
 * work never ran. The witness is only as honest as the tables it can see.
 *
 * Rounds of terms and applied record changes count as movement too: a new round touched
 * nothing else the witness compared, so a counter that landed was reported as "nothing
 * moved". Applied only: a change held for the owner's yes has moved nothing yet.
 *
 * Counts, never rows: this runs twice per write tool, before and after.
 */
export async function countBusinessRows(businessId: number): Promise<BusinessRowCounts> {
  const zero: BusinessRowCounts = {
    notes: 0, tasks: 0, documents: 0, microsites: 0, socialPosts: 0, campaigns: 0, offers: 0, media: 0, customers: 0,
    rounds: 0, changes: 0, documentChars: 0, listings: "", documentNames: "", contactsMark: "", madeMark: "",
  };
  const db = await getDb();
  if (!db) return zero;
  const n = sqlRaw<number>`count(*)::int`;
  const one = async (q: Promise<Array<{ n: number }>>) => Number((await q)[0]?.n ?? 0); // rule4-ok: a SQL count(*) result the code computed, never empty
  const [a, b, c, d, e, f, g, h, i, j, k, l, m, o, p, q, r] = await Promise.all([
    one(db.select({ n }).from(notes).where(eq(notes.businessId, businessId))),
    one(db.select({ n }).from(tasks).where(eq(tasks.businessId, businessId))),
    one(db.select({ n }).from(businessDocuments).where(and(eq(businessDocuments.businessId, businessId), isNull(businessDocuments.removedAt)))),
    one(db.select({ n }).from(microsites).where(eq(microsites.businessId, businessId))),
    one(db.select({ n }).from(socialPosts).where(eq(socialPosts.businessId, businessId))),
    one(db.select({ n }).from(campaigns).where(and(eq(campaigns.businessId, businessId), ne(campaigns.status, "withdrawn")))),
    one(db.select({ n }).from(offers).where(eq(offers.businessId, businessId))),
    one(db.select({ n }).from(mediaAssets).where(and(eq(mediaAssets.businessId, businessId), isNull(mediaAssets.removedAt)))),
    // A contact he took off the list is not counted.
    one(db.select({ n }).from(customers).where(and(eq(customers.businessId, businessId), isNull(customers.deletedAt)))),
    // A withdrawn (undone) round is not counted: it is not on any deal.
    one(db.select({ n }).from(dealTerms).where(and(eq(dealTerms.businessId, businessId), ne(dealTerms.status, "withdrawn")))),
    one(db.select({ n }).from(recordChanges).where(and(eq(recordChanges.businessId, businessId), isNotNull(recordChanges.appliedAt)))),
    one(db.select({ n: sqlRaw<number>`coalesce(sum(${businessDocuments.charCount}), 0)::bigint` }).from(businessDocuments).where(and(eq(businessDocuments.businessId, businessId), isNull(businessDocuments.removedAt)))),
    db.select({ n: sqlRaw<number>`count(*)::int`, at: sqlRaw<string | null>`max(${listingRows.updatedAt})::text` }).from(listingRows)
      .where(eq(listingRows.businessId, businessId)).then((r) => `${Number(r[0]?.n ?? 0)}:${r[0]?.at ?? ""}`), // rule4-ok: a SQL count(*) result the code computed, never empty
    db.select({ n: sqlRaw<string | null>`md5(coalesce(string_agg(${businessDocuments.id}::text || ':' || coalesce(${businessDocuments.label}, '') || ':' || coalesce(${businessDocuments.kind}, '') || ':' || coalesce(${businessDocuments.propertyId}::text, ''), '|' order by ${businessDocuments.id}), ''))` })
      .from(businessDocuments).where(and(eq(businessDocuments.businessId, businessId), isNull(businessDocuments.removedAt))).then((r) => String(r[0]?.n ?? "")),
    db.select({ n: sqlRaw<string | null>`md5(coalesce(string_agg(${customers.id}::text || ':' || coalesce(${customers.name}, '') || ':' || coalesce(${customers.email}, '') || ':' || coalesce(${customers.phone}, '') || ':' || coalesce((select string_agg(${contactTies.tiedContactId}::text || ':' || coalesce(${contactTies.role}, '') || ':' || ${contactTies.ofCompany}::text, ',' order by ${contactTies.position}) from ${contactTies} where ${contactTies.customerId} = ${customers.id} and ${contactTies.removedAt} is null), ''), '|' order by ${customers.id}), ''))` })
      .from(customers).where(and(eq(customers.businessId, businessId), isNull(customers.deletedAt))).then((r) => String(r[0]?.n ?? "")),
    db.select({ n: sqlRaw<number>`count(*)::int`, at: sqlRaw<string | null>`max(${deliverables.updatedAt})::text` }).from(deliverables)
      .where(eq(deliverables.businessId, businessId)).then((r) => `${Number(r[0]?.n ?? 0)}:${r[0]?.at ?? ""}`), // rule4-ok: a SQL count(*) result the code computed, never empty
    db.select({ n: sqlRaw<number>`count(*)::int`, at: sqlRaw<string | null>`max(${documentTemplates.updatedAt})::text` }).from(documentTemplates)
      .where(and(eq(documentTemplates.businessId, businessId), isNull(documentTemplates.removedAt))).then((r) => `${Number(r[0]?.n ?? 0)}:${r[0]?.at ?? ""}`), // rule4-ok: a SQL count(*) result the code computed, never empty
  ]);
  return {
    notes: a, tasks: b, documents: c, microsites: d, socialPosts: e, campaigns: f, offers: g, media: h, customers: i,
    rounds: j, changes: k, documentChars: l, listings: m, documentNames: o, contactsMark: p, madeMark: `${q}|${r}`,
  };
}

export async function deleteBusinessDocument(id: number, businessId: number) {
  // Marked through its store, never deleted: every read leaves it out; the file and its text are kept.
  const { UPLOAD_STORE } = await import("./entities/horizontal/upload");
  const { wrote } = await import("./entities/store");
  wrote(await UPLOAD_STORE.remove(businessId, id));
  // Its search chunks (a cache of its text, rebuilt from the file) go with it, or recall goes on quoting a file he took off.
  void import("./retrieval/index").then((m) => m.removeSource(businessId, "document", id)).catch((e) => backgroundWriteFailed("search index removal of a deleted upload", e));
}

// Legacy alias kept for test compatibility
export const upsertUser = createUser as unknown as (data: InsertUser) => Promise<void>;
export const getUserByOpenId = getUserByEmail;

// ─── Customers ────────────────────────────────────────────────────────────────

// A contact is added, changed, taken off the list, brought back and merged only through server/contacts.ts (G3.4), which
// writes through the contact's store (entities/horizontal). Nothing here writes the customers table.

/**
 * AN OPT-OUT STAYS WITH THE ADDRESS. "No email" and "no texts" are kept on the
 * contact's row. Once the table lets someone on the list take an email or a number that a
 * contact taken off the list still carries (migration 0017), a new row would start opted in
 * again. So whoever is given that email or number is given the removed contact's "no" with
 * it, at every door that adds a contact. The number is compared as one line however it was
 * written (server/phoneFormat.ts). `except`: a removed contact that is itself coming back.
 */
export async function optOutsHeldByRemoved(
  businessId: number, email: string | null | undefined, phone: string | null | undefined, except?: number,
): Promise<{ email: boolean; sms: boolean }> {
  if (optOutsReaderForTests) return optOutsReaderForTests(businessId, email, phone, except);
  const want = (email ?? "").trim().toLowerCase(), line = (phone ?? "").trim();
  if (!want && !line) return { email: false, sms: false };
  const { CONTACT } = await import("./entities/horizontal/contact");
  const { rowsOf } = await import("./entities/store");
  // A failed read throws (the store's), never "nobody opted out". The contacts taken off the list (removedAt
  // stated; the typed form says only "not stated") that said no to email or to texts (either: one condition).
  const rows = (await rowsOf<typeof customers.$inferSelect>(CONTACT, businessId, {}, { where: [isNotNull(customers.deletedAt), or(eq(customers.optInEmail, false), eq(customers.optInSms, false))!] }))
    .filter((c) => c.id !== except);
  return {
    email: !!want && rows.some((c) => c.optInEmail === false && (c.email ?? "").trim().toLowerCase() === want),
    sms: !!line && rows.some((c) => c.optInSms === false && sameLine(c.phone, line, ENV.twilioPhoneNumber)),
  };
}

/** What a door that saves a contact says when it could not read whether the address had opted out. */
export const OPT_OUT_OF_ADDRESS_NOT_READ = "whether that email or number had asked to be stopped could not be read just now";
/**
 * The failed read of an address's opt-out, as its own kind of fault (the test lane, 10-10: a contact tool handed
 * Claude "That tool failed:" and the driver's own text). Nothing was saved. Its message is plain words, so a
 * route says it as it is, and a tool that catches it answers in its own sentence.
 */
export class OptOutsNotRead extends Error {
  constructor(readonly fault: unknown) { super(`Not saved: ${OPT_OUT_OF_ADDRESS_NOT_READ}. Nothing was saved.`); this.name = "OptOutsNotRead"; }
}
/** The fault for a save that is refused, with its line in our log. Passes one already made straight through. */
export function optOutsNotRead(businessId: number, e: unknown): OptOutsNotRead {
  if (e instanceof OptOutsNotRead) return e;
  console.error(`[opt-outs] biz=${businessId} saving a contact: whether the address had opted out could not be read, so NOTHING WAS SAVED: ${(e as Error)?.message ?? String(e)}`);
  return new OptOutsNotRead(e);
}

type OptOutsReader = (businessId: number, email: string | null | undefined, phone: string | null | undefined, except?: number) => Promise<{ email: boolean; sms: boolean }>;
let optOutsReaderForTests: OptOutsReader | null = null;

export async function getCustomersByBusinessId(businessId: number) {
  const { CONTACT } = await import("./entities/horizontal/contact");
  const { rowsOf } = await import("./entities/store");
  // Someone taken off the list is off it everywhere: sends, counts, segments, search.
  return rowsOf<typeof customers.$inferSelect>(CONTACT, businessId, { notStated: ["removedAt"] });
}

/** Who sent whom: every referral row for the business (server/referrals.ts owns the shape). */
export async function getReferralsByBusinessId(businessId: number) {
  const { REFERRAL } = await import("./entities/horizontal/loyaltyRecords");
  const { rowsOf } = await import("./entities/store");
  return rowsOf<typeof referrals.$inferSelect>(REFERRAL, businessId);
}

export async function getCustomerById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
  return rows[0] ?? undefined;
}

// ─── Customer segments: their one door is server/audiences.ts, through the audience's store (G3.14c) ─────────────

// ─── Module 1: Retention, business events ───────────────────────────────────

export async function createBusinessEvent(data: InsertBusinessEvent) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.insert(businessEvents).values(data).returning();
  return rows[0];
}

export async function getBusinessEventsByBusinessId(businessId: number) {
  const { EVENT } = await import("./entities/horizontal/event");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof businessEvents.$inferSelect>(EVENT, businessId);
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function updateBusinessEvent(id: number, data: Partial<InsertBusinessEvent>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(businessEvents).set(data).where(eq(businessEvents.id, id));
}

// ─── Module 2: Microsites (the page; its writes are server/pages.ts, through the page's store) ─────────────

/* His pages are read through the page's store (G3.14c): pages.ts pageRows. */

/** Every published microsite across every business, the sitemap's and llms.txt's input. */
export async function getAllPublishedMicrosites() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: microsites.id, businessId: microsites.businessId, title: microsites.title, slug: microsites.slug,
      updatedAt: microsites.updatedAt, publishedAt: microsites.publishedAt,
    })
    .from(microsites)
    .where(and(eq(microsites.status, "published"), isNull(microsites.withdrawnAt)));
}

/** One page of the business by its #id, none withdrawn; undefined when it has none by that id. */
export async function getMicrositeById(businessId: number, id: number) {
  const { PAGE } = await import("./entities/horizontal/page");
  const { rowOf } = await import("./entities/store");
  return (await rowOf<typeof microsites.$inferSelect>(PAGE, businessId, id)) ?? undefined;
}

/** Any page by its slug, draft or published: for the owner's own preview of a draft only. */
export async function getMicrositeBySlug(slug: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(microsites).where(and(eq(microsites.slug, slug), isNull(microsites.withdrawnAt))).limit(1);
  return rows[0] ?? undefined;
}

// Public lookup, only returns a PUBLISHED microsite (used by /s/{slug}).
export async function getPublishedMicrositeBySlug(slug: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(microsites)
    .where(and(eq(microsites.slug, slug), eq(microsites.status, "published"), isNull(microsites.withdrawnAt)))
    .limit(1);
  return rows[0] ?? undefined;
}

/**
 * Whether any page, of any account and withdrawn or not, has this address: an address is never given twice. A landing page and a
 * page Claude drafted (drafts.ts, 0102) share the /s/ addresses, so both are asked.
 */
export async function slugExists(slug: string) {
  const db = await getDb();
  if (!db) return false;
  const rows = await db.select({ id: microsites.id }).from(microsites).where(eq(microsites.slug, slug)).limit(1);
  if (rows.length > 0) return true;
  const { draftAddressTaken } = await import("./drafts");
  return draftAddressTaken(slug);
}

// ─── Module 3: Ad strategies ─────────────────────────────────────────────────

/**
 * WHO A PLAN REACHES AND ITS ADS, AS EVERY READER READS THEM (step 6, 10-19): `audience` and `creatives` in the shape they
 * always had, assembled from the plan's typed columns and its adCreatives rows; written back into them the same way.
 */
export type AdAudience = { radiusMiles?: number; ageBrackets?: string[]; gender?: string; interests?: string[]; keywords?: string[]; customNote?: string };
export type AdCreative = { platform?: string; headline?: string; primaryText?: string; description?: string; imageUrl?: string; videoUrl?: string };
type AdPlanRow = typeof adStrategies.$inferSelect;
export type AdPlan = Omit<AdPlanRow, "oldPlatforms" | "oldAudience" | "oldCreatives" | "audienceRadiusMiles" | "audienceAgeBrackets" | "audienceGender" | "audienceInterests" | "audienceKeywords" | "audienceNote"> & { audience: AdAudience; creatives: AdCreative[] };
/** A plan's write as its callers give it: its columns, with `audience` and `creatives` in their shape. */
export type AdPlanWrite = Partial<Omit<InsertAdStrategy, "oldPlatforms" | "oldAudience" | "oldCreatives">> & { audience?: unknown; creatives?: unknown };

const AD_CREATIVE_ROWS = { table: adCreatives, parent: adCreatives.adStrategyId, business: adCreatives.businessId, position: adCreatives.position, removedAt: adCreatives.removedAt };
const textList = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null);
const textOf = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** The audience's typed columns, from its shape: each part only when it is of its type. Pure. */
function audienceColumns(a: unknown): Record<string, unknown> {
  const o = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
  return {
    audienceRadiusMiles: typeof o.radiusMiles === "number" && Number.isFinite(o.radiusMiles) ? o.radiusMiles : null,
    audienceAgeBrackets: textList(o.ageBrackets), audienceGender: textOf(o.gender), audienceInterests: textList(o.interests),
    audienceKeywords: textList(o.keywords), audienceNote: textOf(o.customNote),
  };
}

/** One ad's typed columns, from its shape. Pure. */
function creativeColumns(c: unknown): Record<string, unknown> {
  const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
  return { platform: textOf(o.platform), headline: textOf(o.headline), primaryText: textOf(o.primaryText), description: textOf(o.description), imageUrl: textOf(o.imageUrl), videoUrl: textOf(o.videoUrl) };
}

/** The plan's columns and its ads, from a write given in the callers' shape. Pure. */
function adPlanColumns(data: AdPlanWrite): { columns: Record<string, unknown>; creatives: Array<Record<string, unknown>> | null } {
  const { audience, creatives, ...rest } = data;
  return {
    columns: { ...rest, ...(audience !== undefined ? audienceColumns(audience) : {}) },
    creatives: creatives !== undefined ? (Array.isArray(creatives) ? creatives : []).map(creativeColumns) : null,
  };
}

/** Plans as every reader reads them: each with its audience and its ads assembled. */
async function adPlansOf(rows: AdPlanRow[]): Promise<AdPlan[]> {
  if (!rows.length) return [];
  const { readChildren, byParent } = await import("./entities/childRows");
  const businessId = rows[0].businessId;
  const ads = byParent(await readChildren<typeof adCreatives.$inferSelect>(AD_CREATIVE_ROWS, businessId, rows.map((r) => r.id)), "adStrategyId");
  return rows.map((r) => {
    const { oldPlatforms: _p, oldAudience: _a, oldCreatives: _c, audienceRadiusMiles, audienceAgeBrackets, audienceGender, audienceInterests, audienceKeywords, audienceNote, ...rest } = r;
    const audience: AdAudience = {
      ...(audienceRadiusMiles != null ? { radiusMiles: audienceRadiusMiles } : {}), ...(audienceAgeBrackets != null ? { ageBrackets: audienceAgeBrackets } : {}),
      ...(audienceGender != null ? { gender: audienceGender } : {}), ...(audienceInterests != null ? { interests: audienceInterests } : {}),
      ...(audienceKeywords != null ? { keywords: audienceKeywords } : {}), ...(audienceNote != null ? { customNote: audienceNote } : {}),
    };
    const creatives: AdCreative[] = (ads.get(r.id) ?? []).map((c) => Object.fromEntries(
      (["platform", "headline", "primaryText", "description", "imageUrl", "videoUrl"] as const).filter((k) => c[k] != null).map((k) => [k, c[k] as string]),
    ));
    return { ...rest, audience, creatives };
  });
}

/** An ad plan made, with its ads as their rows, in one transaction: through its store (G3.15, entities/horizontal/adPlan.ts). */
export async function createAdStrategy(data: AdPlanWrite & { businessId: number; name: string }): Promise<AdPlan> {
  const { AD_PLAN_STORE } = await import("./entities/horizontal/adPlan");
  const { madeRow } = await import("./entities/store");
  const { writeChildList } = await import("./entities/childRows");
  const { inOneTransaction } = await import("./tenant");
  const { businessId, ...rest } = data;
  const { columns, creatives } = adPlanColumns(rest);
  return inOneTransaction(businessId, async () => {
    const made = madeRow<AdPlanRow>(AD_PLAN_STORE, await AD_PLAN_STORE.add(businessId, columns));
    await writeChildList(AD_CREATIVE_ROWS, businessId, made.id, creatives ?? []);
    return (await adPlansOf([made]))[0];
  });
}

export async function getAdStrategiesByBusinessId(businessId: number): Promise<AdPlan[]> {
  const { AD_PLAN } = await import("./entities/horizontal/adPlan");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<AdPlanRow>(AD_PLAN, businessId);
  return adPlansOf(rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
}

/** One ad plan of the business by its #id, none taken off; undefined when it has none by that id. */
export async function getAdStrategyById(businessId: number, id: number): Promise<AdPlan | undefined> {
  const { AD_PLAN } = await import("./entities/horizontal/adPlan");
  const { rowOf } = await import("./entities/store");
  const row = await rowOf<AdPlanRow>(AD_PLAN, businessId, id);
  return row ? (await adPlansOf([row]))[0] : undefined;
}

/** A plan's columns changed, and its ads when they are given (the list as it now is), in one transaction, through its store. */
export async function updateAdStrategy(businessId: number, id: number, data: AdPlanWrite): Promise<boolean> {
  const { AD_PLAN_STORE } = await import("./entities/horizontal/adPlan");
  const { wrote } = await import("./entities/store");
  const { writeChildList } = await import("./entities/childRows");
  const { inOneTransaction } = await import("./tenant");
  const { columns, creatives } = adPlanColumns(data);
  return inOneTransaction(businessId, async () => {
    const ok = Object.keys(columns).length ? wrote(await AD_PLAN_STORE.write(businessId, id, columns, { clear: nullsStated(columns) })) : true;
    if (ok && creatives) await writeChildList(AD_CREATIVE_ROWS, businessId, id, creatives);
    return ok;
  });
}

/** Taken off on his word: marked through its store, never deleted; every read leaves it out. */
export async function deleteAdStrategy(businessId: number, id: number): Promise<boolean> {
  const { AD_PLAN_STORE } = await import("./entities/horizontal/adPlan");
  const { wrote } = await import("./entities/store");
  return wrote(await AD_PLAN_STORE.remove(businessId, id));
}

// ─── Ad-account connections (Paid Ads Track B) ───────────────────────────────
// Tokens on these rows are ENCRYPTED (server/crypto.ts). Never return them to a client.
export async function getAdConnections(businessId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(adAccountConnections).where(eq(adAccountConnections.businessId, businessId));
}

export async function getAdConnection(businessId: number, platform: string) {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.select().from(adAccountConnections)
    .where(and(eq(adAccountConnections.businessId, businessId), eq(adAccountConnections.platform, platform)))
    .limit(1);
  return row ?? null;
}

/** Insert or refresh the connection for (business, platform), one row per pair. */
export async function upsertAdConnection(data: InsertAdAccountConnection) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await getAdConnection(data.businessId, data.platform);
  if (existing) {
    await db.update(adAccountConnections).set({ ...data, status: "active" }).where(eq(adAccountConnections.id, existing.id));
    return existing.id;
  }
  const [row] = await db.insert(adAccountConnections).values(data).returning({ id: adAccountConnections.id });
  return row.id;
}

/**
 * Disconnect an ad account, DELETE the row, don't tombstone it.
 *
 * This used to `set({ status: "revoked" })`, which left a row behind that nothing ever
 * cleaned up. The failure that caused: after a disconnect and a fresh reconnect, the
 * stale `revoked` row was still the one found by `getAdConnection`, so the account read
 * as not-connected no matter how many times the owner connected it, while the provider
 * happily reported the ad account as reachable. Two sources of truth disagreeing, and
 * the tombstone always won.
 *
 * Deleting is also the honest model: we hold no credential of our own here (the provider
 * does), so there is nothing to keep. Disconnect means gone; reconnect re-reads fresh.
 */
export async function disconnectAdAccount(businessId: number, platform: string) {
  const db = await getDb();
  if (!db) return;
  await db.delete(adAccountConnections)
    .where(and(eq(adAccountConnections.businessId, businessId), eq(adAccountConnections.platform, platform)));
}

// ─── Module 4: Co-marketing ──────────────────────────────────────────────────

export async function getAllBusinessesExcept(businessId: number) {
  // The partner directory: every other account, on purpose. Outside the wall.
  return outsideScope(async () => {
    return (await accountView()).acrossAccounts([ne(businesses.id, businessId)]);
  });
}

/** A partnership proposed: through its store (G3.15, entities/horizontal/partner.ts), on the proposing business's row. */
export async function createPartnership(data: InsertPartnership) {
  const { PARTNER_STORE } = await import("./entities/horizontal/partner");
  const { madeRow } = await import("./entities/store");
  const { businessId, ...rest } = data;
  return madeRow<import("../drizzle/schema").Partnership>(PARTNER_STORE, await PARTNER_STORE.add(businessId, rest));
}

export async function getPartnershipsForBusiness(businessId: number) {
  const { PARTNER } = await import("./entities/horizontal/partner");
  const { rowsOf } = await import("./entities/store");
  // The partnerships he proposed are his records: read through the partner's store.
  const own = await rowsOf<typeof partnerships.$inferSelect>(PARTNER, businessId);
  // The ones another business proposed to him are that business's rows (its tenant column): read as they are, on purpose.
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const theirs = await db.select().from(partnerships)
    .where(and(eq(partnerships.partnerBusinessId, businessId), ne(partnerships.businessId, businessId)));
  return [...own, ...theirs].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * A partnership's own door (proposing, agreeing, declining, the invite, a note): through its store, as its domain's write,
 * on the row's own business (the business that proposed it; the other side moves the same row). `op`: the change it is
 * logged as ("decline" for a decline, which is not undone from chat).
 */
export async function updatePartnership(id: number, data: Partial<InsertPartnership>, opts: { op?: string; said?: string } = {}): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.select({ businessId: partnerships.businessId }).from(partnerships).where(eq(partnerships.id, id)).limit(1);
  if (!row) return false;
  const { PARTNER_STORE } = await import("./entities/horizontal/partner");
  const { wrote } = await import("./entities/store");
  return wrote(await PARTNER_STORE.write(row.businessId, id, data, { domain: true, clear: nullsStated(data), ...opts }));
}

/** Resolve many businesses in ONE query. Use instead of calling getBusinessById
 *  inside a loop, the pool is small (max 5) and Supabase caps sessions at 15,
 *  so per-row lookups queue up and can exhaust connections. */
export async function getBusinessesByIds(ids: number[]) {
  const unique = Array.from(new Set(ids.filter((n) => Number.isFinite(n))));
  if (!unique.length) return [];
  // Other accounts by id, on purpose (a partner's name, our staff's list): outside the wall.
  return outsideScope(async () => {
    return (await accountView()).acrossAccounts([inList(businesses.id, unique)]);
  });
}

/**
 * ANOTHER ACCOUNT'S BUSINESS, READ ON PURPOSE: the partner in a partnership,
 * the business that sent an invite. Inside an account's scope the database shows it only its
 * own business row, so a deliberate look at another goes outside the wall, by name, here.
 * Anything that is not a partner lookup uses getBusinessById and stays inside.
 */
export async function getPartnerBusinessById(id: number) {
  return outsideScope(() => getBusinessById(id));
}

/** The owner's login of another account, for the same reason (a partner's name on an invite). */
export async function getPartnerOwnerById(userId: number) {
  return outsideScope(() => getUserById(userId));
}

/** Every co-marketing campaign between two businesses, BOTH sides' rows (each
 *  owns their own). Used to clean up offers + scheduled sends when a partnership
 *  ends, without relying on pairKey (older rows don't have one). */
export async function getCoMarketingCampaignsBetween(a: number, b: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(coMarketingCampaigns).where(and(
    or(
      and(eq(coMarketingCampaigns.businessId, a), eq(coMarketingCampaigns.partnerBusinessId, b)),
      and(eq(coMarketingCampaigns.businessId, b), eq(coMarketingCampaigns.partnerBusinessId, a)),
    ),
    isNull(coMarketingCampaigns.removedAt),
  ));
}

/** Both halves of one joint campaign (each partner owns their own row). */
export async function getCoMarketingCampaignsByPairKey(pairKey: string) {
  const db = await getDb();
  if (!db || !pairKey) return [];
  return db.select().from(coMarketingCampaigns).where(and(eq(coMarketingCampaigns.pairKey, pairKey), isNull(coMarketingCampaigns.removedAt)));
}

// ── Partnership message thread (two on-platform businesses negotiating) ──────
/** A message made through the partner message's own store (2.10 B, partners), kept on its sender's business, checked and logged. */
export async function createPartnershipMessage(data: InsertPartnershipMessage) {
  const { PARTNER_MESSAGE } = await import("./entities/horizontal/inbox");
  const { madeRow, storeOf } = await import("./entities/store");
  const { senderBusinessId, ...values } = data;
  return madeRow<typeof partnershipMessages.$inferSelect>(storeOf(PARTNER_MESSAGE), await storeOf(PARTNER_MESSAGE).add(senderBusinessId, values));
}

/** All messages across several partnerships in ONE query, used to compute the
 *  per-partnership unread badge without N round-trips. */
// A partnership's thread holds both businesses' messages (each kept on its sender's business): read across both, on purpose.
export async function getMessagesForPartnerships(partnershipIds: number[]) {
  if (!partnershipIds.length) return [];
  const db = await getDb();
  if (!db) return [];
  return db.select().from(partnershipMessages)
    .where(inList(partnershipMessages.partnershipId, partnershipIds));
}

export async function getPartnershipMessages(partnershipId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(partnershipMessages)
    .where(eq(partnershipMessages.partnershipId, partnershipId))
    .orderBy(partnershipMessages.createdAt);
}

/** PUBLIC, BY ITS INVITE LINK: the token is the key and names its business, so it is read as it is. */
export async function getPartnershipByInviteToken(token: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(partnerships).where(eq(partnerships.inviteToken, token)).limit(1);
  return rows[0] ?? undefined;
}

/** His half of a joint campaign made: through its store (G3.15, entities/horizontal/jointOffer.ts). */
export async function createCoMarketingCampaign(data: InsertCoMarketingCampaign) {
  const { JOINT_OFFER_STORE } = await import("./entities/horizontal/jointOffer");
  const { madeRow } = await import("./entities/store");
  const { businessId, ...rest } = data;
  return madeRow<import("../drizzle/schema").CoMarketingCampaign>(JOINT_OFFER_STORE, await JOINT_OFFER_STORE.add(businessId, rest));
}

/** Campaigns this business OWNS. Strictly `businessId`, never `partnerBusinessId`.
 *  A joint campaign is TWO rows (one per partner, each in its own voice for its
 *  own list); matching on partnerBusinessId too would surface the partner's
 *  private draft here AND let `sendOfferToCustomers` push THEIR copy to OUR
 *  customers. Ownership is the only correct scope. */
export async function getCoMarketingCampaignsForBusiness(businessId: number) {
  const { JOINT_OFFER } = await import("./entities/horizontal/jointOffer");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof coMarketingCampaigns.$inferSelect>(JOINT_OFFER, businessId);
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function getCoMarketingCampaignById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(coMarketingCampaigns).where(and(eq(coMarketingCampaigns.id, id), isNull(coMarketingCampaigns.removedAt))).limit(1);
  return rows[0] ?? undefined;
}

export async function updateCoMarketingCampaign(businessId: number, id: number, data: Partial<InsertCoMarketingCampaign>): Promise<boolean> {
  const { JOINT_OFFER_STORE } = await import("./entities/horizontal/jointOffer");
  const { wrote } = await import("./entities/store");
  return wrote(await JOINT_OFFER_STORE.write(businessId, id, data, { clear: nullsStated(data) }));
}

/** Taken off on his word: marked through its store, never deleted; every read leaves it out. */
export async function deleteCoMarketingCampaign(businessId: number, id: number): Promise<boolean> {
  const { JOINT_OFFER_STORE } = await import("./entities/horizontal/jointOffer");
  const { wrote } = await import("./entities/store");
  return wrote(await JOINT_OFFER_STORE.remove(businessId, id));
}

// ─── Print / Design Studio ───────────────────────────────────────────────────

/** One block of a print piece, as its makers and its printer read it: its heading, its words, the picture beside it. */
export type DesignBlock = { heading?: string; text: string; image?: string };

/** A print piece made, with its blocks as its rows (step 6), in one transaction: through its store (G3.15, entities/horizontal/design.ts). */
export async function createDesignAsset(data: InsertDesignAsset, blocks: DesignBlock[]) {
  const { DESIGN_STORE } = await import("./entities/horizontal/design");
  const { madeRow } = await import("./entities/store");
  const { writeChildList } = await import("./entities/childRows");
  const { inOneTransaction } = await import("./tenant");
  const { businessId, ...rest } = data;
  return inOneTransaction(businessId, async () => {
    const made = madeRow<import("../drizzle/schema").DesignAsset>(DESIGN_STORE, await DESIGN_STORE.add(businessId, rest));
    await writeChildList(DESIGN_BLOCK_ROWS, businessId, made.id, blocks.map((b) => ({ heading: b.heading ?? null, body: b.text, imageUrl: b.image ?? null })));
    return made;
  });
}

const DESIGN_BLOCK_ROWS = { table: designAssetBlocks, parent: designAssetBlocks.designAssetId, business: designAssetBlocks.businessId, position: designAssetBlocks.position };

/** The blocks of these print pieces, in order, by piece id (a piece with none has an empty list). */
export async function designBlocks(businessId: number, ids: number[]): Promise<Map<number, DesignBlock[]>> {
  const { readChildren } = await import("./entities/childRows");
  const rows = await readChildren<typeof designAssetBlocks.$inferSelect>(DESIGN_BLOCK_ROWS, businessId, ids);
  const out = new Map<number, DesignBlock[]>(ids.map((id) => [id, []]));
  for (const r of rows) out.get(r.designAssetId)!.push({ ...(r.heading != null ? { heading: r.heading } : {}), text: r.body, ...(r.imageUrl != null ? { image: r.imageUrl } : {}) });
  return out;
}

export async function getDesignAssetsByBusinessId(businessId: number) {
  const { DESIGN } = await import("./entities/horizontal/design");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof designAssets.$inferSelect>(DESIGN, businessId);
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/** One design of the business by its #id, none taken off; undefined when it has none by that id. */
export async function getDesignAssetById(businessId: number, id: number) {
  const { DESIGN } = await import("./entities/horizontal/design");
  const { rowOf } = await import("./entities/store");
  return (await rowOf<typeof designAssets.$inferSelect>(DESIGN, businessId, id)) ?? undefined;
}

/** PUBLIC, BY ITS PRINT LINK (/print/:id, printPublic.ts): the id is the link and names its business, so it is read as it is; none taken off. */
export async function getDesignAssetForPrint(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(designAssets).where(and(eq(designAssets.id, id), isNull(designAssets.removedAt))).limit(1);
  return rows[0] ?? undefined;
}

/** Taken off on his word: marked through its store, never deleted; every read leaves it out. */
export async function deleteDesignAsset(businessId: number, id: number): Promise<boolean> {
  const { DESIGN_STORE } = await import("./entities/horizontal/design");
  const { wrote } = await import("./entities/store");
  return wrote(await DESIGN_STORE.remove(businessId, id));
}

// ─── Appointments + reminders ────────────────────────────────────────────────

// An appointment is written by its store only (G3.6; server/appointmentBook.ts): the reads stay here.

export async function getAppointmentById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(appointments).where(eq(appointments.id, id)).limit(1);
  return rows[0] ?? undefined;
}

// Appointments starting within the next 24h that haven't had a reminder yet and
/**
 * Every LIVE appointment starting inside the next `hours`, the no-show ladder's input.
 * Unlike getDueAppointmentReminders this does NOT filter on reminderSentAt: the ladder has
 * three rungs and decides per rung which is due (server/goalActions/noShow.ts, dueRung).
 */
export async function getAppointmentsStartingWithin(hours: number) {
  const db = await getDb();
  if (!db) return [];
  const now = new Date();
  const until = new Date(now.getTime() + hours * 60 * 60 * 1000);
  return db.select().from(appointments).where(
    and(
      gte(appointments.startsAt, now),
      lte(appointments.startsAt, until),
      or(eq(appointments.status, "scheduled"), eq(appointments.status, "confirmed")),
    ),
  );
}


// ─── Review Requests ─────────────────────────────────────────────────────────
// Written only through their store (server/entities/horizontal/reviewStores.ts, G3.9); this is the read.

export async function getReviewRequestsByBusinessId(businessId: number) {
  const { REVIEW_REQUEST } = await import("./entities/horizontal/reviews");
  const { rowsOf } = await import("./entities/store");
  return rowsOf<typeof reviewRequests.$inferSelect>(REVIEW_REQUEST, businessId);
}

// ─── Support Chat ──────────────────────────────────────────────────────────────────

export async function createSupportChatSession(data: InsertSupportChatSession) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // The row this insert made, by the database's own word. It used to insert, then read EVERY
  // session and hand back "the last" in whatever order they came: two visitors starting
  // together could be given each other's session.
  const [row] = await db.insert(supportChatSessions).values(data).returning();
  return row;
}

/**
 * Mark a session as wanting a person, ONCE: true only for the call that changed it from active.
 * Read-then-write let calls sent together all see "active" and all mail the transcript.
 */
export async function claimSupportChatHandoff(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const rows = await db.update(supportChatSessions).set({ status: "escalated" })
    .where(and(eq(supportChatSessions.id, id), eq(supportChatSessions.status, "active")))
    .returning({ id: supportChatSessions.id });
  return rows.length > 0;
}

export async function getSupportChatSession(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(supportChatSessions).where(eq(supportChatSessions.id, id)).limit(1);
  return result[0] ?? undefined;
}

export async function getAllSupportChatSessions() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(supportChatSessions);
}

export async function updateSupportChatSession(id: number, data: Partial<InsertSupportChatSession>) {
  const db = await getDb();
  if (!db) return;
  await db.update(supportChatSessions).set(data).where(eq(supportChatSessions.id, id));
}

export async function insertSupportChatMessage(data: InsertSupportChatMessage) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(supportChatMessages).values(data);
}

export async function getSupportChatMessages(sessionId: number) {
  const db = await getDb();
  if (!db) return [];
  const msgs = await db.select().from(supportChatMessages).where(eq(supportChatMessages.sessionId, sessionId));
  return msgs.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

// ─── Super Admin helpers ──────────────────────────────────────────────────────────

export async function getAllUsers() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(users);
}

export async function updateUserRole(id: number, role: "user" | "admin", isSuperAdmin?: boolean) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ role, ...(isSuperAdmin !== undefined ? { isSuperAdmin } : {}) }).where(eq(users.id, id));
}

// ─── Activity Logs ───────────────────────────────────────────────────────────

export async function insertActivityLog(data: InsertActivityLog) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(activityLogs).values(data);
}

export async function getActivityLogsByBusinessId(businessId: number, limit = 50) {
  const db = await getDb();
  if (!db) return [];
  const logs = await db.select().from(activityLogs)
    .where(eq(activityLogs.businessId, businessId))
    .orderBy(desc(activityLogs.createdAt))
    .limit(limit);
  return logs;
}

export async function getAllActivityLogs(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(activityLogs).orderBy(desc(activityLogs.createdAt)).limit(limit);
}

/**
 * Recent activity-log rows for ONE action, newest first. The autopilot daily cap counts
 * "autopilot_step" rows this way, filtering by action in SQL, because the mixed feed of
 * a busy business can push today's handful of autopilot rows past any general limit.
 */
export async function getActivityLogsByAction(businessId: number, action: string, limit = 20) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(activityLogs)
    .where(and(eq(activityLogs.businessId, businessId), eq(activityLogs.action, action)))
    .orderBy(desc(activityLogs.createdAt))
    .limit(limit);
}

/** Most recent activity-log row for one action (e.g. the last "website_audit_completed"). */
/**
 * What the crew (or the owner) has already DONE for this business, by catalog row: every
 * goal step that carried a tactic key and finished, done, or skipped by the owner. The
 * assessor reads this so a starter goal never re-proposes a tactic that was completed
 * inside its own natural window (server/accountState.ts, `completedTactics`).
 */
export async function getTacticHistoryByBusiness(businessId: number): Promise<Array<{ tacticKey: string; status: string; at: Date; missionId: number }>> {
  const { GOAL_STEP } = await import("./entities/horizontal/goalStep");
  const { rowsOf } = await import("./entities/store");
  // Where a step stands is its bookkeeping (no fact of the contract), so it is said on the same table; none taken off.
  const rows = await rowsOf<typeof missionMoves.$inferSelect>(GOAL_STEP, businessId, {}, { where: [inArray(missionMoves.status, ["done", "skipped"])] });
  return rows
    .filter((r): r is typeof r & { tacticKey: string } => !!r.tacticKey)
    .map((r) => ({ tacticKey: r.tacticKey, status: r.status, at: r.doneAt ?? r.updatedAt, missionId: r.missionId }));
}

export async function getLatestActivityLogByAction(businessId: number, action: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(activityLogs)
    .where(and(eq(activityLogs.businessId, businessId), eq(activityLogs.action, action)))
    .orderBy(desc(activityLogs.createdAt))
    .limit(1);
  return rows[0];
}

// ─── Tasks (Human Escalation Queue) ──────────────────────────────────────────

export async function getTasksByBusiness(businessId: number) {
  const { TASK } = await import("./entities/horizontal/task");
  const { TASK_STATUSES } = await import("./entities/horizontal/taskVocabulary");
  const { rowsOf } = await import("./entities/store");
  // A task merged into another (status "merged", #3551) is on no list: its history is on the one it was folded into.
  // A task taken off the list (removedAt, G3.5) is on no list either: kept, never deleted.
  const rows = await rowsOf<typeof tasks.$inferSelect>(TASK, businessId, { status: TASK_STATUSES.filter((s) => s !== "merged"), notStated: ["removedAt"] });
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * A business's rows of one kept-record kind (server/taskRecord.ts), newest first: a lead, a closing, a vacancy's
 * leasing. Found by the row's typed kind, never by its title: a row he renamed is still that record (g10a).
 */
export async function getTasksOfKind(businessId: number, kind: RecordKind) {
  const { TASK } = await import("./entities/horizontal/task");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof tasks.$inferSelect>(TASK, businessId, { recordKind: [kind], notStated: ["removedAt"] });
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/** STAFF-WIDE (the super admin's list, routers/tasks.ts listAll): every business's tasks, on purpose; read as it is. */
export async function getAllTasks(limit = 200) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(tasks).where(isNull(tasks.removedAt)).orderBy(desc(tasks.createdAt)).limit(limit);
}

/**
 * Tasks whose reminder is due: have a dueAt that has passed, not yet reminded,
 * and not already done. Used by the background scheduler.
 */
/** All due, not-yet-processed, open tasks on a list: the task store's read (taskStore.ts). */
async function getDueUnprocessedTasks() {
  const { dueUnprocessedTasks } = await import("./taskStore");
  return dueUnprocessedTasks();
}

/** Plain reminders (no scheduled action) whose time has come. */
export async function getDueReminderTasks() {
  const due = await getDueUnprocessedTasks();
  // A TASK kept as a day with no time does not ring at its day's end (a task added, the realtor's #3525); a REMINDER kept
  // so rings at 8:00 AM that day, the hour its due time was set to.
  return due.filter((t) => t.scheduledActionName == null && !(t.dueDay && !t.reminder));
}

/** Tasks carrying a scheduled action (scheduledActionName) whose time has arrived and haven't run yet. */
export async function getDueScheduledActionTasks() {
  const due = await getDueUnprocessedTasks();
  return due.filter((t) => t.scheduledActionName != null);
}

/**
 * Tasks that carry growth-loop lineage and have finished, but whose opportunity
 * hasn't been credited with an outcome yet. This is the "loop back" leg's input:
 * the scheduler walks these and stamps the opportunity's outcome columns.
 * Scoped by business, every loop query is single-tenant.
 */
export async function getUncreditedLineageTasks(businessId: number) {
  const { uncreditedLineageTasks } = await import("./taskStore");
  return uncreditedLineageTasks(businessId);
}

// ─── Opportunities (growth loop) ─────────────────────────────────────────────
// See drizzle/schema.ts for why these rows are persisted rather than derived
// per request. Every helper here is scoped by businessId (multi-tenancy).

/**
 * Upsert a batch of freshly-derived opportunities, keyed on (businessId, sourceKey).
 *
 * An existing row keeps everything the LOOP owns, score/reason, state, outcome,
 * taskId, actedAt, and only refreshes what the DERIVATION owns (the owner-facing
 * text, the link, the counts, lineage). That split is the whole point: re-deriving
 * the same situation must not wipe the brain's ranking or the fact that the owner
 * already approved it.
 *
 * `lastSeenAt` is bumped on every pass so a caller can tell which stored
 * opportunities are still real (see resolveUnseenOpportunities).
 */
export async function upsertOpportunities(businessId: number, rows: InsertOpportunity[]): Promise<void> {
  if (rows.length === 0) return;
  const now = new Date();
  // Through the opportunity's store (R3, 2.10 B): each put on its source key, the derivation's own facts written over.
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { storeOf, factsOfColumns } = await import("./entities/store");
  const store = storeOf(OPPORTUNITY);
  for (const r of rows) {
    const { businessId: _b, id: _i, ...values } = r as InsertOpportunity & { id?: number };
    void _b; void _i;
    const { facts, columns } = factsOfColumns(OPPORTUNITY as never, values as Record<string, unknown>, { lastSeenAt: now, updatedAt: now });
    const w = await store.put(businessId, facts, { columns }, { over: DERIVED_OPPORTUNITY_FACTS });
    if (!w.ok) throw new Error(`opportunity "${String(r.title).slice(0, 60)}" was not kept: ${w.refused}`);
  }
}

/** What the growth loop's derivation owns on an opportunity: the rest (rank, approval, outcome) is the loop's and his. */
const DERIVED_OPPORTUNITY_FACTS = ["title", "description", "tool", "value", "link", "goalKey", "strategyItemId", "refKind", "refId", "refIds", "refCount", "state"] as const;

/** All stored opportunities for a business, newest-scored first. */
export async function getOpportunitiesByBusinessId(businessId: number): Promise<Opportunity[]> {
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<Opportunity>(OPPORTUNITY, businessId);
  return rows.sort((a, b) => b.score - a.score || b.id - a.id);
}

/** One opportunity, scoped to its owner (never trust a client-supplied id alone). */
export async function getOpportunityById(id: number, businessId: number): Promise<Opportunity | undefined> {
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { rowOf } = await import("./entities/store");
  return (await rowOf<Opportunity>(OPPORTUNITY, businessId, id)) ?? undefined;
}

export async function updateOpportunity(id: number, businessId: number, data: Partial<InsertOpportunity>): Promise<void> {
  // Through the opportunity's store (R3, 2.10 B): every value given is stated, a null takes the fact off.
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { storeOf, factsOfColumns, nullsStated } = await import("./entities/store");
  const { facts, columns } = factsOfColumns(OPPORTUNITY as never, data as Record<string, unknown>);
  const w = await storeOf(OPPORTUNITY).update(businessId, id, facts, { columns, clear: nullsStated(facts) });
  if (!w.ok && !("missing" in w && w.missing)) throw new Error(`opportunity #${id} was not changed: ${w.refused}`);
}

/** Write brain scores back, each through the opportunity's store (small batches, at most 25). */
export async function setOpportunityScores(
  businessId: number,
  scores: Array<{ id: number; score: number; reason?: string | null }>,
): Promise<void> {
  if (scores.length === 0) return;
  const now = new Date();
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { storeOf } = await import("./entities/store");
  const store = storeOf(OPPORTUNITY);
  for (const s of scores) {
    const w = await store.update(businessId, s.id, { score: s.score, reason: s.reason ?? null }, { columns: { scoredAt: now }, clear: s.reason == null ? ["reason"] : [] });
    if (!w.ok && !("missing" in w && w.missing)) throw new Error(`opportunity #${s.id}'s rank was not kept: ${w.refused}`);
  }
}

/**
 * Close out opportunities that the latest derivation NO LONGER produced, the
 * underlying situation went away (the draft got sent, the review got answered).
 * That disappearance is the coarsest but most reliable outcome signal we have
 * today, so it's recorded as one rather than silently deleted.
 *
 * ⚠️ Callers MUST only run this after a CLEAN derivation. If any source read
 * degraded (see server/_core/soft.ts) its opportunities vanish from the derived
 * set for a reason that has nothing to do with the business, and resolving them
 * would invent outcomes that never happened.
 */
/**
 * Opportunity types the growth-loop sweep must not touch, they belong to another writer
 * with its own refresh cycle. See resolveUnseenOpportunities.
 */
const SWEEP_EXEMPT_TYPES = ["market_event", "market_business", "market_news"];

export async function resolveUnseenOpportunities(businessId: number, seenBefore: Date): Promise<number> {
  // Through the opportunity's store (R3, 2.10 B): the rows found by their typed state, each closed as one change.
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { storeOf, rowsOf } = await import("./entities/store");
  const stale = await rowsOf<Opportunity>(OPPORTUNITY, businessId, {}, { where: [
    lte(opportunities.lastSeenAt, seenBefore),
    or(eq(opportunities.state, "available"), eq(opportunities.state, "in_progress"), eq(opportunities.state, "next")) as never,
    isNull(opportunities.resolvedAt),
    // Only the growth loop's OWN rows: the market feed writes market_* rows on its own cycle (see SWEEP_EXEMPT_TYPES).
    notInArray(opportunities.type, SWEEP_EXEMPT_TYPES),
  ] });
  if (!stale.length) return 0;
  const now = new Date().toISOString();
  const cleared = ["outcomeTaskId", "outcomeGoalKey", "outcomeVia", "outcomeAction"];
  const done = await storeOf(OPPORTUNITY).updateMany(businessId, stale.map((r) => ({ id: r.id, patch: {
    state: "done", resolvedAt: now, outcomeStatus: "no_longer_present", outcomeDetail: "The underlying work is no longer outstanding.", outcomeAt: now,
    ...Object.fromEntries(cleared.map((k) => [k, null])),
  }, clear: cleared })));
  return done.filter((w) => w.ok).length;
}

/** Recent resolved outcomes, the brain's memory of what actually worked. */
export async function getRecentOpportunityOutcomes(businessId: number): Promise<Opportunity[]> {
  const { OPPORTUNITY } = await import("./entities/horizontal/gamePlanRecords");
  const { rowsOf } = await import("./entities/store");
  // The ones that came to something (an outcome stated: the typed form says only "not stated", so it is said on the table).
  const rows = await rowsOf<Opportunity>(OPPORTUNITY, businessId, {}, { where: [isNotNull(opportunities.outcomeStatus)] });
  // Latest resolved first; one with no day resolved first of all, as the database orders a descending day.
  const at = (r: Opportunity) => (r.resolvedAt ? new Date(r.resolvedAt).getTime() : Number.POSITIVE_INFINITY);
  return rows.sort((a, b) => at(b) - at(a));
}

// ─── Social Posts ───────────────────────────────────────────────────────────────

/* A post is written by its store only (G3.14c): server/posts.ts makePost, writePost. */

export async function getSocialPostsByBusiness(businessId: number) {
  const { SOCIAL_POST } = await import("./entities/horizontal/socialPost");
  const { rowsOf } = await import("./entities/store");
  const rows = await rowsOf<typeof socialPosts.$inferSelect>(SOCIAL_POST, businessId);
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/** STAFF-WIDE (the super admin's list, routers/socialPosts.ts listAll): every business's posts, on purpose; read as it is. */
export async function getAllSocialPosts(limit = 200) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(socialPosts).orderBy(desc(socialPosts.createdAt)).limit(limit);
}


/** Fetch ONLY a post's image + owning business (for the image-streaming route).
 *  Avoids pulling the full post list, and every other post's big data URI -
 *  just to serve one image. */
export async function getSocialPostImage(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select({ id: socialPosts.id, businessId: socialPosts.businessId, imageUrl: socialPosts.imageUrl })
    .from(socialPosts)
    .where(eq(socialPosts.id, id))
    .limit(1);
  return rows[0];
}

// ─── Social connections (OAuth connectors) ──────────────────────────────────────
export async function getSocialConnections(businessId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(socialConnections).where(eq(socialConnections.businessId, businessId));
}

export async function getSocialConnection(businessId: number, platform: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(socialConnections)
    .where(and(eq(socialConnections.businessId, businessId), eq(socialConnections.platform, platform))).limit(1);
  return rows[0];
}

/** Insert or update the (business, platform) connection row. */
export async function upsertSocialConnection(businessId: number, platform: string, data: Partial<InsertSocialConnection>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const existing = await getSocialConnection(businessId, platform);
  if (existing) {
    await db.update(socialConnections).set({ ...data, updatedAt: new Date() }).where(eq(socialConnections.id, existing.id));
    return existing.id;
  }
  await db.insert(socialConnections).values({ businessId, platform, ...data });
  return (await getSocialConnection(businessId, platform))?.id;
}

/** Reverse lookups for the social webhook, resolve a provider id to OUR tenant.
 *  The webhook is a public endpoint, so the tenant must come from our own rows rather
 *  than from anything the caller asserts. */
export async function getBusinessBySocialProfileId(profileId: string) {
  if (!profileId) return undefined;
  return (await accountView()).firstAcrossAccounts([eq(businesses.socialProfileId, profileId)]);
}

export async function getBusinessByProviderAccountId(accountId: string) {
  const db = await getDb();
  if (!db || !accountId) return undefined;
  const rows = await db
    .select({ businessId: socialConnections.businessId })
    .from(socialConnections)
    .where(eq(socialConnections.providerProfileKey, accountId))
    .limit(1);
  const id = rows[0]?.businessId;
  return id ? getBusinessById(id) : undefined;
}

export async function deleteSocialConnection(businessId: number, platform: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(socialConnections)
    .where(and(eq(socialConnections.businessId, businessId), eq(socialConnections.platform, platform)));
}

/**
 * Posts that are queued and due now: status "queued" AND (no scheduledAt, or
 * scheduledAt has passed). Used by the background scheduler.
 */
export async function getDueQueuedSocialPosts() {
  const db = await getDb();
  if (!db) return [];
  const now = new Date();
  return db.select().from(socialPosts).where(
    and(
      eq(socialPosts.status, "queued"),
      or(isNull(socialPosts.scheduledAt), lte(socialPosts.scheduledAt, now)),
    ),
  );
}

// ─── Push tokens (the phone's address for a notification) ─────────────────────

export async function upsertPushToken(data: import("../drizzle/schema").InsertPushToken) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.insert(pushTokens).values(data)
    .onConflictDoUpdate({
      target: [pushTokens.token],
      // A device can change hands between accounts (a demo phone, a shared iPad), so
      // businessId and userId are updated too, otherwise the new owner's approvals
      // would ring on the previous one's notification.
      set: { businessId: data.businessId, userId: data.userId, platform: data.platform ?? null, lastSeenAt: new Date() },
    })
    .returning();
  return row;
}

export async function getPushTokensForBusiness(businessId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(pushTokens).where(eq(pushTokens.businessId, businessId));
}

/** The phones of these logins, whichever business each is signed in to (our team's own phones, New feature 59). */
export async function getPushTokensForUsers(userIds: number[]) {
  const ids = Array.from(new Set(userIds.filter((n) => Number.isInteger(n) && n > 0)));
  const db = await getDb();
  if (!db || !ids.length) return [];
  return db.select().from(pushTokens).where(inList(pushTokens.userId, ids));
}

/** Every superadmin login: the people a customer's support message reaches at once. */
export async function getSuperAdmins() {
  const db = await getDb();
  if (!db) return [];
  return db.select({ id: users.id, email: users.email, name: users.name }).from(users).where(eq(users.isSuperAdmin, true));
}

/** Delete a token the push service told us is dead. Retrying a dead token for ever is
 *  how a sender ends up reporting deliveries nobody ever received. */
export async function deletePushToken(token: string) {
  const db = await getDb();
  if (!db) return;
  await db.delete(pushTokens).where(eq(pushTokens.token, token));
}

// ─── Notes (what the owner TELLS us, as opposed to what they upload) ──────────

/**
 * A note of his, or a page the crew keeps (by its status: NOTE_PAGE_KINDS), made through its store (G3.15,
 * entities/horizontal/note.ts): his note with its line on the record of changes; a kept page as its bookkeeping.
 */
export async function insertNote(data: import("../drizzle/schema").InsertNote) {
  const { NOTE, NOTE_STORE, NOTE_PAGE_STORE } = await import("./entities/horizontal/note");
  const { madeRow } = await import("./entities/store");
  const { businessId, ...rest } = { ...data, createdBy: data.createdBy ?? loginColumn() };
  const his = NOTE.covers({ status: rest.status ?? "active" });
  const store = his ? NOTE_STORE : NOTE_PAGE_STORE;
  return madeRow<import("../drizzle/schema").Note>(store, await store.add(businessId, his ? { status: "active", ...rest } : rest));
}

export async function getNotesByBusinessId(
  businessId: number,
  includeArchived = false,
  /**
   * Only the notes wanted, asked of the database rather than sifted here: the ones filed under a
   * subject (its key, or the key and more words), archived or not, or one by its id. A client
   * search was found by loading every note the business has, archived ones too, on every call:
   * over a thousand rows on an account with a long archive, several times a turn.
   */
  only?: { subject?: string; status?: "archived" | "open"; id?: number; subjectType?: string },
) {
  const { NOTE, NOTE_PAGE } = await import("./entities/horizontal/note");
  const { rowsOf } = await import("./entities/store");
  type NoteRow = typeof notes.$inferSelect;
  // What is about and its key are no searchable facts of a note: said on the same table.
  const where: SQL[] = [];
  if (only?.id != null) where.push(eq(notes.id, only.id));
  if (only?.subjectType) where.push(eq(notes.subjectType, only.subjectType));
  if (only?.subject) where.push(or(eq(notes.subjectKey, only.subject), sqlRaw`${notes.subjectKey} like ${`${only.subject} %`}`)!);
  let rows: NoteRow[];
  if (!includeArchived) {
    // His active notes only (an archived one asked for, with archived ones left out, is none).
    rows = only?.status === "archived" ? [] : await rowsOf<NoteRow>(NOTE, businessId, { status: ["active"] }, { where });
  } else {
    // Every row of the table, as before: his notes (active and archived) and the crew's kept pages (each by its contract).
    const mine = await rowsOf<NoteRow>(NOTE, businessId, only?.status ? { status: [only.status === "archived" ? "archived" : "active"] } : {}, { where });
    const pages = only?.status === "archived" ? [] : await rowsOf<NoteRow>(NOTE_PAGE, businessId, {}, { where });
    rows = [...mine, ...pages];
  }
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function updateNote(id: number, businessId: number, data: Partial<import("../drizzle/schema").InsertNote>) {
  // His note, through its store (G3.15): its words and its standing logged; where it came from its bookkeeping.
  const { NOTE_STORE } = await import("./entities/horizontal/note");
  const { wrote } = await import("./entities/store");
  wrote(await NOTE_STORE.write(businessId, id, data, { clear: nullsStated(data) }));
  // Archived here, not only through archiveNote: five callers archive notes directly (a
  // capped or forgotten search, NNN figures, rent links, tenant ops), and each left its
  // note in the search index, so recall could still quote something the owner dropped.
  // Imported lazily: the index imports this file.
  if ((data as { status?: string }).status === "archived") {
    void import("./retrieval/index").then((m) => m.removeSource(businessId, "note", id)).catch((e) => backgroundWriteFailed("search index removal of an archived note", e));
  }
}


/**
 * A reply that promised a picture gets the picture.
 *
 * A social post is drafted in one turn and its image is generated after the reply has
 * been written and persisted, so the reply's preview carried `imagePending: true` and
 * an empty `imageUrl` forever: the conversation said "generating" about an image that
 * had been sitting on the post row for an hour. This finds the reply rows whose previews
 * name that post and writes the picture onto them; the next feed read shows it.
 */
export async function patchFeedPreviewImage(
  businessId: number, kind: string, id: number, imageUrl: string | null,
): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db.select({ id: dashboardFeed.id, metadata: dashboardFeed.metadata })
    .from(dashboardFeed)
    .where(and(eq(dashboardFeed.businessId, businessId), eq(dashboardFeed.feedType, "assistant_message")))
    .orderBy(desc(dashboardFeed.id))
    .limit(120);
  let patched = 0;
  for (const row of rows) {
    const meta = (row.metadata ?? null) as { previews?: Array<Record<string, unknown>> } | null;
    if (!meta || !Array.isArray(meta.previews)) continue;
    let touched = false;
    const previews = meta.previews.map((pv) => {
      if (pv && pv.kind === kind && Number(pv.id) === id) {
        touched = true;
        return { ...pv, imageUrl: imageUrl ?? pv.imageUrl ?? null, imagePending: false };
      }
      return pv;
    });
    if (!touched) continue;
    await db.update(dashboardFeed).set({ metadata: { ...meta, previews } } as never).where(eq(dashboardFeed.id, row.id));
    patched += 1;
  }
  return patched;
}
