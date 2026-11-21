-- A SUITE THAT IS NO LONGER AVAILABLE, ON THE SUITE ITSELF (the owner's Flow 9, L52, 10-22: "282 Industrial suite 100C was just leased"
-- was kept as a broker's answer only; the suite still showed available in searches and shortlists, and the open deal on it was not
-- flagged). Typed columns, written by one writer (spaceGone.ts) from the listing broker's answer "no" and from the listing's own op:
--   listings."offMarketAs" (leased | not_available), "offMarketOn" (the day), "offMarketCheckId" (the answer that said it);
--   searchRankingRows."goneAs", "goneOn": a shortlist row whose space is gone, the row kept as it was shown;
--   deals."spaceGoneAs", "spaceGoneOn", "spaceGoneListingId": the flag on an open deal whose space is gone (the deal is not moved).
-- answers.v_suites leaves out a suite that is no longer available (it is in his listings, marked, for query_records with includeClosed);
-- answers.v_properties' available counts and ranges leave it out too. Columns, owners and grants as 0124 left them.
-- DEPENDS ON 0124_answers_building_facts. Additive: empty columns, the two views' conditions; nothing moved or deleted. Safe to run
-- twice. Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0127_listing_off_market
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "offMarketAs" varchar(16);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "offMarketOn" date;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "offMarketCheckId" integer;
--> statement-breakpoint
ALTER TABLE "searchRankingRows" ADD COLUMN IF NOT EXISTS "goneAs" varchar(16);
--> statement-breakpoint
ALTER TABLE "searchRankingRows" ADD COLUMN IF NOT EXISTS "goneOn" date;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceGoneAs" varchar(16);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceGoneOn" date;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceGoneListingId" integer;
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
  'amps'::text AS power_unit
FROM "listings" l
LEFT JOIN "properties" p ON p."id" = l."propertyId"
LEFT JOIN "customers" c ON c."id" = l."contactId"
WHERE l."removedAt" IS NULL AND l."sameAsId" IS NULL AND l."offMarketAs" IS NULL;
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
  WHERE s."propertyId" = p."id" AND s."removedAt" IS NULL AND s."sameAsId" IS NULL AND s."setAsideAt" IS NULL AND s."offMarketAs" IS NULL
) a ON true
LEFT JOIN "customers" c ON c."id" = p."leasingContactId"
LEFT JOIN "businessDocuments" d ON d."id" = p."sourceDocumentId"
WHERE p."removedAt" IS NULL;
