-- EVERY LISTING VALUE IN A COLUMN OF ITS OWN (the listing contract, 10-18; the owner's rule 14: values are typed columns).
-- Additive only: eighteen new NULLABLE columns on "listings" and one index. Nothing is dropped, renamed, deleted or
-- rewritten; no existing column or row changes. Every statement is safe to run twice.
-- The import writes these columns from now on (MARKET_LISTING_STORE). The listings already on file are filled at the end of
-- this migration from the typed reading each already holds ("fields"), ONLY where the new column is empty and the reading's
-- part is of the column's type: words as words, a figure only where it is a number, a whole number rounded as the import
-- writes it, the day only where it is a day, the basis only where it is one of the contract's. The reading itself is never
-- changed. The row policy "listings_tenant" (0014) covers the new columns.
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "leaseBasis" varchar(40);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "leaseType" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "leaseTerm" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "availability" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "availableBy" date;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "clearHeightFt" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "dockDoors" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "gradeDoors" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "yearBuilt" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "parkingSpaces" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "buildingSf" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "floor" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "contact" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "contactPhone" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "timeOnMarket" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "space" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "opexMonth" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "salePrice" double precision;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listings_business_zip_idx" ON "listings" ("businessId", "zip");
--> statement-breakpoint
UPDATE "listings" SET "leaseType" = left("fields"->>'leaseType', 2000) WHERE "leaseType" IS NULL AND jsonb_typeof("fields"->'leaseType') = 'string' AND btrim("fields"->>'leaseType') <> '';
--> statement-breakpoint
UPDATE "listings" SET "leaseTerm" = left("fields"->>'leaseTerm', 2000) WHERE "leaseTerm" IS NULL AND jsonb_typeof("fields"->'leaseTerm') = 'string' AND btrim("fields"->>'leaseTerm') <> '';
--> statement-breakpoint
UPDATE "listings" SET "availability" = left("fields"->>'availability', 2000) WHERE "availability" IS NULL AND jsonb_typeof("fields"->'availability') = 'string' AND btrim("fields"->>'availability') <> '';
--> statement-breakpoint
UPDATE "listings" SET "gradeDoors" = left("fields"->>'gradeDoors', 2000) WHERE "gradeDoors" IS NULL AND jsonb_typeof("fields"->'gradeDoors') = 'string' AND btrim("fields"->>'gradeDoors') <> '';
--> statement-breakpoint
UPDATE "listings" SET "floor" = left("fields"->>'floor', 2000) WHERE "floor" IS NULL AND jsonb_typeof("fields"->'floor') = 'string' AND btrim("fields"->>'floor') <> '';
--> statement-breakpoint
UPDATE "listings" SET "contact" = left("fields"->>'contact', 2000) WHERE "contact" IS NULL AND jsonb_typeof("fields"->'contact') = 'string' AND btrim("fields"->>'contact') <> '';
--> statement-breakpoint
UPDATE "listings" SET "contactPhone" = left("fields"->>'contactPhone', 2000) WHERE "contactPhone" IS NULL AND jsonb_typeof("fields"->'contactPhone') = 'string' AND btrim("fields"->>'contactPhone') <> '';
--> statement-breakpoint
UPDATE "listings" SET "timeOnMarket" = left("fields"->>'timeOnMarket', 2000) WHERE "timeOnMarket" IS NULL AND jsonb_typeof("fields"->'timeOnMarket') = 'string' AND btrim("fields"->>'timeOnMarket') <> '';
--> statement-breakpoint
UPDATE "listings" SET "space" = left("fields"->>'space', 2000) WHERE "space" IS NULL AND jsonb_typeof("fields"->'space') = 'string' AND btrim("fields"->>'space') <> '';
--> statement-breakpoint
UPDATE "listings" SET "clearHeightFt" = ("fields"->>'clearHeightFt')::float8 WHERE "clearHeightFt" IS NULL AND (CASE WHEN jsonb_typeof("fields"->'clearHeightFt') = 'number' THEN ("fields"->>'clearHeightFt')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" SET "opexMonth" = ("fields"->>'opexMonth')::float8 WHERE "opexMonth" IS NULL AND (CASE WHEN jsonb_typeof("fields"->'opexMonth') = 'number' THEN ("fields"->>'opexMonth')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" SET "salePrice" = ("fields"->>'salePrice')::float8 WHERE "salePrice" IS NULL AND (CASE WHEN jsonb_typeof("fields"->'salePrice') = 'number' THEN ("fields"->>'salePrice')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" SET "dockDoors" = round(("fields"->>'dockDoors')::numeric)::int WHERE "dockDoors" IS NULL AND (CASE WHEN jsonb_typeof("fields"->'dockDoors') = 'number' THEN ("fields"->>'dockDoors')::float8 >= 0 AND ("fields"->>'dockDoors')::float8 < 2147483647 ELSE false END);
--> statement-breakpoint
UPDATE "listings" SET "yearBuilt" = round(("fields"->>'yearBuilt')::numeric)::int WHERE "yearBuilt" IS NULL AND (CASE WHEN jsonb_typeof("fields"->'yearBuilt') = 'number' THEN ("fields"->>'yearBuilt')::float8 >= 0 AND ("fields"->>'yearBuilt')::float8 < 2147483647 ELSE false END);
--> statement-breakpoint
UPDATE "listings" SET "parkingSpaces" = round(("fields"->>'parkingSpaces')::numeric)::int WHERE "parkingSpaces" IS NULL AND (CASE WHEN jsonb_typeof("fields"->'parkingSpaces') = 'number' THEN ("fields"->>'parkingSpaces')::float8 >= 0 AND ("fields"->>'parkingSpaces')::float8 < 2147483647 ELSE false END);
--> statement-breakpoint
UPDATE "listings" SET "buildingSf" = round(("fields"->>'buildingSf')::numeric)::int WHERE "buildingSf" IS NULL AND (CASE WHEN jsonb_typeof("fields"->'buildingSf') = 'number' THEN ("fields"->>'buildingSf')::float8 >= 0 AND ("fields"->>'buildingSf')::float8 < 2147483647 ELSE false END);
--> statement-breakpoint
UPDATE "listings" SET "availableBy" = ("fields"->>'availableBy')::date WHERE "availableBy" IS NULL AND jsonb_typeof("fields"->'availableBy') = 'string' AND ("fields"->>'availableBy') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
--> statement-breakpoint
UPDATE "listings" SET "leaseBasis" = "fields"->>'leaseBasis' WHERE "leaseBasis" IS NULL AND ("fields"->>'leaseBasis') IN ('NNN', 'Full Service', 'Industrial Gross', 'Modified Gross', 'Gross');
