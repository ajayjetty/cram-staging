-- ONE SUITE LISTED SEVERAL TIMES IN ONE FILE IS ONE SUITE (the owner's live test 10-22, L67: 05_MultiSource_Duplicate_Conflicts.pdf stored
-- 950 El Paseo Real suites 200A and 210B three times each, 36 spaces for 32). The save groups a file's entries by building and suite
-- (address and ZIP, suite, floor: typed), keeps the first entry's listing, marks the others the same space as it (sameAsId, 0083) and
-- puts every entry's reading on the one kept. Where the entries disagree, listings."sourcesDiffer" names the typed fields that differ
-- (sfMin, rentMonthMin, leaseBasis, ...) and "sourcesDifferDocId" the file; answers.v_suites gains sources_differ at its end (its
-- other columns, owner and grant as 0127 left them). A space with no suite label is its building only (never matched by its size): when
-- the save cannot tell which space on file it is, it is kept as its own listing and "mayBeSameAs" names the listings it may be.
-- DEPENDS ON 0127_listing_off_market. Additive: two empty columns and one view column; nothing moved or deleted. Safe to run twice.
-- Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0128_suite_sources_differ
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sourcesDiffer" text[];
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sourcesDifferDocId" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "mayBeSameAs" integer[];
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
WHERE l."removedAt" IS NULL AND l."sameAsId" IS NULL AND l."offMarketAs" IS NULL;
