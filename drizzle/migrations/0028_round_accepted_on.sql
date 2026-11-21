-- A round's own "accepted on" date (the owner, 10-08: "ye add the column"). The realtor read the day a round
-- was typed in as the day the deal was accepted: a round had no date of its own. The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One new column on dealTerms, a date that may be empty, empty on every round until Claude sets it from the
-- signed agreement or his words. NOTHING IS CHANGED OR TAKEN AWAY, and the statement can be run again without
-- harm. THE CODE NEEDS IT FIRST: every read of a deal's rounds selects it.

ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "acceptedOn" date;
