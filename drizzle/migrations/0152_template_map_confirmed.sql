-- A FORM'S BLANK MAP, CONFIRMED BY HIM ONCE (the owner, 10-23, D4). Blanks are found by the form's layout; the first fill shows him the
-- map (each place and what fills it), he confirms, it is kept and reused: later fills never look for places again. "documentTemplates"
-- gains "mapConfirmedAt" (timestamptz) and "mapConfirmedBy" (integer, the login that confirmed). None: not confirmed yet (every form
-- before 0152: its first fill after this release shows him its map).
-- Additive: two empty columns; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0152_template_map_confirmed
ALTER TABLE "documentTemplates" ADD COLUMN IF NOT EXISTS "mapConfirmedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "documentTemplates" ADD COLUMN IF NOT EXISTS "mapConfirmedBy" integer;
--> statement-breakpoint
COMMENT ON COLUMN "documentTemplates"."mapConfirmedAt" IS 'When he confirmed the form''s blank map (D4, 0152); later fills reuse it and never look for places again.';
