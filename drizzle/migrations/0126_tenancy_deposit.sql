-- A TENANT'S SECURITY DEPOSIT, TYPED (the desk's F2/03, 10-22: a rent roll's deposits, $5,640 and $4,230, were read and not kept,
-- "there's no place to keep the deposits yet"). "tenancies" gains "depositValue" (the figure) and "depositUnit" (usd, or
-- months_of_rent when stated as months of rent), each typed, written by the tenancy's store (op add and update), as the lease or the
-- rent roll states it. answers.v_tenancies gains deposit_value and deposit_unit after its other columns (owner and grant kept).
-- DEPENDS ON 0118_answers_tenancies. Additive: two empty columns and the view's two new columns; nothing moved or dropped; no data
-- changed. Safe to run twice. Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0126_tenancy_deposit
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "depositValue" numeric(14, 2);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "depositUnit" varchar(16);
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_tenancies AS
SELECT
  t."id" AS tenancy_id,
  t."tenantName" AS tenant_name,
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
LEFT JOIN "properties" p ON p."id" = t."propertyId";
