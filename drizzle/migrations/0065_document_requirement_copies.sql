-- THE CLIENT'S NEEDS AS THEY STOOD WHEN A DOCUMENT WAS MADE FOR THEM, TYPED (step 6, 10-19; the owner's rule 14). A survey and
-- a client page keep the needs they were written for, so a document is said to be out of date when the search's needs move on.
-- Run with: npx tsx scripts/db-migrate.ts --only 0065_document_requirement_copies
--
-- Added:
--   "deliverableRequirements"           one row per document: the same typed columns the search keeps its needs in ("searches",
--                                       G3.11): sizes, rent, monthly budget, price (value, unit, basis), the counts, the towns and
--                                       kinds, each need's class, what was said and not used
--   "deliverableRequirementPlaceRules"  its place rules, one row each, as "searchPlaceRules" keeps them
--   "deliverableRequirementFeatures"    its named needs, one row each, as "searchFeatureNeeds" keeps them
-- WHY: the code now writes and reads only these (documentValues.ts writeRequirement and its reader, which reads them back through
-- the search's own contract so a copy and the search compare value for value; surveyWork and clientPageWork write them; surveyIn,
-- clientPageRefresh, surveyAudit, documentSources and draftChanges read them).
--
-- Additive only: new tables. Nothing is dropped, renamed, deleted or rewritten; "inputs" keeps every value (rule 5). Safe to
-- run twice: a row is added only where its place is empty.
--
-- WHAT IS COPIED: inputs.requirement.typed (the typed copy kept since 10-17), each fact into its column by SQL type tests (a
-- figure only where it is a number, a count only where it is a whole number, a day only where it is YYYY-MM-DD, a class and a
-- unit as words, a list only where every item is words), its place rules and named needs one row each.
-- NOT COPIED: a copy kept before 10-17 in the older shape of a search's says ({criteria, needs, said}): its facts are worked
-- out from the says by the search's own code, which SQL does not have. Each one is listed below as a leftover, so this
-- release stops (nothing applied) while any is on file; the owner decides.
--
-- LEFTOVERS: the last statement lists every one of these values with no typed home and stops the release unless there are none.
CREATE TABLE IF NOT EXISTS "deliverableRequirements" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "sizeMinSf" numeric(14,2),
  "sizeMaxSf" numeric(14,2),
  "priceMin" numeric(16,2),
  "clearHeightFt" numeric(8,2),
  "sizeTolerancePct" numeric(6,2),
  "rentTolerancePct" numeric(6,2),
  "budgetTolerancePct" numeric(6,2),
  "priceStretchTo" numeric(16,2),
  "clearHeightPreferFt" numeric(8,2),
  "rentValue" numeric(14,4),
  "rentUnit" varchar(16),
  "rentBasis" varchar(24),
  "rentFloorValue" numeric(14,4),
  "rentFloorUnit" varchar(16),
  "budgetValue" numeric(14,2),
  "budgetUnit" varchar(16),
  "budgetBasis" varchar(24),
  "priceValue" numeric(16,2),
  "priceUnit" varchar(16),
  "moveInBy" date,
  "dockDoors" integer,
  "parkingSpaces" integer,
  "dockDoorsPrefer" integer,
  "parkingPrefer" integer,
  "sizeAbout" boolean,
  "rentAround" boolean,
  "rentStretch" boolean,
  "budgetAllIn" boolean,
  "budgetAround" boolean,
  "budgetStretch" boolean,
  "areasBetween" boolean,
  "sizeClass" varchar(12),
  "rentClass" varchar(12),
  "budgetClass" varchar(12),
  "priceClass" varchar(12),
  "clearHeightClass" varchar(12),
  "dockDoorsClass" varchar(12),
  "parkingClass" varchar(12),
  "areasClass" varchar(12),
  "moveInClass" varchar(12),
  "unreadWords" text,
  "towns" text[],
  "downtownTowns" text[],
  "kindKeys" text[],
  "otherKindWords" text[],
  "useWords" text[],
  "notWanted" text[],
  "figuresNotUsed" text[],
  "figuresInConflict" text[],
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_requirements_doc_uq" ON "deliverableRequirements" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableRequirements" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableRequirements_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableRequirements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableRequirements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableRequirements_tenant" ON "deliverableRequirements";
--> statement-breakpoint
CREATE POLICY "deliverableRequirements_tenant" ON "deliverableRequirements" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableRequirementPlaceRules" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "rule" varchar(16) NOT NULL,
  "of" text NOT NULL,
  "miles" double precision,
  "atLat" double precision,
  "atLon" double precision,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_requirement_place_rules_place_uq" ON "deliverableRequirementPlaceRules" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableRequirementPlaceRules" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableRequirementPlaceRules_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableRequirementPlaceRules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableRequirementPlaceRules" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableRequirementPlaceRules_tenant" ON "deliverableRequirementPlaceRules";
