-- A contact keeps an address (the test lane, 10-06: a company that moved had nowhere on its contact
-- for the new address, so it went in the notes). Set by Claude's add_customer, update_customer or
-- change_record, as he says it; nothing reads its parts. The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One new column on customers, null on every contact until an address is given. NOTHING IS CHANGED OR
-- TAKEN AWAY, and the statement can be run again without harm. THE CODE NEEDS IT FIRST: every read of
-- contacts selects it.

ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "address" text;
