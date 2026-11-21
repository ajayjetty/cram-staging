-- The $0.50 rent floor is taken off (10-07). Migration 0024 made the listings table refuse a monthly rent
-- under 0.50 a square foot (the owner, 10-05: such a rent is a misread). Real rents sit under it: two
-- Fremont industrial listings at $0.39 and $0.14 NNN were stored with no rent. The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One constraint dropped on listings. NOTHING IS CHANGED OR TAKEN AWAY in any row, and the statement can
-- be run again without harm. THE CODE NEEDS IT FIRST: it stores a rent as the file gives it, and with the
-- constraint still on, a file holding a rent under 0.50 could not be saved. Rents that 0024 set aside
-- (fields.rentMisread) come back when their file is read again from its stored text, which the code does
-- by itself, once, in the background (listingsTable.ts READER 9).

ALTER TABLE "listings" DROP CONSTRAINT IF EXISTS "listings_rent_floor";
