import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ─── Enum types ─────────────────────────────────────────────────────────────
// Postgres enums are global named types, so each is declared once here and then
// referenced by its column. Names are unique per logical enum.
export const userRoleEnum = pgEnum("user_role", ["user", "admin"]);
export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "active",
  "cancelled",
  "trialing",
  "past_due",
]);
export const businessIndustryEnum = pgEnum("business_industry", [
  "dental",
  "legal",
  "medical",
  "realestate",
  "restaurant",
  "retail",
  "other",
]);
export const aiTaskAgentTypeEnum = pgEnum("ai_task_agent_type", [
  "receptionist",
  "reputation",
  "marketer",
  "geo_seo",
  "web_assistant",
  // Vic (Sales & Win-back), speed-to-lead and win-back drafts land as
  // awaiting_approval tasks signed "sales". DB enum needs the value FIRST.
  "sales",
  "system",
]);
export const aiTaskStatusEnum = pgEnum("ai_task_status", [
  "pending",
  "awaiting_approval",
  "approved",
  "rejected",
  "completed",
  "escalated",
]);
export const aiTaskPriorityEnum = pgEnum("ai_task_priority", ["high", "medium", "low"]);
export const feedTypeEnum = pgEnum("feed_type", [
  "briefing",
  "task_update",
  "call_summary",
  "review_draft",
  "campaign_draft",
  "geo_report",
  "lead_captured",
  "am_resolution",
  "user_message",
  "assistant_message", // AI's conversational command-bar replies, shown in the feed, NOT a notification
  "partner_message",   // co-marketing: a partner proposed, replied, or confirmed, DOES ring the bell
]);
export const feedAgentTypeEnum = pgEnum("feed_agent_type", [
  "receptionist",
  "reputation",
  "marketer",
  "social",
  "geo_seo",
  // Labels the feed by the FEATURE the owner lands on, not the internal agent. Added
  // after relabelling microsite/paid-ads feed items: without the enum value the insert
  // fails the DB constraint and (being wrapped in a non-fatal try/catch) is silently
  // dropped, which is exactly how the "Review page" card vanished from chat.
  "microsites",
  "paid_ads",
  // The market tile's outreach receipts, lands on /co-marketing. Added when the
  // "Drafted an introduction" card hit this same constraint and vanished the same way.
  "co_marketing",
  "web_assistant",
  // Sam (Customer Service) signs Live Page chat receipts, lead capture and
  // escalations. Same constraint story as microsites/co_marketing above: the DB
  // enum needs the value FIRST (ALTER TYPE ... ADD VALUE) or inserts vanish.
  "customer_service",
  // Vic (Sales & Win-back) signs follow-up drafts and sends.
  "sales",
  // Ivy (Analyst) signs the numbers, readouts, weekly figures, review velocity. Same
  // rule as every value above: ADD VALUE on the DB before the first insert or it vanishes.
  "analyst",
  "system",
  "user",
  "account_manager",
  // Reed (Contracts) and Wren (Research). Added with a migration BEFORE the first
  // insert, per the rule every value above learned the hard way.
  //
  // Worth noting for the next one: an enum is the wrong shape for this. Adding a worker
  // should not need a database migration, and a Postgres enum value can never be removed.
  // This should become a varchar validated against shared/crew.ts. Logged, not done here.
  "contracts",
  "research",
]);
export const chatMessageRoleEnum = pgEnum("chat_message_role", ["user", "assistant"]);
export const reviewResponseStatusEnum = pgEnum("review_response_status", [
  "draft",
  "approved",
  "rejected",
  "posted",
]);
export const campaignTypeEnum = pgEnum("campaign_type", ["email", "sms", "social"]);
// "withdrawn" (G3.7): a campaign he took away is marked, never deleted (rule 5); every list leaves it out.
export const campaignStatusEnum = pgEnum("campaign_status", ["draft", "approved", "rejected", "sent", "scheduled", "withdrawn"]);
export const leadSourceEnum = pgEnum("lead_source", ["web_assistant", "audit_tool", "landing_page"]);
export const reviewRequestPlatformEnum = pgEnum("review_request_platform", [
  "google",
  "yelp",
  "healthgrades",
  "avvo",
  "zillow",
  "facebook",
  "tripadvisor",
]);
export const reviewRequestStatusEnum = pgEnum("review_request_status", [
  "sent",
  "opened",
  "clicked",
  "completed",
  "failed",
]);
export const activityActorTypeEnum = pgEnum("activity_actor_type", ["ai", "human", "system"]);
// "merged" (migration 0031, a user's #3551): a duplicate folded into the task that stays, its history kept there.
// Never done, never deleted; no list or count shows it (records/horizontal.ts task merge).
export const taskStatusEnum = pgEnum("task_status", ["pending", "in_progress", "done", "escalated", "merged", "cancelled"]);
export const socialPostPlatformEnum = pgEnum("social_post_platform", [
  "google",
  "facebook",
  "twitter",
  "instagram",
  "yelp",
]);
export const socialPostStatusEnum = pgEnum("social_post_status", [
  "draft",
  "approved",
  "queued",
  "posted",
  "failed",
  "manual_required",
]);
export const supportSessionStatusEnum = pgEnum("support_session_status", [
  "active",
  "escalated",
  "closed",
]);
export const supportMessageRoleEnum = pgEnum("support_message_role", ["visitor", "ai", "agent"]);

// Reusable timestamp helpers (timestamptz, returning JS Date objects)
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

// ─── Users ────────────────────────────────────────────────────────────────────
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }),
  role: userRoleEnum("role").default("user").notNull(),
  isSuperAdmin: boolean("isSuperAdmin").default(false).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  lastSignedIn: ts("lastSignedIn").defaultNow().notNull(),
  stripeCustomerId: varchar("stripeCustomerId", { length: 255 }),
  stripeSubscriptionId: varchar("stripeSubscriptionId", { length: 255 }),
  subscriptionStatus: subscriptionStatusEnum("subscriptionStatus").default("trialing"),
  trialEndsAt: ts("trialEndsAt"),
  /*
   * HIS NOTIFICATION CHOICES, TYPED (the owner's phone redesign, 10-22; migration 0140; mobile.setNotifyPrefs writes them, push.ts
   * sendPush reads them). Each kind on (true) or off (false); null while he has never chosen, and then it is sent as before. The
   * daily question's time; quiet hours (both null: none), which may run past midnight; the zone those times are in.
   */
  notifyWaiting: boolean("notifyWaiting"),
  notifyWorkDone: boolean("notifyWorkDone"),
  notifyReminder: boolean("notifyReminder"),
  notifyKnowledgePrompt: boolean("notifyKnowledgePrompt"),
  notifyDailyAt: time("notifyDailyAt"),
  notifyQuietFrom: time("notifyQuietFrom"),
  notifyQuietTo: time("notifyQuietTo"),
  notifyTimezone: varchar("notifyTimezone", { length: 64 }),
  notifyPrefsAt: ts("notifyPrefsAt"),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ─── Businesses ───────────────────────────────────────────────────────────────
export const businesses = pgTable("businesses", {
  id: serial("id").primaryKey(),
  userId: integer("userId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  industry: businessIndustryEnum("industry").default("other").notNull(),
  website: varchar("website", { length: 512 }),
  phone: varchar("phone", { length: 32 }),
  email: varchar("email", { length: 320 }), // business contact email, used as Reply-To on outbound mail
  /** When he was first shown who his emails are signed as, and when he confirmed it (his yes after that, or a Settings save; L133, 0163). */
  senderAskedAt: ts("senderAskedAt"),
  senderConfirmedAt: ts("senderConfirmedAt"),
  address: text("address"),
  googlePlaceId: varchar("googlePlaceId", { length: 255 }),
  knowledgeBase: text("knowledgeBase"), // plain-text description used by AI agents
  // Memory bookkeeping (auto-capture + compaction of knowledgeBase, see server/memory.ts)
  knowledgeBaseUpdatedAt: ts("knowledgeBaseUpdatedAt"), // last time memory changed (auto-capture or explicit)
  knowledgeBaseSummarizedAt: ts("knowledgeBaseSummarizedAt"), // last compaction (gates re-compaction)
  knowledgeBasePrev: text("knowledgeBasePrev"), // previous version, for one-step recovery from a bad compaction
  crewMemory: text("crewMemory"), // auto-captured facts the crew LEARNS (kept separate from the owner-written description so "Enrich from website" can't wipe it)
  // This business's PROFILE at the social connector (Zernio). A profile is their unit
  // of multi-tenancy, "one profile per customer", and every connected account lives
  // inside one. Created lazily the first time an owner connects an account.
  //
  // ⚠️ Zernio validates an accountId against the WHOLE TEAM, not against a profile
  // (their words). So the profile alone does NOT isolate tenants, our own mapping
  // does, by only ever resolving account ids from THIS business's own rows. Storing
  // the profile here keeps that mapping single-tenant by construction.
  socialProfileId: varchar("socialProfileId", { length: 64 }),
  // Identity-drift notice (server/businessIdentity.ts). The crew asks the owner to
  // reconcile notes that contradict their real record, but a prompt that fires on
  // every reply is worse than the bug, so it is hard rate-limited and permanently
  // dismissible. `AskedAt` throttles; `DismissedAt` means "stop asking, I know".
  identityNoticeAskedAt: ts("identityNoticeAskedAt"),
  identityNoticeDismissedAt: ts("identityNoticeDismissedAt"),
  websiteSummary: text("websiteSummary"), // (deprecated) old auto-summary; superseded by on-command Enrich into knowledgeBase
  descriptionEnrichedAt: ts("descriptionEnrichedAt"), // when the description was last AI-enriched (for the "Enriched on …" label)
  geoScore: integer("geoScore").default(0), // 0-100 GEO visibility score
  geoScoreUpdatedAt: ts("geoScoreUpdatedAt"),
  // Google Business Profile OAuth
  gmbAccessToken: text("gmbAccessToken"),
  gmbRefreshToken: text("gmbRefreshToken"),
  gmbAccountId: varchar("gmbAccountId", { length: 255 }),
  gmbLocationId: varchar("gmbLocationId", { length: 255 }),
  gmbConnectedAt: ts("gmbConnectedAt"),
  accountManagerId: integer("accountManagerId"), // assigned admin user
  logoUrl: text("logoUrl"), // S3 URL for business logo
  // ── Receptionist persona (used by the voice agent) ──
  receptionistName: varchar("receptionistName", { length: 120 }), // e.g. "Maya". Falls back to a generated name.
  receptionistGreeting: text("receptionistGreeting"), // custom opening line; falls back to a default greeting
  receptionistVoice: varchar("receptionistVoice", { length: 64 }), // Twilio <Say> voice, e.g. "Polly.Joanna"
  // Live transfer target when the caller asks for a human. MUST be a different
  // line than the forwarded business number, or the transfer loops back to us.
  humanHandoffPhone: varchar("humanHandoffPhone", { length: 32 }),
  // Dedicated Twilio number assigned to this business (dedicated-number model).
  // When set, an inbound call to this number resolves to this business with 100%
  // reliability, no dependency on the carrier passing ForwardedFrom.
  twilioNumber: varchar("twilioNumber", { length: 32 }),
  // ── Onboarding profile (collected by the onboarding wizard) ──
  vertical: varchar("vertical", { length: 120 }), // fine-grained type: "gym", "salon", "music venue", "motel"…
  // MOVED (0045): the opening hours are typed rows of businessHours (a day's opening and closing minute, a closed day, a
  // closure's days, a line of his own words). Kept in the database until the contract step; never selected (businessRow.ts).
  hours: jsonb("hours"),
  googleRating: varchar("googleRating", { length: 8 }), // e.g. "4.6" (display)
  googleReviewCount: integer("googleReviewCount"),
  // "Lapsed" window for win-back, set by the OWNER, a gym might pick 14 days, a dentist 180,
  // a mechanic 365. A customer counts as lapsed once their last visit is older than this.
  winbackLapseDays: integer("winbackLapseDays").default(90).notNull(),
  // The discovery queries this business's GEO score is measured against, frozen.
  //
  // They used to be regenerated by an LLM on every run. Different queries meant a different
  // mention count meant a different score, the same business scored 75 and then 95 minutes
  // apart with nothing changed. A number that moves on its own teaches an owner to ignore
  // the number, which is worse than showing none. Frozen, the score moves only when their
  // actual visibility moves, and two runs are finally comparable.
  // MOVED (0045): the frozen questions are typed rows of geoQueries. Kept until the contract step; never selected.
  geoQueries: jsonb("geoQueries"),
  geoQueriesAt: ts("geoQueriesAt"),
  googlePhotoUrl: text("googlePhotoUrl"), // hero photo pulled from Places
  serviceRadiusMiles: integer("serviceRadiusMiles").default(5),
  brandTone: varchar("brandTone", { length: 48 }), // friendly | professional | playful | luxury …
  imageStyleMemory: text("imageStyleMemory"), // AI-learned visual taste, distilled from image feedback/ratings; injected into every image prompt
  // ── Brand Kit (owner-set, in Settings), used across designs, posters, menus… ──
  brandColorPrimary: varchar("brandColorPrimary", { length: 16 }), // hex, e.g. #4f46e5, main brand color
  brandColorSecondary: varchar("brandColorSecondary", { length: 16 }), // hex, accent/support color
  // MOVED (G3.15b, copied again by 0045): the team is typed rows of teamMembers. Kept until the contract step; never selected.
  team: jsonb("team"),
  brandStyleNotes: text("brandStyleNotes"), // owner's free-text style/vibe ("modern, bold, photos of real members"), feeds design + image prompts (distinct from the AI-learned imageStyleMemory)
  // MOVED (0045): how the business sounds is the voice* columns below. Kept until the contract step; never selected.
  voiceProfile: jsonb("voiceProfile"),
  signalsSyncedAt: ts("signalsSyncedAt"), // last channel-signals sync (Brain B3)
  gmbReviewsSyncedAt: ts("gmbReviewsSyncedAt"), // last automatic Google review pull (scheduler)
  // MOVED (0045): the weekly learnings are typed rows of businessLearnings. Kept until the contract step; never selected.
  learnings: jsonb("learnings"),
  /**
   * WHAT WAS READ TO WRITE THE WEBSITE, KEPT WHOLE. Document, not a fact: the raw reads of his own website and of the public
   * web (siteSources.ts text, publicText, publicSources; siteCrawl.ts pages and structured lines), handed to the writer
   * whole and never read for a value. Every value read from those reads (when, which address, what failed, the photos and
   * social links found, blocked, pages drawn by script) is its own column below (0045). Its parts from before G3.14c
   * (draft, live, draftAt, publishedAt, history) were copied into siteDraft..siteHistory.
   */
  siteContent: jsonb("siteContent"),
  /**
   * THE WEBSITE, IN TYPED PARTS (G3.14c; entities/horizontal/website.ts): the draft and when it was written, what is live
   * and when it went, and the versions it replaced. Written only through the website's store; siteContent keeps what was
   * read to write it (sources) and his own site read whole (crawl). Additive: siteContent's old parts are left as they were.
   */
  // Document, not a fact: the website's words and photos as laid out (a page document, rendered whole; its dates are the typed columns beside it).
  siteDraft: jsonb("siteDraft"),
  siteDraftAt: ts("siteDraftAt"),
  // Document, not a fact: what is live, as laid out (a page document, rendered whole).
  siteLive: jsonb("siteLive"),
  sitePublishedAt: ts("sitePublishedAt"),
  /** HIS SITE'S ADDRESS (0174, the owner 10-25: readable URLs): the words of /<siteSlug>/, made from the business name, unique across
   *  every account and never one of the app's own paths; his to change in Settings. sitePriorSlugs: the ones it had before, each
   *  answering with a redirect to this one, so an address he gave out keeps working. */
  siteSlug: varchar("siteSlug", { length: 80 }),
  sitePriorSlugs: text("sitePriorSlugs").array(),
  // Document, not a fact: the versions that were live before, kept verbatim for the record and never read for a value.
  siteHistory: jsonb("siteHistory"),
  // ── What was read to write the website (0045; was inside siteContent), each value typed ──
  /** When his own website was last read whole (siteCrawl.ts), and the address read, as normalised. */
  siteCrawledAt: ts("siteCrawledAt"),
  siteCrawlAddress: text("siteCrawlAddress"),
  /** That read was refused by his site (it blocks readers). */
  siteCrawlBlocked: boolean("siteCrawlBlocked"),
  /** How many pages of that read were drawn by script (opened in the browser). */
  siteCrawlRendered: integer("siteCrawlRendered"),
  /** When the website's sources were last gathered (siteSources.ts), and his website's address then. */
  siteSourcesAt: ts("siteSourcesAt"),
  siteSourcesAddress: text("siteSourcesAddress"),
  /** The reads that failed then (siteSources.ts SourceRead), read again on the next ask. */
  siteSourcesFailed: text("siteSourcesFailed").array(),
  /** The photos copied from his own website into the library: our addresses. */
  siteSourcePhotos: text("siteSourcePhotos").array(),
  /** HIS ANSWER ON OUTSIDE SOURCES (tracker 21-25 W1; build_website's ownSources, webContent, foundPhotos): the web addresses he says are
   *  his own; his yes to the web lookup's content and to photos from those sources (null: not said); when, and which login said it. */
  siteSourcesHis: text("siteSourcesHis").array(),
  siteWebContentYes: boolean("siteWebContentYes"),
  siteFoundPhotosYes: boolean("siteFoundPhotosYes"),
  siteSourcesSaidAt: ts("siteSourcesSaidAt"),
  siteSourcesSaidBy: integer("siteSourcesSaidBy"),
  /** The template and version it is drawn with (2.12, 0232): classic / 2026-11 for every one made before. */
  drawnTemplate: varchar("drawnTemplate", { length: 24 }),
  drawnVersion: varchar("drawnVersion", { length: 16 }),
  /** His social profiles as his website links them, one address each. */
  sourceInstagram: text("sourceInstagram"),
  sourceFacebook: text("sourceFacebook"),
  sourceLinkedin: text("sourceLinkedin"),
  sourceX: text("sourceX"),
  sourceYoutube: text("sourceYoutube"),
  sourceTiktok: text("sourceTiktok"),
  sourceYelp: text("sourceYelp"),
  // MOVED (0045) to the typed columns that follow each. Kept until the contract step; never selected (businessRow.ts).
  brandPhotos: jsonb("brandPhotos"),
  goals: jsonb("goals"),
  toolsUsed: jsonb("toolsUsed"),
  toolsWanted: jsonb("toolsWanted"),
  preferredChannels: jsonb("preferredChannels"),
  languages: jsonb("languages"),
  /** His brand kit's photos and videos (Settings), each by its address, in the order he added them (0045; was brandPhotos). */
  brandPhotoUrls: text("brandPhotoUrls").array(),
  /** The goals he picked at onboarding, by key (0045; was goals). */
  goalKeys: text("goalKeys").array(),
  /** The tools he already uses, as the onboarding list names them (0045; was toolsUsed). */
  toolsInUse: text("toolsInUse").array(),
  /** What he wants help with, by key (0045; was toolsWanted). */
  helpWantedKeys: text("helpWantedKeys").array(),
  /** How he likes customers reached: by text, by email (0045; was preferredChannels). */
  prefersSms: boolean("prefersSms"),
  prefersEmail: boolean("prefersEmail"),
  /** The languages his customers are served in, by code (en, es, ...) (0045; was languages). */
  languageCodes: text("languageCodes").array(),
  // ── How the business sounds (Brain B1, server/voiceProfile.ts; 0045, was voiceProfile) ──
  voiceTone: text("voiceTone").array(),
  voicePhrasesUse: text("voicePhrasesUse").array(),
  voicePhrasesAvoid: text("voicePhrasesAvoid").array(),
  voiceAudience: text("voiceAudience"),
  voiceForbiddenClaims: text("voiceForbiddenClaims").array(),
  voiceSignoff: text("voiceSignoff"),
  /** Lessons from his own edits, oldest first. */
  voiceLessons: text("voiceLessons").array(),
  voiceUpdatedAt: ts("voiceUpdatedAt"),
  onboardingStep: integer("onboardingStep").default(0), // furthest wizard step reached
  onboardingCompletedAt: ts("onboardingCompletedAt"),
  // The owner's IANA timezone, captured from the browser on chat turns (never asked in a
  // form). Null until their first visit after this ships; scheduling falls back to
  // BUSINESS_TZ (Pacific) until then.
  timezone: varchar("timezone", { length: 64 }),
  /** His setting to tell search engines (IndexNow) when a page of his site changes (0164): reaches outside; off until he turns it on. */
  searchPingOn: boolean("searchPingOn").notNull().default(false),
  /** A listing not seen in this many weeks is stale (the owner, 10-24: 4; plan item a, 0184). His to change. */
  staleListingWeeks: integer("staleListingWeeks").notNull().default(4),
  /** READ MY REPORTS OVERNIGHT (plan item d, 0188): his setting, off unless he says. On, a report or flyer he adds (any way: a screen,
   *  the phone, email) is read after hours instead of at once (businessDocuments.readAfter), from readTonightHour, his own time. */
  readReportsTonight: boolean("readReportsTonight").notNull().default(false),
  readTonightHour: integer("readTonightHour").notNull().default(22), // his night runs from it until 6 AM (readTonight.ts NIGHT_ENDS_HOUR)
  // When the daily briefing last went out, the double-send guard for the scheduler job.
  lastBriefingAt: ts("lastBriefingAt"),
  // ── Live Page (publish-by-chat), see server/livePage.ts ──
  // Blocks the owner publishes from the Assistant ("publish this offer on my page").
  // Array of { id, kind: "offer"|"announcement"|"update", title, body, publishedAt,
  // expiresAt? }, newest first. NULL until the first publish. Rendered publicly at
  // /p/:businessId and, iframe-able, at /embed/page/:businessId (server/livePagePublic.ts).
  // MOVED (0045): the Live Page's blocks are typed rows of liveBlocks. Kept until the contract step; never selected.
  livePageBlocks: jsonb("livePageBlocks"),
  // ── Keyword map (catalog row 7), see server/goalActions/keywords.ts ──
  // The business's target search phrases: its own services × the areas it says it serves,
  // plus the real questions the GEO probe asks engines. { generatedAt, services, areas,
  // phrases: [{ service, phrase, area }], askedOfEngines }. Read by on-page rewrites (row 9)
  // so a page is pointed at a phrase the business chose, not one the model made up. NULL
  // until the crew has built one.
  // MOVED (0045): the keyword map is the keyword* columns below and the typed rows of keywordPhrases. Kept until the contract step; never selected.
  keywordMap: jsonb("keywordMap"),
  /** When the keyword map was built, its services and areas (his own words), the questions the scan asks the engines, and the message every piece carries (his words). */
  keywordMapAt: ts("keywordMapAt"),
  keywordServices: text("keywordServices").array(),
  keywordAreas: text("keywordAreas").array(),
  keywordAskedOfEngines: text("keywordAskedOfEngines").array(),
  keywordMessage: text("keywordMessage"),
  // ── Recall intervals (catalog row 116), see server/goalActions/recall.ts ──
  // How long between visits, per service: { defaultDays, byService: { "Hygiene": 182 } }.
  // "Due" is measured from the patient's REAL last appointment of that service, so this is
  // the only number the recall engine takes from the owner. NULL = the six-month default.
  // MOVED (0045): recallDefaultDays below and the typed rows of recallIntervals. Kept until the contract step; never selected.
  serviceIntervals: jsonb("serviceIntervals"),
  /** Days between visits by default (none: the six-month default); per service: recallIntervals. */
  recallDefaultDays: integer("recallDefaultDays"),
  // ── Referral program (catalog row 108), see server/referrals.ts ──
  // { give, get, startedAt }: what the friend gets and what the referrer gets, in the
  // OWNER'S words. NULL = no program, and the crew never invents the terms.
  // MOVED (0045) to referralGive, referralGet, referralStartedAt. Kept until the contract step; never selected.
  referralProgram: jsonb("referralProgram"),
  /** What the friend gets and what the referrer gets, in his words, and when the program started. */
  referralGive: text("referralGive"),
  referralGet: text("referralGet"),
  referralStartedAt: ts("referralStartedAt"),
  // ── The account's own repair approval limit (repairLimit.ts) ──
  // A vendor's quote over it waits for his yes. NULL = none of his own (the server's
  // REPAIR_APPROVAL_USD applies when set). When it was last changed, and how ("said" in
  // chat or "settings"): a limit changed in words approves no quote for ten minutes.
  repairApprovalOver: doublePrecision("repairApprovalOver"),
  repairApprovalChangedAt: ts("repairApprovalChangedAt"),
  repairApprovalBy: varchar("repairApprovalBy", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

/**
 * THE JSON COLUMNS WHOSE VALUES MOVED TO TYPED HOMES (0045_business_values; the owner's rule 14). Each stays in the database
 * until the contract step (his yes), and none is selected, read or written: a business row is read through businessRow.ts,
 * which leaves them out, so a reader of one does not compile.
 */
export const MOVED_BUSINESS_JSON = ["hours", "geoQueries", "team", "voiceProfile", "learnings", "brandPhotos", "goals", "toolsUsed", "toolsWanted", "preferredChannels", "languages", "livePageBlocks", "keywordMap", "serviceIntervals", "referralProgram"] as const;
export type MovedBusinessJson = (typeof MOVED_BUSINESS_JSON)[number];
/**
 * A business row as read (businessRow.ts): its typed columns, its opening hours as lines made from its businessHours rows,
 * and its weekly learnings (businessLearnings rows, oldest first).
 */
export type Business = Omit<typeof businesses.$inferSelect, MovedBusinessJson> & { openingHours: string[]; weeklyLearnings: Array<{ day: string; note: string | null }> };
export type InsertBusiness = Omit<typeof businesses.$inferInsert, MovedBusinessJson>;

/**
 * HIS OPENING HOURS, ONE TYPED ROW PER LINE (0045; were businesses.hours, Google's weekday_text lines). A row is one of:
 *  - a day's opening: its weekday, opening and closing as minutes after midnight (a split day has a row per shift; a day open
 *    round the clock opens at 0 and closes at 1440), or closed all day; his words after a shift's times kept as written in
 *    its note ("by appointment");
 *  - a closure: the first day closed, and the last day of a run;
 *  - a line of his own words that names no day ("Member access 24/7", a closure he wrote in words).
 * In order (position). A week rewritten marks the rows it replaces (removedAt) and adds new ones: nothing is deleted (rule 5).
 */
export const businessHours = pgTable("businessHours", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull().references(() => businesses.id),
  position: integer("position").notNull(),
  /** Monday .. Sunday (hoursEdit.ts DAYS). */
  weekday: varchar("weekday", { length: 9 }),
  opensMinute: integer("opensMinute"),
  closesMinute: integer("closesMinute"),
  closedAllDay: boolean("closedAllDay"),
  closedOn: date("closedOn"),
  /** How exact closedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  closedOnPrecision: varchar("closedOnPrecision", { length: 8 }),
  closedUntil: date("closedUntil"),
  /** How exact closedUntil is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  closedUntilPrecision: varchar("closedUntilPrecision", { length: 8 }),
  note: text("note"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  positionUq: uniqueIndex("businessHours_business_position_uq").on(t.businessId, t.position),
}));
export type BusinessHoursRow = typeof businessHours.$inferSelect;

/**
 * THE QUESTIONS HIS VISIBILITY SCORE IS MEASURED AGAINST, FROZEN ON THE FIRST RUN (0045; were businesses.geoQueries): each
 * question's words, its kind, and on a category question the phrase a customer would write in a review, as Claude gave it.
 */
export const geoQueriesTable = pgTable("geoQueries", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull().references(() => businesses.id),
  position: integer("position").notNull(),
  text: text("text").notNull(),
  /** category | intent | comparison | brand (geoEngines.ts GeoQueryKind). */
  kind: varchar("kind", { length: 16 }).notNull(),
  reviewPhrase: text("reviewPhrase"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  positionUq: uniqueIndex("geoQueries_business_position_uq").on(t.businessId, t.position),
}));
export type GeoQueryRow = typeof geoQueriesTable.$inferSelect;

/**
 * WHAT HIS OWN RESULTS TAUGHT THE CREW, ONE NOTE A WEEK (Brain B4, server/learning.ts; 0045, were businesses.learnings): the
 * day it was learned and the note (none: a quiet week, which only moves the clock). Only added to.
 */
export const businessLearnings = pgTable("businessLearnings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull().references(() => businesses.id),
  position: integer("position").notNull(),
  day: date("day").notNull(),
  /** How exact day is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  dayPrecision: varchar("dayPrecision", { length: 8 }),
  note: text("note"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  positionUq: uniqueIndex("businessLearnings_business_position_uq").on(t.businessId, t.position),
}));
export type BusinessLearningRow = typeof businessLearnings.$inferSelect;

/**
 * A DATED BLOCK ON HIS LIVE PAGE (server/livePage.ts; 0045, were businesses.livePageBlocks): its own key, its kind, its title
 * and words, when it went live and when it drops off. Taken down: marked (removedAt), never deleted (rule 5).
 */
export const liveBlocksTable = pgTable("liveBlocks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull().references(() => businesses.id),
  position: integer("position").notNull(),
  /** The block's own key (a re-publish of the same key edits it in place). */
  blockKey: varchar("blockKey", { length: 64 }).notNull(),
  /** offer | announcement | update. */
  kind: varchar("kind", { length: 16 }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  publishedAt: ts("publishedAt").notNull(),
  expiresAt: ts("expiresAt"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  positionUq: uniqueIndex("liveBlocks_business_position_uq").on(t.businessId, t.position),
}));
export type LiveBlockRow = typeof liveBlocksTable.$inferSelect;

/**
 * ONE TARGET PHRASE OF HIS KEYWORD MAP (goalActions/keywords.ts, keywordPlan.ts; 0045, were businesses.keywordMap.phrases):
 * the service, the area (none: a near-me phrase) and the phrase. Dropped from the plan: marked (removedAt), never deleted.
 */
export const keywordPhrases = pgTable("keywordPhrases", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull().references(() => businesses.id),
  position: integer("position").notNull(),
  service: text("service").notNull(),
  area: text("area"),
  phrase: text("phrase").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  positionUq: uniqueIndex("keywordPhrases_business_position_uq").on(t.businessId, t.position),
}));
export type KeywordPhraseRow = typeof keywordPhrases.$inferSelect;

/**
 * HOW LONG BETWEEN VISITS FOR ONE SERVICE (goalActions/recall.ts; 0045, were businesses.serviceIntervals.byService): the
 * service by its name and the days. The default is businesses.recallDefaultDays. A service set again moves its own row; one
 * taken back is marked (removedAt), never deleted.
 */
export const recallIntervals = pgTable("recallIntervals", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull().references(() => businesses.id),
  position: integer("position").notNull(),
  service: text("service").notNull(),
  days: integer("days").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  positionUq: uniqueIndex("recallIntervals_business_position_uq").on(t.businessId, t.position),
}));
export type RecallIntervalRow = typeof recallIntervals.$inferSelect;

// ─── Strategy: the plan generated at onboarding; two humans can add to it ──────
export const strategies = pgTable("strategies", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  summary: text("summary"), // one-paragraph plain-English plan overview
  status: varchar("status", { length: 24 }).default("active").notNull(), // active | archived
  createdBy: varchar("createdBy", { length: 16 }).default("ai").notNull(), // ai | owner | engineer
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export type Strategy = typeof strategies.$inferSelect;
export type InsertStrategy = typeof strategies.$inferInsert;

// Individual plays in a strategy, each maps to one Cram capability.
export const strategyItems = pgTable("strategyItems", {
  id: serial("id").primaryKey(),
  strategyId: integer("strategyId").notNull(),
  businessId: integer("businessId").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  tool: varchar("tool", { length: 48 }), // receptionist | reviews | reviewRequests | campaigns | geo | social | microsite | ads
  priority: varchar("priority", { length: 16 }).default("medium").notNull(), // urgent | high | medium | low
  status: varchar("status", { length: 24 }).default("suggested").notNull(), // suggested | active | done | dismissed
  addedBy: varchar("addedBy", { length: 16 }).default("ai").notNull(), // ai | owner | engineer
  sortOrder: integer("sortOrder").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
});

export type StrategyItem = typeof strategyItems.$inferSelect;
export type InsertStrategyItem = typeof strategyItems.$inferInsert;

// ─── AI Tasks ─────────────────────────────────────────────────────────────────
export const aiTasks = pgTable("aiTasks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  agentType: aiTaskAgentTypeEnum("agentType").notNull(),
  title: varchar("title", { length: 512 }).notNull(),
  description: text("description"),
  status: aiTaskStatusEnum("status").default("pending").notNull(),
  priority: aiTaskPriorityEnum("priority").default("medium").notNull(),
  payload: jsonb("payload"), // flexible data bag for agent-specific data
  resolvedBy: integer("resolvedBy"), // account manager user id
  resolvedAt: ts("resolvedAt"),
  resolvedNote: text("resolvedNote"),
  /** A step a file's background import held: the upload it was read from (D2, 0087). A conversation turn of his that writes
   *  with that upload opened sets it aside (heldSteps.ts conversationWroteFrom): one writer per upload. */
  fromUploadId: integer("fromUploadId"),
  /** The event this held item was made from (website item 2, 0166): just_listed or just_leased, and the deal's #id. Read at his yes. */
  madeFromKind: varchar("madeFromKind", { length: 24 }),
  madeFromId: integer("madeFromId"),
  /** When it was withdrawn because its event no longer stands (the win undone, the listing off his site): a mark, never a delete. */
  withdrawnAt: ts("withdrawnAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export type AiTask = typeof aiTasks.$inferSelect;
export type InsertAiTask = typeof aiTasks.$inferInsert;

// ─── Dashboard Feed ───────────────────────────────────────────────────────────
export const dashboardFeed = pgTable("dashboardFeed", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId"), // optional link to an aiTask
  feedType: feedTypeEnum("feedType").notNull(),
  content: text("content").notNull(), // natural-language content shown in feed
  agentType: feedAgentTypeEnum("agentType").notNull(),
  isRead: boolean("isRead").default(false).notNull(),
  metadata: jsonb("metadata"), // extra structured data
  // The goal (missions.id) this turn/receipt belongs to. Null = the ad-hoc chat lane.
  // Powers the goal-scoped Assistant view and goal tags in the Activity Log; the two
  // lanes are projections of this one table and are never rendered interleaved.
  missionId: integer("missionId"),
  /** The conversation this row belongs to. Null: the one conversation every account has
   *  today. Threads set it; nothing reads across threads (PLAN-threads.md). */
  threadId: integer("threadId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizMissionIdx: index("dashboardFeed_business_mission_idx").on(t.businessId, t.missionId),
}));

export type DashboardFeedItem = typeof dashboardFeed.$inferSelect;
export type InsertDashboardFeedItem = typeof dashboardFeed.$inferInsert;

// ─── People on an account (New feature 83) ────────────────────────────────────
/**
 * Who may sign in to an account, and as what. The account holder (`businesses.userId`) has a
 * row too, role "owner", so this table is the whole list; code still treats the account
 * holder as the owner if their row is missing. A login is on at most one account.
 *
 * `role` is a name looked up in server/access.ts, which says what each role may do. A new role
 * is a new entry there, not a new column here.
 *
 * Removing a person sets `removedAt` and deletes their login; the row stays so their name is
 * still shown on what they did.
 */
export const accountMembers = pgTable("accountMembers", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  userId: integer("userId").notNull(),
  role: varchar("role", { length: 32 }).default("member").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  addedBy: integer("addedBy"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({
  userUq: uniqueIndex("accountMembers_user_uq").on(t.userId),
  bizIdx: index("accountMembers_business_idx").on(t.businessId),
}));
export type AccountMember = typeof accountMembers.$inferSelect;

/**
 * A sign-up link the owner made for one person. Only a hash of the code is kept; the link is
 * shown once, to the owner. It works once and stops working at `expiresAt`.
 */
export const accountInvites = pgTable("accountInvites", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  role: varchar("role", { length: 32 }).default("member").notNull(),
  codeHash: varchar("codeHash", { length: 64 }).notNull(),
  invitedBy: integer("invitedBy"),
  expiresAt: ts("expiresAt").notNull(),
  usedAt: ts("usedAt"),
  cancelledAt: ts("cancelledAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  codeUq: uniqueIndex("accountInvites_code_uq").on(t.codeHash),
  bizIdx: index("accountInvites_business_idx").on(t.businessId),
}));
export type AccountInvite = typeof accountInvites.$inferSelect;

// ─── Chat Messages ────────────────────────────────────────────────────────────
export const chatMessages = pgTable("chatMessages", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  role: chatMessageRoleEnum("role").notNull(),
  content: text("content").notNull(),
  /** What rides on a reply beyond its words: `{ cards }`, the same shape the feed row
   *  carries. The chat-first shell renders from this table, and without it every card,
   *  the LOI's Download among them, was invisible there. */
  metadata: jsonb("metadata"),
  /** The conversation this message belongs to. Null: the one conversation every account
   *  has today, so every message stored before threads keeps working unchanged. */
  threadId: integer("threadId"),
  /** The login that typed it (New feature 83). Null on the crew's own words and on every
   *  message from before an account could have several people. */
  userId: integer("userId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizThreadIdx: index("chatMessages_business_thread_idx").on(t.businessId, t.threadId),
}));

/**
 * What a conversation remembers between turns that is not a record: the list on screen,
 * the filter behind it, the book written last (server/conversationState.ts). One row per
 * conversation per key. `thread` 0 is the one conversation every account has today.
 */
export const conversationState = pgTable("conversationState", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  thread: integer("thread").default(0).notNull(),
  key: varchar("key", { length: 64 }).notNull(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updatedAt").defaultNow().notNull(),
}, (t) => ({
  convKeyUq: uniqueIndex("conversationState_business_thread_key_uq").on(t.businessId, t.thread, t.key),
}));

/**
 * THE LISTS SHOWN IN A CONVERSATION, ONE ROW PER RECORD (item 2.8, one resolver + context; migration 0227): written when a list is
 * printed under an answer (turnPayload.ts addTurnPrinted), read only by the resolver (server/resolver.ts) for "the second one". The
 * current list is the rows of the latest shownAt, last listNo, of a conversation. Rows are never changed or deleted: a new list is
 * new rows, so a restart or another server reads the same list.
 */
export const shownListRows = pgTable("shownListRows", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The conversation (chatThreads.id); 0 the one every account has. */
  thread: integer("thread").default(0).notNull(),
  shownAt: ts("shownAt").notNull(),
  /** The list's order among the lists printed in that answer. */
  listNo: integer("listNo").notNull(),
  /** The record's place in the list, from 1, as printed. */
  position: integer("position").notNull(),
  /** The registry kind of the records listed. */
  kind: varchar("kind", { length: 64 }).notNull(),
  recordId: integer("recordId").notNull(),
}, (t) => ({
  convShownIdx: index("shownListRows_conv_shown_idx").on(t.businessId, t.thread, t.shownAt),
}));

/**
 * WHAT A CONVERSATION SUMMARY NAMES, ONE ROW PER MENTION (item 2.8, IMPACT-2.8 section 9; migration 0227): a mention whose record
 * exists keeps its kind and #id (onFile true, said null); one with no record keeps only his words for it (said, onFile false), never a
 * value of a record (desk 1co). Written by conversationSummary.ts with the summary row it belongs to (notes.id); a summary written before
 * 2.8 has none.
 */
export const summaryMentions = pgTable("summaryMentions", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  noteId: integer("noteId").notNull(),
  said: text("said"),
  kind: varchar("kind", { length: 64 }),
  recordId: integer("recordId"),
  onFile: boolean("onFile").notNull(),
}, (t) => ({
  noteIdx: index("summaryMentions_note_idx").on(t.noteId),
}));

/**
 * A conversation. Created by the first message sent into it, never by pressing New chat,
 * so the list never fills with empty threads (PLAN-threads.md). The title is the owner's
 * own first message, trimmed, never a summary a model wrote. Thread 0, the conversation
 * every account had before threads, has no row: its messages carry a null threadId.
 */
export const chatThreads = pgTable("chatThreads", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  title: varchar("title", { length: 200 }).notNull(),
  /** Whose conversation it is (New feature 83): each person on an account has their own list.
   *  Null: opened before an account could have several people, so the account holder's. */
  userId: integer("userId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  lastAt: ts("lastAt").defaultNow().notNull(),
}, (t) => ({
  bizLastIdx: index("chatThreads_business_last_idx").on(t.businessId, t.lastAt),
}));

export type ChatMessage = typeof chatMessages.$inferSelect;
export type InsertChatMessage = typeof chatMessages.$inferInsert;

// ─── Reviews ──────────────────────────────────────────────────────────────────
export const reviews = pgTable("reviews", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  reviewerName: varchar("reviewerName", { length: 255 }),
  // 1-5. EMPTY WHEN THE SITE GAVE NO STARS (G3.9, rule 3): never a figure made up for it; every reader says "no stars
  // given" and leaves it out of averages and star counts (shared/reviewWords.ts). drizzle/pending/g39-review-rating.sql.
  rating: integer("rating"),
  reviewText: text("reviewText"),
  platform: varchar("platform", { length: 64 }).default("google"),
  externalId: varchar("externalId", { length: 255 }), // google review id
  /**
   * A REVIEW MADE TO SHOW HOW THE PAGE WORKS, NOT WRITTEN BY A CUSTOMER (G3.9, 10-17): typed, so every count, average,
   * report and drafting path leaves it out by this column (it stays on the Reputation page with its Sample badge). Copied
   * once from the old text mark externalId = 'sample' (drizzle/pending/g39-review-sample-copy.ts).
   */
  isSample: boolean("isSample").default(false).notNull(),
  reviewedAt: ts("reviewedAt"),
  helpfulCount: integer("helpfulCount").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
});

export type Review = typeof reviews.$inferSelect;
export type InsertReview = typeof reviews.$inferInsert;

// ─── Review Responses ─────────────────────────────────────────────────────────
export const reviewResponses = pgTable("reviewResponses", {
  id: serial("id").primaryKey(),
  reviewId: integer("reviewId").notNull(),
  businessId: integer("businessId").notNull(),
  draftContent: text("draftContent").notNull(),
  status: reviewResponseStatusEnum("status").default("draft").notNull(),
  approvedAt: ts("approvedAt"),
  postedAt: ts("postedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export type ReviewResponse = typeof reviewResponses.$inferSelect;
export type InsertReviewResponse = typeof reviewResponses.$inferInsert;

// ─── Campaigns ────────────────────────────────────────────────────────────────
export const campaigns = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  campaignType: campaignTypeEnum("campaignType").notNull(),
  title: varchar("title", { length: 512 }).notNull(),
  // Empty until its copy is written (a send scheduled from the screen is made first and written in the background; G3.7).
  content: text("content").default("").notNull(),
  status: campaignStatusEnum("status").default("draft").notNull(),
  approvedAt: ts("approvedAt"),
  sentAt: ts("sentAt"),
  // For campaigns drafted ahead of a scheduled auto-send: when it will go out.
  // Set together with status="scheduled"; the owner can edit the copy in the
  // meantime and the scheduler sends THIS draft (not a freshly-generated one).
  scheduledFor: ts("scheduledFor"),
  // Targeted email: the audience this campaign was written for (customerSegments.id).
  // Null = all customers. Drives who the send defaults to + tailors the generated copy.
  segmentId: integer("segmentId"),
  // The goal/purpose the owner asked for ("re-engage lapsed patients"), shown on the
  // campaign card so near-identical drafts are still distinguishable at a glance.
  goal: text("goal"),
  // WHAT THE SEND DID, TYPED (G3.7; written only by the one send door, campaignSend.ts): how many it went to, how many
  // failed at the provider, how many were left out because they had opted out, and the contacts it went to by #id.
  sentCount: integer("sentCount"),
  failedCount: integer("failedCount"),
  leftOutCount: integer("leftOutCount"),
  /** RETIRED (step 6, migration 0058): the old JSON list of the contacts it went to, now rows of campaignRecipients. Nothing reads or writes it. */
  oldSentToContactIds: jsonb("sentToContactIds"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export type Campaign = typeof campaigns.$inferSelect;
export type InsertCampaign = typeof campaigns.$inferInsert;

/**
 * ONE CONTACT A CAMPAIGN WENT TO (step 6, migration 0058; written only by the send door, campaignSend.ts), by the contact's
 * id with a real foreign key, in the order it went. A campaign sent again replaces the list: one no longer on it is marked
 * removed, never deleted.
 */
export const campaignRecipients = pgTable("campaignRecipients", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  campaignId: integer("campaignId").notNull().references(() => campaigns.id),
  position: integer("position").notNull(),
  customerId: integer("customerId").notNull().references(() => customers.id),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("campaign_recipients_place_uq").on(t.campaignId, t.position),
}));

// ─── Leads ────────────────────────────────────────────────────────────────────
export const leads = pgTable("leads", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  source: leadSourceEnum("source").default("web_assistant").notNull(),
  micrositeId: integer("micrositeId"), // set when the lead came from a specific microsite/landing-page form
  name: varchar("name", { length: 255 }),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 32 }),
  message: text("message"),
  /** The website chat it was filed from, by #id (G3.15): a correction in the same chat updates this lead, found by it,
   *  never by the visitor's name or words. None: filed from no kept chat, or before it was kept. */
  conversationId: integer("conversationId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
});

export type Lead = typeof leads.$inferSelect;
export type InsertLead = typeof leads.$inferInsert;

// ─── GEO Audit Reports ────────────────────────────────────────────────────────
export const geoAuditReports = pgTable("geoAuditReports", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId"), // null for public (unauthenticated) audits
  businessName: varchar("businessName", { length: 255 }).notNull(),
  websiteUrl: varchar("websiteUrl", { length: 512 }),
  industry: varchar("industry", { length: 64 }),
  geoScore: integer("geoScore").notNull(), // 0-100
  reportContent: text("reportContent").notNull(), // full AI-generated markdown report
  chatgptVisibility: varchar("chatgptVisibility", { length: 64 }), // e.g. "Not Found", "Mentioned", "Featured"
  perplexityVisibility: varchar("perplexityVisibility", { length: 64 }),
  googleAiVisibility: varchar("googleAiVisibility", { length: 64 }),
  topIssues: jsonb("topIssues"), // kept as it was; the lines are topIssueLines now (0055_plan_reading_values)
  quickWins: jsonb("quickWins"), // kept as it was; the lines are quickWinLines now (0055_plan_reading_values)
  leadEmail: varchar("leadEmail", { length: 320 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  // ── Typed (step 6, 10-19; migration 0055_plan_reading_values) ──
  /** How each engine shows it, a choice of GEO_VISIBILITY (server/entities/horizontal/readings.ts); the *Visibility text
   *  columns above are kept as they were and no longer written or read. */
  chatgptStanding: varchar("chatgptStanding", { length: 24 }),
  perplexityStanding: varchar("perplexityStanding", { length: 24 }),
  googleAiStanding: varchar("googleAiStanding", { length: 24 }),
  topIssueLines: text("topIssueLines").array(),
  quickWinLines: text("quickWinLines").array(),
});

export type GeoAuditReport = typeof geoAuditReports.$inferSelect;
export type InsertGeoAuditReport = typeof geoAuditReports.$inferInsert;

// ─── Growth Intel ───────────────────────────────────────────────────────────────
// One row per business: the latest web-research snapshot (Perplexity Sonar), refreshed at
// most once every 24h and OVERWRITTEN in place, never a history, so storage stays one row
// per business forever. Powers the dashboard "what's new" tile and grounds growth strategies.
// Each window ("week", "any") keeps when it was made and the country read for it here, and its news and ideas as rows of
// growthReadNews / growthReadIdeas (step 6, 10-19; migration 0055_plan_reading_values). payload is kept as it was, no
// longer written or read (and no longer required: 0055 drops its NOT NULL).
export const growthIntel = pgTable("growthIntel", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull().unique(),
  payload: jsonb("payload"),
  generatedAt: ts("generatedAt").defaultNow().notNull(),
  weekGeneratedAt: ts("weekGeneratedAt"),
  weekCountry: varchar("weekCountry", { length: 2 }),
  anyGeneratedAt: ts("anyGeneratedAt"),
  anyCountry: varchar("anyCountry", { length: 2 }),
});

export type GrowthIntelRow = typeof growthIntel.$inferSelect;
export type InsertGrowthIntel = typeof growthIntel.$inferInsert;

/**
 * One news item of a growth read's window (was growthIntel.payload.<window>.news; 0055_plan_reading_values). A refresh
 * writes its items over the window's positions and marks any left over replaced (never deleted, rule 5); a read takes
 * the window's items not replaced, in order.
 */
export const growthReadNews = pgTable("growthReadNews", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  growthIntelId: integer("growthIntelId").notNull(),
  /** week | any */
  window: varchar("window", { length: 8 }).notNull(),
  position: integer("position").notNull(),
  title: text("title").notNull(),
  whyItMatters: text("whyItMatters").notNull(),
  sourceUrl: text("sourceUrl").notNull(),
  publishedAt: ts("publishedAt"),
  replacedAt: ts("replacedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  readWindowPositionUq: uniqueIndex("growthReadNews_read_window_position_uq").on(t.growthIntelId, t.window, t.position),
}));

/** One growth idea of a growth read's window (was growthIntel.payload.<window>.opportunities; 0055_plan_reading_values). */
export const growthReadIdeas = pgTable("growthReadIdeas", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  growthIntelId: integer("growthIntelId").notNull(),
  /** week | any */
  window: varchar("window", { length: 8 }).notNull(),
  position: integer("position").notNull(),
  description: text("description").notNull(),
  sourceUrl: text("sourceUrl").notNull(),
  /** The tool that would do it, or "" when none fits. */
  tool: varchar("tool", { length: 24 }).notNull(),
  replacedAt: ts("replacedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  readWindowPositionUq: uniqueIndex("growthReadIdeas_read_window_position_uq").on(t.growthIntelId, t.window, t.position),
}));

// ─── Call Logs ────────────────────────────────────────────────────────────────
export const callLogs = pgTable("callLogs", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  callerPhone: varchar("callerPhone", { length: 32 }),
  callerName: varchar("callerName", { length: 255 }),
  duration: integer("duration"), // seconds
  summary: text("summary"), // AI-generated call summary
  actionTaken: varchar("actionTaken", { length: 255 }), // e.g. "Message taken", "Appointment booked"
  twilioCallSid: varchar("twilioCallSid", { length: 64 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
});

export type CallLog = typeof callLogs.$inferSelect;
export type InsertCallLog = typeof callLogs.$inferInsert;

// ─── Call Sessions (live receptionist conversation state) ─────────────────────
// One row per phone call. Holds the running transcript and the resolved business
// so multi-turn webhooks and async callbacks never have to re-derive identity.
// Decoupled from callLogs (which the dashboard UI reads) on purpose: callLogs is
// the human-facing summary, callSessions is the machine state for the engine.
export const callSessions = pgTable("callSessions", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId"), // null when the caller's number resolves to no business
  twilioCallSid: varchar("twilioCallSid", { length: 64 }).notNull().unique(),
  direction: varchar("direction", { length: 16 }).default("inbound").notNull(), // inbound | outbound
  callerPhone: varchar("callerPhone", { length: 32 }),
  // The number that FORWARDED the call (Twilio "ForwardedFrom"). This is the
  // routing key for the shared-number model, matched against businesses.phone.
  forwardedFrom: varchar("forwardedFrom", { length: 32 }),
  toNumber: varchar("toNumber", { length: 32 }), // the Twilio number that was dialed
  status: varchar("status", { length: 16 }).default("active").notNull(), // active | completed
  transcript: jsonb("transcript"), // Array<{ role: "caller" | "agent"; text: string }>
  summary: text("summary"),
  outcome: varchar("outcome", { length: 64 }), // e.g. "Message taken", "Appointment booked"
  turnCount: integer("turnCount").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export type CallSession = typeof callSessions.$inferSelect;
export type InsertCallSession = typeof callSessions.$inferInsert;

// ─── Business Documents (extra context: PDFs, notes, price lists, FAQs) ───────
// The owner uploads reference material; we extract the TEXT and store it here so
// every AI agent (especially the receptionist) can ground answers in it. The raw
// file is kept in the PRIVATE Supabase Storage bucket (fileKey → signed URL); we
// persist a capped copy of the extracted text for prompt injection so a huge file
// can never bloat the DB (the agents only ever use a truncated slice anyway).
export const businessDocuments = pgTable("businessDocuments", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** THE CHAT IT WAS SENT IN (tracker 21-25 T5, 0231): the conversation open on his screen when he added it; a read of it started
   *  later (overnight) lists there. None: added outside a chat, or before 0231. */
  threadId: integer("threadId"),
  fileName: varchar("fileName", { length: 512 }).notNull(),
  mimeType: varchar("mimeType", { length: 128 }),
  charCount: integer("charCount").default(0).notNull(),
  /** The file's own page count (a PDF's, as the PDF counts them; L14, migration 0121). Null: a file with no pages of its own, or one
   *  stored before 0121 whose pages were never stored (source_pages). */
  pageCount: integer("pageCount"),
  extractedText: text("extractedText").notNull(),
  fileKey: varchar("fileKey", { length: 512 }), // Supabase Storage "bucket/path"; null if storage was unconfigured at upload
  fileSize: integer("fileSize"), // original file size in bytes
  /** sha256 of the uploaded bytes. The same file uploaded again is recognised, not stored twice. */
  contentHash: varchar("contentHash", { length: 64 }),
  /** The owner's own name for it ("the Harrison lease"), so it can be asked for by name. */
  label: varchar("label", { length: 200 }),
  /**
   * What the file is, as Claude named it (name_files; the owner, 10-05: no file-kind rules in
   * code). Null until Claude names it. Code only stores it and reads it.
   */
  kind: varchar("kind", { length: 48 }),
  /**
   * The assistant an imported chat history came from (ChatGPT, Claude, Gemini; chatExport.ts ChatSource), set where the history is
   * filed (item 2.8, migration 0227). Null on every other file. Counted and kept from callers by this mark, never by the label's words.
   */
  chatSource: varchar("chatSource", { length: 16 }),
  /** The building it belongs to, and the tenancy, when the owner filed it there. */
  propertyId: integer("propertyId"),
  tenancyId: integer("tenancyId"),
  /** The person who uploaded it (New feature 83). Null: the crew, or before. */
  uploadedBy: integer("uploadedBy"),
  /**
   * A market export's rows under its heading row, counted when it was read (G3.14c): what "I read N of the M rows of the
   * file" says M from. None: not a market export, or not read yet.
   */
  rowsInFile: integer("rowsInFile"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
  /**
   * THE FILE DID NOT GO WHOLLY INTO THE SEARCH INDEX (G3.15b): when its last indexing could not write some passages, the
   * moment and how many (retrieval/index.ts indexChunks). search_files says it; null when the last indexing wrote them all.
   */
  indexFailedAt: ts("indexFailedAt"),
  indexFailedPassages: integer("indexFailedPassages"),
  /**
   * THE PROGRAM THAT READ IT (0079, the owner's scope 10-20): the Python Claude wrote in its sandbox and ran to write every space of
   * the file (marketReportReader.ts), kept whole; and how many spaces were stored from that read. The next file of its kind is read
   * by one of these, chosen by Claude by its upload id.
   */
  readCode: text("readCode"),
  readCodeSpaces: integer("readCodeSpaces"),
  /** When a conversation turn of his last wrote with this upload opened (D2, 0087): its writer; its background import holds
   *  nothing more from it (fileImport.ts). */
  conversationWroteAt: ts("conversationWroteAt"),
  /** How the file came: chat (sent with one of his messages: filed in the Library, in Knowledge only on his word), web or app (D8,
   *  0150). None: stored before 0150, read as before (on the Knowledge shelf). */
  uploadedVia: varchar("uploadedVia", { length: 12 }),
  /** READ AFTER (plan item d, 0188): a report or flyer waiting for his overnight read, by when it starts; none once it has started, or
   *  when it was read at once. */
  readAfter: ts("readAfter"),
  /** A REPORT'S COVERAGE (plan item a, 0184): the day it is as of, the towns, the space uses and the size range it covers, typed; from
   *  the filters it prints (coverageFrom printed) or worked out in SQL from its own rows (rows). A newer report covering a listing
   *  that does not list it marks it not in latest (freshness.ts). */
  reportDate: date("reportDate"),
  /** How exact reportDate is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  reportDatePrecision: varchar("reportDatePrecision", { length: 8 }),
  coverageTowns: text("coverageTowns").array(),
  coverageTypes: text("coverageTypes").array(),
  coverageSfMin: integer("coverageSfMin"),
  coverageSfMax: integer("coverageSfMax"),
  coverageFrom: varchar("coverageFrom", { length: 12 }),
});

export type BusinessDocument = typeof businessDocuments.$inferSelect;
export type InsertBusinessDocument = typeof businessDocuments.$inferInsert;

// ═══ Offers, the shared promotional catalog ═════════════════════════════════
// A first-class, reusable promotional unit (the DEAL itself, separate from how
// it's distributed). Consumed by BOTH marketing (social/campaigns/co-marketing/
// ads/microsites) AND the receptionist/chat, but only while active. Kept apart
// from durable Business Knowledge (facts that never expire) and from Retention/
// Loyalty (which are audiences/programs that USE offers).
export const offers = pgTable("offers", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  title: varchar("title", { length: 255 }).notNull(), // e.g. "Weekend BOGO Sundae"
  description: text("description"), // the deal details / fine print
  dealType: varchar("dealType", { length: 24 }).default("other").notNull(), // percent_off | bogo | freebie | bundle | event | other
  value: varchar("value", { length: 64 }), // display value e.g. "20% off", "free topping"
  audience: varchar("audience", { length: 24 }).default("all").notNull(), // all | new | lapsed | vip | loyalty
  startsAt: ts("startsAt"), // null = active immediately
  endsAt: ts("endsAt"), // null = no expiry (open-ended)
  status: varchar("status", { length: 16 }).default("active").notNull(), // draft | scheduled | active | expired | archived
  createdBy: varchar("createdBy", { length: 16 }).default("owner").notNull(), // owner | ai
  /** Taken away by him: out of every read, never deleted (rule 5; G3.14c). */
  withdrawnAt: ts("withdrawnAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});
export type Offer = typeof offers.$inferSelect;
export type InsertOffer = typeof offers.$inferInsert;

// ═══ Auto, the vehicle is the atomic unit (vehicle-aware CRM) ════════════════
// For the Auto vertical (repair shops, dealers, tire/detailing), everything hangs
// off the VEHICLE, not just the contact. Predictive service, declined-job win-back,
// and digital inspections all key off this. Vertical-gated (supportsAuto).
export const vehicles = pgTable("vehicles", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  customerId: integer("customerId"), // owner (nullable for a walk-in not yet in CRM)
  year: integer("year"),
  make: varchar("make", { length: 64 }),
  model: varchar("model", { length: 64 }),
  trim: varchar("trim", { length: 64 }),
  vin: varchar("vin", { length: 24 }),
  plate: varchar("plate", { length: 16 }),
  color: varchar("color", { length: 32 }),
  mileage: integer("mileage"), // most recent odometer reading
  mileageUpdatedAt: ts("mileageUpdatedAt"),
  lastServiceAt: ts("lastServiceAt"),
  lastServiceMileage: integer("lastServiceMileage"),
  notes: text("notes"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
});
export type Vehicle = typeof vehicles.$inferSelect;
export type InsertVehicle = typeof vehicles.$inferInsert;

// A line item from a visit: what was done OR what was recommended-but-DECLINED
// (the win-back goldmine). Powers "your brakes were flagged 3 months ago".
export const vehicleServices = pgTable("vehicleServices", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  vehicleId: integer("vehicleId").notNull(),
  service: varchar("service", { length: 160 }).notNull(), // e.g. "Front brake pads"
  status: varchar("status", { length: 16 }).default("completed").notNull(), // completed | declined | recommended
  mileage: integer("mileage"),
  price: integer("price"), // dollars (whole)
  performedAt: ts("performedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
});
export type VehicleService = typeof vehicleServices.$inferSelect;
export type InsertVehicleService = typeof vehicleServices.$inferInsert;

// AI Digital Vehicle Inspection, the trust play. A tech records findings per
// area (photo + status); AI turns them into a plain-English, customer-friendly
// report with estimates, shared via a public link where the customer approves.
export const inspections = pgTable("inspections", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  vehicleId: integer("vehicleId").notNull(),
  customerId: integer("customerId"),
  shareToken: varchar("shareToken", { length: 48 }).notNull(),
  status: varchar("status", { length: 16 }).default("draft").notNull(), // draft | sent | viewed | approved
  mileage: integer("mileage"),
  summary: text("summary"), // AI overall summary for the customer
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});
export type Inspection = typeof inspections.$inferSelect;
export type InsertInspection = typeof inspections.$inferInsert;

export const inspectionItems = pgTable("inspectionItems", {
  id: serial("id").primaryKey(),
  inspectionId: integer("inspectionId").notNull(),
  /** Its business, as its inspection's (migration 0044): an item is scoped by its own column like every record. Null only
   *  before 0044 filled the rows on file. */
  businessId: integer("businessId"),
  area: varchar("area", { length: 120 }).notNull(), // e.g. "Front brakes", "Tires"
  condition: varchar("condition", { length: 12 }).default("good").notNull(), // good | attention | urgent
  techNote: text("techNote"), // what the tech observed (raw)
  explanation: text("explanation"), // AI plain-English explanation for the customer
  price: integer("price"), // recommended repair $ (whole dollars)
  photoUrl: text("photoUrl"),
  decision: varchar("decision", { length: 12 }), // approved | declined | null (pending)
  sortOrder: integer("sortOrder").default(0).notNull(),
}, (t) => ({
  businessIdx: index("inspectionItems_business_idx").on(t.businessId),
}));
export type InspectionItem = typeof inspectionItems.$inferSelect;
export type InsertInspectionItem = typeof inspectionItems.$inferInsert;

// ═══ Feedback, live wall submissions + private suggestions ══════════════════
// Powers the public Review Wall. Public feedback streams onto the wall in real
// time; private suggestions route to the owner only (the "escape valve" so
// unhappy customers vent privately instead of posting a nasty public review).
export const feedback = pgTable("feedback", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  rating: integer("rating"), // 1-5, optional
  body: text("body").notNull(),
  authorName: varchar("authorName", { length: 120 }),
  sentiment: varchar("sentiment", { length: 12 }), // positive | neutral | negative, as read; null when not read (0206, Rule 4)
  isPublic: boolean("isPublic").default(true).notNull(), // true = shows on the wall; false = private to owner
  source: varchar("source", { length: 12 }).default("web").notNull(), // web | sms | email
  mediaType: varchar("mediaType", { length: 8 }).default("text").notNull(), // text | audio | video
  mediaUrl: text("mediaUrl"), // Supabase Storage public URL for an audio/video review
  helpfulCount: integer("helpfulCount").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
});
export type Feedback = typeof feedback.$inferSelect;
export type InsertFeedback = typeof feedback.$inferInsert;

// ═══ Loyalty, punch-card program (vertical-gated) ═══════════════════════════
// "Buy N, get a reward." A CONSUMER of Offers (the reward can be an offer) and of
// the CRM (members are customers). Only shown for frequent-visit verticals
// (restaurants, cafés, salons, gyms, retail), not dental/legal/medical.
export const loyaltyPrograms = pgTable("loyaltyPrograms", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(), // one active program per business
  name: varchar("name", { length: 255 }).default("Loyalty Rewards").notNull(),
  threshold: integer("threshold").default(10).notNull(), // punches needed to earn the reward
  reward: varchar("reward", { length: 255 }).default("a free item").notNull(), // what they get, e.g. "Free Like It Creation"
  earnLabel: varchar("earnLabel", { length: 32 }).default("visit").notNull(), // what a punch represents: visit | purchase
  active: boolean("active").default(true).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});
export type LoyaltyProgram = typeof loyaltyPrograms.$inferSelect;
export type InsertLoyaltyProgram = typeof loyaltyPrograms.$inferInsert;

export const loyaltyMembers = pgTable("loyaltyMembers", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  customerId: integer("customerId").notNull(),
  punches: integer("punches").default(0).notNull(), // current count toward the next reward
  rewardsEarned: integer("rewardsEarned").default(0).notNull(),
  rewardsRedeemed: integer("rewardsRedeemed").default(0).notNull(),
  lastEarnedAt: ts("lastEarnedAt"),
  lastVisitAt: ts("lastVisitAt"),
  joinedAt: ts("joinedAt").defaultNow().notNull(),
});
export type LoyaltyMember = typeof loyaltyMembers.$inferSelect;
export type InsertLoyaltyMember = typeof loyaltyMembers.$inferInsert;

// ═══ Module 1, Retention / Lifecycle Engine ═════════════════════════════════
// A business event (World Cup Watch Party, monthly open mic, seasonal promo).
// Creating one can auto-generate a 3-message campaign (announce → remind → day-of)
// and later a microsite (Module 2) and paid campaign (Module 3).
export const businessEvents = pgTable("businessEvents", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  eventDate: ts("eventDate"),
  description: text("description"),
  autoCampaignId: integer("autoCampaignId"), // the campaign generated for it (nullable)
  micrositeId: integer("micrositeId"), // Module 2 link (nullable)
  createdAt: ts("createdAt").defaultNow().notNull(),
});
export type BusinessEvent = typeof businessEvents.$inferSelect;
export type InsertBusinessEvent = typeof businessEvents.$inferInsert;

// A reusable messaging sequence (welcome, win-back, review request…). Fires on a
// trigger with a defined cadence; each step is a message.
export const sequences = pgTable("sequences", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  vertical: varchar("vertical", { length: 120 }),
  triggerType: varchar("triggerType", { length: 48 }).default("manual").notNull(), // manual | new_customer | lapsed | post_visit | pre_event
  isActive: boolean("isActive").default(false).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
});
export type Sequence = typeof sequences.$inferSelect;
export type InsertSequence = typeof sequences.$inferInsert;

/**
 * WHO IS ON A LADDER, AND WHERE, the record the sequence runner needs and the schema never
 * had (server/sequences.ts). Without it, "Maria is on touch two, due Thursday" has nowhere
 * to live and the drain would re-derive every person's position from the event log each
 * minute. One row per (sequence, customer), enforced by the unique index: a customer cannot
 * be put on the same ladder twice, so a double-click enrols nobody a second time.
 *
 * `status` is the terminal record too: `exited` with an `exitReason` is how we know the
 * ladder stopped because they booked/replied, which is the outcome, not a failure.
 */
export const sequenceEnrolments = pgTable("sequenceEnrolments", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  sequenceId: integer("sequenceId").notNull(),
  customerId: integer("customerId").notNull(),
  status: varchar("status", { length: 16 }).default("active").notNull(), // active | completed | exited
  /** The touch that has NOT yet been sent. 1-based, matching sequenceSteps.stepNumber. */
  nextStepNumber: integer("nextStepNumber").default(1).notNull(),
  /** When that touch may go, already shifted out of SMS quiet hours. */
  nextRunAt: ts("nextRunAt"),
  lastSentAt: ts("lastSentAt"),
  /** booked | visited | replied | opted_out | finished, why it stopped. */
  exitReason: varchar("exitReason", { length: 24 }),
  enrolledAt: ts("enrolledAt").defaultNow().notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  seqCustomerUq: uniqueIndex("sequenceEnrolments_sequence_customer_uq").on(t.sequenceId, t.customerId),
  dueIdx: index("sequenceEnrolments_due_idx").on(t.status, t.nextRunAt),
}));
export type SequenceEnrolment = typeof sequenceEnrolments.$inferSelect;
export type InsertSequenceEnrolment = typeof sequenceEnrolments.$inferInsert;

/**
 * WHO SENT WHOM, the referral graph (catalog row 108, server/referrals.ts). One row per
 * arrival that carried a customer's personal code, so "who referred whom" is a record and
 * not an inference. `status` walks landed → joined → rewarded; the owner applies the reward,
 * so `rewarded` is only ever set by a person, never by a job.
 */
export const referrals = pgTable("referrals", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  referrerCustomerId: integer("referrerCustomerId").notNull(),
  code: varchar("code", { length: 32 }).notNull(),
  /** Filled once the arrival becomes a contact of their own. */
  refereeCustomerId: integer("refereeCustomerId"),
  refereeName: varchar("refereeName", { length: 255 }),
  status: varchar("status", { length: 16 }).default("landed").notNull(), // landed | joined | rewarded
  joinedAt: ts("joinedAt"),
  rewardedAt: ts("rewardedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizCodeIdx: index("referrals_business_code_idx").on(t.businessId, t.code),
}));
export type Referral = typeof referrals.$inferSelect;
export type InsertReferral = typeof referrals.$inferInsert;

export const sequenceSteps = pgTable("sequenceSteps", {
  id: serial("id").primaryKey(),
  sequenceId: integer("sequenceId").notNull(),
  businessId: integer("businessId").notNull(),
  stepNumber: integer("stepNumber").notNull(),
  delayDays: integer("delayDays").default(0).notNull(), // days after trigger (or before event if negative)
  channel: varchar("channel", { length: 16 }).default("email").notNull(), // sms | email | both
  subject: varchar("subject", { length: 255 }), // email subject
  bodySms: text("bodySms"),
  bodyEmail: text("bodyEmail"),
  condition: varchar("condition", { length: 64 }), // optional branch e.g. "if_not_opened"
  /** A touch rewritten by a later draft of its ladder: kept, out of every read, never deleted (rule 5; G3.14c). */
  replacedAt: ts("replacedAt"),
});
export type SequenceStep = typeof sequenceSteps.$inferSelect;
export type InsertSequenceStep = typeof sequenceSteps.$inferInsert;

// Per-contact delivery/engagement log (sent, delivered, opened, clicked, replied,
// opted_out), powers stats + compliance (STOP / unsubscribe removes from sends).
export const contactEvents = pgTable("contactEvents", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  customerId: integer("customerId").notNull(),
  campaignId: integer("campaignId"),
  sequenceStepId: integer("sequenceStepId"),
  eventType: varchar("eventType", { length: 24 }).notNull(), // sent|delivered|opened|clicked|replied|opted_out
  createdAt: ts("createdAt").defaultNow().notNull(),
});
export type ContactEvent = typeof contactEvents.$inferSelect;
export type InsertContactEvent = typeof contactEvents.$inferInsert;

// The Brain's Assets pillar (PLAN-brain.md B2): the business's own photos/videos.
// Each upload lands `pending`; a bounded scheduler job captions + tags it with the
// vision model, flipping it `ready`. Cleo's content generation reads ready assets -
// the "Content Library remix" made real. caption/tags are OWNER-EDITABLE columns;
// `extraction` keeps the raw vision output for audit.
export const mediaAssets = pgTable("mediaAssets", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  kind: varchar("kind", { length: 8 }).notNull(), // photo | video
  url: text("url").notNull(),
  storageKey: text("storageKey"),
  mime: varchar("mime", { length: 64 }),
  sizeBytes: integer("sizeBytes"),
  uploadedVia: varchar("uploadedVia", { length: 12 }).default("web").notNull(), // web | app | import
  status: varchar("status", { length: 12 }).default("pending").notNull(), // pending | ready | failed
  caption: text("caption"),
  /** Its tags, each a word or two, typed (step 6, migration 0057): the column "tagList"; the old JSON list is `oldTags`. */
  tags: text("tagList").array(),
  /** RETIRED (step 6, migration 0057): the old JSON list of tags, copied to "tagList". Nothing reads or writes it. */
  oldTags: jsonb("tags"),
  quality: integer("quality"), // 1-5 usability rating from extraction
  /** The vision reading as it came back. Document, not a fact (step 6): a provider's raw output kept verbatim; its caption,
   *  tags and quality land in their own columns and its photo flag decides the status when it is written; nothing reads it. */
  extraction: jsonb("extraction"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
  /** When its file went to the private bucket (0131 for his knowledge's originals; 0178: every photo and video he sends in chat or
   *  adds, and every photo taken out of his documents): shown to him only through a short-lived signed link; on something public only
   *  as its public copy (publicUrl). Null: a file in a public bucket, as before 0178. */
  privateAt: ts("privateAt"),
  /** When it became the original of an entry of his knowledge (0178; before, privateAt alone said it): his Knowledge shelf holds it. */
  keptAt: ts("keptAt"),
  /** ITS PUBLIC COPY (0178, the owner 10-25: "a public copy only when used on something public"): a private photo or video gets one
   *  the first time it goes on something public (a page, a post, a document, an ad, his site), its location and camera details taken
   *  out (photoClean.ts); its address, its stored key ("bucket/path") and when. None: it has never been used on anything public. */
  publicUrl: text("publicUrl"),
  publicKey: text("publicKey"),
  publicAt: ts("publicAt"),
  /** THE SPACE IT SHOWS (tracker 21-25 T1, 0230): the building by #id, and the space on the market by #id when he named one; passed
   *  by Claude from his words. None: tied to nothing. Never read from its caption or tags. */
  propertyId: integer("propertyId").references((): AnyPgColumn => properties.id),
  listingId: integer("listingId").references((): AnyPgColumn => listings.id),
}, (t) => ({
  bizStatusIdx: index("mediaAssets_business_status_idx").on(t.businessId, t.status),
  bizPropertyIdx: index("mediaAssets_business_property_idx").on(t.businessId, t.propertyId),
  bizListingIdx: index("mediaAssets_business_listing_idx").on(t.businessId, t.listingId),
}));
export type MediaAsset = typeof mediaAssets.$inferSelect;
export type InsertMediaAsset = typeof mediaAssets.$inferInsert;

// The Brain's Signals pillar (PLAN-brain.md B3): one normalized row per business per
// channel per metric per DAY, deliberately boring. GBP performance, email
// engagement, review velocity all land here; Ivy/observations/briefing read it.
export const channelSignals = pgTable("channelSignals", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  channel: varchar("channel", { length: 24 }).notNull(), // google_profile | email | reviews | …
  metric: varchar("metric", { length: 40 }).notNull(),
  value: integer("value").notNull(),
  /** The day it is for (channel-local); its YYYY-MM-DD text copy is gone (0085). */
  dayOn: date("dayOn"),
  /** How exact dayOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  dayOnPrecision: varchar("dayOnPrecision", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  dayOnUq: uniqueIndex("channelSignals_biz_channel_metric_dayOn_uq").on(t.businessId, t.channel, t.metric, t.dayOn),
}));
export type ChannelSignal = typeof channelSignals.$inferSelect;
export type InsertChannelSignal = typeof channelSignals.$inferInsert;

// DELIVERABLES, the documents a business actually hands to a client (PLAN-real-estate
// -engine.md). Distinct from marketing output: an offering memorandum, availability
// survey, BOV, flyer or report is a FILE the owner sends, built from their own facts +
// enrichment + their voice, and gated by their approval like everything else.
//
// WHAT A DOCUMENT WAS MADE FROM, TYPED (step 6, 10-19; the owner's rule 14; migrations 0061-0068): the records it was
// built from are real foreign keys (its deal, client search, tenancy, building, form, upload, below, and deliverableLinks
// for a list of them); where it stands (withdrawn, replaced, superseded, held, shared, released) is typed columns; what is
// its own (a letter's blanks and fields, a form-made document's figures and rows, a survey's listings as shown, the needs
// it was made for) is a typed child table per kind (deliverableX below). `oldInputs` (the column "inputs") is the JSON it
// all lived in until then: kept as it is, never written or read. `sections` is the composed document as rendered (the
// page, the PDF): a document, read only to render it and to index its words for search; every figure a reader reads
// back from it is a typed column or row of its own (the gate's hold, a statement's figures, a page's look and its rows).
export const deliverables = pgTable("deliverables", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The template and version it is drawn with (2.12, 0232): classic / 2026-11 for every one made before. */
  drawnTemplate: varchar("drawnTemplate", { length: 24 }),
  drawnVersion: varchar("drawnVersion", { length: 16 }),
  kind: varchar("kind", { length: 32 }).notNull(), // offering_memorandum | availability_survey | bov | flyer | property_report
  title: varchar("title", { length: 255 }).notNull(),
  status: varchar("status", { length: 16 }).default("draft").notNull(), // draft | ready | needs_owner | failed
  /** When its deal changed after it was made (L153, 0179): said out of date on its card; its status stays ready, so its link opens. */
  outOfDateAt: ts("outOfDateAt"),
  /** How many of its blanks are still empty (B1, 0191): its paper's blanks counted when they are written; null for a document with no paper. */
  blanksLeft: integer("blanksLeft"),
  /** RETIRED (step 6, 0061-0068): the JSON every value below lived in. Kept as it is (rule 5); nothing writes or reads it. */
  oldInputs: jsonb("inputs"),
  /** Document, not a fact (step 6): no code writes or reads it. */
  enrichment: jsonb("enrichment"),
  /** The composed document as rendered: read only by its renderers and the search index (step 6). */
  sections: jsonb("sections"),
  // ── Its stored file (a letter, a form, a packet, an addendum, a PDF made in the sandbox) ──
  /** The stored file's key, when it is served from a file rather than rendered from its sections. */
  fileKey: text("fileKey"),
  /** The file's own name, as it downloads. */
  fileName: text("fileName"),
  // ── The records it was built from, by id ──
  /** The client search it was made for (a survey, a client page). */
  searchId: integer("searchId").references((): AnyPgColumn => searches.id),
  /** The tenancy a tenant letter is for. */
  tenancyId: integer("tenancyId").references((): AnyPgColumn => tenancies.id),
  /** The form it was filled on. */
  templateId: integer("templateId").references((): AnyPgColumn => documentTemplates.id),
  /** The upload its figures were read from (a flyer from a brochure on file). */
  fromUploadId: integer("fromUploadId").references((): AnyPgColumn => businessDocuments.id),
  /** Who it was made for, by name, as printed on it (a survey's cover); null for a stand-in. */
  clientName: text("clientName"),
  // ── Where it stands ──
  /** Taken off the shelf: the status it had, and when. */
  withdrawnFrom: varchar("withdrawnFrom", { length: 16 }),
  withdrawnAt: ts("withdrawnAt"),
  /** Taken off because a newer run replaced it (an owner statement, a reconciliation's statements): when. Which ones: deliverableLinks (replaced_by). */
  replacedAt: ts("replacedAt"),
  /** Marked replaced by a newer document (the document op supersede): which, the status it had, and when. */
  supersededById: integer("supersededById").references((): AnyPgColumn => deliverables.id),
  supersededFrom: varchar("supersededFrom", { length: 16 }),
  supersededAt: ts("supersededAt"),
  /** A letter, form or packet his alone until his approved email to it goes or he shares its link (docWork.letterHeldUntilSent). */
  heldUntilShared: boolean("heldUntilShared"),
  /** When it was sent or shared, and by whom (a login). */
  sharedAt: ts("sharedAt"),
  sharedById: integer("sharedById"),
  /** On an off-market deal: its link asks the reader's name first (offMarket.ts); each acknowledgment is a deliverableAcknowledgments row. */
  offMarket: boolean("offMarket"),
  // ── The gate's hold (deliverables/publish.ts), each part its own column; its legal flags are deliverableLegalFlags rows ──
  /** Held for his look because it repeats a confidential file of his (the gate's confidentiality check). */
  heldForOwner: boolean("heldForOwner"),
  /** Why, in the words the gate wrote. */
  heldSaid: text("heldSaid"),
  /** A survey held by rule only until he sends or shares it (PublishInput.heldUntilShared). */
  gateHeldUntilShared: boolean("gateHeldUntilShared"),
  /** Released by his yes: who and when. */
  releasedById: integer("releasedById"),
  releasedAt: ts("releasedAt"),
  /** Public share slug, the link the broker sends a client. */
  slug: varchar("slug", { length: 64 }).notNull(),
  pdfUrl: text("pdfUrl"),
  /** The person who asked for it (New feature 83). Null: the crew, or before. */
  createdBy: integer("createdBy"),
  /** The building it is about, by id, as the writer knew it (g9b-propertyid; a real foreign key, migration 0076). Null: not tied to a building; never filled from its words. */
  propertyId: integer("propertyId").references((): AnyPgColumn => properties.id),
  /** The deal it was made on, by id (g9b-propertyid; a real foreign key, migration 0076). Null: made on no deal. */
  dealId: integer("dealId").references((): AnyPgColumn => deals.id),
  /** THE SPACE AND THE CLIENT IT IS ABOUT (RC1, 0129: linked at creation): the listing on the market by #id (its deal's), and his client's
   *  contact by #id (its deal's client). Null: none tied. */
  listingId: integer("listingId"),
  contactId: integer("contactId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  bizIdx: index("deliverables_business_idx").on(t.businessId),
  slugUq: uniqueIndex("deliverables_slug_uq").on(t.slug),
  propIdx: index("deliverables_business_property_idx").on(t.businessId, t.propertyId),
  dealIdx: index("deliverables_business_deal_idx").on(t.businessId, t.dealId),
  listingIdx: index("deliverables_business_listing_idx").on(t.businessId, t.listingId),
  contactIdx: index("deliverables_business_contact_idx").on(t.businessId, t.contactId),
  searchIdx: index("deliverables_business_search_idx").on(t.businessId, t.searchId),
  tenancyIdx: index("deliverables_business_tenancy_idx").on(t.businessId, t.tenancyId),
}));
export type Deliverable = typeof deliverables.$inferSelect;
export type InsertDeliverable = typeof deliverables.$inferInsert;

/** The parts every child row of a document shares: its business, its document by a real foreign key, its place, its removal mark. */
const docChild = () => ({
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  deliverableId: integer("deliverableId").notNull().references((): AnyPgColumn => deliverables.id),
  position: integer("position").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  /** Taken off when the document was written again with a shorter list: marked, never deleted (rule 5). */
  removedAt: ts("removedAt"),
});
/** The parts every one-to-one table of a document shares: its business and its document (one row each). */
const docOwn = () => ({
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  deliverableId: integer("deliverableId").notNull().references((): AnyPgColumn => deliverables.id),
  createdAt: ts("createdAt").defaultNow().notNull(),
});

/**
 * A DOCUMENT'S LINKS TO A LIST OF RECORDS (step 6, 0061): each a real foreign key, by its role. `put_on`: another deal it
 * was put on as well as its own (documentOps put_on_deal); `company`: a company's deal a listing's negotiation history
 * covers; `template`: a form in a packet, in order; `listing`: a listing chosen by id for a client page; `replaced_by`: the
 * newer document that replaced it. Exactly one target per row. A link taken off is marked, never deleted.
 */
export const deliverableLinks = pgTable("deliverableLinks", {
  ...docChild(),
  role: varchar("role", { length: 16 }).notNull(),
  dealId: integer("dealId").references((): AnyPgColumn => deals.id),
  templateId: integer("templateId").references((): AnyPgColumn => documentTemplates.id),
  listingId: integer("listingId").references((): AnyPgColumn => listings.id),
  linkedDeliverableId: integer("linkedDeliverableId").references((): AnyPgColumn => deliverables.id),
}, (t) => ({
  placeUq: uniqueIndex("deliverable_links_place_uq").on(t.deliverableId, t.role, t.position),
  dealIdx: index("deliverable_links_business_deal_idx").on(t.businessId, t.dealId),
}));

/** A NAME TYPED AT AN OFF-MARKET DOCUMENT'S LINK BEFORE IT OPENED (offMarket.ts; 0061): who and when, in order. */
export const deliverableAcknowledgments = pgTable("deliverableAcknowledgments", {
  ...docChild(),
  name: text("name").notNull(),
  acknowledgedAt: ts("acknowledgedAt").notNull(),
}, (t) => ({ placeUq: uniqueIndex("deliverable_acknowledgments_place_uq").on(t.deliverableId, t.position) }));

/** A LEGAL FLAG ON A DOCUMENT AS ITS HOLD READS IT (deliverables/publish.ts; 0067): the phrase, its kind, why, the suggestion. */
export const deliverableLegalFlags = pgTable("deliverableLegalFlags", {
  ...docChild(),
  match: text("match").notNull(),
  category: text("category").notNull(),
  why: text("why").notNull(),
  suggestion: text("suggestion"),
  /** block | warn | note, when the flag was kept with it (an opinion of value's own flags as composed). */
  severity: varchar("severity", { length: 8 }),
}, (t) => ({ placeUq: uniqueIndex("deliverable_legal_flags_place_uq").on(t.deliverableId, t.position) }));

/**
 * A FILLED PAPER'S OWN VALUES (a letter, a form, a packet, an addendum; 0062): the lines still blank, the term keys Claude
 * marked as already on the form, who it is addressed to, the day the lease is dated as he said it, the packet it was filled
 * in and the packet's kind and contents, and the files a tenant letter held before it was filled again.
 */
export const deliverablePapers = pgTable("deliverablePapers", {
  ...docOwn(),
  blanks: text("blanks").array(),
  onForm: text("onForm").array(),
  addressedTo: text("addressedTo"),
  leaseDated: text("leaseDated"),
  packetKey: text("packetKey"),
  packetKind: text("packetKind"),
  contents: text("contents").array(),
  earlierFileKeys: text("earlierFileKeys").array(),
  /** The round of terms a letter states, by a real foreign key (migration 0076): what it was filled from. Null: a paper filled from no round. */
  termsRoundId: integer("termsRoundId").references((): AnyPgColumn => dealTerms.id),
}, (t) => ({ docUq: uniqueIndex("deliverable_papers_doc_uq").on(t.deliverableId) }));

/** EACH FIELD AS A FILLED PAPER PRINTS IT (0062): its plain name or the form's label, the term it fills from, the value, whether it landed. */
export const deliverableFields = pgTable("deliverableFields", {
  ...docChild(),
  name: text("name"),
  label: text("label"),
  field: text("field"),
  value: text("value"),
  /** ok | missing | untraced. */
  state: varchar("state", { length: 12 }).notNull(),
  say: text("say"),
  token: text("token"),
  /** A tenant letter's blank: where its value came from, as said, and whether it is still blank only for how it is named. */
  said: text("said"),
  naming: boolean("naming"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_fields_place_uq").on(t.deliverableId, t.position) }));

/** AN OFFERING MEMORANDUM'S FIGURES AS HE GAVE THEM ON ITS FORM (0063). */
export const deliverableMemoranda = pgTable("deliverableMemoranda", {
  ...docOwn(),
  propertyName: text("propertyName").notNull(),
  address: text("address").notNull(),
  askingPrice: doublePrecision("askingPrice"),
  buildingSf: doublePrecision("buildingSf"),
  landSf: doublePrecision("landSf"),
  occupancyPct: doublePrecision("occupancyPct"),
  grossScheduledIncome: doublePrecision("grossScheduledIncome"),
  expenseRecoveries: doublePrecision("expenseRecoveries"),
  operatingExpenses: doublePrecision("operatingExpenses"),
  notes: text("notes"),
}, (t) => ({ docUq: uniqueIndex("deliverable_memoranda_doc_uq").on(t.deliverableId) }));

/** A TENANT ON A MEMORANDUM'S RENT ROLL (0063). */
export const deliverableMemorandumTenants = pgTable("deliverableMemorandumTenants", {
  ...docChild(),
  name: text("name").notNull(),
  sf: doublePrecision("sf"),
  leaseType: text("leaseType"),
  expiry: text("expiry"),
  annualRent: doublePrecision("annualRent"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_memorandum_tenants_place_uq").on(t.deliverableId, t.position) }));

/** A RECENT CAPITAL WORK ON A MEMORANDUM (0063). */
export const deliverableCapitalWorks = pgTable("deliverableCapitalWorks", {
  ...docChild(),
  year: text("year"),
  title: text("title").notNull(),
  detail: text("detail"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_capital_works_place_uq").on(t.deliverableId, t.position) }));

/** A PHOTO OF HIS ON A DOCUMENT (a memorandum's photo pages, a flyer's cover and photos), in order, by its mediaAssets id (0063). */
export const deliverablePhotos = pgTable("deliverablePhotos", {
  ...docChild(),
  mediaAssetId: integer("mediaAssetId").notNull().references((): AnyPgColumn => mediaAssets.id),
}, (t) => ({ placeUq: uniqueIndex("deliverable_photos_place_uq").on(t.deliverableId, t.position) }));

/** AN OPINION OF VALUE'S FIGURES AS HE GAVE THEM ON ITS FORM (0063). */
export const deliverableValuations = pgTable("deliverableValuations", {
  ...docOwn(),
  propertyName: text("propertyName").notNull(),
  address: text("address").notNull(),
  ownerName: text("ownerName"),
  propertyType: text("propertyType"),
  buildingSf: doublePrecision("buildingSf"),
  landSf: doublePrecision("landSf"),
  yearBuilt: text("yearBuilt"),
  occupancyPct: doublePrecision("occupancyPct"),
  tenantCount: doublePrecision("tenantCount"),
  grossScheduledIncome: doublePrecision("grossScheduledIncome"),
  expenseRecoveries: doublePrecision("expenseRecoveries"),
  otherIncome: doublePrecision("otherIncome"),
  operatingExpenses: doublePrecision("operatingExpenses"),
  /** The cap rates he wants shown, percent, in order. */
  capRates: doublePrecision("capRates").array(),
  /** His assumptions: vacancy and management, percent; reserves, dollars per SF a year. */
  vacancyPct: doublePrecision("vacancyPct"),
  managementPct: doublePrecision("managementPct"),
  reservesPerSf: doublePrecision("reservesPerSf"),
  /** in_place | stabilized | pro_forma. */
  noiBasis: varchar("noiBasis", { length: 16 }),
  effectiveDate: text("effectiveDate"),
  recommendedListPrice: doublePrecision("recommendedListPrice"),
  listPriceRationale: text("listPriceRationale"),
  notes: text("notes"),
}, (t) => ({ docUq: uniqueIndex("deliverable_valuations_doc_uq").on(t.deliverableId) }));

/** A COMPARABLE SALE ON AN OPINION OF VALUE (0063). */
export const deliverableValuationComps = pgTable("deliverableValuationComps", {
  ...docChild(),
  address: text("address").notNull(),
  saleDate: text("saleDate"),
  salePrice: doublePrecision("salePrice"),
  buildingSf: doublePrecision("buildingSf"),
  capRatePct: doublePrecision("capRatePct"),
  adjustmentPct: doublePrecision("adjustmentPct"),
  adjustmentNote: text("adjustmentNote"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_valuation_comps_place_uq").on(t.deliverableId, t.position) }));

/**
 * A FLYER'S OWN VALUES (0063, 0067): what it printed (its name, address, rate, size, use, bullets, contact), the bullets he
 * left off and his line; and, from what was composed, its look and the headline and blurb written for it.
 */
export const deliverableFlyers = pgTable("deliverableFlyers", {
  ...docOwn(),
  propertyName: text("propertyName").notNull(),
  address: text("address").notNull(),
  /** for_lease | for_sale. */
  purpose: varchar("purpose", { length: 12 }),
  askingPrice: text("askingPrice"),
  availableSf: text("availableSf"),
  propertyType: text("propertyType"),
  features: text("features").array(),
  leaveOff: text("leaveOff").array(),
  contactName: text("contactName"),
  contactPhone: text("contactPhone"),
  contactEmail: text("contactEmail"),
  licenseNumber: text("licenseNumber"),
  notes: text("notes"),
  look: varchar("look", { length: 40 }),
  headline: text("headline"),
  blurb: text("blurb"),
}, (t) => ({ docUq: uniqueIndex("deliverable_flyers_doc_uq").on(t.deliverableId) }));

/** A FACT FOR A FLYER'S SIDEBAR (0063): its label and value as he wrote them. */
export const deliverableFlyerHighlights = pgTable("deliverableFlyerHighlights", {
  ...docChild(),
  label: text("label").notNull(),
  value: text("value").notNull(),
}, (t) => ({ placeUq: uniqueIndex("deliverable_flyer_highlights_place_uq").on(t.deliverableId, t.position) }));

/**
 * AN OWNER STATEMENT'S OWN VALUES (property_report; 0063, 0067): the building and month as printed, the owner and manager,
 * the fee and opening balance as given, his note; and the statement's figures as computed (read by the portfolio, an
 * owner's page and the statement made again).
 */
export const deliverableStatements = pgTable("deliverableStatements", {
  ...docOwn(),
  propertyName: text("propertyName").notNull(),
  address: text("address").notNull(),
  periodLabel: text("periodLabel").notNull(),
  landlordName: text("landlordName"),
  managerName: text("managerName"),
  managementFeePct: doublePrecision("managementFeePct"),
  managementFeeFlat: doublePrecision("managementFeeFlat"),
  openingBalance: doublePrecision("openingBalance"),
  notes: text("notes"),
  rentDue: doublePrecision("rentDue"),
  rentCollected: doublePrecision("rentCollected"),
  arrears: doublePrecision("arrears"),
  collectionRatePct: doublePrecision("collectionRatePct"),
  otherIncomeTotal: doublePrecision("otherIncomeTotal"),
  grossIncome: doublePrecision("grossIncome"),
  expensesTotal: doublePrecision("expensesTotal"),
  repairsCost: doublePrecision("repairsCost"),
  managementFee: doublePrecision("managementFee"),
  totalOut: doublePrecision("totalOut"),
  netToOwner: doublePrecision("netToOwner"),
  closingBalance: doublePrecision("closingBalance"),
}, (t) => ({ docUq: uniqueIndex("deliverable_statements_doc_uq").on(t.deliverableId) }));

/** A UNIT ON AN OWNER STATEMENT (0063). */
export const deliverableStatementUnits = pgTable("deliverableStatementUnits", {
  ...docChild(),
  unit: text("unit").notNull(),
  tenant: text("tenant"),
  rentDue: doublePrecision("rentDue"),
  rentPaid: doublePrecision("rentPaid"),
  leaseExpiry: text("leaseExpiry"),
  status: text("status"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_statement_units_place_uq").on(t.deliverableId, t.position) }));

/** A LINE OF MONEY ON AN OWNER STATEMENT (0063): income beyond rent (other_income) or an expense (expense); the income lines first, then the expenses, each in order. */
export const deliverableStatementLines = pgTable("deliverableStatementLines", {
  ...docChild(),
  /** other_income | expense. */
  side: varchar("side", { length: 16 }).notNull(),
  label: text("label").notNull(),
  amount: doublePrecision("amount").notNull(),
  date: text("date"),
  note: text("note"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_statement_lines_place_uq").on(t.deliverableId, t.position) }));

/** A REPAIR ON AN OWNER STATEMENT (0063). */
export const deliverableStatementRepairs = pgTable("deliverableStatementRepairs", {
  ...docChild(),
  date: text("date"),
  description: text("description").notNull(),
  cost: doublePrecision("cost"),
  vendor: text("vendor"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_statement_repairs_place_uq").on(t.deliverableId, t.position) }));

/** UPCOMING MAINTENANCE ON AN OWNER STATEMENT (0063). */
export const deliverableStatementMaintenance = pgTable("deliverableStatementMaintenance", {
  ...docChild(),
  description: text("description").notNull(),
  /** urgent | soon | routine. */
  urgency: varchar("urgency", { length: 12 }),
  estimate: doublePrecision("estimate"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_statement_maintenance_place_uq").on(t.deliverableId, t.position) }));

/** AN AVAILABILITY SURVEY'S OWN VALUES (0064): who presents it, the needs typed on its form, the export it was made from, its cover's mark. */
export const deliverableSurveys = pgTable("deliverableSurveys", {
  ...docOwn(),
  presentedBy: text("presentedBy"),
  criteria: text("criteria"),
  sourceName: text("sourceName"),
  /** The mark of what its cover note is written from (availabilitySurvey.ts coverBasis), so a newer voice makes a new one. */
  coverBasis: text("coverBasis"),
  /** The reports its places rest on, as shown (0185: the coverage line, shortlistLines.ts coverageLineOf). */
  basedOn: text("basedOn"),
  /** The client search's open tasks as the survey showed them, and each one's task id (0199, BUILD-1031 W4). */
  followUps: text("followUps").array(),
  followUpTaskIds: integer("followUpTaskIds").array(),
}, (t) => ({ docUq: uniqueIndex("deliverable_surveys_doc_uq").on(t.deliverableId) }));

/**
 * A PLACE ON A SURVEY, AS SHOWN (0064): the listing it is, by a real foreign key when it was made from his listings, and
 * its figures as the survey showed them; its spaces are deliverableSurveySpaces rows.
 */
export const deliverableSurveyRows = pgTable("deliverableSurveyRows", {
  ...docChild(),
  listingId: integer("listingId").references((): AnyPgColumn => listings.id),
  address: text("address").notNull(),
  status: text("status"),
  propertyDescription: text("propertyDescription"),
  notes: text("notes"),
  town: text("town"),
  sourceFile: text("sourceFile"),
  /** What it meets and its trade-offs, as shown (0185): worked out by code from typed values (shortlistLines.ts). */
  fits: text("fits").array(),
  tradeOffs: text("tradeOffs").array(),
  /** preferred | backup, as Claude typed it from his words; null: none given (0199, BUILD-1031 W4). */
  shortlistRole: varchar("shortlistRole", { length: 12 }),
  /** Whether a held showing of the place was on file for the client when it was made; null on a survey made before 0199. */
  toured: boolean("toured"),
  /** The day of the report its availability is from (the listing's sourceAsOf when it was made) (0199). */
  availableAsOf: date("availableAsOf"),
  /** How exact availableAsOf is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  availableAsOfPrecision: varchar("availableAsOfPrecision", { length: 8 }),
}, (t) => ({ placeUq: uniqueIndex("deliverable_survey_rows_place_uq").on(t.deliverableId, t.position) }));

/** A SPACE AT A PLACE ON A SURVEY, AS SHOWN (0064). */
export const deliverableSurveySpaces = pgTable("deliverableSurveySpaces", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  surveyRowId: integer("surveyRowId").notNull().references((): AnyPgColumn => deliverableSurveyRows.id),
  position: integer("position").notNull(),
  label: text("label").notNull(),
  sfMin: doublePrecision("sfMin"),
  sfMax: doublePrecision("sfMax"),
  rate: text("rate"),
  rateMin: doublePrecision("rateMin"),
  rateMax: doublePrecision("rateMax"),
  /** month | year. */
  rateUnit: varchar("rateUnit", { length: 8 }),
  maxContiguousSf: doublePrecision("maxContiguousSf"),
  leaseType: text("leaseType"),
  dateAvailable: text("dateAvailable"),
  serviceType: text("serviceType"),
  basis: text("basis"),
  description: text("description"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_survey_spaces_place_uq").on(t.surveyRowId, t.position) }));

/** A CLIENT PAGE'S OWN VALUES (0064, 0067): the exports it was made from, whether from the survey, the client it names, and its look. */
export const deliverableClientPages = pgTable("deliverableClientPages", {
  ...docOwn(),
  sourceName: text("sourceName"),
  fromSurvey: boolean("fromSurvey"),
  client: text("client"),
  look: varchar("look", { length: 40 }),
  /** What its rents are quoted per (month | year), and when the export it was built from (or last brought up to date from) came in. */
  rentUnit: varchar("rentUnit", { length: 8 }),
  sourceAt: ts("sourceAt"),
}, (t) => ({ docUq: uniqueIndex("deliverable_client_pages_doc_uq").on(t.deliverableId) }));

/**
 * A PLACE ON A CLIENT PAGE, AS THE PAGE SHOWS IT (0067): the listing it is (a real foreign key), the export it was read
 * from, every figure the page shows, what has gone from a newer export, and what the listing broker last confirmed. Its
 * checks against each need are deliverableClientPageChecks rows. Written with the page every time it is written.
 */
export const deliverableClientPageRows = pgTable("deliverableClientPageRows", {
  ...docChild(),
  listingId: integer("listingId").references((): AnyPgColumn => listings.id),
  address: text("address").notNull(),
  town: text("town"),
  state: text("state"),
  zip: text("zip"),
  spaceUse: text("spaceUse"),
  sfMin: doublePrecision("sfMin"),
  sfMax: doublePrecision("sfMax"),
  rentMin: doublePrecision("rentMin"),
  rentMax: doublePrecision("rentMax"),
  leaseStructure: text("leaseStructure"),
  availability: text("availability"),
  leaseType: text("leaseType"),
  leaseTerm: text("leaseTerm"),
  sourceFile: text("sourceFile"),
  floor: text("floor"),
  /** The largest contiguous size the page shows for it, SF (the listing's maxContigSf; R1 fix 2). */
  contigSf: doublePrecision("contigSf"),
  clearHeightFt: doublePrecision("clearHeightFt"),
  dockDoors: doublePrecision("dockDoors"),
  gradeDoors: text("gradeDoors"),
  yearBuilt: doublePrecision("yearBuilt"),
  parking: doublePrecision("parking"),
  buildingSf: doublePrecision("buildingSf"),
  leasingCompany: text("leasingCompany"),
  contact: text("contact"),
  contactPhone: text("contactPhone"),
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
  /** The words the page shows when a newer export no longer has it. */
  gone: text("gone"),
  /** What the listing broker last confirmed: when, the line the page shows, whether he said it is gone, whether he left availability unsaid. */
  confirmedAt: text("confirmedAt"),
  confirmedLine: text("confirmedLine"),
  confirmedGone: boolean("confirmedGone"),
  confirmedUnsaid: boolean("confirmedUnsaid"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_client_page_rows_place_uq").on(t.deliverableId, t.position) }));

/** A PLACE'S CHECK AGAINST ONE NEED ON A CLIENT PAGE (0067): the need, the place's stated value, and whether it meets it. */
export const deliverableClientPageChecks = pgTable("deliverableClientPageChecks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  pageRowId: integer("pageRowId").notNull().references((): AnyPgColumn => deliverableClientPageRows.id),
  position: integer("position").notNull(),
  label: text("label").notNull(),
  value: text("value"),
  /** meets | misses; none when not comparable like for like. */
  verdict: varchar("verdict", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_client_page_checks_place_uq").on(t.pageRowId, t.position) }));

/**
 * THE CLIENT'S NEEDS AS THEY STOOD WHEN A DOCUMENT WAS MADE FOR THEM (a survey, a client page; 0065): the same typed
 * columns the search keeps them in (searches, G3.11), copied at the moment of making, because the document is written for
 * those needs and is said to be out of date when the search's needs move on. Its place rules and named needs are rows.
 */
export const deliverableRequirements = pgTable("deliverableRequirements", {
  ...docOwn(),
  sizeMinSf: numeric("sizeMinSf", { precision: 14, scale: 2, mode: "number" }),
  sizeMaxSf: numeric("sizeMaxSf", { precision: 14, scale: 2, mode: "number" }),
  rentValue: numeric("rentValue", { precision: 14, scale: 4, mode: "number" }),
  rentUnit: varchar("rentUnit", { length: 16 }),
  rentBasis: varchar("rentBasis", { length: 64 }),
  budgetValue: numeric("budgetValue", { precision: 14, scale: 2, mode: "number" }),
  budgetUnit: varchar("budgetUnit", { length: 16 }),
  budgetBasis: varchar("budgetBasis", { length: 64 }),
  priceValue: numeric("priceValue", { precision: 16, scale: 2, mode: "number" }),
  priceUnit: varchar("priceUnit", { length: 16 }),
  priceMin: numeric("priceMin", { precision: 16, scale: 2, mode: "number" }),
  moveInBy: date("moveInBy"),
  /** How exact moveInBy is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  moveInByPrecision: varchar("moveInByPrecision", { length: 8 }),
  clearHeightFt: numeric("clearHeightFt", { precision: 8, scale: 2, mode: "number" }),
  dockDoors: integer("dockDoors"),
  parkingSpaces: integer("parkingSpaces"),
  sizeAbout: boolean("sizeAbout"),
  sizeTolerancePct: numeric("sizeTolerancePct", { precision: 6, scale: 2, mode: "number" }),
  sizeClass: varchar("sizeClass", { length: 12 }),
  rentFloorValue: numeric("rentFloorValue", { precision: 14, scale: 4, mode: "number" }),
  rentFloorUnit: varchar("rentFloorUnit", { length: 16 }),
  rentAround: boolean("rentAround"),
  rentStretch: boolean("rentStretch"),
  rentTolerancePct: numeric("rentTolerancePct", { precision: 6, scale: 2, mode: "number" }),
  rentClass: varchar("rentClass", { length: 12 }),
  budgetAllIn: boolean("budgetAllIn"),
  budgetAround: boolean("budgetAround"),
  budgetStretch: boolean("budgetStretch"),
  budgetTolerancePct: numeric("budgetTolerancePct", { precision: 6, scale: 2, mode: "number" }),
  budgetClass: varchar("budgetClass", { length: 12 }),
  priceStretchTo: numeric("priceStretchTo", { precision: 16, scale: 2, mode: "number" }),
  priceClass: varchar("priceClass", { length: 12 }),
  clearHeightPreferFt: numeric("clearHeightPreferFt", { precision: 8, scale: 2, mode: "number" }),
  clearHeightClass: varchar("clearHeightClass", { length: 12 }),
  dockDoorsPrefer: integer("dockDoorsPrefer"),
  dockDoorsClass: varchar("dockDoorsClass", { length: 12 }),
  parkingPrefer: integer("parkingPrefer"),
  parkingClass: varchar("parkingClass", { length: 12 }),
  areasBetween: boolean("areasBetween"),
  areasClass: varchar("areasClass", { length: 12 }),
  moveInClass: varchar("moveInClass", { length: 12 }),
  unreadWords: text("unreadWords"),
  kindKeys: text("kindKeys").array(),
  towns: text("towns").array(),
  downtownTowns: text("downtownTowns").array(),
  otherKindWords: text("otherKindWords").array(),
  useWords: text("useWords").array(),
  notWanted: text("notWanted").array(),
  figuresNotUsed: text("figuresNotUsed").array(),
  figuresInConflict: text("figuresInConflict").array(),
}, (t) => ({ docUq: uniqueIndex("deliverable_requirements_doc_uq").on(t.deliverableId) }));

/** A PLACE RULE OF THE NEEDS A DOCUMENT WAS MADE FOR (0065), as searchPlaceRules keeps one. */
export const deliverableRequirementPlaceRules = pgTable("deliverableRequirementPlaceRules", {
  ...docChild(),
  rule: varchar("rule", { length: 16 }).notNull(),
  of: text("of").notNull(),
  miles: doublePrecision("miles"),
  atLat: doublePrecision("atLat"),
  atLon: doublePrecision("atLon"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_requirement_place_rules_place_uq").on(t.deliverableId, t.position) }));

/** A NAMED NEED OF THE NEEDS A DOCUMENT WAS MADE FOR (0065), as searchFeatureNeeds keeps one. */
export const deliverableRequirementFeatures = pgTable("deliverableRequirementFeatures", {
  ...docChild(),
  key: varchar("key", { length: 160 }).notNull(),
  label: text("label").notNull(),
  countedFrom: text("countedFrom").array(),
  atLeast: doublePrecision("atLeast"),
  /** Its tie to a field of his listings, as the search's own need held it (0190; searchFeatureNeeds' same five columns). */
  field: varchar("field", { length: 160 }),
  test: varchar("test", { length: 16 }),
  valueNumber: doublePrecision("valueNumber"),
  valueText: text("valueText"),
  valueBool: boolean("valueBool"),
  /** The day the need is checked against (test lease_through, 0211). */
  valueDate: date("valueDate"),
  /** How exact that day is as said: day or month (0215; none is a day). */
  valueDatePrecision: varchar("valueDatePrecision", { length: 8 }),
  class: varchar("class", { length: 12 }).notNull(),
}, (t) => ({ placeUq: uniqueIndex("deliverable_requirement_features_place_uq").on(t.deliverableId, t.position) }));

/**
 * WHAT TO CARRY INTO THE LEASE, AS A NEGOTIATION HISTORY KEEPS IT FOR EACH DEAL IT COVERS (0067; carryList.ts): the deal it
 * is for (the page's own, or a company's on a listing's page), each item in order, where it came from, and whether it is a
 * line about the list rather than an item.
 */
export const deliverableCarryItems = pgTable("deliverableCarryItems", {
  ...docChild(),
  dealId: integer("dealId").notNull().references((): AnyPgColumn => deals.id),
  item: text("item").notNull(),
  /** records | notes | said. */
  source: varchar("source", { length: 8 }).notNull(),
  notice: boolean("notice"),
}, (t) => ({ placeUq: uniqueIndex("deliverable_carry_items_place_uq").on(t.deliverableId, t.position) }));

/** A MEMORANDUM REVIEW OR SIDE-BY-SIDE'S OWN VALUES (om_critique, om_comparison; 0066): the files it was worked out from, and the review's title and what it is offered for as read. */
export const deliverableOmReviews = pgTable("deliverableOmReviews", {
  ...docOwn(),
  sourceFileName: text("sourceFileName"),
  comparedFileName: text("comparedFileName"),
  claimTitle: text("claimTitle"),
  /** lease | sale. */
  offeredFor: varchar("offeredFor", { length: 8 }),
}, (t) => ({ docUq: uniqueIndex("deliverable_om_reviews_doc_uq").on(t.deliverableId) }));

/** A FIGURE A MEMORANDUM CLAIMS, AS CLAUDE READ IT (0066): which figure, its value and its words as printed. */
export const deliverableOmClaims = pgTable("deliverableOmClaims", {
  ...docChild(),
  figure: varchar("figure", { length: 24 }).notNull(),
  value: doublePrecision("value").notNull(),
  raw: text("raw").notNull(),
}, (t) => ({ placeUq: uniqueIndex("deliverable_om_claims_place_uq").on(t.deliverableId, t.position) }));

/**
 * A SMALL DOCUMENT'S OWN VALUES (0066, 0067): a listing activity report's listing and days (and the note it printed), a
 * reconciliation statement's building, period and audience as printed, a market snapshot's scope, a marketing package's
 * draft label. One row per document, the columns of its kind filled.
 */
export const deliverableDetails = pgTable("deliverableDetails", {
  ...docOwn(),
  listingKey: text("listingKey"),
  periodFrom: text("periodFrom"),
  periodTo: text("periodTo"),
  note: text("note"),
  propertyLabel: text("propertyLabel"),
  periodLabel: text("periodLabel"),
  /** owner | tenant. */
  audience: varchar("audience", { length: 8 }),
  audienceName: text("audienceName"),
  scope: text("scope"),
  draftLabel: text("draftLabel"),
}, (t) => ({ docUq: uniqueIndex("deliverable_details_doc_uq").on(t.deliverableId) }));

// SENDING DOMAINS, the back half of "stop being the glue" (PLAN-real-estate-engine).
// A document emailed from us instead of from the broker's own firm is useless to him,
// so each business can verify its own domain with the email provider and send as
// itself. `records` holds the DNS rows the owner must add; `status` mirrors the
// provider's verification state. One row per business per domain.
export const sendingDomains = pgTable("sendingDomains", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  domain: varchar("domain", { length: 253 }).notNull(),
  /** Provider's domain id (Resend), needed to re-check verification. */
  providerId: varchar("providerId", { length: 64 }),
  status: varchar("status", { length: 24 }).default("pending").notNull(), // pending | verified | failed
  /** The address mail actually goes out as, e.g. "sam@tarrowrealty.example". */
  fromEmail: varchar("fromEmail", { length: 320 }),
  fromName: varchar("fromName", { length: 120 }),
  /** DNS rows the owner adds at their registrar, as the provider returned them. */
  records: jsonb("records"),
  lastCheckedAt: ts("lastCheckedAt"),
  verifiedAt: ts("verifiedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizIdx: index("sendingDomains_business_idx").on(t.businessId),
  bizDomainUq: uniqueIndex("sendingDomains_business_domain_uq").on(t.businessId, t.domain),
}));
// PUSH TOKENS, the phone's address for a notification.
//
// One row per device, keyed by the Expo token itself: reinstalling the app issues a new
// token, and the old one keeps "working" from the sender's point of view while landing
// nowhere. So tokens are upserted on every launch with `lastSeenAt`, and a token the
// push service rejects as unregistered is deleted rather than retried for ever.
export const pushTokens = pgTable("pushTokens", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  userId: integer("userId").notNull(),
  /** Expo push token, e.g. "ExponentPushToken[xxxxxxxx]". */
  token: varchar("token", { length: 255 }).notNull(),
  platform: varchar("platform", { length: 16 }), // ios | android
  lastSeenAt: ts("lastSeenAt").defaultNow().notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizIdx: index("pushTokens_business_idx").on(t.businessId),
  tokenUq: uniqueIndex("pushTokens_token_uq").on(t.token),
}));
// DOCUMENT CHUNKS, the search index (server/retrieval/*).
//
// One row per searchable passage, carrying BOTH representations: a Postgres tsvector for
// the exact terms this industry runs on, and a pgvector embedding for meaning. Keeping
// them in one row is what stops two stores drifting apart.
//
// `tsv` is a GENERATED column and `embedding` needs the pgvector extension, neither of
// which drizzle-kit can express. The table is created by the migration rather than by
// push; it is declared here so drizzle KNOWS it exists. Without this declaration a
// `db:push` would consider the table unknown and drop it.
export const documentChunks = pgTable("documentChunks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  sourceType: varchar("sourceType", { length: 16 }).notNull(), // note | document | deliverable | asset
  sourceId: integer("sourceId").notNull(),
  label: varchar("label", { length: 300 }).notNull(),
  ord: integer("ord").default(0).notNull(),
  text: text("text").notNull(),
  /** Hash of `text`, so re-indexing unchanged content costs no embedding call. */
  contentHash: varchar("contentHash", { length: 64 }).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizIdx: index("documentChunks_biz_idx").on(t.businessId),
  sourceUq: uniqueIndex("documentChunks_source_uq").on(t.businessId, t.sourceType, t.sourceId, t.ord),
}));
export type DocumentChunk = typeof documentChunks.$inferSelect;
export type InsertDocumentChunk = typeof documentChunks.$inferInsert;

// BACKGROUND JOBS, work that takes longer than somebody will hold a chat window open.
//
// Reading a forty page memorandum, pulling comparable sales, building a survey: fifteen
// to forty five seconds each. A chat turn that waits for one of those either times out or
// leaves the owner staring at a frozen box, and both read as broken software.
//
// So the turn acknowledges immediately and the work runs behind it, writing its result
// into the feed when it lands.
//
// A ROW rather than memory, on purpose. In memory, a restart loses every running job with
// no trace, and the owner is left waiting for something nobody is doing any more. A row
// that says "running" and stopped moving is at least recoverable and, more importantly,
// visible.
/**
 * A standing permission: the owner saying "stop asking me about this one".
 *
 * Never global. `scope` must name an audience, a segment, a deal or a cap, and a grant
 * whose scope names nothing is treated as not live. Everything that runs under a grant
 * is written to the activity log with the grant id, so the owner can audit and revoke.
 */
export const standingPermissions = pgTable("standingPermissions", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** One of TERMINAL_APPROVALS. Only a band 3 action can be promoted. */
  action: varchar("action", { length: 40 }).notNull(),
  /** { audience, segmentId, dealId, maxRecipients }. Must name something. */
  scope: jsonb("scope").notNull(),
  grantedBy: integer("grantedBy").notNull(),
  grantedAt: ts("grantedAt").defaultNow().notNull(),
  /** Null means until revoked. Anything money-adjacent should set one. */
  expiresAt: ts("expiresAt"),
  revokedAt: ts("revokedAt"),
  /** Set when the scope changes, so the next use asks once. */
  editedAt: ts("editedAt"),
}, (t) => ({
  bizIdx: index("standingPermissions_business_idx").on(t.businessId),
  actionIdx: index("standingPermissions_business_action_idx").on(t.businessId, t.action),
}));
export type StandingPermissionRow = typeof standingPermissions.$inferSelect;

/**
 * Work that was produced and is waiting to be read. Band 2.
 *
 * Distinct from an approval: nothing here is blocking anything. The document exists, the
 * next piece of work carried on, and this is the owner's list of what to look at when
 * they get to it.
 */
export const reviewItems = pgTable("reviewItems", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** draft_document | fill_contract | flag_confidential | review_counter | ... */
  kind: varchar("kind", { length: 40 }).notNull(),
  title: varchar("title", { length: 240 }).notNull(),
  /** One line on what to look at. The owner's language. */
  summary: text("summary"),
  /** What it points at: a deliverable, a deal, a document. */
  subjectType: varchar("subjectType", { length: 24 }),
  subjectId: integer("subjectId"),
  /** open | read | done | dismissed */
  status: varchar("status", { length: 12 }).default("open").notNull(),
  /**
   * Document, not a fact: the check's own rows kept verbatim for the record (a flag's leaks or findings, a filled
   * contract's paragraphs and what was dropped); no code reads a value out of them. Its values are the typed columns below
   * (0055_plan_reading_values), no longer written here.
   */
  payload: jsonb("payload"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  readAt: ts("readAt"),
  resolvedAt: ts("resolvedAt"),
  /** The stored file it opens (a filled contract's PDF), by its storage key. */
  fileKey: varchar("fileKey", { length: 1024 }),
  /** A building owner's answer on a document: approve | changes. */
  decision: varchar("decision", { length: 8 }),
  /** A client's reaction on their page: like | pass. */
  reaction: varchar("reaction", { length: 8 }),
  /** Who answered, as they wrote their name; their words; the property they reacted to. */
  fromName: varchar("fromName", { length: 120 }),
  comment: text("comment"),
  propertyAddress: text("propertyAddress"),
}, (t) => ({
  bizIdx: index("reviewItems_business_idx").on(t.businessId),
  statusIdx: index("reviewItems_business_status_idx").on(t.businessId, t.status),
}));
export type ReviewItem = typeof reviewItems.$inferSelect;

export const jobs = pgTable("jobs", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** What kind of work: intake, enrichment, import. */
  kind: varchar("kind", { length: 40 }).notNull(),
  /** What the owner sees while it runs. Their words, not ours: "Reading 405 Kestrow". */
  label: varchar("label", { length: 240 }).notNull(),
  /** queued | running | done | failed */
  status: varchar("status", { length: 12 }).default("queued").notNull(),
  /** THE CHAT THAT ASKED FOR THE WORK (tracker 21-25 T5, 0231): set when the job is made, its number as it is (0, the first
   *  conversation, included); its work runs in it, so what it writes lists there. None: not known yet (a turn learns its chat a moment
   *  after it starts, turnRecovery.ts noteTurnThread), or a job made before 0231 that kept none. */
  threadId: integer("threadId"),
  /** What it produced, when it produced something: a deliverable id, a count. */
  result: jsonb("result"),
  /** In the owner's language. A stack trace helps nobody who is not us. */
  error: text("error"),
  startedAt: ts("startedAt"),
  finishedAt: ts("finishedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  /**
   * A SEND ASKED WITH THE DOCUMENT THIS JOB MAKES (0217, FIX3 10-31): who it goes to (a contact by #id) and his own line, written by the
   * turn; when the document is made, the email carrying it is drafted and held for his yes, never sent, and where it stands is kept:
   * the document it carried, waiting | held | not_held | refused | no_document, and the waiting item (a held step, or a held message's task).
   */
  sendToContactId: integer("sendToContactId"),
  sendNote: text("sendNote"),
  sendDocumentId: integer("sendDocumentId"),
  sendStatus: varchar("sendStatus", { length: 12 }),
  sendHeldStepId: integer("sendHeldStepId"),
  sendHeldTaskId: integer("sendHeldTaskId"),
  /**
   * WHAT A DOCUMENT JOB MAKES A DOCUMENT FOR (2.7 G1, migration 0225): the deal or the client search, by #id, and the tool it runs (its
   * capability's name), so a send asked while it runs is kept on it and held when the document is made.
   */
  dealId: integer("dealId"),
  searchId: integer("searchId"),
  documentJob: varchar("documentJob", { length: 40 }),
}, (t) => ({
  bizIdx: index("jobs_business_idx").on(t.businessId),
  statusIdx: index("jobs_business_status_idx").on(t.businessId, t.status),
}));
export type Job = typeof jobs.$inferSelect;
export type InsertJob = typeof jobs.$inferInsert;

// DOCUMENT TEMPLATES, the firm's OWN forms, uploaded once and filled for ever after.
//
// Brokers keep "a ton of material in Google Drive like templates". A letter of
// intent carries his letterhead, his licence number, his fax number, his signature block
// and clauses his broker has used for years. Regenerating any of that ourselves would be
// worse, and for an association form it would not be ours to do. So we hold the file and
// fill in the blanks.
//
// `placeholders` is what we found in it when it was uploaded: the tokens, and which deal
// field each one maps to. Discovered automatically, then correctable by the owner,
// because one human writing one template over several years produces four different
// conventions and no parser gets all of them right first time.
export const documentTemplates = pgTable("documentTemplates", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  name: varchar("name", { length: 200 }).notNull(),
  /** loi_lease | loi_purchase | lease | listing_agreement | other */
  kind: varchar("kind", { length: 32 }).default("other").notNull(),
  /**
   * WHAT THE FORM CALLS ITSELF (0220, FIX4 D, the owner's yes 11-01: a proposal is "Proposal to Lease", not "letter of intent"): its own
   * title as it prints at its top, read from the form by Claude and kept; a document made from it is titled and named by it. None: not read yet.
   */
  formTitle: varchar("formTitle", { length: 120 }),
  fileName: varchar("fileName", { length: 300 }).notNull(),
  /** Supabase Storage "bucket/path". The original bytes, never regenerated. */
  fileKey: varchar("fileKey", { length: 512 }).notNull(),
  /** [{ token, label, field }] as one JSON list. Moved to templatePlaceholders, one typed row per blank (migration 0060); never written or read. */
  placeholders: jsonb("placeholders"),
  notes: text("notes"),
  /** When its blanks were read and looked at on the form alone, at upload (formCheck.ts); empty on a form never checked. */
  checkedAt: ts("checkedAt"),
  /** When HE confirmed its blank map (the owner 10-23, D4; 0152): shown on its first fill, kept and reused; later fills never look for
   *  places again. None: not confirmed (its next fill shows him the map). A map Claude changes after is shown to him again. */
  mapConfirmedAt: ts("mapConfirmedAt"),
  mapConfirmedBy: integer("mapConfirmedBy"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
  /** The form that replaced it, on his word (L175, 0180): set with removedAt; none on a form taken off for another reason. */
  replacedById: integer("replacedById"),
}, (t) => ({
  bizIdx: index("documentTemplates_business_idx").on(t.businessId),
}));

/**
 * A FORM'S BLANKS, ONE ROW EACH (step 6, 10-19; rule 14; migration 0060): each blank as read on his form (its token as the
 * form writes it, its label, the deal term or field it fills from, the words around it, how a figure goes in, its name),
 * in its place. Was the JSON list documentTemplates.placeholders. Written only through entities/template.ts (writeTemplate,
 * addTemplate); a blank a later read no longer has is marked (`removedAt`), never deleted (rule 5). Contract:
 * entities/template.ts TEMPLATE_BLANK.
 */
export const templatePlaceholders = pgTable("templatePlaceholders", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The form, documentTemplates.id (a real foreign key). */
  templateId: integer("templateId").notNull(),
  position: integer("position").notNull(),
  /** The blank as the form writes it. */
  token: text("token").notNull(),
  label: text("label").notNull(),
  /** The deal term or field it fills from; null when not placed ("optional": left as written). */
  field: text("field"),
  trailingWord: text("trailingWord"),
  leadingWord: text("leadingWord"),
  leadingMark: text("leadingMark"),
  trailingWords: text("trailingWords"),
  rowLabel: text("rowLabel"),
  /** Only this part of the token's line is replaced. */
  part: text("part"),
  everyPlace: boolean("everyPlace"),
  /** How a figure goes in: number | asTyped; null: not read yet. */
  fillAs: varchar("fillAs", { length: 8 }),
  /** The unit the form prints around a number blank of time: months | years. */
  unit: varchar("unit", { length: 8 }),
  /** What the blank is, in plain words, as Claude named it. */
  name: text("name"),
  /** How the place is filled (L174, 0180): deal | by_hand | signing; null on a row from before: deal when a field is placed, by_hand otherwise. */
  fillKind: varchar("fillKind", { length: 12 }),
  /** What a date blank needs (0182, the owner 10-28): "day" a full day, "month" a month and year; none (a map from before): as typed. */
  dateNeeds: varchar("dateNeeds", { length: 8 }),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  templatePosUq: uniqueIndex("template_placeholders_template_position_uq").on(t.templateId, t.position),
  businessIdx: index("template_placeholders_business_idx").on(t.businessId),
}));
/**
 * A FORM'S BLANK MAP AS CLAUDE PROPOSED IT, KEPT UNTIL HE CONFIRMS (0171, the owner 10-24): the places as Claude placed them when the
 * map was shown to him; his yes promotes exactly these (promotedAt); a newer proposal marks the older one (removedAt). Never deleted.
 */
export const templateProposedBlanks = pgTable("templateProposedBlanks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  templateId: integer("templateId").notNull().references(() => documentTemplates.id),
  position: integer("position").notNull(),
  token: text("token").notNull(),
  label: text("label").notNull(),
  field: text("field"),
  trailingWord: text("trailingWord"),
  leadingWord: text("leadingWord"),
  leadingMark: text("leadingMark"),
  trailingWords: text("trailingWords"),
  rowLabel: text("rowLabel"),
  part: text("part"),
  everyPlace: boolean("everyPlace"),
  fillAs: varchar("fillAs", { length: 8 }),
  unit: varchar("unit", { length: 8 }),
  name: text("name"),
  /** How the place is filled (L174, 0180): deal | by_hand | signing; null on a row from before. */
  fillKind: varchar("fillKind", { length: 12 }),
  /** What a date blank needs (0182, the owner 10-28): "day" a full day, "month" a month and year; none (a map from before): as typed. */
  dateNeeds: varchar("dateNeeds", { length: 8 }),
  proposedAt: ts("proposedAt").defaultNow().notNull(),
  proposedBy: integer("proposedBy"),
  promotedAt: ts("promotedAt"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  businessIdx: index("template_proposed_blanks_business_idx").on(t.businessId),
  templateIdx: index("template_proposed_blanks_template_idx").on(t.templateId),
}));
/**
 * WHO IS IN THE BUILDING: one row per tenant in a unit, with the lease dates and rent as
 * said or as imported (AppFolio rent roll). A tenant may be a contact on file or only a
 * name from an import. Past tenancies stay, with status past.
 */
export const tenancies = pgTable("tenancies", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  propertyId: integer("propertyId").notNull(),
  customerId: integer("customerId"),
  tenantName: varchar("tenantName", { length: 255 }).notNull(),
  unit: varchar("unit", { length: 80 }),
  /** The rent in dollars a month, as Claude typed it (add_tenant rent with rentPer, record_renewal newRentMonthly, a
   *  lease's rent step figures) or the import's rent cell. The one place the rent lives (the owner, 10-21: the text copy
   *  "rent" beside it is gone, migration 0084). */
  rentMonthly: numeric("rentMonthly", { precision: 12, scale: 2, mode: "number" }),
  /** The rent a square foot as agreed or said, its unit and its basis (D11, 0088: "$2.55/SF/mo NNN"); never multiplied by a
   *  size into rentMonthly, which holds only a monthly figure that was said. */
  rentRateValue: numeric("rentRateValue", { precision: 14, scale: 4, mode: "number" }),
  rentRateUnit: varchar("rentRateUnit", { length: 24 }),
  rentRateBasis: varchar("rentRateBasis", { length: 64 }),
  /** The day the lease starts and ends, YYYY-MM-DD, as Claude typed it or the import's date cell: the one place each lives
   *  (the text copies leaseStart/leaseEnd are gone, 0084). A day said vaguely is asked back, never kept as words. */
  leaseStartOn: date("leaseStartOn"),
  /** How exact leaseStartOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  leaseStartOnPrecision: varchar("leaseStartOnPrecision", { length: 8 }),
  leaseEndOn: date("leaseEndOn"),
  /** How exact leaseEndOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  leaseEndOnPrecision: varchar("leaseEndOnPrecision", { length: 8 }),
  status: varchar("status", { length: 16 }).default("current").notNull(), // current | past | future
  source: varchar("source", { length: 16 }).default("chat").notNull(), // chat | appfolio
  /** The import's own key (property + unit), so a newer export updates rather than duplicates. */
  externalRef: varchar("externalRef", { length: 200 }),
  /** The upload whose import MADE this tenancy (G3.14b, 10-17), by its id: the same file imported again marks past what
   *  it made and the file no longer has. Empty on a tenancy made any other way or on file before that import. */
  importedFromDocumentId: integer("importedFromDocumentId"),
  notes: text("notes"),
  /** The terms read from the signed lease (New feature 72), as one JSON value. Moved: the lease as read is leaseRecords and
   *  its terms leaseRecordTerms, each value typed (migration 0053); never written or read. */
  terms: jsonb("terms"),
  /** The upload that is the lease the terms were read from. */
  leaseDocumentId: integer("leaseDocumentId"),
  // ── A TENANT'S TYPED FACTS (g11-tenancy, 10-17): each one value, as the tools pass it. `notes` held them as one JSON
  // value before; it stays as it was (rule 5) and nothing reads it. Lists are their own tables below.
  /** What they owe now, dollars; null when nothing is owed. `balanceAsOf` the day it was last set, `balanceSince` the day it has been owed from. */
  balanceAmount: numeric("balanceAmount", { precision: 14, scale: 2, mode: "number" }),
  balanceAsOf: date("balanceAsOf"),
  /** How exact balanceAsOf is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  balanceAsOfPrecision: varchar("balanceAsOfPrecision", { length: 8 }),
  balanceSince: date("balanceSince"),
  /** How exact balanceSince is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  balanceSincePrecision: varchar("balanceSincePrecision", { length: 8 }),
  /** The security deposit the lease or rent roll states (F2/03, 0126): its figure and its unit (usd, or months_of_rent when it is
   *  stated as months of rent), each typed. Null: none on file. */
  depositValue: numeric("depositValue", { precision: 14, scale: 2, mode: "number" }),
  depositUnit: varchar("depositUnit", { length: 16 }),
  /** A late charge he stated (not read from a lease): the percent, the day of the month after which it applies, whether it covers NNN (null: not said), the day he said it. */
  lateChargePercent: numeric("lateChargePercent", { precision: 6, scale: 2, mode: "number" }),
  lateChargeAfterDay: integer("lateChargeAfterDay"),
  lateChargeOnNnn: boolean("lateChargeOnNnn"),
  lateChargeSaidOn: date("lateChargeSaidOn"),
  /** How exact lateChargeSaidOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  lateChargeSaidOnPrecision: varchar("lateChargeSaidOnPrecision", { length: 8 }),
  /** What a kind of building keeps on a tenant (New feature 54). */
  bed: varchar("bed", { length: 40 }),
  guarantorName: varchar("guarantorName", { length: 120 }),
  guarantorContact: varchar("guarantorContact", { length: 120 }),
  certifiedOn: date("certifiedOn"),
  /** How exact certifiedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  certifiedOnPrecision: varchar("certifiedOnPrecision", { length: 8 }),
  recertifyBy: date("recertifyBy"),
  /** How exact recertifyBy is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  recertifyByPrecision: varchar("recertifyByPrecision", { length: 8 }),
  /** The tenant has given notice (New feature 73): the day it came, the day they are out, the unit turn that tracks it, and "appfolio" when an AppFolio status said it. */
  noticeGiven: boolean("noticeGiven").default(false).notNull(),
  noticeOn: date("noticeOn"),
  /** How exact noticeOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  noticeOnPrecision: varchar("noticeOnPrecision", { length: 8 }),
  moveOutOn: date("moveOutOn"),
  /** How exact moveOutOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  moveOutOnPrecision: varchar("moveOutOnPrecision", { length: 8 }),
  moveOutTurnTaskId: integer("moveOutTurnTaskId"),
  noticeFrom: varchar("noticeFrom", { length: 16 }),
  /** Put on file by the signing of a listing's deal (Flow 2): the deal, the day, and the terms agreed on it as they were recorded (kept, never read for a value). */
  signedDealId: integer("signedDealId"),
  signedOn: date("signedOn"),
  /** How exact signedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  signedOnPrecision: varchar("signedOnPrecision", { length: 8 }),
  /** Document, not a fact: the agreed round's words as they stood at the signing, kept verbatim and never read for a value; the
   *  agreed terms themselves are typed on the deal's round (dealTerms), reached by signedDealId (step 6, 10-19). */
  /** The lease fell through before its first day, and the tenancy was closed that day (Bug 233). */
  fellThroughOn: date("fellThroughOn"),
  /** How exact fellThroughOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  fellThroughOnPrecision: varchar("fellThroughOnPrecision", { length: 8 }),
  /** Raised by every write of the facts: a write made on facts read before another write is refused, and read again. */
  factsVersion: integer("factsVersion").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  bizIdx: index("tenancies_business_idx").on(t.businessId),
  propIdx: index("tenancies_property_idx").on(t.propertyId),
}));
export type Tenancy = typeof tenancies.$inferSelect;

/**
 * A LEASE AS READ, ITS TERMS TYPED (step 6, 10-19; rule 14; migration 0053; leaseRecordStore.ts): the lease lease_terms
 * read for a tenancy (was tenancies.terms) or for a client's follow-up after the close (was followUpRecords.lease), one row
 * per lease: whose it is (exactly one of tenancyId, followUpId, each a real foreign key), the day it was read and the
 * amendments read into it (their upload #ids). Its terms are leaseRecordTerms. Contract: entities/leaseRecord.ts LEASE_READ.
 */
export const leaseRecords = pgTable("leaseRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  tenancyId: integer("tenancyId"),
  followUpId: integer("followUpId"),
  /** The day the lease was last read. */
  readOn: date("readOn").notNull(),
  /** How exact readOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  readOnPrecision: varchar("readOnPrecision", { length: 8 }),
  /** The amendments read into it, by their upload #ids, in the order read; null: none recorded. */
  amendmentIds: integer("amendmentIds").array(),
  /** When an undo took the lease as read back to none (kept, never deleted). Null: on file. */
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  tenancyUq: uniqueIndex("lease_records_tenancy_uq").on(t.tenancyId),
  followUpUq: uniqueIndex("lease_records_follow_up_uq").on(t.followUpId),
  businessIdx: index("lease_records_business_idx").on(t.businessId),
}));

/**
 * ONE TERM OF A LEASE AS READ (step 6, 10-19; migration 0053): its value and the lease's own words and page, where it came
 * from, and each part a term of its kind has, typed. `setNo` 0 is the lease itself; 1, 2... an amendment kept beside it as
 * proposed (not signed), with the day it was said (`proposedOn`). A term a later read or an amendment replaced is kept as it
 * was with the day (`replacedOn`), never wiped. A term a later write no longer has is marked (`removedAt`), never deleted.
 * Contract: entities/leaseRecord.ts LEASE_READ_TERM.
 */
export const leaseRecordTerms = pgTable("leaseRecordTerms", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The lease as read, leaseRecords.id (a real foreign key). */
  leaseRecordId: integer("leaseRecordId").notNull(),
  position: integer("position").notNull(),
  setNo: integer("setNo").default(0).notNull(),
  proposedOn: date("proposedOn"),
  /** How exact proposedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  proposedOnPrecision: varchar("proposedOnPrecision", { length: 8 }),
  /** start | end | nnn | deposit | insurance | premises | dated | rentStep | option | repair | optionNotice (a replaced notice day) */
  term: varchar("term", { length: 16 }).notNull(),
  replacedOn: date("replacedOn"),
  /** How exact replacedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  replacedOnPrecision: varchar("replacedOnPrecision", { length: 8 }),
  value: text("value").notNull(),
  quote: text("quote").notNull(),
  page: integer("page"),
  /** lease | amendment */
  source: varchar("source", { length: 10 }),
  /** upload | chat */
  origin: varchar("origin", { length: 8 }),
  scanned: boolean("scanned"),
  signed: boolean("signed"),
  readOn: date("readOn"),
  /** How exact readOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  readOnPrecision: varchar("readOnPrecision", { length: 8 }),
  verified: boolean("verified"),
  /** The start's or end's own day. */
  onDay: date("onDay"),
  /** How exact onDay is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  onDayPrecision: varchar("onDayPrecision", { length: 8 }),
  /** A rent step: from when (as written, and the day), the steps it replaces, the step that replaced it, its figures. */
  stepFrom: text("stepFrom"),
  stepFromOn: date("stepFromOn"),
  /** How exact stepFromOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  stepFromOnPrecision: varchar("stepFromOnPrecision", { length: 8 }),
  stepReplaces: text("stepReplaces").array(),
  stepReplacedBy: text("stepReplacedBy"),
  rentAmount: doublePrecision("rentAmount"),
  /** month | year */
  rentPer: varchar("rentPer", { length: 6 }),
  rentYearlyRisePct: doublePrecision("rentYearlyRisePct"),
  /** An option: its kind, the notice in days, the notice day. */
  optionKind: text("optionKind"),
  noticeDays: integer("noticeDays"),
  noticeBy: date("noticeBy"),
  /** How exact noticeBy is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  noticeByPrecision: varchar("noticeByPrecision", { length: 8 }),
  /** The NNN cap as written; the insurance's renewal day; a repair's item and who does it; the premises' square feet. */
  nnnCap: text("nnnCap"),
  renewBy: date("renewBy"),
  /** How exact renewBy is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  renewByPrecision: varchar("renewByPrecision", { length: 8 }),
  repairItem: text("repairItem"),
  repairWho: text("repairWho"),
  premisesSf: doublePrecision("premisesSf"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  recordPosUq: uniqueIndex("lease_record_terms_record_position_uq").on(t.leaseRecordId, t.position),
  businessIdx: index("lease_record_terms_business_idx").on(t.businessId),
}));

/**
 * WHAT A TENANT IS CHARGED, ONE ROW A CHARGE (g11-tenancy): its kind, amount and due day. `status` open (part of what is
 * owed now), corrected (a later charge took its place: `correctedOn`, `correctedBy`), or cleared (nothing is owed any
 * more: `closedOn`). Never deleted.
 */
export const tenancyCharges = pgTable("tenancyCharges", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  tenancyId: integer("tenancyId").notNull(),
  /** rent | nnn | other */
  kind: varchar("kind", { length: 8 }).notNull(),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  dueOn: date("dueOn"),
  /** How exact dueOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  dueOnPrecision: varchar("dueOnPrecision", { length: 8 }),
  /** open | corrected | cleared */
  status: varchar("status", { length: 12 }).default("open").notNull(),
  correctedOn: date("correctedOn"),
  /** How exact correctedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  correctedOnPrecision: varchar("correctedOnPrecision", { length: 8 }),
  correctedBy: numeric("correctedBy", { precision: 14, scale: 2, mode: "number" }),
  closedOn: date("closedOn"),
  /** How exact closedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  closedOnPrecision: varchar("closedOnPrecision", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  tenancyIdx: index("tenancy_charges_business_tenancy_idx").on(t.businessId, t.tenancyId, t.status),
}));

/**
 * A PROMISE TO PAY (g11-tenancy): the amount, the day it is due by, the day he said it, and whether it was kept (null: not
 * said). One with `heldTaskId` is an instalment of a plan held for his yes. `current` false: a plan drafted again replaced it.
 */
export const tenancyPromises = pgTable("tenancyPromises", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  tenancyId: integer("tenancyId").notNull(),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  byOn: date("byOn").notNull(),
  /** How exact byOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  byOnPrecision: varchar("byOnPrecision", { length: 8 }),
  saidOn: date("saidOn").notNull(),
  /** How exact saidOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  saidOnPrecision: varchar("saidOnPrecision", { length: 8 }),
  kept: boolean("kept"),
  heldTaskId: integer("heldTaskId"),
  current: boolean("current").default(true).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  tenancyIdx: index("tenancy_promises_business_tenancy_idx").on(t.businessId, t.tenancyId, t.current),
}));

/** MONEY IN AND MONEY WRITTEN OFF (g11-tenancy): `kind` paid or written_off, the amount, and the day. Never deleted. */
export const tenancyPayments = pgTable("tenancyPayments", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  tenancyId: integer("tenancyId").notNull(),
  /** paid | written_off */
  kind: varchar("kind", { length: 12 }).notNull(),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  paidOn: date("paidOn").notNull(),
  /** How exact paidOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  paidOnPrecision: varchar("paidOnPrecision", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  tenancyIdx: index("tenancy_payments_business_tenancy_idx").on(t.businessId, t.tenancyId),
}));

/** WHAT A TENANT WHO IS BEHIND WAS TOLD (g11-tenancy): a reminder, notice or plan, when, its legal weight, and the held message. */
export const tenancyMessages = pgTable("tenancyMessages", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  tenancyId: integer("tenancyId").notNull(),
  /** reminder | notice | plan */
  kind: varchar("kind", { length: 12 }).notNull(),
  at: ts("at").notNull(),
  legalWeight: boolean("legalWeight"),
  heldTaskId: integer("heldTaskId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  tenancyIdx: index("tenancy_messages_business_tenancy_idx").on(t.businessId, t.tenancyId),
}));

/**
 * WHERE A RENEWAL STANDS, ONE ROW A STEP (g11-tenancy): offered, countered, signed or leaving, when, and the new end and
 * rent as said (his words) and typed (`newEndOn`, `newRentMonthly`). `open` true: the renewal still being settled; the
 * newest open row is where it stands. `onLease` true: a signing written onto the lease (a past renewal). Never deleted.
 */
export const tenancyRenewals = pgTable("tenancyRenewals", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  tenancyId: integer("tenancyId").notNull(),
  /** offered | countered | signed | leaving */
  status: varchar("status", { length: 12 }).notNull(),
  at: ts("at").notNull(),
  newEndOn: date("newEndOn"),
  /** How exact newEndOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  newEndOnPrecision: varchar("newEndOnPrecision", { length: 8 }),
  newRentMonthly: numeric("newRentMonthly", { precision: 12, scale: 2, mode: "number" }),
  note: varchar("note", { length: 300 }),
  open: boolean("open").default(true).notNull(),
  onLease: boolean("onLease").default(false).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  tenancyIdx: index("tenancy_renewals_business_tenancy_idx").on(t.businessId, t.tenancyId, t.open),
}));

export type DocumentTemplate = typeof documentTemplates.$inferSelect;
export type InsertDocumentTemplate = typeof documentTemplates.$inferInsert;

// ═══ The relationship loop ═══════════════════════════════════════════════════
//
// A brokerage is a CYCLE, not a pipeline: relationships and
// referrals bring a client, the client leases or buys or sells, the property often stays
// under management afterwards, and that ongoing relationship produces the NEXT
// transaction years later. Three tables make that cycle storable.
//
// They sit BESIDE the existing contact spine (`customers`), never replacing it. That
// table was shaped for a business people visit: visit counts, last visit, a persona of
// regular or lapsed. A realtor's contact is not a visitor. The same person is a landlord
// on one building, a buyer on another and a management client on a third, across years.
// Keeping `customers` as the spine means every marketing feature already built (segments,
// campaigns, review requests, referrals, the receptionist) works on realtor contacts on
// day one, and real estate only adds what it genuinely needs on top.

// A building. It outlives every transaction on it, which is precisely why it is its own
// row: the same property is leased in 2026, sold in 2029 and managed in between, and a
// realtor asking "what has happened with this building" should get one answer.
export const properties = pgTable("properties", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The record's version: every write through its store raises it, so a write made on what was read before another is refused (store.ts expectVersion; 0239). */
  version: integer("version").default(0).notNull(),
  name: varchar("name", { length: 200 }),
  address: varchar("address", { length: 300 }).notNull(),
  /** Normalised for matching, so one building is not three rows. See server/deals.ts. */
  addressKey: varchar("addressKey", { length: 300 }).notNull(),
  /** The street part of its key (addressKey before its town), made by the database (0196, build-1031 Rule 1C): what a space's own
   *  street key must equal for the space to be on this building (listings.streetKey, a real foreign key with the id, 0197). */
  streetKey: varchar("streetKey", { length: 300 }).generatedAlwaysAs(sql`split_part("addressKey", '|', 1)`),
  city: varchar("city", { length: 120 }),
  state: varchar("state", { length: 32 }),
  postalCode: varchar("postalCode", { length: 16 }),
  /** Assessor parcel number. The only truly unique identifier a property has. */
  apn: varchar("apn", { length: 40 }),
  propertyType: varchar("propertyType", { length: 64 }), // office | industrial | retail | flex | multifamily | land
  buildingSf: integer("buildingSf"),
  lotSf: integer("lotSf"),
  yearBuilt: integer("yearBuilt"),
  unitCount: integer("unitCount"),
  /** Who owns it now. A contact, because an owner is a person we have a relationship with. customers.id (a real foreign key, 0071). */
  ownerContactId: integer("ownerContactId").references((): AnyPgColumn => customers.id),
  /** The id it carries in a system we imported from, so a re-import updates rather than duplicates. */
  externalRef: varchar("externalRef", { length: 120 }),
  /** We manage this building (Property Management), set by an AppFolio import or a tenant added. */
  managed: boolean("managed").default(false).notNull(),
  /** The building's own figures as he stated them, typed by Claude on fix_property (buildingFigures.ts; g12): the asking
   *  price in dollars, the gross rent in dollars a year, and how many tenants it has. */
  askingPrice: numeric("askingPrice", { mode: "number" }),
  grossRentYear: numeric("grossRentYear", { mode: "number" }),
  tenantCount: integer("tenantCount"),
  /** How many dock-high doors the whole building has, a count (entity program, 10-17): the building's own, never one
   *  space's (a listing's doors are its specs.doors). Written only through the building's store. */
  dockHighDoors: integer("dockHighDoors"),
  /** The building's electrical service in amps (0110, #93): its one typed place, the fallback of its suites. */
  powerAmps: doublePrecision("powerAmps"),
  /*
   * THE UPLOAD PIPELINE'S FIXED SCHEMA FOR A PROPERTY (0096; UPLOAD-PLAN phase 0). Core values in their typed columns (name,
   * address, city, state, postalCode, buildingSf, yearBuilt, and sourcePropertyId = the report's property ID, 0098); beside them the raw twins
   * (as printed), the page it was read from, the document it was last read from, its leasing contact, and extras for every other
   * fact the document states of the building, {key: {value, unit, basis, raw, page}}.
   */
  /** The property's own ID as the document prints it ("PRT-02026"), read by the upload pipeline (0098). externalRef stays the
   *  rent roll import's reference and is never written by the pipeline. */
  sourcePropertyId: varchar("sourcePropertyId", { length: 120 }),
  addressRaw: text("addressRaw"),
  buildingSfRaw: text("buildingSfRaw"),
  yearBuiltRaw: text("yearBuiltRaw"),
  sourcePage: integer("sourcePage"),
  sourceDocumentId: integer("sourceDocumentId"),
  /** The day the document the building's current state is from is as of (its own date, else its upload's time) (0099): a newer
   *  document's values are the building's; an older one's never written over them, whichever save ends last. */
  sourceAsOf: ts("sourceAsOf"),
  leasingContactId: integer("leasingContactId").references((): AnyPgColumn => customers.id),
  extras: jsonb("extras").$type<Record<string, ExtraValue>>(),
  /** The pipeline that last wrote the row (0096): "upload_v2" for the upload pipeline; null for every other writer. With the
   *  parser's version (parser_cache.id that read it) and the job that ran it. */
  pipeline: varchar("pipeline", { length: 16 }),
  parserVersion: integer("parserVersion"),
  pipelineJobId: integer("pipelineJobId"),
  notes: text("notes"),
  /** The upload whose import MADE this building (G3.14b, 10-17), by its id: the same file imported again takes off what
   *  it made and the file no longer has. Empty on a building made any other way or on file before that import. */
  importedFromDocumentId: integer("importedFromDocumentId"),
  /** When it was taken off (G3.14b; rule 5): marked, never deleted. Out of every read of the building while set. */
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  bizIdx: index("properties_business_idx").on(t.businessId),
  bizAddrUq: uniqueIndex("properties_business_address_uq").on(t.businessId, t.addressKey),
  extrasGin: index("properties_extras_gin").using("gin", t.extras),
  sourcePropertyIdx: index("properties_source_property_idx").on(t.businessId, t.sourcePropertyId),
  // What a space's building link is checked against (0196, build-1031 Rule 1C): its id with its street key.
  idStreetUq: unique("properties_id_street_key_uq").on(t.id, t.streetKey),
}));
export type Property = typeof properties.$inferSelect;
export type InsertProperty = typeof properties.$inferInsert;

// An engagement. The unit of work a realtor is actually paid for, and the thing every
// document, term and party hangs off.
export const deals = pgTable("deals", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The record's version: every write through its store raises it, so a write made on what was read before another is refused (store.ts expectVersion; 0239). */
  version: integer("version").default(0).notNull(),
  /** listing_lease | listing_sale | tenant_rep | buyer_rep | management */
  kind: varchar("kind", { length: 24 }).notNull(),
  title: varchar("title", { length: 240 }).notNull(),
  /** Null until a tenant or buyer engagement settles on a building. The building, properties.id (a real foreign key, 0071). */
  propertyId: integer("propertyId").references((): AnyPgColumn => properties.id),
  /** Whose side we are on. The same building can have us on either side in different years. */
  side: varchar("side", { length: 16 }), // landlord | tenant | buyer | seller | manager
  /** The one stage (L29, shared/dealStage.ts STAGE_LIST per kind; "engaged" and "closed" were stored before 0119). */
  stage: varchar("stage", { length: 20 }).default("prospect").notNull(),
  /** The stage stored before 0119 set it from the deal's history (L29): kept as history, never read for the stage. */
  stageBefore0119: varchar("stageBefore0119", { length: 20 }),
  /** Archived: out of the book, its own mark (L29; it was outcome "withdrawn"). Brought back by op restore. */
  archivedAt: ts("archivedAt"),
  /** The space this deal is on is no longer available (L52, 0127): leased or not_available, its day, and which listing. A flag the
   *  deal's status and the board show; the deal itself is not moved or closed by it. */
  spaceGoneAs: varchar("spaceGoneAs", { length: 16 }),
  spaceGoneOn: date("spaceGoneOn"),
  /** How exact spaceGoneOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  spaceGoneOnPrecision: varchar("spaceGoneOnPrecision", { length: 8 }),
  spaceGoneListingId: integer("spaceGoneListingId"),
  /** How this one arrived. Referral, relationship, sign, inbound: how work arrives. */
  sourceKind: varchar("sourceKind", { length: 24 }),
  /** The contact who referred it, when there is one. This is how the loop closes. customers.id (a real foreign key, 0071). */
  sourceContactId: integer("sourceContactId").references((): AnyPgColumn => customers.id),
  openedAt: ts("openedAt").defaultNow().notNull(),
  closedAt: ts("closedAt"),
  outcome: varchar("outcome", { length: 24 }), // won | lost | withdrawn
  notes: text("notes"),
  /** The size of the space this deal is on, in square feet, as Claude typed it (start_deal's sizeSf): a suite's own
   *  size, or the whole building's on a whole-building deal. The one place a flyer or status reads it (0038). */
  spaceSf: integer("spaceSf"),
  /** The suite, unit, floor or space the deal is on, as Claude typed it (start_deal's or fix_property's `suite`): "Suite 200".
   *  Null: the whole building, or none given. Which listing a deal is on is its building, kind and this (g12). */
  suite: varchar("suite", { length: 60 }),
  /** A listing's current asking, typed by Claude (start_deal / record_terms askingValue, askingUnit, askingBasis; g12): the one
   *  place the current asking is read. askingWords is his words, for display only; nothing is computed from them. */
  askingWords: varchar("askingWords", { length: 200 }),
  askingValue: numeric("askingValue", { mode: "number" }),
  /** per_sf_month | per_sf_year | per_month | total */
  askingUnit: varchar("askingUnit", { length: 16 }),
  /** A lease asking's basis: nnn | gross | modified_gross | full_service | industrial_gross. Null on a sale. */
  askingBasis: varchar("askingBasis", { length: 64 }),
  /** The day a lease listing's space is available from (fix_property availableOn; g12). */
  availableOn: date("availableOn"),
  /** How exact availableOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  availableOnPrecision: varchar("availableOnPrecision", { length: 8 }),
  /** The day his client needs the deal's space by, on a tenant rep, buyer rep or management deal (L91, 0141): typed by Claude from
   *  what he said ("they need the space by December 1"), compared in SQL with the day the space is available (the deal's status). */
  clientNeedsBy: date("clientNeedsBy"),
  /** How exact clientNeedsBy was said, typed (L65, 0172): day | month | season | quarter | year; the day is the period's first. None: a day. */
  clientNeedsByPrecision: varchar("clientNeedsByPrecision", { length: 8 }),
  /** The day he said it (L65, 0172). */
  clientNeedsBySaidOn: date("clientNeedsBySaidOn"),
  /** How exact clientNeedsBySaidOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  clientNeedsBySaidOnPrecision: varchar("clientNeedsBySaidOnPrecision", { length: 8 }),
  /** His words for it, as he said them ("next June"), typed by Claude (0182); none: not kept (a row from before, or a day given). */
  clientNeedsBySaid: text("clientNeedsBySaid"),
  /** True while it is a period still to be made a day (0182): set with the day by its precision; none on a row from before. */
  clientNeedsByConfirm: boolean("clientNeedsByConfirm"),
  /** The most his client will take on a yearly rent increase, on a tenant rep, buyer rep or management deal (L94, 0142): the figure and
   *  its unit (percent, or dollars per SF), typed by Claude from what he said ("a 3% cap on annual increases" is 3, percent), compared in
   *  SQL with the yearly increase of the round agreed or on the table (the deal's status). */
  clientIncreaseCapValue: numeric("clientIncreaseCapValue", { mode: "number" }),
  clientIncreaseCapUnit: varchar("clientIncreaseCapUnit", { length: 24 }),
  /** The day the lease (or purchase) signed on the deal starts (Flow 11, 0148): typed by Claude from what he said when the deal was won
   *  or signed ("Halcyon signed, the lease starts December 1"), never kept as a note. */
  leaseStartsOn: date("leaseStartsOn"),
  /** How exact leaseStartsOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  leaseStartsOnPrecision: varchar("leaseStartsOnPrecision", { length: 8 }),
  /** The listing agreement's effective and expiry days (fix_property / set_deal_stage; g12). */
  agreementStart: date("agreementStart"),
  /** How exact agreementStart is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  agreementStartPrecision: varchar("agreementStartPrecision", { length: 8 }),
  agreementEnd: date("agreementEnd"),
  /** How exact agreementEnd is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  agreementEndPrecision: varchar("agreementEndPrecision", { length: 8 }),
  /** A listing's specs as Claude typed them, as one JSON value (g12). Moved: each part is its own typed column below
   *  (step 6, 10-19; migration 0052); no longer written or read. */
  specs: jsonb("specs"),
  /*
   * A LISTING'S SPECS, EACH PART ITS OWN TYPED COLUMN (step 6, 10-19; rule 14; migration 0052; contract entities/listing.ts):
   * the kind of space (SPACE_TYPES), the clear height in feet, the doors that serve the space as a count per door kind
   * (DOOR_KINDS; doors whose kind he did not say counted apart), the parking spaces, the power (amps, the voltages as numbers,
   * the phase from POWER_PHASES), the restrooms (a count and a kind from RESTROOM_KINDS), the office and warehouse SF.
   */
  spaceType: varchar("spaceType", { length: 64 }),
  clearHeightFt: doublePrecision("clearHeightFt"),
  spaceDoorsDockHigh: integer("spaceDoorsDockHigh"),
  spaceDoorsGradeLevel: integer("spaceDoorsGradeLevel"),
  spaceDoorsDriveIn: integer("spaceDoorsDriveIn"),
  spaceDoorsRail: integer("spaceDoorsRail"),
  /** Doors that serve the space whose kind he did not say. */
  spaceDoorsKindNotSaid: integer("spaceDoorsKindNotSaid"),
  parkingSpaces: integer("parkingSpaces"),
  powerAmps: doublePrecision("powerAmps"),
  powerVolts: doublePrecision("powerVolts").array(),
  powerPhase: varchar("powerPhase", { length: 64 }),
  restroomCount: integer("restroomCount"),
  restroomKind: varchar("restroomKind", { length: 64 }),
  officeSf: doublePrecision("officeSf"),
  warehouseSf: doublePrecision("warehouseSf"),
  /** The day both parties consented in writing to the firm representing both sides of the building (record_consent; g9a).
   *  Written on both deals; null: not recorded. Replaces the "Both sides consented:" line in notes. */
  consentedOn: date("consentedOn"),
  /** How exact consentedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  consentedOnPrecision: varchar("consentedOnPrecision", { length: 8 }),
  /** The day the deal was marked off-market (op off_market on the deal's description; migration 0043): every document link
   *  on it asks for a typed acknowledgment. Null: not off-market. Was a "[off-market]" line in notes. */
  offMarketOn: date("offMarketOn"),
  /** How exact offMarketOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  offMarketOnPrecision: varchar("offMarketOnPrecision", { length: 8 }),
  /** HIS YES TO SHOW THIS LISTING OF HIS OWN ON HIS SITE (website item 1, 0164), and whose login said it. None: not shown. It leaves the
   *  site by itself when the deal is won, lost, archived, deleted, off market or its space gone (sitePages.ts onSiteNow). */
  onSiteAt: ts("onSiteAt"),
  onSiteBy: integer("onSiteBy"),
  /** His switch to show the asking rent on the listing's page; off (the start), the page says "Contact for rate" (0164). */
  showRentOnSite: boolean("showRentOnSite").notNull().default(false),
  /** Set by "delete that deal". Nothing is hard-deleted from chat; "undo that" clears it. */
  deletedAt: ts("deletedAt"),
  /** The person on the account who has this deal (New feature 83): whoever started it, until
   *  it is given to someone else. Null: started before an account could have several people,
   *  or given to someone on the team with no login; then the account's owner has it. */
  assignedTo: integer("assignedTo"),
  /**
   * The deal's place on its own kind's stage list and everything kept with it, as one JSON value (dealStages.ts, migration
   * 0025). Moved (step 6, 10-19; migration 0052): every part is a typed column below or a row of dealStageMoves,
   * dealShowings (with dealShowingAttendees) or dealStatusHistory (dealTrackStore.ts). Never written or read; its TypeScript
   * name says so (the column keeps its name).
   */
  stageTrackJson: jsonb("stageTrack"),
  /*
   * THE DEAL'S OWN STAGE LIST, TYPED (step 6, 10-19; rule 14; migration 0052; dealStages.ts StageTrack, dealTrackStore.ts):
   * the step it is at on its kind's list (`trackStage`), the stage it was closed from, their full agreement read against the
   * agreed terms (the upload, its name, when, whether a scan), his status for the deal in his words with when, the ties of a
   * signing on a listing (the deal that let the space; the listing's own deal; the deal a signing lost it to), how its name
   * follows its address. Its moves, showings and earlier statuses are rows of their own below.
   */
  trackStage: varchar("trackStage", { length: 32 }),
  trackClosedFrom: varchar("trackClosedFrom", { length: 20 }),
  agreementReadUploadId: integer("agreementReadUploadId").references((): AnyPgColumn => businessDocuments.id),
  agreementReadFileName: text("agreementReadFileName"),
  agreementReadAt: ts("agreementReadAt"),
  agreementReadScanned: boolean("agreementReadScanned"),
  statusSaid: text("statusSaid"),
  statusSaidAt: ts("statusSaidAt"),
  // Each a deal by a real foreign key (migration 0076).
  letDealId: integer("letDealId").references((): AnyPgColumn => deals.id),
  tiedListingId: integer("tiedListingId").references((): AnyPgColumn => deals.id),
  lostToDealId: integer("lostToDealId").references((): AnyPgColumn => deals.id),
  /** The listing on the market a tenant or buyer rep deal was opened on (the deal's open op, marketListingId), by its id:
   *  listings.id (a real foreign key, 0071). Null: opened on no listing on the market. */
  marketListingId: integer("marketListingId").references((): AnyPgColumn => listings.id),
  /** client_area: its name is its client and area until it has an address. */
  titleFrom: varchar("titleFrom", { length: 16 }),
  titleFollowedFrom: text("titleFollowedFrom"),
  titleFollowedTo: text("titleFollowedTo"),
  titleFollowedAt: ts("titleFollowedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  bizIdx: index("deals_business_idx").on(t.businessId),
  bizStageIdx: index("deals_business_stage_idx").on(t.businessId, t.stage),
  propIdx: index("deals_property_idx").on(t.propertyId),
  marketListingIdx: index("deals_market_listing_idx").on(t.marketListingId),
}));
export type Deal = typeof deals.$inferSelect;
export type InsertDeal = typeof deals.$inferInsert;

/**
 * A MOVE ON A DEAL'S STAGE LIST, ONE ROW EACH (step 6, 10-19; migration 0052): the step, when, why, and who moved it
 * (claude, owner, or deal: carried from the deal's own stage), oldest first. Was stageTrack.history. Written by
 * dealTrackStore.ts in the deal's own write; a move a later write no longer has is marked (`removedAt`), never deleted.
 */
export const dealStageMoves = pgTable("dealStageMoves", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The deal, deals.id (a real foreign key). */
  dealId: integer("dealId").notNull(),
  position: integer("position").notNull(),
  stage: varchar("stage", { length: 32 }).notNull(),
  at: ts("at"),
  reason: text("reason").notNull(),
  /** claude | owner | deal */
  by: varchar("by", { length: 8 }).notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  dealPosUq: uniqueIndex("deal_stage_moves_deal_position_uq").on(t.dealId, t.position),
  businessIdx: index("deal_stage_moves_business_idx").on(t.businessId),
}));

/**
 * A SHOWING ON A COMPANY'S OWN DEAL, ONE ROW EACH (step 6, 10-19; migration 0052; dealShowings.ts): its number on the
 * deal, where it stands, when (a moment, or a day alone, or neither: not known), the day it was recorded, his feedback, its
 * calendar entry. Was stageTrack.showings. Who attends is dealShowingAttendees.
 */
export const dealShowings = pgTable("dealShowings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The deal, deals.id (a real foreign key). */
  dealId: integer("dealId").notNull(),
  position: integer("position").notNull(),
  /** The showing's own number on its deal. */
  showingNo: integer("showingNo").notNull(),
  /** held | booked | cancelled | no_show */
  status: varchar("status", { length: 10 }).notNull(),
  at: ts("at"),
  day: date("day"),
  /** How exact day is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  dayPrecision: varchar("dayPrecision", { length: 8 }),
  /** The day it was recorded. */
  recordedOn: date("recordedOn").notNull(),
  /** How exact recordedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  recordedOnPrecision: varchar("recordedOnPrecision", { length: 8 }),
  feedback: text("feedback"),
  /** Its calendar entry, appointments.id. */
  appointmentId: integer("appointmentId"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  dealPosUq: uniqueIndex("deal_showings_deal_position_uq").on(t.dealId, t.position),
  businessIdx: index("deal_showings_business_idx").on(t.businessId),
  appointmentIdx: index("deal_showings_appointment_idx").on(t.businessId, t.appointmentId),
}));

/** WHO ATTENDS A SHOWING, ONE ROW EACH (step 6, 10-19; migration 0052): the contact, and their name on file when booked. */
export const dealShowingAttendees = pgTable("dealShowingAttendees", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The showing, dealShowings.id (a real foreign key). */
  showingId: integer("showingId").notNull(),
  position: integer("position").notNull(),
  /** The contact, customers.id (a real foreign key). */
  contactId: integer("contactId").notNull(),
  name: text("name").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  showingPosUq: uniqueIndex("deal_showing_attendees_showing_position_uq").on(t.showingId, t.position),
  businessIdx: index("deal_showing_attendees_business_idx").on(t.businessId),
}));

/**
 * HIS EARLIER STATUSES FOR A DEAL, ONE ROW EACH (step 6, 10-19; migration 0052): each status a close or a reopen replaced,
 * in his words, when it was said and until when. Was stageTrack.statusHistory.
 */
export const dealStatusHistory = pgTable("dealStatusHistory", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The deal, deals.id (a real foreign key). */
  dealId: integer("dealId").notNull(),
  position: integer("position").notNull(),
  said: text("said").notNull(),
  at: ts("at"),
  until: ts("until"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  dealPosUq: uniqueIndex("deal_status_history_deal_position_uq").on(t.dealId, t.position),
  businessIdx: index("deal_status_history_business_idx").on(t.businessId),
}));

// WHO is on a deal, and as WHAT.
//
// The role lives here and not on the contact, and that is the load-bearing decision in
// this whole model. A person is not "a landlord". They are a landlord on this deal and a
// buyer on the next one. Put role on the contact and that history fractures into three
// contacts who happen to share an email address.
export const dealParties = pgTable("dealParties", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The deal, deals.id (a real foreign key, 0071). */
  dealId: integer("dealId").notNull().references((): AnyPgColumn => deals.id),
  /** customers.id, the existing contact spine (a real foreign key, 0071). */
  contactId: integer("contactId").notNull().references((): AnyPgColumn => customers.id),
  /** landlord | tenant | buyer | seller | co_broker | vendor | attorney | lender | title | other */
  role: varchar("role", { length: 20 }).notNull(),
  /** The main one in this role: true or false as he said; null when it is not set (BUILD-1031 rule 4, 0203: empty is unknown). */
  isPrimary: boolean("isPrimary"),
  /** THE CLIENT THIS PERSON IS ON THE DEAL FOR (roles-1027, migration 0181): a company's person on its deal in the company's role is
   *  its contact there, not a second holder of the role; customers.id of that company. Null: they hold the role themselves. */
  forContactId: integer("forContactId").references((): AnyPgColumn => customers.id),
  note: text("note"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  /** When this person was taken off the deal (G3.1, rule 5): the row is marked, never deleted, and every reader skips it.
   *  Null: on the deal. Written only through the party store (entities/dealParty.ts). */
  removedAt: ts("removedAt"),
}, (t) => ({
  dealIdx: index("dealParties_deal_idx").on(t.dealId),
  contactIdx: index("dealParties_contact_idx").on(t.contactId),
  uq: uniqueIndex("dealParties_deal_contact_role_uq").on(t.dealId, t.contactId, t.role),
}));
export type DealParty = typeof dealParties.$inferSelect;
export type InsertDealParty = typeof dealParties.$inferInsert;

// The negotiation, as versions rather than as a field that gets overwritten.
//
// From a working broker: "You want to know what the last agreed upon terms were when you're negotiating
// four, five back and forth. You don't have to go back through a channel of emails that
// has fifty correspondences." Overwriting the terms answers that question with whatever
// happened most recently and loses everything else. Versioning answers it exactly.
//
// A letter of intent is not a separate document type. It is these terms, at one version,
// rendered onto the firm's own letterhead.
export const dealTerms = pgTable("dealTerms", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The deal, deals.id (a real foreign key, 0071). */
  dealId: integer("dealId").notNull().references((): AnyPgColumn => deals.id),
  version: integer("version").notNull(),
  /** draft | sent | countered | accepted | superseded | declined (a losing company's open offer at another's signing) */
  status: varchar("status", { length: 16 }).default("draft").notNull(),
  /** us | them, who moved. A counter from the other side is a version too. */
  authoredBy: varchar("authoredBy", { length: 8 }).default("us").notNull(),
  /**
   * The old any-key map of the terms (premises, use, term, base rate...). Moved: every term is its typed columns below
   * (G3.10); migration 0050 copies what is left into them and counts anything that cannot be typed. Empty on a new round
   * (migration 0070 lets it be) and never read by the app.
   */
  terms: jsonb("terms"),
  /** The old map of each term's figure ({ value, unit }). Moved into the `<term>Value`/`Unit`/`Basis`/`Plain`/`On` columns (migration 0050); never written or read. */
  figures: jsonb("figures"),
  /**
   * The day the two sides accepted this round, when it is known: from the signed agreement or his own words,
   * set by Claude (acceptedOn.ts; migration 0028). Never the day the round was entered here, which is
   * createdAt. Null on every round until it is set.
   */
  acceptedOn: date("acceptedOn"),
  /** How exact acceptedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  acceptedOnPrecision: varchar("acceptedOnPrecision", { length: 8 }),
  /**
   * The status the round before had when this one overtook it (draft, sent or countered), so an undo of this round
   * puts it back (migration 0033; night #47). Null when it overtook nothing, or was written before the column.
   */
  overtookStatus: varchar("overtookStatus", { length: 16 }),
  /**
   * The chat turn that saved this round, by its run id (_core/turnScope.ts currentTurnId; migration 0226, item 2.8b): a second save
   * of the same terms in the same turn finds this round and writes none. Null for a round saved outside a chat turn (a door, a
   * screen's button) and on every round written before the column.
   */
  askedInTurn: varchar("askedInTurn", { length: 64 }),
  /** What moved since the previous version. Moved to dealTermChanges, one typed row per term (migration 0050); never written or read. */
  changes: jsonb("changes"),
  note: text("note"),
  /**
   * The round's terms, figures and changes exactly as first stored, kept once when the one-time copy (g9c,
   * drizzle/pending/g9c-typedreads-copy.ts) moved older term names onto the template's keys or wrote a rate's carried
   * words onto the round. Null on every round the copy did not touch. Never read by the app; never wiped (rule 5).
   * Document, not a fact: a verbatim original kept as an audit of a one-time copy, never read for a value (step 6, 10-19).
   */
  asFirstStored: jsonb("asFirstStored"),
  /*
   * THE ROUND'S TERMS AS TYPED COLUMNS (G3.10, 10-17; rule 14; drizzle/pending/g3-10-terms.sql). Each term the lease and
   * purchase letters negotiate is its own columns: his words (`<term>`), and, for a term that is a figure, the number
   * (`<term>Value`), its unit (`<term>Unit`, one of termFigures.ts FIGURE_UNITS), a rent's basis (`<term>Basis`, one of
   * LEASE_BASES) and Claude's reading that his words say nothing beyond the figure (`<term>Plain`). Written only through
   * the round's store (entities/termsRound.ts TERMS_STORE); every reader reads them through its projection. The old
   * `terms` and `figures` above are no longer written (a new round keeps `terms` as {} and `figures` empty) and never
   * read by the app; scripts/copy-g3-10-1017.ts copies what they typed exactly into these columns, once.
   */
  premises: text("premises"),
  premisesValue: numeric("premisesValue", { mode: "number" }),
  premisesUnit: varchar("premisesUnit", { length: 24 }),
  premisesPlain: boolean("premisesPlain"),
  use: text("use"),
  term: text("term"),
  termValue: numeric("termValue", { mode: "number" }),
  termUnit: varchar("termUnit", { length: 24 }),
  termPlain: boolean("termPlain"),
  optionPeriod: text("optionPeriod"),
  optionPeriodValue: numeric("optionPeriodValue", { mode: "number" }),
  optionPeriodUnit: varchar("optionPeriodUnit", { length: 24 }),
  optionPeriodPlain: boolean("optionPeriodPlain"),
  /** How many options of that period ("two 5-year options": 2), a count (migration 0075). Null: not said. */
  optionPeriodCount: integer("optionPeriodCount"),
  baseRate: text("baseRate"),
  baseRateValue: numeric("baseRateValue", { mode: "number" }),
  baseRateUnit: varchar("baseRateUnit", { length: 24 }),
  baseRateBasis: varchar("baseRateBasis", { length: 64 }),
  baseRatePlain: boolean("baseRatePlain"),
  operatingExpenses: text("operatingExpenses"),
  operatingExpensesValue: numeric("operatingExpensesValue", { mode: "number" }),
  operatingExpensesUnit: varchar("operatingExpensesUnit", { length: 24 }),
  operatingExpensesPlain: boolean("operatingExpensesPlain"),
  securityDeposit: text("securityDeposit"),
  securityDepositValue: numeric("securityDepositValue", { mode: "number" }),
  securityDepositUnit: varchar("securityDepositUnit", { length: 24 }),
  securityDepositPlain: boolean("securityDepositPlain"),
  optionRate: text("optionRate"),
  optionRateValue: numeric("optionRateValue", { mode: "number" }),
  optionRateUnit: varchar("optionRateUnit", { length: 24 }),
  optionRateBasis: varchar("optionRateBasis", { length: 64 }),
  optionRatePlain: boolean("optionRatePlain"),
  rentalCommencement: text("rentalCommencement"),
  rentalCommencementValue: numeric("rentalCommencementValue", { mode: "number" }),
  rentalCommencementUnit: varchar("rentalCommencementUnit", { length: 24 }),
  rentalCommencementPlain: boolean("rentalCommencementPlain"),
  /** The day, when the term is one (a real date, rule 14; never a number). */
  rentalCommencementOn: date("rentalCommencementOn"),
  /** How exact rentalCommencementOn was said (0182): month, season, quarter, half, third or year; the day is the period's first. None: a day. */
  rentalCommencementOnPrecision: varchar("rentalCommencementOnPrecision", { length: 8 }),
  /** True while rentalCommencementOn is a period still to be made a day (0182); none on a row from before. */
  rentalCommencementOnConfirm: boolean("rentalCommencementOnConfirm"),
  deliveryOfPremises: text("deliveryOfPremises"),
  deliveryOfPremisesValue: numeric("deliveryOfPremisesValue", { mode: "number" }),
  deliveryOfPremisesUnit: varchar("deliveryOfPremisesUnit", { length: 24 }),
  deliveryOfPremisesPlain: boolean("deliveryOfPremisesPlain"),
  /** The day, when the term is one (a real date, rule 14; never a number). */
  deliveryOfPremisesOn: date("deliveryOfPremisesOn"),
  /** How exact deliveryOfPremisesOn was said (0182): month, season, quarter, half, third or year; the day is the period's first. None: a day. */
  deliveryOfPremisesOnPrecision: varchar("deliveryOfPremisesOnPrecision", { length: 8 }),
  /** True while deliveryOfPremisesOn is a period still to be made a day (0182); none on a row from before. */
  deliveryOfPremisesOnConfirm: boolean("deliveryOfPremisesOnConfirm"),
  lessorWork: text("lessorWork"),
  conditionOfPremises: text("conditionOfPremises"),
  commissions: text("commissions"),
  commissionsValue: numeric("commissionsValue", { mode: "number" }),
  commissionsUnit: varchar("commissionsUnit", { length: 24 }),
  commissionsPlain: boolean("commissionsPlain"),
  freeRent: text("freeRent"),
  freeRentValue: numeric("freeRentValue", { mode: "number" }),
  freeRentUnit: varchar("freeRentUnit", { length: 24 }),
  freeRentPlain: boolean("freeRentPlain"),
  tiAllowance: text("tiAllowance"),
  tiAllowanceValue: numeric("tiAllowanceValue", { mode: "number" }),
  tiAllowanceUnit: varchar("tiAllowanceUnit", { length: 24 }),
  tiAllowancePlain: boolean("tiAllowancePlain"),
  annualIncrease: text("annualIncrease"),
  annualIncreaseValue: numeric("annualIncreaseValue", { mode: "number" }),
  annualIncreaseUnit: varchar("annualIncreaseUnit", { length: 24 }),
  annualIncreasePlain: boolean("annualIncreasePlain"),
  commissionPaidBy: text("commissionPaidBy"),
  assignment: text("assignment"),
  equipment: text("equipment"),
  purchasePrice: text("purchasePrice"),
  purchasePriceValue: numeric("purchasePriceValue", { mode: "number" }),
  purchasePriceUnit: varchar("purchasePriceUnit", { length: 24 }),
  purchasePricePlain: boolean("purchasePricePlain"),
  inspectionDays: text("inspectionDays"),
  inspectionDaysValue: numeric("inspectionDaysValue", { mode: "number" }),
  inspectionDaysUnit: varchar("inspectionDaysUnit", { length: 24 }),
  inspectionDaysPlain: boolean("inspectionDaysPlain"),
  titleAndSurvey: text("titleAndSurvey"),
  titleAndSurveyValue: numeric("titleAndSurveyValue", { mode: "number" }),
  titleAndSurveyUnit: varchar("titleAndSurveyUnit", { length: 24 }),
  titleAndSurveyPlain: boolean("titleAndSurveyPlain"),
  closingCost: text("closingCost"),
  closingCostValue: numeric("closingCostValue", { mode: "number" }),
  closingCostUnit: varchar("closingCostUnit", { length: 24 }),
  closingCostPlain: boolean("closingCostPlain"),
  earnestMoney: text("earnestMoney"),
  earnestMoneyValue: numeric("earnestMoneyValue", { mode: "number" }),
  earnestMoneyUnit: varchar("earnestMoneyUnit", { length: 24 }),
  earnestMoneyPlain: boolean("earnestMoneyPlain"),
  earnestMoneyIncreased: text("earnestMoneyIncreased"),
  earnestMoneyIncreasedValue: numeric("earnestMoneyIncreasedValue", { mode: "number" }),
  earnestMoneyIncreasedUnit: varchar("earnestMoneyIncreasedUnit", { length: 24 }),
  earnestMoneyIncreasedPlain: boolean("earnestMoneyIncreasedPlain"),
  closingDays: text("closingDays"),
  closingDaysValue: numeric("closingDaysValue", { mode: "number" }),
  closingDaysUnit: varchar("closingDaysUnit", { length: 24 }),
  closingDaysPlain: boolean("closingDaysPlain"),
  /** The day, when the term is one (a real date, rule 14; never a number). */
  closingDaysOn: date("closingDaysOn"),
  /** How exact closingDaysOn was said (0182): month, season, quarter, half, third or year; the day is the period's first. None: a day. */
  closingDaysOnPrecision: varchar("closingDaysOnPrecision", { length: 8 }),
  /** True while closingDaysOn is a period still to be made a day (0182); none on a row from before. */
  closingDaysOnConfirm: boolean("closingDaysOnConfirm"),
  titleCompany: text("titleCompany"),
  exclusivityDays: text("exclusivityDays"),
  exclusivityDaysValue: numeric("exclusivityDaysValue", { mode: "number" }),
  exclusivityDaysUnit: varchar("exclusivityDaysUnit", { length: 24 }),
  exclusivityDaysPlain: boolean("exclusivityDaysPlain"),
  commission: text("commission"),
  commissionValue: numeric("commissionValue", { mode: "number" }),
  commissionUnit: varchar("commissionUnit", { length: 24 }),
  commissionPlain: boolean("commissionPlain"),
  offerExpires: text("offerExpires"),
  offerExpiresValue: numeric("offerExpiresValue", { mode: "number" }),
  offerExpiresUnit: varchar("offerExpiresUnit", { length: 24 }),
  offerExpiresPlain: boolean("offerExpiresPlain"),
  /** The day, when the term is one (a real date, rule 14; never a number). */
  offerExpiresOn: date("offerExpiresOn"),
  /** How exact offerExpiresOn was said (0182): month, season, quarter, half, third or year; the day is the period's first. None: a day. */
  offerExpiresOnPrecision: varchar("offerExpiresOnPrecision", { length: 8 }),
  /** True while offerExpiresOn is a period still to be made a day (0182); none on a row from before. */
  offerExpiresOnConfirm: boolean("offerExpiresOnConfirm"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  dealIdx: index("dealTerms_deal_idx").on(t.dealId),
  uq: uniqueIndex("dealTerms_deal_version_uq").on(t.dealId, t.version),
  turnIdx: index("dealTerms_deal_turn_idx").on(t.dealId, t.askedInTurn),
}));
export type DealTerm = typeof dealTerms.$inferSelect;
export type InsertDealTerm = typeof dealTerms.$inferInsert;

/**
 * WHAT MOVED IN A ROUND, ONE ROW PER TERM (step 6, 10-19; rule 14; migration 0050): the round's own record of what changed
 * since the round before, computed when the round is written. It was `dealTerms.changes`, a JSON list; a flagged removal
 * decides which terms a round drops when the rounds are folded, so each line is typed here. A round written over (the
 * carried round taking a first offer's place, a correction) marks the lines it no longer has (`removedAt`), never deletes
 * them (rule 5). Contract: entities/termsRound.ts TERMS_ROUND_CHANGE; written and read by dealTerms.ts only.
 */
export const dealTermChanges = pgTable("dealTermChanges", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The round, dealTerms.id (a real foreign key). */
  dealTermId: integer("dealTermId").notNull(),
  /** Its place in the round's list, from 0. */
  position: integer("position").notNull(),
  /** The term's key (a round's term, or a field he added on rounds). */
  field: text("field").notNull(),
  /** The term's label when it moved; null when the round kept none (read with the template's label). */
  label: text("label"),
  /** What it said before, and after; null: none (added, or not restated). */
  fromWords: text("fromWords"),
  toWords: text("toWords"),
  /** true when he said to drop the term in this round (the only way a term leaves a round). */
  removed: boolean("removed").default(false).notNull(),
  /** When a rewrite of the round took this line off (kept, never deleted). Null: on the round. */
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  roundPosUq: uniqueIndex("deal_term_changes_round_position_uq").on(t.dealTermId, t.position),
  businessIdx: index("deal_term_changes_business_idx").on(t.businessId),
}));

// NOTES, the things the owner TELLS the system, as opposed to the documents they upload.
//
// "Marrick Law always pays late." "This owner hates jargon, keep it to one page." "Never
// use the lobby photo, the sign is wrong." Nobody uploads these. They come out of the
// owner's mouth, and every document we write has to consult them first.
//
// Deliberately NOT the knowledge base. That is one text blob describing the business.
// A note behaves differently: it belongs to ONE thing (a property, a tenant, an owner),
// it changes, and a stale one is worse than none, "pays late" must be correctable the
// day they start paying on time, or it quietly poisons every report after it.
//
// Also deliberately not a task. A task is work with a deadline and it gets done. A note
// is standing context and it never gets done.
export const notes = pgTable("notes", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The note itself, in the owner's words. */
  body: text("body").notNull(),
  /** What it is about: business | property | tenant | owner | contact | document. */
  subjectType: varchar("subjectType", { length: 24 }).default("business").notNull(),
  /** Normalised match key ("405 kestrow avenue"), so a note can be found from a
   *  document's own words without an exact-string match. Empty for business-wide notes. */
  subjectKey: varchar("subjectKey", { length: 200 }).default("").notNull(),
  /** How the owner named it, shown back to them verbatim. */
  subjectLabel: varchar("subjectLabel", { length: 200 }),
  /** said = overheard in conversation; explicit = "remember this"; manual = typed in. */
  source: varchar("source", { length: 16 }).default("said").notNull(),
  status: varchar("status", { length: 16 }).default("active").notNull(), // active | archived
  /** Last time a document actually used it, how a dead note becomes visible. */
  lastUsedAt: ts("lastUsedAt"),
  /** The note that corrected this one. Set when a correction archives it; the old
   *  fact is kept as history rather than deleted (server/memorySupersede.ts). */
  supersededBy: integer("supersededBy"),
  /** The person who said it (New feature 83). Null: the crew, or before. */
  createdBy: integer("createdBy"),
  /** For a note that is a piece of work (a client's search): the person it is given to.
   *  Null: whoever said it has it (`createdBy`), else the account's owner. */
  assignedTo: integer("assignedTo"),
  /** RETIRED (step 6, migration 0058): the old JSON list of the records it is also on (migration 0032), now rows of noteLinks. Nothing reads or writes it. */
  oldLinks: jsonb("links"),
  /** The record it is about, by id, as Claude passed it with its kind in `subjectType` (contact | property | deal).
   *  Null: a note about the business, never matched to a record by its words (pending g6-notes). */
  subjectId: integer("subjectId"),
  // ── THE OWNER'S KNOWLEDGE FEED (the owner's spec 10-22, migration 0130): each note he tells is a dated, typed entry. ──
  /** Claude's one line for it; his own words stay whole in `body`. */
  summary: text("summary"),
  /** How it came in: text | voice | photo. (`source` keeps its own meaning: said | explicit | manual.) */
  medium: varchar("medium", { length: 8 }),
  /** deal news | space news | market take | client story | business update | photo | personal, or a word of his (open list). */
  kind: varchar("kind", { length: 40 }),
  /** private (never outside his own chat) | internal (the default: reason, rank, remind) | publishable (on his yes). */
  usage: varchar("usage", { length: 16 }).default("internal").notNull(),
  /** His yes to public use: when, and the signed-in person whose yes it was (to the entry, or to a draft that quotes it). */
  usageApprovedAt: ts("usageApprovedAt"),
  usageApprovedBy: integer("usageApprovedBy"),
  /** When Claude read the entry and set its sensitivity flags (null: never read, so never publishable). */
  sensitivityReadAt: ts("sensitivityReadAt"),
  /** The sensitivity flags, each typed, set by Claude reading the entry at save time (never by a word list). */
  flagClientConfidential: boolean("flagClientConfidential").default(false).notNull(),
  flagDealTerms: boolean("flagDealTerms").default(false).notNull(),
  flagPersonal: boolean("flagPersonal").default(false).notNull(),
  flagComplaint: boolean("flagComplaint").default(false).notNull(),
  flagOpinionOfPerson: boolean("flagOpinionOfPerson").default(false).notNull(),
  flagCompetitor: boolean("flagCompetitor").default(false).notNull(),
  flagProfanity: boolean("flagProfanity").default(false).notNull(),
  flagHealth: boolean("flagHealth").default(false).notNull(),
  flagLegal: boolean("flagLegal").default(false).notNull(),
  flagMoney: boolean("flagMoney").default(false).notNull(),
  /** His own per-entry override: a flagged entry made publishable on his explicit word. */
  publishOverrideAt: ts("publishOverrideAt"),
  publishOverrideBy: integer("publishOverrideBy"),
  /** 1 for a new entry; an edit is a new entry with the next version, the old one archived pointing at it (supersededBy). */
  version: integer("version").default(1).notNull(),
  /** His photo as he sent it (a library row, his only). */
  photoOriginalId: integer("photoOriginalId").references(() => mediaAssets.id),
  /** The copy for public use: location and every other camera detail taken out. */
  photoPublicId: integer("photoPublicId").references(() => mediaAssets.id),
  /** The document he said to keep in his knowledge (a library upload, his only; D8, 0150). */
  documentId: integer("documentId"),
  /** Every other value he gave, typed: {key: {value, unit, raw}}. */
  extras: jsonb("extras").$type<Record<string, { value: string | number | boolean | null; unit: string | null; raw: string | null }>>(),
  /** His own delete: the words and photos erased for good; the bare row stays so links do not break. */
  deletedAt: ts("deletedAt"),
  deletedBy: integer("deletedBy"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  createdIdx: index("notes_business_created_idx").on(t.businessId, t.createdAt),
  bizIdx: index("notes_business_idx").on(t.businessId),
  subjectIdx: index("notes_business_subject_idx").on(t.businessId, t.subjectKey),
  // The support screens read by subject type across accounts (migration 0015).
  subjectTypeIdx: index("notes_subject_type_idx").on(t.subjectType, t.businessId),
}));
export type Note = typeof notes.$inferSelect;
export type InsertNote = typeof notes.$inferInsert;

/**
 * ONE RECORD A NOTE IS ALSO ON (step 6, migration 0058; a user's #3555 and #3762, verticals/realestate/noteLinks.ts): a
 * deal, a client search, a tenant or a building, exactly one of them, by its id with a real foreign key. Untied: marked
 * removed, never deleted (rule 5).
 */
export const noteLinks = pgTable("noteLinks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  noteId: integer("noteId").notNull().references(() => notes.id),
  position: integer("position").notNull(),
  dealId: integer("dealId").references(() => deals.id),
  searchId: integer("searchId").references(() => searches.id),
  tenancyId: integer("tenancyId").references(() => tenancies.id),
  propertyId: integer("propertyId").references(() => properties.id),
  /** A contact the note is on, by id (the knowledge feed, 0130). */
  contactId: integer("contactId").references(() => customers.id),
  /** A space the note is on, by id (the knowledge feed, 0130). */
  listingId: integer("listingId").references(() => listings.id),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  contactIdx: index("note_links_contact_idx").on(t.businessId, t.contactId),
  listingIdx: index("note_links_listing_idx").on(t.businessId, t.listingId),
  placeUq: uniqueIndex("note_links_place_uq").on(t.noteId, t.position),
  dealIdx: index("note_links_deal_idx").on(t.businessId, t.dealId),
  searchIdx: index("note_links_search_idx").on(t.businessId, t.searchId),
  tenancyIdx: index("note_links_tenancy_idx").on(t.businessId, t.tenancyId),
  propertyIdx: index("note_links_property_idx").on(t.businessId, t.propertyId),
}));

/**
 * WHICH TURNS TOUCHED AN ENTRY OF HIS KNOWLEDGE (0131): kept, changed, listed or used it, by the entry's id and the turn's own id
 * (its trace's turnId, its job's runId, the turnId on its messages). His delete erases those turns' words. Ids only.
 */
export const noteTurns = pgTable("noteTurns", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  noteId: integer("noteId").notNull().references(() => notes.id),
  turnId: varchar("turnId", { length: 96 }).notNull(),
  threadId: integer("threadId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  noteTurnUq: uniqueIndex("note_turns_note_turn_uq").on(t.noteId, t.turnId),
  bizIdx: index("note_turns_business_idx").on(t.businessId, t.noteId),
}));

export type PushToken = typeof pushTokens.$inferSelect;
export type InsertPushToken = typeof pushTokens.$inferInsert;

export type SendingDomain = typeof sendingDomains.$inferSelect;
export type InsertSendingDomain = typeof sendingDomains.$inferInsert;

// Per-RECIPIENT record of a campaign email send, the join key for Resend's
// open/click webhooks (`messageId`). Deliberately NOT `contactEvents`: that table has
// no messageId to join on and its `customerId` is NOT NULL, while campaigns can go to
// ad-hoc addresses that aren't customers. Shape mirrors `reviewRequests`, which
// already stores a provider message id per recipient and works.
export const campaignSends = pgTable("campaignSends", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  campaignId: integer("campaignId").notNull(),
  customerId: integer("customerId"), // null when sent to an ad-hoc address
  email: varchar("email", { length: 320 }).notNull(),
  messageId: varchar("messageId", { length: 255 }), // Resend id, null if the send failed
  status: varchar("status", { length: 16 }).default("sent").notNull(), // sent | failed
  error: text("error"),
  // Engagement, flipped by the Resend webhook. Counts let us tell "opened once" from
  // "opened five times" without a second table.
  openedAt: ts("openedAt"),
  clickedAt: ts("clickedAt"),
  openCount: integer("openCount").default(0).notNull(),
  clickCount: integer("clickCount").default(0).notNull(),
  bouncedAt: ts("bouncedAt"),
  complainedAt: ts("complainedAt"),
  sentAt: ts("sentAt").defaultNow().notNull(),
});
export type CampaignSend = typeof campaignSends.$inferSelect;
export type InsertCampaignSend = typeof campaignSends.$inferInsert;

// ═══ Module 2, Hyper-Local Microsite Engine ═════════════════════════════════
// AI-generated, SEO/GEO-optimized landing pages served server-side at /s/{slug}.
// Sections are stored in contentJson so we don't need a separate rows table.
export const microsites = pgTable("microsites", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The template and version it is drawn with (2.12, 0232): classic / 2026-11 for every one made before. */
  drawnTemplate: varchar("drawnTemplate", { length: 24 }),
  drawnVersion: varchar("drawnVersion", { length: 16 }),
  eventId: integer("eventId"), // optional link to a businessEvents row
  templateType: varchar("templateType", { length: 32 }).default("event").notNull(), // event | neighborhood | seasonal | persona | post_event
  title: varchar("title", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 255 }).notNull(), // globally unique, used in /s/{slug}
  targetKeyword: varchar("targetKeyword", { length: 255 }),
  metaDescription: text("metaDescription"),
  heroHeadline: text("heroHeadline"),
  heroSubhead: text("heroSubhead"),
  ctaText: varchar("ctaText", { length: 120 }),
  /** RETIRED (G3.8): the old list of sections and the design entry, copied to `sections`, `look` and `accent`; nothing reads
   *  or writes it (migration 0049 fills `sections` from it where a page has none, and counts what it could not). */
  oldContentJson: jsonb("contentJson"),
  // ── The page's HARD FACTS, owner-editable, per site ──────────────────────────
  // Every specific a page can state, price, dates, times, capacity, CTA, lives
  // HERE and nowhere else. The generator is forbidden from inventing them or
  // lifting them from knowledgeBase/memory, which is exactly how a stale one-week
  // promo ("$100") ended up printed on a page the owner never priced.
  //
  // Rendering is DETERMINISTIC from this record, not LLM-written: an absent field
  // renders nothing at all rather than a guess. That makes the page editable at any
  // time (change the date → the page changes) with zero re-hallucination risk, and
  // it's why editing is safe to expose in chat AND on the page.
  // RETIRED (step 6, migration 0049): the facts were copied to their own columns in G3.8, and the automatic site updates'
  // state to the growth columns and child rows below. Nothing reads or writes it.
  oldDetails: jsonb("details"),
  /** The page is free, as a typed flag (rule 14, 10-17; g9c): the page says Free from this, never from the price's words. */
  priceFree: boolean("priceFree"),
  // Per-page colour preset (server/micrositePalettes.ts). Deliberately NOT inside
  // `details`: that record is the facts the page may state, and its values feed the
  // copy scrub's allow-list, a palette called "Sunset" would license the word
  // "sunset" in prose. Null / "brand" = inherit the business's brand colours.
  paletteKey: varchar("paletteKey", { length: 24 }),
  status: varchar("status", { length: 16 }).default("draft").notNull(), // draft | published | archived
  views: integer("views").default(0).notNull(),
  /** What the crew made it for, typed (G3.15b): "review_wall" for the review wall (goalActions/reviewWall.ts). Null: his own page. */
  madeFor: varchar("madeFor", { length: 40 }),
  publishedAt: ts("publishedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  // ── THE PAGE, TYPED (G3.8, 10-17; server/entities/horizontal/page.ts, migration drizzle/pending/g3-8-pages.sql) ──
  // Every fact a page states, each in its own column, written only through the page's store. Before these, the sections
  // and the look lived in one list (`contentJson`, with a design entry inside it) and the facts in one object (`details`);
  // scripts/copy-g3-8-1017.ts copied them here, and nothing reads them from there any more. `details` keeps only the
  // automatic site updates' own state (siteGrowth.ts), which is no fact he states.
  /** The page's sections, in order, each a typed section (micrositeSections.ts). Document, not a fact (step 6): the page's
   *  layout blocks of copy, written by the generator and grounded against his records, rendered whole; the facts a page
   *  states are its own columns and child rows. */
  sections: jsonb("sections"),
  /** The page's look (pageDesign.ts PAGE_TEMPLATES); none: a page made before the design keeps its first look. */
  look: varchar("look", { length: 24 }),
  /** The page's own colour, "#rrggbb". */
  accent: varchar("accent", { length: 7 }),
  /** The price as he said it ("from $80"), what it covers ("per session"). */
  price: varchar("price", { length: 200 }),
  priceUnit: varchar("priceUnit", { length: 200 }),
  /** The day it happens or starts, and the last day of a run. */
  startDate: date("startDate"),
  /** How exact startDate is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  startDatePrecision: varchar("startDatePrecision", { length: 8 }),
  endDate: date("endDate"),
  /** How exact endDate is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  endDatePrecision: varchar("endDatePrecision", { length: 8 }),
  /** Its times as he said them ("8pm"). */
  startTime: varchar("startTime", { length: 60 }),
  endTime: varchar("endTime", { length: 60 }),
  /** Where, when it is not the business's own address. */
  location: varchar("location", { length: 400 }),
  /** The cap on places he stated. */
  capacity: integer("capacity"),
  /** The button's words, what it does (form | call | link) and, for a link, where it goes (http or https). */
  ctaLabel: varchar("ctaLabel", { length: 200 }),
  ctaType: varchar("ctaType", { length: 8 }),
  ctaHref: varchar("ctaHref", { length: 2000 }),
  /** Terms he stated, and anything else he wants stated, in his words. */
  terms: text("terms"),
  notes: text("notes"),
  /** RETIRED (step 6, migration 0049): the page's key figures and tables of facts, now rows of pageKeyFacts, pageFactTables
   *  and pageFactTableRows. Nothing reads or writes them. */
  oldKeyFacts: jsonb("keyFacts"),
  oldFactTables: jsonb("factTables"),
  /** The deal the page is about, when it was made from one (its figures on file). */
  dealId: integer("dealId"),
  /** The event a post was made from (website item 2, 0165): just_listed or just_leased, and the deal's #id; one post per event. */
  madeFromKind: varchar("madeFromKind", { length: 24 }),
  madeFromId: integer("madeFromId"),
  /** When the page was withdrawn: marked, never deleted (rule 5); out of every read from then on. */
  withdrawnAt: ts("withdrawnAt"),
  // ── THE AUTOMATIC SITE UPDATES' OWN STATE, TYPED (step 6, migration 0049; server/siteGrowth.ts) ──
  // The row's bookkeeping, written with the store and never on the record of changes: whether he paused the updates, when
  // the last pass ran, and the visibility score recorded then (only from a real scan). The answers the updates put on the
  // page and their history are child rows (pageGrowthAnswers, pageGrowthEvents).
  growthPaused: boolean("growthPaused"),
  growthLastRunAt: ts("growthLastRunAt"),
  growthLastScore: doublePrecision("growthLastScore"),
});
export type Microsite = typeof microsites.$inferSelect;
export type InsertMicrosite = typeof microsites.$inferInsert;

/** ONE KEY FIGURE ON A PAGE (step 6, migration 0049): its name on the page and its value, verbatim ("Size": "9,000 SF"). */
export const pageKeyFacts = pgTable("pageKeyFacts", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  micrositeId: integer("micrositeId").notNull().references(() => microsites.id),
  position: integer("position").notNull(),
  label: text("label").notNull(),
  value: text("value").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("page_key_facts_place_uq").on(t.micrositeId, t.position),
}));

/** ONE TABLE OF FACTS ON A PAGE (step 6, migration 0049): its heading and its column names, verbatim; its rows below. */
export const pageFactTables = pgTable("pageFactTables", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  micrositeId: integer("micrositeId").notNull().references(() => microsites.id),
  position: integer("position").notNull(),
  heading: text("heading").notNull(),
  columnNames: text("columnNames").array().notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("page_fact_tables_place_uq").on(t.micrositeId, t.position),
}));

/** ONE ROW OF A PAGE'S TABLE OF FACTS (step 6, migration 0049): its cells in the table's column order; one not on file is empty. */
export const pageFactTableRows = pgTable("pageFactTableRows", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  factTableId: integer("factTableId").notNull().references(() => pageFactTables.id),
  position: integer("position").notNull(),
  cells: text("cells").array().notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("page_fact_table_rows_place_uq").on(t.factTableId, t.position),
}));

/**
 * ONE ANSWER THE AUTOMATIC SITE UPDATES PUT ON A PAGE (step 6, migration 0049; siteGrowth.ts, the no-fabrication ledger): the
 * question, the answer, and the record it is traceable to (hours | contact | offer | review | note, with the rows' ids).
 * The ledger is rebuilt each pass: an answer it no longer carries is marked removed, never deleted.
 */
export const pageGrowthAnswers = pgTable("pageGrowthAnswers", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  micrositeId: integer("micrositeId").notNull().references(() => microsites.id),
  position: integer("position").notNull(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  sourceKind: varchar("sourceKind", { length: 16 }).notNull(),
  sourceIds: integer("sourceIds").array(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("page_growth_answers_place_uq").on(t.micrositeId, t.position),
}));

/** ONE LINE OF A PAGE'S SITE-UPDATE HISTORY (step 6, migration 0049): when, what (drafted | grown | reverted | paused | resumed), the line said. Only grows. */
export const pageGrowthEvents = pgTable("pageGrowthEvents", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  micrositeId: integer("micrositeId").notNull().references(() => microsites.id),
  position: integer("position").notNull(),
  at: ts("at").notNull(),
  kind: varchar("kind", { length: 16 }).notNull(),
  summary: text("summary").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("page_growth_events_place_uq").on(t.micrositeId, t.position),
}));

// ═══ Module 3, Paid Ads Strategy ════════════════════════════════════════════
// We don't launch ads directly (Google Ads / Meta API access is pending). Instead
// the AI produces a detailed, ready-to-run paid STRATEGY (targeting + creative +
// budget) that the owner runs manually, and that converts into a landing-page
// magnet (a Module-2 microsite).
export const adStrategies = pgTable("adStrategies", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  goal: varchar("goal", { length: 48 }), // foot_traffic | leads | event | awareness
  objective: text("objective"), // AI plain-English summary of the plan
  /** Where it runs, typed (step 6, migration 0058): the column "platformKeys", e.g. google_search, meta_feed, instagram_stories. */
  platforms: text("platformKeys").array(),
  // ── WHO IT REACHES, TYPED (step 6, migration 0058; ads.ts reads each): the radius in miles around the business, the age
  // brackets (18-24 ... 65+; none: all adults), the gender (all | male | female), the interests and search keywords, and the
  // targeting note in his words. ──
  audienceRadiusMiles: doublePrecision("audienceRadiusMiles"),
  audienceAgeBrackets: text("audienceAgeBrackets").array(),
  audienceGender: varchar("audienceGender", { length: 8 }),
  audienceInterests: text("audienceInterests").array(),
  audienceKeywords: text("audienceKeywords").array(),
  audienceNote: text("audienceNote"),
  /** RETIRED (step 6, migration 0058): the old JSON platforms, audience and creatives, copied to the columns above and to
   *  adCreatives. Nothing reads or writes them. */
  oldPlatforms: jsonb("platforms"),
  oldAudience: jsonb("audience"),
  oldCreatives: jsonb("creatives"),
  // ⚠️ NOT necessarily dollars. Meta and Google interpret the number you send in the AD
  // ACCOUNT's own currency, a real linked account came back INR with a ₹95.81/day floor,
  // so a plan launched as "25" landed as ₹25/day and silently never delivered.
  budgetDaily: integer("budgetDaily"), // daily spend, in `budgetCurrency`
  // ISO 4217. NULL = written before we tracked this, i.e. the legacy implicit-USD
  // assumption. Set by `paidStrategy.convertBudget` at a real, dated ECB rate, never
  // inferred, so a converted plan can't silently be read as dollars again.
  budgetCurrency: varchar("budgetCurrency", { length: 3 }),
  durationDays: integer("durationDays"),
  micrositeId: integer("micrositeId"), // the landing-page magnet (Module 2)
  eventId: integer("eventId"),
  status: varchar("status", { length: 16 }).default("draft").notNull(), // draft | live | archived
  // ── Launch tracking (docs/paid-ads-implementation.md §8) ──────────────────
  // `status` is the strategy's own lifecycle; `launchStatus` tracks the REAL campaign.
  // Track A stops at "approved" (owner pastes the handoff into Ads Manager); Track B
  // fills the external ids + stats once the Meta/Google APIs are live.
  launchStatus: varchar("launchStatus", { length: 20 }).default("draft").notNull(), // draft | awaiting_approval | approved | launching | live | failed | paused
  approvedAt: ts("approvedAt"), // owner clicked Approve (HITL gate, money only moves after this)
  launchedAt: ts("launchedAt"),
  launchError: text("launchError"),
  externalCampaignId: varchar("externalCampaignId", { length: 128 }), // Meta/Google campaign id
  externalAdsetId: varchar("externalAdsetId", { length: 128 }),
  spendToDate: integer("spendToDate").default(0), // cents, filled by a later stats poll
  impressions: integer("impressions").default(0),
  clicks: integer("clicks").default(0),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
});
export type AdStrategy = typeof adStrategies.$inferSelect;
export type InsertAdStrategy = typeof adStrategies.$inferInsert;

/**
 * ONE AD OF A PLAN (step 6, migration 0058): where it runs, its headline, its main words, its description, and its picture
 * or video (http or https, kept apart so a video is never a still), in the plan's order. A plan rewritten replaces its list:
 * an ad no longer on it is marked removed, never deleted.
 */
export const adCreatives = pgTable("adCreatives", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  adStrategyId: integer("adStrategyId").notNull().references(() => adStrategies.id),
  position: integer("position").notNull(),
  platform: varchar("platform", { length: 32 }),
  headline: text("headline"),
  primaryText: text("primaryText"),
  description: text("description"),
  imageUrl: text("imageUrl"),
  videoUrl: text("videoUrl"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("ad_creatives_place_uq").on(t.adStrategyId, t.position),
}));

// ─── Ad-account connections (Paid Ads Track B) ───────────────────────────────
// One row per business per platform: the OAuth link to the owner's OWN Meta/Google ad
// account. THEY pay the platform directly, Cram never fronts spend or stores a
// card. Tokens are ENCRYPTED at rest (server/crypto.ts) and never sent to the client.
export const adAccountConnections = pgTable("adAccountConnections", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  platform: varchar("platform", { length: 16 }).notNull(), // meta | google
  externalAccountId: varchar("externalAccountId", { length: 128 }), // act_<id> (Meta) / customer id (Google)
  accountName: varchar("accountName", { length: 255 }), // human label shown in the UI
  accessToken: text("accessToken"), // ENCRYPTED, never log, never expose
  refreshToken: text("refreshToken"), // ENCRYPTED
  tokenExpiresAt: ts("tokenExpiresAt"),
  scopes: text("scopes"),
  status: varchar("status", { length: 16 }).default("active").notNull(), // active | revoked
  connectedAt: ts("connectedAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  bizPlatformUq: uniqueIndex("adconn_business_platform_uq").on(t.businessId, t.platform),
}));
export type AdAccountConnection = typeof adAccountConnections.$inferSelect;
export type InsertAdAccountConnection = typeof adAccountConnections.$inferInsert;

// ═══ Module 4, Co-Marketing Engine ══════════════════════════════════════════
// Businesses on Cram partner to promote each other. A partnership links two
// businesses; a co-marketing campaign is a joint offer/message both can send.
export const partnerships = pgTable("partnerships", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(), // the initiating business
  partnerBusinessId: integer("partnerBusinessId"), // nullable, partner may be off-platform
  // Off-platform partner details (a business not on Cram yet, we capture
  // their contact so we can reach out and bring them into the co-marketing).
  partnerName: varchar("partnerName", { length: 255 }),
  partnerContact: varchar("partnerContact", { length: 255 }), // contact person
  partnerEmail: varchar("partnerEmail", { length: 320 }),
  partnerPhone: varchar("partnerPhone", { length: 32 }),
  // Where customers actually go. Without this a cross-promo email tells someone
  // to visit a business and never says where it is.
  partnerAddress: text("partnerAddress"),
  partnerWebsite: text("partnerWebsite"),
  // Viral loop: invite an off-platform partner to join Cram and co-market.
  inviteToken: varchar("inviteToken", { length: 48 }),
  inviteSentAt: ts("inviteSentAt"),
  status: varchar("status", { length: 16 }).default("proposed").notNull(), // proposed | active | declined
  initiatedBy: integer("initiatedBy").notNull(), // businessId that proposed
  note: text("note"),
  // The AI-drafted PITCH sent to the partner business (partner-facing outreach,
  // NOT a customer message). Drafted on "Propose", editable before sending.
  proposalMessage: text("proposalMessage"),
  // When an on-platform proposal was actually sent to the partner. null = still
  // a draft on the proposer's side (the partner does not see it yet).
  proposalSentAt: ts("proposalSentAt"),
  // Mutual "we're working together" confirmation. A partnership only counts as a
  // real partner (status "active") once BOTH sides have confirmed. The proposer's
  // side is set automatically when they send the proposal; for an OFF-platform
  // partner the owner confirms on their behalf once they've agreed offline.
  initiatorConfirmedAt: ts("initiatorConfirmedAt"),
  partnerConfirmedAt: ts("partnerConfirmedAt"),
  // Per-side "I've read the thread up to here" marker → drives the unread badge
  // on the Messages button. Each side tracks its own.
  initiatorLastReadAt: ts("initiatorLastReadAt"),
  partnerLastReadAt: ts("partnerLastReadAt"),
  /** The business on the map this partnership is with, by Google's own id for the place (G3.15): the same business added
   *  again is found by it, never by its name. None: added by name alone, or before it was kept. */
  placeId: varchar("placeId", { length: 255 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
});
export type Partnership = typeof partnerships.$inferSelect;
export type InsertPartnership = typeof partnerships.$inferInsert;

// A two-sided thread between two businesses negotiating a co-marketing deal -
// the proposal is the first message, replies follow. Only ever between two
// ON-PLATFORM businesses (an off-platform partner has no inbox to reply from).
export const partnershipMessages = pgTable("partnershipMessages", {
  id: serial("id").primaryKey(),
  partnershipId: integer("partnershipId").notNull(),
  senderBusinessId: integer("senderBusinessId").notNull(),
  body: text("body").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
});
export type PartnershipMessage = typeof partnershipMessages.$inferSelect;
export type InsertPartnershipMessage = typeof partnershipMessages.$inferInsert;

export const coMarketingCampaigns = pgTable("coMarketingCampaigns", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  partnerBusinessId: integer("partnerBusinessId"), // nullable, partner may be off-platform (name only)
  partnerName: varchar("partnerName", { length: 255 }), // for partners not (yet) on Cram
  type: varchar("type", { length: 24 }).default("event").notNull(), // cross_offer | poster | event
  posterImageUrl: text("posterImageUrl"), // co-branded poster (best-effort AI image)
  title: varchar("title", { length: 255 }).notNull(),
  offer: text("offer"), // the joint offer
  sharedMessage: text("sharedMessage"), // AI-drafted message both send to their lists
  // The agreed LAUNCH date/time, when both partners promote at once. Shared with
  // the partner in the negotiation thread, and passed through as the campaign's
  // `scheduledFor` on approve so the existing scheduler auto-sends it.
  launchAt: ts("launchAt"),
  // Links the TWO halves of one joint campaign, each partner owns their own row
  // (their own voice, their own customer list); this ties them together so a
  // launch-date change on one side syncs to the other.
  pairKey: varchar("pairKey", { length: 40 }),
  // The Marketer campaign this was approved into, if any. Lets a later change to
  // the agreed launch date move an ALREADY-SCHEDULED send instead of silently
  // leaving the two partners promoting at different times.
  sentCampaignId: integer("sentCampaignId"),
  // The live Offer this deal became on approval, so the receptionist can quote it
  // on calls and social/microsite/email generation can use it. Stored so
  // re-approving updates that offer instead of creating a duplicate.
  offerId: integer("offerId"),
  micrositeId: integer("micrositeId"), // optional co-branded landing page
  status: varchar("status", { length: 16 }).default("draft").notNull(), // draft | active | archived
  /** The partnership this joint offer is with, by its #id (G3.15, rule 4: never found by the partner's name). None: drafted
   *  before it was kept and not tied by the copy (scripts/copy-g3-15-1018.ts). */
  partnershipId: integer("partnershipId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
});
export type CoMarketingCampaign = typeof coMarketingCampaigns.$inferSelect;
export type InsertCoMarketingCampaign = typeof coMarketingCampaigns.$inferInsert;

// ═══ Print / Design Studio ═══════════════════════════════════════════════════
// AI-generated, print-ready marketing collateral (flyer, menu, poster, table
// tent, business card). Rendered server-side at /print/{id} with the business's
// NAP + a QR code → the owner prints to PDF.
export const designAssets = pgTable("designAssets", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  assetType: varchar("assetType", { length: 24 }).default("flyer").notNull(), // flyer | poster | menu | business_card | table_tent
  title: varchar("title", { length: 255 }).notNull(),
  headline: text("headline"),
  subhead: text("subhead"),
  /** RETIRED (step 6, migration 0057): its menu items or bullet points, now rows of designAssetBlocks. Nothing reads or writes it. */
  oldBodyJson: jsonb("bodyJson"),
  ctaText: varchar("ctaText", { length: 160 }),
  qrData: text("qrData"), // what the QR encodes (URL/phone), defaults to the business site/phone
  accent: varchar("accent", { length: 16 }), // hex accent color
  imageUrl: text("imageUrl"), // hero image, an uploaded brand photo or an AI-generated (Imagen) image
  createdAt: ts("createdAt").defaultNow().notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
});
export type DesignAsset = typeof designAssets.$inferSelect;
export type InsertDesignAsset = typeof designAssets.$inferInsert;

/** ONE BLOCK OF A PRINT DESIGN (step 6, migration 0057): a menu item or a bullet, in order: its heading, its words, a picture beside it. */
export const designAssetBlocks = pgTable("designAssetBlocks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  designAssetId: integer("designAssetId").notNull().references(() => designAssets.id),
  position: integer("position").notNull(),
  heading: text("heading"),
  body: text("body").notNull(),
  imageUrl: text("imageUrl"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("design_asset_blocks_place_uq").on(t.designAssetId, t.position),
}));

// ═══ 2.12: the section library (0232) ═══════════════════════════════════════
// One ordered part of a piece (kind page_section): its owner by kind and #id, its place, its library kind, its heading and words; its
// items with each part typed as stored; its records by #id. Taken off by removedAt, never deleted (rule 5).
export const pageSections = pgTable("pageSections", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  ownerKind: varchar("ownerKind", { length: 16 }).notNull(),
  ownerId: integer("ownerId").notNull(),
  position: integer("position").notNull(),
  kind: varchar("kind", { length: 24 }).notNull(),
  heading: text("heading"),
  words: text("words"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  ownerIdx: index("pageSections_owner_idx").on(t.businessId, t.ownerKind, t.ownerId, t.position),
}));

export const pageSectionItems = pgTable("pageSectionItems", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  sectionId: integer("sectionId").notNull().references(() => pageSections.id),
  position: integer("position").notNull(),
  title: text("title"), detail: text("detail"), label: text("label"), value: text("value"), was: text("was"),
  q: text("q"), a: text("a"), quote: text("quote"), attribution: text("attribution"), rating: integer("rating"),
  price: text("price"), cadence: text("cadence"), when: text("when"), url: text("url"), caption: text("caption"),
  cells: text("cells").array(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  sectionIdx: index("pageSectionItems_section_idx").on(t.businessId, t.sectionId, t.position),
}));

export const pageSectionRefs = pgTable("pageSectionRefs", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  sectionId: integer("sectionId").notNull().references(() => pageSections.id),
  position: integer("position").notNull(),
  kind: varchar("kind", { length: 24 }).notNull(),
  recordId: integer("recordId").notNull(),
  field: varchar("field", { length: 64 }),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  sectionIdx: index("pageSectionRefs_section_idx").on(t.businessId, t.sectionId, t.position),
}));

// ═══ Appointments + automated reminders ══════════════════════════════════════
// Booked appointments with automated SMS/email confirmation + reminders (the
// scheduler sends a reminder ~24h out), the #1 no-show reducer for SMBs.
export const appointments = pgTable("appointments", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  customerId: integer("customerId"), // optional link to a contact
  /** THE DEAL IT IS FOR (RC1, 0129; L76: a tour booked for Marlow Law's contact was on no deal, so the deal's summary said no next
   *  step): by #id, linked when it is booked (the id Claude passed, else the one deal this turn read, else the contact's one open deal). */
  dealId: integer("dealId"),
  customerName: varchar("customerName", { length: 255 }).notNull(),
  customerPhone: varchar("customerPhone", { length: 32 }),
  customerEmail: varchar("customerEmail", { length: 320 }),
  service: varchar("service", { length: 255 }),
  startsAt: ts("startsAt").notNull(),
  durationMin: integer("durationMin").default(30),
  status: varchar("status", { length: 20 }).default("scheduled").notNull(), // scheduled | confirmed | completed | cancelled | no_show
  notes: text("notes"),
  confirmationSentAt: ts("confirmationSentAt"),
  reminderSentAt: ts("reminderSentAt"),
  // ── The no-show ladder (server/goalActions/noShow.ts, catalog rows 95/117) ──
  // Which rungs have gone out for THIS appointment, typed (step 6, migration 0058): the column "rungsSent", each one of
  // 72h, 24h, 2h. One reminder used to be all there was (`reminderSentAt`), so a ladder had nowhere to record itself and a
  // restart would have re-texted everybody.
  reminderRungs: text("rungsSent").array(),
  /** The start time the customer was last told, and how many times that has changed (Bug 171; step 6, migration 0058). */
  toldStartsAt: ts("toldStartsAt"),
  toldChanges: integer("toldChanges"),
  /** RETIRED (step 6, migration 0058): the old JSON list of rungs with the last time told in it as words; copied to the three columns above. Nothing reads or writes it. */
  oldReminderRungs: jsonb("reminderRungs"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  dealIdx: index("appointments_business_deal_idx").on(t.businessId, t.dealId),
}));
export type Appointment = typeof appointments.$inferSelect;
export type InsertAppointment = typeof appointments.$inferInsert;

// ─── Social connectors (OAuth-connected publishing channels) ────────────────────
// One row per (business, platform). Holds the OAuth tokens we post with. Built so
// onboarding a real account later = an owner clicking "Connect" → OAuth → row here.
export const socialConnections = pgTable("socialConnections", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  platform: varchar("platform", { length: 32 }).notNull(), // instagram | facebook | google | linkedin | twitter
  status: varchar("status", { length: 24 }).default("disconnected").notNull(), // connected | disconnected | error
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  tokenExpiresAt: ts("tokenExpiresAt"),
  // The MANAGED CONNECTOR's own account reference for this business+platform (Late's
  // account id). Deliberately separate from `accessToken`: that column holds a platform
  // OAuth token from our own direct-connect flow, and the two are credentials from
  // different systems. The scheduler used to pass `accessToken` as the connector's
  // profile key, which could only ever 4xx, auto-publish looked wired but could never
  // succeed. Storing a reference (not a platform token) also keeps the blast radius
  // small: a leak of this DB hands over no social account.
  providerProfileKey: varchar("providerProfileKey", { length: 255 }),
  externalAccountId: varchar("externalAccountId", { length: 255 }), // page id / ig user id / location id
  externalAccountName: varchar("externalAccountName", { length: 255 }), // human label shown in UI
  scopes: text("scopes"),
  autoPublish: boolean("autoPublish").default(true).notNull(), // owner can pause auto-posting per channel
  connectedAt: ts("connectedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().notNull(),
});

export type SocialConnection = typeof socialConnections.$inferSelect;
export type InsertSocialConnection = typeof socialConnections.$inferInsert;

// ─── Customers ────────────────────────────────────────────────────────────────
export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The record's version: every write through its store raises it, so a write made on what was read before another is refused (store.ts expectVersion; 0239). */
  version: integer("version").default(0).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 32 }),
  /** Where they are, as he said it (migration 0026): a company's office, a person's mailing address. Never read in parts. */
  address: text("address"),
  /** Their town, state and ZIP code, each as he said it (G3.4 contacts, migration g3-4-contacts): typed beside the address. */
  city: varchar("city", { length: 120 }),
  state: varchar("state", { length: 32 }),
  postalCode: varchar("postalCode", { length: 16 }),
  /**
   * Their number as a whole international number (E.164, "+15105550133"), worked out from `phone` on every write through
   * the contact's store when it makes a whole number (phoneFormat.ts toE164); null when it does not (G3.4, migration g3-4-contacts).
   */
  phoneE164: varchar("phoneE164", { length: 16 }),
  /** ITS OTHER NUMBERS (RC1, 0129; the owner 10-23: one email is one contact, and a file printing another number for it adds that
   *  number here, flagged, never dropped): each as printed or said. A number here is this contact's for every match (contacts.ts holderOf). */
  otherPhones: text("otherPhones").array(),
  /** THE CONTACTS HE SAID ARE NOT THIS ONE (RC1, 0129; the owner 10-23 on <a listing broker>: two brokers of one email, kept apart by his
   *  word): by #id, on both of the pair. The contact rule never takes one of these for this one, whatever email they share. */
  keptApartFrom: integer("keptApartFrom").array(),
  /** ONE NAME THE CONTACT RULE COULD NOT TELL APART (Flow 11, 0149): the contacts of this one's whole name the upload's save could not
   *  decide by an email or a number, by #id; Claude asks him once (sameAskedAt), and his answer is kept as merged (mergedIntoId) or
   *  kept apart (keptApartFrom). */
  mayBeSameAs: integer("mayBeSameAs").array(),
  sameAskedAt: ts("sameAskedAt"),
  /** ONE EMAIL, SEVERAL NAMES (the owner 10-23, D5; 0151): every person name an upload printed with this contact's email, each once, as
   *  printed; when more than one, Claude reads them and asks him once (inboxAskedAt) whether the email is a shared inbox (sharedInbox). */
  namesPrinted: text("namesPrinted").array(),
  inboxAskedAt: ts("inboxAskedAt"),
  sharedInbox: boolean("sharedInbox"),
  /**
   * RETIRED (step 6, migration 0058): the old JSON list of the companies or entities tied to this contact
   * ([{ contactId, role, of? }], migration 0030), now rows of contactTies. Nothing reads or writes it.
   */
  oldEntities: jsonb("entities"),
  source: varchar("source", { length: 64 }).default("manual"), // manual, csv_import, web_assistant
  notes: text("notes"),
  // ── CRM / retention fields (Module 1, customers table is the CRM spine) ──
  /** His labels for them, typed (step 6, migration 0058): the column "tagList" ("VIP", "Past client"); the old JSON list is `oldTags`. */
  tags: text("tagList").array(),
  /** RETIRED (step 6, migration 0058): the old JSON list of tags, copied to "tagList". Nothing reads or writes it. */
  oldTags: jsonb("tags"),
  persona: varchar("persona", { length: 24 }), // new | regular | occasional | lapsed | lost (auto from visit history)
  /** What kind of contact they are (0114, L30): client, lead, tenant, broker, vendor, or a word his business adds. */
  contactType: varchar("contactType", { length: 24 }),
  /** A company or a person (0200, BUILD-1031 W1): set by code from the slot the contact was passed in; null where it is not on file. */
  kind: varchar("kind", { length: 16 }),
  // Their own referral code (server/referrals.ts), "MARIA-K7Q2". NULL until the business
  // has a referral program and this contact has been given one.
  referralCode: varchar("referralCode", { length: 32 }),
  // When this member's term ends (catalog row 130, server/goalActions/venue.ts). NULL = not
  // a member, and a renewal date is NEVER inferred from a first visit, because a wrong
  // renewal date sent to a paying member is worse than no radar at all.
  membershipEndsAt: ts("membershipEndsAt"),
  optInSms: boolean("optInSms").default(true).notNull(),
  optInEmail: boolean("optInEmail").default(true).notNull(),
  lastVisitDate: ts("lastVisitDate"),
  totalVisits: integer("totalVisits").default(0).notNull(),
  /** When they asked for no email / no texts (G3.4, migration g3-4-contacts): set by the contact's store with the choice itself. */
  emailOptOutAt: ts("emailOptOutAt"),
  smsOptOutAt: ts("smsOptOutAt"),
  /** Set when an owner takes someone off the list from chat. Soft, so it can be undone. */
  deletedAt: ts("deletedAt"),
  /** The contact this one was merged into (G3.4, migration g3-4-contacts): marked, never deleted (rule 5). */
  mergedIntoId: integer("mergedIntoId"),
  /** A contact the upload pipeline read from a document (0096): the document, its page, and the company and name as printed. */
  sourceDocumentId: integer("sourceDocumentId"),
  sourcePage: integer("sourcePage"),
  company: varchar("company", { length: 200 }),
  nameRaw: text("nameRaw"),
  /** The pipeline that last wrote the row (0096): "upload_v2" for the upload pipeline; null for every other writer. With the
   *  parser's version (parser_cache.id that read it) and the job that ran it. */
  pipeline: varchar("pipeline", { length: 16 }),
  parserVersion: integer("parserVersion"),
  pipelineJobId: integer("pipelineJobId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  // A customer's email/phone must be unique WITHIN a business (nullable → NULLs stay
  // distinct, so contacts without an email/phone are fine). Emails are stored lowercased.
  // Unique among the contacts ON THE LIST only (Bug 236, migration 0017): a contact taken off
  // the list keeps its email and number on its own row, and someone on the list may take them.
  // Until 0017 has run on a database its indexes still count removed contacts, and the code
  // reads which it is (server/removedContact.ts, ruleCountsRemoved).
  bizEmailUq: uniqueIndex("customers_business_email_uq").on(t.businessId, t.email).where(sql`"deletedAt" IS NULL`),
  bizPhoneUq: uniqueIndex("customers_business_phone_uq").on(t.businessId, t.phone).where(sql`"deletedAt" IS NULL`),
  // The contact match reads by index (migration 0137; personMatch.ts personRows): the coarse keys the code narrows by, as it writes them.
  nameKeyIdx: index("customers_business_name_key_idx").on(t.businessId, sql`(regexp_replace(lower("name"), '[^!-hjl-~]', '', 'g'))`).where(sql`"deletedAt" IS NULL`),
  emailKeyIdx: index("customers_business_email_key_idx").on(t.businessId, sql`(regexp_replace(lower("email"), '[^!-hjl-~]', '', 'g'))`).where(sql`"deletedAt" IS NULL`),
  phoneDigitsIdx: index("customers_business_phone_digits_idx").on(t.businessId, sql`(regexp_replace(coalesce("phone", ''), '[^0-9]', '', 'g'))`).where(sql`"deletedAt" IS NULL`),
  otherPhonesIdx: index("customers_business_other_phones_idx").on(t.businessId).where(sql`"deletedAt" IS NULL AND "otherPhones" IS NOT NULL`),
}));

export type Customer = typeof customers.$inferSelect;
export type InsertCustomer = typeof customers.$inferInsert;

/**
 * ONE TIE BETWEEN TWO CONTACTS (step 6, migration 0058; a user's #3527, server/contactEntities.ts): on a person's row, a
 * company or entity they have (ofCompany false); on the company's row, a person it belongs to (ofCompany true), each by the
 * other contact's id, with the role in his words. Written on both rows at once through its store; an untie is marked
 * removed, never deleted (rule 5).
 */
export const contactTies = pgTable("contactTies", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  customerId: integer("customerId").notNull().references(() => customers.id),
  position: integer("position").notNull(),
  tiedContactId: integer("tiedContactId").notNull().references(() => customers.id),
  role: varchar("role", { length: 80 }),
  /** The role's kind, typed (step 4, plan 11-02; migration 0223): one of TIE_ROLE_KINDS, his words kept in role. None on a tie kept before 0221: role not typed. */
  roleKind: varchar("roleKind", { length: 24 }),
  ofCompany: boolean("ofCompany").default(false).notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("contact_ties_place_uq").on(t.customerId, t.position),
}));

// ─── Customer Segments (targeted email) ─────────────────────────────────────────
// A saved, reusable audience: a set of filters over the customer fields we already
// store (persona, tags, visit history). Resolved to real recipients at send time,
// and used to tailor generated copy (personalization). Criteria shape lives in app
// code (SegmentCriteria in server/segments.ts); stored here as jsonb.
export const customerSegments = pgTable("customerSegments", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  /** RETIRED (step 6, migration 0058, which also lets it be empty): the old JSON rules, copied to the typed columns below. Nothing reads or writes it. */
  oldCriteria: jsonb("criteria"),
  // ── WHO IS IN IT, TYPED (step 6, migration 0058; segments.ts SegmentCriteria): every rule given must hold; none given, none applies ──
  /** The groups (new, regular, occasional, lapsed, lost) a contact must be in, any of them. */
  personas: text("personas").array(),
  /** His tags a contact must carry, any of them. */
  tags: text("tags").array(),
  /** At least this many visits. */
  minVisits: integer("minVisits"),
  /** Visited within this many days. */
  visitedWithinDays: integer("visitedWithinDays"),
  /** Not visited for this many days, or never. */
  notVisitedForDays: integer("notVisitedForDays"),
  /** Past his lapse window with a visit on file (true), or not (false). */
  lapsed: boolean("lapsed"),
  /** Never visited (true), or not (false). */
  neverVisited: boolean("neverVisited"),
  /** An explicit set of contacts, by #id. */
  customerIds: integer("customerIds").array(),
  /** What the crew made it for, typed (G3.15): "keyword:<regulars|lapsed|...>" or "tags:<his tags, sorted>". The same one
   *  asked for again is found by it, never by its name (his own audience of the same name is never written over). None:
   *  his own, or made before it was kept and not tied by the copy (scripts/copy-g3-15-1018.ts). */
  madeFor: varchar("madeFor", { length: 160 }),
  /** Taken away by him: out of every read, never deleted (rule 5; G3.14c). A campaign written for it still reads it by id. */
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});
export type CustomerSegment = typeof customerSegments.$inferSelect;
export type InsertCustomerSegment = typeof customerSegments.$inferInsert;

// ─── Review Requests ─────────────────────────────────────────────────────────
export const reviewRequests = pgTable("reviewRequests", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  customerId: integer("customerId"), // null if sent to ad-hoc email
  customerName: varchar("customerName", { length: 255 }),
  customerEmail: varchar("customerEmail", { length: 320 }).notNull(),
  /** The review site the ask is for, as said; null when none was (0206, Rule 4). */
  platform: reviewRequestPlatformEnum("platform"),
  reviewUrl: varchar("reviewUrl", { length: 512 }), // direct link to leave review
  status: reviewRequestStatusEnum("status").default("sent").notNull(),
  sendgridMessageId: varchar("sendgridMessageId", { length: 255 }),
  sentAt: ts("sentAt").defaultNow().notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
});

export type ReviewRequest = typeof reviewRequests.$inferSelect;
export type InsertReviewRequest = typeof reviewRequests.$inferInsert;

// ─── Activity Logs ───────────────────────────────────────────────────────────
export const activityLogs = pgTable("activityLogs", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId"),
  actorType: activityActorTypeEnum("actorType").notNull(),
  actorId: integer("actorId"),
  actorName: varchar("actorName", { length: 255 }),
  action: varchar("action", { length: 512 }).notNull(),
  details: text("details"),
  createdAt: ts("createdAt").defaultNow().notNull(),
});

export type ActivityLog = typeof activityLogs.$inferSelect;
export type InsertActivityLog = typeof activityLogs.$inferInsert;

// ─── Tasks (Human Escalation Queue) ──────────────────────────────────────────
export const tasks = pgTable("tasks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  title: varchar("title", { length: 512 }).notNull(),
  description: text("description"),
  platform: varchar("platform", { length: 64 }),
  status: taskStatusEnum("status").default("pending").notNull(),
  assignedTo: integer("assignedTo"),
  assetUrls: jsonb("assetUrls"), // kept as it was; its values are attachedFileIds now (0048_task_values)
  instructions: text("instructions"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  dueAt: ts("dueAt"),
  remindedAt: ts("remindedAt"), // set once the scheduler has fired the reminder
  /** A reminder's heads-up on his phone, 15 minutes before it is due (0140): the due time it was sent for, and how many phones took it. */
  headsUpFor: ts("headsUpFor"),
  headsUpPhones: integer("headsUpPhones"),
  // Manual priority override: "high" | "medium" | "low". NULL = auto-computed
  // urgency (from due date / status / age). Lets the owner pin something urgent
  // regardless of date; an AI agent can populate this in a future upgrade.
  priority: varchar("priority", { length: 8 }),
  // For SCHEDULED actions (e.g. "send an email campaign Monday 10am"): kept as it was; its values are the
  // scheduled* columns below now (0048_task_values), and nothing writes or reads it.
  scheduledAction: jsonb("scheduledAction"),
  // ── Growth-loop lineage (docs/GROWTH-LOOP-IMPLEMENTATION.md, Phase A) ──
  // Every piece of work should trace back to the goal it serves:
  //   goals → strategy → opportunity → THIS task → outcome → (re-rank).
  // All nullable: work created before the loop (or outside it) simply has no
  // lineage, and nothing depends on these being set.
  // NOTE: the loop deliberately hangs lineage off `tasks`, NOT `aiTasks`, this
  // is the table the live engine actually writes to (insertTask / claimTaskForProcessing
  // / getDueScheduledActionTasks). `aiTasks` has no insert call sites outside db.ts.
  opportunityId: integer("opportunityId"), // opportunities.id this task was spawned from
  strategyItemId: integer("strategyItemId"), // strategyItems.id (the Game Plan play) it advances
  goalKey: varchar("goalKey", { length: 120 }), // the business goal it serves, in the owner's own vocabulary
  outcome: jsonb("outcome"), // kept as it was; its values are outcomeStatus/outcomeDetail/outcomeAt now (0048_task_values)
  // ── Recurring goal jobs (server/recurringJobs.ts) ──
  // A recurring catalog row that ran as a goal step registers its scheduled task HERE, tied
  // to the goal: abandoning the goal cancels the job. `tacticKey` makes the registration
  // idempotent per goal + row.
  missionId: integer("missionId"),
  tacticKey: varchar("tacticKey", { length: 160 }),
  // ── Task capture (server/taskCapture.ts) ──
  // How this row got here. NULL = the owner or the crew created it explicitly, which is
  // every task written before capture existed. "owner_said" = we heard the owner commit
  // to something and held it for them; "crew_said" = the same, and the crew could do it.
  // Kept so the list can say WHY a task appeared, a to-do nobody remembers asking for
  // is the fastest way to lose trust in a to-do list.
  capturedFrom: varchar("capturedFrom", { length: 24 }),
  // ── Today in four tabs (migration 0011 ──
  // Who does it: "we_do" (the crew), "needs_you" (the owner), "manager_only" (the account
  // manager). NULL on older rows: read by taskKindOf (server/today.ts).
  kind: varchar("kind", { length: 16 }),
  // Made by "remind me ...": it shows under Reminders, not Tasks, and stays there until done.
  reminder: boolean("reminder").default(false).notNull(),
  // When it finished and who finished it: "crew", "owner" or "manager".
  completedAt: ts("completedAt"),
  completedBy: varchar("completedBy", { length: 16 }),
  // ── Kept work on a task row (g10a, the owner's go 10-17) ──
  // What kind of record this row keeps (a lead, a closing, a vacancy's leasing ...): one of
  // RECORD_KINDS (server/taskRecord.ts), set on insert by the code that makes it. Readers find
  // their rows by it, never by the title: a task renamed by hand is still the same record.
  // NULL = a plain task (the owner's, a reminder, a crew job).
  recordKind: varchar("recordKind", { length: 32 }),
  // That record's own value, as the instructions JSON held it before ({"lead": {...}}). Kept as it was; its values are
  // typed columns and child tables now (G3.5 and 0048_task_values), except a column map's (columnMap), still read here.
  record: jsonb("record"),
  // ── The task's own facts, typed (G3.5, 10-17; server/entities/horizontal/task.ts) ──
  // Each lived in the instructions JSON text (or the outcome JSON) until G3.5; copied once by
  // drizzle/pending/g3-5-tasks-copy.ts. Additive: drizzle/pending/g3-5-tasks.sql.
  dueDay: date("dueDay"),
  /** A due day said as a period (0182, the owner 10-28: "next June" said on Oct 28, 2026 is June 2027): how exact (datePrecision.ts:
   *  day | month | season | quarter | half | third | year; the day is the period's first), the day it was said, his words, and whether
   *  it is still to be made a day. None on a row from before: the day, as it was kept. */
  dueDayPrecision: varchar("dueDayPrecision", { length: 8 }),
  dueDaySaidOn: date("dueDaySaidOn"),
  /** How exact dueDaySaidOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  dueDaySaidOnPrecision: varchar("dueDaySaidOnPrecision", { length: 8 }),
  dueDaySaid: text("dueDaySaid"),
  dueDayConfirm: boolean("dueDayConfirm"),
  /** The tour this task is the call for (fix round 4, item 3): moving the tour moves its due time; cancelling it cancels the task. */
  appointmentId: integer("appointmentId"),
  aboutDay: date("aboutDay"),
  /** How exact aboutDay is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  aboutDayPrecision: varchar("aboutDayPrecision", { length: 8 }),
  contactId: integer("contactId"),
  contactName: varchar("contactName", { length: 255 }),
  dealId: integer("dealId"),
  dealTitle: varchar("dealTitle", { length: 512 }),
  waitsOnKind: varchar("waitsOnKind", { length: 16 }),
  waitsOnId: integer("waitsOnId"),
  waitsOnSaid: varchar("waitsOnSaid", { length: 255 }),
  waitsOnPlace: varchar("waitsOnPlace", { length: 512 }),
  tenancyId: integer("tenancyId"),
  propertyId: integer("propertyId"),
  searchId: integer("searchId"),
  madeFromKind: varchar("madeFromKind", { length: 40 }),
  madeFromId: integer("madeFromId"),
  madeFromTerm: varchar("madeFromTerm", { length: 160 }),
  /** The term as he reads it, the lease's own words for it in quotes: kept whole (rule 1; varchar(255) until 0094). */
  madeFromSaid: text("madeFromSaid"),
  mergedIntoId: integer("mergedIntoId"),
  closedByKind: varchar("closedByKind", { length: 16 }),
  closedById: integer("closedById"),
  closedHow: text("closedHow"),
  briefSteps: jsonb("briefSteps"), // kept as it was; the steps are briefStepLines now (0048_task_values)
  briefNeeds: text("briefNeeds"),
  briefDone: text("briefDone"),
  briefCheck: varchar("briefCheck", { length: 24 }),
  proofLink: varchar("proofLink", { length: 2000 }),
  proofNote: text("proofNote"),
  proofCheckKind: varchar("proofCheckKind", { length: 24 }),
  proofCheckOk: boolean("proofCheckOk"),
  proofCheckFound: varchar("proofCheckFound", { length: 500 }),
  proofCheckAt: ts("proofCheckAt"),
  proofById: integer("proofById"),
  proofByName: varchar("proofByName", { length: 255 }),
  proofAt: ts("proofAt"),
  verifiedById: integer("verifiedById"),
  verifiedByName: varchar("verifiedByName", { length: 255 }),
  verifiedAt: ts("verifiedAt"),
  recurrenceFreq: varchar("recurrenceFreq", { length: 16 }),
  recurrenceDaysOfWeek: jsonb("recurrenceDaysOfWeek"), // kept as it was; the days are recurrenceWeekdays now (0048_task_values)
  recurrenceDayOfMonth: integer("recurrenceDayOfMonth"),
  recurrenceTime: varchar("recurrenceTime", { length: 5 }),
  recurrenceZone: varchar("recurrenceZone", { length: 64 }),
  recurrenceEnds: varchar("recurrenceEnds", { length: 8 }),
  recurrenceEndsAfter: integer("recurrenceEndsAfter"),
  recurrenceEndsOn: date("recurrenceEndsOn"),
  /** How exact recurrenceEndsOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  recurrenceEndsOnPrecision: varchar("recurrenceEndsOnPrecision", { length: 8 }),
  recurrenceRunCount: integer("recurrenceRunCount"),
  keptPrivate: boolean("keptPrivate"),
  // Taken off his list: marked, never deleted (rule 5). Every list skips it.
  removedAt: ts("removedAt"),
  // The task's version: every write through its store raises it (store.ts expectVersion).
  version: integer("version").default(0).notNull(),
  // ── The task's values that lived in JSON, typed (step 6, 10-19; migration 0048_task_values) ──
  // Each was a part of assetUrls, scheduledAction, outcome, record, briefSteps or recurrenceDaysOfWeek (kept, no longer
  // written or read for these). Declared in server/entities/horizontal/task.ts.
  /** The uploads a kept letter carries, by their business file #id (was assetUrls "/api/business-file/<id>"). */
  attachedFileIds: integer("attachedFileIds").array(),
  /** The action a scheduled task runs at its time (was scheduledAction.action). Null: no action waits on it. */
  scheduledActionName: varchar("scheduledActionName", { length: 64 }),
  /**
   * Document, not a fact: the tool call's own arguments, checked by that tool's form at its time and handed to it whole
   * (was scheduledAction.args). The values the schedule itself reads are the typed columns below.
   */
  scheduledArgs: jsonb("scheduledArgs"),
  /** The campaign drafted at schedule time that the run sends (was scheduledAction.campaignId). */
  scheduledCampaignId: integer("scheduledCampaignId"),
  /** draft | auto (was scheduledAction.sendMode). */
  scheduledSendMode: varchar("scheduledSendMode", { length: 8 }),
  /** He said yes to the send when he scheduled it (was scheduledAction.sendToAll). */
  scheduledSendToAll: boolean("scheduledSendToAll"),
  scheduledRecipientEmails: text("scheduledRecipientEmails").array(),
  scheduledRecipientPhones: text("scheduledRecipientPhones").array(),
  /** The goal a recurring job runs for, by its title then (was scheduledAction.missionTitle). */
  scheduledMissionTitle: varchar("scheduledMissionTitle", { length: 512 }),
  /** A scheduled reminder's words (was scheduledAction.args.text). */
  scheduledText: text("scheduledText"),
  /** The platform a scheduled post or review request is for (was scheduledAction.args.platform). */
  scheduledPlatform: varchar("scheduledPlatform", { length: 32 }),
  /** email | sms | social, a scheduled campaign's kind (was scheduledAction.args.campaignType). */
  scheduledCampaignType: varchar("scheduledCampaignType", { length: 16 }),
  /** A scheduled campaign's goal, in his words (was scheduledAction.args.goal). */
  scheduledGoal: text("scheduledGoal"),
  /** The date of the event a scheduled campaign is about, as the campaign tool took it (was scheduledAction.args.eventDate). */
  scheduledEventDate: varchar("scheduledEventDate", { length: 40 }),
  /** What a finished piece of work came to (was outcome.status): completed, escalated, done, replaced. */
  outcomeStatus: varchar("outcomeStatus", { length: 24 }),
  outcomeDetail: text("outcomeDetail"),
  outcomeAt: ts("outcomeAt"),
  /** The steps our team takes, in order (was briefSteps, a JSON list). */
  briefStepLines: text("briefStepLines").array(),
  /** Weekly: the days it runs, 0 Sunday to 6 Saturday (was recurrenceDaysOfWeek, a JSON list). */
  recurrenceWeekdays: integer("recurrenceWeekdays").array(),
  // A kept record's own values (was record.<kind>; recordKind says which kind). The people of an outreach, the outlets of
  // a press release, the sandbox's file ids and a broker check's listings are child tables below.
  outreachKind: text("outreachKind"),
  outreachPlace: text("outreachPlace"),
  outreachRole: text("outreachRole"),
  outreachSubject: text("outreachSubject"),
  outreachBody: text("outreachBody"),
  outreachAt: ts("outreachAt"),
  releaseHeadline: text("releaseHeadline"),
  /** The document a kept email carries (documentEmail). */
  documentId: integer("documentId"),
  documentTitle: varchar("documentTitle", { length: 512 }),
  toName: varchar("toName", { length: 255 }),
  toEmail: varchar("toEmail", { length: 320 }),
  /** The listing a held record is for, by the listing's own key (offerReplies, taken). */
  listingKey: varchar("listingKey", { length: 255 }),
  /** The reply-by he gave for offer replies, as kept then. */
  replyBy: varchar("replyBy", { length: 60 }),
  /** The unit a rent link is for, as he named it (rentLink, keptRentLink). */
  unit: varchar("unit", { length: 160 }),
  /** A rent link's amount, in dollars. */
  rentAmount: doublePrecision("rentAmount"),
  rentPeriodLabel: varchar("rentPeriodLabel", { length: 160 }),
  /** The building a rent link is for, as its address read then. */
  propertyLabel: varchar("propertyLabel", { length: 512 }),
  /** A broker check's client, as named then, and when it was made. */
  checkClient: varchar("checkClient", { length: 255 }),
  checkedAt: ts("checkedAt"),
}, (t) => ({
  bizRecordKindIdx: index("tasks_business_recordKind_idx").on(t.businessId, t.recordKind),
  bizWaitsOnIdx: index("tasks_business_waitsOn_idx").on(t.businessId, t.waitsOnKind, t.waitsOnId),
}));

export type Task = typeof tasks.$inferSelect;
export type InsertTask = typeof tasks.$inferInsert;

/** One person an outreach found and writes to (was record.outreach.people; migration 0048_task_values). */
export const outreachPeople = pgTable("outreachPeople", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  position: integer("position").notNull(),
  /** Their number in the outreach, 1 first, as he reads it. */
  n: integer("n").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  firstName: varchar("firstName", { length: 120 }).notNull(),
  title: varchar("title", { length: 255 }),
  company: varchar("company", { length: 255 }).notNull(),
  website: varchar("website", { length: 512 }),
  linkedin: varchar("linkedin", { length: 512 }),
  email: varchar("email", { length: 320 }).notNull(),
  /** drafted | sent | failed | dropped | stopped */
  status: varchar("status", { length: 12 }).notNull(),
  why: text("why"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  taskPositionUq: uniqueIndex("outreachPeople_task_position_uq").on(t.taskId, t.position),
}));

/** One outlet a press release would go to (was record.pressRelease.outlets; migration 0048_task_values). */
export const pressOutlets = pgTable("pressOutlets", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  position: integer("position").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 320 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  taskPositionUq: uniqueIndex("pressOutlets_task_position_uq").on(t.taskId, t.position),
}));

/** One of his files already in Claude's code sandbox, by the provider's file id (was record.sandbox; 0048_task_values). */
export const sandboxFiles = pgTable("sandboxFiles", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  position: integer("position").notNull(),
  /** upload (a business document) | photo (a picture he sent) */
  fileKind: varchar("fileKind", { length: 8 }).notNull(),
  /** The upload's or the photo's #id. */
  fileRef: integer("fileRef").notNull(),
  providerFileId: varchar("providerFileId", { length: 255 }).notNull(),
  expiresAt: ts("expiresAt").notNull(),
  /** The name it was sent under, when that is not his own. */
  sentAs: varchar("sentAs", { length: 255 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskPositionUq: uniqueIndex("sandboxFiles_task_position_uq").on(t.taskId, t.position),
  taskFileUq: uniqueIndex("sandboxFiles_task_file_uq").on(t.taskId, t.fileKind, t.fileRef),
}));

/** One listing on a broker check (was record.brokerCheck.listings; migration 0048_task_values). */
export const brokerCheckListings = pgTable("brokerCheckListings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  position: integer("position").notNull(),
  listingKey: varchar("listingKey", { length: 255 }).notNull(),
  address: text("address").notNull(),
  broker: text("broker").notNull(),
  /** The held message it is in; none when there was nobody to ask. */
  draftId: varchar("draftId", { length: 128 }),
  /** Written for him to send from his own phone. */
  yours: boolean("yours"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  taskPositionUq: uniqueIndex("brokerCheckListings_task_position_uq").on(t.taskId, t.position),
}));

// ─── Customer conversations (migration 0013; New feature 36, website chat first) ──
// A business's customer chatting on its website, kept, and answered by the agent from what the
// business knows; the owner reads and answers it in Cram. Never the owner's own chat: a
// customer's words must not read as the owner's instructions. `visitorKey` is the random key
// the visitor's browser keeps, so a returning visitor continues the same conversation.
// ─── Listings: his exports as one table (New feature 43) ────────────────────────
// One row per property per account, the newest facts about it, and one history row per
// property per upload that is never changed afterwards. Filled from the same reader scoring
// uses (parseExport), so the two can never read a file differently. Questions reach it
// through query_listings' typed form; nobody writes SQL from a sentence.
export const listings = pgTable("listings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The record's version: every write through its store raises it, so a write made on what was read before another is refused (store.ts expectVersion; 0239). */
  version: integer("version").default(0).notNull(),
  /** Address with suite, and ZIP (exportInventory.propertyKey). */
  propertyKey: varchar("propertyKey", { length: 320 }).notNull(),
  address: varchar("address", { length: 320 }).notNull(),
  /** The building the listing is a space of, properties.id (a real foreign key, 0071): the building Claude named for it on the
   *  read of a market report, by its id on file or made from the values Claude passed. Null: no building named yet. */
  propertyId: integer("propertyId").references((): AnyPgColumn => properties.id),
  /** The street part of its own address's building key (identity.ts addressKeyOf), written with its building (0196, build-1031 Rule
   *  1C): with propertyId a real foreign key onto the building's (properties.id, streetKey) (0197), so a space is only ever on the
   *  building at its own address and carries no other building's facts. Null while it is on no building. */
  streetKey: varchar("streetKey", { length: 300 }),
  town: varchar("town", { length: 120 }),
  zip: varchar("zip", { length: 12 }),
  spaceUse: varchar("spaceUse", { length: 120 }),
  /** The kinds of space the space-use word names (office, industrial, flex, retail, medical, land, multifamily), Claude's typed reading at import (g9c). */
  spaceUseKinds: text("spaceUseKinds").array(),
  sfMin: integer("sfMin"),
  sfMax: integer("sfMax"),
  /** Asking rent per SF per MONTH, whatever unit the file quoted (a yearly file divided by 12). */
  rentMonthMin: doublePrecision("rentMonthMin"),
  rentMonthMax: doublePrecision("rentMonthMax"),
  leaseStructure: varchar("leaseStructure", { length: 120 }),
  leasingCompany: varchar("leasingCompany", { length: 200 }),
  /**
   * EVERY VALUE A FILE'S COLUMN FEEDS, IN A COLUMN OF ITS OWN (listing contract, 10-18; rule 14; migration 0042): what the
   * newest file states of the listing, typed, written by the import through MARKET_LISTING_STORE and searched in SQL.
   * Words a file writes stay words (text); figures are numbers in their unit; the day it is free is a date.
   */
  leaseBasis: varchar("leaseBasis", { length: 64 }),
  leaseType: text("leaseType"),
  leaseTerm: text("leaseTerm"),
  availability: text("availability"),
  availableBy: date("availableBy"),
  clearHeightFt: doublePrecision("clearHeightFt"),
  dockDoors: integer("dockDoors"),
  gradeDoors: text("gradeDoors"),
  /** How many grade-level doors the report states: 0 when it says none, null when it does not say (0189, Stable 1.0 item 2). */
  gradeDoorCount: integer("gradeDoorCount"),
  /** Direct or sublease, as the file states it, typed (0211, FIX2 rule 1); null when it does not say. */
  leaseKind: text("leaseKind"),
  /** The day a sublease runs through, the first day of the month the file names (0211); null for a direct lease or when not said. */
  subleaseEndsOn: date("subleaseEndsOn"),
  /** How exact subleaseEndsOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  subleaseEndsOnPrecision: varchar("subleaseEndsOnPrecision", { length: 8 }),
  /** Where each feature comes from, and who relayed it (0213): report, broker_confirmed, client_said, owner_said or toured; a contact by #id. */
  gradeDoorsSource: text("gradeDoorsSource"),
  gradeDoorsVia: integer("gradeDoorsVia"),
  gradeDoorCountSource: text("gradeDoorCountSource"),
  gradeDoorCountVia: integer("gradeDoorCountVia"),
  dockDoorsSource: text("dockDoorsSource"),
  dockDoorsVia: integer("dockDoorsVia"),
  clearHeightFtSource: text("clearHeightFtSource"),
  clearHeightFtVia: integer("clearHeightFtVia"),
  powerAmpsSource: text("powerAmpsSource"),
  powerAmpsVia: integer("powerAmpsVia"),
  yearBuilt: integer("yearBuilt"),
  parkingSpaces: integer("parkingSpaces"),
  buildingSf: integer("buildingSf"),
  floor: text("floor"),
  contact: text("contact"),
  contactPhone: text("contactPhone"),
  /** The listing contact's email address, as an address (0095): a report's broker email, kept typed, read by email_person as on file. */
  contactEmail: varchar("contactEmail", { length: 320 }),
  /** The listing contact as a contact of his, customers.id (0096): found or made from the report's contact by the upload pipeline. */
  contactId: integer("contactId").references((): AnyPgColumn => customers.id),
  timeOnMarket: text("timeOnMarket"),
  space: text("space"),
  opexMonth: doublePrecision("opexMonth"),
  /** The suite's electrical service in amps (0110, #93): its one typed place; a suite with none takes its building's. */
  powerAmps: doublePrecision("powerAmps"),
  salePrice: doublePrecision("salePrice"),
  /*
   * THE UPLOAD PIPELINE'S FIXED SCHEMA (0096; UPLOAD-PLAN phase 0, the owner's approval 10-22). Core values stay in their typed
   * columns above (sfMin/sfMax, rentMin/rentMax as quoted, rentMonthMin/rentMonthMax = rent per SF per month, leaseBasis,
   * availableBy, contact, contactPhone, contactEmail); these add what each needs beside it:
   *  - rentQuoteUnit: the unit the rent was quoted in, typed (usd_per_sf_per_month | usd_per_sf_per_year | usd_per_month | usd_per_year);
   *  - the raw twins (the value exactly as printed): sfRaw, rentRaw (availability, leaseStructure and space already hold theirs);
   *  - availablePrecision: how exact availableBy is (day | month | quarter | year);
   *  - sourcePage: the page of the document the row was read from;
   *  - extras: every fact of the document none of the fixed columns holds, {key: {value, unit, basis, raw, page}}.
   * Claude creates no fields at runtime on this path: a new kind of fact lands in extras, typed by its entry.
   */
  rentQuoteUnit: varchar("rentQuoteUnit", { length: 24 }),
  sfRaw: text("sfRaw"),
  rentRaw: text("rentRaw"),
  availablePrecision: varchar("availablePrecision", { length: 8 }),
  sourcePage: integer("sourcePage"),
  extras: jsonb("extras").$type<Record<string, ExtraValue>>(),
  /** The pipeline that last wrote the row (0096): "upload_v2" for the upload pipeline; null for every other writer. With the
   *  parser's version (parser_cache.id that read it) and the job that ran it. */
  pipeline: varchar("pipeline", { length: 16 }),
  parserVersion: integer("parserVersion"),
  pipelineJobId: integer("pipelineJobId"),
  /** Every field the export gave, as one JSON value. Moved (step 6, 10-19; migration 0054): every part is a typed column of
   *  the listing and its row's cells are listingCells rows; written as {} (NOT NULL) and never read. */
  fields: jsonb("fields").notNull(),
  /* THE REST OF THE READING, TYPED (step 6, 10-19; rule 14; migration 0054; contract entities/marketListing.ts). */
  rentMin: doublePrecision("rentMin"),
  rentMax: doublePrecision("rentMax"),
  /** The unit the file quoted its rents in: month | year. */
  rentUnit: varchar("rentUnit", { length: 5 }),
  /** A rent set aside by the floor of 10-05 to 10-07 (rows of those days only): its ends, unit and ends per month. */
  rentMisreadMin: doublePrecision("rentMisreadMin"),
  rentMisreadMax: doublePrecision("rentMisreadMax"),
  rentMisreadMonthMin: doublePrecision("rentMisreadMonthMin"),
  rentMisreadMonthMax: doublePrecision("rentMisreadMonthMax"),
  rentMisreadUnit: varchar("rentMisreadUnit", { length: 5 }),
  /** Which reading of the file wrote it (READER). */
  reader: integer("reader"),
  /** Its point on the map (listingCoords.ts) and how it was placed: census | none. */
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
  geo: varchar("geo", { length: 8 }),
  /** Set aside on his word (records.ts): out of every list while set, kept. */
  setAsideAt: ts("setAsideAt"),
  /** NO LONGER AVAILABLE, TYPED (L52, 0127): leased or not_available, the day it was so, and the listing broker's answer that said it
   *  (listingChecks.id), when one did. Set: out of every available-suite list, search, count and range; kept, never deleted. */
  offMarketAs: varchar("offMarketAs", { length: 16 }),
  offMarketOn: date("offMarketOn"),
  /** How exact offMarketOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  offMarketOnPrecision: varchar("offMarketOnPrecision", { length: 8 }),
  offMarketCheckId: integer("offMarketCheckId"),
  /** ONE SUITE LISTED SEVERAL TIMES IN ONE FILE, ITS ENTRIES DISAGREEING (L67, 0128): the typed fields (sfMin, rentMonthMin, leaseBasis,
   *  ...) whose values differ between those entries, and the file. Each entry is its own reading of this listing. Null: none. */
  sourcesDiffer: text("sourcesDiffer").array(),
  sourcesDifferDocId: integer("sourcesDifferDocId"),
  /** TWO FILES OF THE SAME DAY DISAGREEING ON IT (plan item c, 0187): the typed fields whose values differ between this file's reading
   *  and another file's reading of the same day, and that other file. Both readings are kept; which one the listing shows follows his
   *  ranking (a broker's own flyer over a report of the same day). Null: none. */
  sameDayDiffer: text("sameDayDiffer").array(),
  sameDayDifferDocId: integer("sameDayDifferDocId"),
  /** A SPACE WITH NO SUITE LABEL THAT MAY BE ONE ON FILE (L67, the owner 10-22): the listings it may be, by #id, for his check. Kept as its
   *  own listing until he says; never merged or split by its size. */
  mayBeSameAs: integer("mayBeSameAs").array(),
  /** What Claude said a column's word means where it is no count, by the reading it feeds: those it has, those it has not. */
  meantYes: text("meantYes").array(),
  meantNo: text("meantNo").array(),
  /** Every file it is in, by name (on a listing; none on a file's reading). */
  inFiles: text("inFiles").array(),
  /** The largest contiguous size its row states (the building's, else the floor's), SF, worked out once at import. */
  maxContigSf: doublePrecision("maxContigSf"),
  /** Whose figure maxContigSf is: "suite", "floor" or "building" (0221, plan 11-02 step 5). */
  maxContigSfOf: varchar("maxContigSfOf", { length: 8 }),
  /** Whether the space can be divided, as the file states it: true, false, or null when it does not say (0195, build-1030 M1). */
  divisible: boolean("divisible"),
  /** Where its town came from: "file" (the file's own city) or "zip" (the US postal table by its ZIP), null when it has none (0195, M2). */
  townSource: varchar("townSource", { length: 8 }),
  /** The Market Report Reader's own reading of a report's row (marketReportReader.ts): where in the report it stands, as read. */
  reportPage: text("reportPage"),
  reportListing: text("reportListing"),
  reportWhole: text("reportWhole"),
  reportState: text("reportState"),
  reportPlace: text("reportPlace"),
  reportScanned: text("reportScanned"),
  /** How many exports list it. */
  files: integer("files").default(1).notNull(),
  lastDocumentId: integer("lastDocumentId"),
  lastFileName: varchar("lastFileName", { length: 255 }),
  firstSeenAt: ts("firstSeenAt").notNull(),
  lastSeenAt: ts("lastSeenAt").notNull(),
  /** The file read again that no longer lists it, and when (0081): a typed fact Claude reads; the import never takes it off for it. */
  notInFileId: integer("notInFileId"),
  notInFileAt: ts("notInFileAt"),
  /** A newer report covering it that does not list it (plan item a, 0184), and since when: unconfirmed, never leased; cleared when a
   *  report lists it again. */
  notInLatestDocId: integer("notInLatestDocId"),
  notInLatestSince: date("notInLatestSince"),
  /** How exact notInLatestSince is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  notInLatestSincePrecision: varchar("notInLatestSincePrecision", { length: 8 }),
  /**
   * THE SAME SPACE AS ANOTHER LISTING OF HIS, MARKED (0083; the owner's yes, 10-21, #70): the listing kept, by #id, and when it
   * was marked. A marked listing is in no list, count or match; its row and its readings stay as they are (rule 5).
   */
  sameAsId: integer("sameAsId").references((): AnyPgColumn => listings.id),
  sameAsAt: ts("sameAsAt"),
  /** The day its newest file is as of (its own date, else its upload time) (0100): the document its current values are from. */
  sourceAsOf: ts("sourceAsOf"),
  updatedAt: ts("updatedAt").defaultNow().notNull(),
  /** When no file on record held it any more (G3.14b; rule 5): marked, never deleted; in no list while set. */
  removedAt: ts("removedAt"),
}, (t) => ({
  keyUq: uniqueIndex("listings_business_key_uq").on(t.businessId, t.propertyKey),
  townIdx: index("listings_business_town_idx").on(t.businessId, t.town),
  zipIdx: index("listings_business_zip_idx").on(t.businessId, t.zip),
  propertyIdx: index("listings_property_idx").on(t.propertyId),
  extrasGin: index("listings_extras_gin").using("gin", t.extras),
  // A SPACE IS ONLY ON THE BUILDING AT ITS OWN ADDRESS (0197, build-1031 Rule 1C): its building and its own street key, one key
  // onto the building's id and street key; a space on a building carries its street key.
  ownBuildingFk: foreignKey({ name: "listings_own_building_fk", columns: [t.propertyId, t.streetKey], foreignColumns: [properties.id, properties.streetKey] }).onUpdate("cascade"),
  buildingHasStreetKey: check("listings_building_has_street_key", sql`"propertyId" IS NULL OR "streetKey" IS NOT NULL`),
}));
export type Listing = typeof listings.$inferSelect;

export const listingHistory = pgTable("listingHistory", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  propertyKey: varchar("propertyKey", { length: 320 }).notNull(),
  /** The file that states it; none for a reading he stated in chat (0081). */
  documentId: integer("documentId"),
  fileName: varchar("fileName", { length: 255 }),
  /** Where the reading came from (0081): 'file' (one of his files) or 'chat' (what he said, through change_record). */
  source: varchar("source", { length: 8 }).notNull().default("file"),
  /** WHAT KIND OF FILE STATES IT (plan item c, 0187), from what Claude named the file: 'report' (a market report or export) or
   *  'broker_flyer' (a listing broker's own flyer or brochure). Null: a reading he said in chat, or a file not named either. */
  sourceKind: varchar("sourceKind", { length: 16 }),
  /** A chat reading's change set (recordChanges.idempotencyKey), so its line on the record of changes is found from it (0081). */
  changeKey: varchar("changeKey", { length: 64 }),
  /** When the export came in, or when he said it: what this row says was true then. */
  observedAt: ts("observedAt").notNull(),
  /** What the file stated, as one JSON value. Moved (step 6, 10-19; migration 0054): every part is a typed column below and
   *  its row's cells are listingCells rows; written as {} (NOT NULL) and never read. */
  fields: jsonb("fields").notNull(),
  /*
   * WHAT THE FILE STATED OF THE LISTING, EVERY PART TYPED (step 6, 10-19; rule 14; migration 0054; contract
   * entities/marketListing.ts LISTING_SNAPSHOT): words as words, figures as the file states them, the day it is free a date.
   */
  address: text("address"),
  town: text("town"),
  zip: text("zip"),
  spaceUse: text("spaceUse"),
  leaseStructure: text("leaseStructure"),
  leasingCompany: text("leasingCompany"),
  leaseType: text("leaseType"),
  leaseTerm: text("leaseTerm"),
  availability: text("availability"),
  gradeDoors: text("gradeDoors"),
  /** The grade-level door count as that reading stated it (0189, Stable 1.0 item 2). */
  gradeDoorCount: integer("gradeDoorCount"),
  /** Direct or sublease, as the file states it, typed (0211, FIX2 rule 1); null when it does not say. */
  leaseKind: text("leaseKind"),
  /** The day a sublease runs through, the first day of the month the file names (0211); null for a direct lease or when not said. */
  subleaseEndsOn: date("subleaseEndsOn"),
  /** How exact subleaseEndsOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  subleaseEndsOnPrecision: varchar("subleaseEndsOnPrecision", { length: 8 }),
  /** A reading said in chat: the source Claude typed for it and who relayed it (0213). */
  saidSource: text("saidSource"),
  saidVia: integer("saidVia"),
  floor: text("floor"),
  contact: text("contact"),
  contactPhone: text("contactPhone"),
  /** The listing contact's email address the file stated (0095). */
  contactEmail: varchar("contactEmail", { length: 320 }),
  timeOnMarket: text("timeOnMarket"),
  space: text("space"),
  leaseBasis: varchar("leaseBasis", { length: 64 }),
  spaceUseKinds: text("spaceUseKinds").array(),
  availableBy: date("availableBy"),
  sfMin: doublePrecision("sfMin"),
  sfMax: doublePrecision("sfMax"),
  rentMonthMin: doublePrecision("rentMonthMin"),
  rentMonthMax: doublePrecision("rentMonthMax"),
  clearHeightFt: doublePrecision("clearHeightFt"),
  dockDoors: doublePrecision("dockDoors"),
  yearBuilt: doublePrecision("yearBuilt"),
  parkingSpaces: doublePrecision("parkingSpaces"),
  buildingSf: doublePrecision("buildingSf"),
  opexMonth: doublePrecision("opexMonth"),
  /** The suite's electrical service in amps, as the reading states it (0110, #93). */
  powerAmps: doublePrecision("powerAmps"),
  salePrice: doublePrecision("salePrice"),
  rentMin: doublePrecision("rentMin"),
  rentMax: doublePrecision("rentMax"),
  /** The unit the file quoted its rents in: month | year. */
  rentUnit: varchar("rentUnit", { length: 5 }),
  /** A rent set aside by the floor of 10-05 to 10-07 (rows of those days only): its ends, unit and ends per month. */
  rentMisreadMin: doublePrecision("rentMisreadMin"),
  rentMisreadMax: doublePrecision("rentMisreadMax"),
  rentMisreadMonthMin: doublePrecision("rentMisreadMonthMin"),
  rentMisreadMonthMax: doublePrecision("rentMisreadMonthMax"),
  rentMisreadUnit: varchar("rentMisreadUnit", { length: 5 }),
  /** Which reading of the file wrote it (READER). */
  reader: integer("reader"),
  /*
   * THE OBSERVATION: EVERY FIELD OF THE DOCUMENT (0096; the owner 10-22, item 8). THE UPLOAD PIPELINE'S FIXED SCHEMA (0096; UPLOAD-PLAN phase 0, the owner's approval 10-22). Core values stay in their typed
   * columns above (sfMin/sfMax, rentMin/rentMax as quoted, rentMonthMin/rentMonthMax = rent per SF per month, leaseBasis,
   * availableBy, contact, contactPhone, contactEmail); these add what each needs beside it:
   *  - rentQuoteUnit: the unit the rent was quoted in, typed (usd_per_sf_per_month | usd_per_sf_per_year | usd_per_month | usd_per_year);
   *  - the raw twins (the value exactly as printed): sfRaw, rentRaw (availability, leaseStructure and space already hold theirs);
   *  - availablePrecision: how exact availableBy is (day | month | quarter | year);
   *  - sourcePage: the page of the document the row was read from;
   *  - extras: every fact of the document none of the fixed columns holds, {key: {value, unit, basis, raw, page}}.
   * Claude creates no fields at runtime on this path: a new kind of fact lands in extras, typed by its entry.
   */
  rentQuoteUnit: varchar("rentQuoteUnit", { length: 24 }),
  sfRaw: text("sfRaw"),
  rentRaw: text("rentRaw"),
  availablePrecision: varchar("availablePrecision", { length: 8 }),
  sourcePage: integer("sourcePage"),
  extras: jsonb("extras").$type<Record<string, ExtraValue>>(),
  /** The pipeline that last wrote the row (0096): "upload_v2" for the upload pipeline; null for every other writer. With the
   *  parser's version (parser_cache.id that read it) and the job that ran it. */
  pipeline: varchar("pipeline", { length: 16 }),
  parserVersion: integer("parserVersion"),
  pipelineJobId: integer("pipelineJobId"),
  /** The listing contact as a contact of his, customers.id (0096). */
  contactId: integer("contactId"),
  /** The rows the per-page fallback read (0096): true when this row came from the fallback, not the parser. */
  fromFallback: boolean("fromFallback"),
  /** Its point on the map (listingCoords.ts) and how it was placed: census | none. */
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
  geo: varchar("geo", { length: 8 }),
  /** Set aside on his word (records.ts): out of every list while set, kept. */
  setAsideAt: ts("setAsideAt"),
  /** What Claude said a column's word means where it is no count, by the reading it feeds: those it has, those it has not. */
  meantYes: text("meantYes").array(),
  meantNo: text("meantNo").array(),
  /** Every file it is in, by name (on a listing; none on a file's reading). */
  inFiles: text("inFiles").array(),
  /** The largest contiguous size its row states (the building's, else the floor's), SF, worked out once at import. */
  maxContigSf: doublePrecision("maxContigSf"),
  /** Whose figure maxContigSf is: "suite", "floor" or "building" (0221, plan 11-02 step 5). */
  maxContigSfOf: varchar("maxContigSfOf", { length: 8 }),
  /** Whether the space can be divided, as the file states it: true, false, or null when it does not say (0195, build-1030 M1). */
  divisible: boolean("divisible"),
  /** Where its town came from: "file" (the file's own city) or "zip" (the US postal table by its ZIP), null when it has none (0195, M2). */
  townSource: varchar("townSource", { length: 8 }),
  /** The Market Report Reader's own reading of a report's row (marketReportReader.ts): where in the report it stands, as read. */
  reportPage: text("reportPage"),
  reportListing: text("reportListing"),
  reportWhole: text("reportWhole"),
  reportState: text("reportState"),
  reportPlace: text("reportPlace"),
  reportScanned: text("reportScanned"),
  /** The listing this is a reading of, by its id (G3.14b; refs by id): listings.id (a real foreign key, 0071). Empty on a row
   *  written before; the copy fills it. */
  listingId: integer("listingId").references((): AnyPgColumn => listings.id),
  /** When the same file, read again, no longer had this row (G3.14b; rule 5): marked, never deleted. */
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  rowUq: uniqueIndex("listingHistory_doc_key_uq").on(t.documentId, t.propertyKey),
  keyIdx: index("listingHistory_business_key_idx").on(t.businessId, t.propertyKey),
  extrasGin: index("listingHistory_extras_gin").using("gin", t.extras),
}));

/**
 * A FILE'S ROW, CELL BY CELL, AS WRITTEN (step 6, 10-19; rule 14; migration 0054): each cell of a listing's row under its
 * heading (kind "row", every column the file writes, in its order), and each cell under a column named for a figure that
 * holds no figure (kind "notTyped", listed for him). On a listing (listingId) or on one file's reading of it (historyId),
 * exactly one, each a real foreign key. Were the JSON lists `row` and `notTyped` of the reading. A cell a later write no
 * longer has is marked (`removedAt`), never deleted. Contract: entities/marketListing.ts LISTING_CELL.
 */
export const listingCells = pgTable("listingCells", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  listingId: integer("listingId"),
  historyId: integer("historyId"),
  /** row | notTyped */
  kind: varchar("kind", { length: 10 }).notNull(),
  position: integer("position").notNull(),
  heading: text("heading").notNull(),
  cell: text("cell").notNull(),
  /** On a notTyped cell: what it would have been (the reading's notUnderstood): the listing's fact, or his field (key, label). */
  fact: varchar("fact", { length: 40 }),
  fieldKey: varchar("fieldKey", { length: 40 }),
  fieldLabel: text("fieldLabel"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  listingUq: uniqueIndex("listing_cells_listing_kind_position_uq").on(t.listingId, t.kind, t.position),
  historyUq: uniqueIndex("listing_cells_history_kind_position_uq").on(t.historyId, t.kind, t.position),
  businessIdx: index("listing_cells_business_idx").on(t.businessId),
}));
export type ListingHistoryRow = typeof listingHistory.$inferSelect;

// ─── Comparables: signed leases and closed sales from his comps exports (Improvement 58, migration 0021) ──
// A different export from the availability lists: what space actually leased or sold for, and when.
// One row per comp per upload; an upload read again replaces its own rows. An opinion of value, a
// market snapshot and the renewals list cite these with their dates.
export const comps = pgTable("comps", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  documentId: integer("documentId").notNull(),
  fileName: varchar("fileName", { length: 255 }).notNull(),
  /** The row of the sheet it came from (1 is the first under the headings). */
  rowNo: integer("rowNo").notNull(),
  /** "lease" (a signed lease) or "sale" (a closed sale). */
  kind: varchar("kind", { length: 8 }).notNull(),
  address: varchar("address", { length: 320 }).notNull(),
  town: varchar("town", { length: 120 }),
  sizeSf: integer("sizeSf"),
  /** A lease's starting rent per SF per YEAR, whatever unit the file quoted (a monthly column times 12). */
  rentYear: doublePrecision("rentYear"),
  price: doublePrecision("price"),
  pricePerSf: doublePrecision("pricePerSf"),
  /** The day it was signed or closed, "YYYY-MM-DD", when the file says one. Kept as written before G3.14b; read dealOn. */
  dealDate: varchar("dealDate", { length: 10 }),
  /** The day it was signed or closed, typed as a day (G3.14b; rule 14). The one every reader reads. */
  dealOn: date("dealOn"),
  /** How exact dealOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  dealOnPrecision: varchar("dealOnPrecision", { length: 8 }),
  term: varchar("term", { length: 120 }),
  leaseType: varchar("leaseType", { length: 120 }),
  /** Every column the row gave, as the file has it. Document, not a fact: the file's row as written (spec 4.4 as-written),
   *  kept as history and never read for a value; the comp's values are the typed columns above (step 6, 10-19). */
  fields: jsonb("fields").notNull(),
  /** When a later read of its file no longer had this row (G3.14b; rule 5): marked, never deleted; in no list while set. */
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  rowUq: uniqueIndex("comps_doc_row_uq").on(t.documentId, t.rowNo),
  townIdx: index("comps_business_town_idx").on(t.businessId, t.kind, t.town),
}));
export type CompRowDb = typeof comps.$inferSelect;

export const customerConversations = pgTable("customerConversations", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  channel: varchar("channel", { length: 12 }).default("web").notNull(),
  visitorKey: varchar("visitorKey", { length: 64 }).notNull(),
  visitorName: varchar("visitorName", { length: 255 }),
  visitorEmail: varchar("visitorEmail", { length: 320 }),
  visitorPhone: varchar("visitorPhone", { length: 40 }),
  /** "open", "waiting" (it needs the owner: a booking, a price, a repair) or "closed". */
  status: varchar("status", { length: 12 }).default("open").notNull(),
  lastMessageAt: ts("lastMessageAt").defaultNow().notNull(),
  ownerSeenAt: ts("ownerSeenAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  visitorUq: uniqueIndex("customerConversations_visitor_uq").on(t.businessId, t.channel, t.visitorKey),
  bizTimeIdx: index("customerConversations_business_time_idx").on(t.businessId, t.lastMessageAt),
}));

/** One message: from the customer ("visitor"), the agent, or the owner. */
export const customerMessages = pgTable("customerMessages", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversationId").notNull(),
  businessId: integer("businessId").notNull(),
  sender: varchar("sender", { length: 10 }).notNull(),
  body: text("body").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  convIdx: index("customerMessages_conversation_idx").on(t.conversationId, t.id),
}));

export type CustomerConversation = typeof customerConversations.$inferSelect;
export type CustomerMessage = typeof customerMessages.$inferSelect;

// ─── The done log (migration 0011): one line for everything that finished ────
// The Done tab reads it newest first. `who` is "crew", "owner" or "manager". One line per
// record (businessId, refType, refId): a task finished twice moves its line, not doubles it.
export const doneLog = pgTable("doneLog", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  what: text("what").notNull(),
  who: varchar("who", { length: 16 }).notNull(),
  kind: varchar("kind", { length: 24 }).notNull(),
  refType: varchar("refType", { length: 24 }),
  refId: integer("refId"),
  link: text("link"),
  /** The person who did it, when a person did (New feature 83). Null: the crew, or a line from
   *  before an account could have several people. */
  userId: integer("userId"),
  /** When what the line recorded was undone (a task reopened). The line is kept, marked, never deleted (rule 5); readers skip it. Null: it stands. */
  undoneAt: ts("undoneAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizTimeIdx: index("doneLog_business_time_idx").on(t.businessId, t.createdAt),
  refUq: uniqueIndex("doneLog_ref_uq").on(t.businessId, t.refType, t.refId),
}));

export type DoneLine = typeof doneLog.$inferSelect;

// ─── Opportunities (the growth loop's unit of work) ──────────────────────────
// Opportunities used to be DERIVED on every page load and thrown away, ephemeral
// ids (`opp_1`), no ranking, no memory of what happened. Persisting them is what
// makes the loop a loop: a row survives across loads, so it can carry a brain
// score, the goal + play it serves, and, once acted on, the OUTCOME that feeds
// the next ranking pass.
//
// IDENTITY is the load-bearing part. `sourceKey` is a deterministic string derived
// from the opportunity's type + the underlying row(s) (e.g. "review_reply:review:41",
// "send_campaign:campaign:12"), unique per business. Re-deriving the same real-world
// situation therefore UPDATES the existing row instead of creating a duplicate, which
// is what lets score/outcome/state accumulate on it over time.
//
// Loose types (varchar + jsonb) to match the codebase style (strategyItems, aiTasks).
// No hard FKs, joined by id in code.
export const opportunities = pgTable("opportunities", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(), // multi-tenant, scope EVERY query by this
  type: varchar("type", { length: 64 }).notNull(), // "review_reply" | "send_campaign" | "win_back" | …
  sourceKey: varchar("sourceKey", { length: 255 }).notNull(), // stable identity within the business
  sourceRef: jsonb("sourceRef"), // kept as it was; its values are the ref*/entity*/market columns below now (0055_plan_reading_values)
  title: varchar("title", { length: 512 }).notNull(),
  description: text("description"),
  tool: varchar("tool", { length: 48 }), // which tool executes it (reviews | email | social | …)
  value: varchar("value", { length: 160 }), // small owner-facing value hint ("12 contacts")
  // ⚠️ TEXT, not varchar(512). Market rows store the source article's URL here, and a
  // Google News RSS link is ~900 characters, every refresh carrying one died on
  // "value too long for type character varying(512)", aborting the whole sweep and
  // leaving the tile on a stale snapshot with nothing on screen to say so. A URL has no
  // sensible length limit; don't reintroduce one.
  link: text("link"), // where the owner goes to finish it
  state: varchar("state", { length: 24 }).default("available").notNull(), // available | in_progress | done | next | dismissed
  goalKey: varchar("goalKey", { length: 120 }), // which business goal it serves (owner's vocabulary)
  strategyItemId: integer("strategyItemId"), // which Game Plan play it advances
  score: integer("score").default(0).notNull(), // brain ranking, 0-100 (higher = do sooner)
  reason: text("reason"), // one short line: why the brain ranked it there
  scoredAt: ts("scoredAt"), // last time the brain scored it (gates re-scoring)
  taskId: integer("taskId"), // the task spawned when the owner approved it
  outcome: jsonb("outcome"), // kept as it was; what happened is the outcome* columns below now (0055_plan_reading_values)
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  lastSeenAt: ts("lastSeenAt").defaultNow().notNull(), // last refresh that still derived it
  actedAt: ts("actedAt"), // when the owner approved it
  resolvedAt: ts("resolvedAt"), // when it finished (or stopped being real)
  // ── What sourceRef and outcome held, typed (step 6, 10-19; migration 0055_plan_reading_values) ──
  /** What it was read from: the kind of record (review, campaign, socialPost, strategyItem...), its #id, the #ids of several, how many. */
  refKind: varchar("refKind", { length: 24 }),
  refId: integer("refId"),
  refIds: integer("refIds").array(),
  refCount: integer("refCount"),
  /** A market find's source (eventbrite, google_news, gdelt, perplexity, chatgpt, google_ai, places) and its link. */
  refSource: varchar("refSource", { length: 16 }),
  refUrl: text("refUrl"),
  /** The real listing a market find names, when one was resolved: its name, its Google place id, whether the public buys there. */
  entityName: text("entityName"),
  entityPlaceId: varchar("entityPlaceId", { length: 255 }),
  entityConsumerFacing: boolean("entityConsumerFacing"),
  /** Straight-line miles from the business. */
  distanceMiles: doublePrecision("distanceMiles"),
  /** When the event starts; when the item was published. */
  startsAt: ts("startsAt"),
  publishedAt: ts("publishedAt"),
  /** A real listing makes it something to act on. */
  actionable: boolean("actionable"),
  /** opening | closing | moving | expanding | event | other */
  story: varchar("story", { length: 12 }),
  /** What happened once resolved: completed, escalated, no_longer_present; its line; the task, the goal, how (orchestrator) and the action; when. */
  outcomeStatus: varchar("outcomeStatus", { length: 24 }),
  outcomeDetail: text("outcomeDetail"),
  outcomeTaskId: integer("outcomeTaskId"),
  outcomeGoalKey: varchar("outcomeGoalKey", { length: 120 }),
  outcomeVia: varchar("outcomeVia", { length: 24 }),
  outcomeAction: varchar("outcomeAction", { length: 64 }),
  outcomeAt: ts("outcomeAt"),
}, (t) => ({
  bizSourceUq: uniqueIndex("opportunities_business_source_uq").on(t.businessId, t.sourceKey),
}));

export type Opportunity = typeof opportunities.$inferSelect;
export type InsertOpportunity = typeof opportunities.$inferInsert;

// ─── Social Posts Queue ───────────────────────────────────────────────────────
export const socialPosts = pgTable("socialPosts", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  platform: socialPostPlatformEnum("platform").notNull(),
  content: text("content").notNull(),
  imageUrl: text("imageUrl"),
  // True while an image is being generated in the background (auto-gen on create),
  // so the UI can show a "Generating…" state instead of a blank placeholder.
  imagePending: boolean("imagePending").default(false).notNull(),
  // Owner feedback on the AI-generated image (quality signal for image AI).
  imageRating: integer("imageRating"), // 1-5 stars
  imageFeedback: text("imageFeedback"), // optional written note
  imageRatedAt: ts("imageRatedAt"),
  status: socialPostStatusEnum("status").default("draft").notNull(),
  // WHY a post isn't going out, in the platform's own words ("Instagram posts require
  // media content", "That account isn't connected yet"). Without this the reason only
  // reached the activity log: the card said "Pending Manual Post" and the owner had no
  // way to learn what to fix. Cleared whenever a post publishes or is re-approved, so a
  // stale reason can never outlive the problem it described.
  failureReason: text("failureReason"),
  scheduledAt: ts("scheduledAt"),
  postedAt: ts("postedAt"),
  requestedBy: varchar("requestedBy", { length: 255 }),
  /** The draft it was made from, by its id (RC1, 0136): what the post is about is that draft's links (draftLinks). */
  draftId: integer("draftId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  draftIdx: index("social_posts_business_draft_idx").on(t.businessId, t.draftId),
}));

export type SocialPost = typeof socialPosts.$inferSelect;
export type InsertSocialPost = typeof socialPosts.$inferInsert;

// ─── Support Chat Sessions (example.com live chat) ───────────────────────
export const supportChatSessions = pgTable("supportChatSessions", {
  id: serial("id").primaryKey(),
  visitorName: varchar("visitorName", { length: 255 }),
  visitorEmail: varchar("visitorEmail", { length: 320 }),
  status: supportSessionStatusEnum("status").default("active").notNull(),
  assignedAgentId: integer("assignedAgentId"), // user id of human agent
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export type SupportChatSession = typeof supportChatSessions.$inferSelect;
export type InsertSupportChatSession = typeof supportChatSessions.$inferInsert;

// ─── Support Chat Messages ────────────────────────────────────────────────────
export const supportChatMessages = pgTable("supportChatMessages", {
  id: serial("id").primaryKey(),
  sessionId: integer("sessionId").notNull(),
  role: supportMessageRoleEnum("role").notNull(),
  content: text("content").notNull(),
  agentId: integer("agentId"), // user id if role=agent
  createdAt: ts("createdAt").defaultNow().notNull(),
});

export type SupportChatMessage = typeof supportChatMessages.$inferSelect;
export type InsertSupportChatMessage = typeof supportChatMessages.$inferInsert;

// ─── Missions ─────────────────────────────────────────────────────────────────
// What the crew is currently working on, and how far it has got.
//
// Before this, a chat turn had no memory of its own work. Cross-turn state was ten raw
// messages plus zero-width characters hidden inside the reply text. So the owner pressed
// "Start: Fill the empty daytime", the crew designed a flyer and drafted a post, and the
// next turn had no idea any of that had happened. It could not say "move 1 is done, move 2
// is next", because nothing anywhere recorded that move 1 existed.
//
// A mission is one goal the owner committed to, with its moves in order. It outlives the
// turn, the page reload and the ten-message history window. Every turn reads the active
// mission, so the crew always knows where it is.
//
// Loose types (varchar + jsonb), no hard FKs, matches strategyItems / opportunities.
export const missions = pgTable("missions", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(), // multi-tenant, scope EVERY query by this
  title: varchar("title", { length: 512 }).notNull(), // "Fill the empty daytime"
  goal: text("goal"), // what winning looks like, in the owner's words
  // Where it came from: a growth-strategy phase, a Game Plan play, or the owner just saying
  // "let's do X". Kept so we can tell an owner-declared mission from one we proposed.
  source: varchar("source", { length: 24 }).default("strategy").notNull(), // strategy | play | owner
  status: varchar("status", { length: 16 }).default("active").notNull(), // active | done | abandoned
  // Only one mission is active at a time per business, enforced in code (activateMission
  // stands the others down) rather than by constraint, because "active" is a workflow state
  // and a partial unique index would make legitimate transitions fail mid-flight.
  strategyItemId: integer("strategyItemId"), // the Game Plan play it advances, if any
  // Snapshot of the strategy that produced it. Kept as it was; its values are the typed columns at the end of this table
  // and goalPlanMonths / goalOmittedTactics now (0055_plan_reading_values), and nothing writes or reads it.
  context: jsonb("context"),
  /** The written plan it was made from, by its key (demoPlans.ts DEMO_PLANS key: "research", ...). Null: planned from his own words. */
  presetKey: varchar("presetKey", { length: 40 }),
  /** The subject a research goal looks into, as the picker or Claude passed it (createGoal topic). Null on other goals. */
  topic: text("topic"),
  startedAt: ts("startedAt").defaultNow().notNull(),
  finishedAt: ts("finishedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  // ── What the context JSON held, typed (step 6, 10-19; migration 0055_plan_reading_values) ──
  // context is kept as it was and no longer written or read. Declared in server/entities/horizontal/gamePlanRecords.ts.
  /** The background drain runs its steps on its own (was context.autopilot). Null or false: it does not. */
  autopilot: boolean("autopilot"),
  /** A composed monthly plan (was context.composition): grow | manage, its vertical, which month THIS goal is (1 first). */
  composedGoal: varchar("composedGoal", { length: 16 }),
  composedVertical: varchar("composedVertical", { length: 40 }),
  composedMonthIndex: integer("composedMonthIndex"),
  /** Lined up on its own from the account's top gap (was context.autoProposed): the subgoal and the gap. */
  proposedSubgoal: varchar("proposedSubgoal", { length: 80 }),
  proposedGap: varchar("proposedGap", { length: 80 }),
  /** Composed by the crew as a starter (was context.starter.subgoal). */
  starterSubgoal: varchar("starterSubgoal", { length: 80 }),
});

export type Mission = typeof missions.$inferSelect;
export type InsertMission = typeof missions.$inferInsert;

/** One month of a composed plan: the catalog tactics it runs (was missions.context.composition.months; 0055_plan_reading_values). */
export const goalPlanMonths = pgTable("goalPlanMonths", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  missionId: integer("missionId").notNull(),
  /** The month, 0 first (month 1 of the plan). */
  position: integer("position").notNull(),
  tacticKeys: text("tacticKeys").array().notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  missionPositionUq: uniqueIndex("goalPlanMonths_mission_position_uq").on(t.missionId, t.position),
}));

/** A tactic a starter goal left out, and why (was missions.context.starter.omitted; 0055_plan_reading_values). */
export const goalOmittedTactics = pgTable("goalOmittedTactics", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  missionId: integer("missionId").notNull(),
  position: integer("position").notNull(),
  tacticKey: varchar("tacticKey", { length: 160 }).notNull(),
  title: varchar("title", { length: 512 }).notNull(),
  /** done | scheduled | state | same | owner-cap */
  reason: varchar("reason", { length: 16 }).notNull(),
  detail: text("detail").notNull(),
  /** When it was last done, when that is why. */
  doneAt: ts("doneAt"),
  /** The goal it was done in, when that is why. */
  goalId: integer("goalId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  missionPositionUq: uniqueIndex("goalOmittedTactics_mission_position_uq").on(t.missionId, t.position),
}));

// ─── Mission Moves ────────────────────────────────────────────────────────────
// The ordered steps of a mission. This is the thing that makes "what's next?" answerable.
export const missionMoves = pgTable("missionMoves", {
  id: serial("id").primaryKey(),
  missionId: integer("missionId").notNull(),
  businessId: integer("businessId").notNull(), // denormalised so every query stays scoped
  n: integer("n").notNull(), // 1-based order
  title: varchar("title", { length: 512 }).notNull(),
  detail: text("detail"), // the concrete instruction
  // todo   , not started
  // doing  , the crew is on it right now
  // blocked, needs the owner (an approval, a decision, something only they can do)
  // done   , finished, with evidence in `result`
  // skipped, the owner passed on it
  status: varchar("status", { length: 16 }).default("todo").notNull(),
  // WHAT ACTUALLY HAPPENED, in one line ("Drafted the Early Bird flyer + Facebook post").
  // Written from real execution results, never from the model's intentions, a move is only
  // done when something exists to point at.
  result: text("result"),
  // Which orchestrator actions closed it, so a later turn can show receipts rather than
  // re-doing the work. Kept as it was; the names are actionNames now (0055_plan_reading_values).
  actions: jsonb("actions"), // string[]
  // A research goal's last move carries the DECISION BRIEF the crew wrote from the four
  // moves before it, verdict, reasons, the numbers, blockers, what would change it, next
  // moves, one line per step, and the tiles the result card shows. Structured, because the
  // result card renders it as tiles and rows, and `blockedReason` stays the one-line
  // headline that every "next: …" glance line already prints. Null on every other move.
  // Kept as it was; the brief's values are the brief* columns and goalStepBriefLines now (0055_plan_reading_values).
  brief: jsonb("brief"),
  // The RESULT CARD a step produced, a named list, a readout, a before/after, a schedule
  // (shared/cards.ts). A goal run shows only its final report, never the per-step answer
  // cards, so a card that lived only on the turn was invisible; stored on the move it
  // reaches the report through reportSteps. Null for steps whose output is a draft, a page
  // or prose. One card per step by design: a step does one thing.
  // Document, not a fact: the card as rendered (shared/cards.ts TurnCard), handed whole to the run report; no code reads a
  // value out of it (server/entities/horizontal/goalStep.ts).
  card: jsonb("card"),
  // The catalog tactic this move IS (a shared/playbooks key), when it came from the
  // library, a composed month, a starter goal, or a curated preset step that maps to one.
  // The goal executor reads it to PIN the tactic's real action, so the step runs the
  // handler the row promises instead of whatever the model re-guesses from the wording
  // (which is how "hours updates by voice" once became a generic landing page). Null for
  // free-typed steps, which have no library row to pin to.
  tacticKey: varchar("tacticKey", { length: 160 }),
  /**
   * THE STEP OF ITS GOAL'S WRITTEN PLAN THIS MOVE WAS MADE FROM (G3.15b), 1 first: the goal's presetKey plan's steps[planStep - 1].
   * How a curated step runs (its pinned action, the brief, the owner's step) is read by it, never by the step's title. Null:
   * not made from a written plan.
   */
  planStep: integer("planStep"),
  // The crew member this step belongs to (feed_agent_type value, nullable varchar on
  // purpose, not the pgEnum, so a rename never strands rows). Predicted from the move's
  // wording at seed time, overwritten from real `actions` when the move completes.
  agentType: varchar("agentType", { length: 24 }),
  blockedReason: text("blockedReason"), // why it needs the owner
  /** What kind of block it is, typed by the code that blocked it (missions.blockMove): approval | owner | unbuilt | refused | brief.
   *  Only "approval" (a send or a held step waiting for his yes) parks the goal. Null: not blocked, or blocked before g10c and not copied. */
  blockKind: varchar("blockKind", { length: 12 }),
  startedAt: ts("startedAt"),
  doneAt: ts("doneAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  // Taken off on his word: marked with the moment, never deleted (rule 5, G3.14d); every read leaves it out.
  removedAt: ts("removedAt"),
  // ── What actions and brief held, typed (step 6, 10-19; migration 0055_plan_reading_values) ──
  /** The actions that closed it, by their names (was actions). */
  actionNames: text("actionNames").array(),
  /** A research goal's decision brief (was brief): the verdict (go | not_yet | go_if), its headline, how much the evidence
   *  carries (solid | thin), the numbers it turns on as written, what would change it and the next moves. Its reasons,
   *  blockers, step lines and tiles are goalStepBriefLines. */
  briefVerdict: varchar("briefVerdict", { length: 8 }),
  briefHeadline: text("briefHeadline"),
  briefConfidence: varchar("briefConfidence", { length: 8 }),
  briefSetup: text("briefSetup"),
  briefPrice: text("briefPrice"),
  briefBreakEven: text("briefBreakEven"),
  briefWouldChange: text("briefWouldChange").array(),
  briefNextMoves: text("briefNextMoves").array(),
}, (t) => ({
  missionOrderIdx: index("missionMoves_mission_n_idx").on(t.missionId, t.n),
}));

export type MissionMove = typeof missionMoves.$inferSelect;
export type InsertMissionMove = typeof missionMoves.$inferInsert;

/** One line of a decision brief: a reason, a blocker, a step's line or a tile (was missionMoves.brief; 0055_plan_reading_values). */
export const goalStepBriefLines = pgTable("goalStepBriefLines", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  moveId: integer("moveId").notNull(),
  position: integer("position").notNull(),
  /** reason | blocker | summary (one line per evidence step) | tile */
  part: varchar("part", { length: 8 }).notNull(),
  /** The line (a reason, a blocker, a step's line); a tile's is its value. */
  text: text("text").notNull(),
  /** The evidence step it traces to (reason, summary, tile). */
  fromStep: integer("fromStep"),
  /** A blocker's level, as written. */
  level: text("level"),
  /** A tile's label and the line under it. */
  label: text("label"),
  sub: text("sub"),
  /** A brief written again over a longer one marks the lines it no longer has (kept, never deleted: rule 5). */
  replacedAt: ts("replacedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  movePositionUq: uniqueIndex("goalStepBriefLines_move_position_uq").on(t.moveId, t.position),
}));

// ─── Places Cache ─────────────────────────────────────────────────────────────
// Every Google Places lookup is BILLED. Text Search runs ~$32/1000 and Place Details with
// atmosphere data ~$25/1000, and nothing was cached, so a single "give me an action plan"
// turn made a text search plus one Details call per rival (marketPosition.ts), plus another
// search-and-details sweep for partner discovery. Repeating the same question five minutes
// later paid for all of it again.
//
// This is a plain key→payload store with an expiry. It sits INSIDE server/places.ts so every
// caller is covered at once rather than each remembering to cache.
//
// ⚠️ TTLs are deliberately short. Google's terms restrict long-term storage of Places
// content (place IDs are the documented exception), so this is a cost-and-latency cache,
// not a local copy of their data. Do not raise the TTLs to "save more" without checking the
// current terms, see docs/features for the open question on caching and display rights.
export const placesCache = pgTable("placesCache", {
  id: serial("id").primaryKey(),
  // "text:<query>" | "details:<placeId>", kind-prefixed so one table serves both and a
  // query can never collide with a place id.
  cacheKey: varchar("cacheKey", { length: 512 }).notNull(),
  payload: jsonb("payload").notNull(),
  expiresAt: ts("expiresAt").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  keyUq: uniqueIndex("placesCache_key_uq").on(t.cacheKey),
}));

export type PlacesCacheRow = typeof placesCache.$inferSelect;

/**
 * What the crew knows about a business, assembled once and reused all day.
 *
 * Every field here is already computed somewhere in the product, competitors, census,
 * AI visibility, site readiness, review state. What was missing was a single place the
 * ANSWER path could read them from without paying for them again on every message.
 *
 * ⚠️ The brief deliberately stores NEGATIVE findings too ("site is fine", "no calls
 * missed", "list too small"). Those are what stop the crew recommending work that does
 * not need doing, and they are invisible if you only cache the things that looked good.
 */
export const businessBriefs = pgTable("businessBriefs", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  payload: jsonb("payload").notNull(),
  /** What it cost to build, so a day's spend is auditable rather than inferred. */
  sources: jsonb("sources"),
  builtAt: ts("builtAt").defaultNow().notNull(),
  /** Read-time staleness check; a brief past this is rebuilt on the next turn that needs it. */
  expiresAt: ts("expiresAt").notNull(),
}, (t) => ({
  bizUq: uniqueIndex("businessBriefs_biz_uq").on(t.businessId),
}));

export type BusinessBriefRow = typeof businessBriefs.$inferSelect;

/**
 * Every nearby business we have EVER seen, per business, the baseline for Places diffing.
 *
 * The point: a business opening two streets away is only "news" if a journalist writes
 * about it, and mostly nobody does. But it does appear in Google Places, which we already
 * pay for. Remembering which listings we've seen turns each sweep into a diff, so a place
 * that wasn't there last week surfaces on its own, no reporting required.
 *
 * `firstSeenAt` is when WE first saw it, not when it opened; the two differ and only the
 * first is ours to claim. The first sweep for a business writes the whole baseline and
 * announces nothing, because on day one everything is new to us and none of it is new.
 */
export const marketPlacesSeen = pgTable("marketPlacesSeen", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  placeId: varchar("placeId", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }),
  firstSeenAt: ts("firstSeenAt").defaultNow().notNull(),
}, (t) => ({
  bizPlaceUq: uniqueIndex("marketPlacesSeen_business_place_uq").on(t.businessId, t.placeId),
}));

export type MarketPlaceSeen = typeof marketPlacesSeen.$inferSelect;

// ─── Saved Businesses (leads & future partners) ───────────────────────────────
// A shortlist the owner keeps, so a business they liked is still there tomorrow.
//
// Partner and prospect cards were ephemeral: they appeared inside one chat reply, and the
// only way to act was to approach the business immediately. An owner who thought "not now,
// but keep an eye on that one" had nowhere to put it, the card scrolled away and the next
// question spent a fresh round of Google Places calls to surface a different five.
//
// The details are DENORMALISED on purpose. Re-reading a place from Google to render this
// list would bill per row per view; the whole point of saving is that we already paid once.
// `placeId` stays the identity if we ever need to refresh a row deliberately.
export const savedBusinesses = pgTable("savedBusinesses", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(), // multi-tenant, scope EVERY query by this
  placeId: varchar("placeId", { length: 255 }).notNull(),
  // How the owner intends to treat them. The same café can be a partner for one business
  // and a lead for another, so this is per-owner and never inferred from the category.
  relationship: varchar("relationship", { length: 16 }).notNull(), // lead | partner
  // saved    , on the shortlist
  // contacted, an approach has gone out
  // won      , they said yes
  // dropped  , not pursuing (kept, so we don't re-suggest them)
  status: varchar("status", { length: 16 }).default("saved").notNull(),
  name: varchar("name", { length: 512 }).notNull(),
  address: varchar("address", { length: 512 }),
  category: varchar("category", { length: 160 }),
  reviewCount: integer("reviewCount"),
  photoUrl: varchar("photoUrl", { length: 1024 }), // our proxy path, never a keyed Google URL
  mapsUrl: varchar("mapsUrl", { length: 1024 }),
  /** The map's rating, 0 to 5, and how far it is in miles: figures (0056_reading_figures); their text copies are gone (0085). */
  ratingValue: doublePrecision("ratingValue"),
  distanceMilesValue: doublePrecision("distanceMilesValue"),
  // Why the crew put them forward, kept verbatim so the shortlist still explains itself
  // weeks later when the conversation that produced it is long gone.
  whyFit: text("whyFit"),
  suggestedOffer: text("suggestedOffer"),
  note: text("note"), // the owner's own words
  /** Taken off his shortlist: kept, out of every read, never deleted (rule 5; G3.14c). Saving it again puts it back. */
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  // One row per business per owner. Saving twice updates the relationship instead of
  // creating a duplicate the owner then has to tidy up.
  bizPlaceUq: uniqueIndex("savedBusinesses_business_place_uq").on(t.businessId, t.placeId),
}));

export type SavedBusiness = typeof savedBusinesses.$inferSelect;
export type InsertSavedBusiness = typeof savedBusinesses.$inferInsert;

/**
 * Every message this product has actually sent, keyed so it can never send it twice.
 *
 * There was no idempotency anywhere on the send path. A tool-calling loop retries, a job
 * retries, a request times out and the caller tries again, and each of those would have
 * put a second copy of the same text in front of a real customer. Nothing in the code
 * stopped it; it simply had not happened yet where anyone noticed.
 *
 * The key is derived from what makes a send THE SAME send: business, channel, recipient,
 * and the exact body. A unique index does the enforcing, so two racing callers cannot
 * both win, one inserts, the other gets a duplicate-key error and skips. That is the
 * whole mechanism, and it is in the database on purpose: an in-process guard forgets
 * everything on restart and knows nothing about a second instance.
 */
export const sentMessages = pgTable("sentMessages", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  // sha256 of businessId|channel|to|body. Stored rather than the body itself so a
  // recipient's phone number and message text are not duplicated into a second table.
  sendKey: varchar("sendKey", { length: 64 }).notNull(),
  channel: varchar("channel", { length: 8 }).notNull(), // sms|email
  // Kept short and coarse for support ("did the 4pm text go out?"), never the full body.
  recipient: varchar("recipient", { length: 200 }),
  providerId: varchar("providerId", { length: 128 }), // the provider's own id, once it answers
  status: varchar("status", { length: 16 }).notNull().default("claimed"), // claimed|sent|failed
  /** The person whose yes sent it (New feature 83). Null: sent by the crew on a schedule. */
  userId: integer("userId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  // THE GUARANTEE. Two attempts at the same send cannot both insert.
  sendKeyUq: uniqueIndex("sentMessages_sendKey_uq").on(t.sendKey),
  bizIdx: index("sentMessages_business_idx").on(t.businessId),
}));

export type SentMessage = typeof sentMessages.$inferSelect;
export type InsertSentMessage = typeof sentMessages.$inferInsert;

/**
 * What actually happened on one chat turn.
 *
 * There was no record. The router logged a line to the console, which tools fired, how
 * long, how many tokens, and that line was gone on the next restart. So "it answered
 * that wrong yesterday" had no answer: no way to see which tools it chose, what arguments
 * it passed, what came back, or whether it fell back to the retired lane.
 *
 * That gap is why an entire class of failure survived for weeks. Every multi-round tool
 * loop was dying on its second round and silently falling back, and it read as "the model
 * declined to answer" because nothing durable disagreed.
 *
 * Kept deliberately cheap: one row per turn, steps as JSON, results truncated. This is a
 * diagnostic record, not a second copy of the conversation.
 */
/**
 * Every change made to a record from chat, with what it was before.
 *
 * The one writer (server/records/change.ts) logs here before the reply is written, so
 * "undo that" is a lookup, not a reconstruction. A yellow or red change waits here as
 * `held` until the owner says yes; `cancelled` if they say no; `undone` once reversed.
 */
export const recordChanges = pgTable("recordChanges", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The conversation the change was asked for in; null is the one every account has
   *  today. A held change is only answered, and "undo that" only reaches, in its own. */
  threadId: integer("threadId"),
  kind: varchar("kind", { length: 40 }).notNull(),
  recordId: integer("recordId").notNull(),
  op: varchar("op", { length: 40 }).notNull(),
  patch: jsonb("patch"),
  before: jsonb("before"),
  after: jsonb("after"),
  reason: text("reason"),
  /** The owner's sentence that asked for it. */
  said: text("said"),
  /** applied | held | cancelled | undone */
  status: varchar("status", { length: 12 }).default("applied").notNull(),
  idempotencyKey: varchar("idempotencyKey", { length: 64 }),
  /** When this change reverses another, which one. */
  undoesId: integer("undoesId"),
  /** The person who asked for the change (New feature 83). Null: the crew, or before. */
  userId: integer("userId"),
  /** Who made it: owner, claude or crew (tracker 21-25, 1ck 3; _core/actorScope.ts). Null on lines from before: no actor is said. */
  actor: varchar("actor", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  appliedAt: ts("appliedAt"),
  undoneAt: ts("undoneAt"),
}, (t) => ({
  bizIdx: index("recordChanges_business_idx").on(t.businessId, t.createdAt),
}));
export type RecordChange = typeof recordChanges.$inferSelect;

export const chatTraces = pgTable("chatTraces", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /**
   * Who the turn was for (chatTrace.ts TRACE_CALLERS): owner, autopilot, scheduled, inbound or background (G3.14c). Only
   * the owner's own turns' loaded tools are carried into his next turn. None on a row written before the column.
   */
  caller: varchar("caller", { length: 16 }),
  /** The owner's sentence, so a trace is findable by what was asked. */
  message: text("message").notNull(),
  /** The login that sent the sentence (New feature 83). */
  userId: integer("userId"),
  /** "tools" | "spoke" | "defer" | "fallback", how the turn resolved. */
  outcome: varchar("outcome", { length: 16 }).notNull(),
  /** Per-step: tool, args, the first part of the result, ms, whether the record moved. */
  steps: jsonb("steps"),
  /** Named so a bad turn can be traced to a specific model, not to "the AI". */
  model: varchar("model", { length: 64 }),
  ms: integer("ms"),
  promptTokens: integer("promptTokens"),
  completionTokens: integer("completionTokens"),
  cachedTokens: integer("cachedTokens"),
  /** Why it deferred or fell back, in the router's own words. */
  reason: text("reason"),
  /**
   * The owner said this turn was wrong. THE point of the table: a flagged turn is a real
   * case with a real transcript, which is what a regression set should be made of -
   * rather than cases somebody wrote by reading the code, which is how 140 green tests
   * coexisted with not being able to ask two questions in a row.
   */
  flaggedAt: ts("flaggedAt"),
  flagNote: text("flagNote"),
  /**
   * What the router knew while deciding, kept so a wrong turn can be read without a
   * console. `shortlist` the tools the model was shown; `resolved` the records a name
   * resolved to; `verdicts` what each check decided. `rewrite` and `diff` arrive with
   * Phases C and B; null until then.
   */
  rewrite: jsonb("rewrite"),
  shortlist: jsonb("shortlist"),
  resolved: jsonb("resolved"),
  diff: jsonb("diff"),
  verdicts: jsonb("verdicts"),
  /** The chat turn's run id: the same id on its model calls' aiUsage rows, so a turn's cost joins to it (Phase 4). */
  turnId: varchar("turnId", { length: 64 }),
  /** What the turn's model calls cost, in millionths of a dollar (list price, from the vendor's own counts). */
  costMicros: integer("costMicros"),
  // TOOL DISCOVERY (Phase 4, chatRouter.ts TurnDiscovery): names and counts only, no argument value.
  /** Claude's tool searches in the turn, and how many of them loaded nothing. */
  searchCalls: integer("searchCalls"),
  searchesEmpty: integer("searchesEmpty"),
  /** The tool names the searches loaded, and the catalog families they are in (lists of names, as shortlist). */
  toolsLoaded: jsonb("toolsLoaded"),
  familiesSearched: jsonb("familiesSearched"),
  /** Estimated tokens (four characters a token) of the forms and catalog sent up front, and of the forms loaded. */
  upFrontSchemaTokens: integer("upFrontSchemaTokens"),
  loadedSchemaTokens: integer("loadedSchemaTokens"),
  /** Calls refused before running for their arguments, and calls to a tool not offered. */
  argRefusals: integer("argRefusals"),
  unknownToolCalls: integer("unknownToolCalls"),
  /** The record facts the reply stated that no tool result of the turn nor his message held (0208, BUILD-1031 rule 7): measured, never read to decide. */
  unreadFacts: text("unreadFacts").array(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizIdx: index("chatTraces_business_idx").on(t.businessId),
  flaggedIdx: index("chatTraces_flagged_idx").on(t.businessId, t.flaggedAt),
}));

export type ChatTrace = typeof chatTraces.$inferSelect;
export type InsertChatTrace = typeof chatTraces.$inferInsert;

// ── Asked for: what the product could not do, in the owner's words ────────────────
//
// The owner's rule for the product: when we cannot do something, say so plainly, log it,
// and let customers vote on what gets built. The saying existed (chatRouter's capability
// gap reply); the log was a console line. This is the log. One row per business per
// topic; the same topic across businesses is what "12 others asked for this too" counts.
// Nothing here is shown to anyone but the business that asked, and the roadmap itself
// is never shown: an account sees its own asks and a count, not what else is coming.
export const capabilityGaps = pgTable("capabilityGaps", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The ask, in a normalised phrase from the judge, so the same ask matches across accounts. */
  topic: varchar("topic", { length: 200 }).notNull(),
  /** Exactly what the owner said, the first time. */
  asked: text("asked").notNull(),
  /** What ran instead, for whoever builds it. */
  ran: text("ran"),
  timesAsked: integer("timesAsked").default(1).notNull(),
  votes: integer("votes").default(0).notNull(),
  /** open | planned | built */
  status: varchar("status", { length: 16 }).default("open").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  bizIdx: index("capabilityGaps_business_idx").on(t.businessId),
  topicIdx: index("capabilityGaps_topic_idx").on(t.topic),
}));
export type CapabilityGap = typeof capabilityGaps.$inferSelect;

/**
 * OUR PUBLISHED FEATURE LIST, in a table of its own (migration 0015, Improvement 44). It has no
 * business: every account reads it, only our team writes it. It used to be rows of
 * `capabilityGaps` under a reserved business id 0, which no row-level wall can describe. An
 * account's vote on an item stays its own row in `capabilityGaps`, matched by `topic`.
 * server/capabilityGaps.ts reads this table when the database has it and the old rows when not.
 */
export const publishedFeatures = pgTable("publishedFeatures", {
  id: serial("id").primaryKey(),
  topic: varchar("topic", { length: 200 }).notNull(),
  /** Our own title, as every account sees it. */
  title: text("title").notNull(),
  /** Our one line under it. */
  line: text("line"),
  /** planned | built (open = taken off the list) */
  status: varchar("status", { length: 16 }).default("planned").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  topicUq: uniqueIndex("publishedFeatures_topic_uq").on(t.topic),
}));
export type PublishedFeature = typeof publishedFeatures.$inferSelect;

/**
 * What every model call cost, by account and feature (server/_core/usage.ts).
 *
 * PLAN-cost-per-account.md: the per-account numbers were modelled, because nothing
 * recorded images, GEO audits or the receptionist. One row per call makes them a query.
 * `businessId` is null for calls outside any account (the scheduler, a script).
 * Cost is list price in millionths of a dollar: an estimate, not the invoice.
 */
export const aiUsage = pgTable("aiUsage", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId"),
  feature: varchar("feature", { length: 48 }).notNull(),
  model: varchar("model", { length: 96 }).notNull(),
  promptTokens: integer("promptTokens").default(0).notNull(),
  cachedTokens: integer("cachedTokens").default(0).notNull(),
  completionTokens: integer("completionTokens").default(0).notNull(),
  images: integer("images").default(0).notNull(),
  costMicros: integer("costMicros").default(0).notNull(),
  /** How long the call took, in milliseconds; null on a row kept before this was recorded. */
  ms: integer("ms"),
  /** The chat turn this call ran inside (its run id, as on chatTraces.turnId); null outside a chat turn (Phase 4). */
  turnId: varchar("turnId", { length: 64 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizTimeIdx: index("aiUsage_business_time_idx").on(t.businessId, t.createdAt),
  turnIdx: index("aiUsage_turn_idx").on(t.turnId),
  featureIdx: index("aiUsage_feature_idx").on(t.feature, t.createdAt),
}));
export type AiUsage = typeof aiUsage.$inferSelect;

/**
 * WHAT ONE MODEL CALL WAS SENT AND GAVE BACK, PART BY PART (the owner's order, 10-21: "trace exactly what is sent to Claude on
 * every model round"; migration 0082). One row a call inside a chat turn: its round in the turn, the request split into its
 * parts (characters: system text, the tools sent up front, the tools carried from his last turns, the conversation before this
 * turn, this turn's own messages and its tool results), what Claude read from the stored prompt and wrote to it (by its five-minute
 * and its hour mark), what it wrote back (thinking, words, a tool's input), its time and the tools it called. The two prints are
 * of the parts meant to be the same turn after turn (the tools up to their hour mark, the system text up to its own): when a
 * turn's first round reads nothing from the store, the print that differs from the turn before names the part that changed.
 */
export const chatRounds = pgTable("chatRounds", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId"),
  turnId: varchar("turnId", { length: 64 }),
  round: integer("round").notNull(),
  model: varchar("model", { length: 96 }).notNull(),
  purpose: varchar("purpose", { length: 64 }),
  ms: integer("ms").notNull(),
  firstWordMs: integer("firstWordMs"),
  systemChars: integer("systemChars").notNull(),
  toolsUpFrontChars: integer("toolsUpFrontChars").notNull(),
  toolsCarriedChars: integer("toolsCarriedChars").notNull(),
  toolsDeferredChars: integer("toolsDeferredChars").notNull(),
  toolsUpFront: integer("toolsUpFront").notNull(),
  toolsCarried: text("toolsCarried").array(),
  historyChars: integer("historyChars").notNull(),
  historyMessages: integer("historyMessages").notNull(),
  turnChars: integer("turnChars").notNull(),
  toolResultChars: integer("toolResultChars").notNull(),
  toolResults: integer("toolResults").notNull(),
  inputTokens: integer("inputTokens").notNull(),
  cacheReadTokens: integer("cacheReadTokens").notNull(),
  cacheWrite5mTokens: integer("cacheWrite5mTokens").notNull(),
  cacheWrite1hTokens: integer("cacheWrite1hTokens").notNull(),
  outputTokens: integer("outputTokens").notNull(),
  thinkingChars: integer("thinkingChars").notNull(),
  textChars: integer("textChars").notNull(),
  toolInputChars: integer("toolInputChars").notNull(),
  toolsCalled: text("toolsCalled").array(),
  stopReason: varchar("stopReason", { length: 32 }),
  toolsHeadPrint: varchar("toolsHeadPrint", { length: 16 }),
  systemHeadPrint: varchar("systemHeadPrint", { length: 16 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  turnIdx: index("chatRounds_turn_idx").on(t.turnId, t.round),
  bizTimeIdx: index("chatRounds_business_time_idx").on(t.businessId, t.createdAt),
}));
export type ChatRound = typeof chatRounds.$inferSelect;

/**
 * WHO MAY USE THIS ACCOUNT FROM ANOTHER ASSISTANT (New feature 87): one row each time he allows
 * ChatGPT, Claude or Gemini in, through Cram's own sign-in. Every access carries its row's id,
 * so ending the row (revokedAt) stops that app at once. Read only from outside, in this version.
 */
export const mcpGrants = pgTable("mcpGrants", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  userId: integer("userId").notNull(),
  /** What the app called itself when it registered: "Claude", "ChatGPT". */
  clientName: varchar("clientName", { length: 120 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  lastUsedAt: ts("lastUsedAt"),
  revokedAt: ts("revokedAt"),
}, (t) => ({
  bizIdx: index("mcpGrants_business_idx").on(t.businessId),
}));
export type McpGrant = typeof mcpGrants.$inferSelect;

/**
 * AN ASSISTANT'S APP REGISTRATION (New feature 87): what ChatGPT, Claude or Gemini registered with
 * our sign-in (its return addresses, its name, a secret when it has one), as the MCP library's
 * registration handler made it. Read back by the library on every sign-in and token request.
 */
export const mcpClients = pgTable("mcpClients", {
  clientId: varchar("clientId", { length: 64 }).primaryKey(),
  info: jsonb("info").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
});


// ─── Facts on things (the owner's design, 10-16, migration 0037) ──────────────────────────────────────────────
// Any fact a person states, kept as a labelled value on the thing it belongs to: a listing, a building, a space, a
// person, a company, a deal, a lease, a repair, or any record of any trade. The thing and the label are the model's
// (the label in his own words); the value is typed. Never deleted: a newer fact on the same label sits beside the
// older one, and only the newer is current (rule 5). Knows nothing of any trade (server/facts.ts).
export const facts = pgTable("facts", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The kind of record it is on, as the tool that kept it names its own record ("deal", "property", "customer"). */
  thingType: varchar("thingType", { length: 32 }).notNull(),
  thingId: integer("thingId").notNull(),
  /** In his own words, as the model passed it ("suite size"). */
  label: varchar("label", { length: 200 }).notNull(),
  /** number | money | date | text | yes_no: what the value is, as the model typed it. */
  valueKind: varchar("valueKind", { length: 8 }).notNull(),
  /** The value as it is said back: always set. */
  valueText: text("valueText").notNull(),
  valueNumber: doublePrecision("valueNumber"),
  valueMoney: doublePrecision("valueMoney"),
  /** YYYY-MM-DD. */
  valueDate: varchar("valueDate", { length: 10 }),
  valueYes: boolean("valueYes"),
  unit: varchar("unit", { length: 40 }),
  /** The person signed in when it was said (null for the crew), and their name then. */
  saidByUserId: integer("saidByUserId"),
  saidBy: varchar("saidBy", { length: 160 }),
  /** A file of his it was read from, by id, when it came from one. */
  fromFileId: integer("fromFileId"),
  saidAt: ts("saidAt").defaultNow().notNull(),
  /** The chat turn it came from (its run id). */
  turnId: varchar("turnId", { length: 64 }),
  current: boolean("current").default(true).notNull(),
  /** The newer fact on the same label that took its place. */
  replacedBy: integer("replacedBy"),
}, (t) => ({
  thingIdx: index("facts_business_thing_idx").on(t.businessId, t.thingType, t.thingId, t.current),
}));
export type FactRow = typeof facts.$inferSelect;

/**
 * A REPAIR, AS TYPED (repairStore.ts): one row per repair, keyed to the task that carries it on
 * his list. Every value is what the tool that logged or changed it was passed: the tenant's text
 * read by Claude (tenantOps.ts), log_repair, update_repair, a unit turn, a repeat job. A repair is
 * found by this row, never by its task's title; the task's description is the readable log only.
 */
export const repairs = pgTable("repairs", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  propertyId: integer("propertyId"),
  /** The building's address as it was on file when the repair was logged. */
  propertyLabel: varchar("propertyLabel", { length: 512 }).notNull(),
  unit: varchar("unit", { length: 80 }),
  /** The tenancy it is for, and the tenant's name then; null on a repair that is nobody's or came by text. */
  tenancyId: integer("tenancyId"),
  tenantName: varchar("tenantName", { length: 255 }),
  /** The number that texted it in, or the tenant's number on file when it was logged. */
  fromPhone: varchar("fromPhone", { length: 40 }),
  /** How it came in: tenant_text | repeat_job | call | email | in_person | text | voicemail | other | building | turn. */
  via: varchar("via", { length: 20 }),
  /** When it was reported, as Claude typed it ("this morning"); null when not said. */
  reportedWhen: varchar("reportedWhen", { length: 60 }),
  /** The trade given for it (RepairCategory); null when none was given. */
  trade: varchar("trade", { length: 64 }),
  /** emergency | routine. */
  urgency: varchar("urgency", { length: 10 }),
  /** What the repair is, in a few words: as logged, or as last corrected. */
  issue: varchar("issue", { length: 200 }).notNull(),
  /** The tenant's (or his) own words for it, whole. */
  tenantWords: text("tenantWords"),
  /** The owner's last correction of what it is (update_repair issue); null when none was made. */
  correctedIssue: varchar("correctedIssue", { length: 200 }),
  /** The vendor page's private address for this job (/j/<slug>, vendorJob.ts); a new vendor gets a new one. Null: no page made. */
  vendorSlug: varchar("vendorSlug", { length: 80 }),
  // ── G3.3 (10-17): every repair fact that lived as JSON on its task's `instructions`, in its own typed column ──
  /** Who has it: the vendor's contact, and the name it had when it was given. */
  vendorContactId: integer("vendorContactId"),
  vendorName: varchar("vendorName", { length: 160 }),
  /** The day it is scheduled for. */
  scheduledFor: date("scheduledFor"),
  /** How exact scheduledFor is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  scheduledForPrecision: varchar("scheduledForPrecision", { length: 8 }),
  /** The vendor's quote, in dollars; whether it has his yes; when it was recorded and approved. */
  quoteAmount: numeric("quoteAmount", { precision: 14, scale: 2, mode: "number" }),
  quoteApproved: boolean("quoteApproved"),
  quoteAt: ts("quoteAt"),
  quoteApprovedAt: ts("quoteApprovedAt"),
  /** The building's owner, when the quote is over the owner's own limit: who, their limit then, their answer, when and how it came, their note. */
  quoteOwnerContactId: integer("quoteOwnerContactId"),
  quoteOwnerName: varchar("quoteOwnerName", { length: 160 }),
  quoteOwnerLimit: numeric("quoteOwnerLimit", { precision: 14, scale: 2, mode: "number" }),
  quoteOwnerStatus: varchar("quoteOwnerStatus", { length: 10 }),
  quoteOwnerAt: ts("quoteOwnerAt"),
  quoteOwnerBy: varchar("quoteOwnerBy", { length: 10 }),
  quoteOwnerNote: varchar("quoteOwnerNote", { length: 500 }),
  /** What it cost, in dollars, and when that was recorded; paid, the day and the moment it was recorded paid; whether the tenants bear it (NNN); the invoice file. */
  costAmount: numeric("costAmount", { precision: 14, scale: 2, mode: "number" }),
  costAt: ts("costAt"),
  costPaid: boolean("costPaid"),
  costPaidOn: date("costPaidOn"),
  /** How exact costPaidOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  costPaidOnPrecision: varchar("costPaidOnPrecision", { length: 8 }),
  costPaidAt: ts("costPaidAt"),
  costNnn: boolean("costNnn"),
  invoiceFileId: integer("invoiceFileId"),
  /** The photos, by their file ids, as one JSON list. Moved to repairFiles (role photo; migration 0051); never written or read. */
  photoFileIds: jsonb("photoFileIds"),
  /** An amount approved with no quote, and when; the owner's answer on the repair itself (no quote waiting on them), and when; the day it must be done by. */
  budgetAmount: numeric("budgetAmount", { precision: 14, scale: 2, mode: "number" }),
  budgetAt: ts("budgetAt"),
  ownerApproval: varchar("ownerApproval", { length: 10 }),
  ownerApprovalAt: ts("ownerApprovalAt"),
  finishBy: date("finishBy"),
  /** How exact finishBy is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  finishByPrecision: varchar("finishByPrecision", { length: 8 }),
  /** When each message to the tenant was drafted (held): received, scheduled (and the day it was drafted for), done. */
  toldReceivedAt: ts("toldReceivedAt"),
  toldScheduledAt: ts("toldScheduledAt"),
  toldScheduledFor: date("toldScheduledFor"),
  /** How exact toldScheduledFor is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  toldScheduledForPrecision: varchar("toldScheduledForPrecision", { length: 8 }),
  toldDoneAt: ts("toldDoneAt"),
  /** The vendor's page: when it was made, the vendor it is for, what the vendor did there, the files added there, and an earlier vendor's files it does not show. */
  vendorPageAt: ts("vendorPageAt"),
  vendorPageForId: integer("vendorPageForId"),
  /** Moved (migration 0051): what the vendor did is repairVendorEvents; the page's files and hidden files are repairFiles. Never written or read. */
  vendorEvents: jsonb("vendorEvents"),
  vendorPageFileIds: jsonb("vendorPageFileIds"),
  vendorPageHiddenFileIds: jsonb("vendorPageHiddenFileIds"),
  /** The repair's version: every write through its store raises it, so a write made on what was read before another is refused (three writers: chat, the vendor's page, the owner's page). */
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("repairs_task_uq").on(t.taskId),
  vendorSlugUq: uniqueIndex("repairs_vendor_slug_uq").on(t.vendorSlug),
  businessIdx: index("repairs_business_idx").on(t.businessId),
}));
export type RepairRow = typeof repairs.$inferSelect;

/**
 * A REPAIR'S FILES, ONE ROW EACH (step 6, 10-19; rule 14; migration 0051): its photos, the files added through the vendor's
 * page, and an earlier vendor's files the page does not show, each a file of the business (businessDocuments.id, a real
 * foreign key) in its place in its list. Were three JSON lists on the repair. Written only by repairStore.ts saveRepair, in
 * the repair's own write; a file a later write no longer lists is marked (`removedAt`), never deleted (rule 5).
 * Contract: entities/repair.ts REPAIR_FILE.
 */
export const repairFiles = pgTable("repairFiles", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The repair, repairs.id (a real foreign key). */
  repairId: integer("repairId").notNull(),
  /** photo | vendor_page (added through the vendor's page) | vendor_page_hidden (an earlier vendor's, not shown). */
  role: varchar("role", { length: 20 }).notNull(),
  /** Its place in the repair's list of that role, from 0. */
  position: integer("position").notNull(),
  /** The file, businessDocuments.id (a real foreign key). */
  fileId: integer("fileId").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  repairRolePosUq: uniqueIndex("repair_files_repair_role_position_uq").on(t.repairId, t.role, t.position),
  businessIdx: index("repair_files_business_idx").on(t.businessId),
}));

/**
 * WHAT THE VENDOR DID ON THEIR PAGE, ONE ROW EACH (step 6, 10-19; migration 0051): when, what (VENDOR_EVENT_KINDS) and their
 * own note, oldest first. Was the JSON list repairs.vendorEvents. Written only by repairStore.ts saveRepair; an event a later
 * write no longer lists is marked (`removedAt`), never deleted. Contract: entities/repair.ts REPAIR_VENDOR_EVENT.
 */
export const repairVendorEvents = pgTable("repairVendorEvents", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The repair, repairs.id (a real foreign key). */
  repairId: integer("repairId").notNull(),
  position: integer("position").notNull(),
  /** When the vendor did it. */
  at: ts("at").notNull(),
  /** on_my_way | done | note | photo | invoice */
  what: varchar("what", { length: 16 }).notNull(),
  /** The vendor's own note, as they typed it (quoted, read by no model). */
  note: text("note"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  repairPosUq: uniqueIndex("repair_vendor_events_repair_position_uq").on(t.repairId, t.position),
  businessIdx: index("repair_vendor_events_business_idx").on(t.businessId),
}));

/**
 * A VACANCY BEING LEASED, AS TYPED (G3.5 R2, 10-17; leasingStore.ts, contracts entities/leasing.ts): one row per vacancy,
 * keyed to the task that carries it on his list (recordKind leasing; its title stays the task's, and the task is done
 * while someone on it is signed). Its prospects, their notes and their showings are rows of their own below. Before G3.5
 * every value lived as JSON on the task (`tasks.record` -> "leasing"); that JSON is no longer read or written.
 */
export const leasingRecords = pgTable("leasingRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  propertyId: integer("propertyId").notNull(),
  /** The building's address as it was on file when the vacancy was opened. */
  propertyLabel: varchar("propertyLabel", { length: 512 }).notNull(),
  /** The suite as he said it; null: the building, no suite said. */
  unit: varchar("unit", { length: 80 }),
  /** Every write through its store raises it: a write made on what was read before another is refused. */
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("leasing_records_business_task_uq").on(t.businessId, t.taskId),
  propertyIdx: index("leasing_records_business_property_idx").on(t.businessId, t.propertyId),
}));

/** ONE PROSPECT ON A VACANCY (G3.5 R2): who enquired, where they stand, the next step, and why lost; never deleted. */
export const leasingProspects = pgTable("leasingProspects", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  leasingRecordId: integer("leasingRecordId").notNull(),
  /** The prospect's number on the vacancy ("prospect 2"), as he reads it. */
  position: integer("position").notNull(),
  name: text("name").notNull(),
  company: text("company"),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 40 }),
  need: text("need"),
  source: text("source"),
  /** The web enquiry they came from, by its id. */
  leadId: integer("leadId"),
  /** new | contacted | touring | applied | negotiating | signed | lost. */
  stage: varchar("stage", { length: 12 }).notNull(),
  nextStep: text("nextStep"),
  nextStepOn: date("nextStepOn"),
  /** How exact nextStepOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  nextStepOnPrecision: varchar("nextStepOnPrecision", { length: 8 }),
  addedOn: date("addedOn").notNull(),
  /** How exact addedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  addedOnPrecision: varchar("addedOnPrecision", { length: 8 }),
  lastTouchOn: date("lastTouchOn").notNull(),
  /** How exact lastTouchOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  lastTouchOnPrecision: varchar("lastTouchOnPrecision", { length: 8 }),
  lostWhy: text("lostWhy"),
  /** Written onto the vacancy by a listing deal's signing (the company never enquired there). */
  bySigning: boolean("bySigning"),
  /** The listing deal whose signing marked them signed; and the one whose signing fell through. */
  signedDealId: integer("signedDealId"),
  fellThroughDealId: integer("fellThroughDealId"),
  /** Marked lost because another prospect signed: who signed (their row), and where this one stood before. */
  releasedBySignerId: integer("releasedBySignerId"),
  releasedStage: varchar("releasedStage", { length: 12 }),
  releasedLostWhy: text("releasedLostWhy"),
  releasedNextStep: text("releasedNextStep"),
  releasedNextStepOn: date("releasedNextStepOn"),
  /** How exact releasedNextStepOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  releasedNextStepOnPrecision: varchar("releasedNextStepOnPrecision", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  positionUq: uniqueIndex("leasing_prospects_record_position_uq").on(t.leasingRecordId, t.position),
  businessIdx: index("leasing_prospects_business_idx").on(t.businessId, t.leasingRecordId),
}));

/** A NOTE ON A PROSPECT (G3.5 R2): the day and his words, in order; added, never changed or deleted. */
export const leasingProspectNotes = pgTable("leasingProspectNotes", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  prospectId: integer("prospectId").notNull(),
  position: integer("position").notNull(),
  on: date("on").notNull(),
  /** How exact on is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  onPrecision: varchar("onPrecision", { length: 8 }),
  text: text("text").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  positionUq: uniqueIndex("leasing_prospect_notes_position_uq").on(t.prospectId, t.position),
  businessIdx: index("leasing_prospect_notes_business_idx").on(t.businessId, t.prospectId),
}));

/** A SHOWING OF THE VACANCY TO A PROSPECT (G3.5 R2): when, how long, where it stands; never deleted (cancelled is a status). */
export const leasingShowings = pgTable("leasingShowings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  prospectId: integer("prospectId").notNull(),
  /** The showing's number for the prospect ("showing 2"). */
  position: integer("position").notNull(),
  at: ts("at").notNull(),
  minutes: integer("minutes").notNull(),
  /** booked | done | cancelled | no_show. */
  status: varchar("status", { length: 10 }).notNull(),
  access: text("access"),
  feedback: text("feedback"),
  /** Its entry on the calendar; the task holding its confirmation; the day it was cancelled because another signed. */
  appointmentId: integer("appointmentId"),
  holdTaskId: integer("holdTaskId"),
  releasedOn: date("releasedOn"),
  /** How exact releasedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  releasedOnPrecision: varchar("releasedOnPrecision", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  positionUq: uniqueIndex("leasing_showings_position_uq").on(t.prospectId, t.position),
  businessIdx: index("leasing_showings_business_idx").on(t.businessId, t.prospectId),
}));

/**
 * A LEAD, AS TYPED (G3.5 R1, 10-17; leadStore.ts, contract entities/lead.ts): one row per lead, keyed to the task that
 * carries it on his list (recordKind lead; its title and its open or done status stay the task's). Every fact of the lead
 * that lived as JSON on the task (tasks.record -> lead) is a typed column here; its steps, its notes and its agreement's
 * terms are rows of their own. Nothing is deleted (rule 5): a list item taken off is marked removedAt.
 */
export const leadRecords = pgTable("leadRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  dealId: integer("dealId").notNull(),
  /** The person, as he named them; null when he named only a business. */
  client: varchar("client", { length: 255 }),
  contactId: integer("contactId"),
  company: varchar("company", { length: 255 }),
  /** The company's own contact, by its id (RC1, 0133): linked when the lead opens; the company's name is read through it. */
  companyContactId: integer("companyContactId"),
  /** tenant_rep | buyer_rep | listing_lease | listing_sale | management (the deal's kind when it opened). */
  kind: varchar("kind", { length: 20 }).notNull(),
  need: text("need"),
  /** referral | relationship | sign | inbound | prospecting | repeat. */
  source: varchar("source", { length: 20 }),
  referrerName: varchar("referrerName", { length: 255 }),
  referrerContactId: integer("referrerContactId"),
  /** new | first_call | meeting | proposal | signed | lost. */
  step: varchar("step", { length: 20 }).notNull(),
  openedOn: date("openedOn").notNull(),
  /** How exact openedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  openedOnPrecision: varchar("openedOnPrecision", { length: 8 }),
  lastTouchOn: date("lastTouchOn").notNull(),
  /** How exact lastTouchOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  lastTouchOnPrecision: varchar("lastTouchOnPrecision", { length: 8 }),
  nextStep: text("nextStep"),
  nextStepOn: date("nextStepOn"),
  /** How exact nextStepOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  nextStepOnPrecision: varchar("nextStepOnPrecision", { length: 8 }),
  /** HH:MM on his wall clock, on nextStepOn. */
  nextStepAt: varchar("nextStepAt", { length: 5 }),
  lostWhy: text("lostWhy"),
  /** His representation or listing agreement: its title as filed, the day it was filed, its own start and end days. */
  agreementTitle: varchar("agreementTitle", { length: 512 }),
  agreementFiledOn: date("agreementFiledOn"),
  /** How exact agreementFiledOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  agreementFiledOnPrecision: varchar("agreementFiledOnPrecision", { length: 8 }),
  agreementStartsOn: date("agreementStartsOn"),
  /** How exact agreementStartsOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  agreementStartsOnPrecision: varchar("agreementStartsOnPrecision", { length: 8 }),
  agreementEndsOn: date("agreementEndsOn"),
  /** How exact agreementEndsOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  agreementEndsOnPrecision: varchar("agreementEndsOnPrecision", { length: 8 }),
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("lead_records_task_uq").on(t.businessId, t.taskId),
  dealIdx: index("lead_records_business_deal_idx").on(t.businessId, t.dealId),
  companyIdx: index("lead_records_business_company_idx").on(t.businessId, t.companyContactId),
}));

/** A LEAD'S STEP, DATED (leadRecords' list): in the order it was taken. */
export const leadSteps = pgTable("leadSteps", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  leadId: integer("leadId").notNull(),
  position: integer("position").notNull(),
  step: varchar("step", { length: 20 }).notNull(),
  stepOn: date("stepOn").notNull(),
  /** How exact stepOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  stepOnPrecision: varchar("stepOnPrecision", { length: 8 }),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  leadIdx: index("lead_steps_business_lead_idx").on(t.businessId, t.leadId),
}));

/** A NOTE ON A LEAD, IN HIS WORDS, DATED (leadRecords' list). */
export const leadNotes = pgTable("leadNotes", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  leadId: integer("leadId").notNull(),
  position: integer("position").notNull(),
  noteOn: date("noteOn").notNull(),
  /** How exact noteOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  noteOnPrecision: varchar("noteOnPrecision", { length: 8 }),
  text: text("text").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  leadIdx: index("lead_notes_business_lead_idx").on(t.businessId, t.leadId),
}));

/**
 * ONE TERM OF A LEAD'S AGREEMENT, AS HE SAID IT (leadRecords' list): the term's key (commissions, term) and the value said,
 * which fill his own agreement form. The agreement's own terms, never the deal's negotiated rounds (dealTerms).
 */
export const leadTerms = pgTable("leadTerms", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  leadId: integer("leadId").notNull(),
  position: integer("position").notNull(),
  term: varchar("term", { length: 120 }).notNull(),
  value: text("value").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  leadIdx: index("lead_terms_business_lead_idx").on(t.businessId, t.leadId),
}));

/**
 * A CLIENT'S FOLLOW-UP AFTER THE CLOSE, AS TYPED (G3.5 R1, 10-17; followUp.ts, contract entities/followUpRecord.ts): one
 * row per plan, keyed to the task that carries it on his list (recordKind followUp). `lease` is the client's lease as read
 * by lease_terms (the same record a tenancy keeps in tenancies.terms: each term with the lease's own words and page, the
 * day it was read, the amendments and the unsigned ones proposed).
 */
export const followUpRecords = pgTable("followUpRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  dealId: integer("dealId").notNull(),
  dealTitle: varchar("dealTitle", { length: 512 }).notNull(),
  client: varchar("client", { length: 512 }).notNull(),
  contactId: integer("contactId"),
  place: varchar("place", { length: 512 }).notNull(),
  /** Days between check-ins; null: no check-ins. */
  everyDays: integer("everyDays"),
  nextCheckIn: date("nextCheckIn"),
  /** How exact nextCheckIn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  nextCheckInPrecision: varchar("nextCheckInPrecision", { length: 8 }),
  reviewOn: date("reviewOn"),
  /** How exact reviewOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  reviewOnPrecision: varchar("reviewOnPrecision", { length: 8 }),
  reviewOpened: boolean("reviewOpened"),
  referralOn: date("referralOn"),
  /** How exact referralOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  referralOnPrecision: varchar("referralOnPrecision", { length: 8 }),
  referralOpened: boolean("referralOpened"),
  /** The client's lease as read, as one JSON value. Moved to leaseRecords / leaseRecordTerms (followUpId; migration 0059); never written or read. */
  lease: jsonb("lease"),
  version: integer("version").default(0).notNull(),
  /** When it was ended (op stop; 0113, #120): out of the follow-ups listed, kept. */
  endedAt: ts("endedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("follow_up_records_task_uq").on(t.businessId, t.taskId),
  dealIdx: index("follow_up_records_business_deal_idx").on(t.businessId, t.dealId),
}));

/**
 * WHAT HE AND HIS OWN CLIENT SAID ON A DEAL, KEPT APART (G3.5 R1, 10-17; clientTalk.ts, contract
 * entities/clientTalkRecord.ts): one row per deal keyed to its task (recordKind clientTalk), its entries and each entry's
 * terms rows of their own.
 */
export const clientTalkRecords = pgTable("clientTalkRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  dealId: integer("dealId").notNull(),
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("client_talk_records_task_uq").on(t.businessId, t.taskId),
  dealIdx: index("client_talk_records_business_deal_idx").on(t.businessId, t.dealId),
}));

/** ONE EXCHANGE BETWEEN HIM AND HIS CLIENT (clientTalkRecords' list): what passed, in his words, and when it was kept. */
export const clientTalkEntries = pgTable("clientTalkEntries", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  clientTalkId: integer("clientTalkId").notNull(),
  position: integer("position").notNull(),
  said: text("said").notNull(),
  keptAt: ts("keptAt").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  talkIdx: index("client_talk_entries_business_talk_idx").on(t.businessId, t.clientTalkId),
}));

/** A TERM AN EXCHANGE WAS ABOUT (clientTalkEntries' list): the term's key and the value said. */
export const clientTalkTerms = pgTable("clientTalkTerms", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  entryId: integer("entryId").notNull(),
  position: integer("position").notNull(),
  term: varchar("term", { length: 120 }).notNull(),
  value: text("value").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  entryIdx: index("client_talk_terms_business_entry_idx").on(t.businessId, t.entryId),
}));

/**
 * A CLOSING, TYPED (G3.5 R3, 10-17): from agreed terms to keys on one deal. Its task is its place on his list (title,
 * status); the closing's own facts are here: the deal, its title then, lease or sale, and the day he ended it with steps
 * still to do and why. Its steps are rows of closingSteps, each step's files rows of closingStepFiles. Lived as JSON on the
 * task (`tasks.record` -> "closing") until G3.5; copied once by drizzle/pending/g3-5-closing-copy.ts.
 */
export const closingRecords = pgTable("closingRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  dealId: integer("dealId").notNull(),
  dealTitle: varchar("dealTitle", { length: 512 }).notNull(),
  /** lease | sale */
  kind: varchar("kind", { length: 8 }).notNull(),
  endedOn: date("endedOn"),
  /** How exact endedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  endedOnPrecision: varchar("endedOnPrecision", { length: 8 }),
  endedWhy: text("endedWhy"),
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("closing_records_business_task_uq").on(t.businessId, t.taskId),
  dealIdx: index("closing_records_business_deal_idx").on(t.businessId, t.dealId),
}));

/** One step of a closing, in its order: done (and the day), due, who it waits on, his notes. Dropped: marked, never deleted. */
export const closingSteps = pgTable("closingSteps", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  closingId: integer("closingId").notNull(),
  position: integer("position").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  done: boolean("done").default(false).notNull(),
  doneOn: date("doneOn"),
  /** How exact doneOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  doneOnPrecision: varchar("doneOnPrecision", { length: 8 }),
  dueOn: date("dueOn"),
  /** How exact dueOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  dueOnPrecision: varchar("dueOnPrecision", { length: 8 }),
  waitsOn: varchar("waitsOn", { length: 32 }),
  who: varchar("who", { length: 160 }),
  /** Who it waits on, by their contact's id (RC1, 0134): linked when he names them; their name is read through it. */
  whoContactId: integer("whoContactId"),
  note: text("note"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  closingIdx: index("closing_steps_business_closing_idx").on(t.businessId, t.closingId, t.position),
  whoIdx: index("closing_steps_business_who_idx").on(t.businessId, t.whoContactId),
}));

/** One of his uploads filed against a closing step (the title report against "title report received"). */
export const closingStepFiles = pgTable("closingStepFiles", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  stepId: integer("stepId").notNull(),
  position: integer("position").notNull(),
  fileId: integer("fileId").notNull(),
  fileName: varchar("fileName", { length: 512 }).notNull(),
  receivedOn: date("receivedOn").notNull(),
  /** How exact receivedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  receivedOnPrecision: varchar("receivedOnPrecision", { length: 8 }),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  stepIdx: index("closing_step_files_business_step_idx").on(t.businessId, t.stepId),
}));

/**
 * WHAT MOVED BETWEEN THE PEOPLE ON A DEAL, TYPED (G3.5 R3): one record per deal, its task the row on his list (open while
 * anything is owed). Its items are rows of exchangeItems. Lived as JSON on the task (`tasks.record` -> "exchange").
 */
export const exchangeRecords = pgTable("exchangeRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  dealId: integer("dealId").notNull(),
  dealTitle: varchar("dealTitle", { length: 512 }).notNull(),
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("exchange_records_business_task_uq").on(t.businessId, t.taskId),
  dealIdx: index("exchange_records_business_deal_idx").on(t.businessId, t.dealId),
}));

/** One thing that moved: sent, owed (by them or by him), come back, or discussed; `position` is its item number. */
export const exchangeItems = pgTable("exchangeItems", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  exchangeId: integer("exchangeId").notNull(),
  position: integer("position").notNull(),
  who: varchar("who", { length: 160 }).notNull(),
  role: varchar("role", { length: 30 }).notNull(),
  contactId: integer("contactId"),
  sent: text("sent"),
  owes: text("owes"),
  /** them | me */
  owedBy: varchar("owedBy", { length: 8 }),
  onDay: date("onDay").notNull(),
  /** How exact onDay is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  onDayPrecision: varchar("onDayPrecision", { length: 8 }),
  dueOn: date("dueOn"),
  /** How exact dueOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  dueOnPrecision: varchar("dueOnPrecision", { length: 8 }),
  writtenAt: ts("writtenAt"),
  backOn: date("backOn"),
  /** How exact backOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  backOnPrecision: varchar("backOnPrecision", { length: 8 }),
  backAt: ts("backAt"),
  back: text("back"),
  /** landlord | tenant | buyer | seller */
  forSide: varchar("forSide", { length: 12 }),
  discussed: text("discussed"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  exchangeIdx: index("exchange_items_business_exchange_idx").on(t.businessId, t.exchangeId, t.position),
}));

/**
 * WHO SIGNED, AND WHO ACCEPTED BY HIS WORD ONLY, TYPED (G3.5 R3): one record per deal; its blocks (read off a signed copy)
 * and his words of acceptance are rows of signatureBlocks and signatureWords. A newer read of a side replaces the older:
 * the older is marked removed, never deleted. Lived as JSON on the task (`tasks.record` -> "signatures").
 */
export const signatureRecords = pgTable("signatureRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  dealId: integer("dealId").notNull(),
  dealTitle: varchar("dealTitle", { length: 512 }).notNull(),
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("signature_records_business_task_uq").on(t.businessId, t.taskId),
  dealIdx: index("signature_records_business_deal_idx").on(t.businessId, t.dealId),
}));

export const signatureBlocks = pgTable("signatureBlocks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  signaturesId: integer("signaturesId").notNull(),
  position: integer("position").notNull(),
  party: text("party").notNull(),
  signerName: text("signerName"),
  signed: boolean("signed").notNull(),
  /** The date beside the signature, as the file writes it (read off the file, never worked out). */
  dateWritten: text("dateWritten"),
  quote: text("quote"),
  fileName: varchar("fileName", { length: 512 }).notNull(),
  scanned: boolean("scanned"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  recordIdx: index("signature_blocks_business_record_idx").on(t.businessId, t.signaturesId),
}));

export const signatureWords = pgTable("signatureWords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  signaturesId: integer("signaturesId").notNull(),
  position: integer("position").notNull(),
  party: text("party").notNull(),
  acceptedOn: date("acceptedOn").notNull(),
  /** How exact acceptedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  acceptedOnPrecision: varchar("acceptedOnPrecision", { length: 8 }),
  /** The day he said so, when he gave the day of acceptance himself. */
  toldOn: date("toldOn"),
  /** How exact toldOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  toldOnPrecision: varchar("toldOnPrecision", { length: 8 }),
  said: text("said").notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  recordIdx: index("signature_words_business_record_idx").on(t.businessId, t.signaturesId),
}));

/**
 * WHAT TO CARRY INTO THE LEASE, AS THE OLD "Lease carry" ROWS KEPT IT (G3.5 R3): read only. The negotiation history keeps
 * the list now; these hold the rows kept before that, copied once from `tasks.record` -> "carry", and are read when a
 * deal has no history page.
 */
export const carryRecords = pgTable("carryRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  dealId: integer("dealId").notNull(),
  dealTitle: varchar("dealTitle", { length: 512 }).notNull(),
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("carry_records_business_task_uq").on(t.businessId, t.taskId),
  dealIdx: index("carry_records_business_deal_idx").on(t.businessId, t.dealId),
}));

export const carryItems = pgTable("carryItems", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  carryId: integer("carryId").notNull(),
  position: integer("position").notNull(),
  item: text("item").notNull(),
  /** records | notes | said */
  source: varchar("source", { length: 8 }).notNull(),
  notice: boolean("notice"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  carryIdx: index("carry_items_business_carry_idx").on(t.businessId, t.carryId, t.position),
}));

/**
 * A MOVE-IN OR A UNIT TURN, AS TYPED (G3.5 R4, 10-17; moveInStore.ts, contract entities/moveIn.ts): one row per checklist,
 * keyed to the task that carries it on his list (recordKind moveIn or unitTurn; its title and status stay the task's).
 * Before G3.5 every value here lived as JSON on the task (`tasks.record` -> "moveIn"); that JSON is no longer read or written.
 */
export const moveInRecords = pgTable("moveInRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  /** True on a unit turn (the unit between one tenant and the next, or a move-out); false on a move-in. */
  turn: boolean("turn").default(false).notNull(),
  /** Who is moving in, or (on a turn) who is leaving, as it was on file; null on a turn with nobody on it. */
  tenant: varchar("tenant", { length: 255 }),
  tenancyId: integer("tenancyId"),
  propertyId: integer("propertyId"),
  /** The building's address as it was on file when the checklist was opened. */
  propertyLabel: varchar("propertyLabel", { length: 512 }).notNull(),
  unit: varchar("unit", { length: 80 }),
  /** The move-in day, or (on a turn) the day the unit must be ready by. */
  moveInOn: date("moveInOn"),
  /** How exact moveInOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  moveInOnPrecision: varchar("moveInOnPrecision", { length: 8 }),
  /** On a move-out: the day the notice came, and the day they are out. */
  noticeOn: date("noticeOn"),
  /** How exact noticeOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  noticeOnPrecision: varchar("noticeOnPrecision", { length: 8 }),
  moveOutOn: date("moveOutOn"),
  /** How exact moveOutOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  moveOutOnPrecision: varchar("moveOutOnPrecision", { length: 8 }),
  /** The deposit accounting, as he said it: held (dollars), no deposit at all, the day it goes back by, what has gone back (dollars), and a return-by day set aside when he said there was no deposit. */
  depositHeld: numeric("depositHeld", { precision: 14, scale: 2, mode: "number" }),
  depositNone: boolean("depositNone"),
  depositReturnBy: date("depositReturnBy"),
  /** How exact depositReturnBy is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  depositReturnByPrecision: varchar("depositReturnByPrecision", { length: 8 }),
  depositReturned: numeric("depositReturned", { precision: 14, scale: 2, mode: "number" }),
  depositReturnByBefore: date("depositReturnByBefore"),
  /** How exact depositReturnByBefore is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  depositReturnByBeforePrecision: varchar("depositReturnByBeforePrecision", { length: 8 }),
  /** The lease fell through before it started: the day this move-in was closed for that. */
  fellThroughOn: date("fellThroughOn"),
  /** How exact fellThroughOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  fellThroughOnPrecision: varchar("fellThroughOnPrecision", { length: 8 }),
  /** On a turn: whose lease its "next tenant confirmed" was ticked for, and their name then. */
  nextForTenancyId: integer("nextForTenancyId"),
  nextForTenant: varchar("nextForTenant", { length: 255 }),
  /** Every write through its store raises it: a write made on what was read before another is refused. */
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("moveInRecords_task_uq").on(t.businessId, t.taskId),
  businessIdx: index("moveInRecords_business_idx").on(t.businessId),
}));

/** One item of a move-in's or a turn's checklist, in its order; an item dropped is marked removedAt, never deleted (rule 5). */
export const moveInItems = pgTable("moveInItems", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  moveInId: integer("moveInId").notNull(),
  position: integer("position").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  done: boolean("done").default(false).notNull(),
  doneOn: date("doneOn"),
  /** How exact doneOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  doneOnPrecision: varchar("doneOnPrecision", { length: 8 }),
  note: text("note"),
  /** The repair this item became, on a unit turn (the repair's task id). */
  repairId: integer("repairId"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  moveInIdx: index("moveInItems_moveIn_idx").on(t.businessId, t.moveInId),
}));

/** One deduction from a turn's deposit: the dollars kept and why; one taken off is marked removedAt, never deleted (rule 5). */
export const moveInDeductions = pgTable("moveInDeductions", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  moveInId: integer("moveInId").notNull(),
  position: integer("position").notNull(),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  why: varchar("why", { length: 120 }).notNull(),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  moveInIdx: index("moveInDeductions_moveIn_idx").on(t.businessId, t.moveInId),
}));

/**
 * A LISTING'S LIST OF WHAT TO COLLECT FROM THE OWNER, TYPED (G3.5 R5, 10-17; listingIntake.ts, entities/intake.ts). One
 * row per list, keyed to the task that carries it on his list (its title and status stay the task's: closed is done).
 * The deal it is for, the building, its name as it is said, whether it is a sale, and, when a signing closed it, which
 * deal, the day and how the space went. Its items are rows of `intakeItems`. Until G3.5 it lived as JSON on the task
 * (`tasks.record.intake`); the copy moves it once (drizzle/pending/g3-5-intake-copy.ts).
 */
export const intakeRecords = pgTable("intakeRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  dealId: integer("dealId").notNull(),
  propertyId: integer("propertyId"),
  /** The building's address with this deal's suite, as every sentence about the list names it. */
  label: varchar("label", { length: 512 }).notNull(),
  sale: boolean("sale").notNull(),
  /** Closed by a signing on the listing: the deal signed, the day, leased | sold. Null while no signing closed it. */
  closedByDealId: integer("closedByDealId"),
  closedOn: date("closedOn"),
  /** How exact closedOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  closedOnPrecision: varchar("closedOnPrecision", { length: 8 }),
  closedHow: varchar("closedHow", { length: 10 }),
  /** Every write through its store raises it: a write made on what was read before another is refused. */
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("intake_records_business_task_uq").on(t.businessId, t.taskId),
  dealIdx: index("intake_records_business_deal_idx").on(t.businessId, t.dealId),
}));
export type IntakeRecordRow = typeof intakeRecords.$inferSelect;

/**
 * ONE ITEM ON A LISTING'S LIST (G3.5 R5): its name as the list shows it, in its place, whether it is in, the day it came
 * in, the file that answered it and his note. Never deleted (rule 5): an item dropped from the list is marked removedAt.
 */
export const intakeItems = pgTable("intakeItems", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  intakeId: integer("intakeId").notNull(),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  have: boolean("have").default(false).notNull(),
  haveOn: date("haveOn"),
  /** How exact haveOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  haveOnPrecision: varchar("haveOnPrecision", { length: 8 }),
  documentId: integer("documentId"),
  fileName: text("fileName"),
  note: text("note"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  intakeIdx: index("intake_items_business_intake_idx").on(t.businessId, t.intakeId),
}));
export type IntakeItemRow = typeof intakeItems.$inferSelect;

/**
 * A JOB THAT COMES ROUND ON A SCHEDULE, TYPED (G3.5 R5; repairFlow.ts repeat_job, entities/repeatJob.ts): the job in his
 * words, the building, the trade, how often (in days, or in calendar months on an anchor day) and the next day it opens
 * as a repair. Keyed to its task on his list (closing that task ends it). Until G3.5 it lived as JSON on the task
 * (`tasks.record.repeat`).
 */
export const repeatJobRecords = pgTable("repeatJobRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  what: text("what").notNull(),
  propertyId: integer("propertyId").notNull(),
  /** The building's address as it was on file when the job was set up. */
  propertyLabel: varchar("propertyLabel", { length: 512 }).notNull(),
  /** plumbing | electrical | hvac | locksmith | pest | roofing | handyman; null when none was given. */
  trade: varchar("trade", { length: 64 }),
  /** How often in days (with months: months x 30, kept for rows read by older code). */
  everyDays: integer("everyDays").notNull(),
  /** How often in calendar months, and the day of the month it falls on; null for a job in days. */
  everyMonths: integer("everyMonths"),
  anchorDay: integer("anchorDay"),
  /** The next day it opens as a repair. */
  nextOn: date("nextOn").notNull(),
  /** How exact nextOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  nextOnPrecision: varchar("nextOnPrecision", { length: 8 }),
  /** Raised by every write: the hourly tick claims a due job by it, so it never opens twice. */
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  taskUq: uniqueIndex("repeat_job_records_business_task_uq").on(t.businessId, t.taskId),
  nextIdx: index("repeat_job_records_next_idx").on(t.nextOn),
}));
export type RepeatJobRecordRow = typeof repeatJobRecords.$inferSelect;

/**
 * THE BROKER'S OWN COMMISSION AND SPLIT ON A DEAL, AS HE SAID IT (G3.5 R5; ourCommission.ts, entities/ourCommission.ts).
 * Private: no letter, packet, lease check or list of tasks reads it. One row per deal: his words and when he said them.
 * The figures are kept in his words only (no typed percent or split yet). Until G3.5 every deal's lived in one JSON map on
 * a private task (`tasks.record.ourCommission`).
 */
export const ourCommissionRecords = pgTable("ourCommissionRecords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  dealId: integer("dealId").notNull(),
  said: text("said").notNull(),
  saidAt: ts("saidAt").notNull(),
  version: integer("version").default(0).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  dealUq: uniqueIndex("our_commission_records_business_deal_uq").on(t.businessId, t.dealId),
}));
export type OurCommissionRecordRow = typeof ourCommissionRecords.$inferSelect;

/**
 * TRIPLE-NET FIGURES, TYPED (g5-rent, 10-16). record_nnn's charges, shares and what each tenant paid, one row each, as
 * Claude typed them; before this they were written as sentences in the notes table and read back by pattern. Nothing
 * is deleted: a figure said again marks the one it replaces (current false, replacedBy the new row's id).
 *   kind "estimate": category, amount = dollars a month, period = the year.
 *   kind "actual":   category, amount = the year's bill, period = the year.
 *   kind "share":    unit and/or label (the tenant), amount = the percent of the building; period null.
 *   kind "paid":     unit and/or label (the tenant), amount = what they paid toward the year, period = the year.
 * `unit` is the tenant's unit as written (never a unit of measure); `label` the tenant's name as typed.
 */
export const nnnEntries = pgTable("nnnEntries", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  propertyId: integer("propertyId").notNull(),
  /** The tenancy, when Claude passed its #id with a share or a payment. */
  tenancyId: integer("tenancyId"),
  /** The year it is for, four digits ("2026"); null on a share, which holds for every year. */
  period: varchar("period", { length: 16 }),
  /** estimate | actual | share | paid */
  kind: varchar("kind", { length: 12 }).notNull(),
  /** The expense in his words (estimate and actual). */
  category: varchar("category", { length: 60 }),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  unit: varchar("unit", { length: 80 }),
  label: varchar("label", { length: 200 }),
  current: boolean("current").default(true).notNull(),
  replacedBy: integer("replacedBy"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  propIdx: index("nnn_entries_business_property_idx").on(t.businessId, t.propertyId, t.kind, t.current),
}));
export type NnnEntry = typeof nnnEntries.$inferSelect;

/**
 * A CLIENT'S SEARCH, TYPED (10-16, drizzle/pending/g4-requirements.sql). What one client needs, as Claude read it and
 * passed it to read_requirement: each say's typed criteria in order, each need's class, his own words kept as words.
 * Until now a search was a note whose body carried "Criteria, as heard:" and "Needs, as heard:" lines that code wrote
 * and parsed back, tied to its client by its label. Now the client is a contact by id, the deal it is for by id, and a
 * search is chosen by its id. Never deleted (rule 5): archived by status. Server: verticals/realestate/scoreWork.ts.
 */
export const searches = pgTable("searches", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The record's version: every write through its store raises it, so a write made on what was read before another is refused (store.ts expectVersion; 0239). */
  version: integer("version").default(0).notNull(),
  /** What the search is called: the client Claude named, else the use Claude heard, else its own criteria. */
  label: varchar("label", { length: 200 }).notNull(),
  /** The client's contact (customers.id, a real foreign key, migration 0076), when one is on file for them. */
  clientContactId: integer("clientContactId").references((): AnyPgColumn => customers.id),
  /** The deal these needs are for (deals.id, a real foreign key, migration 0076). */
  dealId: integer("dealId").references((): AnyPgColumn => deals.id),
  /** OLD JSON, read and written by nothing: each say now lives in searchSays (0046; not null dropped there). Kept until the owner's yes to drop it. */
  criteria: jsonb("criteria"),
  /** OLD JSON, read and written by nothing: each need's class now lives in searchNeedClasses (0046; not null dropped there). Kept until the owner's yes to drop it. */
  needs: jsonb("needs"),
  /** His own words, every say, kept as words for display; never read for a value. */
  said: text("said").notNull(),
  /** His words, one per say, in the order of the says (D18, 0091): for display, never read for a value. Was one text with an
   *  "[amended]" mark between the says; said keeps the first say's words. */
  saidSays: text("saidSays").array(),
  /** active | archived. */
  status: varchar("status", { length: 16 }).default("active").notNull(),
  /** The person it is given to (a login), and the person who described the client. */
  assignedTo: integer("assignedTo"),
  createdBy: integer("createdBy"),
  /** The old notes row it was copied from, once (drizzle/pending/g4-requirements-copy.ts). */
  fromNoteId: integer("fromNoteId"),
  /**
   * Document, not a fact: the criteria exactly as first stored, kept once, verbatim, when the g9c copy moved "downtown X"
   * towns to typed downtown lists; an audit copy that no code reads or writes (0046 left it as it is).
   */
  criteriaAsFirstStored: jsonb("criteriaAsFirstStored"),
  // THE REQUIREMENT AS IT STANDS, TYPED (G3.11, 10-17; drizzle/pending/g3-11-searches.sql): each value of the says' reading
  // in its own column, written with the says in the same write by the search's store (entities/search.ts). Null: not said.
  /** The least and the most square feet the client will take. */
  sizeMinSf: numeric("sizeMinSf", { precision: 14, scale: 2, mode: "number" }),
  sizeMaxSf: numeric("sizeMaxSf", { precision: 14, scale: 2, mode: "number" }),
  /** The most rent per square foot: value, unit (per_sf_month), basis (nnn, gross...). */
  rentValue: numeric("rentValue", { precision: 14, scale: 4, mode: "number" }),
  rentUnit: varchar("rentUnit", { length: 16 }),
  rentBasis: varchar("rentBasis", { length: 64 }),
  /** The most a month: value, unit (per_month), basis. */
  budgetValue: numeric("budgetValue", { precision: 14, scale: 2, mode: "number" }),
  budgetUnit: varchar("budgetUnit", { length: 16 }),
  budgetBasis: varchar("budgetBasis", { length: 64 }),
  /** A buyer's most for a purchase: value, unit (total). */
  priceValue: numeric("priceValue", { precision: 16, scale: 2, mode: "number" }),
  priceUnit: varchar("priceUnit", { length: 16 }),
  /** A buyer's least for a purchase, dollars. */
  priceMin: numeric("priceMin", { precision: 16, scale: 2, mode: "number" }),
  /** OLD JSON, read by nothing: now kindKeys (0046). */
  kinds: jsonb("kinds"),
  /** OLD JSON, read by nothing: now towns (0046). */
  areas: jsonb("areas"),
  /** The day they must be in by, YYYY-MM-DD. */
  moveInBy: date("moveInBy"),
  /** How exact moveInBy was said, typed (L65, 0172): day | month | season | quarter | year; the day is the period's first. None: a day. */
  moveInByPrecision: varchar("moveInByPrecision", { length: 8 }),
  /** The day he said it (L65, 0172). */
  moveInBySaidOn: date("moveInBySaidOn"),
  /** How exact moveInBySaidOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  moveInBySaidOnPrecision: varchar("moveInBySaidOnPrecision", { length: 8 }),
  /** His words for it, as he said them ("by spring"), typed by Claude (0182); none: not kept. */
  moveInBySaid: text("moveInBySaid"),
  /** True while it is a period still to be made a day (0182); none on a row from before. */
  moveInByConfirm: boolean("moveInByConfirm"),
  /** The least clear height (feet), dock doors and parking spaces. */
  clearHeightFt: numeric("clearHeightFt", { precision: 8, scale: 2, mode: "number" }),
  dockDoors: integer("dockDoors"),
  parkingSpaces: integer("parkingSpaces"),
  // Each need's other parts, typed (G3.11 rule 14): how it was said, how far a must gives (percent), what is preferred, its
  // class; the place rules, what is not wanted, the uses, the named needs; what was said and not used.
  sizeAbout: boolean("sizeAbout"),
  sizeTolerancePct: numeric("sizeTolerancePct", { precision: 6, scale: 2, mode: "number" }),
  sizeClass: varchar("sizeClass", { length: 12 }),
  rentFloorValue: numeric("rentFloorValue", { precision: 14, scale: 4, mode: "number" }),
  rentFloorUnit: varchar("rentFloorUnit", { length: 16 }),
  rentAround: boolean("rentAround"),
  rentStretch: boolean("rentStretch"),
  rentTolerancePct: numeric("rentTolerancePct", { precision: 6, scale: 2, mode: "number" }),
  rentClass: varchar("rentClass", { length: 12 }),
  budgetAllIn: boolean("budgetAllIn"),
  budgetAround: boolean("budgetAround"),
  budgetStretch: boolean("budgetStretch"),
  budgetTolerancePct: numeric("budgetTolerancePct", { precision: 6, scale: 2, mode: "number" }),
  budgetClass: varchar("budgetClass", { length: 12 }),
  priceStretchTo: numeric("priceStretchTo", { precision: 16, scale: 2, mode: "number" }),
  priceClass: varchar("priceClass", { length: 12 }),
  clearHeightPreferFt: numeric("clearHeightPreferFt", { precision: 8, scale: 2, mode: "number" }),
  clearHeightClass: varchar("clearHeightClass", { length: 12 }),
  dockDoorsPrefer: integer("dockDoorsPrefer"),
  dockDoorsClass: varchar("dockDoorsClass", { length: 12 }),
  parkingPrefer: integer("parkingPrefer"),
  parkingClass: varchar("parkingClass", { length: 12 }),
  areasBetween: boolean("areasBetween"),
  /** OLD JSON, read by nothing: now downtownTowns (0046). */
  downtownAreas: jsonb("downtownAreas"),
  areasClass: varchar("areasClass", { length: 12 }),
  moveInClass: varchar("moveInClass", { length: 12 }),
  // OLD JSON, read by nothing (0046): otherKinds is now otherKindWords, uses useWords, exclusions notWanted, notUsed
  // figuresNotUsed, conflicts figuresInConflict; placeRules each a searchPlaceRules row, features each a searchFeatureNeeds row.
  otherKinds: jsonb("otherKinds"),
  uses: jsonb("uses"),
  exclusions: jsonb("exclusions"),
  placeRules: jsonb("placeRules"),
  features: jsonb("features"),
  notUsed: jsonb("notUsed"),
  conflicts: jsonb("conflicts"),
  unreadWords: text("unreadWords"),
  // THE LISTS OF THE REQUIREMENT AS IT STANDS, EACH A TYPED LIST (0046, 10-19; rule 14), written with the other columns of
  // the requirement by the search's store. Null: not said.
  /** The kinds of space it is for, each from the one list of space types (vocabularies.ts SPACE_TYPES). */
  kindKeys: text("kindKeys").array(),
  /** The towns the client will take, each by its name, as said. */
  towns: text("towns").array(),
  /** The towns said as downtown, each one of the towns. */
  downtownTowns: text("downtownTowns").array(),
  /** The kinds of space of his exports chosen to rank that are off the one list, as passed. */
  otherKindWords: text("otherKindWords").array(),
  /** Every use the client has, as said. */
  useWords: text("useWords").array(),
  /** What the client does not want, as said. */
  notWanted: text("notWanted").array(),
  /** Figures passed that were not in his words, as said back. */
  figuresNotUsed: text("figuresNotUsed").array(),
  /** Two figures for one need, as said back; neither used. */
  figuresInConflict: text("figuresInConflict").array(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  /** Written, switched to or archived: the newest is the one in hand. */
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  bizIdx: index("searches_business_status_idx").on(t.businessId, t.status),
  fromNoteUq: uniqueIndex("searches_from_note_uq").on(t.fromNoteId),
}));
export type SearchRow = typeof searches.$inferSelect;

/**
 * ONE SAY ON A CLIENT'S SEARCH, TYPED (0046, 10-19; rule 14): Claude's typed reading of one thing he said about what the
 * client needs, in the order said (`position`), each part in its own column. Until 0046 the says were one JSON list on
 * the search (searches.criteria). `typed` false: a say kept before Claude's reading was kept (its words only, read by
 * nothing). The requirement as it stands (the searches columns) is worked out from these in the same write. Never
 * deleted (rule 5): a say put back by an undo is marked `removedAt`. Written by its store only (entities/searchParts.ts).
 */
export const searchSays = pgTable("searchSays", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  searchId: integer("searchId").notNull(),
  position: integer("position").notNull(),
  typed: boolean("typed").notNull(),
  /** Whose needs these are, the client Claude typed, as typed. */
  client: text("client"),
  /** Filed with no client's name. */
  unnamed: boolean("unnamed"),
  sizeMinSf: doublePrecision("sizeMinSf"),
  sizeMaxSf: doublePrecision("sizeMaxSf"),
  sizeApprox: boolean("sizeApprox"),
  /** On a say converted from an old search before 10-05: the floor gives by a tenth. */
  sizeGives: boolean("sizeGives"),
  /** The band said on the size, in percent (0189, Stable 1.0 item 2): a must gives by it. */
  sizeTolerancePct: numeric("sizeTolerancePct", { precision: 5, scale: 2, mode: "number" }),
  /** The most rent, dollars per SF per month; its lower end; the lease structure it was said against (requirement.ts STRUCTURE_CHOICE's names). */
  rentMax: doublePrecision("rentMax"),
  rentFrom: doublePrecision("rentFrom"),
  rentStructure: varchar("rentStructure", { length: 64 }),
  rentApprox: boolean("rentApprox"),
  rentAround: boolean("rentAround"),
  /** The band said on the rent, in percent (0189, Stable 1.0 item 2): a must gives by it. */
  rentTolerancePct: numeric("rentTolerancePct", { precision: 5, scale: 2, mode: "number" }),
  /** The most a month, dollars. */
  budgetMax: doublePrecision("budgetMax"),
  budgetAllIn: boolean("budgetAllIn"),
  budgetStructure: varchar("budgetStructure", { length: 64 }),
  budgetApprox: boolean("budgetApprox"),
  budgetAround: boolean("budgetAround"),
  /** A buyer's least and most, and how far the most can stretch, dollars. */
  priceMin: doublePrecision("priceMin"),
  priceMax: doublePrecision("priceMax"),
  priceStretch: doublePrecision("priceStretch"),
  /** The money said can stretch. */
  stretch: boolean("stretch"),
  towns: text("towns").array(),
  downtown: text("downtown").array(),
  between: boolean("between"),
  uses: text("uses").array(),
  kinds: text("kinds").array(),
  /** The needs with a count or a height said, in the order said: clearHeightFt, dockDoors, parkingSpaces. */
  counted: text("counted").array(),
  clearHeightFt: doublePrecision("clearHeightFt"),
  clearHeightPreferFt: doublePrecision("clearHeightPreferFt"),
  dockDoors: doublePrecision("dockDoors"),
  dockDoorsPrefer: doublePrecision("dockDoorsPrefer"),
  parkingSpaces: doublePrecision("parkingSpaces"),
  parkingPrefer: doublePrecision("parkingPrefer"),
  moveIn: date("moveIn"),
  /** How exact moveIn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  moveInPrecision: varchar("moveInPrecision", { length: 8 }),
  /** Who made this say (0224, plan 11-03 2.3b): "him" in a chat, "repair" a storage repair; null: not known (printed as his). */
  madeBy: varchar("madeBy", { length: 8 }),
  /** What the client does not want, as said. */
  notWanted: text("notWanted").array(),
  /** Needs (by name) and exclusions taken away. */
  drops: text("drops").array(),
  /** Figures passed that are not in his words. */
  leftOut: text("leftOut").array(),
  /** A contradiction on a say converted from an old search, as read back then. */
  unsettled: text("unsettled").array(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  /** The chat this say was made in (chatThreads.id; 0112, #118): none for one made before it, or outside a chat. */
  threadId: integer("threadId"),
  removedAt: ts("removedAt"),
}, (t) => ({
  searchPosUq: uniqueIndex("search_says_search_position_uq").on(t.searchId, t.position),
}));

/** A PLACE RULE SAID IN ONE SAY (0046): "not south of San Carlos", "within 5 miles of San Mateo"; `at` is an address's point, found by code. */
export const searchSayPlaceRules = pgTable("searchSayPlaceRules", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  sayId: integer("sayId").notNull(),
  position: integer("position").notNull(),
  /** not_south_of | not_north_of | not_east_of | not_west_of | within. */
  rule: varchar("rule", { length: 16 }).notNull(),
  of: text("of").notNull(),
  miles: doublePrecision("miles"),
  atLat: doublePrecision("atLat"),
  atLon: doublePrecision("atLon"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({
  sayPosUq: uniqueIndex("search_say_place_rules_say_position_uq").on(t.sayId, t.position),
}));

/** A NAMED NEED SAID IN ONE SAY (0046): its key, its name as said, the stored counts it is the sum of, the least. */
export const searchSayFeatures = pgTable("searchSayFeatures", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  sayId: integer("sayId").notNull(),
  position: integer("position").notNull(),
  key: varchar("key", { length: 160 }).notNull(),
  label: text("label").notNull(),
  /** dock doors | grade doors | parking (requirement.ts SUMMABLE's names). */
  countedFrom: text("countedFrom").array(),
  atLeast: doublePrecision("atLeast"),
  /**
   * A NEED TIED TO A FIELD OF HIS LISTINGS (0069): the field it is checked on (a listing column's name, or a field on file by
   * its key), how it is checked (match | at_least | at_most | within_days | present), and the value, in the column of its type.
   */
  field: varchar("field", { length: 160 }),
  test: varchar("test", { length: 16 }),
  valueNumber: doublePrecision("valueNumber"),
  valueText: text("valueText"),
  valueBool: boolean("valueBool"),
  /** The day the need is checked against (test lease_through, 0211). */
  valueDate: date("valueDate"),
  /** How exact that day is as said: day or month (0215; none is a day). */
  valueDatePrecision: varchar("valueDatePrecision", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({
  sayPosUq: uniqueIndex("search_say_features_say_position_uq").on(t.sayId, t.position),
}));

/** EACH NEED'S CLASS ON A CLIENT'S SEARCH (0046): the need's code (sizeSf, location, feature:grade-door...) and its class, a later say winning. */
export const searchNeedClasses = pgTable("searchNeedClasses", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  searchId: integer("searchId").notNull(),
  position: integer("position").notNull(),
  need: varchar("need", { length: 200 }).notNull(),
  /** must | preference | flexible | unknown. */
  class: varchar("class", { length: 12 }).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({
  searchPosUq: uniqueIndex("search_need_classes_search_position_uq").on(t.searchId, t.position),
}));

/** A PLACE RULE OF THE REQUIREMENT AS IT STANDS (0046): worked out from the says in the same write. */
export const searchPlaceRules = pgTable("searchPlaceRules", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  searchId: integer("searchId").notNull(),
  position: integer("position").notNull(),
  rule: varchar("rule", { length: 16 }).notNull(),
  of: text("of").notNull(),
  miles: doublePrecision("miles"),
  atLat: doublePrecision("atLat"),
  atLon: doublePrecision("atLon"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({
  searchPosUq: uniqueIndex("search_place_rules_search_position_uq").on(t.searchId, t.position),
}));

/** A NAMED NEED OF THE REQUIREMENT AS IT STANDS (0046): worked out from the says in the same write, with its class. */
export const searchFeatureNeeds = pgTable("searchFeatureNeeds", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  searchId: integer("searchId").notNull(),
  position: integer("position").notNull(),
  key: varchar("key", { length: 160 }).notNull(),
  label: text("label").notNull(),
  countedFrom: text("countedFrom").array(),
  atLeast: doublePrecision("atLeast"),
  /**
   * A NEED TIED TO A FIELD OF HIS LISTINGS (0069): the field it is checked on (a listing column's name, or a field on file by
   * its key), how it is checked (match | at_least | at_most | within_days | present), and the value, in the column of its type.
   */
  field: varchar("field", { length: 160 }),
  test: varchar("test", { length: 16 }),
  valueNumber: doublePrecision("valueNumber"),
  valueText: text("valueText"),
  valueBool: boolean("valueBool"),
  /** The day the need is checked against (test lease_through, 0211). */
  valueDate: date("valueDate"),
  /** How exact that day is as said: day or month (0215; none is a day). */
  valueDatePrecision: varchar("valueDatePrecision", { length: 8 }),
  /** must | preference | flexible | unknown. */
  class: varchar("class", { length: 12 }).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({
  searchPosUq: uniqueIndex("search_feature_needs_search_position_uq").on(t.searchId, t.position),
}));

/**
 * THE RANKING KEPT FOR A CLIENT'S SEARCH (G3.11, 10-17; drizzle/pending/g3-11-searches.sql): the newest ranking of one
 * search, one row per search, so "what changed since you ranked them" is read from the record. Until now it was a notes row
 * whose body was our own JSON. What was shown is kept as shown (the rows' words); the figures are the count read. Written by
 * its store only (verticals/realestate/rankingKept.ts). Never deleted (rule 5): a newer ranking is written over it, logged.
 */
export const searchRankings = pgTable("searchRankings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The client search it ranks (searches.id). */
  searchId: integer("searchId").notNull(),
  /** When it was ranked. */
  rankedAt: ts("rankedAt").notNull(),
  /** The export or exports it was ranked from, as the reply named them. */
  files: text("files").notNull(),
  /** How many listings were read. */
  evaluated: integer("evaluated").notNull(),
  /** OLD JSON, read and written by nothing (0047, not null dropped there): now needsSaid. */
  needs: jsonb("needs"),
  /** OLD JSON, read by nothing (0047): now rulesSaid. */
  rules: jsonb("rules"),
  /** OLD JSON, read and written by nothing (0047, not null dropped there): each row shown is now a searchRankingRows row. */
  shown: jsonb("shown"),
  /** OLD JSON, read and written by nothing (0047, not null dropped there): now fitAddresses. */
  fit: jsonb("fit"),
  // TYPED (0047, 10-19; rule 14), written by its store only.
  /** The needs as they were read back then, each as said back. */
  needsSaid: text("needsSaid").array(),
  /** The place rules, things ruled out and kinds of space, as said back; null on a ranking kept before these were. */
  rulesSaid: text("rulesSaid").array(),
  /** Every listing that fit, in order, by its address. */
  fitAddresses: text("fitAddresses").array(),
  /** THE REPORTS IT WAS RANKED FROM (0198, build-1031 W5): the uploads Claude ranked from, by id, each row's figures that report's own
   *  reading of the space; and the day the newest of them is as of. Null on a ranking kept before 0198 (its source not known). */
  fromDocumentIds: integer("fromDocumentIds").array(),
  sourceAsOf: date("sourceAsOf"),
  /** How exact sourceAsOf is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  sourceAsOfPrecision: varchar("sourceAsOfPrecision", { length: 8 }),
  /** A newer ranking of the same search replaced it, and which (0125, the desk's F7/06): kept as its own rows, marked, never written over. */
  supersededAt: ts("supersededAt"),
  supersededById: integer("supersededById"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  /** One CURRENT ranking per search (0125); the earlier ones stand beside it, superseded. */
  searchUq: uniqueIndex("search_rankings_business_search_current_uq").on(t.businessId, t.searchId).where(sql`"supersededAt" IS NULL`),
}));
export type SearchRankingRow = typeof searchRankings.$inferSelect;

/**
 * ONE ROW SHOWN IN A KEPT RANKING (0047, 10-19): its place in the order shown (`position`), the listing's address, how it
 * was shown and its facts as shown (words: what he saw). Written over by the next ranking of the same search, position by
 * position; a row past the new ones is marked `removedAt`, never deleted (rule 5). Written by its store only (rankingKept.ts).
 */
export const searchRankingRows = pgTable("searchRankingRows", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  rankingId: integer("rankingId").notNull(),
  position: integer("position").notNull(),
  /** The listing on the market the row is, listings.id, a real foreign key (migration 0077). Null: a row kept before it, or a place shown from no listing on file. */
  listingId: integer("listingId").references((): AnyPgColumn => listings.id),
  address: text("address").notNull(),
  /** How it was shown and its facts as shown; null: shown with none. */
  label: text("label"),
  facts: text("facts"),
  /** The space shown here is no longer available (L52, 0127): leased or not_available, and the day; the row kept as shown. */
  goneAs: varchar("goneAs", { length: 16 }),
  goneOn: date("goneOn"),
  /** How exact goneOn is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  goneOnPrecision: varchar("goneOnPrecision", { length: 8 }),
  /** The client's reaction to the listing as shown here (0185): like or pass, their words quoted, when, and how it came (chat: his words; page: their tap). */
  reaction: varchar("reaction", { length: 8 }),
  reactionNote: text("reactionNote"),
  reactedAt: ts("reactedAt"),
  reactionVia: varchar("reactionVia", { length: 8 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({
  rankingPosUq: uniqueIndex("search_ranking_rows_ranking_position_uq").on(t.rankingId, t.position),
}));

/**
 * A MESSAGE HELD FOR THE OWNER'S YES (g10b-heldsends, 10-17): one row per draft, keyed to the task it is shown on.
 * Before this the draft lived as a `held: [json]` line in the task's description and its fate as `sent: [ids]` and
 * `superseded: [ids]` lines read back by pattern; a merge, an edit or a body with a blank line could lose or double
 * it. The description stays a human log only; nothing reads it. A yes reads this row by its draft id and marks it.
 * Never deleted (rule 5): a row is marked sent, superseded or withdrawn.
 */
export const heldSends = pgTable("heldSends", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The task it is shown on. A merge moves it to the task that stays. */
  taskId: integer("taskId").notNull(),
  /** The draft's own id (HeldDraft.id), unique: a yes names it. */
  draftId: varchar("draftId", { length: 128 }).notNull(),
  /** The drafts held together in one round: a yes on the task fires the newest round, and earlier ones are superseded. */
  round: varchar("round", { length: 64 }).notNull(),
  /** HeldDraft.kind: dispatch_vendor | tenant_ack | rent_link | document | tenant_text | prospect_message | broker_check | offer_reply | appointment_message. */
  kind: varchar("kind", { length: 32 }).notNull(),
  /** sms | email. */
  channel: varchar("channel", { length: 8 }).notNull(),
  /** The number or address it goes to. */
  recipient: varchar("recipient", { length: 320 }).notNull(),
  /** The deal it was written for (its attachment's deal, or the deal it rests on), when one. */
  dealId: integer("dealId"),
  /** The document it carries (its attachment's or the survey released with it), when one. */
  documentId: integer("documentId"),
  /** RETIRED (step 6, migration 0058, which also lets it be empty): the whole HeldDraft as JSON, now the typed columns below
   *  and heldSendRecipients. Nothing reads or writes it. */
  oldDraft: jsonb("draft"),
  // ── THE DRAFT AS WRITTEN, TYPED (step 6, migration 0058; verticals/realestate/heldSend.ts HeldDraft): what the yes fires ──
  /** Its title and description on his list, its words, and an email's subject line and reply address. */
  title: text("title"),
  description: text("description"),
  body: text("body"),
  subject: text("subject"),
  replyTo: varchar("replyTo", { length: 320 }),
  /** A file sent with it, fetched at the moment of sending: where, and its name. */
  attachmentUrl: text("attachmentUrl"),
  attachmentFilename: text("attachmentFilename"),
  /** The deal and the document an attachment is, read again at the yes. */
  attachedDealId: integer("attachedDealId"),
  attachedDocumentId: integer("attachedDocumentId"),
  /** A survey only he can see, released by this send in the name of the owner who asked for it. */
  shareDocumentId: integer("shareDocumentId"),
  shareBy: integer("shareBy"),
  /** Drafted after its record was closed, on purpose; the words are the owner's own. */
  afterClose: boolean("afterClose"),
  ownWords: boolean("ownWords"),
  /** What a message to a company on a listing rests on: the deal, the mark of how it stood, the company that signed. */
  restsDealId: integer("restsDealId"),
  restsStamp: text("restsStamp"),
  restsWinnerId: integer("restsWinnerId"),
  /** A prospect's "no longer available": the vacancy and the prospect it was written for. */
  takenVacancyId: integer("takenVacancyId"),
  takenProspectId: integer("takenProspectId"),
  /** The appointment a confirmation or reminder was written for, the time it names, and which it is. */
  appointmentId: integer("appointmentId"),
  appointmentStartsAt: ts("appointmentStartsAt"),
  appointmentWhich: varchar("appointmentWhich", { length: 16 }),
  /** held | sent | superseded | withdrawn. */
  status: varchar("status", { length: 16 }).default("held").notNull(),
  heldAt: ts("heldAt").defaultNow().notNull(),
  /** When a provider confirmed it (or found it had already gone). */
  sentAt: ts("sentAt"),
  /** The provider's own id for the send. */
  providerRef: varchar("providerRef", { length: 255 }),
  /** What the provider said of it after it went, by its webhook, found by providerRef (2.6 D1, migration 0224): delivered, bounced, marked as spam. */
  deliveredAt: ts("deliveredAt"),
  bouncedAt: ts("bouncedAt"),
  complainedAt: ts("complainedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  draftUq: uniqueIndex("held_sends_draft_uq").on(t.draftId),
  bizStatusIdx: index("held_sends_business_status_idx").on(t.businessId, t.status),
  taskIdx: index("held_sends_task_idx").on(t.businessId, t.taskId),
  dealIdx: index("held_sends_deal_idx").on(t.businessId, t.dealId),
}));
export type HeldSendRow = typeof heldSends.$inferSelect;

/** ONE PERSON A HELD MESSAGE IS FOR (step 6, migration 0058): the contact by id when on file, their name, email and number as drafted. */
export const heldSendRecipients = pgTable("heldSendRecipients", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  heldSendId: integer("heldSendId").notNull().references(() => heldSends.id),
  position: integer("position").notNull(),
  contactId: integer("contactId").references(() => customers.id),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  placeUq: uniqueIndex("held_send_recipients_place_uq").on(t.heldSendId, t.position),
}));

/**
 * A TENANT TEXTING LINE, TYPED (g10c, 10-17): which building a Twilio number rings to. The inbound webhook finds the
 * line by the number texted (phoneE164), across accounts on purpose, and nothing else. One active row a number: a
 * number moved to another building closes its old row (active false), never deletes it. Before this it was a note
 * ("Tenant texting line ... rings to ... (property #12)") found by scanning every note's words.
 */
export const textingLines = pgTable("textingLines", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The number in E.164 ("+16505550100"): the Twilio "To" of a tenant's text. */
  phoneE164: varchar("phoneE164", { length: 20 }).notNull(),
  propertyId: integer("propertyId").notNull(),
  active: boolean("active").default(true).notNull(),
  /** The old notes row it was copied from, once. */
  fromNoteId: integer("fromNoteId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  phoneActiveUq: uniqueIndex("textingLines_phone_active_uq").on(t.phoneE164).where(sql`"active"`),
  fromNoteUq: uniqueIndex("textingLines_from_note_uq").on(t.fromNoteId),
  bizIdx: index("textingLines_business_idx").on(t.businessId),
}));
export type TextingLineRow = typeof textingLines.$inferSelect;

/**
 * A BUILDING'S RENT PAY LINK, TYPED (g10c, 10-17): the link he recorded for one building, by the building's id. A new
 * link for the same building marks the old one (current false, replacedBy), never deletes it. Before this it was a
 * note ("Rent payment link for <address> (property #12): <url>") read back by pattern.
 */
export const rentPayLinks = pgTable("rentPayLinks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  propertyId: integer("propertyId").notNull(),
  url: text("url").notNull(),
  current: boolean("current").default(true).notNull(),
  replacedBy: integer("replacedBy"),
  /** The old notes row it was copied from, once. */
  fromNoteId: integer("fromNoteId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  currentUq: uniqueIndex("rentPayLinks_property_current_uq").on(t.businessId, t.propertyId).where(sql`"current"`),
  fromNoteUq: uniqueIndex("rentPayLinks_from_note_uq").on(t.fromNoteId),
}));
export type RentPayLinkRow = typeof rentPayLinks.$inferSelect;

/**
 * THE PHONES A BUSINESS TEXTED (g10c, 10-17; customerText.ts): one row a business and phone, the last text and the
 * last reply. A reply to our number goes to the business that texted that phone most recently (by lastTextedAt).
 * Before this it was a JSON map on one "Customer texts" task, found by a LIKE on its text.
 */
export const textedPhones = pgTable("textedPhones", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** Digits with the country code ("16505550101"), customerText.phoneKey. */
  phoneKey: varchar("phoneKey", { length: 20 }).notNull(),
  lastTextedAt: ts("lastTextedAt").notNull(),
  lastRepliedAt: ts("lastRepliedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizPhoneUq: uniqueIndex("textedPhones_business_phone_uq").on(t.businessId, t.phoneKey),
  phoneIdx: index("textedPhones_phone_idx").on(t.phoneKey, t.lastTextedAt),
}));
export type TextedPhoneRow = typeof textedPhones.$inferSelect;

/**
 * AN OWNER'S PAGE ADDRESS (g10c, 10-17; owners.ts): the private /o/<slug> link of one owner contact, found by the slug
 * alone (the page has no login). Before this the slug sat inside an owner-file note's JSON and was found by a LIKE.
 */
export const ownerPages = pgTable("ownerPages", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  contactId: integer("contactId").notNull(),
  slug: varchar("slug", { length: 80 }).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  slugUq: uniqueIndex("ownerPages_slug_uq").on(t.slug),
  contactUq: uniqueIndex("ownerPages_business_contact_uq").on(t.businessId, t.contactId),
}));
export type OwnerPageRow = typeof ownerPages.$inferSelect;

/**
 * WHO HAS OWNED A BUILDING, AND UNTIL WHEN (roles-1027, migration 0181): one row per owner of a building (customers.id), from the day
 * they were set; a new owner set on his yes ends the open row (endedAt), never overwrites or deletes it. properties.ownerContactId
 * stays the owner now; this keeps every owner before. Written only through its store (entities/propertyOwner.ts).
 */
export const propertyOwners = pgTable("propertyOwners", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  propertyId: integer("propertyId").notNull().references((): AnyPgColumn => properties.id),
  contactId: integer("contactId").notNull().references((): AnyPgColumn => customers.id),
  /** When they were set as its owner here. Null for the owners on file before 0181: when they were set is not on file. */
  startedAt: ts("startedAt").defaultNow(),
  /** When another owner was set in their place, on his yes. Null: the owner now. */
  endedAt: ts("endedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  propertyIdx: index("propertyOwners_property_idx").on(t.propertyId),
  contactIdx: index("propertyOwners_contact_idx").on(t.contactId),
  openUq: uniqueIndex("propertyOwners_open_uq").on(t.propertyId).where(sql`"endedAt" IS NULL`),
}));
export type PropertyOwnerRow = typeof propertyOwners.$inferSelect;

/**
 * THE DOCUMENTS A HELD SEND CARRIES (g10c, 10-17): a task holding an email for his yes, and each document (deliverables.id)
 * attached to it, by id. An earlier unsent copy of a letter finds the held emails carrying it here (tenancyLetter.ts),
 * never by its link's words in the task's text.
 */
export const taskDocuments = pgTable("taskDocuments", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  taskId: integer("taskId").notNull(),
  documentId: integer("documentId").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  taskDocUq: uniqueIndex("taskDocuments_task_document_uq").on(t.taskId, t.documentId),
  docIdx: index("taskDocuments_business_document_idx").on(t.businessId, t.documentId),
}));
export type TaskDocumentRow = typeof taskDocuments.$inferSelect;

/**
 * A FIELD HE ADDED (G3.12, typed custom fields, 10-17; ENTITY-CONTRACT-DESIGN.md 2.5): a fact he states that no contract has
 * yet ("roll-up doors" on a listing before anyone made it a column), defined once per business and kind of record, typed:
 * its type, its unit (a figure's, or a money figure's), and its choices (a choice's list, or a money figure's bases). Never
 * deleted: taken off by `retiredAt` (rule 5). Written only by the one store (server/entities/customFields.ts).
 */
export const entityAttributeDefs = pgTable("entityAttributeDefs", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The contract's name in the registry ("listing", "contact"). */
  entity: varchar("entity", { length: 40 }).notNull(),
  /** Its name in a form (camelCase), unique per business and kind of record while it is on file. */
  key: varchar("key", { length: 40 }).notNull(),
  /** What he calls it ("roll-up doors"). */
  label: text("label").notNull(),
  /** integer | number | money | date | boolean | enum | text (customFields.ts CUSTOM_TYPES). */
  type: varchar("type", { length: 12 }).notNull(),
  /** A figure's unit (facts.ts UNITS) or a money figure's (customFields.ts MONEY_UNITS). */
  unit: varchar("unit", { length: 40 }),
  /** A choice's list, or a money figure's bases: a JSON list of words. */
  enumValues: jsonb("enumValues"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  /** The login that asked for it; null: the crew. */
  createdBy: integer("createdBy"),
  retiredAt: ts("retiredAt"),
}, (t) => ({
  keyUq: uniqueIndex("entityAttributeDefs_business_entity_key_uq").on(t.businessId, t.entity, t.key).where(sql`"retiredAt" IS NULL`),
}));
export type EntityAttributeDefRow = typeof entityAttributeDefs.$inferSelect;

/**
 * A VALUE OF A FIELD HE ADDED, ON ONE RECORD, TYPED (G3.12): a figure in valueNumber with its unit (and a money figure's
 * basis), a day in valueDate, a yes or no in valueBool, a choice in valueEnum; valueText only for a field of the text type.
 * Never written over: a new value is a new row, the one before marked not current and pointed at it (replacedBy, rule 5).
 * Written only by the one store.
 */
export const entityAttributeValues = pgTable("entityAttributeValues", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  entity: varchar("entity", { length: 40 }).notNull(),
  recordId: integer("recordId").notNull(),
  defId: integer("defId").notNull(),
  valueNumber: numeric("valueNumber", { precision: 18, scale: 4, mode: "number" }),
  valueUnit: varchar("valueUnit", { length: 40 }),
  valueBasis: varchar("valueBasis", { length: 40 }),
  valueDate: date("valueDate"),
  /** How exact a day field's value is as said: day, month, season, quarter, half, third or year (0218; none is a day). */
  valueDatePrecision: varchar("valueDatePrecision", { length: 8 }),
  valueBool: boolean("valueBool"),
  valueText: text("valueText"),
  valueEnum: varchar("valueEnum", { length: 80 }),
  current: boolean("current").default(true).notNull(),
  replacedBy: integer("replacedBy"),
  saidAt: ts("saidAt").defaultNow().notNull(),
}, (t) => ({
  currentUq: uniqueIndex("entityAttributeValues_current_uq").on(t.businessId, t.defId, t.recordId).where(sql`"current"`),
  recordIdx: index("entityAttributeValues_record_idx").on(t.businessId, t.entity, t.recordId),
}));
export type EntityAttributeValueRow = typeof entityAttributeValues.$inferSelect;


/**
 * THE TEAM, ONE LIST (G3.15b, 10-18): everyone on his team, one row each, typed. The profile's team (Settings, Team;
 * update_business_profile) and the brokerage's team (the team tool, who holds what) read and write these rows, through
 * TEAM_MEMBER_STORE; businesses.team and the team notes row are no longer written (scripts/copy-g3-15b-1018.ts copied them,
 * merging entries by id). Nothing is deleted (rule 5): one taken off is marked removed.
 */
export const teamMembers = pgTable("teamMembers", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  role: varchar("role", { length: 80 }),
  phone: varchar("phone", { length: 32 }),
  email: varchar("email", { length: 320 }),
  /** Their login on the account (users.id), when they sign in; none: a name on the team only. */
  userId: integer("userId"),
  /** Their #id on the profile's list before G3.15b (businesses.team), kept by the copy so it runs once. */
  profileKeptId: integer("profileKeptId"),
  /** Their member id on the brokerage's team page before G3.15b, kept by the copy so it runs once and history follows them. */
  teamFileKeptId: integer("teamFileKeptId"),
  removedAt: ts("removedAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  profileUq: uniqueIndex("teamMembers_business_profile_uq").on(t.businessId, t.profileKeptId),
  teamFileUq: uniqueIndex("teamMembers_business_teamfile_uq").on(t.businessId, t.teamFileKeptId),
}));
export type TeamMemberRow = typeof teamMembers.$inferSelect;

/**
 * A PIECE OF WORK GIVEN TO A PERSON ON THE TEAM (G3.15b): a task or a deal, by its id, to a team member, by theirs, on a day,
 * with his note. The newest row of a piece of work is who holds it now; the earlier ones are its history. Rows are only
 * added (rule 5); the team page's JSON history was copied into them.
 */
export const workHandoffs = pgTable("workHandoffs", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  workKind: varchar("workKind", { length: 8 }).notNull(), // task | deal
  workId: integer("workId").notNull(),
  memberId: integer("memberId").notNull(),
  /** Their name as it was when it was given (the history reads it as it was). */
  memberName: varchar("memberName", { length: 120 }).notNull(),
  givenAt: ts("givenAt").notNull(),
  note: text("note"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  workIdx: index("workHandoffs_work_idx").on(t.businessId, t.workKind, t.workId),
}));
export type WorkHandoffRow = typeof workHandoffs.$inferSelect;

/**
 * AN OWNER'S OWN TERMS (G3.15b): their repair approval limit and his management fee for their buildings, typed, one row per
 * owner (a contact, by #id). It was a notes row of JSON (ownerStore.ts). The page's address stays in ownerPages.
 */
export const ownerFiles = pgTable("ownerFiles", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  contactId: integer("contactId").notNull(),
  /** A repair quote over this many dollars waits for the owner's yes. */
  approvalOverUsd: numeric("approvalOverUsd", { precision: 12, scale: 2, mode: "number" }),
  /** His fee as a percent of the rent collected. */
  feePercent: numeric("feePercent", { precision: 6, scale: 3, mode: "number" }),
  /** His fee as a flat dollar amount a month. */
  feeFlatUsdMonthly: numeric("feeFlatUsdMonthly", { precision: 12, scale: 2, mode: "number" }),
  createdAt: ts("createdAt").defaultNow().notNull(),
  updatedAt: ts("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (t) => ({
  contactUq: uniqueIndex("ownerFiles_business_contact_uq").on(t.businessId, t.contactId),
}));
export type OwnerFileRow = typeof ownerFiles.$inferSelect;

/**
 * WHAT A LISTING BROKER SAID ABOUT A LISTING (G3.15b): one row per answer, against the listing's key, typed. It was a notes row
 * of JSON per listing (brokerAnswers.ts). An answer taken back is marked (withdrawnAt), never deleted.
 */
export const listingChecks = pgTable("listingChecks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The listing's own key (exportInventory.propertyKey), the same key the listings table and a client page use. */
  listingKey: varchar("listingKey", { length: 200 }).notNull(),
  address: varchar("address", { length: 512 }).notNull(),
  /** THE LISTING IT IS AN ANSWER ABOUT, BY #ID (RC1, 0129; Flow 11: "the Kestrel space is now $2.95 NNN" was kept on the address as a
   *  whole, though the call named the suite's listing): linked when it is recorded. Null: kept before RC1, by its key alone. */
  listingId: integer("listingId"),
  /** The answer's own id, what Claude passes back (withdraw, addTo); an answer kept before ids has its time as its id. */
  answerKey: varchar("answerKey", { length: 40 }).notNull(),
  answeredAt: ts("answeredAt").notNull(),
  /** Who said it, as he named them. */
  fromName: varchar("fromName", { length: 120 }),
  available: varchar("available", { length: 8 }), // yes | no | pending
  /** The asking rate's figure, in dollars, as he said it. */
  rateAmount: numeric("rateAmount", { precision: 12, scale: 4, mode: "number" }),
  /** The rate's lease structure as he said it (NNN, gross ...). */
  rateBasis: varchar("rateBasis", { length: 64 }),
  /** When it can be occupied, as he said it (a date, "now", "30 days"): a client reads it; no year is worked out (rule 3). */
  availableOn: varchar("availableOn", { length: 80 }),
  /** His own note, his words; never shown to a client. */
  note: text("note"),
  dockDoors: integer("dockDoors"),
  clearHeightFt: numeric("clearHeightFt", { precision: 8, scale: 2, mode: "number" }),
  parkingSpaces: integer("parkingSpaces"),
  sizeSf: numeric("sizeSf", { precision: 14, scale: 2, mode: "number" }),
  withdrawnAt: ts("withdrawnAt"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  answerUq: uniqueIndex("listingChecks_business_listing_answer_uq").on(t.businessId, t.listingKey, t.answerKey),
}));
export type ListingCheckRow = typeof listingChecks.$inferSelect;

/**
 * A WORD A FIXED LIST OF HIS TOOK ON (0092, the owner's yes 10-21, item 10: "the fixed word lists grow the way fields already
 * do"; N5's "No" and "Unknown" were refused on all 39 suites of #450, and his V2 file prints "Absolute Net" and "Percentage Rent"
 * as lease bases). One row per business, list and word, made the first time a record of his is written with a word the list did
 * not have (entities/openLists.ts, in that write's transaction): who (the login), when, the change set and his sentence. From
 * then on the word is his list's, offered and searched like the list's own. For a lease basis, what it means is typed beside
 * it: whether the tenant pays the taxes, the insurance, the common area costs and the structure (null: not stated); the code
 * that works a cost out by basis reads these, never the word. Never deleted (rule 5).
 */
export const vocabularyWords = pgTable("vocabularyWords", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** The list it is a word of (openLists.ts OPEN_LISTS): "lease_basis_said", "lease_basis", "property_kind", ... */
  list: varchar("list", { length: 48 }).notNull(),
  value: varchar("value", { length: 64 }).notNull(),
  /** What the word means, in the words Claude or he gave it. */
  said: text("said"),
  /** A lease basis: whether the tenant pays each part of the building's costs beside the rent (null: not stated). */
  tenantPaysTaxes: boolean("tenantPaysTaxes"),
  tenantPaysInsurance: boolean("tenantPaysInsurance"),
  tenantPaysCommonArea: boolean("tenantPaysCommonArea"),
  tenantPaysStructure: boolean("tenantPaysStructure"),
  /** Where it was first used: the record's kind and #id. */
  firstKind: varchar("firstKind", { length: 64 }),
  firstRecordId: integer("firstRecordId"),
  /** Who and in which change: the login (null for the app's own work, a file's read), the change set's key. */
  addedBy: integer("addedBy"),
  changeKey: varchar("changeKey", { length: 80 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  wordUq: uniqueIndex("vocabularyWords_business_list_value_uq").on(t.businessId, t.list, t.value),
}));
export type VocabularyWordRow = typeof vocabularyWords.$inferSelect;

/**
 * AN UPLOAD'S WHOLE READING, KEPT WITH IT (0093, the owner's yes 10-21, item 11: "every upload keeps its FULL reading"; #83 could
 * not rebuild 76 bases because the meanings map was not kept). One row per read that landed: the two files Claude's program
 * wrote, whole as written (every row and value it printed; the labels, with the whole meanings map, every basis and word
 * meaning named, the bases and choices declared new), the program that read it (the upload whose kept program ran, or this one's
 * own), and the hash of the file's text it read. A later fix to the save saves again from it with no model call
 * (resaveFromReading.ts). The program's files are its output, read by the save as the read's own were; never parsed elsewhere.
 * Never deleted (rule 5): a read again adds its own row; the newest is the one saved from.
 */
export const uploadReadings = pgTable("uploadReadings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  uploadId: integer("uploadId").notNull(),
  /** rows.jsonl as the program wrote it. */
  rowsFile: text("rowsFile").notNull(),
  /** labels.json as the program wrote it. */
  labelsFile: text("labelsFile").notNull(),
  /** The upload whose kept program read it (null: a program written for this file, kept on this upload). */
  programUploadId: integer("programUploadId"),
  /** sha256 of the upload's text as its upload read it, when the read was made. */
  textHash: varchar("textHash", { length: 64 }).notNull(),
  /** The spaces the read handed over. */
  spaces: integer("spaces").notNull(),
  /** Which hand-back it holds (0096): "sheet" (rowsFile rows.jsonl, labelsFile labels.json) or "jsonl" (rowsFile listings.jsonl,
   *  labelsFile properties.jsonl, the upload pipeline's typed hand-back). */
  format: varchar("format", { length: 8 }).default("sheet").notNull(),
  readAt: ts("readAt").defaultNow().notNull(),
}, (t) => ({
  uploadIdx: index("uploadReadings_business_upload_idx").on(t.businessId, t.uploadId),
}));
export type UploadReadingRow = typeof uploadReadings.$inferSelect;

/**
 * ONE VALUE THE FIXED COLUMNS DO NOT HOLD, TYPED (0096, the upload pipeline's extras): its value (a number, a word, a yes or no, a
 * day), its unit and basis when it has them, the text exactly as printed, and the page. Missing is value null with raw "Not stated".
 */
export type ExtraValue = { value: number | string | boolean | null; unit: string | null; basis: string | null; raw: string; page: number | null };

/**
 * THE TEXT OF EACH PAGE OF AN UPLOAD (0096, the upload pipeline phase 1): the page's text as the pipeline extracted it, so a value's
 * page can be shown and read again, and the per-page fallback reads only its page. One row per page; under the account's wall.
 */
export const sourcePages = pgTable("source_pages", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  docId: integer("doc_id").notNull(),
  pageNo: integer("page_no").notNull(),
  text: text("text").notNull(),
  /** How the text was made: pdfjs | pdftotext | ocr. */
  method: varchar("method", { length: 12 }).notNull(),
  createdAt: ts("created_at").defaultNow().notNull(),
}, (t) => ({
  pageUq: uniqueIndex("source_pages_doc_page_uq").on(t.docId, t.pageNo),
  bizIdx: index("source_pages_business_doc_idx").on(t.businessId, t.docId),
}));

/**
 * THE BUILDINGS PRINTED ON EACH PAGE OF AN UPLOAD (0216, FIX3 T7): the building of each listing a reading of the upload read from the
 * page, a link written by the upload's save (pageBuildings.ts) from the readings; one no longer read is marked removedAt (rule 5).
 * answers.v_pages names each page's buildings from it, so the model's SQL never reads the listings (M6).
 */
export const pageBuildings = pgTable("pageBuildings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  documentId: integer("documentId").notNull(),
  pageNo: integer("pageNo").notNull(),
  propertyId: integer("propertyId").notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
  removedAt: ts("removedAt"),
}, (t) => ({
  liveUq: uniqueIndex("page_buildings_live_uq").on(t.documentId, t.pageNo, t.propertyId).where(sql`"removedAt" IS NULL`),
  bizIdx: index("page_buildings_business_doc_idx").on(t.businessId, t.documentId, t.pageNo),
}));

/**
 * THE PARSER CACHE (0096, the upload pipeline phase 2): the program Claude wrote for one layout, by the layout's fingerprint, reused
 * for the next document of that layout. Kept OUTSIDE account data: no account column, no account's values; the program only.
 */
export const parserCache = pgTable("parser_cache", {
  id: serial("id").primaryKey(),
  fingerprint: varchar("fingerprint", { length: 64 }).notNull(),
  program: text("program").notNull(),
  /** The hand-back schema the program writes (listings.jsonl and properties.jsonl), by its version. */
  schemaVersion: integer("schema_version").notNull(),
  uses: integer("uses").default(0).notNull(),
  createdAt: ts("created_at").defaultNow().notNull(),
  lastUsedAt: ts("last_used_at"),
  /** When a cached run failed its checks and Claude fixed the program (the same loop as a fresh read). */
  fixedAt: ts("fixed_at"),
}, (t) => ({
  fingerprintUq: uniqueIndex("parser_cache_fingerprint_uq").on(t.fingerprint),
}));

/**
 * ONE EXTRACTION RUN OF ONE UPLOAD (0096, the upload pipeline phases 2 and 4): each phase's time, what the loop reported, and the
 * checks after the save. Flags only: nothing here stops or changes a save.
 */
export const extractionRuns = pgTable("extraction_runs", {
  id: serial("id").primaryKey(),
  businessId: integer("business_id").notNull(),
  docId: integer("doc_id").notNull(),
  jobId: integer("job_id"),
  /** running | saved | review (nothing saved, held for the owner's review: L102/L102b) | rejected (refused by the owner after review: nothing saved) | failed */
  status: varchar("status", { length: 8 }).notNull(),
  fingerprint: varchar("fingerprint", { length: 64 }),
  cacheHit: boolean("cache_hit").default(false).notNull(),
  /** How the page text was made: pdfjs | pdftotext | ocr. */
  textMethod: varchar("text_method", { length: 12 }),
  pages: integer("pages"),
  /* Each phase's time, measured, in milliseconds. */
  textMs: integer("text_ms"),
  parserMs: integer("parser_ms"),
  fixRoundsMs: integer("fix_rounds_ms").array(),
  fallbackMs: integer("fallback_ms"),
  saveMs: integer("save_ms"),
  checkMs: integer("check_ms"),
  totalMs: integer("total_ms"),
  /* What the loop reported on its best round (the one handed back; L102b). */
  rounds: integer("rounds"),
  unparsedLines: integer("unparsed_lines"),
  pagesWithZeroRows: integer("pages_with_zero_rows").array(),
  fallbackPages: integer("fallback_pages").array(),
  statedListings: integer("stated_listings"),
  statedSpaces: integer("stated_spaces"),
  extractedListings: integer("extracted_listings"),
  extractedSpaces: integer("extracted_spaces"),
  extractedProperties: integer("extracted_properties"),
  /* After the save (phase 4). */
  storedSpaces: integer("stored_spaces"),
  storedProperties: integer("stored_properties"),
  /** Per field, the share of stored suites with no value (0 to 1), by the field's column name. */
  nullRate: jsonb("null_rate").$type<Record<string, number>>(),
  /** Suites whose rent per SF per month is far from the document's own middle: unit suspected. */
  rentOutliers: jsonb("rent_outliers").$type<Array<{ suite: string; rentPerSfMonth: number; quoted: string | null; page: number | null }>>(),
  flags: text("flags").array(),
  /** One plain line for the screen. */
  statusLine: text("status_line"),
  failedWhy: text("failed_why"),
  createdAt: ts("created_at").defaultNow().notNull(),
  finishedAt: ts("finished_at"),
}, (t) => ({
  docIdx: index("extraction_runs_business_doc_idx").on(t.businessId, t.docId),
}));
export type ExtractionRun = typeof extractionRuns.$inferSelect;

/**
 * ONE WAY OF WORKING FOR CONTENT (the owner's spec 10-22, HORIZONTAL-ONE-WAY; migration 0102): Claude writes the content (a page,
 * a post, an email, a document, an image, a reminder) from the account's records; the app keeps it as a versioned draft, renders
 * it, and does the real-world action (send, post, publish, schedule) only on the owner's yes.
 *
 * A draft. One row per version: a revision is a NEW row pointing back to the one it revises (previousDraftId), never a write over
 * it. A living page's versions share one address (slug): /s/<slug> shows the newest published version to anyone and the newest
 * version to the owner. Its bound figures are NOT in its content: the content carries their markers and draftBindings says where
 * each is read from, every time it is shown.
 */
export const drafts = pgTable("drafts", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  /** page | post | email | document | image | reminder: an open list (a new kind is a new renderer, not a new tool). */
  kind: varchar("kind", { length: 32 }).notNull(),
  /** 1 for a new draft; the version it revises plus one for a revision. */
  version: integer("version").notNull(),
  /** The version this one revises; null for a first version. */
  previousDraftId: integer("previousDraftId"),
  /** draft (made), held (an action waits for his yes), done (its action ran), flagged (the number check found a figure not read), superseded (a newer version exists). */
  status: varchar("status", { length: 16 }).notNull(),
  title: text("title"),
  /** The text Claude wrote, whole; a bound figure appears in it as its marker, {{marker}}. */
  content: text("content").notNull(),
  /** A page's address (/s/<slug>), the same for every version of it; unique across accounts with the landing pages'. */
  slug: varchar("slug", { length: 120 }),
  /** When this version was published (a page). */
  publishedAt: ts("publishedAt"),
  /** When a newer version took its place. */
  supersededAt: ts("supersededAt"),
  /** The signed-in person whose turn wrote it. */
  createdBy: integer("createdBy"),
  /** A post's account (0103): facebook | instagram | twitter | google | yelp. */
  platform: varchar("platform", { length: 32 }),
  /** A post's picture (0103): drawn for it, or his own photo; null when none. */
  imageUrl: text("imageUrl"),
  /** An email's purpose (0104): message | campaign | review_ask. */
  purpose: varchar("purpose", { length: 16 }),
  /** A review ask's site (0104): google, yelp, ... */
  reviewSite: varchar("reviewSite", { length: 32 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  bizKindIdx: index("drafts_business_kind_idx").on(t.businessId, t.kind),
  slugIdx: index("drafts_slug_idx").on(t.slug),
  previousIdx: index("drafts_previous_idx").on(t.previousDraftId),
}));
export type DraftRow = typeof drafts.$inferSelect;

/** ONE RECORD A DRAFT IS ABOUT (0102): one row per record, the record by its typed id; exactly one id is set on a row. */
export const draftLinks = pgTable("draftLinks", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  draftId: integer("draftId").notNull(),
  propertyId: integer("propertyId"),
  listingId: integer("listingId"),
  contactId: integer("contactId"),
  dealId: integer("dealId"),
  searchId: integer("searchId"),
  /** A document of his (0104). */
  documentId: integer("documentId"),
  /** An entry of his knowledge the draft used (0130). */
  noteId: integer("noteId"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  noteIdx: index("draftLinks_note_idx").on(t.businessId, t.noteId),
  draftIdx: index("draftLinks_draft_idx").on(t.businessId, t.draftId),
}));

/** ONE PERSON AN EMAIL DRAFT GOES TO (0104): the contact by id when on file, the name and address as drafted (null: not on file). */
export const draftRecipients = pgTable("draftRecipients", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  draftId: integer("draftId").notNull(),
  position: integer("position").notNull(),
  contactId: integer("contactId"),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  draftIdx: index("draftRecipients_draft_idx").on(t.businessId, t.draftId),
}));

/**
 * ONE BOUND FIGURE OF A LIVING DRAFT (0102): where its marker's value is read from, every time the draft is shown: a view of the
 * answers schema, the row by its id, the column (and, for an extras column, the key inside it), and how it is written.
 */
export const draftBindings = pgTable("draftBindings", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  draftId: integer("draftId").notNull(),
  /** The marker as it appears in the content, without its braces. */
  marker: varchar("marker", { length: 64 }).notNull(),
  /** The view (v_suites, v_properties, v_contacts). */
  viewName: varchar("viewName", { length: 64 }).notNull(),
  /** The row's id in the view's own id column (suite_id, property_id, contact_id). */
  rowId: integer("rowId").notNull(),
  /** The view's column. */
  columnName: varchar("columnName", { length: 64 }).notNull(),
  /** For an extras column (jsonb): the key whose value is shown. */
  extrasKey: varchar("extrasKey", { length: 120 }),
  /** How the value is written: number | money | date | text. */
  format: varchar("format", { length: 16 }).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  draftIdx: index("draftBindings_draft_idx").on(t.businessId, t.draftId),
}));

/**
 * ONE FIGURE THE NUMBER CHECK FLAGGED ON A DRAFT (0102): a figure in the content that is in none of the records Claude read in the
 * turn that wrote it, or a bound figure whose record is not on file. Flagged, never blocked.
 */
export const draftFlags = pgTable("draftFlags", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  draftId: integer("draftId").notNull(),
  /** The figure as written in the content (or the marker of a binding). */
  figure: varchar("figure", { length: 120 }).notNull(),
  /** not_read (in no record read this turn) | not_on_file (a binding's record or value is not on file). */
  reason: varchar("reason", { length: 16 }).notNull(),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  draftIdx: index("draftFlags_draft_idx").on(t.businessId, t.draftId),
}));

/**
 * ONE REAL-WORLD ACTION ON A DRAFT (0102): asked (held for his yes, by the waiting item), then run on his yes: who approved it and
 * when, what went out, and the result. Never deleted.
 */
export const draftActions = pgTable("draftActions", {
  id: serial("id").primaryKey(),
  businessId: integer("businessId").notNull(),
  draftId: integer("draftId").notNull(),
  /** send | post | publish | schedule */
  action: varchar("action", { length: 16 }).notNull(),
  /** The waiting item (aiTasks) the yes answered. */
  heldTaskId: integer("heldTaskId"),
  /** The signed-in person whose yes ran it; null when the yes came from no signed-in person (a tap is always signed in). */
  approvedBy: integer("approvedBy"),
  approvedAt: ts("approvedAt"),
  /** What went out, whole (the page's address, the email's recipient, subject and words, the post's words). */
  wentOut: text("wentOut"),
  /** done | failed */
  outcome: varchar("outcome", { length: 16 }).notNull(),
  /** The sender's own words of the result (a provider's id, the reason it could not go). */
  result: text("result"),
  createdAt: ts("createdAt").defaultNow().notNull(),
}, (t) => ({
  draftIdx: index("draftActions_draft_idx").on(t.businessId, t.draftId),
}));

/**
 * FILES NO RECORD CLAIMS, MOVED OUT OF THE PUBLIC BUCKETS (0183; the owner, 10-25): one row a file moved by scripts/filestore/quarantine.ts.
 * A platform table: a file may name no account (accountId, from its path). Never deleted: a copy deleted on his command is marked deletedAt.
 */
export const storageQuarantine = pgTable("storageQuarantine", {
  id: serial("id").primaryKey(),
  fromBucket: text("fromBucket").notNull(),
  fromPath: text("fromPath").notNull(),
  toKey: text("toKey").notNull(),
  sizeBytes: bigint("sizeBytes", { mode: "number" }).notNull(),
  sha256: varchar("sha256", { length: 64 }).notNull(),
  accountId: integer("accountId"),
  madeAt: ts("madeAt"),
  movedAt: ts("movedAt").defaultNow().notNull(),
  claimedAt: ts("claimedAt"),
  claimedBy: text("claimedBy"),
  restoredAt: ts("restoredAt"),
  deletedAt: ts("deletedAt"),
}, (t) => ({ fromUq: uniqueIndex("storageQuarantine_from_uq").on(t.fromBucket, t.fromPath) }));
