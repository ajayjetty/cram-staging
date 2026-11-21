-- THE SPACE A PHOTO SHOWS (tracker 21-25 T1, TRACE item 9): the building and, when he named one, the space on the market, each by #id,
-- passed by Claude from his words. Additive: older photos keep none and are tied to nothing (rule 18). Nothing is read from a caption.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0232_media_space
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "propertyId" integer REFERENCES "properties"("id");
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "listingId" integer REFERENCES "listings"("id");
CREATE INDEX IF NOT EXISTS "mediaAssets_business_property_idx" ON "mediaAssets" ("businessId", "propertyId");
CREATE INDEX IF NOT EXISTS "mediaAssets_business_listing_idx" ON "mediaAssets" ("businessId", "listingId");
