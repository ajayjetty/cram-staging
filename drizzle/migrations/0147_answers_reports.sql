-- WHAT EACH REPORT GAVE, AND WHAT THE ANSWERS LEAVE OUT, AS COUNTS FROM THE RECORDS (the owner's live question 10-23 on 36, "How many
-- listings and buildings do I have from each report?": the answer counted v_suites by document_name and added "Leased and duplicate
-- spaces aren't counted.", a sentence no query result held: it came from the sheet's line for v_suites, which names what the view leaves
-- out (a suite marked the same space, taken off, leased or no longer available) and no count of it; on 36 the view left out none of
-- those, and the file with the repeats, 05, was counted with them). answers.v_reports states it as figures:
--   one row per upload on file (row_is 'report'): its entries (each one a reading of a suite), the suites of those entries v_suites
--   shows, the shown suites it lists more than once, their buildings, and the suites of its entries v_suites leaves out, each count by
--   why: leased or no longer available, taken off, marked the same space as another;
--   one row for what comes from no upload (row_is 'no_report'): the suites v_suites shows that no upload on file lists (stated in
--   chat), and the buildings on file that are the building of no suite an upload shows, typed by where they come from: no file named
--   on the building (added in chat or by hand), or a file named on it none of whose suites is shown now (the live answer's 368 of 371
--   on 36: the 3 others are buildings added with no file);
--   one row for the whole account (row_is 'all'): its uploads' entries and suites listed more than once, the suites and buildings
--   v_suites shows, every suite it leaves out by why, and every building on file.
-- Read through the account wall as v_suites is (its owner cram_answers reads the readings, listings, buildings and uploads, 0097,
-- 0143).
-- DEPENDS ON 0145. Additive: one new view, its owner and one grant; no table changed, no data. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0147_answers_reports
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
  NULL::int AS buildings_on_file, NULL::int AS buildings_with_no_file, NULL::int AS buildings_of_a_file_none_shown
FROM e JOIN "businessDocuments" d ON d."id" = e.document_id
GROUP BY d."id", d."fileName", d."createdAt"
UNION ALL
SELECT 'no_report'::text, NULL::int, NULL::varchar, NULL::timestamptz,
  (SELECT count(*) FROM "listingHistory" h WHERE h."source" = 'chat' AND h."removedAt" IS NULL)::int,
  (SELECT count(*) FROM answers.v_suites v WHERE NOT EXISTS (SELECT 1 FROM e WHERE e.listing_id = v.suite_id))::int,
  NULL::int,
  (SELECT count(*) FROM unreported)::int,
  NULL::int, NULL::int, NULL::int,
  NULL::int,
  (SELECT count(*) FROM unreported WHERE file_id IS NULL)::int,
  (SELECT count(*) FROM unreported WHERE file_id IS NOT NULL)::int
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
  NULL::int, NULL::int;
--> statement-breakpoint
ALTER VIEW answers.v_reports OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_reports TO cram_reader;
