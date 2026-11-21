-- The figure Claude read from each term, beside his words (the owner, 10-05: old deals' terms stay as
-- words only; comparing by rate or price covers terms recorded from now on). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One new column on dealTerms, null on every round before it. NOTHING IS CHANGED OR TAKEN AWAY, and the
-- statement can be run again without harm. THE CODE NEEDS IT FIRST: every read of dealTerms selects it.

ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "figures" jsonb;
