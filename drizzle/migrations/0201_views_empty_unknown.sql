-- EMPTY MEANS UNKNOWN IN THE ANSWERS VIEWS (BUILD-1031 rule 4, the owner 10-30: a field with no value is unknown, never filled from
-- another field, never guessed). Three views keep every column, in the same order and type; only these values change:
--  - v_properties: its suites' rent and size range is the least of their least and the most of their most; a suite that states one end
--    no longer stands in for the other (was min(coalesce(rentMonthMin, rentMonthMax)) and the like, 0127).
--  - v_suites: power_amps is the suite's own; a suite that states none is null, never its building's (power_of: 'suite' or null). The
--    building's own service stays on v_properties.
--  - v_contact_roles: a person tied to a company with no role said has a null role, never the word 'of_company'.
-- Nothing stored changes: views only. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0201_views_empty_unknown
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
         min(s."rentMonthMin") AS rent_per_sf_month_min,
         max(s."rentMonthMax") AS rent_per_sf_month_max,
         min(s."sfMin") AS size_sf_min,
         max(s."sfMax") AS size_sf_max
  FROM "listings" s
  WHERE s."propertyId" = p."id" AND s."removedAt" IS NULL AND s."sameAsId" IS NULL AND s."setAsideAt" IS NULL AND s."offMarketAs" IS NULL
) a ON true
LEFT JOIN "customers" c ON c."id" = p."leasingContactId"
LEFT JOIN "businessDocuments" d ON d."id" = p."sourceDocumentId"
WHERE p."removedAt" IS NULL;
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
  CASE
    WHEN l."sfRaw" is null or not (l."sfMin" is not null or l."sfMax" is not null)
      or not exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."propertyKey" = l."propertyKey" and h."listingId" = l."id" and h."source" = 'chat' and h."removedAt" is null)
      or exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."listingId" = l."id" and h."sfRaw" = l."sfRaw" and h."sfMin" is not distinct from l."sfMin" and h."sfMax" is not distinct from l."sfMax")
      or not exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."propertyKey" = l."propertyKey" and h."listingId" = l."id" and h."source" = 'chat' and h."removedAt" is null and (h."sfMin" is not null or h."sfMax" is not null) and (h."sfMin" is null or h."sfMin" = l."sfMin") and (h."sfMax" is null or h."sfMax" = l."sfMax")
        and not exists (select 1 from "listingHistory" h2 where h2."businessId" = l."businessId" and h2."listingId" = l."id" and h2."source" = 'chat' and h2."removedAt" is null and h2."sfRaw" = l."sfRaw" and h2."observedAt" >= h."observedAt"))
    THEN l."sfRaw"
    ELSE to_char(coalesce(l."sfMin", l."sfMax"), 'FM999,999,999,990') || CASE WHEN coalesce(l."sfMax", l."sfMin") <> coalesce(l."sfMin", l."sfMax") THEN ' to ' || to_char(coalesce(l."sfMax", l."sfMin"), 'FM999,999,999,990') ELSE '' END || ' SF (the size now; the file printed another size)'
  END AS size_raw,
  l."rentMin" AS rent_min,
  l."rentMax" AS rent_max,
  l."rentQuoteUnit" AS rent_quote_unit,
  -- The rent, the size and the day it is free as printed while they say the value now (follows.ts listingWordsSql, the same
  -- text as the market listing contract's follows): once a value he stated in chat is the value and no reading prints its words
  -- beside it, the value now, said from the listing's typed columns. The words stay on the listing and on each reading.
  CASE
    WHEN l."rentMonthMin" is null or l."rentRaw" is null or not (l."rentMin" is not null or l."rentMax" is not null or l."rentMonthMin" is not null or l."rentMonthMax" is not null)
      or not exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."propertyKey" = l."propertyKey" and h."listingId" = l."id" and h."source" = 'chat' and h."removedAt" is null)
      or exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."listingId" = l."id" and h."rentRaw" = l."rentRaw" and h."rentMin" is not distinct from l."rentMin" and h."rentMax" is not distinct from l."rentMax" and h."rentMonthMin" is not distinct from l."rentMonthMin" and h."rentMonthMax" is not distinct from l."rentMonthMax")
      or not exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."propertyKey" = l."propertyKey" and h."listingId" = l."id" and h."source" = 'chat' and h."removedAt" is null and (h."rentMin" is not null or h."rentMax" is not null or h."rentMonthMin" is not null or h."rentMonthMax" is not null) and (h."rentMin" is null or h."rentMin" = l."rentMin") and (h."rentMax" is null or h."rentMax" = l."rentMax") and (h."rentMonthMin" is null or h."rentMonthMin" = l."rentMonthMin") and (h."rentMonthMax" is null or h."rentMonthMax" = l."rentMonthMax")
        and not exists (select 1 from "listingHistory" h2 where h2."businessId" = l."businessId" and h2."listingId" = l."id" and h2."source" = 'chat' and h2."removedAt" is null and h2."rentRaw" = l."rentRaw" and h2."observedAt" >= h."observedAt"))
    THEN l."rentRaw"
    ELSE to_char(round(l."rentMonthMin"::numeric, 2), 'FM999999990.00')
      || CASE WHEN l."rentMonthMax" is not null and l."rentMonthMax" <> l."rentMonthMin" THEN ' to ' || to_char(round(l."rentMonthMax"::numeric, 2), 'FM999999990.00') ELSE '' END
      || '/SF/month' || coalesce(', ' || l."leaseBasis", '') || ' (the asking now; the file printed another asking)'
  END AS rent_raw,
  l."rentMonthMin" AS rent_per_sf_month_min,
  l."rentMonthMax" AS rent_per_sf_month_max,
  round((l."rentMonthMin" * l."sfMin")::numeric, 2) AS est_monthly_base_rent_min,
  round((l."rentMonthMax" * l."sfMax")::numeric, 2) AS est_monthly_base_rent_max,
  l."leaseBasis" AS lease_basis,
  l."leaseStructure" AS lease_structure,
  l."leaseType" AS lease_type,
  l."leaseTerm" AS lease_term,
  CASE
    WHEN l."availability" is null or not (l."availableBy" is not null)
      or not exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."propertyKey" = l."propertyKey" and h."listingId" = l."id" and h."source" = 'chat' and h."removedAt" is null)
      or exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."listingId" = l."id" and h."availability" = l."availability" and h."availableBy" is not distinct from l."availableBy")
      or not exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."propertyKey" = l."propertyKey" and h."listingId" = l."id" and h."source" = 'chat' and h."removedAt" is null and (h."availableBy" is not null) and (h."availableBy" is null or h."availableBy" = l."availableBy")
        and not exists (select 1 from "listingHistory" h2 where h2."businessId" = l."businessId" and h2."listingId" = l."id" and h2."source" = 'chat' and h2."removedAt" is null and h2."availability" = l."availability" and h2."observedAt" >= h."observedAt"))
    THEN l."availability"
    ELSE to_char(l."availableBy", 'FMMon FMDD, YYYY')
  END AS availability,
  l."availableBy" AS available_by,
  (CASE
    WHEN l."availablePrecision" is null or l."availableBy" is null
      or not exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."propertyKey" = l."propertyKey" and h."listingId" = l."id" and h."source" = 'chat' and h."removedAt" is null)
      or exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."listingId" = l."id" and h."availableBy" = l."availableBy" and h."availablePrecision" = l."availablePrecision")
      or not exists (select 1 from "listingHistory" h where h."businessId" = l."businessId" and h."propertyKey" = l."propertyKey" and h."listingId" = l."id" and h."source" = 'chat' and h."removedAt" is null and h."availableBy" = l."availableBy")
    THEN l."availablePrecision"
  END)::varchar(8) AS available_precision,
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
  l."powerAmps" AS power_amps,
  CASE WHEN l."powerAmps" IS NOT NULL THEN 'suite' END AS power_of,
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
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_contact_roles AS
SELECT c."id" AS contact_id, c."name" AS contact_name,
  CASE WHEN p."forContactId" IS NULL THEN p."role" ELSE 'contact' END::text AS role,
  CASE WHEN p."forContactId" IS NULL THEN NULL ELSE p."role" END::text AS for_role,
  p."forContactId" AS for_contact_id, f."name" AS for_contact_name,
  'deal'::text AS on_kind, d."id" AS on_id, d."title"::text AS on_label,
  p."isPrimary" AS is_primary, d."kind"::text AS deal_kind, d."stage"::text AS deal_stage, d."archivedAt" IS NOT NULL AS deal_archived,
  NULL::text AS tenancy_status, NULL::timestamptz AS started_at, NULL::timestamptz AS ended_at
