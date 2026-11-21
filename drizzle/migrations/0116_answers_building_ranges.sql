-- A BUILDING'S RANGES IN THE VIEW, NEVER WORKED OUT BY HAND (L43, the owner's engineer 10-22: an answer gave 2466 Foundry Road
-- "$2.40 to $6.44" from suite rows of several Industrial Road buildings grouped wrongly; the views hold the derived math in one place):
-- answers.v_properties gains, per building, from its available suites (listings of the building not taken off, not marked the same
-- space as another, not set aside): suites_available, rent_per_sf_month_min and _max (each suite's low, else its high, and its high,
-- else its low), size_sf_min and size_sf_max. Every column 0097 and 0111 made stays, in its order, the new ones after them;
-- CREATE OR REPLACE VIEW keeps the owner cram_answers and every grant; the tables' row policies still bind the owner.
-- DEPENDS ON 0097_answers_by_sql and 0111_answers_power: run both first. Changes the one view only; no table, no data. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0116_answers_building_ranges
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
