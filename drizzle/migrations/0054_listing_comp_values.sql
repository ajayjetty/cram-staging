-- A LISTING'S READING AND EACH FILE'S READING OF IT, EVERY PART TYPED (step 6, 10-19; the owner's rule 14).
-- "listings"."fields" and "listingHistory"."fields" kept a listing's whole reading (what the newest file states of it; what
-- one file stated of it) as one JSON value. 0042 already put the listing's own values in typed columns; this puts the rest
-- of the listing's reading in typed columns of its own, every part of each file's reading in typed columns of
-- "listingHistory" (the same names), and the file's row as written, cell by cell, and the cells that held no figure, in
-- rows of "listingCells". The code reads the reading back from them (entities/marketListing.ts readingOf).
-- "comps"."fields" stays as it is: a document, not a fact (the comps file's row as written, spec 4.4 as-written, never read
-- for a value; the comp's values are its typed columns).
-- Added on "listings" (all NULLABLE): rentMin, rentMax, rentUnit, rentMisreadMin, rentMisreadMax, rentMisreadMonthMin,
-- rentMisreadMonthMax, rentMisreadUnit, reader, lat, lon, geo, setAsideAt, meantYes text[], meantNo text[], inFiles text[],
-- maxContigSf, and the report reader's reportPage, reportListing, reportWhole, reportRentTyped, reportRentPrinted, reportFloorContig, reportBldgContig, reportState, reportListingSize, reportPlace, reportAvailMin, reportAvailMax, reportScanned, reportBasis.
-- Added on "listingHistory" (all NULLABLE): address, town, zip, spaceUse, leaseStructure, leasingCompany, leaseType, leaseTerm, availability, gradeDoors, floor, contact, contactPhone, timeOnMarket, space, leaseBasis, spaceUseKinds text[], availableBy date,
-- sfMin, sfMax, rentMonthMin, rentMonthMax, clearHeightFt, dockDoors, yearBuilt, parkingSpaces, buildingSf, opexMonth, salePrice (double precision), and the same parts as on "listings" above.
-- Added: the table "listingCells" (id, businessId, listingId REFERENCES "listings"("id"), historyId REFERENCES
-- "listingHistory"("id"), kind (row | notTyped), position, heading, cell, removedAt, createdAt; exactly one owner; unique
-- places), its business index and its row policy; and on it (all NULLABLE) fact varchar(40), fieldKey varchar(40),
-- fieldLabel varchar(60): on a notTyped cell, what it would have been (the reading's notUnderstood, one for each notTyped
-- cell in its order: the listing's fact, or his field by key and label).
-- Additive only: nothing is dropped, renamed, deleted or rewritten; the JSON columns stay exactly as they are (rule 5). Safe
-- to run twice: every copy fills only an empty column, and a reading's cells only where it has none yet.
-- What is copied, by SQL type tests only: words as words, a figure only where it is a number (of 0 or more where it is a
-- size, a rent or a count), a day only where it is a real calendar day, a moment only where it is ISO text of a real day and
-- time, a choice only where it is one of its list (a lease basis, a kind of space, month or year, census or none, yes or no).
-- The largest contiguous size is worked out once from the row's two contiguous-size cells, as the code did on every read.
-- The last statement counts every part that did not land in its typed home (on a listing: a word longer than its column, a
-- whole-number column given a fraction), and stops the release unless there are none.
-- The one command: npx tsx scripts/db-migrate.ts --only 0054_listing_comp_values
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentMin" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentMax" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentUnit" varchar(5);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentMisreadMin" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentMisreadMax" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentMisreadMonthMin" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentMisreadMonthMax" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentMisreadUnit" varchar(5);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reader" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "lat" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "lon" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "geo" varchar(8);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "setAsideAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "meantYes" text[];
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "meantNo" text[];
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "inFiles" text[];
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "maxContigSf" double precision;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportPage" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportListing" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportWhole" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportRentTyped" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportRentPrinted" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportFloorContig" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportBldgContig" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportState" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportListingSize" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportPlace" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportAvailMin" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportAvailMax" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportScanned" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "reportBasis" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "address" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "town" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "zip" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "spaceUse" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "leaseStructure" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "leasingCompany" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "leaseType" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "leaseTerm" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "availability" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "gradeDoors" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "floor" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "contact" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "contactPhone" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "timeOnMarket" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "space" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "leaseBasis" varchar(40);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "spaceUseKinds" text[];
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "availableBy" date;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "sfMin" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "sfMax" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMonthMin" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMonthMax" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "clearHeightFt" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "dockDoors" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "yearBuilt" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "parkingSpaces" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "buildingSf" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "opexMonth" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "salePrice" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMin" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMax" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentUnit" varchar(5);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMisreadMin" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMisreadMax" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMisreadMonthMin" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMisreadMonthMax" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentMisreadUnit" varchar(5);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reader" integer;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "lat" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "lon" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "geo" varchar(8);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "setAsideAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "meantYes" text[];
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "meantNo" text[];
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "inFiles" text[];
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "maxContigSf" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportPage" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportListing" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportWhole" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportRentTyped" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportRentPrinted" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportFloorContig" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportBldgContig" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportState" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportListingSize" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportPlace" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportAvailMin" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportAvailMax" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportScanned" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "reportBasis" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "listingCells" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "listingId" integer REFERENCES "listings"("id"),
  "historyId" integer REFERENCES "listingHistory"("id"),
  "kind" varchar(10) NOT NULL,
  "position" integer NOT NULL,
  "heading" text NOT NULL,
  "cell" text NOT NULL,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "listing_cells_one_owner" CHECK (("listingId" IS NULL) <> ("historyId" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "listing_cells_listing_kind_position_uq" ON "listingCells" USING btree ("listingId","kind","position");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "listing_cells_history_kind_position_uq" ON "listingCells" USING btree ("historyId","kind","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listing_cells_business_idx" ON "listingCells" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "listingCells" ADD COLUMN IF NOT EXISTS "fact" varchar(40);
--> statement-breakpoint
ALTER TABLE "listingCells" ADD COLUMN IF NOT EXISTS "fieldKey" varchar(40);
--> statement-breakpoint
ALTER TABLE "listingCells" ADD COLUMN IF NOT EXISTS "fieldLabel" varchar(60);
--> statement-breakpoint
ALTER TABLE "listingCells" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "listingCells" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "listingCells_tenant" ON "listingCells";
--> statement-breakpoint
CREATE POLICY "listingCells_tenant" ON "listingCells" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
UPDATE "listings" t SET "leaseBasis" = t."fields"->>'leaseBasis' WHERE "leaseBasis" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (t."fields"->>'leaseBasis') IN ('NNN', 'Full Service', 'Industrial Gross', 'Modified Gross', 'Gross', 'Single Net', 'Double Net', 'Plus Utilities', 'Plus Electric');
--> statement-breakpoint
UPDATE "listings" t SET "rentMin" = (t."fields"->>'rentMin')::float8 WHERE "rentMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMin') = 'number' THEN (t."fields"->'rentMin' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" t SET "rentMax" = (t."fields"->>'rentMax')::float8 WHERE "rentMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMax') = 'number' THEN (t."fields"->'rentMax' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" t SET "rentUnit" = t."fields"->>'rentUnit' WHERE "rentUnit" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (t."fields"->>'rentUnit') IN ('month', 'year');
--> statement-breakpoint
UPDATE "listings" t SET "rentMisreadMin" = (t."fields"->'rentMisread'->>'rentMin')::float8 WHERE "rentMisreadMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMisread'->'rentMin') = 'number' THEN (t."fields"->'rentMisread'->'rentMin' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" t SET "rentMisreadMax" = (t."fields"->'rentMisread'->>'rentMax')::float8 WHERE "rentMisreadMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMisread'->'rentMax') = 'number' THEN (t."fields"->'rentMisread'->'rentMax' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" t SET "rentMisreadMonthMin" = (t."fields"->'rentMisread'->>'rentMonthMin')::float8 WHERE "rentMisreadMonthMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMisread'->'rentMonthMin') = 'number' THEN (t."fields"->'rentMisread'->'rentMonthMin' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" t SET "rentMisreadMonthMax" = (t."fields"->'rentMisread'->>'rentMonthMax')::float8 WHERE "rentMisreadMonthMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMisread'->'rentMonthMax') = 'number' THEN (t."fields"->'rentMisread'->'rentMonthMax' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listings" t SET "rentMisreadUnit" = t."fields"->'rentMisread'->>'rentUnit' WHERE "rentMisreadUnit" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (t."fields"->'rentMisread'->>'rentUnit') IN ('month', 'year');
--> statement-breakpoint
UPDATE "listings" t SET "reader" = (t."fields"->>'reader')::int WHERE "reader" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'reader') = 'number' AND (t."fields"->>'reader') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "listings" t SET "lat" = (t."fields"->>'lat')::float8 WHERE "lat" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'lat') = 'number';
--> statement-breakpoint
UPDATE "listings" t SET "lon" = (t."fields"->>'lon')::float8 WHERE "lon" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'lon') = 'number';
--> statement-breakpoint
UPDATE "listings" t SET "geo" = t."fields"->>'geo' WHERE "geo" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (t."fields"->>'geo') IN ('census', 'none');
--> statement-breakpoint
UPDATE "listings" t SET "setAsideAt" = (t."fields"->'setAside'->>'at')::timestamptz WHERE "setAsideAt" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'setAside') = 'object' AND jsonb_typeof(t."fields"->'setAside'->'at') = 'string' AND (CASE WHEN (t."fields"->'setAside'->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(t."fields"->'setAside'->>'at', 1, 4)::int, substr(t."fields"->'setAside'->>'at', 6, 2)::int, 1) + (substr(t."fields"->'setAside'->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(t."fields"->'setAside'->>'at', 1, 10) ELSE false END);
--> statement-breakpoint
UPDATE "listings" t SET "meantYes" = ARRAY(SELECT k FROM jsonb_each_text(t."fields"->'meant') e(k, v) WHERE v = 'yes' ORDER BY k) WHERE "meantYes" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'meant') = 'object' AND EXISTS (SELECT 1 FROM jsonb_each_text(t."fields"->'meant') e(k, v) WHERE v = 'yes');
--> statement-breakpoint
UPDATE "listings" t SET "meantNo" = ARRAY(SELECT k FROM jsonb_each_text(t."fields"->'meant') e(k, v) WHERE v = 'no' ORDER BY k) WHERE "meantNo" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'meant') = 'object' AND EXISTS (SELECT 1 FROM jsonb_each_text(t."fields"->'meant') e(k, v) WHERE v = 'no');
--> statement-breakpoint
UPDATE "listings" t SET "inFiles" = ARRAY(SELECT x #>> '{}' FROM jsonb_array_elements(t."fields"->'inFiles') WITH ORDINALITY a(x, n) ORDER BY n) WHERE "inFiles" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'inFiles') = 'array' AND jsonb_array_length(t."fields"->'inFiles') > 0 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(t."fields"->'inFiles') x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
UPDATE "listings" t SET "reportPage" = t."fields"->'report'->>'page' WHERE "reportPage" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'page') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportListing" = t."fields"->'report'->>'listing' WHERE "reportListing" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'listing') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportWhole" = t."fields"->'report'->>'whole' WHERE "reportWhole" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'whole') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportRentTyped" = t."fields"->'report'->>'rentTyped' WHERE "reportRentTyped" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'rentTyped') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportRentPrinted" = t."fields"->'report'->>'rentPrinted' WHERE "reportRentPrinted" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'rentPrinted') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportFloorContig" = t."fields"->'report'->>'floorContig' WHERE "reportFloorContig" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'floorContig') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportBldgContig" = t."fields"->'report'->>'bldgContig' WHERE "reportBldgContig" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'bldgContig') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportState" = t."fields"->'report'->>'state' WHERE "reportState" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'state') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportListingSize" = t."fields"->'report'->>'listingSize' WHERE "reportListingSize" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'listingSize') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportPlace" = t."fields"->'report'->>'place' WHERE "reportPlace" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'place') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportAvailMin" = t."fields"->'report'->>'availMin' WHERE "reportAvailMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'availMin') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportAvailMax" = t."fields"->'report'->>'availMax' WHERE "reportAvailMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'availMax') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportScanned" = t."fields"->'report'->>'scanned' WHERE "reportScanned" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'scanned') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "reportBasis" = t."fields"->'report'->>'basis' WHERE "reportBasis" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'basis') = 'string';
--> statement-breakpoint
UPDATE "listings" t SET "maxContigSf" = greatest(COALESCE((SELECT CASE WHEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g') ~ '^([0-9]+[.]?[0-9]*|[.][0-9]+)$' THEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g')::float8 ELSE 0 END FROM jsonb_array_elements(t."fields"->'row') c(v) WHERE jsonb_typeof(c.v) = 'array' AND c.v->>0 = 'Bldg Contig SF' LIMIT 1), 0), COALESCE((SELECT CASE WHEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g') ~ '^([0-9]+[.]?[0-9]*|[.][0-9]+)$' THEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g')::float8 ELSE 0 END FROM jsonb_array_elements(t."fields"->'row') c(v) WHERE jsonb_typeof(c.v) = 'array' AND c.v->>0 = 'Floor Contig SF' LIMIT 1), 0)) WHERE "maxContigSf" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'row') = 'array' AND greatest(COALESCE((SELECT CASE WHEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g') ~ '^([0-9]+[.]?[0-9]*|[.][0-9]+)$' THEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g')::float8 ELSE 0 END FROM jsonb_array_elements(t."fields"->'row') c(v) WHERE jsonb_typeof(c.v) = 'array' AND c.v->>0 = 'Bldg Contig SF' LIMIT 1), 0), COALESCE((SELECT CASE WHEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g') ~ '^([0-9]+[.]?[0-9]*|[.][0-9]+)$' THEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g')::float8 ELSE 0 END FROM jsonb_array_elements(t."fields"->'row') c(v) WHERE jsonb_typeof(c.v) = 'array' AND c.v->>0 = 'Floor Contig SF' LIMIT 1), 0)) > 0;
--> statement-breakpoint
INSERT INTO "listingCells" ("businessId", "listingId", "kind", "position", "heading", "cell")
SELECT t."businessId", t."id", 'row', (e.n - 1)::int, e.v->>0, e.v->>1
FROM "listings" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'row') = 'array' THEN t."fields"->'row' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'array' AND jsonb_array_length(e.v) = 2 AND jsonb_typeof(e.v->0) = 'string' AND jsonb_typeof(e.v->1) = 'string'
  AND NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."listingId" = t."id" AND x."kind" = 'row')
