-- A CONTACT'S TYPE, TYPED (L30, the owner's engineer 10-22: "how many contacts" answered a bare 192, mostly brokers imported from
-- the reports): customers."contactType", one of client, lead, tenant, broker, vendor (or a word his business adds), so counts and
-- lists split by it.
--   Filled only from what is stored, never guessed, and only where empty:
--     broker: the leasing contact of a suite or a building the upload pipeline read (listings."contactId", properties."leasingContactId");
--     tenant: the tenant's contact on a tenancy (tenancies."customerId");
--     client: the client on a client's search (searches."clientContactId").
--   A contact in none of these stays without a type until he or Claude names it.
-- Additive: one new column and a fill of it; nothing moved or dropped. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0114_contact_type
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "contactType" varchar(24);
--> statement-breakpoint
UPDATE "customers" c SET "contactType" = 'client'
  WHERE c."contactType" IS NULL AND EXISTS (SELECT 1 FROM "searches" s WHERE s."clientContactId" = c."id" AND s."businessId" = c."businessId");
--> statement-breakpoint
UPDATE "customers" c SET "contactType" = 'tenant'
  WHERE c."contactType" IS NULL AND EXISTS (SELECT 1 FROM "tenancies" t WHERE t."customerId" = c."id" AND t."businessId" = c."businessId");
--> statement-breakpoint
UPDATE "customers" c SET "contactType" = 'broker'
  WHERE c."contactType" IS NULL AND (
    EXISTS (SELECT 1 FROM "listings" l WHERE l."contactId" = c."id" AND l."businessId" = c."businessId")
    OR EXISTS (SELECT 1 FROM "properties" p WHERE p."leasingContactId" = c."id" AND p."businessId" = c."businessId"));
