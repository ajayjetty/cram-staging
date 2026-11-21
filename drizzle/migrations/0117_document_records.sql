-- WHAT EACH DOCUMENT IS ABOUT, FILLED IN FOR THE DOCUMENTS ALREADY ON FILE (the desk's L38, 10-22: a survey made for a client's search
-- was not on the client's deal; a letter made on a deal was not on its client search or building). New documents get these when
-- they are made (db.ts insertDeliverable, the trade's documentRecords) and a search's documents when a deal is opened on it
-- (dealOps.ts); this fills the ones made before.
--   1. A document of a client search whose search is on a deal: its deal.
--   2. A document on a deal: the client search on that deal (the oldest one, when there are several).
--   3. A document on a deal: the deal's building.
-- Only empty links are filled; nothing on file is changed, moved or dropped. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0117_document_records
UPDATE "deliverables" d SET "dealId" = s."dealId"
FROM "searches" s
WHERE d."searchId" = s."id" AND d."businessId" = s."businessId" AND d."dealId" IS NULL AND s."dealId" IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "searchId" = (
  SELECT min(s."id") FROM "searches" s WHERE s."dealId" = d."dealId" AND s."businessId" = d."businessId"
)
WHERE d."searchId" IS NULL AND d."dealId" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "searches" s WHERE s."dealId" = d."dealId" AND s."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deliverables" d SET "propertyId" = dl."propertyId"
FROM "deals" dl
WHERE dl."id" = d."dealId" AND dl."businessId" = d."businessId" AND d."propertyId" IS NULL AND dl."propertyId" IS NOT NULL;
