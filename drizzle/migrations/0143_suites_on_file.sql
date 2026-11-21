-- A SUITE ONLY IN AN UPLOAD HE TOOK OFF IS NOT IN v_suites (L95, measured 10-23 on a laptop copy of the RC gate's Flow 6 database: the
-- one upload, peninsula-flex-availability-oct2026.csv, taken off the way the app takes a file off (deleteBusinessDocument, the
-- upload's removedAt): v_suites still had its 12 suites, while the ops that take listing ids (listingSearch.ts onFileWhere,
-- heldOnFile) accepted 0, so query_sql named suites the ranking, the survey and the deal's open op refuse). answers.v_suites now
-- keeps the ops' condition: a suite is in it when he stated it in chat, or an upload still on file read it. Its columns, owner and
-- grant are as 0128 left them; nothing is moved or deleted (the listings and their readings are kept, rule 5). Safe to run twice.
-- DEPENDS ON 0128_suite_sources_differ. Run BEFORE the code (the sheet's line says it).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0143_suites_on_file
-- The view's owner reads the readings, as it reads the listings (0097), behind the account wall.
GRANT SELECT ON "listingHistory" TO cram_answers;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_suites AS
SELECT
  l."id" AS suite_id,
  l."space" AS suite,
  l."floor" AS floor,
  l."propertyId" AS property_id,
  coalesce(p."externalRef", p."sourcePropertyId") AS property_ref,
  p."name" AS property_name,
  l."address" AS address,
  coalesce(l."town", p."city") AS town,
  coalesce(l."zip", p."postalCode") AS zip,
  l."spaceUse" AS space_use,
  l."spaceUseKinds" AS space_use_kinds,
  l."sfMin" AS size_sf_min,
  l."sfMax" AS size_sf_max,
  l."sfRaw" AS size_raw,
  l."rentMin" AS rent_min,
  l."rentMax" AS rent_max,
  l."rentQuoteUnit" AS rent_quote_unit,
  l."rentRaw" AS rent_raw,
  l."rentMonthMin" AS rent_per_sf_month_min,
  l."rentMonthMax" AS rent_per_sf_month_max,
  round((l."rentMonthMin" * l."sfMin")::numeric, 2) AS est_monthly_base_rent_min,
  round((l."rentMonthMax" * l."sfMax")::numeric, 2) AS est_monthly_base_rent_max,
  l."leaseBasis" AS lease_basis,
  l."leaseStructure" AS lease_structure,
  l."leaseType" AS lease_type,
  l."leaseTerm" AS lease_term,
  l."availability" AS availability,
  l."availableBy" AS available_by,
  l."availablePrecision" AS available_precision,
  l."parkingSpaces" AS parking_spaces,
  l."clearHeightFt" AS clear_height_ft,
  l."dockDoors" AS dock_doors,
  coalesce(l."buildingSf", p."buildingSf") AS building_sf,
  coalesce(l."yearBuilt", p."yearBuilt") AS year_built,
  l."contactId" AS contact_id,
  l."contact" AS contact_name,
  c."company" AS contact_company,
  l."leasingCompany" AS leasing_company,
  l."contactEmail" AS contact_email,
  l."contactPhone" AS contact_phone,
  l."lastDocumentId" AS document_id,
  l."lastFileName" AS document_name,
  l."sourcePage" AS source_page,
  l."extras" AS extras,
  p."extras" AS property_extras,
  l."setAsideAt" AS set_aside_at,
  l."notInFileId" AS not_in_file_id,
  l."firstSeenAt" AS first_seen_at,
  l."lastSeenAt" AS last_seen_at,
  coalesce(l."powerAmps", p."powerAmps") AS power_amps,
  CASE WHEN l."powerAmps" IS NOT NULL THEN 'suite' WHEN p."powerAmps" IS NOT NULL THEN 'building' END AS power_of,
  'amps'::text AS power_unit,
  l."sourcesDiffer" AS sources_differ,
  l."mayBeSameAs" AS may_be_same_as
FROM "listings" l
LEFT JOIN "properties" p ON p."id" = l."propertyId"
LEFT JOIN "customers" c ON c."id" = l."contactId"
WHERE l."removedAt" IS NULL AND l."sameAsId" IS NULL AND l."offMarketAs" IS NULL
  -- On file as the ops take it (listingSearch.ts heldOnFile): a reading he stated in chat, or a reading of an upload still on file.
  -- One array of the account's readings per query (the account wall scopes the readings), as the ops read it (#72).
  AND l."id" = ANY(ARRAY(
    SELECT h."listingId" FROM "listingHistory" h LEFT JOIN "businessDocuments" d ON d."id" = h."documentId"
    WHERE (h."source" = 'chat' AND h."removedAt" IS NULL) OR (d."id" IS NOT NULL AND d."removedAt" IS NULL)
  ));
