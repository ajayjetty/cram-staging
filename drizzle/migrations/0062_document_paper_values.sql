-- A FILLED PAPER'S OWN VALUES, TYPED (step 6, 10-19; the owner's rule 14). A letter, a form, a packet, an addendum.
-- Run with: npx tsx scripts/db-migrate.ts --only 0062_document_paper_values
--
-- Added:
--   "deliverablePapers"  one row per paper: "blanks" text[] (the lines still blank), "onForm" text[] (the term keys Claude marked
--                        as already on the form), "addressedTo", "leaseDated" (the day the lease is dated, as he said it),
--                        "packetKey" (the packet it was filled in), "packetKind", "contents" text[] (a packet's documents, in
--                        order), "earlierFileKeys" text[] (the files a tenant letter held before it was filled again)
--   "deliverableFields"  each field as the paper prints it, one row each, in order: "name" (a letter's plain name), "label" (a
--                        tenant letter's blank), "field" (the term), "value", "state" (ok | missing | untraced), "say", "token",
--                        "said", "naming"
-- WHY: the code now writes and reads only these (documentValues.ts; loiWork, packetWork, tenancyLetter, leadRealWork, buyWork,
-- portfolioPacket, propertyWork write them; deliverablesRead, dealPage, draftChanges, documentSources, documentViews, focus read them).
--
-- Additive only: new tables. Nothing is dropped, renamed, deleted or rewritten; "inputs" keeps every value (rule 5). Safe to
-- run twice: a row is added only where its place is empty.
--
-- WHAT IS COPIED, by SQL type tests: inputs.blanks, onForm, documents (-> "contents"), earlierFiles (-> "earlierFileKeys"),
-- each only where every item is words; addressedTo, leaseDated, packet (-> "packetKey"), packetKind as words; each item of
-- inputs.fields whose state is one of ok, missing, untraced, each part where it is of its type.
--
-- LEFTOVERS: the last statement lists every one of these values with no typed home and stops the release unless there are none.
CREATE TABLE IF NOT EXISTS "deliverablePapers" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "blanks" text[],
  "onForm" text[],
  "addressedTo" text,
  "leaseDated" text,
  "packetKey" text,
  "packetKind" text,
  "contents" text[],
  "earlierFileKeys" text[],
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_papers_doc_uq" ON "deliverablePapers" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverablePapers" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverablePapers_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverablePapers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverablePapers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverablePapers_tenant" ON "deliverablePapers";
--> statement-breakpoint
CREATE POLICY "deliverablePapers_tenant" ON "deliverablePapers" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableFields" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "name" text,
  "label" text,
  "field" text,
  "value" text,
  "state" varchar(12) NOT NULL,
  "say" text,
  "token" text,
  "said" text,
  "naming" boolean,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_fields_place_uq" ON "deliverableFields" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableFields" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableFields_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableFields" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableFields" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableFields_tenant" ON "deliverableFields";
--> statement-breakpoint
CREATE POLICY "deliverableFields_tenant" ON "deliverableFields" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
INSERT INTO "deliverablePapers" ("businessId", "deliverableId", "blanks", "onForm", "addressedTo", "leaseDated", "packetKey", "packetKind", "contents", "earlierFileKeys")
SELECT d."businessId", d.id, (CASE WHEN jsonb_typeof(d."inputs"->'blanks') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d."inputs"->'blanks') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(d."inputs"->'blanks') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof(d."inputs"->'onForm') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d."inputs"->'onForm') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(d."inputs"->'onForm') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof(d."inputs"->'addressedTo') = 'string' THEN d."inputs"->'addressedTo' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'leaseDated') = 'string' THEN d."inputs"->'leaseDated' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'packet') = 'string' THEN d."inputs"->'packet' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'packetKind') = 'string' THEN d."inputs"->'packetKind' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'documents') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d."inputs"->'documents') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(d."inputs"->'documents') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof(d."inputs"->'earlierFiles') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d."inputs"->'earlierFiles') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(d."inputs"->'earlierFiles') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END)
FROM "deliverables" d WHERE (d."inputs"->'blanks' IS NOT NULL AND d."inputs"->'blanks' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'onForm' IS NOT NULL AND d."inputs"->'onForm' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'addressedTo' IS NOT NULL AND d."inputs"->'addressedTo' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'leaseDated' IS NOT NULL AND d."inputs"->'leaseDated' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'packet' IS NOT NULL AND d."inputs"->'packet' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'packetKind' IS NOT NULL AND d."inputs"->'packetKind' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'documents' IS NOT NULL AND d."inputs"->'documents' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'earlierFiles' IS NOT NULL AND d."inputs"->'earlierFiles' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb))
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableFields" ("businessId", "deliverableId", "position", "name", "label", "field", "value", "state", "say", "token", "said", "naming")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'name')) = 'string' THEN (e.v->'name') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'label')) = 'string' THEN (e.v->'label') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'field')) = 'string' THEN (e.v->'field') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'value')) = 'string' THEN (e.v->'value') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'state')) = 'string' THEN (e.v->'state') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'say')) = 'string' THEN (e.v->'say') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'token')) = 'string' THEN (e.v->'token') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'said')) = 'string' THEN (e.v->'said') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'naming')) = 'boolean' THEN ((e.v->'naming') #>> '{}')::boolean END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'fields') = 'array' THEN d."inputs"->'fields' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND (e.v->>'state') IN ('ok', 'missing', 'untraced')
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS ──
DO $$
DECLARE
  lo record;
  n integer := 0;
BEGIN
  FOR lo IN
    SELECT * FROM (SELECT d.id, 'paper.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverablePapers" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE true AND k.key IN ('blanks', 'onForm', 'addressedTo', 'leaseDated', 'packet', 'packetKind', 'documents', 'earlierFiles') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'blanks' THEN ((CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."blanks" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'onForm' THEN ((CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."onForm" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'addressedTo' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."addressedTo" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'leaseDated' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."leaseDated" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'packet' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."packetKey" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'packetKind' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."packetKind" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'documents' THEN ((CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."contents" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'earlierFiles' THEN ((CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."earlierFileKeys" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        ELSE false END)) q0
    UNION ALL
    SELECT * FROM (SELECT d.id, 'fields[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'fields') = 'array' THEN d."inputs"->'fields' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableFields" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE true AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'name' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."name" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'label' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."label" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'field' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."field" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'value' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."value" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'state' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."state" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'say' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."say" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'token' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."token" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'said' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."said" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'naming' THEN ((CASE WHEN jsonb_typeof(k.value) = 'boolean' THEN (k.value #>> '{}')::boolean END) IS NULL OR r."naming" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'boolean' THEN (k.value #>> '{}')::boolean END))
        ELSE true END))) q1
  LOOP
    RAISE NOTICE 'leftover deliverables #%: % = %', lo.id, lo.part, left(lo.v::text, 400);
    n := n + 1;
  END LOOP;
  RAISE NOTICE '0062_document_paper_values: % leftover', n;
  IF n > 0 THEN
    RAISE EXCEPTION '0062_document_paper_values: % value(s) could not be typed (listed above); nothing was applied', n;
  END IF;
END $$;
