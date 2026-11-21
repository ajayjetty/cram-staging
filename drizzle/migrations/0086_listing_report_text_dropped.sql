-- DESTRUCTIVE, THE OWNER'S YES (10-21: "the fix is to remove them so the typed column is the only place a value lives. Do that
-- then."): the listing's text copies of its rent, basis, sizes and contiguous sizes, under the report reader's names, leave
-- both of his listing tables (listings, listingHistory). Each value lives in its typed column: rentMin, rentMax, rentUnit,
-- rentMonthMin, rentMonthMax, leaseBasis, sfMin, sfMax, maxContigSf. reportRentPrinted (the rent words as printed) was the last
-- one written; the other seven no read has written since 10-18 and nothing reads. The code that no longer writes them is in
-- before this runs. Kept: reportPage, reportListing, reportPlace (where a row is in its report), reportWhole, reportState,
-- reportScanned (not values of the listing).
--   1. BACKUP FIRST, IN THE DATABASE: each table's eight columns, with the row's id, its business and the moment, into
--      "reportTextBackup0086_<table>". Moved, never deleted (rule 5); nothing reads them.
--   2. The eight columns dropped from each table.
-- Safe to run twice: each copy is made only while its columns are there, and each column is dropped only if it exists.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0086_listing_report_text_dropped
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'listings' AND column_name = 'reportRentPrinted') THEN
    EXECUTE 'CREATE TABLE IF NOT EXISTS "reportTextBackup0086_listings" AS SELECT "id", "businessId", "reportRentTyped", "reportRentPrinted", "reportFloorContig", "reportBldgContig", "reportListingSize", "reportAvailMin", "reportAvailMax", "reportBasis", now() AS "copiedAt" FROM "listings" WHERE "reportRentTyped" IS NOT NULL OR "reportRentPrinted" IS NOT NULL OR "reportFloorContig" IS NOT NULL OR "reportBldgContig" IS NOT NULL OR "reportListingSize" IS NOT NULL OR "reportAvailMin" IS NOT NULL OR "reportAvailMax" IS NOT NULL OR "reportBasis" IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'listingHistory' AND column_name = 'reportRentPrinted') THEN
    EXECUTE 'CREATE TABLE IF NOT EXISTS "reportTextBackup0086_listingHistory" AS SELECT "id", "businessId", "reportRentTyped", "reportRentPrinted", "reportFloorContig", "reportBldgContig", "reportListingSize", "reportAvailMin", "reportAvailMax", "reportBasis", now() AS "copiedAt" FROM "listingHistory" WHERE "reportRentTyped" IS NOT NULL OR "reportRentPrinted" IS NOT NULL OR "reportFloorContig" IS NOT NULL OR "reportBldgContig" IS NOT NULL OR "reportListingSize" IS NOT NULL OR "reportAvailMin" IS NOT NULL OR "reportAvailMax" IS NOT NULL OR "reportBasis" IS NOT NULL';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "listings" DROP COLUMN IF EXISTS "reportRentTyped";
--> statement-breakpoint
ALTER TABLE "listings" DROP COLUMN IF EXISTS "reportRentPrinted";
--> statement-breakpoint
ALTER TABLE "listings" DROP COLUMN IF EXISTS "reportFloorContig";
--> statement-breakpoint
ALTER TABLE "listings" DROP COLUMN IF EXISTS "reportBldgContig";
--> statement-breakpoint
ALTER TABLE "listings" DROP COLUMN IF EXISTS "reportListingSize";
--> statement-breakpoint
ALTER TABLE "listings" DROP COLUMN IF EXISTS "reportAvailMin";
--> statement-breakpoint
ALTER TABLE "listings" DROP COLUMN IF EXISTS "reportAvailMax";
--> statement-breakpoint
ALTER TABLE "listings" DROP COLUMN IF EXISTS "reportBasis";
--> statement-breakpoint
ALTER TABLE "listingHistory" DROP COLUMN IF EXISTS "reportRentTyped";
--> statement-breakpoint
ALTER TABLE "listingHistory" DROP COLUMN IF EXISTS "reportRentPrinted";
--> statement-breakpoint
ALTER TABLE "listingHistory" DROP COLUMN IF EXISTS "reportFloorContig";
--> statement-breakpoint
ALTER TABLE "listingHistory" DROP COLUMN IF EXISTS "reportBldgContig";
--> statement-breakpoint
ALTER TABLE "listingHistory" DROP COLUMN IF EXISTS "reportListingSize";
--> statement-breakpoint
ALTER TABLE "listingHistory" DROP COLUMN IF EXISTS "reportAvailMin";
--> statement-breakpoint
ALTER TABLE "listingHistory" DROP COLUMN IF EXISTS "reportAvailMax";
--> statement-breakpoint
ALTER TABLE "listingHistory" DROP COLUMN IF EXISTS "reportBasis";
