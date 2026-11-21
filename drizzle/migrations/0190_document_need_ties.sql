-- A DOCUMENT'S COPY OF A NAMED NEED KEEPS ITS TIE TO A LISTING FIELD (Stable 1.0 item 2, the build lane's before and after, 10-29: with
-- loading tied to the door count, "at least 1 grade-level door", every survey read "requirement changed after it was made"). A survey and a
-- client page keep the needs they were made for, and their named needs had no columns for the tie, so the copy dropped it and never matched
-- the search again. The same five columns the search's own named needs have (searchFeatureNeeds, 0069).
-- Additive: five columns on deliverableRequirementFeatures, nothing backfilled. A copy kept before this has no tie; it is compared with
-- the search by the need itself, as before (documentSources.ts nowAsCopyHeld), so no older document is newly marked out of date.
-- Safe to run twice. Run BEFORE the code that writes them, after 0189.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0190_document_need_ties
ALTER TABLE "deliverableRequirementFeatures" ADD COLUMN IF NOT EXISTS "field" varchar(160);
--> statement-breakpoint
ALTER TABLE "deliverableRequirementFeatures" ADD COLUMN IF NOT EXISTS "test" varchar(16);
--> statement-breakpoint
ALTER TABLE "deliverableRequirementFeatures" ADD COLUMN IF NOT EXISTS "valueNumber" double precision;
--> statement-breakpoint
ALTER TABLE "deliverableRequirementFeatures" ADD COLUMN IF NOT EXISTS "valueText" text;
--> statement-breakpoint
ALTER TABLE "deliverableRequirementFeatures" ADD COLUMN IF NOT EXISTS "valueBool" boolean;
