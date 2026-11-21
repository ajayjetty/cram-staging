-- A SUITE'S BUILDING FACTS REACH THE ANSWERS (the desk's F7/03 and F7/09, 10-22: v_suites read year_built and the building's id from
-- the suite's own columns only, so "the building's ID wasn't saved" and "year built not stated" were said while 1994, 2002 and 2019
-- and the report's property IDs were stored on the buildings). answers.v_suites now takes each building fact the suite does not
-- state from its building: property_ref (the id in a system it was imported from, else the report's own property ID,
-- properties."sourcePropertyId"), town, zip, building_sf and year_built (the suite's own value first, then its building's). Every
-- other column is as 0111 left it, in its order. answers.v_properties' property_ref takes the report's own property ID the same way.
--   v_suites is dropped and made again (a coalesce of the suite's and the building's ZIP changes the column's declared length, which
--   CREATE OR REPLACE refuses); its owner cram_answers and its grant to cram_reader are set again here, as 0097 set them.
--   Nothing depends on the view; no table and no data change.
-- DEPENDS ON 0097, 0110, 0111 and 0116: run them first. Safe to run twice (one transaction: the view is never missing for a read).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0124_answers_building_facts
DROP VIEW IF EXISTS answers.v_suites;
--> statement-breakpoint
CREATE VIEW answers.v_suites AS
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
  'amps'::text AS power_unit
FROM "listings" l
LEFT JOIN "properties" p ON p."id" = l."propertyId"
LEFT JOIN "customers" c ON c."id" = l."contactId"
WHERE l."removedAt" IS NULL AND l."sameAsId" IS NULL;
--> statement-breakpoint
ALTER VIEW answers.v_suites OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_suites TO cram_reader;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_properties AS
SELECT
  p."id" AS property_id,
  coalesce(p."externalRef", p."sourcePropertyId") AS property_ref,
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
  'amps'::text AS power_unit,
  a.suites_available,
  a.rent_per_sf_month_min,
  a.rent_per_sf_month_max,
  a.size_sf_min,
  a.size_sf_max
FROM "properties" p
LEFT JOIN LATERAL (
  SELECT count(*)::int AS suites_available,
         min(coalesce(s."rentMonthMin", s."rentMonthMax")) AS rent_per_sf_month_min,
         max(coalesce(s."rentMonthMax", s."rentMonthMin")) AS rent_per_sf_month_max,
         min(coalesce(s."sfMin", s."sfMax")) AS size_sf_min,
         max(coalesce(s."sfMax", s."sfMin")) AS size_sf_max
  FROM "listings" s
  WHERE s."propertyId" = p."id" AND s."removedAt" IS NULL AND s."sameAsId" IS NULL AND s."setAsideAt" IS NULL
) a ON true
LEFT JOIN "customers" c ON c."id" = p."leasingContactId"
LEFT JOIN "businessDocuments" d ON d."id" = p."sourceDocumentId"
WHERE p."removedAt" IS NULL;
