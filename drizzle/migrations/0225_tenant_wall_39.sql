-- The wall for the 39 tables that had no rule (MASTER 11-03 item 2.9, case T; IMPACT-2.9, passed by the checker). The owner runs it, on his
-- yes, after the backup (rule 11): backup/migrate-one.sh 0225.
--
-- scripts/tenant-check.ts found 39 of 232 tables with no rule (the two-account gate run on 483d36904). With TENANT_RLS=on (live) their
-- rows were not walled at the database. Each gets the rule its readers call for (plan-1103/impact-2.9/readers-39.md), in the shapes
-- 0003 and 0016 already write:
--   own        36 tables: rows whose "businessId" is the current business, to read and to write (every scoped reader filters on it);
--   ownOrNone  chatRounds: as own to read; a row with no business may be written (aiUsage's shape); its one writer runs outside scope;
--   shared     parser_cache: no account's data; every account reads and writes it (placesCache's shape);
--   platform   storageQuarantine: ours alone; a scoped connection reads and writes nothing (supportChatSessions' shape).
--
-- IT CHANGES NOTHING BY ITSELF for the app's own login, which bypasses every policy; it applies when a request runs as cram_app
-- (TENANT_RLS=on). No row changes. No column changes. Every statement can be run again without harm.
--
-- Written from server/tenantPolicies.ts WALL_39_RULES; scripts/check-wall-1103.ts fails if this file and that list differ.
ALTER TABLE "carryItems" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "carryItems" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "carryItems_tenant" ON "carryItems";
--> statement-breakpoint
CREATE POLICY "carryItems_tenant" ON "carryItems" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "carryRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "carryRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "carryRecords_tenant" ON "carryRecords";
--> statement-breakpoint
CREATE POLICY "carryRecords_tenant" ON "carryRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "clientTalkEntries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "clientTalkEntries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "clientTalkEntries_tenant" ON "clientTalkEntries";
--> statement-breakpoint
CREATE POLICY "clientTalkEntries_tenant" ON "clientTalkEntries" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "clientTalkRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "clientTalkRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "clientTalkRecords_tenant" ON "clientTalkRecords";
--> statement-breakpoint
CREATE POLICY "clientTalkRecords_tenant" ON "clientTalkRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "clientTalkTerms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "clientTalkTerms" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "clientTalkTerms_tenant" ON "clientTalkTerms";
--> statement-breakpoint
CREATE POLICY "clientTalkTerms_tenant" ON "clientTalkTerms" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "closingRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "closingRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "closingRecords_tenant" ON "closingRecords";
--> statement-breakpoint
CREATE POLICY "closingRecords_tenant" ON "closingRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "closingStepFiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "closingStepFiles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "closingStepFiles_tenant" ON "closingStepFiles";
--> statement-breakpoint
CREATE POLICY "closingStepFiles_tenant" ON "closingStepFiles" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "closingSteps" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "closingSteps" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "closingSteps_tenant" ON "closingSteps";
--> statement-breakpoint
CREATE POLICY "closingSteps_tenant" ON "closingSteps" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "entityAttributeDefs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "entityAttributeDefs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "entityAttributeDefs_tenant" ON "entityAttributeDefs";
--> statement-breakpoint
CREATE POLICY "entityAttributeDefs_tenant" ON "entityAttributeDefs" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "entityAttributeValues" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "entityAttributeValues" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "entityAttributeValues_tenant" ON "entityAttributeValues";
--> statement-breakpoint
CREATE POLICY "entityAttributeValues_tenant" ON "entityAttributeValues" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "exchangeItems" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "exchangeItems" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "exchangeItems_tenant" ON "exchangeItems";
--> statement-breakpoint
CREATE POLICY "exchangeItems_tenant" ON "exchangeItems" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "exchangeRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "exchangeRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "exchangeRecords_tenant" ON "exchangeRecords";
--> statement-breakpoint
CREATE POLICY "exchangeRecords_tenant" ON "exchangeRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "followUpRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "followUpRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "followUpRecords_tenant" ON "followUpRecords";
--> statement-breakpoint
CREATE POLICY "followUpRecords_tenant" ON "followUpRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "intakeItems" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "intakeItems" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "intakeItems_tenant" ON "intakeItems";
--> statement-breakpoint
CREATE POLICY "intakeItems_tenant" ON "intakeItems" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "intakeRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "intakeRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "intakeRecords_tenant" ON "intakeRecords";
--> statement-breakpoint
CREATE POLICY "intakeRecords_tenant" ON "intakeRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "leadNotes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leadNotes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leadNotes_tenant" ON "leadNotes";
--> statement-breakpoint
CREATE POLICY "leadNotes_tenant" ON "leadNotes" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "leadRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leadRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leadRecords_tenant" ON "leadRecords";
--> statement-breakpoint
CREATE POLICY "leadRecords_tenant" ON "leadRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "leadSteps" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leadSteps" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leadSteps_tenant" ON "leadSteps";
--> statement-breakpoint
CREATE POLICY "leadSteps_tenant" ON "leadSteps" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "leadTerms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leadTerms" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leadTerms_tenant" ON "leadTerms";
--> statement-breakpoint
CREATE POLICY "leadTerms_tenant" ON "leadTerms" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "leasingProspectNotes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leasingProspectNotes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leasingProspectNotes_tenant" ON "leasingProspectNotes";
--> statement-breakpoint
CREATE POLICY "leasingProspectNotes_tenant" ON "leasingProspectNotes" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "leasingProspects" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leasingProspects" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leasingProspects_tenant" ON "leasingProspects";
--> statement-breakpoint
CREATE POLICY "leasingProspects_tenant" ON "leasingProspects" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "leasingRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leasingRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leasingRecords_tenant" ON "leasingRecords";
--> statement-breakpoint
CREATE POLICY "leasingRecords_tenant" ON "leasingRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "leasingShowings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leasingShowings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leasingShowings_tenant" ON "leasingShowings";
--> statement-breakpoint
CREATE POLICY "leasingShowings_tenant" ON "leasingShowings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "listingChecks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "listingChecks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "listingChecks_tenant" ON "listingChecks";
--> statement-breakpoint
CREATE POLICY "listingChecks_tenant" ON "listingChecks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "moveInDeductions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "moveInDeductions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "moveInDeductions_tenant" ON "moveInDeductions";
--> statement-breakpoint
CREATE POLICY "moveInDeductions_tenant" ON "moveInDeductions" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "moveInItems" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "moveInItems" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "moveInItems_tenant" ON "moveInItems";
--> statement-breakpoint
CREATE POLICY "moveInItems_tenant" ON "moveInItems" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "moveInRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "moveInRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "moveInRecords_tenant" ON "moveInRecords";
--> statement-breakpoint
CREATE POLICY "moveInRecords_tenant" ON "moveInRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "ourCommissionRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ourCommissionRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "ourCommissionRecords_tenant" ON "ourCommissionRecords";
--> statement-breakpoint
CREATE POLICY "ourCommissionRecords_tenant" ON "ourCommissionRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "ownerFiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ownerFiles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "ownerFiles_tenant" ON "ownerFiles";
--> statement-breakpoint
CREATE POLICY "ownerFiles_tenant" ON "ownerFiles" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "repeatJobRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "repeatJobRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "repeatJobRecords_tenant" ON "repeatJobRecords";
--> statement-breakpoint
CREATE POLICY "repeatJobRecords_tenant" ON "repeatJobRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "searchRankings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searchRankings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searchRankings_tenant" ON "searchRankings";
--> statement-breakpoint
CREATE POLICY "searchRankings_tenant" ON "searchRankings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "signatureBlocks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "signatureBlocks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "signatureBlocks_tenant" ON "signatureBlocks";
--> statement-breakpoint
CREATE POLICY "signatureBlocks_tenant" ON "signatureBlocks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "signatureRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "signatureRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "signatureRecords_tenant" ON "signatureRecords";
--> statement-breakpoint
CREATE POLICY "signatureRecords_tenant" ON "signatureRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "signatureWords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "signatureWords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "signatureWords_tenant" ON "signatureWords";
--> statement-breakpoint
CREATE POLICY "signatureWords_tenant" ON "signatureWords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "teamMembers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "teamMembers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "teamMembers_tenant" ON "teamMembers";
--> statement-breakpoint
CREATE POLICY "teamMembers_tenant" ON "teamMembers" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "workHandoffs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "workHandoffs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "workHandoffs_tenant" ON "workHandoffs";
--> statement-breakpoint
CREATE POLICY "workHandoffs_tenant" ON "workHandoffs" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "chatRounds" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "chatRounds" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "chatRounds_tenant" ON "chatRounds";
--> statement-breakpoint
CREATE POLICY "chatRounds_tenant" ON "chatRounds" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id() OR "businessId" IS NULL);
--> statement-breakpoint
ALTER TABLE "parser_cache" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "parser_cache" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "parser_cache_tenant" ON "parser_cache";
--> statement-breakpoint
CREATE POLICY "parser_cache_tenant" ON "parser_cache" USING (true) WITH CHECK (true);
--> statement-breakpoint
ALTER TABLE "storageQuarantine" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "storageQuarantine" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "storageQuarantine_tenant" ON "storageQuarantine";
--> statement-breakpoint
CREATE POLICY "storageQuarantine_tenant" ON "storageQuarantine" USING (false) WITH CHECK (false);