--> statement-breakpoint
CREATE POLICY "deliverableRequirementPlaceRules_tenant" ON "deliverableRequirementPlaceRules" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableRequirementFeatures" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "key" varchar(160) NOT NULL,
  "label" text NOT NULL,
  "countedFrom" text[],
  "atLeast" double precision,
  "class" varchar(12) NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_requirement_features_place_uq" ON "deliverableRequirementFeatures" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableRequirementFeatures" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableRequirementFeatures_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableRequirementFeatures" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableRequirementFeatures" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableRequirementFeatures_tenant" ON "deliverableRequirementFeatures";
--> statement-breakpoint
CREATE POLICY "deliverableRequirementFeatures_tenant" ON "deliverableRequirementFeatures" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
INSERT INTO "deliverableRequirements" ("businessId", "deliverableId", "sizeMinSf", "sizeMaxSf", "priceMin", "clearHeightFt", "sizeTolerancePct", "rentTolerancePct", "budgetTolerancePct", "priceStretchTo", "clearHeightPreferFt", "rentValue", "rentUnit", "rentBasis", "rentFloorValue", "rentFloorUnit", "budgetValue", "budgetUnit", "budgetBasis", "priceValue", "priceUnit", "moveInBy", "dockDoors", "parkingSpaces", "dockDoorsPrefer", "parkingPrefer", "sizeAbout", "rentAround", "rentStretch", "budgetAllIn", "budgetAround", "budgetStretch", "areasBetween", "sizeClass", "rentClass", "budgetClass", "priceClass", "clearHeightClass", "dockDoorsClass", "parkingClass", "areasClass", "moveInClass", "unreadWords", "towns", "downtownTowns", "kindKeys", "otherKindWords", "useWords", "notWanted", "figuresNotUsed", "figuresInConflict")
SELECT d."businessId", d.id, (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'sizeMinSf') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'sizeMinSf' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'sizeMaxSf') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'sizeMaxSf' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'priceMin') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'priceMin' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'clearHeightFt') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'clearHeightFt' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'sizeTolerancePct') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'sizeTolerancePct' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rentTolerancePct') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'rentTolerancePct' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'budgetTolerancePct') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'budgetTolerancePct' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'priceStretchTo') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'priceStretchTo' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'clearHeightPreferFt') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'clearHeightPreferFt' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rent'->'value') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'rent'->'value' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rent'->'unit') = 'string' THEN (d."inputs"->'requirement'->'typed')->'rent'->'unit' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rent'->'basis') = 'string' THEN (d."inputs"->'requirement'->'typed')->'rent'->'basis' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rentFloor'->'value') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'rentFloor'->'value' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rentFloor'->'unit') = 'string' THEN (d."inputs"->'requirement'->'typed')->'rentFloor'->'unit' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'budget'->'value') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'budget'->'value' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'budget'->'unit') = 'string' THEN (d."inputs"->'requirement'->'typed')->'budget'->'unit' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'budget'->'basis') = 'string' THEN (d."inputs"->'requirement'->'typed')->'budget'->'basis' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'price'->'value') = 'number' THEN ((d."inputs"->'requirement'->'typed')->'price'->'value' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'price'->'unit') = 'string' THEN (d."inputs"->'requirement'->'typed')->'price'->'unit' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'moveInBy') = 'string' AND ((d."inputs"->'requirement'->'typed')->'moveInBy' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN ((d."inputs"->'requirement'->'typed')->'moveInBy' #>> '{}')::date END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'dockDoors') = 'number' AND ((d."inputs"->'requirement'->'typed')->'dockDoors' #>> '{}') ~ '^-?[0-9]+$' THEN ((d."inputs"->'requirement'->'typed')->'dockDoors' #>> '{}')::int END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'parkingSpaces') = 'number' AND ((d."inputs"->'requirement'->'typed')->'parkingSpaces' #>> '{}') ~ '^-?[0-9]+$' THEN ((d."inputs"->'requirement'->'typed')->'parkingSpaces' #>> '{}')::int END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'dockDoorsPrefer') = 'number' AND ((d."inputs"->'requirement'->'typed')->'dockDoorsPrefer' #>> '{}') ~ '^-?[0-9]+$' THEN ((d."inputs"->'requirement'->'typed')->'dockDoorsPrefer' #>> '{}')::int END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'parkingPrefer') = 'number' AND ((d."inputs"->'requirement'->'typed')->'parkingPrefer' #>> '{}') ~ '^-?[0-9]+$' THEN ((d."inputs"->'requirement'->'typed')->'parkingPrefer' #>> '{}')::int END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'sizeAbout') = 'boolean' THEN ((d."inputs"->'requirement'->'typed')->'sizeAbout' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rentAround') = 'boolean' THEN ((d."inputs"->'requirement'->'typed')->'rentAround' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rentStretch') = 'boolean' THEN ((d."inputs"->'requirement'->'typed')->'rentStretch' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'budgetAllIn') = 'boolean' THEN ((d."inputs"->'requirement'->'typed')->'budgetAllIn' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'budgetAround') = 'boolean' THEN ((d."inputs"->'requirement'->'typed')->'budgetAround' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'budgetStretch') = 'boolean' THEN ((d."inputs"->'requirement'->'typed')->'budgetStretch' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'areasBetween') = 'boolean' THEN ((d."inputs"->'requirement'->'typed')->'areasBetween' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'sizeClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'sizeClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'rentClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'rentClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'budgetClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'budgetClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'priceClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'priceClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'clearHeightClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'clearHeightClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'dockDoorsClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'dockDoorsClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'parkingClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'parkingClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'areasClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'areasClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'moveInClass') = 'string' THEN (d."inputs"->'requirement'->'typed')->'moveInClass' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'unreadWords') = 'string' THEN (d."inputs"->'requirement'->'typed')->'unreadWords' #>> '{}' END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'areas') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((d."inputs"->'requirement'->'typed')->'areas') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((d."inputs"->'requirement'->'typed')->'areas') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'downtownAreas') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((d."inputs"->'requirement'->'typed')->'downtownAreas') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((d."inputs"->'requirement'->'typed')->'downtownAreas') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'kinds') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((d."inputs"->'requirement'->'typed')->'kinds') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((d."inputs"->'requirement'->'typed')->'kinds') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'otherKinds') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((d."inputs"->'requirement'->'typed')->'otherKinds') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((d."inputs"->'requirement'->'typed')->'otherKinds') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'uses') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((d."inputs"->'requirement'->'typed')->'uses') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((d."inputs"->'requirement'->'typed')->'uses') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'exclusions') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((d."inputs"->'requirement'->'typed')->'exclusions') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((d."inputs"->'requirement'->'typed')->'exclusions') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'notUsed') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((d."inputs"->'requirement'->'typed')->'notUsed') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((d."inputs"->'requirement'->'typed')->'notUsed') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'conflicts') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((d."inputs"->'requirement'->'typed')->'conflicts') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((d."inputs"->'requirement'->'typed')->'conflicts') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END)
FROM "deliverables" d WHERE jsonb_typeof((d."inputs"->'requirement'->'typed')) = 'object'
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableRequirementPlaceRules" ("businessId", "deliverableId", "position", "rule", "of", "miles", "atLat", "atLon")
SELECT d."businessId", d.id, (e.n - 1)::int, e.v->>'rule', e.v->>'of', (CASE WHEN jsonb_typeof((e.v->'miles')) = 'number' THEN ((e.v->'miles') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'at'->'lat')) = 'number' THEN ((e.v->'at'->'lat') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'at'->'lon')) = 'number' THEN ((e.v->'at'->'lon') #>> '{}')::double precision END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'placeRules') = 'array' THEN (d."inputs"->'requirement'->'typed')->'placeRules' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE (e.v->>'rule') IN ('not_south_of', 'not_north_of', 'not_east_of', 'not_west_of', 'within') AND jsonb_typeof(e.v->'of') = 'string'
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableRequirementFeatures" ("businessId", "deliverableId", "position", "key", "label", "countedFrom", "atLeast", "class")
SELECT d."businessId", d.id, (e.n - 1)::int, e.v->>'key', e.v->>'label', (CASE WHEN jsonb_typeof((e.v->'countedFrom')) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((e.v->'countedFrom')) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text((e.v->'countedFrom')) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof((e.v->'atLeast')) = 'number' THEN ((e.v->'atLeast') #>> '{}')::double precision END), e.v->>'class'
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'features') = 'array' THEN (d."inputs"->'requirement'->'typed')->'features' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'key') = 'string' AND jsonb_typeof(e.v->'label') = 'string' AND (e.v->>'class') IN ('must', 'preference', 'flexible', 'unknown')
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS ──
DO $$
DECLARE
  lo record;
  n integer := 0;
BEGIN
  FOR lo IN
    SELECT * FROM (SELECT d.id, 'requirement'::text AS part, d."inputs"->'requirement' AS v FROM "deliverables" d
      WHERE (d."inputs"->'requirement' IS NOT NULL AND d."inputs"->'requirement' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND jsonb_typeof((d."inputs"->'requirement'->'typed')) IS DISTINCT FROM 'object') q0
    UNION ALL
    SELECT * FROM (SELECT d.id, 'requirement.typed.' || k.c AS part, k.v FROM "deliverables" d
      LEFT JOIN "deliverableRequirements" o ON o."deliverableId" = d.id
      , LATERAL (VALUES
        ('sizeMinSf', (d."inputs"->'requirement'->'typed')->'sizeMinSf'),
        ('sizeMaxSf', (d."inputs"->'requirement'->'typed')->'sizeMaxSf'),
        ('priceMin', (d."inputs"->'requirement'->'typed')->'priceMin'),
        ('clearHeightFt', (d."inputs"->'requirement'->'typed')->'clearHeightFt'),
        ('sizeTolerancePct', (d."inputs"->'requirement'->'typed')->'sizeTolerancePct'),
        ('rentTolerancePct', (d."inputs"->'requirement'->'typed')->'rentTolerancePct'),
        ('budgetTolerancePct', (d."inputs"->'requirement'->'typed')->'budgetTolerancePct'),
        ('priceStretchTo', (d."inputs"->'requirement'->'typed')->'priceStretchTo'),
        ('clearHeightPreferFt', (d."inputs"->'requirement'->'typed')->'clearHeightPreferFt'),
        ('rentValue', (d."inputs"->'requirement'->'typed')->'rent'->'value'),
        ('rentUnit', (d."inputs"->'requirement'->'typed')->'rent'->'unit'),
        ('rentBasis', (d."inputs"->'requirement'->'typed')->'rent'->'basis'),
        ('rentFloorValue', (d."inputs"->'requirement'->'typed')->'rentFloor'->'value'),
        ('rentFloorUnit', (d."inputs"->'requirement'->'typed')->'rentFloor'->'unit'),
        ('budgetValue', (d."inputs"->'requirement'->'typed')->'budget'->'value'),
        ('budgetUnit', (d."inputs"->'requirement'->'typed')->'budget'->'unit'),
        ('budgetBasis', (d."inputs"->'requirement'->'typed')->'budget'->'basis'),
        ('priceValue', (d."inputs"->'requirement'->'typed')->'price'->'value'),
        ('priceUnit', (d."inputs"->'requirement'->'typed')->'price'->'unit'),
        ('moveInBy', (d."inputs"->'requirement'->'typed')->'moveInBy'),
        ('dockDoors', (d."inputs"->'requirement'->'typed')->'dockDoors'),
        ('parkingSpaces', (d."inputs"->'requirement'->'typed')->'parkingSpaces'),
        ('dockDoorsPrefer', (d."inputs"->'requirement'->'typed')->'dockDoorsPrefer'),
        ('parkingPrefer', (d."inputs"->'requirement'->'typed')->'parkingPrefer'),
        ('sizeAbout', (d."inputs"->'requirement'->'typed')->'sizeAbout'),
        ('rentAround', (d."inputs"->'requirement'->'typed')->'rentAround'),
        ('rentStretch', (d."inputs"->'requirement'->'typed')->'rentStretch'),
        ('budgetAllIn', (d."inputs"->'requirement'->'typed')->'budgetAllIn'),
        ('budgetAround', (d."inputs"->'requirement'->'typed')->'budgetAround'),
        ('budgetStretch', (d."inputs"->'requirement'->'typed')->'budgetStretch'),
        ('areasBetween', (d."inputs"->'requirement'->'typed')->'areasBetween'),
        ('sizeClass', (d."inputs"->'requirement'->'typed')->'sizeClass'),
        ('rentClass', (d."inputs"->'requirement'->'typed')->'rentClass'),
        ('budgetClass', (d."inputs"->'requirement'->'typed')->'budgetClass'),
        ('priceClass', (d."inputs"->'requirement'->'typed')->'priceClass'),
        ('clearHeightClass', (d."inputs"->'requirement'->'typed')->'clearHeightClass'),
        ('dockDoorsClass', (d."inputs"->'requirement'->'typed')->'dockDoorsClass'),
        ('parkingClass', (d."inputs"->'requirement'->'typed')->'parkingClass'),
        ('areasClass', (d."inputs"->'requirement'->'typed')->'areasClass'),
        ('moveInClass', (d."inputs"->'requirement'->'typed')->'moveInClass'),
        ('unreadWords', (d."inputs"->'requirement'->'typed')->'unreadWords'),
        ('towns', (d."inputs"->'requirement'->'typed')->'areas'),
        ('downtownTowns', (d."inputs"->'requirement'->'typed')->'downtownAreas'),
        ('kindKeys', (d."inputs"->'requirement'->'typed')->'kinds'),
        ('otherKindWords', (d."inputs"->'requirement'->'typed')->'otherKinds'),
        ('useWords', (d."inputs"->'requirement'->'typed')->'uses'),
        ('notWanted', (d."inputs"->'requirement'->'typed')->'exclusions'),
        ('figuresNotUsed', (d."inputs"->'requirement'->'typed')->'notUsed'),
        ('figuresInConflict', (d."inputs"->'requirement'->'typed')->'conflicts')) k(c, v)
      WHERE jsonb_typeof((d."inputs"->'requirement'->'typed')) = 'object' AND (k.v IS NOT NULL AND k.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.c
        WHEN 'sizeMinSf' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."sizeMinSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'sizeMaxSf' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."sizeMaxSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'priceMin' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."priceMin" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'clearHeightFt' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."clearHeightFt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'sizeTolerancePct' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."sizeTolerancePct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'rentTolerancePct' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."rentTolerancePct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'budgetTolerancePct' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."budgetTolerancePct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'priceStretchTo' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."priceStretchTo" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'clearHeightPreferFt' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."clearHeightPreferFt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'rentValue' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."rentValue" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'rentUnit' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."rentUnit" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'rentBasis' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."rentBasis" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'rentFloorValue' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."rentFloorValue" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'rentFloorUnit' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."rentFloorUnit" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'budgetValue' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."budgetValue" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'budgetUnit' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."budgetUnit" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'budgetBasis' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."budgetBasis" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'priceValue' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END) IS NULL OR o."priceValue" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' THEN (k.v #>> '{}')::double precision END))
        WHEN 'priceUnit' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."priceUnit" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'moveInBy' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' AND (k.v #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN (k.v #>> '{}')::date END) IS NULL OR o."moveInBy" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' AND (k.v #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN (k.v #>> '{}')::date END))
        WHEN 'dockDoors' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' AND (k.v #>> '{}') ~ '^-?[0-9]+$' THEN (k.v #>> '{}')::int END) IS NULL OR o."dockDoors" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' AND (k.v #>> '{}') ~ '^-?[0-9]+$' THEN (k.v #>> '{}')::int END))
        WHEN 'parkingSpaces' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' AND (k.v #>> '{}') ~ '^-?[0-9]+$' THEN (k.v #>> '{}')::int END) IS NULL OR o."parkingSpaces" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' AND (k.v #>> '{}') ~ '^-?[0-9]+$' THEN (k.v #>> '{}')::int END))
        WHEN 'dockDoorsPrefer' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' AND (k.v #>> '{}') ~ '^-?[0-9]+$' THEN (k.v #>> '{}')::int END) IS NULL OR o."dockDoorsPrefer" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' AND (k.v #>> '{}') ~ '^-?[0-9]+$' THEN (k.v #>> '{}')::int END))
        WHEN 'parkingPrefer' THEN ((CASE WHEN jsonb_typeof(k.v) = 'number' AND (k.v #>> '{}') ~ '^-?[0-9]+$' THEN (k.v #>> '{}')::int END) IS NULL OR o."parkingPrefer" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'number' AND (k.v #>> '{}') ~ '^-?[0-9]+$' THEN (k.v #>> '{}')::int END))
        WHEN 'sizeAbout' THEN ((CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END) IS NULL OR o."sizeAbout" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END))
        WHEN 'rentAround' THEN ((CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END) IS NULL OR o."rentAround" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END))
        WHEN 'rentStretch' THEN ((CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END) IS NULL OR o."rentStretch" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END))
        WHEN 'budgetAllIn' THEN ((CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END) IS NULL OR o."budgetAllIn" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END))
        WHEN 'budgetAround' THEN ((CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END) IS NULL OR o."budgetAround" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END))
        WHEN 'budgetStretch' THEN ((CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END) IS NULL OR o."budgetStretch" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END))
        WHEN 'areasBetween' THEN ((CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END) IS NULL OR o."areasBetween" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'boolean' THEN (k.v #>> '{}')::boolean END))
        WHEN 'sizeClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."sizeClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'rentClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."rentClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'budgetClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."budgetClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'priceClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."priceClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'clearHeightClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."clearHeightClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'dockDoorsClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."dockDoorsClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'parkingClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."parkingClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'areasClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."areasClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'moveInClass' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."moveInClass" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'unreadWords' THEN ((CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END) IS NULL OR o."unreadWords" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'string' THEN k.v #>> '{}' END))
        WHEN 'towns' THEN ((CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."towns" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'downtownTowns' THEN ((CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."downtownTowns" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'kindKeys' THEN ((CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."kindKeys" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'otherKindWords' THEN ((CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."otherKindWords" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'useWords' THEN ((CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."useWords" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'notWanted' THEN ((CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."notWanted" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'figuresNotUsed' THEN ((CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."figuresNotUsed" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'figuresInConflict' THEN ((CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."figuresInConflict" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.v) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.v) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.v) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        ELSE true END)) q1
    UNION ALL
    SELECT * FROM (SELECT d.id, 'requirement.typed.' || k.key AS part, k.value AS v FROM "deliverables" d, jsonb_each(CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')) = 'object' THEN (d."inputs"->'requirement'->'typed') ELSE '{}'::jsonb END) k
      WHERE (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (k.key NOT IN ('sizeMinSf', 'sizeMaxSf', 'priceMin', 'clearHeightFt', 'sizeTolerancePct', 'rentTolerancePct', 'budgetTolerancePct', 'priceStretchTo', 'clearHeightPreferFt', 'rent', 'rentFloor', 'budget', 'price', 'moveInBy', 'dockDoors', 'parkingSpaces', 'dockDoorsPrefer', 'parkingPrefer', 'sizeAbout', 'rentAround', 'rentStretch', 'budgetAllIn', 'budgetAround', 'budgetStretch', 'areasBetween', 'sizeClass', 'rentClass', 'budgetClass', 'priceClass', 'clearHeightClass', 'dockDoorsClass', 'parkingClass', 'areasClass', 'moveInClass', 'unreadWords', 'areas', 'downtownAreas', 'kinds', 'otherKinds', 'uses', 'exclusions', 'notUsed', 'conflicts', 'placeRules', 'features')
        OR (k.key IN ('rent', 'rentFloor', 'budget', 'price') AND ((k.value->'words' IS NOT NULL AND k.value->'words' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) OR EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(k.value) = 'object' THEN k.value ELSE '{}'::jsonb END) mk WHERE mk NOT IN ('value', 'unit', 'basis', 'words')))))) q2
    UNION ALL
    SELECT * FROM (SELECT d.id, 'requirement.typed.placeRules[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'placeRules') = 'array' THEN (d."inputs"->'requirement'->'typed')->'placeRules' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableRequirementPlaceRules" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE true AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'rule' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."rule" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'of' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."of" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'miles' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."miles" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'at' THEN false
        ELSE true END))) q3
    UNION ALL
    SELECT * FROM (SELECT d.id, 'requirement.typed.placeRules[' || (e.n - 1) || '].at' AS part, e.v->'at' AS v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'placeRules') = 'array' THEN (d."inputs"->'requirement'->'typed')->'placeRules' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableRequirementPlaceRules" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      WHERE (e.v->'at' IS NOT NULL AND e.v->'at' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (r.id IS NULL OR ((CASE WHEN jsonb_typeof(e.v->'at'->'lat') = 'number' THEN (e.v->'at'->'lat' #>> '{}')::double precision END) IS NULL OR r."atLat" IS DISTINCT FROM (CASE WHEN jsonb_typeof(e.v->'at'->'lat') = 'number' THEN (e.v->'at'->'lat' #>> '{}')::double precision END)) OR ((CASE WHEN jsonb_typeof(e.v->'at'->'lon') = 'number' THEN (e.v->'at'->'lon' #>> '{}')::double precision END) IS NULL OR r."atLon" IS DISTINCT FROM (CASE WHEN jsonb_typeof(e.v->'at'->'lon') = 'number' THEN (e.v->'at'->'lon' #>> '{}')::double precision END)))) q4
    UNION ALL
    SELECT * FROM (SELECT d.id, 'requirement.typed.features[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof((d."inputs"->'requirement'->'typed')->'features') = 'array' THEN (d."inputs"->'requirement'->'typed')->'features' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableRequirementFeatures" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE true AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'key' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."key" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'label' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."label" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'countedFrom' THEN ((CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR r."countedFrom" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'atLeast' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."atLeast" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'class' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."class" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q5
  LOOP
    RAISE NOTICE 'leftover deliverables #%: % = %', lo.id, lo.part, left(lo.v::text, 400);
    n := n + 1;
  END LOOP;
  RAISE NOTICE '0065_document_requirement_copies: % leftover', n;
  IF n > 0 THEN
    RAISE EXCEPTION '0065_document_requirement_copies: % value(s) could not be typed (listed above); nothing was applied', n;
  END IF;
END $$;
