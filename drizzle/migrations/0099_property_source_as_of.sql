-- A BUILDING'S CURRENT STATE FROM THE NEWER DOCUMENT (the owner, 10-22: 841 Lorimer Street, Redwood City, in two reports carried the
-- older report's property ID, because that report's save ended last).
--   1. "properties"."sourceAsOf" timestamptz: the day the document the building's current state is from is as of (its own date,
--      else its upload's time). The upload pipeline writes a document's values over the building's only when that document is
--      newer; an older one only adds what the building has none of.
-- Additive: one new empty column; nothing is moved, changed or dropped. Safe to run twice. Run after 0098.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0099_property_source_as_of
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "sourceAsOf" timestamp with time zone;
