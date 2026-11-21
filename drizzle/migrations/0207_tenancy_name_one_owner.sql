-- A TENANCY'S TENANT NAME FROM THE ONE RECORD THAT OWNS IT (BUILD-1031 rule 4, the desk's ruling 10-30): no view fills it from a second place.
--  - v_tenancies tenant_name is the tenant's contact's name, by the tenancy's contact; a tenancy with no contact tied has none (was
--    coalesce(contact name, the name the tenancy kept when written), 0132). The hand-written view is in answers_hand since 0202, which
--    answers.v_tenancies reads; every column is kept in its order and type.
-- Views only; no row changes. CREATE OR REPLACE keeps each view's owner and grants. Run AFTER 0206_review_site_and_feedback_sentiment_unknown (0204_views_one_place reads v_reports file_id from the building's own source file). Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0207_tenancy_name_one_owner
CREATE OR REPLACE VIEW answers_hand.v_tenancies AS
SELECT
  t."id" AS tenancy_id,
  c."name"::varchar(255) AS tenant_name,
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
