-- SOURCE TRUST (plan item c, the owner's order 10-24: "my own words win, a newer report wins, a broker's own flyer beats an aggregator
-- report of the same or older date"; same-date conflicts across files flagged). Two typed facts:
--   listingHistory."sourceKind": what kind of file a reading is from, from what Claude named the file (businessDocuments.kind):
--     'report' (market_export) or 'broker_flyer' (brochure). Null for a reading he said in chat. Old readings are given it from their
--     file's kind as already named; a file named neither gets none.
--   listings."sameDayDiffer" / "sameDayDifferDocId": the typed fields two files of the same day disagree on, and the other file.
-- DEPENDS ON 0081 and 0128. Additive: three columns and a backfill of the first from the files' own kind; nothing deleted. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0187_source_trust
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "sourceKind" varchar(16);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sameDayDiffer" text[];
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sameDayDifferDocId" integer;
--> statement-breakpoint
UPDATE "listingHistory" h SET "sourceKind" = CASE d."kind" WHEN 'market_export' THEN 'report' WHEN 'brochure' THEN 'broker_flyer' END
FROM "businessDocuments" d
WHERE d."id" = h."documentId" AND d."businessId" = h."businessId" AND h."sourceKind" IS NULL AND d."kind" IN ('market_export', 'brochure');