ON CONFLICT ("listingId", "kind", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "listingCells" ("businessId", "listingId", "kind", "position", "heading", "cell")
SELECT t."businessId", t."id", 'notTyped', (e.n - 1)::int, e.v->>0, e.v->>1
FROM "listings" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'notTyped') = 'array' THEN t."fields"->'notTyped' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'array' AND jsonb_array_length(e.v) = 2 AND jsonb_typeof(e.v->0) = 'string' AND jsonb_typeof(e.v->1) = 'string'
  AND NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."listingId" = t."id" AND x."kind" = 'notTyped')
ON CONFLICT ("listingId", "kind", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "listingCells" x SET
  "fact" = CASE WHEN jsonb_typeof(e.v->'fact') = 'string' AND length(e.v->>'fact') <= 40 THEN e.v->>'fact' END,
  "fieldKey" = CASE WHEN jsonb_typeof(e.v->'field') = 'string' AND length(e.v->>'field') <= 40 THEN e.v->>'field' END,
  "fieldLabel" = CASE WHEN jsonb_typeof(e.v->'label') = 'string' AND length(e.v->>'label') <= 60 THEN e.v->>'label' END
FROM "listings" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'notUnderstood') = 'array' THEN t."fields"->'notUnderstood' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE x."listingId" = t."id" AND x."kind" = 'notTyped' AND x."position" = (e.n - 1)::int AND jsonb_typeof(e.v) = 'object'
  AND x."cell" = e.v->>'asWritten' AND x."fact" IS NULL AND x."fieldKey" IS NULL AND x."fieldLabel" IS NULL;
