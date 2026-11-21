-- A SURVEY'S PLACES AS IT SHOWED THEM, AND ITS AND A CLIENT PAGE'S OWN VALUES, TYPED (step 6, 10-19; the owner's rule 14).
-- Run with: npx tsx scripts/db-migrate.ts --only 0064_document_survey_values
--
-- Added:
--   "deliverableSurveys"       one row per survey: "presentedBy", "criteria" (the needs typed on its form, never read for a figure),
--                              "sourceName" (the export it was made from), "coverBasis" (the mark of what its cover is written from)
--   "deliverableSurveyRows"    each place on a survey, in order: the listing it is (a real foreign key), its address, status,
--                              description, note, town and the export its row was read from
--   "deliverableSurveySpaces"  each space at a place, in order: its label, sizes, rate as written and as figures with their unit,
--                              most contiguous, lease type, availability, services, basis, description
--   "deliverableClientPages"   one row per client page: "sourceName" (the exports it was made from), "fromSurvey"; and the
--                              columns 0067 fills from the page as composed: "client", "look", "rentUnit", "sourceAt"
-- WHY: the code now writes and reads only these (documentValues.ts; surveyWork, deliverablesRouter, clientPageWork write them;
-- clientPageWork surveyIn, clientPageRefresh, surveyAudit, brokerCheck, documentSources, deliverablesRead, draftChanges read them).
--
-- Additive only: new tables. Nothing is dropped, renamed, deleted or rewritten; "inputs" keeps every value (rule 5). Safe to
-- run twice: a row is added only where its place is empty.
--
-- WHAT IS COPIED, by SQL type tests: inputs.presentedBy, criteria, source (-> "sourceName"), basis (-> "coverBasis") of a
-- survey; each of its inputs.properties with an address, the listing only where it is the same account's listing by its #id;
-- each space with a label; a client page's inputs.source and fromSurvey. A survey's inputs.title is its row's own title.
--
-- LEFTOVERS: the last statement lists every one of these values with no typed home and stops the release unless there are none.
CREATE TABLE IF NOT EXISTS "deliverableSurveys" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "presentedBy" text,
  "criteria" text,
  "sourceName" text,
  "coverBasis" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_surveys_doc_uq" ON "deliverableSurveys" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableSurveys" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableSurveys_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableSurveys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableSurveys" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableSurveys_tenant" ON "deliverableSurveys";
--> statement-breakpoint
CREATE POLICY "deliverableSurveys_tenant" ON "deliverableSurveys" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableSurveyRows" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "listingId" integer REFERENCES "listings"("id"),
  "address" text NOT NULL,
  "status" text,
  "propertyDescription" text,
  "notes" text,
  "town" text,
  "sourceFile" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_survey_rows_place_uq" ON "deliverableSurveyRows" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableSurveyRows" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableSurveyRows_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableSurveyRows" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableSurveyRows" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableSurveyRows_tenant" ON "deliverableSurveyRows";
--> statement-breakpoint
CREATE POLICY "deliverableSurveyRows_tenant" ON "deliverableSurveyRows" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableSurveySpaces" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "surveyRowId" integer NOT NULL REFERENCES "deliverableSurveyRows"("id"),
  "position" integer NOT NULL,
  "label" text NOT NULL,
  "sfMin" double precision,
  "sfMax" double precision,
  "rate" text,
  "rateMin" double precision,
  "rateMax" double precision,
  "rateUnit" varchar(8),
  "maxContiguousSf" double precision,
  "leaseType" text,
  "dateAvailable" text,
  "serviceType" text,
  "basis" text,
  "description" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_survey_spaces_place_uq" ON "deliverableSurveySpaces" ("surveyRowId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableSurveySpaces" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableSurveySpaces_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableSurveySpaces" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableSurveySpaces" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableSurveySpaces_tenant" ON "deliverableSurveySpaces";
--> statement-breakpoint
CREATE POLICY "deliverableSurveySpaces_tenant" ON "deliverableSurveySpaces" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableClientPages" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "sourceName" text,
  "fromSurvey" boolean,
  "client" text,
  "look" varchar(40),
  "rentUnit" varchar(8),
  "sourceAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_client_pages_doc_uq" ON "deliverableClientPages" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableClientPages" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableClientPages_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableClientPages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableClientPages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableClientPages_tenant" ON "deliverableClientPages";
--> statement-breakpoint
CREATE POLICY "deliverableClientPages_tenant" ON "deliverableClientPages" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
INSERT INTO "deliverableSurveys" ("businessId", "deliverableId", "presentedBy", "criteria", "sourceName", "coverBasis")
SELECT d."businessId", d.id, (CASE WHEN jsonb_typeof(d."inputs"->'presentedBy') = 'string' THEN d."inputs"->'presentedBy' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'criteria') = 'string' THEN d."inputs"->'criteria' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'source') = 'string' THEN d."inputs"->'source' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'basis') = 'string' THEN d."inputs"->'basis' #>> '{}' END)
FROM "deliverables" d WHERE d."kind" IN ('availability_survey') AND ((d."inputs"->'presentedBy' IS NOT NULL AND d."inputs"->'presentedBy' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'criteria' IS NOT NULL AND d."inputs"->'criteria' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'source' IS NOT NULL AND d."inputs"->'source' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR (d."inputs"->'basis' IS NOT NULL AND d."inputs"->'basis' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)))
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableSurveyRows" ("businessId", "deliverableId", "position", "address", "status", "propertyDescription", "notes", "town", "sourceFile", "listingId")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'address')) = 'string' THEN (e.v->'address') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'status')) = 'string' THEN (e.v->'status') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'propertyDescription')) = 'string' THEN (e.v->'propertyDescription') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'notes')) = 'string' THEN (e.v->'notes') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'town')) = 'string' THEN (e.v->'town') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'sourceFile')) = 'string' THEN (e.v->'sourceFile') #>> '{}' END), (CASE WHEN EXISTS (SELECT 1 FROM "listings" x WHERE x.id = (CASE WHEN jsonb_typeof((e.v->'listingId')) IN ('number', 'string') AND ((e.v->'listingId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((e.v->'listingId') #>> '{}')::int END) AND x."businessId" = d."businessId") THEN (CASE WHEN jsonb_typeof((e.v->'listingId')) IN ('number', 'string') AND ((e.v->'listingId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((e.v->'listingId') #>> '{}')::int END) END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'properties') = 'array' THEN d."inputs"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('availability_survey') AND jsonb_typeof(e.v) = 'object' AND (CASE WHEN jsonb_typeof((e.v->'address')) = 'string' THEN (e.v->'address') #>> '{}' END) IS NOT NULL AND true
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableSurveySpaces" ("businessId", "surveyRowId", "position", "label", "sfMin", "sfMax", "rate", "rateMin", "rateMax", "rateUnit", "maxContiguousSf", "leaseType", "dateAvailable", "serviceType", "basis", "description")
SELECT d."businessId", r.id, (x.n - 1)::int, (CASE WHEN jsonb_typeof((x.v->'label')) = 'string' THEN (x.v->'label') #>> '{}' END), (CASE WHEN jsonb_typeof((x.v->'sfMin')) = 'number' THEN ((x.v->'sfMin') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((x.v->'sfMax')) = 'number' THEN ((x.v->'sfMax') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((x.v->'rate')) = 'string' THEN (x.v->'rate') #>> '{}' END), (CASE WHEN jsonb_typeof((x.v->'rateMin')) = 'number' THEN ((x.v->'rateMin') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((x.v->'rateMax')) = 'number' THEN ((x.v->'rateMax') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((x.v->'rateUnit')) = 'string' THEN (x.v->'rateUnit') #>> '{}' END), (CASE WHEN jsonb_typeof((x.v->'maxContiguousSf')) = 'number' THEN ((x.v->'maxContiguousSf') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((x.v->'leaseType')) = 'string' THEN (x.v->'leaseType') #>> '{}' END), (CASE WHEN jsonb_typeof((x.v->'dateAvailable')) = 'string' THEN (x.v->'dateAvailable') #>> '{}' END), (CASE WHEN jsonb_typeof((x.v->'serviceType')) = 'string' THEN (x.v->'serviceType') #>> '{}' END), (CASE WHEN jsonb_typeof((x.v->'basis')) = 'string' THEN (x.v->'basis') #>> '{}' END), (CASE WHEN jsonb_typeof((x.v->'description')) = 'string' THEN (x.v->'description') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'properties') = 'array' THEN d."inputs"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
JOIN "deliverableSurveyRows" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'spaces') = 'array' THEN e.v->'spaces' ELSE '[]'::jsonb END) WITH ORDINALITY x(v, n)
WHERE d."kind" IN ('availability_survey') AND jsonb_typeof(x.v) = 'object' AND jsonb_typeof(x.v->'label') = 'string'
  AND coalesce(x.v->>'rateUnit', 'month') IN ('month', 'year')
