-- A SPACE IS ONLY ON THE BUILDING AT ITS OWN ADDRESS, PART 2: THE RULE IN THE DATABASE (build-1031 Rule 1C). A space's building and
-- its own street key are one foreign key onto the building's id and street key, so no write path can put a space on a building at
-- another address; a space on a building must carry its street key.
-- Run AFTER 0196 and AFTER the repair (scripts/repair-own-building.ts --apply, on the owner's yes): the old-shape count
-- (scripts/repair-own-building.ts, "left" line) must be 0, or VALIDATE refuses and names nothing is changed. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0197_listing_own_building_link
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_own_building_fk') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_own_building_fk" FOREIGN KEY ("propertyId", "streetKey")
      REFERENCES "properties" ("id", "streetKey") ON UPDATE CASCADE NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_building_has_street_key') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_building_has_street_key" CHECK ("propertyId" IS NULL OR "streetKey" IS NOT NULL) NOT VALID;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "listings" VALIDATE CONSTRAINT "listings_own_building_fk";
--> statement-breakpoint
ALTER TABLE "listings" VALIDATE CONSTRAINT "listings_building_has_street_key";
