-- RC1, TENANCIES (the owner 10-23: no copies; every fact lives in one record, everything else reads it by id). The tenant's name a
-- tenancy kept ("tenantName") is what it was when written; the tenant is their contact ("customerId"). answers.v_tenancies now gives
-- tenant_name as the contact holds it, by its id, and the name as written where no contact is tied (as the tenancy's contract reads
-- it, defineEntity follows). Every other column as 0126 left it, in its order; CREATE OR REPLACE VIEW keeps the view's owner
-- cram_answers and every grant, and the tables' row policies still bind the owner. The column's comment marks the kept copy.
-- DEPENDS ON 0126_tenancy_deposit. No rows changed, nothing dropped. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0132_rc1_tenancy_reads_contact
CREATE OR REPLACE VIEW answers.v_tenancies AS
SELECT
  t."id" AS tenancy_id,
  coalesce(c."name", t."tenantName")::varchar(255) AS tenant_name,
  t."unit" AS unit,
  t."propertyId" AS property_id,
  p."address" AS address,
  p."city" AS town,
  t."status" AS status,
  t."leaseStartOn" AS lease_start_on,
  t."leaseEndOn" AS lease_end_on,
  t."rentMonthly" AS rent_monthly,
  CASE WHEN t."leaseStartOn" IS NOT NULL AND t."leaseEndOn" IS NOT NULL AND t."leaseEndOn" >= t."leaseStartOn"
    THEN (extract(year from age(t."leaseEndOn" + 1, t."leaseStartOn")) * 12 + extract(month from age(t."leaseEndOn" + 1, t."leaseStartOn")))::int END AS lease_months,
  CASE WHEN t."rentMonthly" IS NOT NULL AND t."leaseStartOn" IS NOT NULL AND t."leaseEndOn" IS NOT NULL AND t."leaseEndOn" >= t."leaseStartOn"
    THEN round((t."rentMonthly" * (extract(year from age(t."leaseEndOn" + 1, t."leaseStartOn")) * 12 + extract(month from age(t."leaseEndOn" + 1, t."leaseStartOn"))))::numeric, 2) END AS full_term_rent_at_current_rent,
  t."balanceAmount" AS balance_owed,
  t."balanceAsOf" AS balance_as_of,
  t."createdAt" AS created_at,
  t."depositValue" AS deposit_value,
  t."depositUnit" AS deposit_unit
FROM "tenancies" t
LEFT JOIN "properties" p ON p."id" = t."propertyId"
LEFT JOIN "customers" c ON c."id" = t."customerId" AND c."businessId" = t."businessId";
--> statement-breakpoint
COMMENT ON COLUMN "tenancies"."tenantName" IS 'The tenant''s name as written, on createdAt. Read through their contact (customerId) while one is tied (RC1).';
