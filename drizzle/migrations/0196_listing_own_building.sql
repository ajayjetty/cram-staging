-- A SPACE IS ONLY ON THE BUILDING AT ITS OWN ADDRESS, PART 1: THE KEYS (build-1031 Rule 1C, the owner's brief 10-30: "a fact on a
-- space comes only from that space's building"). A report printed one listing number over spaces at several addresses (a park); the
-- read put every one of them on one building, so that building's facts (its size, parking, description) were read as each space's.
-- Two keys, so the database can hold the rule (0197):
--   properties."streetKey": the street part of the building's own key ("addressKey" before its town), made by the database.
--   listings."streetKey": the street part of the space's own address, written by the one write path with its building.
-- Additive: one generated column, one column, one unique key. Nothing is moved, filled or dropped here: the links on file stay as they
-- are until the owner says yes to the repair list (scripts/repair-own-building.ts, listed first, written only with --apply), and
-- 0197 runs after it. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0196_listing_own_building
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "streetKey" varchar(300) GENERATED ALWAYS AS (split_part("addressKey", '|', 1)) STORED;
--> statement-breakpoint
COMMENT ON COLUMN "properties"."streetKey" IS 'The street part of its key, made by the database; a space on it has the same street key (0196, build-1031 Rule 1C).';
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'properties_id_street_key_uq') THEN
    ALTER TABLE "properties" ADD CONSTRAINT "properties_id_street_key_uq" UNIQUE ("id", "streetKey");
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "streetKey" varchar(300);
--> statement-breakpoint
COMMENT ON COLUMN "listings"."streetKey" IS 'The street part of its own address, written with its building; with propertyId a foreign key onto the building (0196, 0197, build-1031 Rule 1C).';
