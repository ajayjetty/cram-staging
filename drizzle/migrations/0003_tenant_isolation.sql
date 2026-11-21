-- Tenant isolation in the database, not in our discipline.
--
-- Every query is scoped by "businessId" today, 189 times in one file and more across the
-- routers. That works exactly as long as nobody forgets, and the cost of forgetting once
-- is one brokerage reading another's negotiation. A WHERE clause is a convention; a
-- policy is a rule the database enforces whatever the code does.
--
-- How it works: the application sets the current business on its connection at the start
-- of each request, and every policy below compares against it. A query that somehow
-- forgets its scope returns zero rows instead of somebody else's data. Failing closed is
-- the point.
--
-- IMPORTANT, and the reason this is not simply switched on:
--
--   A superuser and a table owner BYPASS row level security. We currently connect as
--   `postgres`, which is both, so applying this alone changes nothing at all. It takes
--   effect when the application connects as a restricted role, which is a change to the
--   connection string and therefore engineering's to make. FORCE is included so the
--   policy binds the table owner too, once that role exists.
--
-- Safe to apply now: it is inert until the role changes, and it is the whole of the
-- work apart from that one switch.

-- The role the application will connect as. No BYPASSRLS, deliberately.
DO $$ BEGIN
  CREATE ROLE cram_app LOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT USAGE ON SCHEMA public TO cram_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cram_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cram_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cram_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cram_app;

-- The current business, read from the connection. `true` means a missing setting is NULL
-- rather than an error, and NULL matches nothing, so an unscoped connection sees nothing.
CREATE OR REPLACE FUNCTION current_business_id() RETURNS integer
  LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.business_id', true), '')::integer
  $$;


