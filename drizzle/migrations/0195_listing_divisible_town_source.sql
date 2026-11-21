-- WHETHER A SPACE IS DIVISIBLE, AND WHERE ITS TOWN CAME FROM (build-1030 M1 and M2, the owner's order 10-30).
-- M1: a report states "Divisible: No" for a space; the read kept it only among the extras (extras.divisible), so a 13,717 SF space
-- that cannot be divided was judged against a 2,500 to 3,500 SF need by its range. One typed column: true, false, or null when the
-- file does not say. The largest contiguous size already has its typed column ("maxContigSf", 0054); it is not added again.
-- M2: a report with no city column left "town" empty on every row; the town is now filled from the row's ZIP by the US postal table
-- (the zipcodes package, places.ts townForZip) and marked so: "townSource" is "file" or "zip".
-- Additive: two columns on each of the two listing tables. Nothing is moved, filled or dropped here: rows read before this keep
-- extras and an empty town as they are, and read as "not stated" until the owner says yes to the repair list
-- (scripts/repair-contig-divisible-town.ts, listed first, written only with --apply). Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0195_listing_divisible_town_source
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "divisible" boolean;
--> statement-breakpoint
COMMENT ON COLUMN "listings"."divisible" IS 'Whether the space can be divided, as the file states it; null when it does not say (0195, build-1030 M1).';
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "townSource" varchar(8);
--> statement-breakpoint
COMMENT ON COLUMN "listings"."townSource" IS 'Where its town came from: file (the file''s own city) or zip (the US postal table by its ZIP) (0195, build-1030 M2).';
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "divisible" boolean;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "townSource" varchar(8);
