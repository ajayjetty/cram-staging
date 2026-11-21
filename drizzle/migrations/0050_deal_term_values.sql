-- A ROUND'S TERMS AND WHAT MOVED IN IT, TYPED (step 6, 10-19; the owner's rule 14: values are typed columns).
-- "dealTerms" kept a round's terms as an any-key JSON map ("terms"), each term's figure in a second map ("figures") and what
-- moved since the round before as a JSON list ("changes"). The terms became typed columns in G3.10 (drizzle/pending/
-- g3-10-terms.sql; added again here, IF NOT EXISTS, so this migration stands on its own); this copies every term and figure
-- still only in the JSON into them, and moves "changes" into a child table, one typed row per line.
-- Added: the 105 term columns of G3.10 on "dealTerms" (only where missing); the table "dealTermChanges" (id, businessId,
-- dealTermId REFERENCES "dealTerms"("id"), position, field, label, fromWords, toWords, removed, removedAt, createdAt) with
-- its unique index ("dealTermId", "position"), its business index and its row policy.
-- Additive only: nothing is dropped, renamed, deleted or rewritten; "terms", "figures", "changes" and "asFirstStored" stay
-- exactly as they are (rule 5). Safe to run twice: every copy fills only an empty column or a missing row.
-- What is copied, by SQL type tests only (nothing is read out of his words): his words for a term the round has a column for
-- (a string, or a number as written); a figure only beside the same words now on the round, its number when it is a number
-- >= 0 with one of our units, a day (unit date, an exact YYYYMMDD) to the term's day column on a term that may be a day, a
-- rent's basis when it is one of our lease bases (case and the space between words aside), the plain mark when it is a
-- true/false. A term or figure whose typed column already holds other words was changed since through the round's store, and
-- is not written over. "asFirstStored" is a document, not a fact: a verbatim original of a one-time copy, never read.
-- The last statement counts every value that did not land in its typed home and stops the release unless there are none.
-- The one command: npx tsx scripts/db-migrate.ts --only 0050_deal_term_values
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "premises" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "premisesValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "premisesUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "premisesPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "use" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "term" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "termValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "termUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "termPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionPeriod" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionPeriodValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionPeriodUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionPeriodPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "baseRate" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "baseRateValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "baseRateUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "baseRateBasis" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "baseRatePlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "operatingExpenses" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "operatingExpensesValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "operatingExpensesUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "operatingExpensesPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "securityDeposit" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "securityDepositValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "securityDepositUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "securityDepositPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionRate" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionRateValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionRateUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionRateBasis" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "optionRatePlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "rentalCommencement" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "rentalCommencementValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "rentalCommencementUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "rentalCommencementPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "deliveryOfPremises" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "deliveryOfPremisesValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "deliveryOfPremisesUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "deliveryOfPremisesPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "lessorWork" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "conditionOfPremises" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commissions" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commissionsValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commissionsUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commissionsPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "freeRent" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "freeRentValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "freeRentUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "freeRentPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "tiAllowance" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "tiAllowanceValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "tiAllowanceUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "tiAllowancePlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "annualIncrease" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "annualIncreaseValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "annualIncreaseUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "annualIncreasePlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commissionPaidBy" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "assignment" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "equipment" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "purchasePrice" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "purchasePriceValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "purchasePriceUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "purchasePricePlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "inspectionDays" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "inspectionDaysValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "inspectionDaysUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "inspectionDaysPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "titleAndSurvey" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "titleAndSurveyValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "titleAndSurveyUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "titleAndSurveyPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingCost" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingCostValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingCostUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingCostPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "earnestMoney" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "earnestMoneyValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "earnestMoneyUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "earnestMoneyPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "earnestMoneyIncreased" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "earnestMoneyIncreasedValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "earnestMoneyIncreasedUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "earnestMoneyIncreasedPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingDays" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingDaysValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingDaysUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingDaysPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "titleCompany" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "exclusivityDays" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "exclusivityDaysValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "exclusivityDaysUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "exclusivityDaysPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commission" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commissionValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commissionUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "commissionPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "offerExpires" text;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "offerExpiresValue" numeric;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "offerExpiresUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "offerExpiresPlain" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "rentalCommencementOn" date;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "deliveryOfPremisesOn" date;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingDaysOn" date;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "offerExpiresOn" date;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dealTermChanges" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "dealTermId" integer NOT NULL REFERENCES "dealTerms"("id"),
  "position" integer NOT NULL,
  "field" text NOT NULL,
  "label" text,
  "fromWords" text,
  "toWords" text,
  "removed" boolean DEFAULT false NOT NULL,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deal_term_changes_round_position_uq" ON "dealTermChanges" USING btree ("dealTermId","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deal_term_changes_business_idx" ON "dealTermChanges" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "dealTermChanges" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "dealTermChanges" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "dealTermChanges_tenant" ON "dealTermChanges";
