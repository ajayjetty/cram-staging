-- THE BUILDINGS PRINTED ON EACH PAGE, KEPT AS A LINK, AND ON THE PAGE'S ROW (FIX3 T7, the owner's choice (a) 10-31: "each v_pages row
-- carries the buildings printed on it, typed from the listings whose page it is, and the page text stays whole"; the desk's yes 10-31 to
-- a link table, since a view the model's SQL reads may not read the listings: the owner's M6 order 10-30). A page of a report can hold a
-- park's listing with spaces at several addresses and another building's overview; a read of the page by one address got the whole page
-- with nothing to say whose text is whose.
--   "pageBuildings": one row per page of an upload and building it prints: the building (a property) of each listing a reading of that
--   upload read from that page (listingHistory documentId and sourcePage, the listing by its propertyKey, its building by its
--   propertyId). Written by the upload's save from the readings it saves (pageBuildings.ts), never from the page's words; a link no
--   longer read (a listing moved to its own building) is marked removedAt, never deleted (rule 5). The repair
--   scripts/repair-1031-page-buildings.ts fills it for uploads already on file, the same way.
--   answers.v_pages keeps its four columns, whole, and adds building_ids and building_addresses (each page's buildings by #id and
--   address, in the same order) and page_building_ids (the links, by #id: a relation view carries the id of each record it reads). It
--   reads pageBuildings and properties only.
-- Additive: one new table with its tenant wall, and the view gains three columns at its end; no table changed, no row touched. Safe to
-- run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0216_page_buildings
CREATE TABLE IF NOT EXISTS "pageBuildings" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "documentId" integer NOT NULL,
  "pageNo" integer NOT NULL,
  "propertyId" integer NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "page_buildings_live_uq" ON "pageBuildings" ("documentId", "pageNo", "propertyId") WHERE "removedAt" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "page_buildings_business_doc_idx" ON "pageBuildings" ("businessId", "documentId", "pageNo");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "pageBuildings" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "pageBuildings_id_seq" TO cram_app;
--> statement-breakpoint
GRANT SELECT ON "pageBuildings" TO cram_answers;
--> statement-breakpoint
ALTER TABLE "pageBuildings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageBuildings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "page_buildings_tenant" ON "pageBuildings";
--> statement-breakpoint
CREATE POLICY "page_buildings_tenant" ON "pageBuildings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_pages AS
SELECT
  sp."doc_id" AS document_id,
  d."fileName" AS document_name,
  sp."page_no" AS page,
  sp."text" AS text,
  coalesce(b.ids, '{}'::integer[]) AS building_ids,
  coalesce(b.addresses, '{}'::text[]) AS building_addresses,
  coalesce(b.links, '{}'::integer[]) AS page_building_ids
FROM "source_pages" sp
JOIN "businessDocuments" d ON d."id" = sp."doc_id" AND d."businessId" = sp."business_id"
LEFT JOIN LATERAL (
  SELECT array_agg(p."id" ORDER BY p."id") AS ids, array_agg(p."address" ORDER BY p."id") AS addresses, array_agg(pb."id" ORDER BY p."id") AS links
  FROM "pageBuildings" pb
  JOIN "properties" p ON p."id" = pb."propertyId" AND p."businessId" = pb."businessId"
  WHERE pb."businessId" = sp."business_id" AND pb."documentId" = sp."doc_id" AND pb."pageNo" = sp."page_no" AND pb."removedAt" IS NULL
) b ON true
WHERE d."removedAt" IS NULL;
--> statement-breakpoint
ALTER VIEW answers.v_pages OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_pages TO cram_reader;
