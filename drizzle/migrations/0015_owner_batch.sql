-- The waiting database changes, in one migration (Improvement 44). The owner runs it:
--   npx tsx scripts/db-migrate.ts
-- Additive and idempotent: five new columns, three indexes and one new table. No existing column
-- or row changes, except that the published feature list's rows move from the reserved business
-- id 0 in "capabilityGaps" to their own table (production had none there on 09-30).
-- Nothing reads the new columns until the code that uses them is pushed AFTER this has run:
-- a column named in the schema file before it exists breaks every read of its table.

-- 1. The weekly send cap ("one email a week at most"): {count, perDays} on the business.
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sendCap" jsonb;
--> statement-breakpoint
-- 2. Membership renewal. The column has been on production since the venue work; kept here so
--    every database has it, with the index the daily renewal check reads.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "membershipEndsAt" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customers_membership_ends_idx" ON "customers" ("businessId", "membershipEndsAt") WHERE "membershipEndsAt" IS NOT NULL;
--> statement-breakpoint
-- 3. A to-do assigned to a named person (the team on the profile has names, not login ids).
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "assignedName" varchar(120);
--> statement-breakpoint
-- 4. The turn each model call belongs to: the exact cost of one message, not a time window.
ALTER TABLE "aiUsage" ADD COLUMN IF NOT EXISTS "turnId" varchar(64);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "aiUsage_turn_idx" ON "aiUsage" ("turnId") WHERE "turnId" IS NOT NULL;
--> statement-breakpoint
-- 5. Each listing row's own words (the owner, by the desk, 09-30 night). The listings table keeps
--    each row's facts normalised ("fields"); this keeps the row as the export wrote it, each
--    heading with its cell, word for word, so a fact can be shown with the source's own words.
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "asWritten" jsonb;
--> statement-breakpoint
-- 5b. The support screens read notes by their subject type across accounts (New feature 59):
--     an index, so a staff page left open does not scan the whole table every few seconds.
CREATE INDEX IF NOT EXISTS "notes_subject_type_idx" ON "notes" ("subjectType", "businessId");
--> statement-breakpoint
-- 6. The published feature list in a table of its own. It has no business: every account
--    reads it, only our team writes it. An account's vote stays its own row in "capabilityGaps".
CREATE TABLE IF NOT EXISTS "publishedFeatures" (
  "id" serial PRIMARY KEY NOT NULL,
  "topic" varchar(200) NOT NULL,
  "title" text NOT NULL,
  "line" text,
  "status" varchar(16) DEFAULT 'planned' NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "publishedFeatures_topic_uq" ON "publishedFeatures" ("topic");
--> statement-breakpoint
INSERT INTO "publishedFeatures" ("topic", "title", "line", "status", "createdAt", "updatedAt")
  SELECT "topic", "asked", "ran", "status", "createdAt", "updatedAt" FROM "capabilityGaps" WHERE "businessId" = 0
  ON CONFLICT ("topic") DO NOTHING;
--> statement-breakpoint
DELETE FROM "capabilityGaps" WHERE "businessId" = 0;
