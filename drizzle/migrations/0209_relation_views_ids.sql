-- A RELATION VIEW CARRIES THE ID OF EACH RECORD IT READS (BUILD-1031, the desk's ruling 10-30; check-registry-1031 "view field"): every row of
-- answers.v_contact_roles names the row its relation is kept on (relation_id) and which kind of row that is (relation_kind: deal_party,
-- property_owner, tenancy, contact_tie); answers.v_knowledge names its entry's links by id (link_ids). Both are appended as the last columns:
-- every column before them keeps its name, order and type, so CREATE OR REPLACE keeps each view's owner and grants. Views only; no row
-- changes. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0209_relation_views_ids
CREATE OR REPLACE VIEW answers.v_contact_roles AS
SELECT c."id" AS contact_id, c."name" AS contact_name,
  CASE WHEN p."forContactId" IS NULL THEN p."role" ELSE 'contact' END::text AS role,
  CASE WHEN p."forContactId" IS NULL THEN NULL ELSE p."role" END::text AS for_role,
  p."forContactId" AS for_contact_id, f."name" AS for_contact_name,
  'deal'::text AS on_kind, d."id" AS on_id, d."title"::text AS on_label,
  p."isPrimary" AS is_primary, d."kind"::text AS deal_kind, d."stage"::text AS deal_stage, d."archivedAt" IS NOT NULL AS deal_archived,
  NULL::text AS tenancy_status, NULL::timestamptz AS started_at, NULL::timestamptz AS ended_at, p."id" AS relation_id, 'deal_party'::text AS relation_kind
FROM "dealParties" p
JOIN "deals" d ON d."id" = p."dealId" AND d."businessId" = p."businessId" AND d."deletedAt" IS NULL
JOIN "customers" c ON c."id" = p."contactId" AND c."businessId" = p."businessId"
LEFT JOIN "customers" f ON f."id" = p."forContactId" AND f."businessId" = p."businessId"
WHERE p."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL
UNION ALL
SELECT c."id", c."name", 'owner'::text, NULL::text, NULL::int, NULL::varchar(255),
  'building'::text, b."id", b."address"::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, NULL::text,
  o."startedAt", NULL::timestamptz, o."id", 'property_owner'::text
FROM "properties" b
JOIN "customers" c ON c."id" = b."ownerContactId" AND c."businessId" = b."businessId"
LEFT JOIN "propertyOwners" o ON o."propertyId" = b."id" AND o."contactId" = b."ownerContactId" AND o."endedAt" IS NULL
WHERE b."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL
UNION ALL
SELECT c."id", c."name", 'past_owner'::text, NULL::text, NULL::int, NULL::varchar(255),
  'building'::text, b."id", b."address"::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, NULL::text,
  o."startedAt", o."endedAt", o."id", 'property_owner'::text
FROM "propertyOwners" o
JOIN "properties" b ON b."id" = o."propertyId" AND b."businessId" = o."businessId"
JOIN "customers" c ON c."id" = o."contactId" AND c."businessId" = o."businessId"
WHERE o."endedAt" IS NOT NULL AND b."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL
UNION ALL
SELECT c."id", c."name", 'tenant'::text, NULL::text, NULL::int, NULL::varchar(255),
  'tenancy'::text, t."id", (b."address" || coalesce(', ' || t."unit", ''))::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, t."status"::text,
  t."leaseStartOn"::timestamptz, t."leaseEndOn"::timestamptz, t."id", 'tenancy'::text
FROM "tenancies" t
JOIN "customers" c ON c."id" = t."customerId" AND c."businessId" = t."businessId"
LEFT JOIN "properties" b ON b."id" = t."propertyId"
WHERE c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL
UNION ALL
SELECT c."id", c."name", nullif(btrim(x."role"), '')::text, NULL::text, NULL::int, NULL::varchar(255),
  'company'::text, k."id", k."name"::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, NULL::text,
  x."createdAt", NULL::timestamptz, x."id", 'contact_tie'::text
FROM "contactTies" x
JOIN "customers" c ON c."id" = x."customerId" AND c."businessId" = x."businessId"
JOIN "customers" k ON k."id" = x."tiedContactId" AND k."businessId" = x."businessId"
WHERE x."ofCompany" = false AND x."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL AND k."deletedAt" IS NULL AND k."mergedIntoId" IS NULL;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_knowledge AS
SELECT
  n."id" AS entry_id,
  n."createdAt" AS created_at,
  n."kind" AS kind,
  n."summary" AS summary,
  n."body" AS words,
  n."medium" AS medium,
  n."usageApprovedAt" AS approved_at,
  pm."url" AS photo_url,
  n."extras" AS extras,
  coalesce((SELECT array_agg(DISTINCT l."propertyId") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL AND l."propertyId" IS NOT NULL), '{}') AS property_ids,
  coalesce((SELECT array_agg(DISTINCT l."listingId") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL AND l."listingId" IS NOT NULL), '{}') AS suite_ids,
  coalesce((SELECT array_agg(DISTINCT l."dealId") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL AND l."dealId" IS NOT NULL), '{}') AS deal_ids,
  coalesce((SELECT array_agg(DISTINCT l."contactId") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL AND l."contactId" IS NOT NULL), '{}') AS contact_ids,
  coalesce((SELECT array_agg(l."id" ORDER BY l."id") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL), '{}') AS link_ids
FROM "notes" n
LEFT JOIN "mediaAssets" pm ON pm."id" = n."photoPublicId" AND pm."removedAt" IS NULL
WHERE n."usage" = 'publishable' AND n."status" = 'active' AND n."deletedAt" IS NULL;
