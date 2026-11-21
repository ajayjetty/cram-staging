-- A CLIENT'S NEED TIED TO A FIELD OF HIS LISTINGS (10-20; the owner's rule 14: a new kind of value is a new column).
-- A named need on a client search ("ground floor", "existing kitchen") is now checked on a typed field of his listings that
-- Claude chose from the listing contract's fields (a listing column, or a field on file by its key), by a test (match,
-- at_least, at_most, within_days, present) against a value of the field's type. Each part is a typed column of the need's
-- own row, on the say's named needs ("searchSayFeatures") and the requirement's named needs ("searchFeatureNeeds").
-- Added (each NULLABLE; a need not tied to a field keeps them empty): "field" varchar(160), "test" varchar(16),
--   "valueNumber" double precision, "valueText" text, "valueBool" boolean.
-- Additive only: nothing is dropped, renamed, deleted or rewritten; every row keeps every value. Safe to run twice.
-- Run: npx tsx scripts/db-migrate.ts --only 0069_search_need_fields
ALTER TABLE "searchSayFeatures" ADD COLUMN IF NOT EXISTS "field" varchar(160);
--> statement-breakpoint
ALTER TABLE "searchSayFeatures" ADD COLUMN IF NOT EXISTS "test" varchar(16);
--> statement-breakpoint
ALTER TABLE "searchSayFeatures" ADD COLUMN IF NOT EXISTS "valueNumber" double precision;
--> statement-breakpoint
ALTER TABLE "searchSayFeatures" ADD COLUMN IF NOT EXISTS "valueText" text;
--> statement-breakpoint
ALTER TABLE "searchSayFeatures" ADD COLUMN IF NOT EXISTS "valueBool" boolean;
--> statement-breakpoint
ALTER TABLE "searchFeatureNeeds" ADD COLUMN IF NOT EXISTS "field" varchar(160);
--> statement-breakpoint
ALTER TABLE "searchFeatureNeeds" ADD COLUMN IF NOT EXISTS "test" varchar(16);
--> statement-breakpoint
ALTER TABLE "searchFeatureNeeds" ADD COLUMN IF NOT EXISTS "valueNumber" double precision;
--> statement-breakpoint
ALTER TABLE "searchFeatureNeeds" ADD COLUMN IF NOT EXISTS "valueText" text;
--> statement-breakpoint
ALTER TABLE "searchFeatureNeeds" ADD COLUMN IF NOT EXISTS "valueBool" boolean;
