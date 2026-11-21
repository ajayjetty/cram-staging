-- THE FIXED WORD LISTS GROW, PER BUSINESS (the owner's yes, 10-21, item 10): a word a list of his did not have is kept the first
-- time a record of his is written with it, with who and when, and offered from then on (entities/openLists.ts). For a lease
-- basis, what it means is typed beside it (who pays the taxes, the insurance, the common area costs and the structure).
--   1. The table "vocabularyWords", one row per business, list and word, under the account's row security like every record.
-- Additive: nothing is moved or dropped. Safe to run twice. Run BEFORE the code that writes it goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0092_vocabulary_words
CREATE TABLE IF NOT EXISTS "vocabularyWords" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "list" varchar(48) NOT NULL,
  "value" varchar(64) NOT NULL,
  "said" text,
  "tenantPaysTaxes" boolean,
  "tenantPaysInsurance" boolean,
  "tenantPaysCommonArea" boolean,
  "tenantPaysStructure" boolean,
  "firstKind" varchar(64),
  "firstRecordId" integer,
  "addedBy" integer,
  "changeKey" varchar(80),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "vocabularyWords_business_list_value_uq" ON "vocabularyWords" ("businessId", "list", "value");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "vocabularyWords" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "vocabularyWords_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "vocabularyWords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "vocabularyWords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "vocabularyWords_tenant" ON "vocabularyWords";
--> statement-breakpoint
CREATE POLICY "vocabularyWords_tenant" ON "vocabularyWords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- 2. Each open list's columns take a word as long as the words table does (64): a new word is never refused for its length
--    where the list's own words were short ("single", "ada"). Widening a varchar moves no row.
ALTER TABLE "listings" ALTER COLUMN "leaseBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "listingHistory" ALTER COLUMN "leaseBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "listingChecks" ALTER COLUMN "rateBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "searchSays" ALTER COLUMN "rentStructure" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "searchSays" ALTER COLUMN "budgetStructure" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "searches" ALTER COLUMN "rentBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "searches" ALTER COLUMN "budgetBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "deliverableRequirements" ALTER COLUMN "rentBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "deliverableRequirements" ALTER COLUMN "budgetBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "tenancies" ALTER COLUMN "rentRateBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "dealTerms" ALTER COLUMN "baseRateBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "dealTerms" ALTER COLUMN "optionRateBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "deals" ALTER COLUMN "askingBasis" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "deals" ALTER COLUMN "spaceType" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "deals" ALTER COLUMN "powerPhase" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "deals" ALTER COLUMN "restroomKind" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "properties" ALTER COLUMN "propertyType" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "repairs" ALTER COLUMN "trade" TYPE varchar(64);
--> statement-breakpoint
ALTER TABLE "repeatJobRecords" ALTER COLUMN "trade" TYPE varchar(64);
