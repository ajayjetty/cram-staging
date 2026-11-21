-- A CLIENT SEARCH'S VALUES, EACH IN A TYPED COLUMN OR A ROW OF ITS OWN (step 6, 10-19; the owner's rule 14: values are typed
-- columns). Until now a search kept its says (criteria), each need's class (needs), and the lists, place rules and named
-- needs of the requirement as it stands (kinds, areas, downtownAreas, otherKinds, uses, exclusions, notUsed, conflicts,
-- placeRules, features) as JSON on its row. From this release the app writes and reads only the typed homes below
-- (server/verticals/realestate/entities/searchParts.ts, search.ts).
-- Added:
--   "searches": "kindKeys", "towns", "downtownTowns", "otherKindWords", "useWords", "notWanted", "figuresNotUsed",
--     "figuresInConflict" (each text[]).
--   "searchSays" (one row per say, every part a typed column), "searchSayPlaceRules" and "searchSayFeatures" (a say's place
--   rules and named needs), "searchNeedClasses" (each need's class), "searchPlaceRules" and "searchFeatureNeeds" (the place
--   rules and named needs of the requirement as it stands); each with its search (or say) by a real foreign key, its order
--   ("position"), one row per place, and the tenant wall.
-- Additive only: new NULLABLE columns and new tables, and the old JSON columns "criteria" and "needs" may now be empty
-- (their NOT NULL is lifted: nothing writes them any more). Nothing is dropped, renamed, deleted or rewritten; the old JSON
-- columns keep every value (dropping them waits for the owner's yes). "criteriaAsFirstStored" is a document, not a fact
-- (a verbatim audit copy no code reads) and is left as it is. Every value is copied ONLY where its typed home is empty,
-- and only when it is of the home's type (a figure a number, a day a day, a choice one of its list). Safe to run twice.
-- The last statement counts every value that did not land in its typed home, lists each, and stops the release (nothing
-- applied) unless that count is 0.
-- Run: npx tsx scripts/db-migrate.ts --only 0046_search_values
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "kindKeys" text[];
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "towns" text[];
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "downtownTowns" text[];
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "otherKindWords" text[];
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "useWords" text[];
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "notWanted" text[];
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "figuresNotUsed" text[];
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "figuresInConflict" text[];
--> statement-breakpoint
-- The old JSON is written by nothing from this release: a new search keeps none there, so it may be empty (nothing
-- else about the column changes; its values stay).
ALTER TABLE "searches" ALTER COLUMN "criteria" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "searches" ALTER COLUMN "needs" DROP NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "searchSays" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "searchId" integer NOT NULL REFERENCES "searches"("id"),
  "position" integer NOT NULL,
  "typed" boolean NOT NULL,
  "client" text,
  "unnamed" boolean,
  "sizeMinSf" double precision,
  "sizeMaxSf" double precision,
  "sizeApprox" boolean,
  "sizeGives" boolean,
  "rentMax" double precision,
  "rentFrom" double precision,
  "rentStructure" varchar(24),
  "rentApprox" boolean,
  "rentAround" boolean,
  "budgetMax" double precision,
  "budgetAllIn" boolean,
  "budgetStructure" varchar(24),
  "budgetApprox" boolean,
  "budgetAround" boolean,
  "priceMin" double precision,
  "priceMax" double precision,
  "priceStretch" double precision,
  "stretch" boolean,
  "towns" text[],
  "downtown" text[],
  "between" boolean,
  "uses" text[],
  "kinds" text[],
  "counted" text[],
  "clearHeightFt" double precision,
  "clearHeightPreferFt" double precision,
  "dockDoors" double precision,
  "dockDoorsPrefer" double precision,
  "parkingSpaces" double precision,
  "parkingPrefer" double precision,
  "moveIn" date,
  "notWanted" text[],
  "drops" text[],
  "leftOut" text[],
  "unsettled" text[],
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "search_says_search_position_uq" ON "searchSays" USING btree ("searchId","position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "searchSays" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "searchSays_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "searchSays" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searchSays" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searchSays_tenant" ON "searchSays";
--> statement-breakpoint
CREATE POLICY "searchSays_tenant" ON "searchSays" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "searchSayPlaceRules" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "sayId" integer NOT NULL REFERENCES "searchSays"("id"),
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
CREATE UNIQUE INDEX IF NOT EXISTS "search_say_place_rules_say_position_uq" ON "searchSayPlaceRules" USING btree ("sayId","position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "searchSayPlaceRules" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "searchSayPlaceRules_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "searchSayPlaceRules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searchSayPlaceRules" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searchSayPlaceRules_tenant" ON "searchSayPlaceRules";
--> statement-breakpoint
CREATE POLICY "searchSayPlaceRules_tenant" ON "searchSayPlaceRules" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "searchPlaceRules" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "searchId" integer NOT NULL REFERENCES "searches"("id"),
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
CREATE UNIQUE INDEX IF NOT EXISTS "search_place_rules_search_position_uq" ON "searchPlaceRules" USING btree ("searchId","position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "searchPlaceRules" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "searchPlaceRules_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "searchPlaceRules" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searchPlaceRules" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searchPlaceRules_tenant" ON "searchPlaceRules";
--> statement-breakpoint
CREATE POLICY "searchPlaceRules_tenant" ON "searchPlaceRules" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "searchSayFeatures" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "sayId" integer NOT NULL REFERENCES "searchSays"("id"),
  "position" integer NOT NULL,
  "key" varchar(160) NOT NULL,
  "label" text NOT NULL,
  "countedFrom" text[],
  "atLeast" double precision,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "search_say_features_say_position_uq" ON "searchSayFeatures" USING btree ("sayId","position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "searchSayFeatures" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "searchSayFeatures_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "searchSayFeatures" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searchSayFeatures" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searchSayFeatures_tenant" ON "searchSayFeatures";
--> statement-breakpoint
CREATE POLICY "searchSayFeatures_tenant" ON "searchSayFeatures" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "searchFeatureNeeds" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "searchId" integer NOT NULL REFERENCES "searches"("id"),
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
CREATE UNIQUE INDEX IF NOT EXISTS "search_feature_needs_search_position_uq" ON "searchFeatureNeeds" USING btree ("searchId","position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "searchFeatureNeeds" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "searchFeatureNeeds_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "searchFeatureNeeds" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searchFeatureNeeds" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searchFeatureNeeds_tenant" ON "searchFeatureNeeds";
--> statement-breakpoint
CREATE POLICY "searchFeatureNeeds_tenant" ON "searchFeatureNeeds" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "searchNeedClasses" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "searchId" integer NOT NULL REFERENCES "searches"("id"),
  "position" integer NOT NULL,
  "need" varchar(200) NOT NULL,
  "class" varchar(12) NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "search_need_classes_search_position_uq" ON "searchNeedClasses" USING btree ("searchId","position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "searchNeedClasses" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "searchNeedClasses_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "searchNeedClasses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searchNeedClasses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searchNeedClasses_tenant" ON "searchNeedClasses";
--> statement-breakpoint
CREATE POLICY "searchNeedClasses_tenant" ON "searchNeedClasses" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- The lists of the requirement as it stands: each non-empty JSON list of words into its text[] (the kinds only when each is one of the space types).
UPDATE "searches" SET "kindKeys" = (CASE WHEN jsonb_typeof("kinds") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("kinds") = 'array' THEN "kinds" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "kindKeys" IS NULL AND coalesce(CASE WHEN jsonb_typeof("kinds") = 'array' THEN jsonb_array_length("kinds") > 0 ELSE false END, false) AND (("kinds" IS NULL OR jsonb_typeof("kinds") = 'null') OR (jsonb_typeof("kinds") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("kinds") = 'array' THEN "kinds" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string' OR (x #>> '{}') NOT IN ('office', 'industrial', 'retail', 'flex', 'multifamily', 'land'))));
--> statement-breakpoint
UPDATE "searches" SET "towns" = (CASE WHEN jsonb_typeof("areas") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("areas") = 'array' THEN "areas" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "towns" IS NULL AND coalesce(CASE WHEN jsonb_typeof("areas") = 'array' THEN jsonb_array_length("areas") > 0 ELSE false END, false) AND (("areas" IS NULL OR jsonb_typeof("areas") = 'null') OR (jsonb_typeof("areas") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("areas") = 'array' THEN "areas" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
UPDATE "searches" SET "downtownTowns" = (CASE WHEN jsonb_typeof("downtownAreas") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("downtownAreas") = 'array' THEN "downtownAreas" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "downtownTowns" IS NULL AND coalesce(CASE WHEN jsonb_typeof("downtownAreas") = 'array' THEN jsonb_array_length("downtownAreas") > 0 ELSE false END, false) AND (("downtownAreas" IS NULL OR jsonb_typeof("downtownAreas") = 'null') OR (jsonb_typeof("downtownAreas") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("downtownAreas") = 'array' THEN "downtownAreas" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
UPDATE "searches" SET "otherKindWords" = (CASE WHEN jsonb_typeof("otherKinds") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("otherKinds") = 'array' THEN "otherKinds" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "otherKindWords" IS NULL AND coalesce(CASE WHEN jsonb_typeof("otherKinds") = 'array' THEN jsonb_array_length("otherKinds") > 0 ELSE false END, false) AND (("otherKinds" IS NULL OR jsonb_typeof("otherKinds") = 'null') OR (jsonb_typeof("otherKinds") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("otherKinds") = 'array' THEN "otherKinds" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
UPDATE "searches" SET "useWords" = (CASE WHEN jsonb_typeof("uses") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("uses") = 'array' THEN "uses" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "useWords" IS NULL AND coalesce(CASE WHEN jsonb_typeof("uses") = 'array' THEN jsonb_array_length("uses") > 0 ELSE false END, false) AND (("uses" IS NULL OR jsonb_typeof("uses") = 'null') OR (jsonb_typeof("uses") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("uses") = 'array' THEN "uses" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
UPDATE "searches" SET "notWanted" = (CASE WHEN jsonb_typeof("exclusions") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("exclusions") = 'array' THEN "exclusions" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "notWanted" IS NULL AND coalesce(CASE WHEN jsonb_typeof("exclusions") = 'array' THEN jsonb_array_length("exclusions") > 0 ELSE false END, false) AND (("exclusions" IS NULL OR jsonb_typeof("exclusions") = 'null') OR (jsonb_typeof("exclusions") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("exclusions") = 'array' THEN "exclusions" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
UPDATE "searches" SET "figuresNotUsed" = (CASE WHEN jsonb_typeof("notUsed") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("notUsed") = 'array' THEN "notUsed" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "figuresNotUsed" IS NULL AND coalesce(CASE WHEN jsonb_typeof("notUsed") = 'array' THEN jsonb_array_length("notUsed") > 0 ELSE false END, false) AND (("notUsed" IS NULL OR jsonb_typeof("notUsed") = 'null') OR (jsonb_typeof("notUsed") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("notUsed") = 'array' THEN "notUsed" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
UPDATE "searches" SET "figuresInConflict" = (CASE WHEN jsonb_typeof("conflicts") = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof("conflicts") = 'array' THEN "conflicts" ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END) WHERE "figuresInConflict" IS NULL AND coalesce(CASE WHEN jsonb_typeof("conflicts") = 'array' THEN jsonb_array_length("conflicts") > 0 ELSE false END, false) AND (("conflicts" IS NULL OR jsonb_typeof("conflicts") = 'null') OR (jsonb_typeof("conflicts") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof("conflicts") = 'array' THEN "conflicts" ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')));
--> statement-breakpoint
-- The says: one row per say, in the order said, for each search with none yet; a say is copied only when every part of it
-- is of its column's type (else it is counted below). A null say (kept before Claude's reading was kept) is a row with typed
-- false. Each copied say's place rules and named needs go with it, in the same statement (only under the says it made).
WITH said AS (
  INSERT INTO "searchSays" ("businessId", "searchId", "position", "typed", "client", "unnamed", "sizeMinSf", "sizeMaxSf", "sizeApprox", "sizeGives",
    "rentMax", "rentFrom", "rentStructure", "rentApprox", "rentAround", "budgetMax", "budgetAllIn", "budgetStructure", "budgetApprox", "budgetAround",
    "priceMin", "priceMax", "priceStretch", "stretch", "towns", "downtown", "between", "uses", "kinds", "counted",
    "clearHeightFt", "clearHeightPreferFt", "dockDoors", "dockDoorsPrefer", "parkingSpaces", "parkingPrefer",
    "moveIn", "notWanted", "drops", "leftOut", "unsettled")
  SELECT s."businessId", s."id", (e.n - 1)::int, (e.v IS NOT NULL AND jsonb_typeof(e.v) = 'object'), NULLIF(btrim((CASE WHEN jsonb_typeof(e.v->'client') = 'string' THEN e.v->'client' #>> '{}' END)), ''), (CASE WHEN jsonb_typeof(e.v->'unnamed') = 'boolean' THEN (e.v->'unnamed' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'size'->'min') = 'number' THEN (e.v->'size'->'min' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(e.v->'size'->'max') = 'number' THEN (e.v->'size'->'max' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(e.v->'size'->'approx') = 'boolean' THEN (e.v->'size'->'approx' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'size'->'gives') = 'boolean' THEN (e.v->'size'->'gives' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'rent'->'max') = 'number' THEN (e.v->'rent'->'max' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(e.v->'rent'->'from') = 'number' THEN (e.v->'rent'->'from' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(e.v->'rent'->'structure') = 'string' THEN e.v->'rent'->'structure' #>> '{}' END), (CASE WHEN jsonb_typeof(e.v->'rent'->'approx') = 'boolean' THEN (e.v->'rent'->'approx' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'rent'->'around') = 'boolean' THEN (e.v->'rent'->'around' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'budget'->'max') = 'number' THEN (e.v->'budget'->'max' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(e.v->'budget'->'allIn') = 'boolean' THEN (e.v->'budget'->'allIn' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'budget'->'structure') = 'string' THEN e.v->'budget'->'structure' #>> '{}' END), (CASE WHEN jsonb_typeof(e.v->'budget'->'approx') = 'boolean' THEN (e.v->'budget'->'approx' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'budget'->'around') = 'boolean' THEN (e.v->'budget'->'around' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'price'->'min') = 'number' THEN (e.v->'price'->'min' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(e.v->'price'->'max') = 'number' THEN (e.v->'price'->'max' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(e.v->'price'->'stretch') = 'number' THEN (e.v->'price'->'stretch' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(e.v->'stretch') = 'boolean' THEN (e.v->'stretch' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'towns') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(e.v->'towns') = 'array' THEN e.v->'towns' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(e.v->'downtown') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(e.v->'downtown') = 'array' THEN e.v->'downtown' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(e.v->'between') = 'boolean' THEN (e.v->'between' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(e.v->'use') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(e.v->'use') = 'array' THEN e.v->'use' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(e.v->'kinds') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(e.v->'kinds') = 'array' THEN e.v->'kinds' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN ARRAY(SELECT x->>'attribute' FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END)) WITH ORDINALITY c(x, i) ORDER BY c.i) END), (SELECT (CASE WHEN jsonb_typeof(x->'value') = 'number' THEN (x->'value' #>> '{}')::float8 END) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END) x WHERE x->>'attribute' = 'clearHeightFt' LIMIT 1), (SELECT (CASE WHEN jsonb_typeof(x->'prefer') = 'number' THEN (x->'prefer' #>> '{}')::float8 END) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END) x WHERE x->>'attribute' = 'clearHeightFt' LIMIT 1), (SELECT (CASE WHEN jsonb_typeof(x->'value') = 'number' THEN (x->'value' #>> '{}')::float8 END) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END) x WHERE x->>'attribute' = 'dockDoors' LIMIT 1), (SELECT (CASE WHEN jsonb_typeof(x->'prefer') = 'number' THEN (x->'prefer' #>> '{}')::float8 END) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END) x WHERE x->>'attribute' = 'dockDoors' LIMIT 1), (SELECT (CASE WHEN jsonb_typeof(x->'value') = 'number' THEN (x->'value' #>> '{}')::float8 END) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END) x WHERE x->>'attribute' = 'parkingSpaces' LIMIT 1), (SELECT (CASE WHEN jsonb_typeof(x->'prefer') = 'number' THEN (x->'prefer' #>> '{}')::float8 END) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END) x WHERE x->>'attribute' = 'parkingSpaces' LIMIT 1), (CASE WHEN jsonb_typeof(e.v->'moveIn') = 'string' AND (e.v->'moveIn' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN (e.v->'moveIn' #>> '{}')::date END), (CASE WHEN jsonb_typeof(e.v->'not') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(e.v->'not') = 'array' THEN e.v->'not' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(e.v->'drop') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(e.v->'drop') = 'array' THEN e.v->'drop' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(e.v->'leftOut') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(e.v->'leftOut') = 'array' THEN e.v->'leftOut' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(e.v->'unsettled') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(e.v->'unsettled') = 'array' THEN e.v->'unsettled' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END)
  FROM "searches" s CROSS JOIN LATERAL jsonb_array_elements((CASE WHEN jsonb_typeof(s."criteria") = 'array' THEN s."criteria" ELSE '[]'::jsonb END)) WITH ORDINALITY e(v, n)
  WHERE jsonb_typeof(s."criteria") = 'array'
    AND NOT EXISTS (SELECT 1 FROM "searchSays" x WHERE x."searchId" = s."id")
    AND (jsonb_typeof(e.v) = 'null' OR (jsonb_typeof(e.v) = 'object'
      AND coalesce((NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('client', 'unnamed', 'size', 'rent', 'budget', 'price', 'stretch', 'towns', 'downtown', 'between', 'use', 'counted', 'kinds', 'area', 'features', 'moveIn', 'not', 'drop', 'leftOut', 'unsettled'))
      AND ((e.v->'client' IS NULL OR jsonb_typeof(e.v->'client') = 'null') OR jsonb_typeof(e.v->'client') = 'string')
      AND ((e.v->'unnamed' IS NULL OR jsonb_typeof(e.v->'unnamed') = 'null') OR jsonb_typeof(e.v->'unnamed') = 'boolean')
      AND ((e.v->'size' IS NULL OR jsonb_typeof(e.v->'size') = 'null') OR (coalesce(jsonb_typeof(e.v->'size') = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(e.v->'size') = 'object' THEN e.v->'size' ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('min', 'max', 'approx', 'gives')) AND ((e.v->'size'->'min' IS NULL OR jsonb_typeof(e.v->'size'->'min') = 'null') OR (CASE WHEN jsonb_typeof(e.v->'size'->'min') = 'number' THEN (e.v->'size'->'min' #>> '{}')::float8 >= 0 ELSE false END)) AND ((e.v->'size'->'max' IS NULL OR jsonb_typeof(e.v->'size'->'max') = 'null') OR (CASE WHEN jsonb_typeof(e.v->'size'->'max') = 'number' THEN (e.v->'size'->'max' #>> '{}')::float8 >= 0 ELSE false END)) AND ((e.v->'size'->'approx' IS NULL OR jsonb_typeof(e.v->'size'->'approx') = 'null') OR jsonb_typeof(e.v->'size'->'approx') = 'boolean') AND ((e.v->'size'->'gives' IS NULL OR jsonb_typeof(e.v->'size'->'gives') = 'null') OR jsonb_typeof(e.v->'size'->'gives') = 'boolean')))
      AND ((e.v->'rent' IS NULL OR jsonb_typeof(e.v->'rent') = 'null') OR (coalesce(jsonb_typeof(e.v->'rent') = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(e.v->'rent') = 'object' THEN e.v->'rent' ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('max', 'from', 'structure', 'approx', 'around')) AND jsonb_typeof(e.v->'rent'->'max') = 'number' AND ((e.v->'rent'->'max' IS NULL OR jsonb_typeof(e.v->'rent'->'max') = 'null') OR (CASE WHEN jsonb_typeof(e.v->'rent'->'max') = 'number' THEN (e.v->'rent'->'max' #>> '{}')::float8 >= 0 ELSE false END)) AND ((e.v->'rent'->'from' IS NULL OR jsonb_typeof(e.v->'rent'->'from') = 'null') OR (CASE WHEN jsonb_typeof(e.v->'rent'->'from') = 'number' THEN (e.v->'rent'->'from' #>> '{}')::float8 >= 0 ELSE false END)) AND ((e.v->'rent'->'structure' IS NULL OR jsonb_typeof(e.v->'rent'->'structure') = 'null') OR (jsonb_typeof(e.v->'rent'->'structure') = 'string' AND (e.v->'rent'->'structure' #>> '{}') IN ('NNN', 'Full Service', 'Industrial Gross', 'Modified Gross', 'Gross', 'Single Net', 'Double Net', 'Plus Utilities', 'Plus Electric'))) AND ((e.v->'rent'->'approx' IS NULL OR jsonb_typeof(e.v->'rent'->'approx') = 'null') OR jsonb_typeof(e.v->'rent'->'approx') = 'boolean') AND ((e.v->'rent'->'around' IS NULL OR jsonb_typeof(e.v->'rent'->'around') = 'null') OR jsonb_typeof(e.v->'rent'->'around') = 'boolean')))
      AND ((e.v->'budget' IS NULL OR jsonb_typeof(e.v->'budget') = 'null') OR (coalesce(jsonb_typeof(e.v->'budget') = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(e.v->'budget') = 'object' THEN e.v->'budget' ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('max', 'allIn', 'structure', 'approx', 'around')) AND jsonb_typeof(e.v->'budget'->'max') = 'number' AND ((e.v->'budget'->'max' IS NULL OR jsonb_typeof(e.v->'budget'->'max') = 'null') OR (CASE WHEN jsonb_typeof(e.v->'budget'->'max') = 'number' THEN (e.v->'budget'->'max' #>> '{}')::float8 >= 0 ELSE false END)) AND ((e.v->'budget'->'allIn' IS NULL OR jsonb_typeof(e.v->'budget'->'allIn') = 'null') OR jsonb_typeof(e.v->'budget'->'allIn') = 'boolean') AND ((e.v->'budget'->'structure' IS NULL OR jsonb_typeof(e.v->'budget'->'structure') = 'null') OR (jsonb_typeof(e.v->'budget'->'structure') = 'string' AND (e.v->'budget'->'structure' #>> '{}') IN ('NNN', 'Full Service', 'Industrial Gross', 'Modified Gross', 'Gross', 'Single Net', 'Double Net', 'Plus Utilities', 'Plus Electric'))) AND ((e.v->'budget'->'approx' IS NULL OR jsonb_typeof(e.v->'budget'->'approx') = 'null') OR jsonb_typeof(e.v->'budget'->'approx') = 'boolean') AND ((e.v->'budget'->'around' IS NULL OR jsonb_typeof(e.v->'budget'->'around') = 'null') OR jsonb_typeof(e.v->'budget'->'around') = 'boolean')))
      AND ((e.v->'price' IS NULL OR jsonb_typeof(e.v->'price') = 'null') OR (coalesce(jsonb_typeof(e.v->'price') = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(e.v->'price') = 'object' THEN e.v->'price' ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('min', 'max', 'stretch')) AND ((e.v->'price'->'min' IS NULL OR jsonb_typeof(e.v->'price'->'min') = 'null') OR (CASE WHEN jsonb_typeof(e.v->'price'->'min') = 'number' THEN (e.v->'price'->'min' #>> '{}')::float8 >= 0 ELSE false END)) AND ((e.v->'price'->'max' IS NULL OR jsonb_typeof(e.v->'price'->'max') = 'null') OR (CASE WHEN jsonb_typeof(e.v->'price'->'max') = 'number' THEN (e.v->'price'->'max' #>> '{}')::float8 >= 0 ELSE false END)) AND ((e.v->'price'->'stretch' IS NULL OR jsonb_typeof(e.v->'price'->'stretch') = 'null') OR (CASE WHEN jsonb_typeof(e.v->'price'->'stretch') = 'number' THEN (e.v->'price'->'stretch' #>> '{}')::float8 >= 0 ELSE false END))))
      AND ((e.v->'stretch' IS NULL OR jsonb_typeof(e.v->'stretch') = 'null') OR jsonb_typeof(e.v->'stretch') = 'boolean')
      AND ((e.v->'towns' IS NULL OR jsonb_typeof(e.v->'towns') = 'null') OR (jsonb_typeof(e.v->'towns') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'towns') = 'array' THEN e.v->'towns' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')))
      AND ((e.v->'downtown' IS NULL OR jsonb_typeof(e.v->'downtown') = 'null') OR (jsonb_typeof(e.v->'downtown') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'downtown') = 'array' THEN e.v->'downtown' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')))
      AND ((e.v->'between' IS NULL OR jsonb_typeof(e.v->'between') = 'null') OR jsonb_typeof(e.v->'between') = 'boolean')
      AND ((e.v->'use' IS NULL OR jsonb_typeof(e.v->'use') = 'null') OR (jsonb_typeof(e.v->'use') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'use') = 'array' THEN e.v->'use' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')))
      AND ((e.v->'counted' IS NULL OR jsonb_typeof(e.v->'counted') = 'null') OR (jsonb_typeof(e.v->'counted') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END)) x WHERE NOT coalesce((jsonb_typeof(x) = 'object' AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(x) = 'object' THEN x ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('attribute', 'value', 'prefer')) AND jsonb_typeof(x->'attribute') = 'string' AND (x->>'attribute') IN ('clearHeightFt', 'dockDoors', 'parkingSpaces') AND ((x->'value' IS NULL OR jsonb_typeof(x->'value') = 'null') OR (CASE WHEN jsonb_typeof(x->'value') = 'number' THEN (x->'value' #>> '{}')::float8 >= 0 ELSE false END)) AND ((x->'prefer' IS NULL OR jsonb_typeof(x->'prefer') = 'null') OR (CASE WHEN jsonb_typeof(x->'prefer') = 'number' THEN (x->'prefer' #>> '{}')::float8 >= 0 ELSE false END))), false)) AND (SELECT count(*) FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END))) = (SELECT count(DISTINCT x->>'attribute') FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'counted') = 'array' THEN e.v->'counted' ELSE '[]'::jsonb END)) x)))
      AND ((e.v->'kinds' IS NULL OR jsonb_typeof(e.v->'kinds') = 'null') OR (jsonb_typeof(e.v->'kinds') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'kinds') = 'array' THEN e.v->'kinds' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')))
      AND ((e.v->'area' IS NULL OR jsonb_typeof(e.v->'area') = 'null') OR (jsonb_typeof(e.v->'area') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'area') = 'array' THEN e.v->'area' ELSE '[]'::jsonb END)) r WHERE NOT coalesce((coalesce(jsonb_typeof(r) = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(r) = 'object' THEN r ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('rule', 'of', 'miles', 'at')) AND coalesce(jsonb_typeof(r->'rule'), 'none') = 'string' AND coalesce(r->>'rule', '') IN ('not_south_of', 'not_north_of', 'not_east_of', 'not_west_of', 'within') AND coalesce(jsonb_typeof(r->'of') = 'string' AND btrim(r->'of' #>> '{}') <> '', false) AND ((r->'miles' IS NULL OR jsonb_typeof(r->'miles') = 'null') OR (CASE WHEN jsonb_typeof(r->'miles') = 'number' THEN (r->'miles' #>> '{}')::float8 > 0 ELSE false END)) AND ((r->'at' IS NULL OR jsonb_typeof(r->'at') = 'null') OR (coalesce(jsonb_typeof(r->'at') = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(r->'at') = 'object' THEN r->'at' ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('lat', 'lon')) AND coalesce(jsonb_typeof(r->'at'->'lat'), 'none') = 'number' AND coalesce(jsonb_typeof(r->'at'->'lon'), 'none') = 'number' AND ((r->'at'->'lat' IS NULL OR jsonb_typeof(r->'at'->'lat') = 'null') OR (CASE WHEN jsonb_typeof(r->'at'->'lat') = 'number' THEN (r->'at'->'lat' #>> '{}')::float8 >= -90 ELSE false END)) AND ((r->'at'->'lon' IS NULL OR jsonb_typeof(r->'at'->'lon') = 'null') OR (CASE WHEN jsonb_typeof(r->'at'->'lon') = 'number' THEN (r->'at'->'lon' #>> '{}')::float8 >= -180 ELSE false END)))) AND (coalesce(r->>'rule', '') <> 'within' OR coalesce(jsonb_typeof(r->'miles'), 'none') = 'number')), false))))
      AND ((e.v->'features' IS NULL OR jsonb_typeof(e.v->'features') = 'null') OR (jsonb_typeof(e.v->'features') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'features') = 'array' THEN e.v->'features' ELSE '[]'::jsonb END)) f WHERE NOT coalesce((coalesce(jsonb_typeof(f) = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(f) = 'object' THEN f ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('key', 'label', 'of', 'atLeast')) AND coalesce(jsonb_typeof(f->'key') = 'string' AND btrim(f->'key' #>> '{}') <> '', false) AND coalesce(char_length(f->>'key') <= 160, false) AND coalesce(jsonb_typeof(f->'label') = 'string' AND btrim(f->'label' #>> '{}') <> '', false) AND ((f->'of' IS NULL OR jsonb_typeof(f->'of') = 'null') OR (jsonb_typeof(f->'of') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(f->'of') = 'array' THEN f->'of' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string' OR (x #>> '{}') NOT IN ('dock doors', 'grade doors', 'parking')))) AND ((f->'atLeast' IS NULL OR jsonb_typeof(f->'atLeast') = 'null') OR (CASE WHEN jsonb_typeof(f->'atLeast') = 'number' THEN (f->'atLeast' #>> '{}')::float8 >= 0 ELSE false END))), false))))
      AND ((e.v->'moveIn' IS NULL OR jsonb_typeof(e.v->'moveIn') = 'null') OR (jsonb_typeof(e.v->'moveIn') = 'string' AND (e.v->'moveIn' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'))
      AND ((e.v->'not' IS NULL OR jsonb_typeof(e.v->'not') = 'null') OR (jsonb_typeof(e.v->'not') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'not') = 'array' THEN e.v->'not' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')))
      AND ((e.v->'drop' IS NULL OR jsonb_typeof(e.v->'drop') = 'null') OR (jsonb_typeof(e.v->'drop') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'drop') = 'array' THEN e.v->'drop' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')))
      AND ((e.v->'leftOut' IS NULL OR jsonb_typeof(e.v->'leftOut') = 'null') OR (jsonb_typeof(e.v->'leftOut') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'leftOut') = 'array' THEN e.v->'leftOut' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')))
      AND ((e.v->'unsettled' IS NULL OR jsonb_typeof(e.v->'unsettled') = 'null') OR (jsonb_typeof(e.v->'unsettled') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(e.v->'unsettled') = 'array' THEN e.v->'unsettled' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string')))), false)))
  ON CONFLICT ("searchId", "position") DO NOTHING
  RETURNING "id", "businessId", "searchId", "position"
), said_v AS (
  SELECT said.*, s."criteria" -> said."position" AS v FROM said JOIN "searches" s ON s."id" = said."searchId"
), rules AS (
  INSERT INTO "searchSayPlaceRules" ("businessId", "sayId", "position", "rule", "of", "miles", "atLat", "atLon")
  SELECT said_v."businessId", said_v."id", (r.n - 1)::int, r.v->>'rule', r.v->>'of', (CASE WHEN jsonb_typeof(r.v->'miles') = 'number' THEN (r.v->'miles' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(r.v->'at'->'lat') = 'number' THEN (r.v->'at'->'lat' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(r.v->'at'->'lon') = 'number' THEN (r.v->'at'->'lon' #>> '{}')::float8 END)
  FROM said_v CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(said_v.v -> 'area') = 'array' THEN said_v.v -> 'area' ELSE '[]'::jsonb END) WITH ORDINALITY r(v, n)
  ON CONFLICT ("sayId", "position") DO NOTHING
  RETURNING 1
)
INSERT INTO "searchSayFeatures" ("businessId", "sayId", "position", "key", "label", "countedFrom", "atLeast")
SELECT said_v."businessId", said_v."id", (f.n - 1)::int, f.v->>'key', f.v->>'label', (CASE WHEN jsonb_typeof(f.v->'of') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(f.v->'of') = 'array' THEN f.v->'of' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(f.v->'atLeast') = 'number' THEN (f.v->'atLeast' #>> '{}')::float8 END)
FROM said_v CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(said_v.v -> 'features') = 'array' THEN said_v.v -> 'features' ELSE '[]'::jsonb END) WITH ORDINALITY f(v, n)
ON CONFLICT ("sayId", "position") DO NOTHING;
--> statement-breakpoint
-- Each need's class: one row per need, for each search with none yet, when the class is one of the four.
INSERT INTO "searchNeedClasses" ("businessId", "searchId", "position", "need", "class")
SELECT s."businessId", s."id", (c.n - 1)::int, c.k, c.v #>> '{}'
FROM "searches" s CROSS JOIN LATERAL jsonb_each((CASE WHEN jsonb_typeof(s."needs") = 'object' THEN s."needs" ELSE '{}'::jsonb END)) WITH ORDINALITY c(k, v, n)
WHERE jsonb_typeof(s."needs") = 'object'
  AND NOT EXISTS (SELECT 1 FROM "searchNeedClasses" x WHERE x."searchId" = s."id")
  AND char_length(c.k) BETWEEN 1 AND 200 AND jsonb_typeof(c.v) = 'string' AND (c.v #>> '{}') IN ('must', 'preference', 'flexible', 'unknown')
ON CONFLICT ("searchId", "position") DO NOTHING;
--> statement-breakpoint
-- The place rules of the requirement as it stands, for each search with none yet, each when of its type.
INSERT INTO "searchPlaceRules" ("businessId", "searchId", "position", "rule", "of", "miles", "atLat", "atLon")
SELECT s."businessId", s."id", (r.n - 1)::int, r.v->>'rule', r.v->>'of', (CASE WHEN jsonb_typeof(r.v->'miles') = 'number' THEN (r.v->'miles' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(r.v->'at'->'lat') = 'number' THEN (r.v->'at'->'lat' #>> '{}')::float8 END), (CASE WHEN jsonb_typeof(r.v->'at'->'lon') = 'number' THEN (r.v->'at'->'lon' #>> '{}')::float8 END)
FROM "searches" s CROSS JOIN LATERAL jsonb_array_elements((CASE WHEN jsonb_typeof(s."placeRules") = 'array' THEN s."placeRules" ELSE '[]'::jsonb END)) WITH ORDINALITY r(v, n)
WHERE jsonb_typeof(s."placeRules") = 'array'
  AND NOT EXISTS (SELECT 1 FROM "searchPlaceRules" x WHERE x."searchId" = s."id")
  AND coalesce((coalesce(jsonb_typeof(r.v) = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(r.v) = 'object' THEN r.v ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('rule', 'of', 'miles', 'at')) AND coalesce(jsonb_typeof(r.v->'rule'), 'none') = 'string' AND coalesce(r.v->>'rule', '') IN ('not_south_of', 'not_north_of', 'not_east_of', 'not_west_of', 'within') AND coalesce(jsonb_typeof(r.v->'of') = 'string' AND btrim(r.v->'of' #>> '{}') <> '', false) AND ((r.v->'miles' IS NULL OR jsonb_typeof(r.v->'miles') = 'null') OR (CASE WHEN jsonb_typeof(r.v->'miles') = 'number' THEN (r.v->'miles' #>> '{}')::float8 > 0 ELSE false END)) AND ((r.v->'at' IS NULL OR jsonb_typeof(r.v->'at') = 'null') OR (coalesce(jsonb_typeof(r.v->'at') = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(r.v->'at') = 'object' THEN r.v->'at' ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('lat', 'lon')) AND coalesce(jsonb_typeof(r.v->'at'->'lat'), 'none') = 'number' AND coalesce(jsonb_typeof(r.v->'at'->'lon'), 'none') = 'number' AND ((r.v->'at'->'lat' IS NULL OR jsonb_typeof(r.v->'at'->'lat') = 'null') OR (CASE WHEN jsonb_typeof(r.v->'at'->'lat') = 'number' THEN (r.v->'at'->'lat' #>> '{}')::float8 >= -90 ELSE false END)) AND ((r.v->'at'->'lon' IS NULL OR jsonb_typeof(r.v->'at'->'lon') = 'null') OR (CASE WHEN jsonb_typeof(r.v->'at'->'lon') = 'number' THEN (r.v->'at'->'lon' #>> '{}')::float8 >= -180 ELSE false END)))) AND (coalesce(r.v->>'rule', '') <> 'within' OR coalesce(jsonb_typeof(r.v->'miles'), 'none') = 'number')), false)
ON CONFLICT ("searchId", "position") DO NOTHING;
--> statement-breakpoint
-- The named needs of the requirement as it stands, with their class, for each search with none yet, each when of its type.
INSERT INTO "searchFeatureNeeds" ("businessId", "searchId", "position", "key", "label", "countedFrom", "atLeast", "class")
SELECT s."businessId", s."id", (f.n - 1)::int, f.v->>'key', f.v->>'label', (CASE WHEN jsonb_typeof(f.v->'countedFrom') = 'array' THEN ARRAY(SELECT a.x FROM jsonb_array_elements_text((CASE WHEN jsonb_typeof(f.v->'countedFrom') = 'array' THEN f.v->'countedFrom' ELSE '[]'::jsonb END)) WITH ORDINALITY a(x, i) ORDER BY a.i) END), (CASE WHEN jsonb_typeof(f.v->'atLeast') = 'number' THEN (f.v->'atLeast' #>> '{}')::float8 END), f.v->>'class'
FROM "searches" s CROSS JOIN LATERAL jsonb_array_elements((CASE WHEN jsonb_typeof(s."features") = 'array' THEN s."features" ELSE '[]'::jsonb END)) WITH ORDINALITY f(v, n)
WHERE jsonb_typeof(s."features") = 'array'
  AND NOT EXISTS (SELECT 1 FROM "searchFeatureNeeds" x WHERE x."searchId" = s."id")
  AND coalesce((coalesce(jsonb_typeof(f.v) = 'object', false) AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys((CASE WHEN jsonb_typeof(f.v) = 'object' THEN f.v ELSE '{}'::jsonb END)) AS ok(key) WHERE ok.key NOT IN ('key', 'label', 'countedFrom', 'atLeast', 'class')) AND coalesce(jsonb_typeof(f.v->'key') = 'string' AND btrim(f.v->'key' #>> '{}') <> '', false) AND coalesce(char_length(f.v->>'key') <= 160, false) AND coalesce(jsonb_typeof(f.v->'label') = 'string' AND btrim(f.v->'label' #>> '{}') <> '', false) AND ((f.v->'countedFrom' IS NULL OR jsonb_typeof(f.v->'countedFrom') = 'null') OR (jsonb_typeof(f.v->'countedFrom') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements((CASE WHEN jsonb_typeof(f.v->'countedFrom') = 'array' THEN f.v->'countedFrom' ELSE '[]'::jsonb END)) x WHERE jsonb_typeof(x) <> 'string' OR (x #>> '{}') NOT IN ('dock doors', 'grade doors', 'parking')))) AND ((f.v->'atLeast' IS NULL OR jsonb_typeof(f.v->'atLeast') = 'null') OR (CASE WHEN jsonb_typeof(f.v->'atLeast') = 'number' THEN (f.v->'atLeast' #>> '{}')::float8 >= 0 ELSE false END)) AND coalesce(jsonb_typeof(f.v->'class') = 'string' AND (f.v->>'class') IN ('must', 'preference', 'flexible', 'unknown'), false)), false)
ON CONFLICT ("searchId", "position") DO NOTHING;
--> statement-breakpoint
-- THE LEFTOVER COUNT: every value still in the JSON with no typed home, listed and counted; any at all stops the release.
DO $$
DECLARE
  rec record;
  n integer;
  total integer := 0;
BEGIN
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."kinds"::text AS v FROM "searches" s WHERE NOT (("kinds" IS NULL OR jsonb_typeof("kinds") = 'null') OR coalesce(CASE WHEN jsonb_typeof("kinds") = 'array' THEN jsonb_array_length("kinds") = 0 ELSE false END, false)) AND s."kindKeys" IS NULL ORDER BY s."id" LOOP
    RAISE NOTICE 'leftover searches.kinds #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.kinds: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."areas"::text AS v FROM "searches" s WHERE NOT (("areas" IS NULL OR jsonb_typeof("areas") = 'null') OR coalesce(CASE WHEN jsonb_typeof("areas") = 'array' THEN jsonb_array_length("areas") = 0 ELSE false END, false)) AND s."towns" IS NULL ORDER BY s."id" LOOP
    RAISE NOTICE 'leftover searches.areas #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.areas: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."downtownAreas"::text AS v FROM "searches" s WHERE NOT (("downtownAreas" IS NULL OR jsonb_typeof("downtownAreas") = 'null') OR coalesce(CASE WHEN jsonb_typeof("downtownAreas") = 'array' THEN jsonb_array_length("downtownAreas") = 0 ELSE false END, false)) AND s."downtownTowns" IS NULL ORDER BY s."id" LOOP
    RAISE NOTICE 'leftover searches.downtownAreas #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.downtownAreas: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."otherKinds"::text AS v FROM "searches" s WHERE NOT (("otherKinds" IS NULL OR jsonb_typeof("otherKinds") = 'null') OR coalesce(CASE WHEN jsonb_typeof("otherKinds") = 'array' THEN jsonb_array_length("otherKinds") = 0 ELSE false END, false)) AND s."otherKindWords" IS NULL ORDER BY s."id" LOOP
    RAISE NOTICE 'leftover searches.otherKinds #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.otherKinds: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."uses"::text AS v FROM "searches" s WHERE NOT (("uses" IS NULL OR jsonb_typeof("uses") = 'null') OR coalesce(CASE WHEN jsonb_typeof("uses") = 'array' THEN jsonb_array_length("uses") = 0 ELSE false END, false)) AND s."useWords" IS NULL ORDER BY s."id" LOOP
    RAISE NOTICE 'leftover searches.uses #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.uses: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."exclusions"::text AS v FROM "searches" s WHERE NOT (("exclusions" IS NULL OR jsonb_typeof("exclusions") = 'null') OR coalesce(CASE WHEN jsonb_typeof("exclusions") = 'array' THEN jsonb_array_length("exclusions") = 0 ELSE false END, false)) AND s."notWanted" IS NULL ORDER BY s."id" LOOP
    RAISE NOTICE 'leftover searches.exclusions #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.exclusions: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."notUsed"::text AS v FROM "searches" s WHERE NOT (("notUsed" IS NULL OR jsonb_typeof("notUsed") = 'null') OR coalesce(CASE WHEN jsonb_typeof("notUsed") = 'array' THEN jsonb_array_length("notUsed") = 0 ELSE false END, false)) AND s."figuresNotUsed" IS NULL ORDER BY s."id" LOOP
    RAISE NOTICE 'leftover searches.notUsed #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.notUsed: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."conflicts"::text AS v FROM "searches" s WHERE NOT (("conflicts" IS NULL OR jsonb_typeof("conflicts") = 'null') OR coalesce(CASE WHEN jsonb_typeof("conflicts") = 'array' THEN jsonb_array_length("conflicts") = 0 ELSE false END, false)) AND s."figuresInConflict" IS NULL ORDER BY s."id" LOOP
    RAISE NOTICE 'leftover searches.conflicts #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.conflicts: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."criteria"::text AS v FROM "searches" s WHERE NOT ((s."criteria" IS NULL OR jsonb_typeof(s."criteria") = 'null') OR coalesce(CASE WHEN jsonb_typeof(s."criteria") = 'array' THEN jsonb_array_length(s."criteria") = 0 ELSE false END, false)) AND jsonb_typeof(s."criteria") <> 'array'
      UNION ALL SELECT s."id", '[' || (e.n - 1) || '] ' || e.v::text FROM "searches" s CROSS JOIN LATERAL jsonb_array_elements((CASE WHEN jsonb_typeof(s."criteria") = 'array' THEN s."criteria" ELSE '[]'::jsonb END)) WITH ORDINALITY e(v, n)
        WHERE jsonb_typeof(s."criteria") = 'array' AND NOT EXISTS (SELECT 1 FROM "searchSays" x WHERE x."searchId" = s."id" AND x."position" = e.n - 1) ORDER BY 1 LOOP
    RAISE NOTICE 'leftover searches.criteria #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.criteria: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."needs"::text AS v FROM "searches" s WHERE NOT ((s."needs" IS NULL OR jsonb_typeof(s."needs") = 'null') OR s."needs" = '{}'::jsonb) AND jsonb_typeof(s."needs") <> 'object'
      UNION ALL SELECT s."id", c.k || ': ' || c.v::text FROM "searches" s CROSS JOIN LATERAL jsonb_each((CASE WHEN jsonb_typeof(s."needs") = 'object' THEN s."needs" ELSE '{}'::jsonb END)) c(k, v)
        WHERE jsonb_typeof(s."needs") = 'object' AND NOT EXISTS (SELECT 1 FROM "searchNeedClasses" x WHERE x."searchId" = s."id" AND x."need" = c.k AND x."class" = (c.v #>> '{}')) ORDER BY 1 LOOP
    RAISE NOTICE 'leftover searches.needs #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.needs: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."placeRules"::text AS v FROM "searches" s WHERE NOT ((s."placeRules" IS NULL OR jsonb_typeof(s."placeRules") = 'null') OR coalesce(CASE WHEN jsonb_typeof(s."placeRules") = 'array' THEN jsonb_array_length(s."placeRules") = 0 ELSE false END, false)) AND jsonb_typeof(s."placeRules") <> 'array'
      UNION ALL SELECT s."id", '[' || (e.n - 1) || '] ' || e.v::text FROM "searches" s CROSS JOIN LATERAL jsonb_array_elements((CASE WHEN jsonb_typeof(s."placeRules") = 'array' THEN s."placeRules" ELSE '[]'::jsonb END)) WITH ORDINALITY e(v, n)
        WHERE jsonb_typeof(s."placeRules") = 'array' AND NOT EXISTS (SELECT 1 FROM "searchPlaceRules" x WHERE x."searchId" = s."id" AND x."position" = e.n - 1) ORDER BY 1 LOOP
    RAISE NOTICE 'leftover searches.placeRules #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.placeRules: % leftover', n;
  total := total + n;
  n := 0;
  FOR rec IN SELECT s."id" AS id, s."features"::text AS v FROM "searches" s WHERE NOT ((s."features" IS NULL OR jsonb_typeof(s."features") = 'null') OR coalesce(CASE WHEN jsonb_typeof(s."features") = 'array' THEN jsonb_array_length(s."features") = 0 ELSE false END, false)) AND jsonb_typeof(s."features") <> 'array'
      UNION ALL SELECT s."id", '[' || (e.n - 1) || '] ' || e.v::text FROM "searches" s CROSS JOIN LATERAL jsonb_array_elements((CASE WHEN jsonb_typeof(s."features") = 'array' THEN s."features" ELSE '[]'::jsonb END)) WITH ORDINALITY e(v, n)
        WHERE jsonb_typeof(s."features") = 'array' AND NOT EXISTS (SELECT 1 FROM "searchFeatureNeeds" x WHERE x."searchId" = s."id" AND x."position" = e.n - 1) ORDER BY 1 LOOP
    RAISE NOTICE 'leftover searches.features #%: %', rec.id, rec.v;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'searches.features: % leftover', n;
  total := total + n;
  IF total > 0 THEN RAISE EXCEPTION '0046_search_values: % value(s) could not be typed (listed above); nothing was applied', total; END IF;
END $$;
