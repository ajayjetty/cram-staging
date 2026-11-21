-- A KEPT RANKING'S VALUES, TYPED (step 6, 10-19; the owner's rule 14: values are typed columns). Until now the ranking kept
-- for a client's search held the needs and rules said back, the rows shown and every listing that fit as JSON. From this
-- release the app writes and reads only the typed homes below (server/verticals/realestate/rankingKept.ts, searchRanking.ts).
-- Added:
--   "searchRankings": "needsSaid", "rulesSaid", "fitAddresses" (each text[]).
--   "searchRankingRows": one row per row shown (its place, the listing's address, how it was shown and its facts as shown),
--   with its ranking by a real foreign key, one row per place, and the tenant wall.
-- Additive only: new NULLABLE columns and one new table, and the old JSON columns "needs", "shown" and "fit" may now be
-- empty (their NOT NULL is lifted: nothing writes them any more). Nothing is dropped, renamed, deleted or rewritten; the old
-- JSON columns keep every value (dropping them waits for the owner's yes). Every value is copied ONLY where its typed home is
-- empty, and only when it is of the home's type. Safe to run twice. The last statement counts every value that did not
-- land, lists each, and stops the release (nothing applied) unless that count is 0.
-- Run: npx tsx scripts/db-migrate.ts --only 0047_search_ranking_values
ALTER TABLE "searchRankings" ADD COLUMN IF NOT EXISTS "needsSaid" text[];
--> statement-breakpoint
ALTER TABLE "searchRankings" ADD COLUMN IF NOT EXISTS "rulesSaid" text[];
--> statement-breakpoint
ALTER TABLE "searchRankings" ADD COLUMN IF NOT EXISTS "fitAddresses" text[];
--> statement-breakpoint
-- The old JSON is written by nothing from this release: a new ranking keeps none there, so it may be empty (nothing
-- else about the columns changes; their values stay).
ALTER TABLE "searchRankings" ALTER COLUMN "needs" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "searchRankings" ALTER COLUMN "shown" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "searchRankings" ALTER COLUMN "fit" DROP NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "searchRankingRows" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "rankingId" integer NOT NULL REFERENCES "searchRankings"("id"),
  "position" integer NOT NULL,
  "address" text NOT NULL,
  "label" text,
  "facts" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "search_ranking_rows_ranking_position_uq" ON "searchRankingRows" USING btree ("rankingId","position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "searchRankingRows" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "searchRankingRows_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "searchRankingRows" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searchRankingRows" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searchRankingRows_tenant" ON "searchRankingRows";
--> statement-breakpoint
CREATE POLICY "searchRankingRows_tenant" ON "searchRankingRows" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- The needs and every fit: each JSON list of words into its text[] (an empty list too: a ranking always has both).
UPDATE "searchRankings" SET "needsSaid" = (CASE WHEN jsonb_typeof("needs") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("needs") = 'array' THEN "needs" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "needsSaid" IS NULL AND jsonb_typeof("needs") = 'array' AND (("needs" IS NULL OR jsonb_typeof("needs") = 'null') OR (jsonb_typeof("needs") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("needs") = 'array' THEN "needs" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
UPDATE "searchRankings" SET "fitAddresses" = (CASE WHEN jsonb_typeof("fit") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("fit") = 'array' THEN "fit" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "fitAddresses" IS NULL AND jsonb_typeof("fit") = 'array' AND (("fit" IS NULL OR jsonb_typeof("fit") = 'null') OR (jsonb_typeof("fit") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("fit") = 'array' THEN "fit" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
UPDATE "searchRankings" SET "rulesSaid" = (CASE WHEN jsonb_typeof("rules") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("rules") = 'array' THEN "rules" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "rulesSaid" IS NULL AND jsonb_typeof("rules") = 'array' AND (("rules" IS NULL OR jsonb_typeof("rules") = 'null') OR (jsonb_typeof("rules") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("rules") = 'array' THEN "rules" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
-- The rows shown: one row per row, in the order shown, for each ranking with none yet, each when its address is words and
-- how it was shown and its facts are words (words shown as nothing are none).
INSERT INTO "searchRankingRows" ("businessId", "rankingId", "position", "address", "label", "facts")
SELECT k."businessId", k."id", (e.n - 1)::int, e.v->>'address', NULLIF(btrim(e.v->>'label'), ''), NULLIF(btrim(e.v->>'facts'), '')
FROM "searchRankings" k CROSS JOIN LATERAL jsonb_array_elements((CASE WHEN jsonb_typeof(k."shown") = 'array' THEN k."shown" ELSE '[]'::jsonb END)) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(k."shown") = 'array'
  AND NOT EXISTS (SELECT 1 FROM "searchRankingRows" x WHERE x."rankingId" = k."id")
  AND jsonb_typeof(e.v) = 'object' AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('address', 'label', 'facts'))
  AND coalesce(jsonb_typeof(e.v->'address') = 'string' AND btrim(e.v->'address' #>> '{}') <> '', false) AND ((e.v->'label' IS NULL OR jsonb_typeof(e.v->'label') = 'null') OR jsonb_typeof(e.v->'label') = 'string') AND ((e.v->'facts' IS NULL OR jsonb_typeof(e.v->'facts') = 'null') OR jsonb_typeof(e.v->'facts') = 'string')
ON CONFLICT ("rankingId", "position") DO NOTHING;
--> statement-breakpoint
-- THE LEFTOVER COUNT: every value still in the JSON with no typed home, listed and counted; any at all stops the release.
DO $$
DECLARE
  rec record;
  n integer;
  total integer := 0;
BEGIN
  n := 0;
  FOR rec IN SELECT k."id" AS id, k."needs"::text AS v FROM "searchRankings" k WHERE NOT (k."needs" IS NULL OR jsonb_typeof(k."needs") = 'null') AND k."needsSaid" IS NULL ORDER BY k."id" LOOP
    RAISE NOTICE 'leftover searchRankings.needs #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searchRankings.needs: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT k."id" AS id, k."fit"::text AS v FROM "searchRankings" k WHERE NOT (k."fit" IS NULL OR jsonb_typeof(k."fit") = 'null') AND k."fitAddresses" IS NULL ORDER BY k."id" LOOP
    RAISE NOTICE 'leftover searchRankings.fit #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searchRankings.fit: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT k."id" AS id, k."rules"::text AS v FROM "searchRankings" k WHERE NOT (k."rules" IS NULL OR jsonb_typeof(k."rules") = 'null') AND k."rulesSaid" IS NULL ORDER BY k."id" LOOP
    RAISE NOTICE 'leftover searchRankings.rules #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searchRankings.rules: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT k."id" AS id, k."shown"::text AS v FROM "searchRankings" k WHERE NOT ((k."shown" IS NULL OR jsonb_typeof(k."shown") = 'null') OR coalesce(CASE WHEN jsonb_typeof(k."shown") = 'array' THEN jsonb_array_length(k."shown") = 0 ELSE false END, false)) AND jsonb_typeof(k."shown") <> 'array'
      UNION ALL SELECT k."id", '[' || (e.n - 1) || '] ' || e.v::text FROM "searchRankings" k CROSS JOIN LATERAL jsonb_array_elements((CASE WHEN jsonb_typeof(k."shown") = 'array' THEN k."shown" ELSE '[]'::jsonb END)) WITH ORDINALITY e(v, n)
        WHERE jsonb_typeof(k."shown") = 'array' AND NOT EXISTS (SELECT 1 FROM "searchRankingRows" x WHERE x."rankingId" = k."id" AND x."position" = e.n - 1) ORDER BY 1 LOOP
    RAISE NOTICE 'leftover searchRankings.shown #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searchRankings.shown: % leftover', n;
  total := total + n;
  IF total > 0 THEN RAISE EXCEPTION '0047_search_ranking_values: % value(s) could not be typed (listed above); nothing was applied', total; END IF;
END $$;
