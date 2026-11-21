-- A FIELD'S NAME IS KEPT WHOLE (rule 1, the owner's live read of 10-20 on 36: a report's field "availableSizeRange" was refused
-- because its name in plain words was longer than 60 characters). A field he added keeps its label whole, and so does a cell kept
-- as written that names it.
--   1. "entityAttributeDefs"."label": varchar(60) to text.
--   2. "listingCells"."fieldLabel": varchar(60) to text.
-- Widening only: every value stays exactly as it is (a varchar is read as text unchanged); nothing is dropped, renamed or
-- deleted. Safe to run twice (a text column altered to text is unchanged).
-- Run: npx tsx scripts/db-migrate.ts --only 0080_field_label_whole
ALTER TABLE "entityAttributeDefs" ALTER COLUMN "label" TYPE text;
--> statement-breakpoint
ALTER TABLE "listingCells" ALTER COLUMN "fieldLabel" TYPE text;
