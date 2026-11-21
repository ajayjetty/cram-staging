-- THE UPLOAD PIPELINE, SECOND ADDITIVE STEP (10-22), after 0096:
--   1. "properties"."sourcePropertyId" varchar(120): the property's own ID as the document prints it ("PRT-02026"). externalRef is
--      the rent roll import's reference ("appfolio:..."), so the pipeline never writes it.
--   2. THE EXTRAS SEARCHED BY KEY AND VALUE (the owner's note, 10-22): a GIN index on the upload pipeline's extras column (0096) of
-- listings, listingHistory and properties, so a question on an extras key ("extras ? 'hvac'", "extras @> ...") reads the index.
-- Additive: one new empty column and three new indexes; nothing is moved, changed or dropped. Safe to run twice. Run after 0096.
-- (0097 is the SQL lane's view migration; this one is numbered after it.)
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0098_upload_pipeline_more
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "sourcePropertyId" varchar(120);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "properties_source_property_idx" ON "properties" ("businessId", "sourcePropertyId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listings_extras_gin" ON "listings" USING gin ("extras");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listingHistory_extras_gin" ON "listingHistory" USING gin ("extras");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "properties_extras_gin" ON "properties" USING gin ("extras");
