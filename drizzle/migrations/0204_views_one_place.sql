-- ONE FACT, ONE PLACE, IN THE VIEWS OF THE SPACES, BUILDINGS AND REPORTS (build-1031, the desk's ruling 10-30 on the views held for it;
-- Rule 4, empty means unknown). A view column reads its fact from the one record that owns it, never the first of two:
--   v_suites town, zip, building_sf, year_built: the space's building (each space is on the building at its own address, 0197);
--   v_suites size_raw: the space's own words, or its sizes now said as stated (an end not on file is said as one end, never the other);
--   v_suites and v_properties property_ref: the building's own report property ID (sourcePropertyId);
--   v_reports file_id: the building's source file (sourceDocumentId). On the copies of 35 and 36 every building's two file ids agree.
-- Written by a one-off reading each view's SQL at 0203 and changing only those columns: same names, same order, same types. The
-- generated views over them (0202) are unchanged. Safe to run twice. Run AFTER 0203, BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0204_views_one_place
CREATE OR REPLACE VIEW answers_hand.v_suites AS
SELECT l.id AS suite_id,
    l.space AS suite,
    l.floor,
    l."propertyId" AS property_id,
    p."sourcePropertyId" AS property_ref,
    p.name AS property_name,
    l.address,
    p.city AS town,
    (p."postalCode")::character varying AS zip,
    l."spaceUse" AS space_use,
    l."spaceUseKinds" AS space_use_kinds,
    l."sfMin" AS size_sf_min,
    l."sfMax" AS size_sf_max,
        CASE
            WHEN ((l."sfRaw" IS NULL) OR (NOT ((l."sfMin" IS NOT NULL) OR (l."sfMax" IS NOT NULL))) OR (NOT (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND ((h."propertyKey")::text = (l."propertyKey")::text) AND (h."listingId" = l.id) AND ((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL))))) OR (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND (h."listingId" = l.id) AND (h."sfRaw" = l."sfRaw") AND (NOT (h."sfMin" IS DISTINCT FROM (l."sfMin")::double precision)) AND (NOT (h."sfMax" IS DISTINCT FROM (l."sfMax")::double precision))))) OR (NOT (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND ((h."propertyKey")::text = (l."propertyKey")::text) AND (h."listingId" = l.id) AND ((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL) AND ((h."sfMin" IS NOT NULL) OR (h."sfMax" IS NOT NULL)) AND ((h."sfMin" IS NULL) OR (h."sfMin" = (l."sfMin")::double precision)) AND ((h."sfMax" IS NULL) OR (h."sfMax" = (l."sfMax")::double precision)) AND (NOT (EXISTS ( SELECT 1
                       FROM "listingHistory" h2
                      WHERE ((h2."businessId" = l."businessId") AND (h2."listingId" = l.id) AND ((h2.source)::text = 'chat'::text) AND (h2."removedAt" IS NULL) AND (h2."sfRaw" = l."sfRaw") AND (h2."observedAt" >= h."observedAt")))))))))) THEN l."sfRaw"
            ELSE ((CASE
                WHEN (l."sfMin" IS NULL) THEN ('up to '::text || to_char(l."sfMax", 'FM999,999,999,990'::text))
                WHEN (l."sfMax" IS NULL) THEN ('from '::text || to_char(l."sfMin", 'FM999,999,999,990'::text))
                WHEN (l."sfMax" <> l."sfMin") THEN ((to_char(l."sfMin", 'FM999,999,999,990'::text) || ' to '::text) || to_char(l."sfMax", 'FM999,999,999,990'::text))
                ELSE to_char(l."sfMin", 'FM999,999,999,990'::text)
            END || ' SF (the size now; the file printed another size)'::text))
        END AS size_raw,
    l."rentMin" AS rent_min,
    l."rentMax" AS rent_max,
    l."rentQuoteUnit" AS rent_quote_unit,
        CASE
            WHEN ((l."rentMonthMin" IS NULL) OR (l."rentRaw" IS NULL) OR (NOT ((l."rentMin" IS NOT NULL) OR (l."rentMax" IS NOT NULL) OR (l."rentMonthMin" IS NOT NULL) OR (l."rentMonthMax" IS NOT NULL))) OR (NOT (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND ((h."propertyKey")::text = (l."propertyKey")::text) AND (h."listingId" = l.id) AND ((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL))))) OR (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND (h."listingId" = l.id) AND (h."rentRaw" = l."rentRaw") AND (NOT (h."rentMin" IS DISTINCT FROM l."rentMin")) AND (NOT (h."rentMax" IS DISTINCT FROM l."rentMax")) AND (NOT (h."rentMonthMin" IS DISTINCT FROM l."rentMonthMin")) AND (NOT (h."rentMonthMax" IS DISTINCT FROM l."rentMonthMax"))))) OR (NOT (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND ((h."propertyKey")::text = (l."propertyKey")::text) AND (h."listingId" = l.id) AND ((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL) AND ((h."rentMin" IS NOT NULL) OR (h."rentMax" IS NOT NULL) OR (h."rentMonthMin" IS NOT NULL) OR (h."rentMonthMax" IS NOT NULL)) AND ((h."rentMin" IS NULL) OR (h."rentMin" = l."rentMin")) AND ((h."rentMax" IS NULL) OR (h."rentMax" = l."rentMax")) AND ((h."rentMonthMin" IS NULL) OR (h."rentMonthMin" = l."rentMonthMin")) AND ((h."rentMonthMax" IS NULL) OR (h."rentMonthMax" = l."rentMonthMax")) AND (NOT (EXISTS ( SELECT 1
                       FROM "listingHistory" h2
                      WHERE ((h2."businessId" = l."businessId") AND (h2."listingId" = l.id) AND ((h2.source)::text = 'chat'::text) AND (h2."removedAt" IS NULL) AND (h2."rentRaw" = l."rentRaw") AND (h2."observedAt" >= h."observedAt")))))))))) THEN l."rentRaw"
            ELSE ((((to_char(round((l."rentMonthMin")::numeric, 2), 'FM999999990.00'::text) ||
            CASE
                WHEN ((l."rentMonthMax" IS NOT NULL) AND (l."rentMonthMax" <> l."rentMonthMin")) THEN (' to '::text || to_char(round((l."rentMonthMax")::numeric, 2), 'FM999999990.00'::text))
                ELSE ''::text
            END) || '/SF/month'::text) || COALESCE((', '::text || (l."leaseBasis")::text), ''::text)) || ' (the asking now; the file printed another asking)'::text)
        END AS rent_raw,
    l."rentMonthMin" AS rent_per_sf_month_min,
    l."rentMonthMax" AS rent_per_sf_month_max,
    round(((l."rentMonthMin" * (l."sfMin")::double precision))::numeric, 2) AS est_monthly_base_rent_min,
    round(((l."rentMonthMax" * (l."sfMax")::double precision))::numeric, 2) AS est_monthly_base_rent_max,
    l."leaseBasis" AS lease_basis,
    l."leaseStructure" AS lease_structure,
    l."leaseType" AS lease_type,
    l."leaseTerm" AS lease_term,
        CASE
            WHEN ((l.availability IS NULL) OR (NOT (l."availableBy" IS NOT NULL)) OR (NOT (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND ((h."propertyKey")::text = (l."propertyKey")::text) AND (h."listingId" = l.id) AND ((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL))))) OR (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND (h."listingId" = l.id) AND (h.availability = l.availability) AND (NOT (h."availableBy" IS DISTINCT FROM l."availableBy"))))) OR (NOT (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND ((h."propertyKey")::text = (l."propertyKey")::text) AND (h."listingId" = l.id) AND ((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL) AND (h."availableBy" IS NOT NULL) AND ((h."availableBy" IS NULL) OR (h."availableBy" = l."availableBy")) AND (NOT (EXISTS ( SELECT 1
                       FROM "listingHistory" h2
                      WHERE ((h2."businessId" = l."businessId") AND (h2."listingId" = l.id) AND ((h2.source)::text = 'chat'::text) AND (h2."removedAt" IS NULL) AND (h2.availability = l.availability) AND (h2."observedAt" >= h."observedAt")))))))))) THEN l.availability
            ELSE to_char((l."availableBy")::timestamp with time zone, 'FMMon FMDD, YYYY'::text)
        END AS availability,
    l."availableBy" AS available_by,
    (
        CASE
            WHEN ((l."availablePrecision" IS NULL) OR (l."availableBy" IS NULL) OR (NOT (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND ((h."propertyKey")::text = (l."propertyKey")::text) AND (h."listingId" = l.id) AND ((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL))))) OR (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND (h."listingId" = l.id) AND (h."availableBy" = l."availableBy") AND ((h."availablePrecision")::text = (l."availablePrecision")::text)))) OR (NOT (EXISTS ( SELECT 1
               FROM "listingHistory" h
              WHERE ((h."businessId" = l."businessId") AND ((h."propertyKey")::text = (l."propertyKey")::text) AND (h."listingId" = l.id) AND ((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL) AND (h."availableBy" = l."availableBy")))))) THEN l."availablePrecision"
            ELSE NULL::character varying
        END)::character varying(8) AS available_precision,
    l."parkingSpaces" AS parking_spaces,
    l."clearHeightFt" AS clear_height_ft,
    l."dockDoors" AS dock_doors,
    p."buildingSf" AS building_sf,
    p."yearBuilt" AS year_built,
    l."contactId" AS contact_id,
    l.contact AS contact_name,
    c.company AS contact_company,
    l."leasingCompany" AS leasing_company,
    l."contactEmail" AS contact_email,
    l."contactPhone" AS contact_phone,
    l."lastDocumentId" AS document_id,
    l."lastFileName" AS document_name,
    l."sourcePage" AS source_page,
    l.extras,
    p.extras AS property_extras,
    l."setAsideAt" AS set_aside_at,
    l."notInFileId" AS not_in_file_id,
    l."firstSeenAt" AS first_seen_at,
    l."lastSeenAt" AS last_seen_at,
    l."powerAmps" AS power_amps,
        CASE
            WHEN (l."powerAmps" IS NOT NULL) THEN 'suite'::text
            ELSE NULL::text
        END AS power_of,
    'amps'::text AS power_unit,
    l."sourcesDiffer" AS sources_differ,
    l."mayBeSameAs" AS may_be_same_as
   FROM ((listings l
     LEFT JOIN properties p ON ((p.id = l."propertyId")))
     LEFT JOIN customers c ON ((c.id = l."contactId")))
  WHERE ((l."removedAt" IS NULL) AND (l."sameAsId" IS NULL) AND (l."offMarketAs" IS NULL) AND (l.id = ANY (ARRAY( SELECT h."listingId"
           FROM ("listingHistory" h
             LEFT JOIN "businessDocuments" d ON ((d.id = h."documentId")))
          WHERE ((((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL)) OR ((d.id IS NOT NULL) AND (d."removedAt" IS NULL)))))));
--> statement-breakpoint
CREATE OR REPLACE VIEW answers_hand.v_properties AS
SELECT p.id AS property_id,
    p."sourcePropertyId" AS property_ref,
    p.name,
    p.address,
    p."addressRaw" AS address_raw,
    p.city AS town,
    p.state,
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
    p.managed,
    ( SELECT count(*) AS count
           FROM listings s
          WHERE ((s."propertyId" = p.id) AND (s."removedAt" IS NULL) AND (s."sameAsId" IS NULL))) AS suites_on_file,
    p."leasingContactId" AS leasing_contact_id,
    c.name AS leasing_contact_name,
    c.company AS leasing_contact_company,
    c.email AS leasing_contact_email,
    c.phone AS leasing_contact_phone,
    p."sourceDocumentId" AS document_id,
    d."fileName" AS document_name,
    p."sourcePage" AS source_page,
    p.extras,
    p."createdAt" AS created_at,
    p."updatedAt" AS updated_at,
    p."powerAmps" AS power_amps,
    'amps'::text AS power_unit,
    a.suites_available,
    a.rent_per_sf_month_min,
    a.rent_per_sf_month_max,
    a.size_sf_min,
    a.size_sf_max
   FROM (((properties p
     LEFT JOIN LATERAL ( SELECT (count(*))::integer AS suites_available,
            min(s."rentMonthMin") AS rent_per_sf_month_min,
            max(s."rentMonthMax") AS rent_per_sf_month_max,
            min(s."sfMin") AS size_sf_min,
            max(s."sfMax") AS size_sf_max
           FROM listings s
          WHERE ((s."propertyId" = p.id) AND (s."removedAt" IS NULL) AND (s."sameAsId" IS NULL) AND (s."setAsideAt" IS NULL) AND (s."offMarketAs" IS NULL))) a ON (true))
     LEFT JOIN customers c ON ((c.id = p."leasingContactId")))
     LEFT JOIN "businessDocuments" d ON ((d.id = p."sourceDocumentId")))
  WHERE (p."removedAt" IS NULL);
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_reports AS
WITH e AS (
         SELECT h."documentId" AS document_id,
            h."listingId" AS listing_id,
            l."propertyId" AS property_id,
            ((l.id IS NOT NULL) AND (l."removedAt" IS NULL) AND (l."sameAsId" IS NULL) AND (l."offMarketAs" IS NULL)) AS shown,
            ((l."removedAt" IS NULL) AND (l."sameAsId" IS NULL) AND (l."offMarketAs" IS NOT NULL)) AS gone,
            (l."removedAt" IS NOT NULL) AS taken_off,
            ((l."removedAt" IS NULL) AND (l."sameAsId" IS NOT NULL)) AS same_space
           FROM (("listingHistory" h
             JOIN "businessDocuments" d ON (((d.id = h."documentId") AND (d."removedAt" IS NULL))))
             LEFT JOIN listings l ON ((l.id = h."listingId")))
        ), per_suite AS (
         SELECT e.document_id,
            e.listing_id,
            count(*) AS n
           FROM e
          WHERE e.shown
          GROUP BY e.document_id, e.listing_id
        ), reported AS (
         SELECT DISTINCT e.property_id
           FROM e
          WHERE (e.shown AND (e.property_id IS NOT NULL))
        ), unreported AS (
         SELECT p.id,
            p."sourceDocumentId" AS file_id
           FROM properties p
          WHERE ((p."removedAt" IS NULL) AND (NOT (EXISTS ( SELECT 1
                   FROM reported r
                  WHERE (r.property_id = p.id)))))
        )
 SELECT 'report'::text AS row_is,
    d.id AS document_id,
    d."fileName" AS document_name,
    d."createdAt" AS uploaded_at,
    (count(*))::integer AS entries,
    (count(DISTINCT e.listing_id) FILTER (WHERE e.shown))::integer AS suites,
    (( SELECT count(*) AS count
           FROM per_suite s
          WHERE ((s.document_id = d.id) AND (s.n > 1))))::integer AS suites_listed_more_than_once,
    (count(DISTINCT e.property_id) FILTER (WHERE e.shown))::integer AS buildings,
    (count(DISTINCT e.listing_id) FILTER (WHERE e.gone))::integer AS left_out_leased_or_gone,
    (count(DISTINCT e.listing_id) FILTER (WHERE e.taken_off))::integer AS left_out_taken_off,
    (count(DISTINCT e.listing_id) FILTER (WHERE e.same_space))::integer AS left_out_same_space,
    NULL::integer AS buildings_on_file,
    NULL::integer AS buildings_with_no_file,
    NULL::integer AS buildings_of_a_file_none_shown,
    d."reportDate" AS report_date,
    d."coverageTowns" AS coverage_towns,
    d."coverageTypes" AS coverage_types,
    d."coverageSfMin" AS coverage_sf_min,
    d."coverageSfMax" AS coverage_sf_max,
    (d."coverageFrom")::text AS coverage_from
   FROM (e
     JOIN "businessDocuments" d ON ((d.id = e.document_id)))
  GROUP BY d.id, d."fileName", d."createdAt", d."reportDate", d."coverageTowns", d."coverageTypes", d."coverageSfMin", d."coverageSfMax", d."coverageFrom"
UNION ALL
 SELECT 'no_report'::text AS row_is,
    NULL::integer AS document_id,
    NULL::character varying AS document_name,
    NULL::timestamp with time zone AS uploaded_at,
    (( SELECT count(*) AS count
           FROM "listingHistory" h
          WHERE (((h.source)::text = 'chat'::text) AND (h."removedAt" IS NULL))))::integer AS entries,
    (( SELECT count(*) AS count
           FROM answers_hand.v_suites v
          WHERE (NOT (EXISTS ( SELECT 1
                   FROM e
                  WHERE (e.listing_id = v.suite_id))))))::integer AS suites,
    NULL::integer AS suites_listed_more_than_once,
    (( SELECT count(*) AS count
           FROM unreported))::integer AS buildings,
    NULL::integer AS left_out_leased_or_gone,
    NULL::integer AS left_out_taken_off,
    NULL::integer AS left_out_same_space,
    NULL::integer AS buildings_on_file,
    (( SELECT count(*) AS count
           FROM unreported
          WHERE (unreported.file_id IS NULL)))::integer AS buildings_with_no_file,
    (( SELECT count(*) AS count
           FROM unreported
          WHERE (unreported.file_id IS NOT NULL)))::integer AS buildings_of_a_file_none_shown,
    NULL::date AS report_date,
    NULL::text[] AS coverage_towns,
    NULL::text[] AS coverage_types,
    NULL::integer AS coverage_sf_min,
    NULL::integer AS coverage_sf_max,
    NULL::text AS coverage_from
UNION ALL
 SELECT 'all'::text AS row_is,
    NULL::integer AS document_id,
    NULL::character varying AS document_name,
    NULL::timestamp with time zone AS uploaded_at,
    (( SELECT count(*) AS count
           FROM e))::integer AS entries,
    (( SELECT count(*) AS count
           FROM answers_hand.v_suites))::integer AS suites,
    (( SELECT count(*) AS count
           FROM per_suite
          WHERE (per_suite.n > 1)))::integer AS suites_listed_more_than_once,
    (( SELECT count(DISTINCT v_suites.property_id) AS count
           FROM answers_hand.v_suites))::integer AS buildings,
    (( SELECT count(*) AS count
           FROM listings l
          WHERE ((l."removedAt" IS NULL) AND (l."sameAsId" IS NULL) AND (l."offMarketAs" IS NOT NULL))))::integer AS left_out_leased_or_gone,
    (( SELECT count(*) AS count
           FROM listings l
          WHERE (l."removedAt" IS NOT NULL)))::integer AS left_out_taken_off,
    (( SELECT count(*) AS count
           FROM listings l
          WHERE ((l."removedAt" IS NULL) AND (l."sameAsId" IS NOT NULL))))::integer AS left_out_same_space,
    (( SELECT count(*) AS count
           FROM properties p
          WHERE (p."removedAt" IS NULL)))::integer AS buildings_on_file,
    NULL::integer AS buildings_with_no_file,
    NULL::integer AS buildings_of_a_file_none_shown,
    NULL::date AS report_date,
    NULL::text[] AS coverage_towns,
    NULL::text[] AS coverage_types,
    NULL::integer AS coverage_sf_min,
    NULL::integer AS coverage_sf_max,
    NULL::text AS coverage_from;
