-- THE SIZE AND THE DAY IT IS FREE FOLLOW WHAT HE STATED, AND THE RENT FOLLOWS HIS ASKING OVER A NEWER FILE (L97 and L96, measured
-- 10-23 on laptop copies of the RC gate's Flow 11 database): after "210B is 3,100 SF now" and "available December 1" (change_record
-- market_listing update, a chat reading of sfMin/sfMax and availableBy), v_suites suite 90 had size_sf_min 3100 beside size_raw
-- "2,950 SF", available_by 2026-12-01 beside availability "Jan 2027" and available_precision "month" (the deal status said "available
-- in Dec 2026, which may be after" his client's Dec 1). And after a newer upload (uploadV2 writes every file newer-wins) printed $3.30,
-- his $2.95 kept, rent_raw said "3.30/SF/month, NNN" beside rent_per_sf_month_min 2.95: 0144 kept the words when no reading came after
-- the newest file. RC1: one value, read everywhere. size_raw, rent_raw and availability are the words while a reading prints them
-- beside the value now, or while no value he stated in chat is the value now; else the value now from the typed columns (the size and
-- the rent marked so; the day said as a day, as a client page prints it). available_precision is none for a day he stated in chat.
-- The same text is the market listing contract's follows (entities/follows.ts listingWordsSql). Columns, rows, owner and grant as 0144
-- left them; nothing is moved or deleted (the words stay on the listing and on each reading, rule 5). Safe to run twice.
-- DEPENDS ON 0144_suites_rent_follows_asking. Run BEFORE the code (the sheet's lines say it).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0145_suites_words_follow_his_values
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
