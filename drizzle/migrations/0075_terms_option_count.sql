-- HOW MANY OPTIONS A ROUND OF TERMS GIVES, TYPED (10-20; the owner's rule 14: a new kind of value is a new column).
--   "dealTerms"."optionPeriodCount": "two 5-year options" is optionPeriodValue 5, optionPeriodUnit years, optionPeriodCount 2.
--   Until now the 2 lived only in his words (optionPeriod), so no reader could count the options a deal gives.
--   Written by the round's store (entities/termsRound.ts optionPeriodCount) from the count Claude passes with the figure.
-- Additive only: one column added, nullable; nothing is dropped, renamed, deleted or rewritten; every row keeps every value.
-- Safe to run twice (IF NOT EXISTS).
-- Run: npx tsx scripts/db-migrate.ts --only 0075_terms_option_count
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionPeriodCount" integer;
