-- THE SAME SPACE AS ANOTHER LISTING, MARKED (the owner's yes, 10-21, #70: "what duplicates merge yes sure lets do that"). A listing
-- the same space as an older one of his (sameSpace.ts rule 3: the same address and ZIP, the same size, no other part that
-- differs where both state it) is marked with the listing kept and the moment: in no list, count or match from then on; the
-- import writes a reading of it to the kept listing. Marked by scripts/mark-listing-twins.ts, run by the owner.
-- Additive only: two new columns, empty on every row; no row is changed, moved or deleted. Safe to run twice.
-- Run: npx tsx scripts/db-migrate.ts --only 0083_listing_same_as
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sameAsId" integer REFERENCES "listings"("id");
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sameAsAt" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listings_same_as_idx" ON "listings" ("sameAsId") WHERE "sameAsId" IS NOT NULL;
