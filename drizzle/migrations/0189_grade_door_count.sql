-- GRADE-LEVEL DOORS AS A COUNT (Stable 1.0 item 2, the owner's order 10-29: a client needing at least one grade-level door was shown a space
-- with "None" as meeting it: the doors were kept only in words, listings."gradeDoors"). One typed column beside the words: the count the
-- report's read states, 0 when it says none, null when it does not say. The words column is kept as it is; nothing is backfilled from words
-- (rule 4): a listing read before this reads its count as not stated until its report is read again.
-- The same column on each kept snapshot of a listing (listingHistory), as every other fact of a listing's reading is.
-- AND THE BANDS SAID ON A CLIENT'S SIZE AND RENT, ON EACH SAY ("give or take 5%"): a say is read again from its own columns, and the
-- band was not among them, so a 5% rent band was lost on reading (searchSays."sizeTolerancePct", "rentTolerancePct", percent).
-- Additive: one column on each of the two listing tables, two on searchSays. Safe to run twice. Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0189_grade_door_count
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "gradeDoorCount" integer;
--> statement-breakpoint
COMMENT ON COLUMN "listings"."gradeDoorCount" IS 'How many grade-level doors the report states for the space: 0 when it says none; null when it does not say (Stable 1.0 item 2).';
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "gradeDoorCount" integer;
--> statement-breakpoint
ALTER TABLE "searchSays" ADD COLUMN IF NOT EXISTS "sizeTolerancePct" numeric(5,2);
--> statement-breakpoint
ALTER TABLE "searchSays" ADD COLUMN IF NOT EXISTS "rentTolerancePct" numeric(5,2);
