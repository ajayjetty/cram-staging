-- HIS WORDS, ONE PER SAY (the owner's yes, 10-21, D18: a client search's words got "[amended] ..." appended on each later say, one
-- text with a mark the code split again; rule 14). A text array, one entry per say; "said" keeps the first say's words.
--   1. The column added: searches."saidSays" text[].
--   2. BACKUP FIRST, IN THE DATABASE: every search whose words hold the mark, its id, business and words, into
--      "searchSaidBackup0091". Moved, never deleted (rule 5); nothing reads it.
--   3. Those searches' words moved: each say into "saidSays", in order; "said" the first say's words.
-- Safe to run twice: the copy and the move touch only rows that still hold the mark. Run BEFORE the code that reads it goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0091_search_said_per_say
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "saidSays" text[];
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "searchSaidBackup0091" AS SELECT "id", "businessId", "said", now() AS "copiedAt" FROM "searches" WHERE false;
--> statement-breakpoint
INSERT INTO "searchSaidBackup0091" ("id", "businessId", "said", "copiedAt")
  SELECT s."id", s."businessId", s."said", now() FROM "searches" s
  WHERE strpos(s."said", E'\n[amended] ') > 0 AND NOT EXISTS (SELECT 1 FROM "searchSaidBackup0091" b WHERE b."id" = s."id");
--> statement-breakpoint
UPDATE "searches" SET "saidSays" = string_to_array("said", E'\n[amended] '), "said" = split_part("said", E'\n[amended] ', 1)
  WHERE strpos("said", E'\n[amended] ') > 0;
