-- WHERE EACH FEATURE OF A LISTING COMES FROM, TYPED (the owner's FIX2, A T30: "the door is confirmed only by a note"; the desk's yes 10-31,
-- rule 14). Each feature of a listing (the grade-level door's words and count, dock doors, clear height, power) gets its source: report (a
-- file's reading gave it), broker_confirmed, client_said, owner_said (he said it in chat) or toured; and who relayed it, a contact by #id.
-- Code derives a listing's source from the reading that gave the value (listingsTable.ts); a reading said in chat carries the source
-- Claude typed for it (saidSource, saidVia). Additive: columns only, all nullable, no row changed (a value on file keeps no source until
-- the repair lists or fills it). Safe to run twice. Run BEFORE the code.
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "gradeDoorsSource" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "gradeDoorsVia" integer;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "gradeDoorCountSource" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "gradeDoorCountVia" integer;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "dockDoorsSource" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "dockDoorsVia" integer;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "clearHeightFtSource" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "clearHeightFtVia" integer;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "powerAmpsSource" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "powerAmpsVia" integer;
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "saidSource" text;
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "saidVia" integer;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_gradedoors_source_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_gradedoors_source_known" CHECK ("gradeDoorsSource" IS NULL OR "gradeDoorsSource" IN ('report', 'broker_confirmed', 'client_said', 'owner_said', 'toured'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_gradedoorcount_source_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_gradedoorcount_source_known" CHECK ("gradeDoorCountSource" IS NULL OR "gradeDoorCountSource" IN ('report', 'broker_confirmed', 'client_said', 'owner_said', 'toured'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_dockdoors_source_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_dockdoors_source_known" CHECK ("dockDoorsSource" IS NULL OR "dockDoorsSource" IN ('report', 'broker_confirmed', 'client_said', 'owner_said', 'toured'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_clearheightft_source_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_clearheightft_source_known" CHECK ("clearHeightFtSource" IS NULL OR "clearHeightFtSource" IN ('report', 'broker_confirmed', 'client_said', 'owner_said', 'toured'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_poweramps_source_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_poweramps_source_known" CHECK ("powerAmpsSource" IS NULL OR "powerAmpsSource" IN ('report', 'broker_confirmed', 'client_said', 'owner_said', 'toured'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listing_history_said_source_known') THEN
    ALTER TABLE "listingHistory" ADD CONSTRAINT "listing_history_said_source_known" CHECK ("saidSource" IS NULL OR "saidSource" IN ('broker_confirmed', 'client_said', 'owner_said', 'toured'));
  END IF;
END $$;
