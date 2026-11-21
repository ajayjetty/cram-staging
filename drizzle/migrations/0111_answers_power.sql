-- THE TYPED POWER IN THE ANSWERS' VIEWS (#93, the desk's go 10-22): v_suites gains power_amps, the suite's electrical service in amps,
-- else its building's (coalesce of listings."powerAmps" and properties."powerAmps", migration 0110), power_of (suite or building:
-- whose figure it is) and power_unit ('amps'); v_properties gains power_amps and power_unit. Every column 0097 made stays, in its
-- order, the new ones after them (CREATE OR REPLACE VIEW keeps the views' owner cram_answers and every grant as 0097 left
-- them). The tables' own row policies still bind the views' owner, so a view shows only the business the read is scoped to.
-- DEPENDS ON 0097_answers_by_sql and 0110_power_amps_typed: run both first. Changes the two views only; no table, no data.
-- Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0111_answers_power
CREATE OR REPLACE VIEW answers.v_suites AS
SELECT
  l."id" AS suite_id,
  l."space" AS suite,
  l."floor" AS floor,
  l."propertyId" AS property_id,
  p."externalRef" AS property_ref,
  p."name" AS property_name,
  l."address" AS address,
  l."town" AS town,
  l."zip" AS zip,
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
  l."buildingSf" AS building_sf,
  l."yearBuilt" AS year_built,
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
  'amps'::text AS power_unit
FROM "listings" l
LEFT JOIN "properties" p ON p."id" = l."propertyId"
LEFT JOIN "customers" c ON c."id" = l."contactId"
WHERE l."removedAt" IS NULL AND l."sameAsId" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_properties AS
SELECT
  p."id" AS property_id,
  p."externalRef" AS property_ref,
  p."name" AS name,
  p."address" AS address,
  p."addressRaw" AS address_raw,
  p."city" AS town,
  p."state" AS state,
  p."postalCode" AS zip,
  p."propertyType" AS property_type,
  p."buildingSf" AS building_sf,
  p."buildingSfRaw" AS building_sf_raw,
  p."lotSf" AS lot_sf,
  p."yearBuilt" AS year_built,
  p."yearBuiltRaw" AS year_built_raw,
  p."unitCount" AS unit_count,
  p."dockHighDoors" AS dock_high_doors,
  p."askingPrice" AS asking_price,
  p."grossRentYear" AS gross_rent_year,
  p."tenantCount" AS tenant_count,
  p."managed" AS managed,
  (SELECT count(*) FROM "listings" s WHERE s."propertyId" = p."id" AND s."removedAt" IS NULL AND s."sameAsId" IS NULL) AS suites_on_file,
  p."leasingContactId" AS leasing_contact_id,
  c."name" AS leasing_contact_name,
  c."company" AS leasing_contact_company,
  c."email" AS leasing_contact_email,
  c."phone" AS leasing_contact_phone,
  p."sourceDocumentId" AS document_id,
  d."fileName" AS document_name,
  p."sourcePage" AS source_page,
  p."extras" AS extras,
  p."createdAt" AS created_at,
  p."updatedAt" AS updated_at,
  p."powerAmps" AS power_amps,
  'amps'::text AS power_unit
FROM "properties" p
LEFT JOIN "customers" c ON c."id" = p."leasingContactId"
LEFT JOIN "businessDocuments" d ON d."id" = p."sourceDocumentId"
WHERE p."removedAt" IS NULL;