--> statement-breakpoint
CREATE POLICY "dealTermChanges_tenant" ON "dealTermChanges" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
UPDATE "dealTerms" SET "premises" = btrim("terms"->>'premises') WHERE "premises" IS NULL AND jsonb_typeof("terms"->'premises') IN ('string', 'number') AND btrim("terms"->>'premises') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "use" = btrim("terms"->>'use') WHERE "use" IS NULL AND jsonb_typeof("terms"->'use') IN ('string', 'number') AND btrim("terms"->>'use') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "term" = btrim("terms"->>'term') WHERE "term" IS NULL AND jsonb_typeof("terms"->'term') IN ('string', 'number') AND btrim("terms"->>'term') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "optionPeriod" = btrim("terms"->>'optionPeriod') WHERE "optionPeriod" IS NULL AND jsonb_typeof("terms"->'optionPeriod') IN ('string', 'number') AND btrim("terms"->>'optionPeriod') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "baseRate" = btrim("terms"->>'baseRate') WHERE "baseRate" IS NULL AND jsonb_typeof("terms"->'baseRate') IN ('string', 'number') AND btrim("terms"->>'baseRate') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "operatingExpenses" = btrim("terms"->>'operatingExpenses') WHERE "operatingExpenses" IS NULL AND jsonb_typeof("terms"->'operatingExpenses') IN ('string', 'number') AND btrim("terms"->>'operatingExpenses') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "securityDeposit" = btrim("terms"->>'securityDeposit') WHERE "securityDeposit" IS NULL AND jsonb_typeof("terms"->'securityDeposit') IN ('string', 'number') AND btrim("terms"->>'securityDeposit') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "optionRate" = btrim("terms"->>'optionRate') WHERE "optionRate" IS NULL AND jsonb_typeof("terms"->'optionRate') IN ('string', 'number') AND btrim("terms"->>'optionRate') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "rentalCommencement" = btrim("terms"->>'rentalCommencement') WHERE "rentalCommencement" IS NULL AND jsonb_typeof("terms"->'rentalCommencement') IN ('string', 'number') AND btrim("terms"->>'rentalCommencement') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "deliveryOfPremises" = btrim("terms"->>'deliveryOfPremises') WHERE "deliveryOfPremises" IS NULL AND jsonb_typeof("terms"->'deliveryOfPremises') IN ('string', 'number') AND btrim("terms"->>'deliveryOfPremises') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "lessorWork" = btrim("terms"->>'lessorWork') WHERE "lessorWork" IS NULL AND jsonb_typeof("terms"->'lessorWork') IN ('string', 'number') AND btrim("terms"->>'lessorWork') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "conditionOfPremises" = btrim("terms"->>'conditionOfPremises') WHERE "conditionOfPremises" IS NULL AND jsonb_typeof("terms"->'conditionOfPremises') IN ('string', 'number') AND btrim("terms"->>'conditionOfPremises') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "commissions" = btrim("terms"->>'commissions') WHERE "commissions" IS NULL AND jsonb_typeof("terms"->'commissions') IN ('string', 'number') AND btrim("terms"->>'commissions') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "freeRent" = btrim("terms"->>'freeRent') WHERE "freeRent" IS NULL AND jsonb_typeof("terms"->'freeRent') IN ('string', 'number') AND btrim("terms"->>'freeRent') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "tiAllowance" = btrim("terms"->>'tiAllowance') WHERE "tiAllowance" IS NULL AND jsonb_typeof("terms"->'tiAllowance') IN ('string', 'number') AND btrim("terms"->>'tiAllowance') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "annualIncrease" = btrim("terms"->>'annualIncrease') WHERE "annualIncrease" IS NULL AND jsonb_typeof("terms"->'annualIncrease') IN ('string', 'number') AND btrim("terms"->>'annualIncrease') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "commissionPaidBy" = btrim("terms"->>'commissionPaidBy') WHERE "commissionPaidBy" IS NULL AND jsonb_typeof("terms"->'commissionPaidBy') IN ('string', 'number') AND btrim("terms"->>'commissionPaidBy') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "assignment" = btrim("terms"->>'assignment') WHERE "assignment" IS NULL AND jsonb_typeof("terms"->'assignment') IN ('string', 'number') AND btrim("terms"->>'assignment') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "equipment" = btrim("terms"->>'equipment') WHERE "equipment" IS NULL AND jsonb_typeof("terms"->'equipment') IN ('string', 'number') AND btrim("terms"->>'equipment') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "purchasePrice" = btrim("terms"->>'purchasePrice') WHERE "purchasePrice" IS NULL AND jsonb_typeof("terms"->'purchasePrice') IN ('string', 'number') AND btrim("terms"->>'purchasePrice') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "inspectionDays" = btrim("terms"->>'inspectionDays') WHERE "inspectionDays" IS NULL AND jsonb_typeof("terms"->'inspectionDays') IN ('string', 'number') AND btrim("terms"->>'inspectionDays') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "titleAndSurvey" = btrim("terms"->>'titleAndSurvey') WHERE "titleAndSurvey" IS NULL AND jsonb_typeof("terms"->'titleAndSurvey') IN ('string', 'number') AND btrim("terms"->>'titleAndSurvey') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "closingCost" = btrim("terms"->>'closingCost') WHERE "closingCost" IS NULL AND jsonb_typeof("terms"->'closingCost') IN ('string', 'number') AND btrim("terms"->>'closingCost') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "earnestMoney" = btrim("terms"->>'earnestMoney') WHERE "earnestMoney" IS NULL AND jsonb_typeof("terms"->'earnestMoney') IN ('string', 'number') AND btrim("terms"->>'earnestMoney') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "earnestMoneyIncreased" = btrim("terms"->>'earnestMoneyIncreased') WHERE "earnestMoneyIncreased" IS NULL AND jsonb_typeof("terms"->'earnestMoneyIncreased') IN ('string', 'number') AND btrim("terms"->>'earnestMoneyIncreased') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "closingDays" = btrim("terms"->>'closingDays') WHERE "closingDays" IS NULL AND jsonb_typeof("terms"->'closingDays') IN ('string', 'number') AND btrim("terms"->>'closingDays') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "titleCompany" = btrim("terms"->>'titleCompany') WHERE "titleCompany" IS NULL AND jsonb_typeof("terms"->'titleCompany') IN ('string', 'number') AND btrim("terms"->>'titleCompany') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "exclusivityDays" = btrim("terms"->>'exclusivityDays') WHERE "exclusivityDays" IS NULL AND jsonb_typeof("terms"->'exclusivityDays') IN ('string', 'number') AND btrim("terms"->>'exclusivityDays') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "commission" = btrim("terms"->>'commission') WHERE "commission" IS NULL AND jsonb_typeof("terms"->'commission') IN ('string', 'number') AND btrim("terms"->>'commission') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "offerExpires" = btrim("terms"->>'offerExpires') WHERE "offerExpires" IS NULL AND jsonb_typeof("terms"->'offerExpires') IN ('string', 'number') AND btrim("terms"->>'offerExpires') <> '';
--> statement-breakpoint
UPDATE "dealTerms" SET "premisesValue" = ("figures"->'premises'->>'value')::numeric, "premisesUnit" = "figures"->'premises'->>'unit' WHERE "premisesValue" IS NULL AND "premisesUnit" IS NULL AND "premises" IS NOT NULL AND jsonb_typeof("terms"->'premises') IN ('string', 'number') AND "premises" = btrim("terms"->>'premises') AND jsonb_typeof("figures"->'premises') = 'object' AND "figures"->'premises'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'premises'->'value') = 'number' THEN ("figures"->'premises'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "premisesPlain" = ("figures"->'premises'->>'plain')::boolean WHERE "premisesPlain" IS NULL AND "premises" IS NOT NULL AND jsonb_typeof("terms"->'premises') IN ('string', 'number') AND "premises" = btrim("terms"->>'premises') AND jsonb_typeof("figures"->'premises') = 'object' AND jsonb_typeof("figures"->'premises'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "termValue" = ("figures"->'term'->>'value')::numeric, "termUnit" = "figures"->'term'->>'unit' WHERE "termValue" IS NULL AND "termUnit" IS NULL AND "term" IS NOT NULL AND jsonb_typeof("terms"->'term') IN ('string', 'number') AND "term" = btrim("terms"->>'term') AND jsonb_typeof("figures"->'term') = 'object' AND "figures"->'term'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'term'->'value') = 'number' THEN ("figures"->'term'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "termPlain" = ("figures"->'term'->>'plain')::boolean WHERE "termPlain" IS NULL AND "term" IS NOT NULL AND jsonb_typeof("terms"->'term') IN ('string', 'number') AND "term" = btrim("terms"->>'term') AND jsonb_typeof("figures"->'term') = 'object' AND jsonb_typeof("figures"->'term'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "optionPeriodValue" = ("figures"->'optionPeriod'->>'value')::numeric, "optionPeriodUnit" = "figures"->'optionPeriod'->>'unit' WHERE "optionPeriodValue" IS NULL AND "optionPeriodUnit" IS NULL AND "optionPeriod" IS NOT NULL AND jsonb_typeof("terms"->'optionPeriod') IN ('string', 'number') AND "optionPeriod" = btrim("terms"->>'optionPeriod') AND jsonb_typeof("figures"->'optionPeriod') = 'object' AND "figures"->'optionPeriod'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'optionPeriod'->'value') = 'number' THEN ("figures"->'optionPeriod'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "optionPeriodPlain" = ("figures"->'optionPeriod'->>'plain')::boolean WHERE "optionPeriodPlain" IS NULL AND "optionPeriod" IS NOT NULL AND jsonb_typeof("terms"->'optionPeriod') IN ('string', 'number') AND "optionPeriod" = btrim("terms"->>'optionPeriod') AND jsonb_typeof("figures"->'optionPeriod') = 'object' AND jsonb_typeof("figures"->'optionPeriod'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "baseRateValue" = ("figures"->'baseRate'->>'value')::numeric, "baseRateUnit" = "figures"->'baseRate'->>'unit' WHERE "baseRateValue" IS NULL AND "baseRateUnit" IS NULL AND "baseRate" IS NOT NULL AND jsonb_typeof("terms"->'baseRate') IN ('string', 'number') AND "baseRate" = btrim("terms"->>'baseRate') AND jsonb_typeof("figures"->'baseRate') = 'object' AND "figures"->'baseRate'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'baseRate'->'value') = 'number' THEN ("figures"->'baseRate'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "baseRateBasis" = replace(lower(btrim("figures"->'baseRate'->>'basis')), ' ', '_') WHERE "baseRateBasis" IS NULL AND "baseRateValue" IS NOT NULL AND "baseRate" IS NOT NULL AND jsonb_typeof("terms"->'baseRate') IN ('string', 'number') AND "baseRate" = btrim("terms"->>'baseRate') AND jsonb_typeof("figures"->'baseRate') = 'object' AND jsonb_typeof("figures"->'baseRate'->'basis') = 'string' AND replace(lower(btrim("figures"->'baseRate'->>'basis')), ' ', '_') IN ('nnn', 'gross', 'modified_gross', 'full_service', 'industrial_gross', 'single_net', 'double_net', 'plus_utilities', 'plus_electric');
--> statement-breakpoint
UPDATE "dealTerms" SET "baseRatePlain" = ("figures"->'baseRate'->>'plain')::boolean WHERE "baseRatePlain" IS NULL AND "baseRate" IS NOT NULL AND jsonb_typeof("terms"->'baseRate') IN ('string', 'number') AND "baseRate" = btrim("terms"->>'baseRate') AND jsonb_typeof("figures"->'baseRate') = 'object' AND jsonb_typeof("figures"->'baseRate'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "operatingExpensesValue" = ("figures"->'operatingExpenses'->>'value')::numeric, "operatingExpensesUnit" = "figures"->'operatingExpenses'->>'unit' WHERE "operatingExpensesValue" IS NULL AND "operatingExpensesUnit" IS NULL AND "operatingExpenses" IS NOT NULL AND jsonb_typeof("terms"->'operatingExpenses') IN ('string', 'number') AND "operatingExpenses" = btrim("terms"->>'operatingExpenses') AND jsonb_typeof("figures"->'operatingExpenses') = 'object' AND "figures"->'operatingExpenses'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'operatingExpenses'->'value') = 'number' THEN ("figures"->'operatingExpenses'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "operatingExpensesPlain" = ("figures"->'operatingExpenses'->>'plain')::boolean WHERE "operatingExpensesPlain" IS NULL AND "operatingExpenses" IS NOT NULL AND jsonb_typeof("terms"->'operatingExpenses') IN ('string', 'number') AND "operatingExpenses" = btrim("terms"->>'operatingExpenses') AND jsonb_typeof("figures"->'operatingExpenses') = 'object' AND jsonb_typeof("figures"->'operatingExpenses'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "securityDepositValue" = ("figures"->'securityDeposit'->>'value')::numeric, "securityDepositUnit" = "figures"->'securityDeposit'->>'unit' WHERE "securityDepositValue" IS NULL AND "securityDepositUnit" IS NULL AND "securityDeposit" IS NOT NULL AND jsonb_typeof("terms"->'securityDeposit') IN ('string', 'number') AND "securityDeposit" = btrim("terms"->>'securityDeposit') AND jsonb_typeof("figures"->'securityDeposit') = 'object' AND "figures"->'securityDeposit'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'securityDeposit'->'value') = 'number' THEN ("figures"->'securityDeposit'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "securityDepositPlain" = ("figures"->'securityDeposit'->>'plain')::boolean WHERE "securityDepositPlain" IS NULL AND "securityDeposit" IS NOT NULL AND jsonb_typeof("terms"->'securityDeposit') IN ('string', 'number') AND "securityDeposit" = btrim("terms"->>'securityDeposit') AND jsonb_typeof("figures"->'securityDeposit') = 'object' AND jsonb_typeof("figures"->'securityDeposit'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "optionRateValue" = ("figures"->'optionRate'->>'value')::numeric, "optionRateUnit" = "figures"->'optionRate'->>'unit' WHERE "optionRateValue" IS NULL AND "optionRateUnit" IS NULL AND "optionRate" IS NOT NULL AND jsonb_typeof("terms"->'optionRate') IN ('string', 'number') AND "optionRate" = btrim("terms"->>'optionRate') AND jsonb_typeof("figures"->'optionRate') = 'object' AND "figures"->'optionRate'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'optionRate'->'value') = 'number' THEN ("figures"->'optionRate'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "optionRateBasis" = replace(lower(btrim("figures"->'optionRate'->>'basis')), ' ', '_') WHERE "optionRateBasis" IS NULL AND "optionRateValue" IS NOT NULL AND "optionRate" IS NOT NULL AND jsonb_typeof("terms"->'optionRate') IN ('string', 'number') AND "optionRate" = btrim("terms"->>'optionRate') AND jsonb_typeof("figures"->'optionRate') = 'object' AND jsonb_typeof("figures"->'optionRate'->'basis') = 'string' AND replace(lower(btrim("figures"->'optionRate'->>'basis')), ' ', '_') IN ('nnn', 'gross', 'modified_gross', 'full_service', 'industrial_gross', 'single_net', 'double_net', 'plus_utilities', 'plus_electric');
--> statement-breakpoint
UPDATE "dealTerms" SET "optionRatePlain" = ("figures"->'optionRate'->>'plain')::boolean WHERE "optionRatePlain" IS NULL AND "optionRate" IS NOT NULL AND jsonb_typeof("terms"->'optionRate') IN ('string', 'number') AND "optionRate" = btrim("terms"->>'optionRate') AND jsonb_typeof("figures"->'optionRate') = 'object' AND jsonb_typeof("figures"->'optionRate'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "rentalCommencementValue" = ("figures"->'rentalCommencement'->>'value')::numeric, "rentalCommencementUnit" = "figures"->'rentalCommencement'->>'unit' WHERE "rentalCommencementValue" IS NULL AND "rentalCommencementUnit" IS NULL AND "rentalCommencement" IS NOT NULL AND jsonb_typeof("terms"->'rentalCommencement') IN ('string', 'number') AND "rentalCommencement" = btrim("terms"->>'rentalCommencement') AND jsonb_typeof("figures"->'rentalCommencement') = 'object' AND "figures"->'rentalCommencement'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'rentalCommencement'->'value') = 'number' THEN ("figures"->'rentalCommencement'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "rentalCommencementOn" = to_date("figures"->'rentalCommencement'->>'value', 'YYYYMMDD') WHERE "rentalCommencementOn" IS NULL AND "rentalCommencementValue" IS NULL AND "rentalCommencement" IS NOT NULL AND jsonb_typeof("terms"->'rentalCommencement') IN ('string', 'number') AND "rentalCommencement" = btrim("terms"->>'rentalCommencement') AND jsonb_typeof("figures"->'rentalCommencement') = 'object' AND "figures"->'rentalCommencement'->>'unit' = 'date' AND jsonb_typeof("figures"->'rentalCommencement'->'value') = 'number' AND (CASE WHEN "figures"->'rentalCommencement'->>'value' ~ '^[1-9][0-9]{3}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr("figures"->'rentalCommencement'->>'value', 1, 4)::int, substr("figures"->'rentalCommencement'->>'value', 5, 2)::int, 1) + (substr("figures"->'rentalCommencement'->>'value', 7, 2)::int - 1), 'YYYYMMDD') = "figures"->'rentalCommencement'->>'value' ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "rentalCommencementPlain" = ("figures"->'rentalCommencement'->>'plain')::boolean WHERE "rentalCommencementPlain" IS NULL AND "rentalCommencement" IS NOT NULL AND jsonb_typeof("terms"->'rentalCommencement') IN ('string', 'number') AND "rentalCommencement" = btrim("terms"->>'rentalCommencement') AND jsonb_typeof("figures"->'rentalCommencement') = 'object' AND jsonb_typeof("figures"->'rentalCommencement'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "deliveryOfPremisesValue" = ("figures"->'deliveryOfPremises'->>'value')::numeric, "deliveryOfPremisesUnit" = "figures"->'deliveryOfPremises'->>'unit' WHERE "deliveryOfPremisesValue" IS NULL AND "deliveryOfPremisesUnit" IS NULL AND "deliveryOfPremises" IS NOT NULL AND jsonb_typeof("terms"->'deliveryOfPremises') IN ('string', 'number') AND "deliveryOfPremises" = btrim("terms"->>'deliveryOfPremises') AND jsonb_typeof("figures"->'deliveryOfPremises') = 'object' AND "figures"->'deliveryOfPremises'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'deliveryOfPremises'->'value') = 'number' THEN ("figures"->'deliveryOfPremises'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "deliveryOfPremisesOn" = to_date("figures"->'deliveryOfPremises'->>'value', 'YYYYMMDD') WHERE "deliveryOfPremisesOn" IS NULL AND "deliveryOfPremisesValue" IS NULL AND "deliveryOfPremises" IS NOT NULL AND jsonb_typeof("terms"->'deliveryOfPremises') IN ('string', 'number') AND "deliveryOfPremises" = btrim("terms"->>'deliveryOfPremises') AND jsonb_typeof("figures"->'deliveryOfPremises') = 'object' AND "figures"->'deliveryOfPremises'->>'unit' = 'date' AND jsonb_typeof("figures"->'deliveryOfPremises'->'value') = 'number' AND (CASE WHEN "figures"->'deliveryOfPremises'->>'value' ~ '^[1-9][0-9]{3}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr("figures"->'deliveryOfPremises'->>'value', 1, 4)::int, substr("figures"->'deliveryOfPremises'->>'value', 5, 2)::int, 1) + (substr("figures"->'deliveryOfPremises'->>'value', 7, 2)::int - 1), 'YYYYMMDD') = "figures"->'deliveryOfPremises'->>'value' ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "deliveryOfPremisesPlain" = ("figures"->'deliveryOfPremises'->>'plain')::boolean WHERE "deliveryOfPremisesPlain" IS NULL AND "deliveryOfPremises" IS NOT NULL AND jsonb_typeof("terms"->'deliveryOfPremises') IN ('string', 'number') AND "deliveryOfPremises" = btrim("terms"->>'deliveryOfPremises') AND jsonb_typeof("figures"->'deliveryOfPremises') = 'object' AND jsonb_typeof("figures"->'deliveryOfPremises'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "commissionsValue" = ("figures"->'commissions'->>'value')::numeric, "commissionsUnit" = "figures"->'commissions'->>'unit' WHERE "commissionsValue" IS NULL AND "commissionsUnit" IS NULL AND "commissions" IS NOT NULL AND jsonb_typeof("terms"->'commissions') IN ('string', 'number') AND "commissions" = btrim("terms"->>'commissions') AND jsonb_typeof("figures"->'commissions') = 'object' AND "figures"->'commissions'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'commissions'->'value') = 'number' THEN ("figures"->'commissions'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "commissionsPlain" = ("figures"->'commissions'->>'plain')::boolean WHERE "commissionsPlain" IS NULL AND "commissions" IS NOT NULL AND jsonb_typeof("terms"->'commissions') IN ('string', 'number') AND "commissions" = btrim("terms"->>'commissions') AND jsonb_typeof("figures"->'commissions') = 'object' AND jsonb_typeof("figures"->'commissions'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "freeRentValue" = ("figures"->'freeRent'->>'value')::numeric, "freeRentUnit" = "figures"->'freeRent'->>'unit' WHERE "freeRentValue" IS NULL AND "freeRentUnit" IS NULL AND "freeRent" IS NOT NULL AND jsonb_typeof("terms"->'freeRent') IN ('string', 'number') AND "freeRent" = btrim("terms"->>'freeRent') AND jsonb_typeof("figures"->'freeRent') = 'object' AND "figures"->'freeRent'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'freeRent'->'value') = 'number' THEN ("figures"->'freeRent'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "freeRentPlain" = ("figures"->'freeRent'->>'plain')::boolean WHERE "freeRentPlain" IS NULL AND "freeRent" IS NOT NULL AND jsonb_typeof("terms"->'freeRent') IN ('string', 'number') AND "freeRent" = btrim("terms"->>'freeRent') AND jsonb_typeof("figures"->'freeRent') = 'object' AND jsonb_typeof("figures"->'freeRent'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "tiAllowanceValue" = ("figures"->'tiAllowance'->>'value')::numeric, "tiAllowanceUnit" = "figures"->'tiAllowance'->>'unit' WHERE "tiAllowanceValue" IS NULL AND "tiAllowanceUnit" IS NULL AND "tiAllowance" IS NOT NULL AND jsonb_typeof("terms"->'tiAllowance') IN ('string', 'number') AND "tiAllowance" = btrim("terms"->>'tiAllowance') AND jsonb_typeof("figures"->'tiAllowance') = 'object' AND "figures"->'tiAllowance'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'tiAllowance'->'value') = 'number' THEN ("figures"->'tiAllowance'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "tiAllowancePlain" = ("figures"->'tiAllowance'->>'plain')::boolean WHERE "tiAllowancePlain" IS NULL AND "tiAllowance" IS NOT NULL AND jsonb_typeof("terms"->'tiAllowance') IN ('string', 'number') AND "tiAllowance" = btrim("terms"->>'tiAllowance') AND jsonb_typeof("figures"->'tiAllowance') = 'object' AND jsonb_typeof("figures"->'tiAllowance'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "annualIncreaseValue" = ("figures"->'annualIncrease'->>'value')::numeric, "annualIncreaseUnit" = "figures"->'annualIncrease'->>'unit' WHERE "annualIncreaseValue" IS NULL AND "annualIncreaseUnit" IS NULL AND "annualIncrease" IS NOT NULL AND jsonb_typeof("terms"->'annualIncrease') IN ('string', 'number') AND "annualIncrease" = btrim("terms"->>'annualIncrease') AND jsonb_typeof("figures"->'annualIncrease') = 'object' AND "figures"->'annualIncrease'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'annualIncrease'->'value') = 'number' THEN ("figures"->'annualIncrease'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "annualIncreasePlain" = ("figures"->'annualIncrease'->>'plain')::boolean WHERE "annualIncreasePlain" IS NULL AND "annualIncrease" IS NOT NULL AND jsonb_typeof("terms"->'annualIncrease') IN ('string', 'number') AND "annualIncrease" = btrim("terms"->>'annualIncrease') AND jsonb_typeof("figures"->'annualIncrease') = 'object' AND jsonb_typeof("figures"->'annualIncrease'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "purchasePriceValue" = ("figures"->'purchasePrice'->>'value')::numeric, "purchasePriceUnit" = "figures"->'purchasePrice'->>'unit' WHERE "purchasePriceValue" IS NULL AND "purchasePriceUnit" IS NULL AND "purchasePrice" IS NOT NULL AND jsonb_typeof("terms"->'purchasePrice') IN ('string', 'number') AND "purchasePrice" = btrim("terms"->>'purchasePrice') AND jsonb_typeof("figures"->'purchasePrice') = 'object' AND "figures"->'purchasePrice'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'purchasePrice'->'value') = 'number' THEN ("figures"->'purchasePrice'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "purchasePricePlain" = ("figures"->'purchasePrice'->>'plain')::boolean WHERE "purchasePricePlain" IS NULL AND "purchasePrice" IS NOT NULL AND jsonb_typeof("terms"->'purchasePrice') IN ('string', 'number') AND "purchasePrice" = btrim("terms"->>'purchasePrice') AND jsonb_typeof("figures"->'purchasePrice') = 'object' AND jsonb_typeof("figures"->'purchasePrice'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "inspectionDaysValue" = ("figures"->'inspectionDays'->>'value')::numeric, "inspectionDaysUnit" = "figures"->'inspectionDays'->>'unit' WHERE "inspectionDaysValue" IS NULL AND "inspectionDaysUnit" IS NULL AND "inspectionDays" IS NOT NULL AND jsonb_typeof("terms"->'inspectionDays') IN ('string', 'number') AND "inspectionDays" = btrim("terms"->>'inspectionDays') AND jsonb_typeof("figures"->'inspectionDays') = 'object' AND "figures"->'inspectionDays'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'inspectionDays'->'value') = 'number' THEN ("figures"->'inspectionDays'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "inspectionDaysPlain" = ("figures"->'inspectionDays'->>'plain')::boolean WHERE "inspectionDaysPlain" IS NULL AND "inspectionDays" IS NOT NULL AND jsonb_typeof("terms"->'inspectionDays') IN ('string', 'number') AND "inspectionDays" = btrim("terms"->>'inspectionDays') AND jsonb_typeof("figures"->'inspectionDays') = 'object' AND jsonb_typeof("figures"->'inspectionDays'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "titleAndSurveyValue" = ("figures"->'titleAndSurvey'->>'value')::numeric, "titleAndSurveyUnit" = "figures"->'titleAndSurvey'->>'unit' WHERE "titleAndSurveyValue" IS NULL AND "titleAndSurveyUnit" IS NULL AND "titleAndSurvey" IS NOT NULL AND jsonb_typeof("terms"->'titleAndSurvey') IN ('string', 'number') AND "titleAndSurvey" = btrim("terms"->>'titleAndSurvey') AND jsonb_typeof("figures"->'titleAndSurvey') = 'object' AND "figures"->'titleAndSurvey'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'titleAndSurvey'->'value') = 'number' THEN ("figures"->'titleAndSurvey'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "titleAndSurveyPlain" = ("figures"->'titleAndSurvey'->>'plain')::boolean WHERE "titleAndSurveyPlain" IS NULL AND "titleAndSurvey" IS NOT NULL AND jsonb_typeof("terms"->'titleAndSurvey') IN ('string', 'number') AND "titleAndSurvey" = btrim("terms"->>'titleAndSurvey') AND jsonb_typeof("figures"->'titleAndSurvey') = 'object' AND jsonb_typeof("figures"->'titleAndSurvey'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "closingCostValue" = ("figures"->'closingCost'->>'value')::numeric, "closingCostUnit" = "figures"->'closingCost'->>'unit' WHERE "closingCostValue" IS NULL AND "closingCostUnit" IS NULL AND "closingCost" IS NOT NULL AND jsonb_typeof("terms"->'closingCost') IN ('string', 'number') AND "closingCost" = btrim("terms"->>'closingCost') AND jsonb_typeof("figures"->'closingCost') = 'object' AND "figures"->'closingCost'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'closingCost'->'value') = 'number' THEN ("figures"->'closingCost'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "closingCostPlain" = ("figures"->'closingCost'->>'plain')::boolean WHERE "closingCostPlain" IS NULL AND "closingCost" IS NOT NULL AND jsonb_typeof("terms"->'closingCost') IN ('string', 'number') AND "closingCost" = btrim("terms"->>'closingCost') AND jsonb_typeof("figures"->'closingCost') = 'object' AND jsonb_typeof("figures"->'closingCost'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "earnestMoneyValue" = ("figures"->'earnestMoney'->>'value')::numeric, "earnestMoneyUnit" = "figures"->'earnestMoney'->>'unit' WHERE "earnestMoneyValue" IS NULL AND "earnestMoneyUnit" IS NULL AND "earnestMoney" IS NOT NULL AND jsonb_typeof("terms"->'earnestMoney') IN ('string', 'number') AND "earnestMoney" = btrim("terms"->>'earnestMoney') AND jsonb_typeof("figures"->'earnestMoney') = 'object' AND "figures"->'earnestMoney'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'earnestMoney'->'value') = 'number' THEN ("figures"->'earnestMoney'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "earnestMoneyPlain" = ("figures"->'earnestMoney'->>'plain')::boolean WHERE "earnestMoneyPlain" IS NULL AND "earnestMoney" IS NOT NULL AND jsonb_typeof("terms"->'earnestMoney') IN ('string', 'number') AND "earnestMoney" = btrim("terms"->>'earnestMoney') AND jsonb_typeof("figures"->'earnestMoney') = 'object' AND jsonb_typeof("figures"->'earnestMoney'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "earnestMoneyIncreasedValue" = ("figures"->'earnestMoneyIncreased'->>'value')::numeric, "earnestMoneyIncreasedUnit" = "figures"->'earnestMoneyIncreased'->>'unit' WHERE "earnestMoneyIncreasedValue" IS NULL AND "earnestMoneyIncreasedUnit" IS NULL AND "earnestMoneyIncreased" IS NOT NULL AND jsonb_typeof("terms"->'earnestMoneyIncreased') IN ('string', 'number') AND "earnestMoneyIncreased" = btrim("terms"->>'earnestMoneyIncreased') AND jsonb_typeof("figures"->'earnestMoneyIncreased') = 'object' AND "figures"->'earnestMoneyIncreased'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'earnestMoneyIncreased'->'value') = 'number' THEN ("figures"->'earnestMoneyIncreased'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "earnestMoneyIncreasedPlain" = ("figures"->'earnestMoneyIncreased'->>'plain')::boolean WHERE "earnestMoneyIncreasedPlain" IS NULL AND "earnestMoneyIncreased" IS NOT NULL AND jsonb_typeof("terms"->'earnestMoneyIncreased') IN ('string', 'number') AND "earnestMoneyIncreased" = btrim("terms"->>'earnestMoneyIncreased') AND jsonb_typeof("figures"->'earnestMoneyIncreased') = 'object' AND jsonb_typeof("figures"->'earnestMoneyIncreased'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "closingDaysValue" = ("figures"->'closingDays'->>'value')::numeric, "closingDaysUnit" = "figures"->'closingDays'->>'unit' WHERE "closingDaysValue" IS NULL AND "closingDaysUnit" IS NULL AND "closingDays" IS NOT NULL AND jsonb_typeof("terms"->'closingDays') IN ('string', 'number') AND "closingDays" = btrim("terms"->>'closingDays') AND jsonb_typeof("figures"->'closingDays') = 'object' AND "figures"->'closingDays'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'closingDays'->'value') = 'number' THEN ("figures"->'closingDays'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "closingDaysOn" = to_date("figures"->'closingDays'->>'value', 'YYYYMMDD') WHERE "closingDaysOn" IS NULL AND "closingDaysValue" IS NULL AND "closingDays" IS NOT NULL AND jsonb_typeof("terms"->'closingDays') IN ('string', 'number') AND "closingDays" = btrim("terms"->>'closingDays') AND jsonb_typeof("figures"->'closingDays') = 'object' AND "figures"->'closingDays'->>'unit' = 'date' AND jsonb_typeof("figures"->'closingDays'->'value') = 'number' AND (CASE WHEN "figures"->'closingDays'->>'value' ~ '^[1-9][0-9]{3}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr("figures"->'closingDays'->>'value', 1, 4)::int, substr("figures"->'closingDays'->>'value', 5, 2)::int, 1) + (substr("figures"->'closingDays'->>'value', 7, 2)::int - 1), 'YYYYMMDD') = "figures"->'closingDays'->>'value' ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "closingDaysPlain" = ("figures"->'closingDays'->>'plain')::boolean WHERE "closingDaysPlain" IS NULL AND "closingDays" IS NOT NULL AND jsonb_typeof("terms"->'closingDays') IN ('string', 'number') AND "closingDays" = btrim("terms"->>'closingDays') AND jsonb_typeof("figures"->'closingDays') = 'object' AND jsonb_typeof("figures"->'closingDays'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "exclusivityDaysValue" = ("figures"->'exclusivityDays'->>'value')::numeric, "exclusivityDaysUnit" = "figures"->'exclusivityDays'->>'unit' WHERE "exclusivityDaysValue" IS NULL AND "exclusivityDaysUnit" IS NULL AND "exclusivityDays" IS NOT NULL AND jsonb_typeof("terms"->'exclusivityDays') IN ('string', 'number') AND "exclusivityDays" = btrim("terms"->>'exclusivityDays') AND jsonb_typeof("figures"->'exclusivityDays') = 'object' AND "figures"->'exclusivityDays'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'exclusivityDays'->'value') = 'number' THEN ("figures"->'exclusivityDays'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "exclusivityDaysPlain" = ("figures"->'exclusivityDays'->>'plain')::boolean WHERE "exclusivityDaysPlain" IS NULL AND "exclusivityDays" IS NOT NULL AND jsonb_typeof("terms"->'exclusivityDays') IN ('string', 'number') AND "exclusivityDays" = btrim("terms"->>'exclusivityDays') AND jsonb_typeof("figures"->'exclusivityDays') = 'object' AND jsonb_typeof("figures"->'exclusivityDays'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "commissionValue" = ("figures"->'commission'->>'value')::numeric, "commissionUnit" = "figures"->'commission'->>'unit' WHERE "commissionValue" IS NULL AND "commissionUnit" IS NULL AND "commission" IS NOT NULL AND jsonb_typeof("terms"->'commission') IN ('string', 'number') AND "commission" = btrim("terms"->>'commission') AND jsonb_typeof("figures"->'commission') = 'object' AND "figures"->'commission'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'commission'->'value') = 'number' THEN ("figures"->'commission'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "commissionPlain" = ("figures"->'commission'->>'plain')::boolean WHERE "commissionPlain" IS NULL AND "commission" IS NOT NULL AND jsonb_typeof("terms"->'commission') IN ('string', 'number') AND "commission" = btrim("terms"->>'commission') AND jsonb_typeof("figures"->'commission') = 'object' AND jsonb_typeof("figures"->'commission'->'plain') = 'boolean';
--> statement-breakpoint
UPDATE "dealTerms" SET "offerExpiresValue" = ("figures"->'offerExpires'->>'value')::numeric, "offerExpiresUnit" = "figures"->'offerExpires'->>'unit' WHERE "offerExpiresValue" IS NULL AND "offerExpiresUnit" IS NULL AND "offerExpires" IS NOT NULL AND jsonb_typeof("terms"->'offerExpires') IN ('string', 'number') AND "offerExpires" = btrim("terms"->>'offerExpires') AND jsonb_typeof("figures"->'offerExpires') = 'object' AND "figures"->'offerExpires'->>'unit' IN ('usd', 'usd_per_sf', 'usd_per_sf_month', 'usd_per_sf_year', 'usd_per_month', 'usd_per_year', 'months', 'sf', 'percent', 'days') AND (CASE WHEN jsonb_typeof("figures"->'offerExpires'->'value') = 'number' THEN ("figures"->'offerExpires'->>'value')::numeric >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "offerExpiresOn" = to_date("figures"->'offerExpires'->>'value', 'YYYYMMDD') WHERE "offerExpiresOn" IS NULL AND "offerExpiresValue" IS NULL AND "offerExpires" IS NOT NULL AND jsonb_typeof("terms"->'offerExpires') IN ('string', 'number') AND "offerExpires" = btrim("terms"->>'offerExpires') AND jsonb_typeof("figures"->'offerExpires') = 'object' AND "figures"->'offerExpires'->>'unit' = 'date' AND jsonb_typeof("figures"->'offerExpires'->'value') = 'number' AND (CASE WHEN "figures"->'offerExpires'->>'value' ~ '^[1-9][0-9]{3}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr("figures"->'offerExpires'->>'value', 1, 4)::int, substr("figures"->'offerExpires'->>'value', 5, 2)::int, 1) + (substr("figures"->'offerExpires'->>'value', 7, 2)::int - 1), 'YYYYMMDD') = "figures"->'offerExpires'->>'value' ELSE false END);
--> statement-breakpoint
UPDATE "dealTerms" SET "offerExpiresPlain" = ("figures"->'offerExpires'->>'plain')::boolean WHERE "offerExpiresPlain" IS NULL AND "offerExpires" IS NOT NULL AND jsonb_typeof("terms"->'offerExpires') IN ('string', 'number') AND "offerExpires" = btrim("terms"->>'offerExpires') AND jsonb_typeof("figures"->'offerExpires') = 'object' AND jsonb_typeof("figures"->'offerExpires'->'plain') = 'boolean';
--> statement-breakpoint
INSERT INTO "dealTermChanges" ("businessId", "dealTermId", "position", "field", "label", "fromWords", "toWords", "removed")
SELECT t."businessId", t."id", (e.n - 1)::int, btrim(e.v->>'field'),
  CASE WHEN jsonb_typeof(e.v->'label') = 'string' AND btrim(e.v->>'label') <> '' THEN e.v->>'label' ELSE NULL END,
  CASE WHEN jsonb_typeof(e.v->'from') IN ('string', 'number') THEN e.v->>'from' ELSE NULL END,
  CASE WHEN jsonb_typeof(e.v->'to') IN ('string', 'number') THEN e.v->>'to' ELSE NULL END,
  COALESCE(jsonb_typeof(e.v->'removed') = 'boolean' AND (e.v->>'removed')::boolean, false)
FROM "dealTerms" t, jsonb_array_elements(t."changes") WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(t."changes") = 'array' AND jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'field') = 'string' AND btrim(e.v->>'field') <> ''
  AND (NOT (e.v ? 'from') OR jsonb_typeof(e.v->'from') IN ('string', 'number', 'null')) AND (NOT (e.v ? 'to') OR jsonb_typeof(e.v->'to') IN ('string', 'number', 'null')) AND (NOT (e.v ? 'label') OR jsonb_typeof(e.v->'label') IN ('string', 'number', 'null')) AND (NOT (e.v ? 'removed') OR jsonb_typeof(e.v->'removed') IN ('boolean', 'null'))
ON CONFLICT ("dealTermId", "position") DO NOTHING;
--> statement-breakpoint
DO $$
DECLARE
  r record;
  n integer;
  total integer := 0;
BEGIN
  n := 0;
  FOR r IN SELECT t."id", e.key, e.value FROM "dealTerms" t, jsonb_each(CASE WHEN jsonb_typeof(t."terms") = 'object' THEN t."terms" ELSE '{}'::jsonb END) e
    WHERE NOT (e.value IS NULL OR jsonb_typeof(e.value) = 'null' OR (jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') = '') OR e.value = '{}'::jsonb OR e.value = '[]'::jsonb) AND (e.key NOT IN ('premises', 'use', 'term', 'optionPeriod', 'baseRate', 'operatingExpenses', 'securityDeposit', 'optionRate', 'rentalCommencement', 'deliveryOfPremises', 'lessorWork', 'conditionOfPremises', 'commissions', 'freeRent', 'tiAllowance', 'annualIncrease', 'commissionPaidBy', 'assignment', 'equipment', 'purchasePrice', 'inspectionDays', 'titleAndSurvey', 'closingCost', 'earnestMoney', 'earnestMoneyIncreased', 'closingDays', 'titleCompany', 'exclusivityDays', 'commission', 'offerExpires') OR (CASE e.key WHEN 'premises' THEN t."premises" WHEN 'use' THEN t."use" WHEN 'term' THEN t."term" WHEN 'optionPeriod' THEN t."optionPeriod" WHEN 'baseRate' THEN t."baseRate" WHEN 'operatingExpenses' THEN t."operatingExpenses" WHEN 'securityDeposit' THEN t."securityDeposit" WHEN 'optionRate' THEN t."optionRate" WHEN 'rentalCommencement' THEN t."rentalCommencement" WHEN 'deliveryOfPremises' THEN t."deliveryOfPremises" WHEN 'lessorWork' THEN t."lessorWork" WHEN 'conditionOfPremises' THEN t."conditionOfPremises" WHEN 'commissions' THEN t."commissions" WHEN 'freeRent' THEN t."freeRent" WHEN 'tiAllowance' THEN t."tiAllowance" WHEN 'annualIncrease' THEN t."annualIncrease" WHEN 'commissionPaidBy' THEN t."commissionPaidBy" WHEN 'assignment' THEN t."assignment" WHEN 'equipment' THEN t."equipment" WHEN 'purchasePrice' THEN t."purchasePrice" WHEN 'inspectionDays' THEN t."inspectionDays" WHEN 'titleAndSurvey' THEN t."titleAndSurvey" WHEN 'closingCost' THEN t."closingCost" WHEN 'earnestMoney' THEN t."earnestMoney" WHEN 'earnestMoneyIncreased' THEN t."earnestMoneyIncreased" WHEN 'closingDays' THEN t."closingDays" WHEN 'titleCompany' THEN t."titleCompany" WHEN 'exclusivityDays' THEN t."exclusivityDays" WHEN 'commission' THEN t."commission" WHEN 'offerExpires' THEN t."offerExpires" END) IS NULL) LOOP
    RAISE NOTICE 'leftover dealTerms.terms #%: %', r."id", r.key || ' = ' || r.value::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'dealTerms.terms: % leftover', n;
  total := total + n;
  n := 0;
  FOR r IN SELECT t."id", e.key, e.value FROM "dealTerms" t, jsonb_each(CASE WHEN jsonb_typeof(t."figures") = 'object' THEN t."figures" ELSE '{}'::jsonb END) e
    WHERE NOT (e.value IS NULL OR jsonb_typeof(e.value) = 'null' OR (jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') = '') OR e.value = '{}'::jsonb OR e.value = '[]'::jsonb) AND (
      e.key NOT IN ('premises', 'term', 'optionPeriod', 'baseRate', 'operatingExpenses', 'securityDeposit', 'optionRate', 'rentalCommencement', 'deliveryOfPremises', 'commissions', 'freeRent', 'tiAllowance', 'annualIncrease', 'purchasePrice', 'inspectionDays', 'titleAndSurvey', 'closingCost', 'earnestMoney', 'earnestMoneyIncreased', 'closingDays', 'exclusivityDays', 'commission', 'offerExpires')
      OR jsonb_typeof(e.value) <> 'object'
      OR (CASE e.key WHEN 'premises' THEN t."premises" WHEN 'use' THEN t."use" WHEN 'term' THEN t."term" WHEN 'optionPeriod' THEN t."optionPeriod" WHEN 'baseRate' THEN t."baseRate" WHEN 'operatingExpenses' THEN t."operatingExpenses" WHEN 'securityDeposit' THEN t."securityDeposit" WHEN 'optionRate' THEN t."optionRate" WHEN 'rentalCommencement' THEN t."rentalCommencement" WHEN 'deliveryOfPremises' THEN t."deliveryOfPremises" WHEN 'lessorWork' THEN t."lessorWork" WHEN 'conditionOfPremises' THEN t."conditionOfPremises" WHEN 'commissions' THEN t."commissions" WHEN 'freeRent' THEN t."freeRent" WHEN 'tiAllowance' THEN t."tiAllowance" WHEN 'annualIncrease' THEN t."annualIncrease" WHEN 'commissionPaidBy' THEN t."commissionPaidBy" WHEN 'assignment' THEN t."assignment" WHEN 'equipment' THEN t."equipment" WHEN 'purchasePrice' THEN t."purchasePrice" WHEN 'inspectionDays' THEN t."inspectionDays" WHEN 'titleAndSurvey' THEN t."titleAndSurvey" WHEN 'closingCost' THEN t."closingCost" WHEN 'earnestMoney' THEN t."earnestMoney" WHEN 'earnestMoneyIncreased' THEN t."earnestMoneyIncreased" WHEN 'closingDays' THEN t."closingDays" WHEN 'titleCompany' THEN t."titleCompany" WHEN 'exclusivityDays' THEN t."exclusivityDays" WHEN 'commission' THEN t."commission" WHEN 'offerExpires' THEN t."offerExpires" END) IS NULL
      -- beside the same words the round has now (other words there were written since through the round's store, and its
      -- figure with them; the old figure belonged to the old words and is not written over)
      OR ((CASE e.key WHEN 'premises' THEN t."premises" WHEN 'use' THEN t."use" WHEN 'term' THEN t."term" WHEN 'optionPeriod' THEN t."optionPeriod" WHEN 'baseRate' THEN t."baseRate" WHEN 'operatingExpenses' THEN t."operatingExpenses" WHEN 'securityDeposit' THEN t."securityDeposit" WHEN 'optionRate' THEN t."optionRate" WHEN 'rentalCommencement' THEN t."rentalCommencement" WHEN 'deliveryOfPremises' THEN t."deliveryOfPremises" WHEN 'lessorWork' THEN t."lessorWork" WHEN 'conditionOfPremises' THEN t."conditionOfPremises" WHEN 'commissions' THEN t."commissions" WHEN 'freeRent' THEN t."freeRent" WHEN 'tiAllowance' THEN t."tiAllowance" WHEN 'annualIncrease' THEN t."annualIncrease" WHEN 'commissionPaidBy' THEN t."commissionPaidBy" WHEN 'assignment' THEN t."assignment" WHEN 'equipment' THEN t."equipment" WHEN 'purchasePrice' THEN t."purchasePrice" WHEN 'inspectionDays' THEN t."inspectionDays" WHEN 'titleAndSurvey' THEN t."titleAndSurvey" WHEN 'closingCost' THEN t."closingCost" WHEN 'earnestMoney' THEN t."earnestMoney" WHEN 'earnestMoneyIncreased' THEN t."earnestMoneyIncreased" WHEN 'closingDays' THEN t."closingDays" WHEN 'titleCompany' THEN t."titleCompany" WHEN 'exclusivityDays' THEN t."exclusivityDays" WHEN 'commission' THEN t."commission" WHEN 'offerExpires' THEN t."offerExpires" END) = (CASE WHEN jsonb_typeof(t."terms"->e.key) IN ('string', 'number') THEN btrim(t."terms"->>e.key) ELSE NULL END) AND (
        (CASE WHEN e.value->>'unit' = 'date' THEN (CASE e.key WHEN 'rentalCommencement' THEN t."rentalCommencementOn" WHEN 'deliveryOfPremises' THEN t."deliveryOfPremisesOn" WHEN 'closingDays' THEN t."closingDaysOn" WHEN 'offerExpires' THEN t."offerExpiresOn" ELSE NULL END) IS NULL ELSE (CASE e.key WHEN 'premises' THEN t."premisesValue" WHEN 'term' THEN t."termValue" WHEN 'optionPeriod' THEN t."optionPeriodValue" WHEN 'baseRate' THEN t."baseRateValue" WHEN 'operatingExpenses' THEN t."operatingExpensesValue" WHEN 'securityDeposit' THEN t."securityDepositValue" WHEN 'optionRate' THEN t."optionRateValue" WHEN 'rentalCommencement' THEN t."rentalCommencementValue" WHEN 'deliveryOfPremises' THEN t."deliveryOfPremisesValue" WHEN 'commissions' THEN t."commissionsValue" WHEN 'freeRent' THEN t."freeRentValue" WHEN 'tiAllowance' THEN t."tiAllowanceValue" WHEN 'annualIncrease' THEN t."annualIncreaseValue" WHEN 'purchasePrice' THEN t."purchasePriceValue" WHEN 'inspectionDays' THEN t."inspectionDaysValue" WHEN 'titleAndSurvey' THEN t."titleAndSurveyValue" WHEN 'closingCost' THEN t."closingCostValue" WHEN 'earnestMoney' THEN t."earnestMoneyValue" WHEN 'earnestMoneyIncreased' THEN t."earnestMoneyIncreasedValue" WHEN 'closingDays' THEN t."closingDaysValue" WHEN 'exclusivityDays' THEN t."exclusivityDaysValue" WHEN 'commission' THEN t."commissionValue" WHEN 'offerExpires' THEN t."offerExpiresValue" END) IS NULL END)
        OR (jsonb_typeof(e.value->'basis') = 'string' AND btrim(e.value->>'basis') <> '' AND (CASE e.key WHEN 'baseRate' THEN t."baseRateBasis" WHEN 'optionRate' THEN t."optionRateBasis" ELSE NULL END) IS NULL)
        OR (jsonb_typeof(e.value->'plain') = 'boolean' AND (CASE e.key WHEN 'premises' THEN t."premisesPlain" WHEN 'term' THEN t."termPlain" WHEN 'optionPeriod' THEN t."optionPeriodPlain" WHEN 'baseRate' THEN t."baseRatePlain" WHEN 'operatingExpenses' THEN t."operatingExpensesPlain" WHEN 'securityDeposit' THEN t."securityDepositPlain" WHEN 'optionRate' THEN t."optionRatePlain" WHEN 'rentalCommencement' THEN t."rentalCommencementPlain" WHEN 'deliveryOfPremises' THEN t."deliveryOfPremisesPlain" WHEN 'commissions' THEN t."commissionsPlain" WHEN 'freeRent' THEN t."freeRentPlain" WHEN 'tiAllowance' THEN t."tiAllowancePlain" WHEN 'annualIncrease' THEN t."annualIncreasePlain" WHEN 'purchasePrice' THEN t."purchasePricePlain" WHEN 'inspectionDays' THEN t."inspectionDaysPlain" WHEN 'titleAndSurvey' THEN t."titleAndSurveyPlain" WHEN 'closingCost' THEN t."closingCostPlain" WHEN 'earnestMoney' THEN t."earnestMoneyPlain" WHEN 'earnestMoneyIncreased' THEN t."earnestMoneyIncreasedPlain" WHEN 'closingDays' THEN t."closingDaysPlain" WHEN 'exclusivityDays' THEN t."exclusivityDaysPlain" WHEN 'commission' THEN t."commissionPlain" WHEN 'offerExpires' THEN t."offerExpiresPlain" END) IS NULL)))) LOOP
    RAISE NOTICE 'leftover dealTerms.figures #%: %', r."id", r.key || ' = ' || r.value::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'dealTerms.figures: % leftover', n;
  total := total + n;
  n := 0;
  FOR r IN SELECT t."id", t."changes" FROM "dealTerms" t WHERE NOT (t."changes" IS NULL OR jsonb_typeof(t."changes") = 'null' OR (jsonb_typeof(t."changes") = 'string' AND btrim(t."changes" #>> '{}') = '') OR t."changes" = '{}'::jsonb OR t."changes" = '[]'::jsonb) AND jsonb_typeof(t."changes") <> 'array' LOOP
    RAISE NOTICE 'leftover dealTerms.changes #%: %', r."id", r."changes"::text;
    n := n + 1;
  END LOOP;
  FOR r IN SELECT t."id", (e.n - 1)::int AS pos, e.v FROM "dealTerms" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."changes") = 'array' THEN t."changes" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE NOT (e.v IS NULL OR jsonb_typeof(e.v) = 'null' OR (jsonb_typeof(e.v) = 'string' AND btrim(e.v #>> '{}') = '') OR e.v = '{}'::jsonb OR e.v = '[]'::jsonb) AND NOT EXISTS (SELECT 1 FROM "dealTermChanges" c WHERE c."dealTermId" = t."id" AND c."position" = (e.n - 1)::int) LOOP
    RAISE NOTICE 'leftover dealTerms.changes #%: [%] %', r."id", r.pos, r.v::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'dealTerms.changes: % leftover', n;
  total := total + n;
  IF total > 0 THEN
    RAISE EXCEPTION '0050_deal_term_values: % value(s) could not be typed (listed above); nothing was applied', total;
  END IF;
END $$;
