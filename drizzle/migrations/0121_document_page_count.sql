-- A FILE'S OWN PAGE COUNT, TYPED (L14, the owner's go 10-22: a report over about 20 pages that is read and saved in the background is
-- not sent whole into the reply turn; a brochure, a lease or a form still is). businessDocuments."pageCount": the PDF's pages as the
-- PDF counts them, written at upload (documents.ts extractDocumentTextAndPages). Null for a file with no pages of its own.
--   Backfill: a document whose pages are stored (source_pages, one row per page, 0096) takes that count, only where the column is
--   empty. Nothing else changes; nothing is deleted.
-- Additive: one new column and a fill of it. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0121_document_page_count
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "pageCount" integer;
--> statement-breakpoint
UPDATE "businessDocuments" d SET "pageCount" = p.n
  FROM (SELECT "doc_id", "business_id", count(*)::int AS n FROM "source_pages" GROUP BY "doc_id", "business_id") p
  WHERE p."doc_id" = d."id" AND p."business_id" = d."businessId" AND d."pageCount" IS NULL;
