-- What a round was before a later round overtook it (the test lane's night #47, 10-12: undo_round removed the last
-- round, and the round before it stayed "superseded", so a deal whose offer was "Sent today" read "Overtaken, no longer
-- on the table"). Kept on the round that overtook it; undo_round puts it back (server/verticals/realestate/changeWork.ts).
-- The owner runs it on live:
--   npx tsx scripts/db-migrate.ts
--
-- One new column on dealTerms, null on every round written before it. NOTHING IS CHANGED OR TAKEN AWAY, and the
-- statement can be run again without harm. THE CODE NEEDS IT FIRST: every read of the rounds selects it.

ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "overtookStatus" varchar(16);
