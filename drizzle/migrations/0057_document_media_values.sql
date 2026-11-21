-- A PICTURE'S TAGS AND A PRINT DESIGN'S BLOCKS, TYPED (step 6, 10-19; the owner's rule 14: values are typed columns).
-- Run with: npx tsx scripts/db-migrate.ts --only 0057_document_media_values
--
-- Added:
--   "mediaAssets"."tagList" text[]      a photo's or video's tags (was the JSON list "tags")
--   "designAssetBlocks"                 a print design's blocks, one row each (heading, body, imageUrl), in order
--                                       (was the JSON list "designAssets"."bodyJson")
-- The child table: its business, its design by a real foreign key, its place ("position", unique per design), its typed
-- parts, when it was made; the tenant wall as every account's table has it (0041 "heldSends").
--
-- WHY: the code now writes and reads only these (db.ts insertMediaAsset and its readers through the drizzle key `tags`;
-- db.ts createDesignAsset and designBlocks, printPublic.ts).
--
-- Additive only: one new NULLABLE column and one new table. Nothing is dropped, renamed, deleted or rewritten; no existing
-- column or row changes ("tags" and "bodyJson" keep every value). Safe to run twice: every copy fills only what is empty.
--
-- WHAT IS COPIED, typed by SQL type tests:
--   - "mediaAssets"."tags" -> "tagList": a list whose every item is words (blank items are empty, left out).
--   - "designAssets"."bodyJson" -> "designAssetBlocks": each block whose words ("text") are words, with its heading and
--     its picture ("image") when they are words.
-- NOT MOVED (documents, not facts; they stay JSON, said in the schema): "mediaAssets"."extraction" (the vision reading as
-- it came back; its caption, tags and quality land in their own columns) and "deliverables"."enrichment" (written and read
-- by nothing).
--
-- LEFTOVERS: the last statement lists every value of these JSON columns that has no typed home after the copy and stops
-- the release (nothing applied) unless there are none.
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "tagList" text[];
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "designAssetBlocks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "designAssetId" integer NOT NULL REFERENCES "designAssets"("id"),
  "position" integer NOT NULL,
  "heading" text,
  "body" text NOT NULL,
  "imageUrl" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "design_asset_blocks_place_uq" ON "designAssetBlocks" ("designAssetId", "position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5). The tenant wall: only the account's own rows.
GRANT SELECT, INSERT, UPDATE ON "designAssetBlocks" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "designAssetBlocks_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "designAssetBlocks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "designAssetBlocks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "designAssetBlocks_tenant" ON "designAssetBlocks";
--> statement-breakpoint
CREATE POLICY "designAssetBlocks_tenant" ON "designAssetBlocks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
UPDATE "mediaAssets" SET "tagList" = ARRAY(
    SELECT t FROM jsonb_array_elements_text("tags") WITH ORDINALITY x(t, k) WHERE btrim(t) <> '' ORDER BY k)
WHERE "tagList" IS NULL AND jsonb_typeof("tags") = 'array' AND jsonb_array_length("tags") > 0
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tags") e WHERE jsonb_typeof(e) <> 'string');
--> statement-breakpoint
INSERT INTO "designAssetBlocks" ("businessId", "designAssetId", "position", "heading", "body", "imageUrl")
SELECT d."businessId", d."id", (e.n - 1)::int,
  CASE WHEN jsonb_typeof(e.v->'heading') = 'string' AND btrim(e.v->>'heading') <> '' THEN e.v->>'heading' END,
  e.v->>'text',
  CASE WHEN jsonb_typeof(e.v->'image') = 'string' AND btrim(e.v->>'image') <> '' THEN e.v->>'image' END
FROM "designAssets" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."bodyJson") = 'array' THEN d."bodyJson" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'text') = 'string' AND btrim(e.v->>'text') <> ''
  AND coalesce(jsonb_typeof(e.v->'heading'), 'null') IN ('string', 'null')
  AND coalesce(jsonb_typeof(e.v->'image'), 'null') IN ('string', 'null')
ON CONFLICT ("designAssetId", "position") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS: every value of these JSON columns with no typed home, listed; the release stops unless there are none ──
DO $$
DECLARE
  r record;
  n_tags int := 0; n_body int := 0;
  total int;
BEGIN
  -- "mediaAssets"."tags": a list with items not yet in "tagList", or a value that is no list.
  FOR r IN SELECT m."id", m."tags" AS v FROM "mediaAssets" m
    WHERE m."tags" IS NOT NULL AND m."tags" NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb)
      AND (jsonb_typeof(m."tags") <> 'array'
        OR (m."tagList" IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(m."tags") e WHERE e NOT IN ('null'::jsonb, '""'::jsonb)))
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(m."tags") e WHERE jsonb_typeof(e) = 'string' AND btrim(e #>> '{}') <> '' AND NOT ((e #>> '{}') = ANY (coalesce(m."tagList", '{}'::text[])))))
  LOOP RAISE NOTICE 'leftover mediaAssets.tags #%: %', r."id", r.v; n_tags := n_tags + 1; END LOOP;
  RAISE NOTICE 'mediaAssets.tags: % leftover', n_tags;

  -- "designAssets"."bodyJson": each block with no row at its place, and a value that is no list.
  FOR r IN SELECT d."id", e.v FROM "designAssets" d,
      jsonb_array_elements(CASE WHEN jsonb_typeof(d."bodyJson") = 'array' THEN d."bodyJson" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '{}'::jsonb, '""'::jsonb)
      AND NOT EXISTS (SELECT 1 FROM "designAssetBlocks" b WHERE b."designAssetId" = d."id" AND b."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover designAssets.bodyJson #%: %', r."id", r.v; n_body := n_body + 1; END LOOP;
  FOR r IN SELECT d."id", d."bodyJson" AS v FROM "designAssets" d
    WHERE d."bodyJson" IS NOT NULL AND jsonb_typeof(d."bodyJson") NOT IN ('array', 'null') AND d."bodyJson" NOT IN ('""'::jsonb, '{}'::jsonb)
  LOOP RAISE NOTICE 'leftover designAssets.bodyJson #%: %', r."id", r.v; n_body := n_body + 1; END LOOP;
  -- a block's part with no column: a key other than heading, text and image, or a heading or picture that is not words.
  FOR r IN SELECT d."id", g.key AS k, g.value AS v FROM "designAssets" d,
      jsonb_array_elements(CASE WHEN jsonb_typeof(d."bodyJson") = 'array' THEN d."bodyJson" ELSE '[]'::jsonb END) e(v),
      jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) g
    WHERE (g.key NOT IN ('heading', 'text', 'image') AND g.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb))
      OR (g.key IN ('heading', 'image') AND jsonb_typeof(g.value) NOT IN ('string', 'null'))
  LOOP RAISE NOTICE 'leftover designAssets.bodyJson block part #%: %', r."id", r.k || ': ' || r.v::text; n_body := n_body + 1; END LOOP;
  RAISE NOTICE 'designAssets.bodyJson: % leftover', n_body;

  total := n_tags + n_body;
  IF total > 0 THEN RAISE EXCEPTION '0057_document_media_values: % value(s) could not be typed (listed above); nothing was applied', total; END IF;
END $$;