--> statement-breakpoint
UPDATE "listingHistory" t SET "address" = t."fields"->>'address' WHERE "address" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'address') = 'string' AND btrim(t."fields"->'address' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "town" = t."fields"->>'town' WHERE "town" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'town') = 'string' AND btrim(t."fields"->'town' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "zip" = t."fields"->>'zip' WHERE "zip" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'zip') = 'string' AND btrim(t."fields"->'zip' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "spaceUse" = t."fields"->>'spaceUse' WHERE "spaceUse" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'spaceUse') = 'string' AND btrim(t."fields"->'spaceUse' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "leaseStructure" = t."fields"->>'leaseStructure' WHERE "leaseStructure" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'leaseStructure') = 'string' AND btrim(t."fields"->'leaseStructure' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "leasingCompany" = t."fields"->>'leasingCompany' WHERE "leasingCompany" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'leasingCompany') = 'string' AND btrim(t."fields"->'leasingCompany' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "leaseType" = t."fields"->>'leaseType' WHERE "leaseType" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'leaseType') = 'string' AND btrim(t."fields"->'leaseType' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "leaseTerm" = t."fields"->>'leaseTerm' WHERE "leaseTerm" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'leaseTerm') = 'string' AND btrim(t."fields"->'leaseTerm' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "availability" = t."fields"->>'availability' WHERE "availability" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'availability') = 'string' AND btrim(t."fields"->'availability' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "gradeDoors" = t."fields"->>'gradeDoors' WHERE "gradeDoors" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'gradeDoors') = 'string' AND btrim(t."fields"->'gradeDoors' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "floor" = t."fields"->>'floor' WHERE "floor" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'floor') = 'string' AND btrim(t."fields"->'floor' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "contact" = t."fields"->>'contact' WHERE "contact" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'contact') = 'string' AND btrim(t."fields"->'contact' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "contactPhone" = t."fields"->>'contactPhone' WHERE "contactPhone" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'contactPhone') = 'string' AND btrim(t."fields"->'contactPhone' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "timeOnMarket" = t."fields"->>'timeOnMarket' WHERE "timeOnMarket" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'timeOnMarket') = 'string' AND btrim(t."fields"->'timeOnMarket' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "space" = t."fields"->>'space' WHERE "space" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'space') = 'string' AND btrim(t."fields"->'space' #>> '{}') <> '';
--> statement-breakpoint
UPDATE "listingHistory" t SET "leaseBasis" = t."fields"->>'leaseBasis' WHERE "leaseBasis" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (t."fields"->>'leaseBasis') IN ('NNN', 'Full Service', 'Industrial Gross', 'Modified Gross', 'Gross', 'Single Net', 'Double Net', 'Plus Utilities', 'Plus Electric');
--> statement-breakpoint
UPDATE "listingHistory" t SET "spaceUseKinds" = ARRAY(SELECT x #>> '{}' FROM jsonb_array_elements(t."fields"->'spaceUseKinds') WITH ORDINALITY a(x, n) ORDER BY n) WHERE "spaceUseKinds" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'spaceUseKinds') = 'array' AND jsonb_array_length(t."fields"->'spaceUseKinds') > 0 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(t."fields"->'spaceUseKinds') x WHERE NOT (jsonb_typeof(x) = 'string' AND (x #>> '{}') IN ('office', 'industrial', 'flex', 'retail', 'medical', 'land', 'multifamily')));
--> statement-breakpoint
UPDATE "listingHistory" t SET "availableBy" = (t."fields"->>'availableBy')::date WHERE "availableBy" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'availableBy') = 'string' AND (CASE WHEN (t."fields"->>'availableBy') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || '$') THEN to_char(make_date(substr(t."fields"->>'availableBy', 1, 4)::int, substr(t."fields"->>'availableBy', 6, 2)::int, 1) + (substr(t."fields"->>'availableBy', 9, 2)::int - 1), 'YYYY-MM-DD') = (t."fields"->>'availableBy') ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "sfMin" = (t."fields"->>'sfMin')::float8 WHERE "sfMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'sfMin') = 'number' THEN (t."fields"->'sfMin' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "sfMax" = (t."fields"->>'sfMax')::float8 WHERE "sfMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'sfMax') = 'number' THEN (t."fields"->'sfMax' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMonthMin" = (t."fields"->>'rentMonthMin')::float8 WHERE "rentMonthMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMonthMin') = 'number' THEN (t."fields"->'rentMonthMin' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMonthMax" = (t."fields"->>'rentMonthMax')::float8 WHERE "rentMonthMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMonthMax') = 'number' THEN (t."fields"->'rentMonthMax' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "clearHeightFt" = (t."fields"->>'clearHeightFt')::float8 WHERE "clearHeightFt" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'clearHeightFt') = 'number' THEN (t."fields"->'clearHeightFt' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "dockDoors" = (t."fields"->>'dockDoors')::float8 WHERE "dockDoors" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'dockDoors') = 'number' THEN (t."fields"->'dockDoors' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "yearBuilt" = (t."fields"->>'yearBuilt')::float8 WHERE "yearBuilt" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'yearBuilt') = 'number' THEN (t."fields"->'yearBuilt' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "parkingSpaces" = (t."fields"->>'parkingSpaces')::float8 WHERE "parkingSpaces" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'parkingSpaces') = 'number' THEN (t."fields"->'parkingSpaces' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "buildingSf" = (t."fields"->>'buildingSf')::float8 WHERE "buildingSf" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'buildingSf') = 'number' THEN (t."fields"->'buildingSf' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "opexMonth" = (t."fields"->>'opexMonth')::float8 WHERE "opexMonth" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'opexMonth') = 'number' THEN (t."fields"->'opexMonth' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "salePrice" = (t."fields"->>'salePrice')::float8 WHERE "salePrice" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'salePrice') = 'number' THEN (t."fields"->'salePrice' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMin" = (t."fields"->>'rentMin')::float8 WHERE "rentMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMin') = 'number' THEN (t."fields"->'rentMin' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMax" = (t."fields"->>'rentMax')::float8 WHERE "rentMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMax') = 'number' THEN (t."fields"->'rentMax' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentUnit" = t."fields"->>'rentUnit' WHERE "rentUnit" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (t."fields"->>'rentUnit') IN ('month', 'year');
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMisreadMin" = (t."fields"->'rentMisread'->>'rentMin')::float8 WHERE "rentMisreadMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMisread'->'rentMin') = 'number' THEN (t."fields"->'rentMisread'->'rentMin' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMisreadMax" = (t."fields"->'rentMisread'->>'rentMax')::float8 WHERE "rentMisreadMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMisread'->'rentMax') = 'number' THEN (t."fields"->'rentMisread'->'rentMax' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMisreadMonthMin" = (t."fields"->'rentMisread'->>'rentMonthMin')::float8 WHERE "rentMisreadMonthMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMisread'->'rentMonthMin') = 'number' THEN (t."fields"->'rentMisread'->'rentMonthMin' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMisreadMonthMax" = (t."fields"->'rentMisread'->>'rentMonthMax')::float8 WHERE "rentMisreadMonthMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (CASE WHEN jsonb_typeof(t."fields"->'rentMisread'->'rentMonthMax') = 'number' THEN (t."fields"->'rentMisread'->'rentMonthMax' #>> '{}')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "rentMisreadUnit" = t."fields"->'rentMisread'->>'rentUnit' WHERE "rentMisreadUnit" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'rentMisread') = 'object' AND (t."fields"->'rentMisread'->>'rentUnit') IN ('month', 'year');
--> statement-breakpoint
UPDATE "listingHistory" t SET "reader" = (t."fields"->>'reader')::int WHERE "reader" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'reader') = 'number' AND (t."fields"->>'reader') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "listingHistory" t SET "lat" = (t."fields"->>'lat')::float8 WHERE "lat" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'lat') = 'number';
--> statement-breakpoint
UPDATE "listingHistory" t SET "lon" = (t."fields"->>'lon')::float8 WHERE "lon" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'lon') = 'number';
--> statement-breakpoint
UPDATE "listingHistory" t SET "geo" = t."fields"->>'geo' WHERE "geo" IS NULL AND jsonb_typeof(t."fields") = 'object' AND (t."fields"->>'geo') IN ('census', 'none');
--> statement-breakpoint
UPDATE "listingHistory" t SET "setAsideAt" = (t."fields"->'setAside'->>'at')::timestamptz WHERE "setAsideAt" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'setAside') = 'object' AND jsonb_typeof(t."fields"->'setAside'->'at') = 'string' AND (CASE WHEN (t."fields"->'setAside'->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(t."fields"->'setAside'->>'at', 1, 4)::int, substr(t."fields"->'setAside'->>'at', 6, 2)::int, 1) + (substr(t."fields"->'setAside'->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(t."fields"->'setAside'->>'at', 1, 10) ELSE false END);
--> statement-breakpoint
UPDATE "listingHistory" t SET "meantYes" = ARRAY(SELECT k FROM jsonb_each_text(t."fields"->'meant') e(k, v) WHERE v = 'yes' ORDER BY k) WHERE "meantYes" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'meant') = 'object' AND EXISTS (SELECT 1 FROM jsonb_each_text(t."fields"->'meant') e(k, v) WHERE v = 'yes');
--> statement-breakpoint
UPDATE "listingHistory" t SET "meantNo" = ARRAY(SELECT k FROM jsonb_each_text(t."fields"->'meant') e(k, v) WHERE v = 'no' ORDER BY k) WHERE "meantNo" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'meant') = 'object' AND EXISTS (SELECT 1 FROM jsonb_each_text(t."fields"->'meant') e(k, v) WHERE v = 'no');
--> statement-breakpoint
UPDATE "listingHistory" t SET "inFiles" = ARRAY(SELECT x #>> '{}' FROM jsonb_array_elements(t."fields"->'inFiles') WITH ORDINALITY a(x, n) ORDER BY n) WHERE "inFiles" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'inFiles') = 'array' AND jsonb_array_length(t."fields"->'inFiles') > 0 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(t."fields"->'inFiles') x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportPage" = t."fields"->'report'->>'page' WHERE "reportPage" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'page') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportListing" = t."fields"->'report'->>'listing' WHERE "reportListing" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'listing') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportWhole" = t."fields"->'report'->>'whole' WHERE "reportWhole" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'whole') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportRentTyped" = t."fields"->'report'->>'rentTyped' WHERE "reportRentTyped" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'rentTyped') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportRentPrinted" = t."fields"->'report'->>'rentPrinted' WHERE "reportRentPrinted" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'rentPrinted') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportFloorContig" = t."fields"->'report'->>'floorContig' WHERE "reportFloorContig" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'floorContig') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportBldgContig" = t."fields"->'report'->>'bldgContig' WHERE "reportBldgContig" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'bldgContig') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportState" = t."fields"->'report'->>'state' WHERE "reportState" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'state') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportListingSize" = t."fields"->'report'->>'listingSize' WHERE "reportListingSize" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'listingSize') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportPlace" = t."fields"->'report'->>'place' WHERE "reportPlace" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'place') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportAvailMin" = t."fields"->'report'->>'availMin' WHERE "reportAvailMin" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'availMin') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportAvailMax" = t."fields"->'report'->>'availMax' WHERE "reportAvailMax" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'availMax') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportScanned" = t."fields"->'report'->>'scanned' WHERE "reportScanned" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'scanned') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "reportBasis" = t."fields"->'report'->>'basis' WHERE "reportBasis" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'report') = 'object' AND jsonb_typeof(t."fields"->'report'->'basis') = 'string';
--> statement-breakpoint
UPDATE "listingHistory" t SET "maxContigSf" = greatest(COALESCE((SELECT CASE WHEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g') ~ '^([0-9]+[.]?[0-9]*|[.][0-9]+)$' THEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g')::float8 ELSE 0 END FROM jsonb_array_elements(t."fields"->'row') c(v) WHERE jsonb_typeof(c.v) = 'array' AND c.v->>0 = 'Bldg Contig SF' LIMIT 1), 0), COALESCE((SELECT CASE WHEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g') ~ '^([0-9]+[.]?[0-9]*|[.][0-9]+)$' THEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g')::float8 ELSE 0 END FROM jsonb_array_elements(t."fields"->'row') c(v) WHERE jsonb_typeof(c.v) = 'array' AND c.v->>0 = 'Floor Contig SF' LIMIT 1), 0)) WHERE "maxContigSf" IS NULL AND jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'row') = 'array' AND greatest(COALESCE((SELECT CASE WHEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g') ~ '^([0-9]+[.]?[0-9]*|[.][0-9]+)$' THEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g')::float8 ELSE 0 END FROM jsonb_array_elements(t."fields"->'row') c(v) WHERE jsonb_typeof(c.v) = 'array' AND c.v->>0 = 'Bldg Contig SF' LIMIT 1), 0), COALESCE((SELECT CASE WHEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g') ~ '^([0-9]+[.]?[0-9]*|[.][0-9]+)$' THEN regexp_replace(c.v->>1, '[^0-9.]', '', 'g')::float8 ELSE 0 END FROM jsonb_array_elements(t."fields"->'row') c(v) WHERE jsonb_typeof(c.v) = 'array' AND c.v->>0 = 'Floor Contig SF' LIMIT 1), 0)) > 0;
--> statement-breakpoint
INSERT INTO "listingCells" ("businessId", "historyId", "kind", "position", "heading", "cell")
SELECT t."businessId", t."id", 'row', (e.n - 1)::int, e.v->>0, e.v->>1
FROM "listingHistory" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'row') = 'array' THEN t."fields"->'row' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'array' AND jsonb_array_length(e.v) = 2 AND jsonb_typeof(e.v->0) = 'string' AND jsonb_typeof(e.v->1) = 'string'
  AND NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."historyId" = t."id" AND x."kind" = 'row')
