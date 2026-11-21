-- HIS TENANCIES IN THE ANSWERS' VIEWS, WITH THEIR AGGREGATABLE FIGURES (L43+, the owner's engineer 10-22: every aggregate in an
-- answer comes from SQL, never from Claude computing it from rows): answers.v_tenancies, one row per tenancy with its building,
-- the rent a month as stated, its lease's first and last days, lease_months (whole months between its typed start and end days,
-- counted from the start to the day after the end; none when either day is not on file), full_term_rent_at_current_rent (the rent
-- a month times lease_months: the current rent over the whole term, no steps or increases; none when either is not on file), and
-- what is owed with its day. Rent rolls, totals owed and lease values are SUM / GROUP BY in a query.
--   The views' owner cram_answers may read "tenancies" (as it reads the other tables, 0097); the table's own row policy still
--   binds it, so the view shows only the business the read is scoped to. cram_reader may read the view.
-- DEPENDS ON 0097_answers_by_sql: run it first. Additive: one new view and two grants; no table changed, no data. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0118_answers_tenancies
GRANT SELECT ON "tenancies" TO cram_answers;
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
  t."createdAt" AS created_at
FROM "tenancies" t
LEFT JOIN "properties" p ON p."id" = t."propertyId";
--> statement-breakpoint
ALTER VIEW answers.v_tenancies OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_tenancies TO cram_reader;
