-- FIGURES AND DAYS KEPT AS TEXT, IN COLUMNS OF THEIR TYPE (step 6, 10-19; the owner's rule 14: values are typed columns).
-- A shortlisted business's map rating and distance were figures kept as text ("4.6", "0.8"), and a channel reading's day was
-- a day kept as text ("2026-10-18"). Each gets a column of its own type beside the old one (an existing column's type is
-- never changed in place), and the code writes and reads only the new one from now on.
-- Additive only: three new NULLABLE columns and one unique index, and one NOT NULL relaxed ("channelSignals"."day", which
-- nothing writes any more; its own unique index is left as it is). Nothing is dropped, renamed, deleted or rewritten; the
-- text columns are left exactly as they are (rule 5). Safe to run twice: every copy fills only an empty column, and only
-- where the text is a figure (digits, one point) or a day (YYYY-MM-DD that is a real day).
--
-- Added: "savedBusinesses"."ratingValue" double precision, "savedBusinesses"."distanceMilesValue" double precision,
-- "channelSignals"."dayOn" date, and the unique index "channelSignals_biz_channel_metric_dayOn_uq" (one reading per
-- business, channel, measure and day, as the text day's index keeps).
--
-- The last statement counts every value that did not land in its typed home and stops the release when there is one.
--
-- The one command: npx tsx scripts/db-migrate.ts --only 0056_reading_figures

ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "ratingValue" double precision;
--> statement-breakpoint
ALTER TABLE "savedBusinesses" ADD COLUMN IF NOT EXISTS "distanceMilesValue" double precision;
--> statement-breakpoint
ALTER TABLE "channelSignals" ADD COLUMN IF NOT EXISTS "dayOn" date;
--> statement-breakpoint
-- Nothing writes the text day any more, so a new reading has none: its NOT NULL is relaxed (no value changes).
ALTER TABLE "channelSignals" ALTER COLUMN "day" DROP NOT NULL;
--> statement-breakpoint
UPDATE "savedBusinesses" SET "ratingValue" = btrim("rating")::float8
  WHERE "ratingValue" IS NULL AND btrim(coalesce("rating", '')) ~ '^[0-9]{1,3}(\.[0-9]+)?$';
--> statement-breakpoint
UPDATE "savedBusinesses" SET "distanceMilesValue" = btrim("distanceMiles")::float8
  WHERE "distanceMilesValue" IS NULL AND btrim(coalesce("distanceMiles", '')) ~ '^[0-9]{1,6}(\.[0-9]+)?$';
--> statement-breakpoint
-- A day only where it is one: YYYY-MM-DD that is a real day; one that is not (2026-02-30) is left empty and counted below.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT "id", "day" FROM "channelSignals" WHERE "dayOn" IS NULL AND "day" ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' LOOP
    BEGIN
      UPDATE "channelSignals" SET "dayOn" = r."day"::date WHERE "id" = r."id";
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
      NULL;
    END;
  END LOOP;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "channelSignals_biz_channel_metric_dayOn_uq" ON "channelSignals" ("businessId", "channel", "metric", "dayOn");
--> statement-breakpoint
-- ===== THE COUNT: every value still only in text is listed and counted; any at all stops the release =====
DO $$
DECLARE
  r record;
  cnt integer;
  total integer := 0;
BEGIN
  cnt := 0;
  FOR r IN SELECT "id", "rating" AS v FROM "savedBusinesses" WHERE btrim(coalesce("rating", '')) <> '' AND "ratingValue" IS NULL LOOP
    RAISE NOTICE 'leftover savedBusinesses.rating #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'savedBusinesses.rating: % leftover', cnt; total := total + cnt;
  cnt := 0;
  FOR r IN SELECT "id", "distanceMiles" AS v FROM "savedBusinesses" WHERE btrim(coalesce("distanceMiles", '')) <> '' AND "distanceMilesValue" IS NULL LOOP
    RAISE NOTICE 'leftover savedBusinesses.distanceMiles #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'savedBusinesses.distanceMiles: % leftover', cnt; total := total + cnt;
  cnt := 0;
  FOR r IN SELECT "id", "day" AS v FROM "channelSignals" WHERE btrim(coalesce("day", '')) <> '' AND "dayOn" IS NULL LOOP
    RAISE NOTICE 'leftover channelSignals.day #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'channelSignals.day: % leftover', cnt; total := total + cnt;

  IF total > 0 THEN
    RAISE EXCEPTION '0056_reading_figures: % value(s) could not be typed (listed above); nothing was applied', total;
  END IF;
END $$;