ON CONFLICT ("historyId", "kind", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "listingCells" ("businessId", "historyId", "kind", "position", "heading", "cell")
SELECT t."businessId", t."id", 'notTyped', (e.n - 1)::int, e.v->>0, e.v->>1
FROM "listingHistory" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'notTyped') = 'array' THEN t."fields"->'notTyped' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'array' AND jsonb_array_length(e.v) = 2 AND jsonb_typeof(e.v->0) = 'string' AND jsonb_typeof(e.v->1) = 'string'
  AND NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."historyId" = t."id" AND x."kind" = 'notTyped')
ON CONFLICT ("historyId", "kind", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "listingCells" x SET
  "fact" = CASE WHEN jsonb_typeof(e.v->'fact') = 'string' AND length(e.v->>'fact') <= 40 THEN e.v->>'fact' END,
  "fieldKey" = CASE WHEN jsonb_typeof(e.v->'field') = 'string' AND length(e.v->>'field') <= 40 THEN e.v->>'field' END,
  "fieldLabel" = CASE WHEN jsonb_typeof(e.v->'label') = 'string' AND length(e.v->>'label') <= 60 THEN e.v->>'label' END
FROM "listingHistory" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."fields") = 'object' AND jsonb_typeof(t."fields"->'notUnderstood') = 'array' THEN t."fields"->'notUnderstood' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE x."historyId" = t."id" AND x."kind" = 'notTyped' AND x."position" = (e.n - 1)::int AND jsonb_typeof(e.v) = 'object'
  AND x."cell" = e.v->>'asWritten' AND x."fact" IS NULL AND x."fieldKey" IS NULL AND x."fieldLabel" IS NULL;
