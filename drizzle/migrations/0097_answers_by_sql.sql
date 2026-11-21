-- ANSWERS BY SQL (UPLOAD-PLAN phase 5, the owner's approval 10-22): Claude reads his suites, buildings and contacts with one SELECT
-- of its own, through views that hold the derived math in one place, under a role that can read only those views, behind the
-- account wall that already stands (row level security, current_business_id(), migration 0003).
--   1. Role "cram_answers" (NOLOGIN, no BYPASSRLS): owns the views and may SELECT the four tables they read. It is no
--      table's owner and no superuser, so every row it reads passes the tables' own row policies: a view shows only the rows of
--      the business the transaction is scoped to (app.business_id), and none at all when it is scoped to none.
--   2. Role "cram_reader" (NOLOGIN, no BYPASSRLS): may only SELECT the views in schema "answers"; no table, no sequence,
--      no write of any kind. TEMPORARY on the database, for the one temporary view the tool makes of each query to check what
--      it reads (server/answers/querySql.ts), dropped with its transaction. statement_timeout 5 s.
--   3. Schema "answers" with four views: v_suites (each suite with its building, size, rent as quoted and per SF per month,
--      the estimated monthly base rent, lease basis, availability with its precision, parking, contact, the document and
--      page it was read from, and extras as jsonb: power and every other key are read there, never flattened into columns),
--      v_properties, v_contacts, and v_extra_keys (the account's extras keys on suites and buildings, worked out live from the
--      extras columns: each key, how many records hold it, its usual unit, one raw example; no table, no refresh).-- DEPENDS ON 0096_upload_pipeline_schema (the pipeline's columns: rentQuoteUnit, sfRaw, rentRaw, availablePrecision, sourcePage,
-- extras, contactId, company, the raw twins): run 0096 first.
-- Additive: two new roles, one new schema, four new views and grants; no table is changed, nothing is moved or dropped. Safe to
-- run twice (CREATE OR REPLACE; roles and grants are idempotent).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0097_answers_by_sql
DO $$ BEGIN
  CREATE ROLE cram_answers NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  CREATE ROLE cram_reader NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
-- The login user (not a superuser on the live database) must be a member of both roles to make cram_answers the views'
-- owner and to SET LOCAL ROLE cram_reader for a query: the same grant 0016 made for cram_app.
GRANT cram_answers TO CURRENT_USER WITH SET TRUE;
--> statement-breakpoint
GRANT cram_reader TO CURRENT_USER WITH SET TRUE;
--> statement-breakpoint
CREATE SCHEMA IF NOT EXISTS answers;
--> statement-breakpoint
REVOKE ALL ON SCHEMA answers FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA answers TO cram_answers, cram_reader;
--> statement-breakpoint
-- A view's new owner must be able to create in its schema (ALTER VIEW ... OWNER, as a non-superuser).
GRANT CREATE ON SCHEMA answers TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON "listings", "properties", "customers", "businessDocuments" TO cram_answers;
--> statement-breakpoint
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
  l."lastSeenAt" AS last_seen_at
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
  p."updatedAt" AS updated_at
FROM "properties" p
LEFT JOIN "customers" c ON c."id" = p."leasingContactId"
LEFT JOIN "businessDocuments" d ON d."id" = p."sourceDocumentId"
WHERE p."removedAt" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_contacts AS
SELECT
  c."id" AS contact_id,
  c."name" AS name,
  c."nameRaw" AS name_raw,
  c."company" AS company,
  c."email" AS email,
  c."phone" AS phone,
  c."address" AS address,
  c."city" AS town,
  c."state" AS state,
  c."postalCode" AS zip,
  c."tagList" AS tags,
  c."persona" AS persona,
  c."source" AS source,
  c."totalVisits" AS total_visits,
  c."lastVisitDate" AS last_visit_at,
  c."emailOptOutAt" IS NOT NULL AS email_opted_out,
  c."smsOptOutAt" IS NOT NULL AS sms_opted_out,
  c."sourceDocumentId" AS document_id,
  d."fileName" AS document_name,
  c."sourcePage" AS source_page,
  c."createdAt" AS created_at
FROM "customers" c
LEFT JOIN "businessDocuments" d ON d."id" = c."sourceDocumentId"
WHERE c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_extra_keys AS
SELECT 'suite'::text AS entity, e.key AS key, count(*)::int AS records,
       mode() WITHIN GROUP (ORDER BY e.value ->> 'unit') AS usual_unit,
       min(e.value ->> 'raw') AS example_raw
FROM "listings" l,
     jsonb_each(CASE WHEN jsonb_typeof(l."extras") = 'object' THEN l."extras" END) e
WHERE l."removedAt" IS NULL AND l."sameAsId" IS NULL
GROUP BY e.key
UNION ALL
SELECT 'property'::text AS entity, e.key AS key, count(*)::int AS records,
       mode() WITHIN GROUP (ORDER BY e.value ->> 'unit') AS usual_unit,
       min(e.value ->> 'raw') AS example_raw
FROM "properties" p,
     jsonb_each(CASE WHEN jsonb_typeof(p."extras") = 'object' THEN p."extras" END) e
WHERE p."removedAt" IS NULL
GROUP BY e.key;
--> statement-breakpoint
ALTER VIEW answers.v_extra_keys OWNER TO cram_answers;
--> statement-breakpoint
ALTER VIEW answers.v_suites OWNER TO cram_answers;
--> statement-breakpoint
ALTER VIEW answers.v_properties OWNER TO cram_answers;
--> statement-breakpoint
ALTER VIEW answers.v_contacts OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_suites, answers.v_properties, answers.v_contacts, answers.v_extra_keys TO cram_reader;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT TEMPORARY ON DATABASE %I TO cram_reader', current_database());
END $$;
--> statement-breakpoint
ALTER ROLE cram_reader SET statement_timeout = '5s';
