-- ROLES ON EACH RELATIONSHIP (the owner's order 10-27, roles-1027). One company or person holds many roles at once (buyer on one deal,
-- landlord on another, a tenant in a building they also own); each role lives on the relationship it is of. Four things:
--   1. "dealParties"."forContactId": the client a person is on the deal for. A company's person goes on its deal in the company's role
--      (L132), as its contact there, not a second holder: counted as one buyer, not two. Backfilled for the rows already on file: a
--      person on a deal (not its main holder) in the same role as the deal's main holder of that role, whom they are tied to as a
--      person of that company (contactTies, not untied), gets that holder; only where exactly one such holder is on the deal. Every
--      other row keeps null and reads as before.
--   2. "propertyOwners": who has owned a building, from when, until when. A new owner set on his yes ends the open row (endedAt);
--      nothing is overwritten or deleted. Filled with one open row per building's owner on file now (startedAt null: when they were
--      set is not on file). "properties"."ownerContactId" stays the owner now, read as before.
--   3. answers.v_contact_roles: every role each contact holds, one row per relationship: on a deal (dealParties), as a building's
--      owner now or before (properties, "propertyOwners"), as a tenant (tenancies), as a person of a company (contactTies). A person
--      on a deal for their company reads role 'contact' with for_role the company's role, so a count by role counts each role once.
--   4. "investor" as a role on a deal needs no change here (dealParties.role is varchar(20)); existing tags stay as they are.
-- Read through the account wall as the other answers views are (0097): its owner cram_answers is given SELECT on the tables it
-- reads, and the tables' row policies still bind it.
-- Additive: one column, one table, one view, the grants; the one backfill writes only the new column where it is null. Nothing
-- dropped, no other value changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0181_roles_on_relationships
ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "forContactId" integer REFERENCES "customers"("id");
--> statement-breakpoint
COMMENT ON COLUMN "dealParties"."forContactId" IS 'The client this person is on the deal for (their company, customers.id): its contact there, not a second holder of the role. Null: they hold the role themselves (roles-1027).';
--> statement-breakpoint
UPDATE "dealParties" p SET "forContactId" = (
  SELECT h."contactId" FROM "dealParties" h JOIN "contactTies" t
    ON t."businessId" = p."businessId" AND t."customerId" = p."contactId" AND t."tiedContactId" = h."contactId" AND t."ofCompany" = false AND t."removedAt" IS NULL
  WHERE h."dealId" = p."dealId" AND h."role" = p."role" AND h."isPrimary" = true AND h."removedAt" IS NULL AND h."contactId" <> p."contactId")
WHERE p."isPrimary" = false AND p."removedAt" IS NULL AND p."forContactId" IS NULL
  AND (SELECT count(*) FROM "dealParties" h JOIN "contactTies" t
    ON t."businessId" = p."businessId" AND t."customerId" = p."contactId" AND t."tiedContactId" = h."contactId" AND t."ofCompany" = false AND t."removedAt" IS NULL
    WHERE h."dealId" = p."dealId" AND h."role" = p."role" AND h."isPrimary" = true AND h."removedAt" IS NULL AND h."contactId" <> p."contactId") = 1;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "propertyOwners" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "propertyId" integer NOT NULL REFERENCES "properties"("id"),
  "contactId" integer NOT NULL REFERENCES "customers"("id"),
  "startedAt" timestamp with time zone DEFAULT now(),
  "endedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "propertyOwners_property_idx" ON "propertyOwners" USING btree ("propertyId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "propertyOwners_contact_idx" ON "propertyOwners" USING btree ("contactId");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "propertyOwners_open_uq" ON "propertyOwners" USING btree ("propertyId") WHERE "endedAt" IS NULL;
--> statement-breakpoint
ALTER TABLE "propertyOwners" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "propertyOwners" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "propertyOwners_tenant" ON "propertyOwners";
--> statement-breakpoint
CREATE POLICY "propertyOwners_tenant" ON "propertyOwners" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
INSERT INTO "propertyOwners" ("businessId", "propertyId", "contactId", "startedAt")
SELECT p."businessId", p."id", p."ownerContactId", NULL FROM "properties" p
WHERE p."ownerContactId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "propertyOwners" o WHERE o."propertyId" = p."id" AND o."endedAt" IS NULL);
--> statement-breakpoint
GRANT SELECT ON "deals", "dealParties", "contactTies", "propertyOwners" TO cram_answers;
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
SELECT c."id", c."name", coalesce(nullif(btrim(x."role"), ''), 'of_company')::text, NULL::text, NULL::int, NULL::varchar(255),
  'company'::text, k."id", k."name"::text, NULL::boolean, NULL::text, NULL::text, NULL::boolean, NULL::text,
  x."createdAt", NULL::timestamptz
FROM "contactTies" x
JOIN "customers" c ON c."id" = x."customerId" AND c."businessId" = x."businessId"
JOIN "customers" k ON k."id" = x."tiedContactId" AND k."businessId" = x."businessId"
WHERE x."ofCompany" = false AND x."removedAt" IS NULL AND c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL AND k."deletedAt" IS NULL AND k."mergedIntoId" IS NULL;
--> statement-breakpoint
ALTER VIEW answers.v_contact_roles OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_contact_roles TO cram_reader;
