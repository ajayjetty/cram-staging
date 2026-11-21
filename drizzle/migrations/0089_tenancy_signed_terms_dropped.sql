-- DESTRUCTIVE, THE OWNER'S YES (10-21, D11: "signedTerms is kept as a JSON object. Keep only said values, in columns"): the JSON copy
-- of a deal's agreed terms leaves the tenancies table. The terms live typed on the deal's round (dealTerms), and the tenancy is
-- tied to the deal (signedDealId). The code that no longer writes or reads it is in before this runs.
--   1. BACKUP FIRST, IN THE DATABASE: every tenancy's signedTerms, with its id, its business and the moment, into
--      "tenancySignedTermsBackup0089". Moved, never deleted (rule 5); nothing reads it.
--   2. The column dropped.
-- Safe to run twice: the copy is made only while the column is there, and it is dropped only if it exists.
-- Run by the owner, AFTER this code is live: npx tsx scripts/db-migrate.ts --only 0089_tenancy_signed_terms_dropped
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'tenancies' AND column_name = 'signedTerms') THEN
    EXECUTE 'CREATE TABLE IF NOT EXISTS "tenancySignedTermsBackup0089" AS SELECT "id", "businessId", "signedTerms", now() AS "copiedAt" FROM "tenancies" WHERE "signedTerms" IS NOT NULL';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "tenancies" DROP COLUMN IF EXISTS "signedTerms";
