-- A LISTING BELONGS TO THE LISTING, NOT TO A FILE (the owner, 10-21: "listing belongs to listing, not a document"; "listing can be
-- updated"). A market listing is its own record, made and changed by change_record from his words and by his files alike, through
-- the one write path (listingsTable.ts writeListingRows); each reading on its history carries where it came from.
--   1. "listingHistory"."documentId" and "fileName": NOT NULL dropped. A reading he stated in chat has no file.
--   2. "listingHistory"."source": 'file' or 'chat', typed; every row on file now is a file's, so the default fills them as 'file'.
--   3. "listingHistory"."changeKey": the change set a chat reading was written under (recordChanges."idempotencyKey").
--   4. "listings"."notInFileId" and "notInFileAt": the file read again that no longer lists it, and when (a typed fact Claude
--      reads; the import no longer takes a listing off because no file holds it).
-- Additive only: no row is changed, moved or deleted; every value stays as it is. Safe to run twice.
-- Run: npx tsx scripts/db-migrate.ts --only 0081_listing_source
ALTER TABLE "listingHistory" ALTER COLUMN "documentId" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "listingHistory" ALTER COLUMN "fileName" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "source" varchar(8) NOT NULL DEFAULT 'file';
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "changeKey" varchar(64);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "notInFileId" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "notInFileAt" timestamp with time zone;
