-- WHOSE FIGURE THE LARGEST CONTIGUOUS SIZE IS (plan 11-02, step 5; the desk's ruling: "Building Contig SF from the file may be each
-- suite's contiguous size, labeled as the building's figure"; rule 14: a new kind of value is a new typed column). Beside
-- "maxContigSf" (0054), "maxContigSfOf": suite (the suite's own), floor (its floor's) or building (its building's). None (every row
-- kept before 0221) is not stated: no row changes meaning. Additive: one nullable column with its CHECK on each of the two listing
-- tables, no row changed. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0221_listing_contig_of
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "maxContigSfOf" varchar(8);
--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_max_contig_sf_of_check') THEN ALTER TABLE "listings" ADD CONSTRAINT listings_max_contig_sf_of_check CHECK ("maxContigSfOf" IS NULL OR "maxContigSfOf" IN ('suite', 'floor', 'building')); END IF; END $$;
--> statement-breakpoint
COMMENT ON COLUMN "listings"."maxContigSfOf" IS 'Whose figure maxContigSf is: suite, floor or building; null when not stated (0221, plan 11-02 step 5).';
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "maxContigSfOf" varchar(8);
--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listing_history_max_contig_sf_of_check') THEN ALTER TABLE "listingHistory" ADD CONSTRAINT listing_history_max_contig_sf_of_check CHECK ("maxContigSfOf" IS NULL OR "maxContigSfOf" IN ('suite', 'floor', 'building')); END IF; END $$;