--> statement-breakpoint
DO $$
DECLARE
  lo record;
  n integer;
  total integer := 0;
BEGIN
  n := 0;
  FOR lo IN SELECT 'listings' AS tbl, t."id", k.key, k.value FROM "listings" t, jsonb_each(CASE WHEN jsonb_typeof(t."fields") = 'object' THEN t."fields" ELSE '{}'::jsonb END) k
    WHERE NOT (jsonb_typeof(k.value) = 'null' OR (jsonb_typeof(k.value) = 'string' AND btrim(k.value #>> '{}') = '') OR k.value = '[]'::jsonb OR k.value = '{}'::jsonb) AND (CASE k.key WHEN 'address' THEN t."address" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."address" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'town' THEN t."town" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."town" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'zip' THEN t."zip" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."zip" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'spaceUse' THEN t."spaceUse" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."spaceUse" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'leaseStructure' THEN t."leaseStructure" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."leaseStructure" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'leasingCompany' THEN t."leasingCompany" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."leasingCompany" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'leaseType' THEN t."leaseType" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."leaseType" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'leaseTerm' THEN t."leaseTerm" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."leaseTerm" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'availability' THEN t."availability" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."availability" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'gradeDoors' THEN t."gradeDoors" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."gradeDoors" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'floor' THEN t."floor" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."floor" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'contact' THEN t."contact" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."contact" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'contactPhone' THEN t."contactPhone" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."contactPhone" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'timeOnMarket' THEN t."timeOnMarket" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."timeOnMarket" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'space' THEN t."space" IS NULL OR jsonb_typeof(k.value) <> 'string' OR t."space" IS DISTINCT FROM (k.value #>> '{}')
      WHEN 'leaseBasis' THEN t."leaseBasis" IS NULL
      WHEN 'spaceUseKinds' THEN t."spaceUseKinds" IS NULL OR cardinality(t."spaceUseKinds") <> jsonb_array_length(CASE WHEN jsonb_typeof(k.value) = 'array' THEN k.value ELSE '[]'::jsonb END)
      WHEN 'availableBy' THEN t."availableBy" IS NULL
      WHEN 'sfMin' THEN t."sfMin" IS NULL OR (jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric <> round((k.value #>> '{}')::numeric))
      WHEN 'sfMax' THEN t."sfMax" IS NULL OR (jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric <> round((k.value #>> '{}')::numeric))
      WHEN 'rentMonthMin' THEN t."rentMonthMin" IS NULL
      WHEN 'rentMonthMax' THEN t."rentMonthMax" IS NULL
      WHEN 'clearHeightFt' THEN t."clearHeightFt" IS NULL
      WHEN 'dockDoors' THEN t."dockDoors" IS NULL OR (jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric <> round((k.value #>> '{}')::numeric))
      WHEN 'yearBuilt' THEN t."yearBuilt" IS NULL OR (jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric <> round((k.value #>> '{}')::numeric))
      WHEN 'parkingSpaces' THEN t."parkingSpaces" IS NULL OR (jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric <> round((k.value #>> '{}')::numeric))
      WHEN 'buildingSf' THEN t."buildingSf" IS NULL OR (jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric <> round((k.value #>> '{}')::numeric))
      WHEN 'opexMonth' THEN t."opexMonth" IS NULL
      WHEN 'salePrice' THEN t."salePrice" IS NULL
      WHEN 'rentMin' THEN t."rentMin" IS NULL
      WHEN 'rentMax' THEN t."rentMax" IS NULL
      WHEN 'rentUnit' THEN t."rentUnit" IS NULL
      WHEN 'rentMisread' THEN EXISTS (SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(k.value) = 'object' THEN k.value ELSE '{"x":1}'::jsonb END) r WHERE jsonb_typeof(r.value) <> 'null' AND (CASE r.key WHEN 'rentMin' THEN t."rentMisreadMin" IS NULL WHEN 'rentMax' THEN t."rentMisreadMax" IS NULL WHEN 'rentUnit' THEN t."rentMisreadUnit" IS NULL WHEN 'rentMonthMin' THEN t."rentMisreadMonthMin" IS NULL WHEN 'rentMonthMax' THEN t."rentMisreadMonthMax" IS NULL ELSE true END))
      WHEN 'reader' THEN t."reader" IS NULL
      WHEN 'lat' THEN t."lat" IS NULL
      WHEN 'lon' THEN t."lon" IS NULL
      WHEN 'geo' THEN t."geo" IS NULL
      WHEN 'setAside' THEN t."setAsideAt" IS NULL OR EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(k.value) = 'object' THEN k.value ELSE '{}'::jsonb END) r WHERE r <> 'at')
      WHEN 'meant' THEN jsonb_typeof(k.value) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_each(k.value) r WHERE NOT ((r.value #>> '{}') = 'yes' AND r.key = ANY(COALESCE(t."meantYes", '{}')) OR (r.value #>> '{}') = 'no' AND r.key = ANY(COALESCE(t."meantNo", '{}'))))
      WHEN 'inFiles' THEN t."inFiles" IS NULL
      WHEN 'maxContigSf' THEN t."maxContigSf" IS NULL
      WHEN 'report' THEN jsonb_typeof(k.value) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_each(k.value) r WHERE jsonb_typeof(r.value) <> 'null' AND (CASE r.key WHEN 'page' THEN t."reportPage" IS NULL WHEN 'listing' THEN t."reportListing" IS NULL WHEN 'whole' THEN t."reportWhole" IS NULL WHEN 'rentTyped' THEN t."reportRentTyped" IS NULL WHEN 'rentPrinted' THEN t."reportRentPrinted" IS NULL WHEN 'floorContig' THEN t."reportFloorContig" IS NULL WHEN 'bldgContig' THEN t."reportBldgContig" IS NULL WHEN 'state' THEN t."reportState" IS NULL WHEN 'listingSize' THEN t."reportListingSize" IS NULL WHEN 'place' THEN t."reportPlace" IS NULL WHEN 'availMin' THEN t."reportAvailMin" IS NULL WHEN 'availMax' THEN t."reportAvailMax" IS NULL WHEN 'scanned' THEN t."reportScanned" IS NULL WHEN 'basis' THEN t."reportBasis" IS NULL ELSE true END))
      WHEN 'row' THEN jsonb_typeof(k.value) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) WITH ORDINALITY e(v, n) WHERE NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."listingId" = t."id" AND x."kind" = 'row' AND x."position" = (e.n - 1)::int))
      WHEN 'notTyped' THEN jsonb_typeof(k.value) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) WITH ORDINALITY e(v, n) WHERE NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."listingId" = t."id" AND x."kind" = 'notTyped' AND x."position" = (e.n - 1)::int))
      WHEN 'notUnderstood' THEN jsonb_typeof(k.value) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) WITH ORDINALITY e(v, n) WHERE NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."listingId" = t."id" AND x."kind" = 'notTyped' AND x."position" = (e.n - 1)::int AND x."cell" = e.v->>'asWritten' AND x."fact" IS NOT DISTINCT FROM (e.v->>'fact') AND x."fieldKey" IS NOT DISTINCT FROM (e.v->>'field') AND x."fieldLabel" IS NOT DISTINCT FROM (e.v->>'label')))
      ELSE true END)
    UNION ALL
    SELECT 'listings', t."id", '(whole)', t."fields" FROM "listings" t WHERE jsonb_typeof(t."fields") NOT IN ('object', 'null')
  LOOP
    RAISE NOTICE 'leftover listings.fields #%: % = %', lo."id", lo.key, lo.value::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'listings.fields: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT 'listingHistory' AS tbl, t."id", k.key, k.value FROM "listingHistory" t, jsonb_each(CASE WHEN jsonb_typeof(t."fields") = 'object' THEN t."fields" ELSE '{}'::jsonb END) k
    WHERE NOT (jsonb_typeof(k.value) = 'null' OR (jsonb_typeof(k.value) = 'string' AND btrim(k.value #>> '{}') = '') OR k.value = '[]'::jsonb OR k.value = '{}'::jsonb) AND (CASE k.key WHEN 'address' THEN t."address" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'town' THEN t."town" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'zip' THEN t."zip" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'spaceUse' THEN t."spaceUse" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'leaseStructure' THEN t."leaseStructure" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'leasingCompany' THEN t."leasingCompany" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'leaseType' THEN t."leaseType" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'leaseTerm' THEN t."leaseTerm" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'availability' THEN t."availability" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'gradeDoors' THEN t."gradeDoors" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'floor' THEN t."floor" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'contact' THEN t."contact" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'contactPhone' THEN t."contactPhone" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'timeOnMarket' THEN t."timeOnMarket" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'space' THEN t."space" IS NULL OR jsonb_typeof(k.value) <> 'string'
      WHEN 'leaseBasis' THEN t."leaseBasis" IS NULL
      WHEN 'spaceUseKinds' THEN t."spaceUseKinds" IS NULL OR cardinality(t."spaceUseKinds") <> jsonb_array_length(CASE WHEN jsonb_typeof(k.value) = 'array' THEN k.value ELSE '[]'::jsonb END)
      WHEN 'availableBy' THEN t."availableBy" IS NULL
      WHEN 'sfMin' THEN t."sfMin" IS NULL
      WHEN 'sfMax' THEN t."sfMax" IS NULL
      WHEN 'rentMonthMin' THEN t."rentMonthMin" IS NULL
      WHEN 'rentMonthMax' THEN t."rentMonthMax" IS NULL
      WHEN 'clearHeightFt' THEN t."clearHeightFt" IS NULL
      WHEN 'dockDoors' THEN t."dockDoors" IS NULL
      WHEN 'yearBuilt' THEN t."yearBuilt" IS NULL
      WHEN 'parkingSpaces' THEN t."parkingSpaces" IS NULL
      WHEN 'buildingSf' THEN t."buildingSf" IS NULL
      WHEN 'opexMonth' THEN t."opexMonth" IS NULL
      WHEN 'salePrice' THEN t."salePrice" IS NULL
      WHEN 'rentMin' THEN t."rentMin" IS NULL
      WHEN 'rentMax' THEN t."rentMax" IS NULL
      WHEN 'rentUnit' THEN t."rentUnit" IS NULL
      WHEN 'rentMisread' THEN EXISTS (SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(k.value) = 'object' THEN k.value ELSE '{"x":1}'::jsonb END) r WHERE jsonb_typeof(r.value) <> 'null' AND (CASE r.key WHEN 'rentMin' THEN t."rentMisreadMin" IS NULL WHEN 'rentMax' THEN t."rentMisreadMax" IS NULL WHEN 'rentUnit' THEN t."rentMisreadUnit" IS NULL WHEN 'rentMonthMin' THEN t."rentMisreadMonthMin" IS NULL WHEN 'rentMonthMax' THEN t."rentMisreadMonthMax" IS NULL ELSE true END))
      WHEN 'reader' THEN t."reader" IS NULL
      WHEN 'lat' THEN t."lat" IS NULL
      WHEN 'lon' THEN t."lon" IS NULL
      WHEN 'geo' THEN t."geo" IS NULL
      WHEN 'setAside' THEN t."setAsideAt" IS NULL OR EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(k.value) = 'object' THEN k.value ELSE '{}'::jsonb END) r WHERE r <> 'at')
      WHEN 'meant' THEN jsonb_typeof(k.value) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_each(k.value) r WHERE NOT ((r.value #>> '{}') = 'yes' AND r.key = ANY(COALESCE(t."meantYes", '{}')) OR (r.value #>> '{}') = 'no' AND r.key = ANY(COALESCE(t."meantNo", '{}'))))
      WHEN 'inFiles' THEN t."inFiles" IS NULL
      WHEN 'maxContigSf' THEN t."maxContigSf" IS NULL
      WHEN 'report' THEN jsonb_typeof(k.value) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_each(k.value) r WHERE jsonb_typeof(r.value) <> 'null' AND (CASE r.key WHEN 'page' THEN t."reportPage" IS NULL WHEN 'listing' THEN t."reportListing" IS NULL WHEN 'whole' THEN t."reportWhole" IS NULL WHEN 'rentTyped' THEN t."reportRentTyped" IS NULL WHEN 'rentPrinted' THEN t."reportRentPrinted" IS NULL WHEN 'floorContig' THEN t."reportFloorContig" IS NULL WHEN 'bldgContig' THEN t."reportBldgContig" IS NULL WHEN 'state' THEN t."reportState" IS NULL WHEN 'listingSize' THEN t."reportListingSize" IS NULL WHEN 'place' THEN t."reportPlace" IS NULL WHEN 'availMin' THEN t."reportAvailMin" IS NULL WHEN 'availMax' THEN t."reportAvailMax" IS NULL WHEN 'scanned' THEN t."reportScanned" IS NULL WHEN 'basis' THEN t."reportBasis" IS NULL ELSE true END))
      WHEN 'row' THEN jsonb_typeof(k.value) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) WITH ORDINALITY e(v, n) WHERE NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."historyId" = t."id" AND x."kind" = 'row' AND x."position" = (e.n - 1)::int))
      WHEN 'notTyped' THEN jsonb_typeof(k.value) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) WITH ORDINALITY e(v, n) WHERE NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."historyId" = t."id" AND x."kind" = 'notTyped' AND x."position" = (e.n - 1)::int))
      WHEN 'notUnderstood' THEN jsonb_typeof(k.value) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) WITH ORDINALITY e(v, n) WHERE NOT EXISTS (SELECT 1 FROM "listingCells" x WHERE x."historyId" = t."id" AND x."kind" = 'notTyped' AND x."position" = (e.n - 1)::int AND x."cell" = e.v->>'asWritten' AND x."fact" IS NOT DISTINCT FROM (e.v->>'fact') AND x."fieldKey" IS NOT DISTINCT FROM (e.v->>'field') AND x."fieldLabel" IS NOT DISTINCT FROM (e.v->>'label')))
      ELSE true END)
    UNION ALL
    SELECT 'listingHistory', t."id", '(whole)', t."fields" FROM "listingHistory" t WHERE jsonb_typeof(t."fields") NOT IN ('object', 'null')
  LOOP
    RAISE NOTICE 'leftover listingHistory.fields #%: % = %', lo."id", lo.key, lo.value::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'listingHistory.fields: % leftover', n;
  total := total + n;
  IF total > 0 THEN
    RAISE EXCEPTION '0054_listing_comp_values: % value(s) could not be typed (listed above); nothing was applied', total;
  END IF;
END $$;