ON CONFLICT ("surveyRowId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableClientPages" ("businessId", "deliverableId", "sourceName", "fromSurvey")
SELECT d."businessId", d.id, (CASE WHEN jsonb_typeof(d."inputs"->'source') = 'string' THEN d."inputs"->'source' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'fromSurvey') = 'boolean' THEN (d."inputs"->'fromSurvey' #>> '{}')::boolean END)
FROM "deliverables" d WHERE d."kind" IN ('client_page')
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS ──
DO $$
DECLARE
  lo record;
  n integer := 0;
BEGIN
  FOR lo IN
    SELECT * FROM (SELECT d.id, 'availability_survey.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableSurveys" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('availability_survey') AND k.key IN ('presentedBy', 'criteria', 'source', 'basis') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'presentedBy' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."presentedBy" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'criteria' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."criteria" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'source' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."sourceName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'basis' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."coverBasis" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q0
    UNION ALL
    SELECT * FROM (SELECT d.id, 'title'::text AS part, d."inputs"->'title' AS v FROM "deliverables" d WHERE d."kind" IN ('availability_survey') AND (d."inputs"->'title' IS NOT NULL AND d."inputs"->'title' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb))
      AND ((CASE WHEN jsonb_typeof(d."inputs"->'title') = 'string' THEN d."inputs"->'title' #>> '{}' END) IS NULL OR d."title" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'title') = 'string' THEN d."inputs"->'title' #>> '{}' END))) q1
    UNION ALL
    SELECT * FROM (SELECT d.id, 'properties[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'properties') = 'array' THEN d."inputs"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableSurveyRows" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('availability_survey') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'address' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."address" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'status' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."status" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'propertyDescription' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."propertyDescription" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'notes' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."notes" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'town' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."town" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'sourceFile' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."sourceFile" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'listingId' THEN ((CASE WHEN jsonb_typeof(k.value) IN ('number', 'string') AND (k.value #>> '{}') ~ '^[0-9]{1,9}$' THEN (k.value #>> '{}')::int END) IS NULL OR r."listingId" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) IN ('number', 'string') AND (k.value #>> '{}') ~ '^[0-9]{1,9}$' THEN (k.value #>> '{}')::int END))
        WHEN 'spaces' THEN false
        ELSE true END))) q2
    UNION ALL
    SELECT * FROM (SELECT d.id, 'properties[' || (e.n - 1) || '].spaces[' || (x.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, x.v) AS v
      FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'properties') = 'array' THEN d."inputs"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableSurveyRows" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'spaces') = 'array' THEN e.v->'spaces' ELSE '[]'::jsonb END) WITH ORDINALITY x(v, n)
      LEFT JOIN "deliverableSurveySpaces" sp ON sp."surveyRowId" = r.id AND sp."position" = (x.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(x.v) = 'object' THEN x.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('availability_survey') AND (x.v IS NOT NULL AND x.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (sp.id IS NULL OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
                WHEN 'label' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR sp."label" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'sfMin' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR sp."sfMin" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'sfMax' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR sp."sfMax" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'rate' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR sp."rate" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'rateMin' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR sp."rateMin" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'rateMax' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR sp."rateMax" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'rateUnit' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR sp."rateUnit" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'maxContiguousSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR sp."maxContiguousSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'leaseType' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR sp."leaseType" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'dateAvailable' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR sp."dateAvailable" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'serviceType' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR sp."serviceType" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'basis' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR sp."basis" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'description' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR sp."description" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q3
    UNION ALL
    SELECT * FROM (SELECT d.id, 'client_page.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableClientPages" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('client_page') AND k.key IN ('source', 'fromSurvey') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'source' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."sourceName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'fromSurvey' THEN ((CASE WHEN jsonb_typeof(k.value) = 'boolean' THEN (k.value #>> '{}')::boolean END) IS NULL OR o."fromSurvey" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'boolean' THEN (k.value #>> '{}')::boolean END))
        ELSE false END)) q4
  LOOP
    RAISE NOTICE 'leftover deliverables #%: % = %', lo.id, lo.part, left(lo.v::text, 400);
    n := n + 1;
  END LOOP;
  RAISE NOTICE '0064_document_survey_values: % leftover', n;
  IF n > 0 THEN
    RAISE EXCEPTION '0064_document_survey_values: % value(s) could not be typed (listed above); nothing was applied', n;
  END IF;
END $$;
