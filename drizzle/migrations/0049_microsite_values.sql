-- A PAGE'S LISTS AND THE SITE UPDATES' STATE, TYPED (step 6, 10-19; the owner's rule 14: values are typed columns).
-- Run with: npx tsx scripts/db-migrate.ts --only 0049_microsite_values
--
-- Added:
--   "microsites"."growthPaused" boolean, "growthLastRunAt" timestamptz, "growthLastScore" double precision
--   "pageKeyFacts"        a page's key figures, one row each (label, value)
--   "pageFactTables"      a page's tables of facts, one row each (heading, columnNames text[])
--   "pageFactTableRows"   each table's rows, one row each (cells text[])
--   "pageGrowthAnswers"   the answers the automatic site updates carry (question, answer, sourceKind, sourceIds integer[])
--   "pageGrowthEvents"    the site updates' history, one line each (at, kind, summary)
-- Each child table: its business, its page (or table) by a real foreign key, its place in the list ("position", unique per
-- parent), its typed parts, when it was made; the tenant wall as every account's table has it (0041 "heldSends").
--
-- WHY: the page kept its key figures ("keyFacts"), its tables ("factTables") and the site updates' state (inside "details")
-- as JSON. The code now writes and reads only these columns and rows (server/pages.ts, server/siteGrowth.ts).
--
-- Additive only: three new NULLABLE columns on "microsites" and five new tables. Nothing is dropped, renamed, deleted or
-- rewritten; no existing column or row changes ("contentJson", "details", "keyFacts", "factTables" keep every value).
-- Safe to run twice: every copy fills only what is still empty.
--
-- WHAT IS COPIED, typed by SQL type tests:
--   - "keyFacts" -> "pageKeyFacts": each entry whose label and value are words.
--   - "factTables" -> "pageFactTables" and "pageFactTableRows": each table whose heading is words and whose columns are all
--     words; each of its rows whose cells are all words, figures or empty (a figure kept as its digits, empty as '').
--   - "details"->'growth' -> the growth columns and rows: paused only when true or false, the last run only when it is a
--     date and time, the score only when a number; each answer whose question and answer are words, whose source is one
--     of hours, contact, offer, review, note and whose ids (when any) are whole numbers; each history line whose moment is
--     a date and time, whose kind is one of drafted, grown, reverted, paused, resumed and whose line is words.
--   - "contentJson" -> "sections", ONLY for a page that has no sections at all and whose every entry is a section: each
--     entry of a section kind the page shows, as it is; an entry with no kind is the old flat card ({heading, body}), a text
--     section; the design entry is the look, copied in G3.8, and is no section.
-- NOT COPIED AGAIN: the page's own facts inside "details" (price, days, times, place, places, button, terms, notes) and the
-- design entry's look and colour were copied to their columns in G3.8 (scripts/copy-g3-8-1017.ts); he has changed or
-- cleared some since, and copying them again would put back a value he took off.
--
-- LEFTOVERS: the last statement lists every value of these JSON parts that has no typed home after the copy and stops the
-- release (nothing applied) unless there are none.
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "growthPaused" boolean;
--> statement-breakpoint
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "growthLastRunAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "growthLastScore" double precision;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pageKeyFacts" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "micrositeId" integer NOT NULL REFERENCES "microsites"("id"),
  "position" integer NOT NULL,
  "label" text NOT NULL,
  "value" text NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "page_key_facts_place_uq" ON "pageKeyFacts" ("micrositeId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pageFactTables" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "micrositeId" integer NOT NULL REFERENCES "microsites"("id"),
  "position" integer NOT NULL,
  "heading" text NOT NULL,
  "columnNames" text[] NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "page_fact_tables_place_uq" ON "pageFactTables" ("micrositeId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pageFactTableRows" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "factTableId" integer NOT NULL REFERENCES "pageFactTables"("id"),
  "position" integer NOT NULL,
  "cells" text[] NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "page_fact_table_rows_place_uq" ON "pageFactTableRows" ("factTableId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pageGrowthAnswers" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "micrositeId" integer NOT NULL REFERENCES "microsites"("id"),
  "position" integer NOT NULL,
  "question" text NOT NULL,
  "answer" text NOT NULL,
  "sourceKind" varchar(16) NOT NULL,
  "sourceIds" integer[],
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "page_growth_answers_place_uq" ON "pageGrowthAnswers" ("micrositeId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pageGrowthEvents" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "micrositeId" integer NOT NULL REFERENCES "microsites"("id"),
  "position" integer NOT NULL,
  "at" timestamp with time zone NOT NULL,
  "kind" varchar(16) NOT NULL,
  "summary" text NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "page_growth_events_place_uq" ON "pageGrowthEvents" ("micrositeId", "position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5). The tenant wall: only the account's own rows.
GRANT SELECT, INSERT, UPDATE ON "pageKeyFacts", "pageFactTables", "pageFactTableRows", "pageGrowthAnswers", "pageGrowthEvents" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "pageKeyFacts_id_seq", "pageFactTables_id_seq", "pageFactTableRows_id_seq", "pageGrowthAnswers_id_seq", "pageGrowthEvents_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "pageKeyFacts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageKeyFacts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pageKeyFacts_tenant" ON "pageKeyFacts";
--> statement-breakpoint
CREATE POLICY "pageKeyFacts_tenant" ON "pageKeyFacts" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "pageFactTables" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageFactTables" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pageFactTables_tenant" ON "pageFactTables";
--> statement-breakpoint
CREATE POLICY "pageFactTables_tenant" ON "pageFactTables" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "pageFactTableRows" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageFactTableRows" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pageFactTableRows_tenant" ON "pageFactTableRows";
--> statement-breakpoint
CREATE POLICY "pageFactTableRows_tenant" ON "pageFactTableRows" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "pageGrowthAnswers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageGrowthAnswers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pageGrowthAnswers_tenant" ON "pageGrowthAnswers";
--> statement-breakpoint
CREATE POLICY "pageGrowthAnswers_tenant" ON "pageGrowthAnswers" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "pageGrowthEvents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageGrowthEvents" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pageGrowthEvents_tenant" ON "pageGrowthEvents";
--> statement-breakpoint
CREATE POLICY "pageGrowthEvents_tenant" ON "pageGrowthEvents" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
INSERT INTO "pageKeyFacts" ("businessId", "micrositeId", "position", "label", "value")
SELECT m."businessId", m."id", (e.n - 1)::int, e.v->>'label', e.v->>'value'
FROM "microsites" m, jsonb_array_elements(CASE WHEN jsonb_typeof(m."keyFacts") = 'array' THEN m."keyFacts" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'label') = 'string' AND btrim(e.v->>'label') <> '' AND jsonb_typeof(e.v->'value') = 'string' AND btrim(e.v->>'value') <> ''
ON CONFLICT ("micrositeId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "pageFactTables" ("businessId", "micrositeId", "position", "heading", "columnNames")
SELECT m."businessId", m."id", (e.n - 1)::int, e.v->>'heading', ARRAY(SELECT c FROM jsonb_array_elements_text(e.v->'columns') WITH ORDINALITY x(c, k) ORDER BY k)
FROM "microsites" m, jsonb_array_elements(CASE WHEN jsonb_typeof(m."factTables") = 'array' THEN m."factTables" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'heading') = 'string' AND btrim(e.v->>'heading') <> ''
  AND jsonb_typeof(e.v->'columns') = 'array' AND jsonb_array_length(e.v->'columns') > 0
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e.v->'columns') c WHERE jsonb_typeof(c) <> 'string')
ON CONFLICT ("micrositeId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "pageFactTableRows" ("businessId", "factTableId", "position", "cells")
SELECT t."businessId", t."id", (r.n - 1)::int,
  ARRAY(SELECT CASE WHEN jsonb_typeof(c) = 'null' THEN '' ELSE c #>> '{}' END FROM jsonb_array_elements(r.v) WITH ORDINALITY x(c, k) ORDER BY k)
FROM "microsites" m
JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m."factTables") = 'array' THEN m."factTables" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n) ON true
JOIN "pageFactTables" t ON t."micrositeId" = m."id" AND t."position" = e.n - 1
JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'rows') = 'array' THEN e.v->'rows' ELSE '[]'::jsonb END) WITH ORDINALITY r(v, n) ON true
WHERE jsonb_typeof(r.v) = 'array'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r.v) c WHERE jsonb_typeof(c) NOT IN ('string', 'number', 'null'))
ON CONFLICT ("factTableId", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "microsites" SET "growthPaused" = ("details"->'growth'->>'paused')::boolean
WHERE "growthPaused" IS NULL AND jsonb_typeof("details"->'growth'->'paused') = 'boolean';
--> statement-breakpoint
UPDATE "microsites" SET "growthLastRunAt" = ("details"->'growth'->>'lastRunAt')::timestamptz
WHERE "growthLastRunAt" IS NULL AND jsonb_typeof("details"->'growth'->'lastRunAt') = 'string'
  AND ("details"->'growth'->>'lastRunAt') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
--> statement-breakpoint
UPDATE "microsites" SET "growthLastScore" = ("details"->'growth'->>'lastScore')::float8
WHERE "growthLastScore" IS NULL AND jsonb_typeof("details"->'growth'->'lastScore') = 'number';
--> statement-breakpoint
INSERT INTO "pageGrowthAnswers" ("businessId", "micrositeId", "position", "question", "answer", "sourceKind", "sourceIds")
SELECT m."businessId", m."id", (e.n - 1)::int, e.v->>'q', e.v->>'a', e.v->'source'->>'kind',
  CASE WHEN jsonb_typeof(e.v->'source'->'ids') = 'array' THEN ARRAY(SELECT (i #>> '{}')::int FROM jsonb_array_elements(e.v->'source'->'ids') WITH ORDINALITY x(i, k) ORDER BY k) ELSE NULL END
FROM "microsites" m, jsonb_array_elements(CASE WHEN jsonb_typeof(m."details"->'growth'->'answers') = 'array' THEN m."details"->'growth'->'answers' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'q') = 'string' AND btrim(e.v->>'q') <> '' AND jsonb_typeof(e.v->'a') = 'string' AND btrim(e.v->>'a') <> ''
  AND (e.v->'source'->>'kind') IN ('hours', 'contact', 'offer', 'review', 'note')
  AND (jsonb_typeof(e.v->'source'->'ids') IS NULL OR jsonb_typeof(e.v->'source'->'ids') = 'null'
    OR (jsonb_typeof(e.v->'source'->'ids') = 'array' AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(e.v->'source'->'ids') i
      WHERE jsonb_typeof(i) <> 'number' OR (i #>> '{}') !~ '^[0-9]+$' OR (i #>> '{}')::numeric > 2147483647)))
ON CONFLICT ("micrositeId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "pageGrowthEvents" ("businessId", "micrositeId", "position", "at", "kind", "summary")
SELECT m."businessId", m."id", (e.n - 1)::int, (e.v->>'at')::timestamptz, e.v->>'kind', e.v->>'summary'
FROM "microsites" m, jsonb_array_elements(CASE WHEN jsonb_typeof(m."details"->'growth'->'history') = 'array' THEN m."details"->'growth'->'history' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'at') = 'string'
  AND (e.v->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$'
  AND (e.v->>'kind') IN ('drafted', 'grown', 'reverted', 'paused', 'resumed')
  AND jsonb_typeof(e.v->'summary') = 'string' AND btrim(e.v->>'summary') <> ''
ON CONFLICT ("micrositeId", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "microsites" m SET "sections" = s.list
FROM (
  SELECT c."id",
    jsonb_agg(CASE WHEN c.untyped THEN jsonb_build_object('type', 'rich_text', 'heading', coalesce(c.v->>'heading', ''), 'body', coalesce(c.v->>'body', ''))
                   ELSE c.v END ORDER BY c.n) AS list
  FROM (
    SELECT m2."id", e.v, e.n,
      (jsonb_typeof(e.v) = 'object' AND (e.v->'type' IS NULL OR jsonb_typeof(e.v->'type') = 'null')) AS untyped,
      (jsonb_typeof(e.v) = 'object' AND (
        ((e.v->'type' IS NULL OR jsonb_typeof(e.v->'type') = 'null')
          AND coalesce(jsonb_typeof(e.v->'heading'), 'string') IN ('string', 'null') AND coalesce(jsonb_typeof(e.v->'body'), 'string') IN ('string', 'null')
          AND btrim(coalesce(e.v->>'heading', '') || coalesce(e.v->>'body', '')) <> '')
        OR (e.v->>'type') IN ('rich_text', 'feature_grid', 'services_list', 'pricing_tiers', 'stats', 'testimonial', 'schedule', 'faq', 'gallery', 'map_hours', 'cta_banner'))) AS ok
    FROM "microsites" m2, jsonb_array_elements(m2."contentJson") WITH ORDINALITY e(v, n)
    WHERE m2."sections" IS NULL AND jsonb_typeof(m2."contentJson") = 'array'
      AND e.v NOT IN ('null'::jsonb, '{}'::jsonb) AND coalesce(e.v->>'type', '') <> 'design'
  ) c
  GROUP BY c."id"
  -- Only a page whose every entry is a section is filled; one with an entry that is none stays empty and is counted below.
  HAVING bool_and(c.ok)
) s
WHERE m."id" = s."id" AND m."sections" IS NULL;
--> statement-breakpoint
-- ── THE LEFTOVERS: every value of these JSON parts with no typed home, listed; the release stops unless there are none ──
DO $$
DECLARE
  r record;
  n_key int := 0; n_tab int := 0; n_row int := 0; n_paused int := 0; n_run int := 0; n_score int := 0; n_ans int := 0; n_hist int := 0; n_growth int := 0; n_content int := 0;
  total int;
BEGIN
  -- "keyFacts": each entry with no row at its place, and a value that is no list at all.
  FOR r IN SELECT m."id", e.v FROM "microsites" m,
      jsonb_array_elements(CASE WHEN jsonb_typeof(m."keyFacts") = 'array' THEN m."keyFacts" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
      AND NOT EXISTS (SELECT 1 FROM "pageKeyFacts" k WHERE k."micrositeId" = m."id" AND k."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover microsites.keyFacts #%: %', r."id", r.v; n_key := n_key + 1; END LOOP;
  FOR r IN SELECT m."id", m."keyFacts" AS v FROM "microsites" m
    WHERE m."keyFacts" IS NOT NULL AND jsonb_typeof(m."keyFacts") NOT IN ('array', 'null') AND m."keyFacts" NOT IN ('""'::jsonb, '{}'::jsonb)
  LOOP RAISE NOTICE 'leftover microsites.keyFacts #%: %', r."id", r.v; n_key := n_key + 1; END LOOP;
  RAISE NOTICE 'microsites.keyFacts: % leftover', n_key;

  -- "factTables": each table with no row at its place (or not a list), and each of its rows with no row at its place.
  FOR r IN SELECT m."id", e.v FROM "microsites" m,
      jsonb_array_elements(CASE WHEN jsonb_typeof(m."factTables") = 'array' THEN m."factTables" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
      AND NOT EXISTS (SELECT 1 FROM "pageFactTables" t WHERE t."micrositeId" = m."id" AND t."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover microsites.factTables #%: %', r."id", r.v; n_tab := n_tab + 1; END LOOP;
  FOR r IN SELECT m."id", m."factTables" AS v FROM "microsites" m
    WHERE m."factTables" IS NOT NULL AND jsonb_typeof(m."factTables") NOT IN ('array', 'null') AND m."factTables" NOT IN ('""'::jsonb, '{}'::jsonb)
  LOOP RAISE NOTICE 'leftover microsites.factTables #%: %', r."id", r.v; n_tab := n_tab + 1; END LOOP;
  FOR r IN SELECT m."id", rw.v FROM "microsites" m
      JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m."factTables") = 'array' THEN m."factTables" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n) ON true
      JOIN "pageFactTables" t ON t."micrositeId" = m."id" AND t."position" = e.n - 1
      JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'rows') = 'array' THEN e.v->'rows' ELSE '[]'::jsonb END) WITH ORDINALITY rw(v, n) ON true
    WHERE rw.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb)
      AND NOT EXISTS (SELECT 1 FROM "pageFactTableRows" x WHERE x."factTableId" = t."id" AND x."position" = rw.n - 1)
  LOOP RAISE NOTICE 'leftover microsites.factTables (a row) #%: %', r."id", r.v; n_row := n_row + 1; END LOOP;
  RAISE NOTICE 'microsites.factTables: % leftover', n_tab + n_row;

  -- "details"->'growth': each part with no typed home.
  FOR r IN SELECT m."id", m."details"->'growth'->'paused' AS v FROM "microsites" m
    WHERE m."details"->'growth'->'paused' IS NOT NULL AND m."details"->'growth'->'paused' <> 'null'::jsonb AND m."growthPaused" IS NULL
  LOOP RAISE NOTICE 'leftover microsites.details growth.paused #%: %', r."id", r.v; n_paused := n_paused + 1; END LOOP;
  FOR r IN SELECT m."id", m."details"->'growth'->'lastRunAt' AS v FROM "microsites" m
    WHERE m."details"->'growth'->'lastRunAt' IS NOT NULL AND m."details"->'growth'->'lastRunAt' NOT IN ('null'::jsonb, '""'::jsonb) AND m."growthLastRunAt" IS NULL
  LOOP RAISE NOTICE 'leftover microsites.details growth.lastRunAt #%: %', r."id", r.v; n_run := n_run + 1; END LOOP;
  FOR r IN SELECT m."id", m."details"->'growth'->'lastScore' AS v FROM "microsites" m
    WHERE m."details"->'growth'->'lastScore' IS NOT NULL AND m."details"->'growth'->'lastScore' <> 'null'::jsonb AND m."growthLastScore" IS NULL
  LOOP RAISE NOTICE 'leftover microsites.details growth.lastScore #%: %', r."id", r.v; n_score := n_score + 1; END LOOP;
  FOR r IN SELECT m."id", e.v FROM "microsites" m,
      jsonb_array_elements(CASE WHEN jsonb_typeof(m."details"->'growth'->'answers') = 'array' THEN m."details"->'growth'->'answers' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '{}'::jsonb)
      AND NOT EXISTS (SELECT 1 FROM "pageGrowthAnswers" a WHERE a."micrositeId" = m."id" AND a."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover microsites.details growth.answers #%: %', r."id", r.v; n_ans := n_ans + 1; END LOOP;
  FOR r IN SELECT m."id", e.v FROM "microsites" m,
      jsonb_array_elements(CASE WHEN jsonb_typeof(m."details"->'growth'->'history') = 'array' THEN m."details"->'growth'->'history' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '{}'::jsonb)
      AND NOT EXISTS (SELECT 1 FROM "pageGrowthEvents" h WHERE h."micrositeId" = m."id" AND h."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover microsites.details growth.history #%: %', r."id", r.v; n_hist := n_hist + 1; END LOOP;
  -- A part of the growth state the product does not know, or a growth state that is no object.
  FOR r IN SELECT m."id", g.k, g.v FROM "microsites" m, jsonb_each(CASE WHEN jsonb_typeof(m."details"->'growth') = 'object' THEN m."details"->'growth' ELSE '{}'::jsonb END) g(k, v)
    WHERE g.k NOT IN ('paused', 'lastRunAt', 'lastScore', 'answers', 'history') AND g.v NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
  LOOP RAISE NOTICE 'leftover microsites.details growth.% #%: %', r.k, r."id", r.v; n_growth := n_growth + 1; END LOOP;
  FOR r IN SELECT m."id", m."details"->'growth' AS v FROM "microsites" m
    WHERE m."details"->'growth' IS NOT NULL AND jsonb_typeof(m."details"->'growth') NOT IN ('object', 'null')
  LOOP RAISE NOTICE 'leftover microsites.details growth #%: %', r."id", r.v; n_growth := n_growth + 1; END LOOP;
  RAISE NOTICE 'microsites.details (growth): % leftover', n_paused + n_run + n_score + n_ans + n_hist + n_growth;

  -- "contentJson": a page with no sections whose old list still holds an entry that is a section.
  FOR r IN SELECT m."id", e.v FROM "microsites" m, jsonb_array_elements(CASE WHEN jsonb_typeof(m."contentJson") = 'array' THEN m."contentJson" ELSE '[]'::jsonb END) e(v)
    WHERE m."sections" IS NULL AND e.v NOT IN ('null'::jsonb, '{}'::jsonb) AND coalesce(e.v->>'type', '') <> 'design'
  LOOP RAISE NOTICE 'leftover microsites.contentJson #%: %', r."id", r.v; n_content := n_content + 1; END LOOP;
  RAISE NOTICE 'microsites.contentJson: % leftover', n_content;

  total := n_key + n_tab + n_row + n_paused + n_run + n_score + n_ans + n_hist + n_growth + n_content;
  IF total > 0 THEN RAISE EXCEPTION '0049_microsite_values: % value(s) could not be typed (listed above); nothing was applied', total; END IF;
END $$;
