-- AN EARLIER SHORTLIST IS KEPT AS ITS OWN ROWS, MARKED, NEVER WRITTEN OVER (the desk's F7/06, L4 and #111, 10-22: after the brief
-- changed, the new shortlist was written over the old one's rows, so the earlier version was gone though the reply said it was kept).
-- "searchRankings" gains "supersededAt" (when a newer ranking of the same search replaced it) and "supersededById" (which). A new
-- ranking is a new row with rows of its own; the one before is marked, its rows untouched. One CURRENT ranking per search: the
-- unique index on (businessId, searchId) is replaced by the same index over the rankings not superseded. Every ranking on file now
-- is current (none is marked), so nothing is changed in the data, and nothing is deleted.
-- Additive: two empty columns, and the one unique index made partial. Safe to run twice. Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0125_rankings_kept_earlier
ALTER TABLE "searchRankings" ADD COLUMN IF NOT EXISTS "supersededAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "searchRankings" ADD COLUMN IF NOT EXISTS "supersededById" integer;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "search_rankings_business_search_current_uq" ON "searchRankings" ("businessId", "searchId") WHERE "supersededAt" IS NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS "search_rankings_business_search_uq";
