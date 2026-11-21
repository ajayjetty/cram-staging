-- Each deal shows its own stages (the owner, 10-06): the deal's place on its kind's stage list and a
-- short history of moves, set by Claude's set_deal_stage or from the deal page. The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One new column on deals, null on every deal until a stage is set. NOTHING IS CHANGED OR TAKEN AWAY,
-- and the statement can be run again without harm. THE CODE NEEDS IT FIRST: every read of deals selects it.

ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "stageTrack" jsonb;
