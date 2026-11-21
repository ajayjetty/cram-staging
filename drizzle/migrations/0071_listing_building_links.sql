-- A LISTING ON THE MARKET IS TIED TO ITS BUILDING, AND EVERY LINK ON THE PATH OF A LISTING TO A DEAL AND ITS TERMS IS A REAL
-- FOREIGN KEY (10-20).
--   1. "listings"."propertyId": the building a market listing is a space of, properties.id. Written by the read of a PDF market
--      report from the building Claude names for each listing (by its id on file, or made from the values Claude passed).
--   2. "deals"."marketListingId": the listing on the market a tenant or buyer rep deal was opened on, listings.id. Written by the
--      deal's open op when Claude passes marketListingId.
--   3. A foreign key on each id column of the path that held an id with none: the deal's building ("deals"."propertyId"), who
--      referred it ("deals"."sourceContactId"), a round's deal ("dealTerms"."dealId"), a person on a deal ("dealParties"."dealId",
--      "dealParties"."contactId"), a file's reading's listing ("listingHistory"."listingId"), a building's owner
--      ("properties"."ownerContactId"). Each is added NOT VALID: every new or changed value is checked from now on, and no row on
--      file is read, changed or refused by adding it (a row on file whose id points at nothing stays exactly as it is).
-- Additive only: two columns and two indexes added, seven constraints added; nothing is dropped, renamed, deleted or rewritten;
-- every row keeps every value. Safe to run twice (IF NOT EXISTS, and each constraint only when it is not on file by its name).
-- Run: npx tsx scripts/db-migrate.ts --only 0071_listing_building_links
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "propertyId" integer REFERENCES "properties"("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listings_property_idx" ON "listings" USING btree ("propertyId");
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "marketListingId" integer REFERENCES "listings"("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deals_market_listing_idx" ON "deals" USING btree ("marketListingId");
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_propertyId_properties_id_fk') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_propertyId_properties_id_fk" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_sourceContactId_customers_id_fk') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_sourceContactId_customers_id_fk" FOREIGN KEY ("sourceContactId") REFERENCES "customers"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dealTerms_dealId_deals_id_fk') THEN
    ALTER TABLE "dealTerms" ADD CONSTRAINT "dealTerms_dealId_deals_id_fk" FOREIGN KEY ("dealId") REFERENCES "deals"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dealParties_dealId_deals_id_fk') THEN
    ALTER TABLE "dealParties" ADD CONSTRAINT "dealParties_dealId_deals_id_fk" FOREIGN KEY ("dealId") REFERENCES "deals"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dealParties_contactId_customers_id_fk') THEN
    ALTER TABLE "dealParties" ADD CONSTRAINT "dealParties_contactId_customers_id_fk" FOREIGN KEY ("contactId") REFERENCES "customers"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listingHistory_listingId_listings_id_fk') THEN
    ALTER TABLE "listingHistory" ADD CONSTRAINT "listingHistory_listingId_listings_id_fk" FOREIGN KEY ("listingId") REFERENCES "listings"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'properties_ownerContactId_customers_id_fk') THEN
    ALTER TABLE "properties" ADD CONSTRAINT "properties_ownerContactId_customers_id_fk" FOREIGN KEY ("ownerContactId") REFERENCES "customers"("id") NOT VALID;
  END IF;
END $$;