FROM "dealParties" p
JOIN "deals" d ON d."id" = p."dealId" AND d."businessId" = p."businessId" AND d."deletedAt" IS NULL
JOIN "customers" c ON c."id" = p."contactId" AND c."businessId" = p."businessId"
LEFT JOIN "customers" f ON f."id" = p."forContactId" AND f."businessId" = p."businessId"
WHERE p."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL
UNION ALL
SELECT c."id", c."name", 'owner'::text, NULL::text, NULL::int, NULL::varchar(255),
  'building'::text, b."id", b."address"::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, NULL::text,
  o."startedAt", NULL::timestamptz
FROM "properties" b
JOIN "customers" c ON c."id" = b."ownerContactId" AND c."businessId" = b."businessId"
LEFT JOIN "propertyOwners" o ON o."propertyId" = b."id" AND o."contactId" = b."ownerContactId" AND o."endedAt" IS NULL
WHERE b."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL
UNION ALL
SELECT c."id", c."name", 'past_owner'::text, NULL::text, NULL::int, NULL::varchar(255),
  'building'::text, b."id", b."address"::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, NULL::text,
  o."startedAt", o."endedAt"
FROM "propertyOwners" o
JOIN "properties" b ON b."id" = o."propertyId" AND b."businessId" = o."businessId"
JOIN "customers" c ON c."id" = o."contactId" AND c."businessId" = o."businessId"
WHERE o."endedAt" IS NOT NULL AND b."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL
UNION ALL
SELECT c."id", c."name", 'tenant'::text, NULL::text, NULL::int, NULL::varchar(255),
  'tenancy'::text, t."id", (b."address" || coalesce(', ' || t."unit", ''))::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, t."status"::text,
  t."leaseStartOn"::timestamptz, t."leaseEndOn"::timestamptz
FROM "tenancies" t
JOIN "customers" c ON c."id" = t."customerId" AND c."businessId" = t."businessId"
LEFT JOIN "properties" b ON b."id" = t."propertyId"
WHERE c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL
UNION ALL
SELECT c."id", c."name", nullif(btrim(x."role"), '')::text, NULL::text, NULL::int, NULL::varchar(255),
  'company'::text, k."id", k."name"::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, NULL::text,
  x."createdAt", NULL::timestamptz
FROM "contactTies" x
JOIN "customers" c ON c."id" = x."customerId" AND c."businessId" = x."businessId"
JOIN "customers" k ON k."id" = x."tiedContactId" AND k."businessId" = x."businessId"
WHERE x."ofCompany" = false AND x."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL AND k."deletedAt" IS NULL AND k."mergedIntoId" IS NULL;
