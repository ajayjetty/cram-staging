-- The wall, finished (Improvement 36). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- Migration 0003 gave 61 tables a policy and 0014 two more. Twenty tables had none: thirteen
-- that gained a business column later and seven with no business column. This gives each of
-- the twenty its rule, gives the two tables two businesses share a rule that lets both sides
-- in, and lets the app's own login become the restricted role inside a transaction, which is
-- how the wall is switched on (server/tenant.ts): each scoped query says, inside its own
-- transaction, "I am cram_app, working for business N", and Postgres forgets both at COMMIT.
--
-- IT CHANGES NOTHING BY ITSELF. The app connects as `postgres`, which bypasses every policy,
-- and only becomes the restricted role when TENANT_RLS is "on". No row changes. No column
-- changes. Every statement can be run again without harm.
--
-- Written from server/tenantPolicies.ts; a test fails if this file and that list differ.

GRANT cram_app TO CURRENT_USER WITH SET TRUE;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO cram_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cram_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tenant_owner() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$ SELECT "userId" FROM "businesses" WHERE "id" = current_business_id() $fn$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tenant_login_marks() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$ SELECT u."role"::text || ':' || coalesce(u."isSuperAdmin", false)::text FROM "users" u JOIN "businesses" b ON b."userId" = u."id" WHERE b."id" = current_business_id() $fn$;
--> statement-breakpoint
ALTER TABLE "aiUsage" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "aiUsage" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "aiUsage_tenant" ON "aiUsage";
--> statement-breakpoint
CREATE POLICY "aiUsage_tenant" ON "aiUsage" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id() OR "businessId" IS NULL);
--> statement-breakpoint
ALTER TABLE "capabilityGaps" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "capabilityGaps" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "capabilityGaps_tenant" ON "capabilityGaps";
--> statement-breakpoint
CREATE POLICY "capabilityGaps_tenant" ON "capabilityGaps" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "chatThreads" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "chatThreads" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "chatThreads_tenant" ON "chatThreads";
--> statement-breakpoint
CREATE POLICY "chatThreads_tenant" ON "chatThreads" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "chatTraces" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "chatTraces" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "chatTraces_tenant" ON "chatTraces";
--> statement-breakpoint
CREATE POLICY "chatTraces_tenant" ON "chatTraces" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "conversationState" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "conversationState" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "conversationState_tenant" ON "conversationState";
--> statement-breakpoint
CREATE POLICY "conversationState_tenant" ON "conversationState" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "customerConversations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "customerConversations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "customerConversations_tenant" ON "customerConversations";
--> statement-breakpoint
CREATE POLICY "customerConversations_tenant" ON "customerConversations" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "customerMessages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "customerMessages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "customerMessages_tenant" ON "customerMessages";
--> statement-breakpoint
CREATE POLICY "customerMessages_tenant" ON "customerMessages" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "doneLog" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "doneLog" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "doneLog_tenant" ON "doneLog";
--> statement-breakpoint
CREATE POLICY "doneLog_tenant" ON "doneLog" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "recordChanges" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "recordChanges" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "recordChanges_tenant" ON "recordChanges";
--> statement-breakpoint
CREATE POLICY "recordChanges_tenant" ON "recordChanges" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "reviewItems" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "reviewItems" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "reviewItems_tenant" ON "reviewItems";
--> statement-breakpoint
CREATE POLICY "reviewItems_tenant" ON "reviewItems" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "sentMessages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sentMessages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "sentMessages_tenant" ON "sentMessages";
--> statement-breakpoint
CREATE POLICY "sentMessages_tenant" ON "sentMessages" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "standingPermissions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "standingPermissions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "standingPermissions_tenant" ON "standingPermissions";
--> statement-breakpoint
CREATE POLICY "standingPermissions_tenant" ON "standingPermissions" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "tenancies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenancies" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenancies_tenant" ON "tenancies";
--> statement-breakpoint
CREATE POLICY "tenancies_tenant" ON "tenancies" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "businesses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "businesses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "businesses_tenant" ON "businesses";
--> statement-breakpoint
CREATE POLICY "businesses_tenant" ON "businesses" USING ("id" = current_business_id()) WITH CHECK ("id" = current_business_id() AND "userId" = tenant_owner());
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "users_tenant" ON "users";
--> statement-breakpoint
CREATE POLICY "users_tenant" ON "users" USING ("id" = tenant_owner()) WITH CHECK ("id" = tenant_owner() AND ("role"::text || ':' || coalesce("isSuperAdmin", false)::text) = tenant_login_marks());
--> statement-breakpoint
ALTER TABLE "inspectionItems" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "inspectionItems" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "inspectionItems_tenant" ON "inspectionItems";
--> statement-breakpoint
CREATE POLICY "inspectionItems_tenant" ON "inspectionItems" USING (EXISTS (SELECT 1 FROM "inspections" i WHERE i."id" = "inspectionId" AND i."businessId" = current_business_id())) WITH CHECK (EXISTS (SELECT 1 FROM "inspections" i WHERE i."id" = "inspectionId" AND i."businessId" = current_business_id()));
--> statement-breakpoint
ALTER TABLE "partnershipMessages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "partnershipMessages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "partnershipMessages_tenant" ON "partnershipMessages";
--> statement-breakpoint
CREATE POLICY "partnershipMessages_tenant" ON "partnershipMessages" USING (EXISTS (SELECT 1 FROM "partnerships" p WHERE p."id" = "partnershipId" AND (p."businessId" = current_business_id() OR p."partnerBusinessId" = current_business_id()))) WITH CHECK (EXISTS (SELECT 1 FROM "partnerships" p WHERE p."id" = "partnershipId" AND (p."businessId" = current_business_id() OR p."partnerBusinessId" = current_business_id())));
--> statement-breakpoint
ALTER TABLE "placesCache" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "placesCache" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "placesCache_tenant" ON "placesCache";
--> statement-breakpoint
CREATE POLICY "placesCache_tenant" ON "placesCache" USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "supportChatSessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "supportChatSessions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "supportChatSessions_tenant" ON "supportChatSessions";
--> statement-breakpoint
CREATE POLICY "supportChatSessions_tenant" ON "supportChatSessions" USING (false) WITH CHECK (false);
--> statement-breakpoint
ALTER TABLE "supportChatMessages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "supportChatMessages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "supportChatMessages_tenant" ON "supportChatMessages";
--> statement-breakpoint
CREATE POLICY "supportChatMessages_tenant" ON "supportChatMessages" USING (false) WITH CHECK (false);
--> statement-breakpoint
ALTER TABLE "publishedFeatures" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "publishedFeatures" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "publishedFeatures_tenant" ON "publishedFeatures";
--> statement-breakpoint
CREATE POLICY "publishedFeatures_tenant" ON "publishedFeatures" FOR SELECT USING (true);
--> statement-breakpoint
ALTER TABLE "partnerships" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "partnerships" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "partnerships_tenant" ON "partnerships";
--> statement-breakpoint
CREATE POLICY "partnerships_tenant" ON "partnerships" USING ("businessId" = current_business_id() OR "partnerBusinessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id() OR "partnerBusinessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "coMarketingCampaigns" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "coMarketingCampaigns" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "coMarketingCampaigns_tenant" ON "coMarketingCampaigns";
--> statement-breakpoint
CREATE POLICY "coMarketingCampaigns_tenant" ON "coMarketingCampaigns" USING ("businessId" = current_business_id() OR "partnerBusinessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id() OR "partnerBusinessId" = current_business_id());
