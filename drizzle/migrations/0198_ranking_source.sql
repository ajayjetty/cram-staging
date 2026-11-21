-- THE REPORT A SHORTLIST WAS RANKED FROM, WITH ITS DATE (build-1031 W5, the owner's brief 10-30). A shortlist ranked from an Oct 4
-- report was kept as from a later file with every space "free" on that later day: the kept ranking named each listing's
-- newest file, not the report the ranking read. Two typed columns on the kept ranking:
--   "fromDocumentIds": the reports it was ranked from, each by its upload id (Claude passes them; each row's figures are that
--   report's own reading of the space);
--   "sourceAsOf": the day the newest of them is as of, so availability is said "as of" that report.
-- Additive. Rankings kept before this have no source on file and keep it so: the old-shape count (scripts/count-ranking-source.ts)
-- lists each for the owner; nothing is filled by a guess. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0198_ranking_source
ALTER TABLE "searchRankings" ADD COLUMN IF NOT EXISTS "fromDocumentIds" integer[];
--> statement-breakpoint
ALTER TABLE "searchRankings" ADD COLUMN IF NOT EXISTS "sourceAsOf" date;
--> statement-breakpoint
COMMENT ON COLUMN "searchRankings"."fromDocumentIds" IS 'The reports the ranking read, by upload id (0198, build-1031 W5).';
--> statement-breakpoint
COMMENT ON COLUMN "searchRankings"."sourceAsOf" IS 'The day the newest of those reports is as of (0198, build-1031 W5).';
