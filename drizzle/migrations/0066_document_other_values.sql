-- A MEMORANDUM REVIEW'S AND A SMALL DOCUMENT'S OWN VALUES, TYPED (step 6, 10-19; the owner's rule 14).
-- Run with: npx tsx scripts/db-migrate.ts --only 0066_document_other_values
--
-- Added:
--   "deliverableOmReviews"  one row per memorandum review (om_critique) or side-by-side (om_comparison): "sourceFileName" (the file,
--                           the first of two), "comparedFileName" (the second), "claimTitle" and "offeredFor" (lease | sale) as read
--   "deliverableOmClaims"   each figure a review read, one row each in the order of the figures: "figure", "value", "raw" (as printed)
--   "deliverableDetails"    one row per small document: an activity report's "listingKey", "periodFrom", "periodTo" (and its note,
--                           0067); a reconciliation statement's "propertyLabel", "periodLabel", "audience" (owner | tenant) and
--                           "audienceName"; a market snapshot's "scope"; a marketing package's "draftLabel"
-- WHY: the code now writes and reads only these (documentValues.ts; buyWork, listingReport, nnnStatement, marketSnapshot,
-- listingPackage write and read them).
--
-- Additive only: new tables. Nothing is dropped, renamed, deleted or rewritten; "inputs" keeps every value (rule 5). Safe to
-- run twice: a row is added only where its place is empty.
--
-- WHAT IS COPIED, by SQL type tests: inputs.sourceFile and claims (its title, what it is offered for, each figure with a number
-- and its words) of a review; aSource and bSource of a side-by-side; listingKey, from and to of an activity report; property,
-- period and audience of a reconciliation statement, with the tenant it is for as its sections name them (sections.tenant.who),
-- its key (our own: building|period|whom) then being exactly these; scope of a snapshot; draftLabel of a package.
-- NOT COPIED, said: a market snapshot's "filters" (what was searched when it was made) is read by nothing and has no typed home;
-- it stays in the old JSON, listed by 0068 as a notice, not a leftover (the owner's call).
--
-- LEFTOVERS: the last statement lists every one of these values with no typed home and stops the release unless there are none.
CREATE TABLE IF NOT EXISTS "deliverableOmReviews" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "sourceFileName" text,
  "comparedFileName" text,
  "claimTitle" text,
  "offeredFor" varchar(8),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_om_reviews_doc_uq" ON "deliverableOmReviews" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableOmReviews" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableOmReviews_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableOmReviews" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableOmReviews" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableOmReviews_tenant" ON "deliverableOmReviews";
--> statement-breakpoint
CREATE POLICY "deliverableOmReviews_tenant" ON "deliverableOmReviews" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableOmClaims" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "figure" varchar(24) NOT NULL,
  "value" double precision NOT NULL,
  "raw" text NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_om_claims_place_uq" ON "deliverableOmClaims" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableOmClaims" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableOmClaims_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableOmClaims" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableOmClaims" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableOmClaims_tenant" ON "deliverableOmClaims";
--> statement-breakpoint
CREATE POLICY "deliverableOmClaims_tenant" ON "deliverableOmClaims" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableDetails" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "listingKey" text,
  "periodFrom" text,
  "periodTo" text,
  "note" text,
  "propertyLabel" text,
  "periodLabel" text,
  "audience" varchar(8),
  "audienceName" text,
  "scope" text,
  "draftLabel" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_details_doc_uq" ON "deliverableDetails" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableDetails" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableDetails_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableDetails" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableDetails" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableDetails_tenant" ON "deliverableDetails";
--> statement-breakpoint
CREATE POLICY "deliverableDetails_tenant" ON "deliverableDetails" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
INSERT INTO "deliverableOmReviews" ("businessId", "deliverableId", "sourceFileName", "comparedFileName", "claimTitle", "offeredFor")
SELECT d."businessId", d.id,
  coalesce((CASE WHEN jsonb_typeof(d."inputs"->'sourceFile') = 'string' THEN d."inputs"->'sourceFile' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'aSource') = 'string' THEN d."inputs"->'aSource' #>> '{}' END)), (CASE WHEN jsonb_typeof(d."inputs"->'bSource') = 'string' THEN d."inputs"->'bSource' #>> '{}' END),
  (CASE WHEN jsonb_typeof((d."inputs"->'claims')->'title') = 'string' THEN (d."inputs"->'claims')->'title' #>> '{}' END), (CASE WHEN ((d."inputs"->'claims')->>'offeredFor') IN ('lease', 'sale') THEN (d."inputs"->'claims')->>'offeredFor' END)
FROM "deliverables" d WHERE d."kind" IN ('om_critique', 'om_comparison')
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableOmClaims" ("businessId", "deliverableId", "position", "figure", "value", "raw")
SELECT b."businessId", b.id, (row_number() OVER (PARTITION BY b.id ORDER BY b.ord) - 1)::int, b.figure, b.value, b.raw FROM (
  SELECT d."businessId", d.id, f.ord, f.figure, ((d."inputs"->'claims')->f.figure->>'value')::double precision AS value, (d."inputs"->'claims')->f.figure->>'raw' AS raw
  FROM "deliverables" d, (VALUES ('askingPrice', 0), ('noi', 1), ('capRatePct', 2), ('buildingSf', 3), ('occupancyPct', 4), ('grossIncome', 5), ('operatingExpenses', 6), ('rentPerSf', 7), ('vacancyPct', 8), ('creditLossPct', 9)) f(figure, ord)
  WHERE d."kind" IN ('om_critique') AND jsonb_typeof((d."inputs"->'claims')->f.figure->'value') = 'number' AND jsonb_typeof((d."inputs"->'claims')->f.figure->'raw') = 'string'
) b
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableDetails" ("businessId", "deliverableId", "listingKey", "periodFrom", "periodTo", "propertyLabel", "periodLabel", "audience", "audienceName", "scope", "draftLabel")
SELECT d."businessId", d.id,
  (CASE WHEN jsonb_typeof(d."inputs"->'listingKey') = 'string' THEN d."inputs"->'listingKey' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'from') = 'string' THEN d."inputs"->'from' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'to') = 'string' THEN d."inputs"->'to' #>> '{}' END),
  (CASE WHEN jsonb_typeof(d."inputs"->'property') = 'string' THEN d."inputs"->'property' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'period') = 'string' THEN d."inputs"->'period' #>> '{}' END), (CASE WHEN (d."inputs"->>'audience') IN ('owner', 'tenant') THEN d."inputs"->>'audience' END),
  (CASE WHEN (d."inputs"->>'audience') = 'tenant' THEN (CASE WHEN jsonb_typeof(d."sections"->'tenant'->'who') = 'string' THEN d."sections"->'tenant'->'who' #>> '{}' END) END),
  (CASE WHEN jsonb_typeof(d."inputs"->'scope') = 'string' THEN d."inputs"->'scope' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'draftLabel') = 'string' THEN d."inputs"->'draftLabel' #>> '{}' END)
FROM "deliverables" d WHERE d."kind" IN ('listing_report', 'nnn_statement', 'market_snapshot', 'listing_package')
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS ──
DO $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN
    SELECT * FROM (SELECT d.id, 'om_critique.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableOmReviews" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('om_critique') AND k.key IN ('sourceFile') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'sourceFile' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."sourceFileName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q0
    UNION ALL
    SELECT * FROM (SELECT d.id, 'om_comparison.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableOmReviews" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('om_comparison') AND k.key IN ('aSource', 'bSource') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'aSource' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."sourceFileName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'bSource' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."comparedFileName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q1
    UNION ALL
    SELECT * FROM (SELECT d.id, 'om_critique.claims.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableOmReviews" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof((d."inputs"->'claims')) = 'object' THEN (d."inputs"->'claims') ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('om_critique') AND k.key IN ('title', 'offeredFor') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'title' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."claimTitle" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'offeredFor' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."offeredFor" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q2
    UNION ALL
    SELECT * FROM (SELECT d.id, 'claims.' || k.key AS part, k.value AS v FROM "deliverables" d, jsonb_each(CASE WHEN jsonb_typeof((d."inputs"->'claims')) = 'object' THEN (d."inputs"->'claims') ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('om_critique') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND k.key NOT IN ('title', 'offeredFor') AND (k.key NOT IN ('askingPrice', 'noi', 'capRatePct', 'buildingSf', 'occupancyPct', 'grossIncome', 'operatingExpenses', 'rentPerSf', 'vacancyPct', 'creditLossPct')
        OR NOT EXISTS (SELECT 1 FROM "deliverableOmClaims" c WHERE c."deliverableId" = d.id AND c."figure" = k.key
          AND c."value" = (CASE WHEN jsonb_typeof(k.value->'value') = 'number' THEN (k.value->>'value')::double precision END) AND c."raw" = k.value->>'raw' AND c."removedAt" IS NULL)
        OR EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(k.value) = 'object' THEN k.value ELSE '{}'::jsonb END) ck WHERE ck NOT IN ('value', 'raw')))) q3
    UNION ALL
    SELECT * FROM (SELECT d.id, 'listing_report.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableDetails" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('listing_report') AND k.key IN ('listingKey', 'from', 'to') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'listingKey' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."listingKey" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'from' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."periodFrom" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'to' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."periodTo" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q4
    UNION ALL
    SELECT * FROM (SELECT d.id, 'nnn_statement.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableDetails" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('nnn_statement') AND k.key IN ('property', 'period', 'audience') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'property' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."propertyLabel" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'period' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."periodLabel" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'audience' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."audience" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q5
    UNION ALL
    SELECT * FROM (SELECT d.id, 'key'::text AS part, d."inputs"->'key' AS v FROM "deliverables" d LEFT JOIN "deliverableDetails" o ON o."deliverableId" = d.id
      WHERE d."kind" IN ('nnn_statement') AND (d."inputs"->'key' IS NOT NULL AND d."inputs"->'key' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR o."propertyLabel" IS NULL OR o."periodLabel" IS NULL
        OR (d."inputs"->>'key') IS DISTINCT FROM (lower(o."propertyLabel") || '|' || o."periodLabel" || '|' || (CASE WHEN o."audience" = 'owner' THEN 'owner' ELSE lower(coalesce(o."audienceName", '')) END)))) q6
    UNION ALL
    SELECT * FROM (SELECT d.id, 'market_snapshot.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableDetails" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('market_snapshot') AND k.key IN ('scope') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'scope' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."scope" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q7
    UNION ALL
    SELECT * FROM (SELECT d.id, 'listing_package.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableDetails" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('listing_package') AND k.key IN ('draftLabel') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'draftLabel' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."draftLabel" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q8
  LOOP
    RAISE NOTICE 'leftover deliverables #%: % = %', r.id, r.part, left(r.v::text, 400);
    n := n + 1;
  END LOOP;
  RAISE NOTICE '0066_document_other_values: % leftover', n;
  IF n > 0 THEN
    RAISE EXCEPTION '0066_document_other_values: % value(s) could not be typed (listed above); nothing was applied', n;
  END IF;
END $$;
