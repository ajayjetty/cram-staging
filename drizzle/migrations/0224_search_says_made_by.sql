-- WHO MADE A CLIENT'S SEARCH SAY, TYPED (plan 11-03, item 2.3b; DECISIONS 1aw (2), 1ax (1)): "him" for a say he made in a chat; none for a
-- say not known to be his, printed as his (rule 3: nothing is hidden on a guess). The handoff and the catch-up print every say. No
-- hand-written data (the owner, 11-04): no row is marked by its id. Additive: one nullable column, checked to its one value. Safe to run
-- twice; on an empty database the update below changes 0 rows.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0224_search_says_made_by
ALTER TABLE "searchSays" ADD COLUMN IF NOT EXISTS "madeBy" varchar(8);
DO $$ BEGIN
  ALTER TABLE "searchSays" ADD CONSTRAINT "search_says_made_by_check" CHECK ("madeBy" IS NULL OR "madeBy" IN ('him'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- "him": a say whose own change (the search's change written in the same moment, the same search) carries his login or his chat's thread.
UPDATE "searchSays" y SET "madeBy" = 'him'
FROM "recordChanges" c
WHERE y."madeBy" IS NULL AND c."businessId" = y."businessId" AND c."recordId" = y."searchId" AND c."createdAt" = y."createdAt"
  AND c.kind LIKE 'client_search%' AND (c."userId" IS NOT NULL OR c."threadId" IS NOT NULL);
