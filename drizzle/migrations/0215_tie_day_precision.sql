-- HOW EXACT A NEED'S DAY IS, TYPED (FIX3, the owner's yes 10-31: "a need said as a month is kept as a month (precision month); the test
-- judges by that precision"; rule 14: a new kind of value is a new typed column). A client search's named need tied to a field (its says,
-- its needs, and the document a need was made for) keeps beside valueDate how exact it is as said: day, month, season, quarter, half,
-- third or year, the registry's date precisions (the period's first day is kept in valueDate, as a listing's availability is: 0096). None (a need kept before 0215) is a day, as it was kept. Additive: columns
-- only, all nullable, no row changed. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0215_tie_day_precision
ALTER TABLE "searchFeatureNeeds" ADD COLUMN IF NOT EXISTS "valueDatePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "searchSayFeatures" ADD COLUMN IF NOT EXISTS "valueDatePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deliverableRequirementFeatures" ADD COLUMN IF NOT EXISTS "valueDatePrecision" varchar(8);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'search_feature_needs_day_precision_known') THEN
    ALTER TABLE "searchFeatureNeeds" ADD CONSTRAINT "search_feature_needs_day_precision_known" CHECK ("valueDatePrecision" IS NULL OR "valueDatePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'search_say_features_day_precision_known') THEN
    ALTER TABLE "searchSayFeatures" ADD CONSTRAINT "search_say_features_day_precision_known" CHECK ("valueDatePrecision" IS NULL OR "valueDatePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deliverable_requirement_features_day_precision_known') THEN
    ALTER TABLE "deliverableRequirementFeatures" ADD CONSTRAINT "deliverable_requirement_features_day_precision_known" CHECK ("valueDatePrecision" IS NULL OR "valueDatePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
END $$;