ALTER TABLE "activityLogs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "activityLogs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "activityLogs_tenant" ON "activityLogs";
CREATE POLICY "activityLogs_tenant" ON "activityLogs"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "adAccountConnections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "adAccountConnections" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "adAccountConnections_tenant" ON "adAccountConnections";
CREATE POLICY "adAccountConnections_tenant" ON "adAccountConnections"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "adStrategies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "adStrategies" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "adStrategies_tenant" ON "adStrategies";
CREATE POLICY "adStrategies_tenant" ON "adStrategies"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "aiTasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "aiTasks" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "aiTasks_tenant" ON "aiTasks";
CREATE POLICY "aiTasks_tenant" ON "aiTasks"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "appointments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "appointments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "appointments_tenant" ON "appointments";
CREATE POLICY "appointments_tenant" ON "appointments"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "businessBriefs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "businessBriefs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "businessBriefs_tenant" ON "businessBriefs";
CREATE POLICY "businessBriefs_tenant" ON "businessBriefs"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "businessDocuments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "businessDocuments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "businessDocuments_tenant" ON "businessDocuments";
CREATE POLICY "businessDocuments_tenant" ON "businessDocuments"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "businessEvents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "businessEvents" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "businessEvents_tenant" ON "businessEvents";
CREATE POLICY "businessEvents_tenant" ON "businessEvents"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "callLogs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "callLogs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "callLogs_tenant" ON "callLogs";
CREATE POLICY "callLogs_tenant" ON "callLogs"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "callSessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "callSessions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "callSessions_tenant" ON "callSessions";
CREATE POLICY "callSessions_tenant" ON "callSessions"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "campaignSends" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "campaignSends" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "campaignSends_tenant" ON "campaignSends";
CREATE POLICY "campaignSends_tenant" ON "campaignSends"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "campaigns" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "campaigns_tenant" ON "campaigns";
CREATE POLICY "campaigns_tenant" ON "campaigns"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "channelSignals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "channelSignals" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "channelSignals_tenant" ON "channelSignals";
CREATE POLICY "channelSignals_tenant" ON "channelSignals"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "chatMessages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chatMessages" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "chatMessages_tenant" ON "chatMessages";
CREATE POLICY "chatMessages_tenant" ON "chatMessages"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "coMarketingCampaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coMarketingCampaigns" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "coMarketingCampaigns_tenant" ON "coMarketingCampaigns";
CREATE POLICY "coMarketingCampaigns_tenant" ON "coMarketingCampaigns"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "contactEvents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contactEvents" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "contactEvents_tenant" ON "contactEvents";
CREATE POLICY "contactEvents_tenant" ON "contactEvents"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "customerSegments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customerSegments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "customerSegments_tenant" ON "customerSegments";
CREATE POLICY "customerSegments_tenant" ON "customerSegments"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "customers_tenant" ON "customers";
CREATE POLICY "customers_tenant" ON "customers"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "dashboardFeed" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dashboardFeed" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "dashboardFeed_tenant" ON "dashboardFeed";
CREATE POLICY "dashboardFeed_tenant" ON "dashboardFeed"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "dealParties" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dealParties" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "dealParties_tenant" ON "dealParties";
CREATE POLICY "dealParties_tenant" ON "dealParties"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "dealTerms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dealTerms" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "dealTerms_tenant" ON "dealTerms";
CREATE POLICY "dealTerms_tenant" ON "dealTerms"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "deals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deals" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deals_tenant" ON "deals";
CREATE POLICY "deals_tenant" ON "deals"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "deliverables" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deliverables" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deliverables_tenant" ON "deliverables";
CREATE POLICY "deliverables_tenant" ON "deliverables"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "designAssets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "designAssets" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "designAssets_tenant" ON "designAssets";
CREATE POLICY "designAssets_tenant" ON "designAssets"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "documentChunks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "documentChunks" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "documentChunks_tenant" ON "documentChunks";
CREATE POLICY "documentChunks_tenant" ON "documentChunks"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "documentTemplates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "documentTemplates" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "documentTemplates_tenant" ON "documentTemplates";
CREATE POLICY "documentTemplates_tenant" ON "documentTemplates"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "feedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "feedback" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "feedback_tenant" ON "feedback";
CREATE POLICY "feedback_tenant" ON "feedback"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "geoAuditReports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "geoAuditReports" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "geoAuditReports_tenant" ON "geoAuditReports";
CREATE POLICY "geoAuditReports_tenant" ON "geoAuditReports"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "growthIntel" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "growthIntel" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "growthIntel_tenant" ON "growthIntel";
CREATE POLICY "growthIntel_tenant" ON "growthIntel"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "inspections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inspections" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "inspections_tenant" ON "inspections";
CREATE POLICY "inspections_tenant" ON "inspections"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "jobs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "jobs_tenant" ON "jobs";
CREATE POLICY "jobs_tenant" ON "jobs"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "leads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "leads" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "leads_tenant" ON "leads";
CREATE POLICY "leads_tenant" ON "leads"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "loyaltyMembers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loyaltyMembers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "loyaltyMembers_tenant" ON "loyaltyMembers";
CREATE POLICY "loyaltyMembers_tenant" ON "loyaltyMembers"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "loyaltyPrograms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loyaltyPrograms" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "loyaltyPrograms_tenant" ON "loyaltyPrograms";
CREATE POLICY "loyaltyPrograms_tenant" ON "loyaltyPrograms"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "marketPlacesSeen" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "marketPlacesSeen" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "marketPlacesSeen_tenant" ON "marketPlacesSeen";
CREATE POLICY "marketPlacesSeen_tenant" ON "marketPlacesSeen"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "mediaAssets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "mediaAssets" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mediaAssets_tenant" ON "mediaAssets";
CREATE POLICY "mediaAssets_tenant" ON "mediaAssets"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "microsites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "microsites" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "microsites_tenant" ON "microsites";
CREATE POLICY "microsites_tenant" ON "microsites"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "missionMoves" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "missionMoves" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "missionMoves_tenant" ON "missionMoves";
CREATE POLICY "missionMoves_tenant" ON "missionMoves"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "missions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "missions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "missions_tenant" ON "missions";
CREATE POLICY "missions_tenant" ON "missions"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notes" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notes_tenant" ON "notes";
CREATE POLICY "notes_tenant" ON "notes"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "offers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "offers" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "offers_tenant" ON "offers";
CREATE POLICY "offers_tenant" ON "offers"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "opportunities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "opportunities" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "opportunities_tenant" ON "opportunities";
CREATE POLICY "opportunities_tenant" ON "opportunities"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "partnerships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "partnerships" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "partnerships_tenant" ON "partnerships";
CREATE POLICY "partnerships_tenant" ON "partnerships"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "properties" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "properties" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "properties_tenant" ON "properties";
CREATE POLICY "properties_tenant" ON "properties"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "pushTokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pushTokens" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pushTokens_tenant" ON "pushTokens";
CREATE POLICY "pushTokens_tenant" ON "pushTokens"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "referrals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "referrals" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "referrals_tenant" ON "referrals";
CREATE POLICY "referrals_tenant" ON "referrals"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "reviewRequests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reviewRequests" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "reviewRequests_tenant" ON "reviewRequests";
CREATE POLICY "reviewRequests_tenant" ON "reviewRequests"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "reviewResponses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reviewResponses" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "reviewResponses_tenant" ON "reviewResponses";
CREATE POLICY "reviewResponses_tenant" ON "reviewResponses"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "reviews" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reviews" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "reviews_tenant" ON "reviews";
CREATE POLICY "reviews_tenant" ON "reviews"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "savedBusinesses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "savedBusinesses" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "savedBusinesses_tenant" ON "savedBusinesses";
CREATE POLICY "savedBusinesses_tenant" ON "savedBusinesses"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "sendingDomains" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sendingDomains" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sendingDomains_tenant" ON "sendingDomains";
CREATE POLICY "sendingDomains_tenant" ON "sendingDomains"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "sequenceEnrolments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sequenceEnrolments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sequenceEnrolments_tenant" ON "sequenceEnrolments";
CREATE POLICY "sequenceEnrolments_tenant" ON "sequenceEnrolments"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "sequenceSteps" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sequenceSteps" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sequenceSteps_tenant" ON "sequenceSteps";
CREATE POLICY "sequenceSteps_tenant" ON "sequenceSteps"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "sequences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sequences" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sequences_tenant" ON "sequences";
CREATE POLICY "sequences_tenant" ON "sequences"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "socialConnections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "socialConnections" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "socialConnections_tenant" ON "socialConnections";
CREATE POLICY "socialConnections_tenant" ON "socialConnections"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "socialPosts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "socialPosts" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "socialPosts_tenant" ON "socialPosts";
CREATE POLICY "socialPosts_tenant" ON "socialPosts"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "strategies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "strategies" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "strategies_tenant" ON "strategies";
CREATE POLICY "strategies_tenant" ON "strategies"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "strategyItems" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "strategyItems" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "strategyItems_tenant" ON "strategyItems";
CREATE POLICY "strategyItems_tenant" ON "strategyItems"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tasks" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tasks_tenant" ON "tasks";
CREATE POLICY "tasks_tenant" ON "tasks"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "vehicleServices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vehicleServices" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vehicleServices_tenant" ON "vehicleServices";
CREATE POLICY "vehicleServices_tenant" ON "vehicleServices"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

ALTER TABLE "vehicles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vehicles" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vehicles_tenant" ON "vehicles";
CREATE POLICY "vehicles_tenant" ON "vehicles"
  USING ("businessId" = current_business_id())
  WITH CHECK ("businessId" = current_business_id());

-- Tables with no businessId are either global (users, industries) or joined through one.
-- They are listed here rather than silently skipped, so the next person knows the
-- omission was a decision:
--   businesses, inspectionItems, partnershipMessages, placesCache, supportChatMessages, supportChatSessions, users
