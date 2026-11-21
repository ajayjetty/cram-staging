-- A ROW OF A KEPT RANKING IS TIED TO ITS LISTING BY ID (10-20; the owner's lifecycle order, rule 4: the shortlist keeps its
-- listings by explicit id, never only by an address in words).
--   "searchRankingRows"."listingId": the listing on the market each row shown is, listings.id. Written by score_options with the
--   ranking it keeps (scoreWork.ts, rankingKept.ts). A row kept before stays as it is (null).
-- Additive only: one nullable column with its foreign key and one index; nothing is dropped, renamed, deleted or rewritten.
-- Safe to run twice (IF NOT EXISTS).
-- Run: npx tsx scripts/db-migrate.ts --only 0077_ranking_rows_listing
ALTER TABLE "searchRankingRows" ADD COLUMN IF NOT EXISTS "listingId" integer REFERENCES "listings"("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "search_ranking_rows_listing_idx" ON "searchRankingRows" USING btree ("listingId");
