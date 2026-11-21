-- A LISTING'S CURRENT VALUES FROM THE NEWER REPORT (the owner's decision, 10-22): the newer report wins (its own date, else its
-- upload time); an older one uploaded later only adds its reading; what he stated in chat or edited by hand always stays.
--   1. "listings"."sourceAsOf" timestamptz: the day the newest file its current values are from is as of.
-- Additive: one new empty column; nothing is moved, changed or dropped. Safe to run twice. Run after 0099.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0100_listing_source_as_of
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sourceAsOf" timestamp with time zone;
