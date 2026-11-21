-- Read a lease and keep its terms (New feature 72). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- Two columns on a tenancy: the terms read from its signed lease (each value with the lease's
-- own words and page) and which upload is that lease. Both empty until a lease is read.
--
-- NOTHING IS CHANGED OR TAKEN AWAY. No row changes. Every statement can be run again without
-- harm. THE CODE NEEDS IT FIRST: the new code reads these columns, so this runs before the
-- code that reads them goes live.

ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "terms" jsonb;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "leaseDocumentId" integer;
