-- A base rent under $0.50 a square foot a month is a misread, never a rent (the owner, 10-05). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- Every listing row of every account whose monthly rent is under 0.50 keeps its row; its rents are set to
-- NULL and the figures as they were are kept on the row under fields.rentMisread. NOTHING IS DELETED. Then
-- the listings table refuses such a rent from now on. Safe to run again: a row already cleared is not
-- touched twice. The counts are said as notes when it runs.

DO $$
DECLARE n_listings integer; n_history integer;
BEGIN
  UPDATE "listings" SET
    "fields" = "fields"
      || jsonb_build_object('rentMisread', jsonb_build_object(
           'rentMin', "fields"->'rentMin', 'rentMax', "fields"->'rentMax', 'rentUnit', "fields"->'rentUnit',
           'rentMonthMin', "fields"->'rentMonthMin', 'rentMonthMax', "fields"->'rentMonthMax'))
      || '{"rentMin": null, "rentMax": null, "rentMonthMin": null, "rentMonthMax": null}'::jsonb,
    "rentMonthMin" = NULL, "rentMonthMax" = NULL
  WHERE ("rentMonthMin" IS NOT NULL AND "rentMonthMin" < 0.5) OR ("rentMonthMax" IS NOT NULL AND "rentMonthMax" < 0.5);
  GET DIAGNOSTICS n_listings = ROW_COUNT;

  UPDATE "listingHistory" SET
    "fields" = "fields"
      || jsonb_build_object('rentMisread', jsonb_build_object(
           'rentMin', "fields"->'rentMin', 'rentMax', "fields"->'rentMax', 'rentUnit', "fields"->'rentUnit',
           'rentMonthMin', "fields"->'rentMonthMin', 'rentMonthMax', "fields"->'rentMonthMax'))
      || '{"rentMin": null, "rentMax": null, "rentMonthMin": null, "rentMonthMax": null}'::jsonb
  WHERE (jsonb_typeof("fields"->'rentMonthMin') = 'number' AND ("fields"->>'rentMonthMin')::numeric < 0.5)
     OR (jsonb_typeof("fields"->'rentMonthMax') = 'number' AND ("fields"->>'rentMonthMax')::numeric < 0.5);
  GET DIAGNOSTICS n_history = ROW_COUNT;

  RAISE NOTICE 'rents under $0.50 a month set to NULL: % listing rows, % history rows (rows kept, the figures kept under rentMisread)', n_listings, n_history;
END $$;

ALTER TABLE "listings" DROP CONSTRAINT IF EXISTS "listings_rent_floor";
ALTER TABLE "listings" ADD CONSTRAINT "listings_rent_floor"
  CHECK (("rentMonthMin" IS NULL OR "rentMonthMin" >= 0.5) AND ("rentMonthMax" IS NULL OR "rentMonthMax" >= 0.5));
