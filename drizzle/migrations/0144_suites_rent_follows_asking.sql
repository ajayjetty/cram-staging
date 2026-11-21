-- THE RENT AS PRINTED FOLLOWS THE ASKING NOW (L96, measured 10-23 on a laptop copy of the RC gate's Flow 11 database, rc1023_x96):
-- after "the Kestrel space is now $2.95 NNN" (a listing check whose asking is written as a chat reading, the file's $3.12 kept on its
-- reading), v_suites suite 90 had rent_per_sf_month_min 2.95 beside rent_raw "3.12/SF/month, NNN", the file's words kept on the
-- listing; Claude read rent_raw and quoted $3.12 in Flow 11 steps 7 and 10. RC1: one value, read everywhere. rent_raw is now the
-- printed words while they are the asking on file, and the asking now (said from the listing's one typed rent and basis, marked so)
-- once he stated a newer one. The same SQL is the market listing contract's rentRaw (entities/follows.ts listingRentWordsNow), so
-- query_records reads what query_sql reads. Columns, rows, owner and grant as 0143 left them; nothing is moved or deleted (the
-- words stay on the listing and on the file's reading, rule 5). Safe to run twice.
-- DEPENDS ON 0143_suites_on_file. Run BEFORE the code (the sheet's line says it).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0144_suites_rent_follows_asking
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
  -- The rent as printed while it is the asking on file; once he stated a newer asking in chat (a chat reading after the newest
  -- file), and no file reading prints the asking now (its words beside the same four typed rents), the asking now, said from the
  -- listing's one typed rent and basis, marked as the asking now. The printed words stay on the listing and its file's reading.
  CASE
    WHEN l."rentRaw" IS NULL OR l."rentMonthMin" IS NULL OR (l."sourceAsOf" IS NOT NULL AND l."lastSeenAt" <= l."sourceAsOf")
      OR EXISTS (SELECT 1 FROM "listingHistory" h WHERE h."listingId" = l."id" AND h."source" = 'file' AND h."rentRaw" = l."rentRaw"
        AND h."rentMin" IS NOT DISTINCT FROM l."rentMin" AND h."rentMax" IS NOT DISTINCT FROM l."rentMax"
        AND h."rentMonthMin" IS NOT DISTINCT FROM l."rentMonthMin" AND h."rentMonthMax" IS NOT DISTINCT FROM l."rentMonthMax")
    THEN l."rentRaw"
    ELSE to_char(round(l."rentMonthMin"::numeric, 2), 'FM999999990.00')
      || CASE WHEN l."rentMonthMax" IS NOT NULL AND l."rentMonthMax" <> l."rentMonthMin" THEN ' to ' || to_char(round(l."rentMonthMax"::numeric, 2), 'FM999999990.00') ELSE '' END
      || '/SF/month' || coalesce(', ' || l."leaseBasis", '') || ' (the asking now; the file printed an earlier asking)'
  END AS rent_raw,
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
