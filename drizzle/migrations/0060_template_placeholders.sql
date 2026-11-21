-- A FORM'S BLANKS, ONE TYPED ROW EACH (step 6, 10-19; the owner's rule 14: values are typed columns).
-- "documentTemplates"."placeholders" kept each blank read on his form as one JSON list ([{ token, label, field, ... }]: field
-- is the deal term it fills from). Each blank becomes a row of "templatePlaceholders", every part its own typed column.
-- Added: the table "templatePlaceholders" (id, businessId, templateId REFERENCES "documentTemplates"("id"), position, token,
-- label, field, trailingWord, leadingWord, leadingMark, trailingWords, rowLabel, part, everyPlace, fillAs, unit, name,
-- removedAt, createdAt; unique ("templateId", "position")), its business index and its row policy.
-- Additive only: nothing is dropped, renamed, deleted or rewritten; "placeholders" stays exactly as it is (rule 5). Safe to
-- run twice: a row is added only where its place is empty (ON CONFLICT DO NOTHING).
-- What is copied, by SQL type tests only: a blank only where its token and label are words; each other part where it is of
-- its type (words as words, everyPlace a true/false, "as" one of number, asTyped, "unit" one of months, years). The last
-- statement counts every blank that did not land, and every part of one that did not, and stops the release unless there
-- are none.
-- The one command: npx tsx scripts/db-migrate.ts --only 0060_template_placeholders
CREATE TABLE IF NOT EXISTS "templatePlaceholders" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "templateId" integer NOT NULL REFERENCES "documentTemplates"("id"),
  "position" integer NOT NULL,
  "token" text NOT NULL,
  "label" text NOT NULL,
  "field" text,
  "trailingWord" text,
  "leadingWord" text,
  "leadingMark" text,
  "trailingWords" text,
  "rowLabel" text,
  "part" text,
  "everyPlace" boolean,
  "fillAs" varchar(8),
  "unit" varchar(8),
  "name" text,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "template_placeholders_template_position_uq" ON "templatePlaceholders" USING btree ("templateId","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "template_placeholders_business_idx" ON "templatePlaceholders" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "templatePlaceholders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "templatePlaceholders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "templatePlaceholders_tenant" ON "templatePlaceholders";
--> statement-breakpoint
CREATE POLICY "templatePlaceholders_tenant" ON "templatePlaceholders" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
INSERT INTO "templatePlaceholders" ("businessId", "templateId", "position", "token", "label", "field", "trailingWord", "leadingWord", "leadingMark", "trailingWords", "rowLabel", "part", "everyPlace", "fillAs", "unit", "name")
SELECT t."businessId", t."id", (e.n - 1)::int, e.v->>'token', e.v->>'label',
  CASE WHEN jsonb_typeof(e.v->'field') = 'string' THEN e.v->>'field' END,
  CASE WHEN jsonb_typeof(e.v->'trailingWord') = 'string' THEN e.v->>'trailingWord' END,
  CASE WHEN jsonb_typeof(e.v->'leadingWord') = 'string' THEN e.v->>'leadingWord' END,
  CASE WHEN jsonb_typeof(e.v->'leadingMark') = 'string' THEN e.v->>'leadingMark' END,
  CASE WHEN jsonb_typeof(e.v->'trailingWords') = 'string' THEN e.v->>'trailingWords' END,
  CASE WHEN jsonb_typeof(e.v->'rowLabel') = 'string' THEN e.v->>'rowLabel' END,
  CASE WHEN jsonb_typeof(e.v->'part') = 'string' THEN e.v->>'part' END,
  CASE WHEN jsonb_typeof(e.v->'everyPlace') = 'boolean' THEN (e.v->>'everyPlace')::boolean END,
  CASE WHEN (e.v->>'as') IN ('number', 'asTyped') THEN e.v->>'as' END,
  CASE WHEN (e.v->>'unit') IN ('months', 'years') THEN e.v->>'unit' END,
  CASE WHEN jsonb_typeof(e.v->'name') = 'string' THEN e.v->>'name' END
FROM "documentTemplates" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."placeholders") = 'array' THEN t."placeholders" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'token') = 'string' AND jsonb_typeof(e.v->'label') = 'string'
ON CONFLICT ("templateId", "position") DO NOTHING;
--> statement-breakpoint
DO $$
DECLARE
  r record;
  n integer;
  total integer := 0;
BEGIN
  n := 0;
  FOR r IN
    -- a blank with no row at its place
    SELECT t."id", (e.n - 1)::int AS pos, '(blank)' AS part, e.v FROM "documentTemplates" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."placeholders") = 'array' THEN t."placeholders" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE jsonb_typeof(e.v) <> 'null' AND NOT EXISTS (SELECT 1 FROM "templatePlaceholders" p WHERE p."templateId" = t."id" AND p."position" = (e.n - 1)::int)
    UNION ALL
    -- a part of a blank that landed whose typed column is empty, or a key no column has
    SELECT t."id", (e.n - 1)::int, k.key, k.value FROM "documentTemplates" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."placeholders") = 'array' THEN t."placeholders" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n),
      "templatePlaceholders" p, jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k
    WHERE p."templateId" = t."id" AND p."position" = (e.n - 1)::int AND jsonb_typeof(k.value) <> 'null' AND (CASE k.key
      WHEN 'token' THEN false WHEN 'label' THEN false
      WHEN 'field' THEN p."field" IS NULL WHEN 'trailingWord' THEN p."trailingWord" IS NULL WHEN 'leadingWord' THEN p."leadingWord" IS NULL
      WHEN 'leadingMark' THEN p."leadingMark" IS NULL WHEN 'trailingWords' THEN p."trailingWords" IS NULL WHEN 'rowLabel' THEN p."rowLabel" IS NULL
      WHEN 'part' THEN p."part" IS NULL WHEN 'everyPlace' THEN p."everyPlace" IS NULL WHEN 'as' THEN p."fillAs" IS NULL
      WHEN 'unit' THEN p."unit" IS NULL WHEN 'name' THEN p."name" IS NULL ELSE true END)
    UNION ALL
    SELECT t."id", -1, '(whole)', t."placeholders" FROM "documentTemplates" t WHERE t."placeholders" IS NOT NULL AND jsonb_typeof(t."placeholders") NOT IN ('array', 'null')
  LOOP
    RAISE NOTICE 'leftover documentTemplates.placeholders #%: [%] % = %', r."id", r.pos, r.part, r.v::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'documentTemplates.placeholders: % leftover', n;
  total := total + n;
  IF total > 0 THEN
    RAISE EXCEPTION '0060_template_placeholders: % value(s) could not be typed (listed above); nothing was applied', total;
  END IF;
END $$;
