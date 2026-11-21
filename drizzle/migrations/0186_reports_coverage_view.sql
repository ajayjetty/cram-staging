-- EACH REPORT'S COVERAGE IN THE ANSWERS (plan item b, the owner's order 10-24): answers.v_reports gains, on each upload's row, the
-- coverage kept on it by 0184 (its day, towns, space types, smallest and largest size, and whether it was printed on the export or
-- worked out from its rows), so a question about what his reports cover is one SELECT. The same view as 0147 with six columns added at
-- its end (CREATE OR REPLACE VIEW keeps the columns before them); null on the no_report and all rows.
-- DEPENDS ON 0147 and 0184. Additive: the view only; no table changed, no data. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0186_reports_coverage_view
CREATE OR REPLACE VIEW answers.v_reports AS
WITH e AS (
  -- Each entry of an upload on file: its reading, the suite it is of, and what v_suites does with that suite (0128, 0143).
  SELECT h."documentId" AS document_id, h."listingId" AS listing_id, l."propertyId" AS property_id,
    (l."id" IS NOT NULL AND l."removedAt" IS NULL AND l."sameAsId" IS NULL AND l."offMarketAs" IS NULL) AS shown,
    (l."removedAt" IS NULL AND l."sameAsId" IS NULL AND l."offMarketAs" IS NOT NULL) AS gone,
    (l."removedAt" IS NOT NULL) AS taken_off,
    (l."removedAt" IS NULL AND l."sameAsId" IS NOT NULL) AS same_space
  FROM "listingHistory" h
  JOIN "businessDocuments" d ON d."id" = h."documentId" AND d."removedAt" IS NULL
  LEFT JOIN "listings" l ON l."id" = h."listingId"
), per_suite AS (
  SELECT document_id, listing_id, count(*) AS n FROM e WHERE shown GROUP BY document_id, listing_id
), reported AS (
  -- The buildings of the suites an upload on file shows.
  SELECT DISTINCT property_id FROM e WHERE shown AND property_id IS NOT NULL
), unreported AS (
  -- The buildings on file that are the building of none of those.
  SELECT p."id", coalesce(p."sourceDocumentId", p."importedFromDocumentId") AS file_id FROM "properties" p
  WHERE p."removedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM reported r WHERE r.property_id = p."id")
)
SELECT 'report'::text AS row_is, d."id" AS document_id, d."fileName" AS document_name, d."createdAt" AS uploaded_at,
  count(*)::int AS entries,
  (count(DISTINCT e.listing_id) FILTER (WHERE e.shown))::int AS suites,
  (SELECT count(*) FROM per_suite s WHERE s.document_id = d."id" AND s.n > 1)::int AS suites_listed_more_than_once,
  (count(DISTINCT e.property_id) FILTER (WHERE e.shown))::int AS buildings,
  (count(DISTINCT e.listing_id) FILTER (WHERE e.gone))::int AS left_out_leased_or_gone,
  (count(DISTINCT e.listing_id) FILTER (WHERE e.taken_off))::int AS left_out_taken_off,
  (count(DISTINCT e.listing_id) FILTER (WHERE e.same_space))::int AS left_out_same_space,
  NULL::int AS buildings_on_file, NULL::int AS buildings_with_no_file, NULL::int AS buildings_of_a_file_none_shown,
  d."reportDate" AS report_date, d."coverageTowns" AS coverage_towns, d."coverageTypes" AS coverage_types,
  d."coverageSfMin" AS coverage_sf_min, d."coverageSfMax" AS coverage_sf_max, d."coverageFrom"::text AS coverage_from
FROM e JOIN "businessDocuments" d ON d."id" = e.document_id
GROUP BY d."id", d."fileName", d."createdAt", d."reportDate", d."coverageTowns", d."coverageTypes", d."coverageSfMin", d."coverageSfMax", d."coverageFrom"
UNION ALL
SELECT 'no_report'::text, NULL::int, NULL::varchar, NULL::timestamptz,
  (SELECT count(*) FROM "listingHistory" h WHERE h."source" = 'chat' AND h."removedAt" IS NULL)::int,
  (SELECT count(*) FROM answers.v_suites v WHERE NOT EXISTS (SELECT 1 FROM e WHERE e.listing_id = v.suite_id))::int,
  NULL::int,
  (SELECT count(*) FROM unreported)::int,
  NULL::int, NULL::int, NULL::int,
  NULL::int,
  (SELECT count(*) FROM unreported WHERE file_id IS NULL)::int,
  (SELECT count(*) FROM unreported WHERE file_id IS NOT NULL)::int,
  NULL::date, NULL::text[], NULL::text[], NULL::int, NULL::int, NULL::text
UNION ALL
SELECT 'all'::text, NULL::int, NULL::varchar, NULL::timestamptz,
  (SELECT count(*) FROM e)::int,
  (SELECT count(*) FROM answers.v_suites)::int,
  (SELECT count(*) FROM per_suite WHERE n > 1)::int,
  (SELECT count(DISTINCT property_id) FROM answers.v_suites)::int,
  (SELECT count(*) FROM "listings" l WHERE l."removedAt" IS NULL AND l."sameAsId" IS NULL AND l."offMarketAs" IS NOT NULL)::int,
  (SELECT count(*) FROM "listings" l WHERE l."removedAt" IS NOT NULL)::int,
  (SELECT count(*) FROM "listings" l WHERE l."removedAt" IS NULL AND l."sameAsId" IS NOT NULL)::int,
  (SELECT count(*) FROM "properties" p WHERE p."removedAt" IS NULL)::int,
  NULL::int, NULL::int,
  NULL::date, NULL::text[], NULL::text[], NULL::int, NULL::int, NULL::text;
--> statement-breakpoint
ALTER VIEW answers.v_reports OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_reports TO cram_reader;
