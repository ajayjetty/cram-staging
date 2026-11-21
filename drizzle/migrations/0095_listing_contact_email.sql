-- A LISTING'S CONTACT EMAIL, TYPED (the bridge run of 10-22, F7/10: a report's broker email had no field of the listing, so it was
-- kept as words, and email_person refused the address as "not in what you said and not on file").
--   1. "listings"."contactEmail": the listing contact's email address, varchar(320), as an address.
--   2. "listingHistory"."contactEmail": the same, as each file stated it.
-- Additive: two new empty columns; nothing is moved, changed or dropped. Safe to run twice. Run BEFORE the code that writes it goes
-- live: until then the write of a listing names a column the table does not have.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0095_listing_contact_email
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "contactEmail" varchar(320);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "contactEmail" varchar(320);
