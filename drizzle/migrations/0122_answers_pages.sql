-- THE TEXT OF HIS UPLOADS' PAGES IN THE ANSWERS' VIEWS (L39, the owner's go 10-22: "tell me everything we know about 2040 Rolston Ave"
-- answered from the typed rows only and offered to search the files). answers.v_pages, one row per stored page of an upload
-- (source_pages, 0096): the document's id and name, the page number and its text, read only. A query finds an address or any words in
-- the pages (text ILIKE ...) and names the document and page it came from.
--   The views' owner cram_answers may read "source_pages" (as it reads the other tables, 0097); the table's own row policy still
--   binds it, so the view shows only the business the read is scoped to. A file he took off (removedAt) is not in the view.
--   cram_reader may read the view.
-- DEPENDS ON 0096_upload_pipeline_schema and 0097_answers_by_sql: run them first. Additive: one new view and two grants; no table
-- changed, no data. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0122_answers_pages
GRANT SELECT ON "source_pages" TO cram_answers;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_pages AS
SELECT
  sp."doc_id" AS document_id,
  d."fileName" AS document_name,
  sp."page_no" AS page,
  sp."text" AS text
FROM "source_pages" sp
JOIN "businessDocuments" d ON d."id" = sp."doc_id" AND d."businessId" = sp."business_id"
WHERE d."removedAt" IS NULL;
--> statement-breakpoint
ALTER VIEW answers.v_pages OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_pages TO cram_reader;
