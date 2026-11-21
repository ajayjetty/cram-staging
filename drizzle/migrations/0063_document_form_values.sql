-- A FORM-MADE DOCUMENT'S FIGURES, TYPED (step 6, 10-19; the owner's rule 14): an offering memorandum, an opinion of value, a
-- flyer, an owner statement, each as he gave it on its form (or as the flyer and the statement were made from his records).
-- Run with: npx tsx scripts/db-migrate.ts --only 0063_document_form_values
--
-- Added (one row per document of the kind, its lists one row per item, in order):
--   "deliverableMemoranda" (+ "deliverableMemorandumTenants", "deliverableCapitalWorks"): property, address, asking price, building
--     and land, occupancy, gross scheduled income, recoveries, expenses, notes; the rent roll; the recent capital works
--   "deliverablePhotos": a memorandum's or a flyer's photos, in order, each its mediaAssets row by a real foreign key
--   "deliverableValuations" (+ "deliverableValuationComps"): an opinion of value's facts, its cap rates (double precision[]), its
--     assumptions (vacancy, management, reserves), its income basis, date, list price and why; its comparable sales
--   "deliverableFlyers" (+ "deliverableFlyerHighlights"): what a flyer printed (name, address, lease or sale, rate, size, use,
--     bullets, contact), the bullets he left off, his line; its sidebar facts
--   "deliverableStatements" (+ "deliverableStatementUnits", "deliverableStatementLines", "deliverableStatementRepairs",
--     "deliverableStatementMaintenance"): an owner statement's building and month as printed, owner, manager, fee, opening
--     balance, notes; its units; its income beyond rent and its expenses (one list, "side" other_income | expense, the income
--     first); its repairs; its upcoming maintenance
-- WHY: the code now writes and reads only these (documentValues.ts; deliverablesRouter.ts, flyerWork.ts, ownerStatement.ts write
-- them; deliverablesRead, draftChanges, the "make another like this" form, flyerWork, tenancyReads, tenancyViews, portfolioPacket read them).
--
-- Additive only: new tables. Nothing is dropped, renamed, deleted or rewritten; "inputs" keeps every value (rule 5). Safe to
-- run twice: a row is added only where its place is empty.
--
-- WHAT IS COPIED, by SQL type tests (words as words, a figure only where it is a number, a photo only where it is the same
-- account's): each key of inputs of the kind named, into the column of its own name (above), for kinds offering_memorandum,
-- bov, flyer and property_report.
--
-- LEFTOVERS: the last statement lists every one of these values with no typed home and stops the release unless there are none.
CREATE TABLE IF NOT EXISTS "deliverableMemoranda" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "propertyName" text NOT NULL,
  "address" text NOT NULL,
  "askingPrice" double precision,
  "buildingSf" double precision,
  "landSf" double precision,
  "occupancyPct" double precision,
  "grossScheduledIncome" double precision,
  "expenseRecoveries" double precision,
  "operatingExpenses" double precision,
  "notes" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_memoranda_doc_uq" ON "deliverableMemoranda" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableMemoranda" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableMemoranda_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableMemoranda" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableMemoranda" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableMemoranda_tenant" ON "deliverableMemoranda";
--> statement-breakpoint
CREATE POLICY "deliverableMemoranda_tenant" ON "deliverableMemoranda" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableMemorandumTenants" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "name" text NOT NULL,
  "sf" double precision,
  "leaseType" text,
  "expiry" text,
  "annualRent" double precision,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_memorandum_tenants_place_uq" ON "deliverableMemorandumTenants" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableMemorandumTenants" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableMemorandumTenants_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableMemorandumTenants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableMemorandumTenants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableMemorandumTenants_tenant" ON "deliverableMemorandumTenants";
--> statement-breakpoint
CREATE POLICY "deliverableMemorandumTenants_tenant" ON "deliverableMemorandumTenants" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableCapitalWorks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "year" text,
  "title" text NOT NULL,
  "detail" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_capital_works_place_uq" ON "deliverableCapitalWorks" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableCapitalWorks" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableCapitalWorks_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableCapitalWorks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableCapitalWorks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableCapitalWorks_tenant" ON "deliverableCapitalWorks";
--> statement-breakpoint
CREATE POLICY "deliverableCapitalWorks_tenant" ON "deliverableCapitalWorks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverablePhotos" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "mediaAssetId" integer NOT NULL REFERENCES "mediaAssets"("id"),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_photos_place_uq" ON "deliverablePhotos" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverablePhotos" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverablePhotos_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverablePhotos" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverablePhotos" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverablePhotos_tenant" ON "deliverablePhotos";
--> statement-breakpoint
CREATE POLICY "deliverablePhotos_tenant" ON "deliverablePhotos" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableValuations" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "propertyName" text NOT NULL,
  "address" text NOT NULL,
  "ownerName" text,
  "propertyType" text,
  "buildingSf" double precision,
  "landSf" double precision,
  "yearBuilt" text,
  "occupancyPct" double precision,
  "tenantCount" double precision,
  "grossScheduledIncome" double precision,
  "expenseRecoveries" double precision,
  "otherIncome" double precision,
  "operatingExpenses" double precision,
  "capRates" double precision[],
  "vacancyPct" double precision,
  "managementPct" double precision,
  "reservesPerSf" double precision,
  "noiBasis" varchar(16),
  "effectiveDate" text,
  "recommendedListPrice" double precision,
  "listPriceRationale" text,
  "notes" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_valuations_doc_uq" ON "deliverableValuations" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableValuations" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableValuations_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableValuations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableValuations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableValuations_tenant" ON "deliverableValuations";
--> statement-breakpoint
CREATE POLICY "deliverableValuations_tenant" ON "deliverableValuations" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableValuationComps" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "address" text NOT NULL,
  "saleDate" text,
  "salePrice" double precision,
  "buildingSf" double precision,
  "capRatePct" double precision,
  "adjustmentPct" double precision,
  "adjustmentNote" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_valuation_comps_place_uq" ON "deliverableValuationComps" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableValuationComps" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableValuationComps_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableValuationComps" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableValuationComps" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableValuationComps_tenant" ON "deliverableValuationComps";
--> statement-breakpoint
CREATE POLICY "deliverableValuationComps_tenant" ON "deliverableValuationComps" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableFlyers" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "propertyName" text NOT NULL,
  "address" text NOT NULL,
  "purpose" varchar(12),
  "askingPrice" text,
  "availableSf" text,
  "propertyType" text,
  "features" text[],
  "leaveOff" text[],
  "contactName" text,
  "contactPhone" text,
  "contactEmail" text,
  "licenseNumber" text,
  "notes" text,
  "look" varchar(40),
  "headline" text,
  "blurb" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_flyers_doc_uq" ON "deliverableFlyers" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableFlyers" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableFlyers_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableFlyers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableFlyers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableFlyers_tenant" ON "deliverableFlyers";
--> statement-breakpoint
CREATE POLICY "deliverableFlyers_tenant" ON "deliverableFlyers" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableFlyerHighlights" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "label" text NOT NULL,
  "value" text NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_flyer_highlights_place_uq" ON "deliverableFlyerHighlights" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableFlyerHighlights" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableFlyerHighlights_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableFlyerHighlights" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableFlyerHighlights" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableFlyerHighlights_tenant" ON "deliverableFlyerHighlights";
--> statement-breakpoint
CREATE POLICY "deliverableFlyerHighlights_tenant" ON "deliverableFlyerHighlights" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableStatements" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "propertyName" text NOT NULL,
  "address" text NOT NULL,
  "periodLabel" text NOT NULL,
  "landlordName" text,
  "managerName" text,
  "managementFeePct" double precision,
  "managementFeeFlat" double precision,
  "openingBalance" double precision,
  "notes" text,
  "rentDue" double precision,
  "rentCollected" double precision,
  "arrears" double precision,
  "collectionRatePct" double precision,
  "otherIncomeTotal" double precision,
  "grossIncome" double precision,
  "expensesTotal" double precision,
  "repairsCost" double precision,
  "managementFee" double precision,
  "totalOut" double precision,
  "netToOwner" double precision,
  "closingBalance" double precision,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_statements_doc_uq" ON "deliverableStatements" ("deliverableId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableStatements" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableStatements_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableStatements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableStatements" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableStatements_tenant" ON "deliverableStatements";
--> statement-breakpoint
CREATE POLICY "deliverableStatements_tenant" ON "deliverableStatements" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableStatementUnits" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "unit" text NOT NULL,
  "tenant" text,
  "rentDue" double precision,
  "rentPaid" double precision,
  "leaseExpiry" text,
  "status" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_statement_units_place_uq" ON "deliverableStatementUnits" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableStatementUnits" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableStatementUnits_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableStatementUnits" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableStatementUnits" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableStatementUnits_tenant" ON "deliverableStatementUnits";
--> statement-breakpoint
CREATE POLICY "deliverableStatementUnits_tenant" ON "deliverableStatementUnits" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableStatementLines" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "side" varchar(16) NOT NULL,
  "label" text NOT NULL,
  "amount" double precision NOT NULL,
  "date" text,
  "note" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_statement_lines_place_uq" ON "deliverableStatementLines" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableStatementLines" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableStatementLines_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableStatementLines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableStatementLines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableStatementLines_tenant" ON "deliverableStatementLines";
--> statement-breakpoint
CREATE POLICY "deliverableStatementLines_tenant" ON "deliverableStatementLines" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableStatementRepairs" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "date" text,
  "description" text NOT NULL,
  "cost" double precision,
  "vendor" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_statement_repairs_place_uq" ON "deliverableStatementRepairs" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableStatementRepairs" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableStatementRepairs_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableStatementRepairs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableStatementRepairs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableStatementRepairs_tenant" ON "deliverableStatementRepairs";
--> statement-breakpoint
CREATE POLICY "deliverableStatementRepairs_tenant" ON "deliverableStatementRepairs" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableStatementMaintenance" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "description" text NOT NULL,
  "urgency" varchar(12),
  "estimate" double precision,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_statement_maintenance_place_uq" ON "deliverableStatementMaintenance" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableStatementMaintenance" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableStatementMaintenance_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableStatementMaintenance" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableStatementMaintenance" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableStatementMaintenance_tenant" ON "deliverableStatementMaintenance";
--> statement-breakpoint
CREATE POLICY "deliverableStatementMaintenance_tenant" ON "deliverableStatementMaintenance" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
INSERT INTO "deliverableMemoranda" ("businessId", "deliverableId", "propertyName", "address", "askingPrice", "buildingSf", "landSf", "occupancyPct", "grossScheduledIncome", "expenseRecoveries", "operatingExpenses", "notes")
SELECT d."businessId", d.id, (CASE WHEN jsonb_typeof(d."inputs"->'propertyName') = 'string' THEN d."inputs"->'propertyName' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'address') = 'string' THEN d."inputs"->'address' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'askingPrice') = 'number' THEN (d."inputs"->'askingPrice' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'buildingSf') = 'number' THEN (d."inputs"->'buildingSf' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'landSf') = 'number' THEN (d."inputs"->'landSf' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'occupancyPct') = 'number' THEN (d."inputs"->'occupancyPct' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'grossScheduledIncome') = 'number' THEN (d."inputs"->'grossScheduledIncome' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'expenseRecoveries') = 'number' THEN (d."inputs"->'expenseRecoveries' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'operatingExpenses') = 'number' THEN (d."inputs"->'operatingExpenses' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'notes') = 'string' THEN d."inputs"->'notes' #>> '{}' END)
FROM "deliverables" d WHERE d."kind" IN ('offering_memorandum') AND (CASE WHEN jsonb_typeof(d."inputs"->'propertyName') = 'string' THEN d."inputs"->'propertyName' #>> '{}' END) IS NOT NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'address') = 'string' THEN d."inputs"->'address' #>> '{}' END) IS NOT NULL
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableMemorandumTenants" ("businessId", "deliverableId", "position", "name", "sf", "leaseType", "expiry", "annualRent")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'name')) = 'string' THEN (e.v->'name') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'sf')) = 'number' THEN ((e.v->'sf') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'leaseType')) = 'string' THEN (e.v->'leaseType') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'expiry')) = 'string' THEN (e.v->'expiry') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'annualRent')) = 'number' THEN ((e.v->'annualRent') #>> '{}')::double precision END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'tenants') = 'array' THEN d."inputs"->'tenants' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('offering_memorandum') AND jsonb_typeof(e.v) = 'object' AND (CASE WHEN jsonb_typeof((e.v->'name')) = 'string' THEN (e.v->'name') #>> '{}' END) IS NOT NULL AND true
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableCapitalWorks" ("businessId", "deliverableId", "position", "year", "title", "detail")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'year')) = 'string' THEN (e.v->'year') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'title')) = 'string' THEN (e.v->'title') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'detail')) = 'string' THEN (e.v->'detail') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'capitalImprovements') = 'array' THEN d."inputs"->'capitalImprovements' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('offering_memorandum') AND jsonb_typeof(e.v) = 'object' AND (CASE WHEN jsonb_typeof((e.v->'title')) = 'string' THEN (e.v->'title') #>> '{}' END) IS NOT NULL AND true
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverablePhotos" ("businessId", "deliverableId", "position", "mediaAssetId")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'photoAssetIds') = 'array' THEN d."inputs"->'photoAssetIds' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('offering_memorandum') AND (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "mediaAssets" x WHERE x.id = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND x."businessId" = d."businessId")
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableValuations" ("businessId", "deliverableId", "propertyName", "address", "ownerName", "propertyType", "buildingSf", "landSf", "yearBuilt", "occupancyPct", "tenantCount", "grossScheduledIncome", "expenseRecoveries", "otherIncome", "operatingExpenses", "capRates", "noiBasis", "effectiveDate", "recommendedListPrice", "listPriceRationale", "notes")
SELECT d."businessId", d.id, (CASE WHEN jsonb_typeof(d."inputs"->'propertyName') = 'string' THEN d."inputs"->'propertyName' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'address') = 'string' THEN d."inputs"->'address' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'ownerName') = 'string' THEN d."inputs"->'ownerName' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'propertyType') = 'string' THEN d."inputs"->'propertyType' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'buildingSf') = 'number' THEN (d."inputs"->'buildingSf' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'landSf') = 'number' THEN (d."inputs"->'landSf' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'yearBuilt') = 'string' THEN d."inputs"->'yearBuilt' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'occupancyPct') = 'number' THEN (d."inputs"->'occupancyPct' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'tenantCount') = 'number' THEN (d."inputs"->'tenantCount' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'grossScheduledIncome') = 'number' THEN (d."inputs"->'grossScheduledIncome' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'expenseRecoveries') = 'number' THEN (d."inputs"->'expenseRecoveries' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'otherIncome') = 'number' THEN (d."inputs"->'otherIncome' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'operatingExpenses') = 'number' THEN (d."inputs"->'operatingExpenses' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'capRates') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d."inputs"->'capRates') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'number') THEN ARRAY(SELECT (na.nv #>> '{}')::double precision FROM jsonb_array_elements(d."inputs"->'capRates') WITH ORDINALITY na(nv, nord) ORDER BY na.nord) END), (CASE WHEN jsonb_typeof(d."inputs"->'noiBasis') = 'string' THEN d."inputs"->'noiBasis' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'effectiveDate') = 'string' THEN d."inputs"->'effectiveDate' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'recommendedListPrice') = 'number' THEN (d."inputs"->'recommendedListPrice' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'listPriceRationale') = 'string' THEN d."inputs"->'listPriceRationale' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'notes') = 'string' THEN d."inputs"->'notes' #>> '{}' END)
FROM "deliverables" d WHERE d."kind" IN ('bov') AND (CASE WHEN jsonb_typeof(d."inputs"->'propertyName') = 'string' THEN d."inputs"->'propertyName' #>> '{}' END) IS NOT NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'address') = 'string' THEN d."inputs"->'address' #>> '{}' END) IS NOT NULL
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
UPDATE "deliverableValuations" o SET "vacancyPct" = (CASE WHEN jsonb_typeof((d."inputs"->'assumptions'->'vacancyPct')) = 'number' THEN ((d."inputs"->'assumptions'->'vacancyPct') #>> '{}')::double precision END), "managementPct" = (CASE WHEN jsonb_typeof((d."inputs"->'assumptions'->'managementPct')) = 'number' THEN ((d."inputs"->'assumptions'->'managementPct') #>> '{}')::double precision END),
  "reservesPerSf" = (CASE WHEN jsonb_typeof((d."inputs"->'assumptions'->'reservesPerSf')) = 'number' THEN ((d."inputs"->'assumptions'->'reservesPerSf') #>> '{}')::double precision END)
FROM "deliverables" d WHERE o."deliverableId" = d.id AND jsonb_typeof(d."inputs"->'assumptions') = 'object'
  AND o."vacancyPct" IS NULL AND o."managementPct" IS NULL AND o."reservesPerSf" IS NULL;
--> statement-breakpoint
INSERT INTO "deliverableValuationComps" ("businessId", "deliverableId", "position", "address", "saleDate", "salePrice", "buildingSf", "capRatePct", "adjustmentPct", "adjustmentNote")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'address')) = 'string' THEN (e.v->'address') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'saleDate')) = 'string' THEN (e.v->'saleDate') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'salePrice')) = 'number' THEN ((e.v->'salePrice') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'buildingSf')) = 'number' THEN ((e.v->'buildingSf') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'capRatePct')) = 'number' THEN ((e.v->'capRatePct') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'adjustmentPct')) = 'number' THEN ((e.v->'adjustmentPct') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'adjustmentNote')) = 'string' THEN (e.v->'adjustmentNote') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'comps') = 'array' THEN d."inputs"->'comps' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('bov') AND jsonb_typeof(e.v) = 'object' AND (CASE WHEN jsonb_typeof((e.v->'address')) = 'string' THEN (e.v->'address') #>> '{}' END) IS NOT NULL AND true
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableFlyers" ("businessId", "deliverableId", "propertyName", "address", "purpose", "askingPrice", "availableSf", "propertyType", "features", "leaveOff", "contactName", "contactPhone", "contactEmail", "licenseNumber", "notes")
SELECT d."businessId", d.id, (CASE WHEN jsonb_typeof(d."inputs"->'propertyName') = 'string' THEN d."inputs"->'propertyName' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'address') = 'string' THEN d."inputs"->'address' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'purpose') = 'string' THEN d."inputs"->'purpose' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'askingPrice') = 'string' THEN d."inputs"->'askingPrice' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'availableSf') = 'string' THEN d."inputs"->'availableSf' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'propertyType') = 'string' THEN d."inputs"->'propertyType' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'features') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d."inputs"->'features') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(d."inputs"->'features') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof(d."inputs"->'leaveOff') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d."inputs"->'leaveOff') xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(d."inputs"->'leaveOff') WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END), (CASE WHEN jsonb_typeof(d."inputs"->'contactName') = 'string' THEN d."inputs"->'contactName' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'contactPhone') = 'string' THEN d."inputs"->'contactPhone' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'contactEmail') = 'string' THEN d."inputs"->'contactEmail' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'licenseNumber') = 'string' THEN d."inputs"->'licenseNumber' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'notes') = 'string' THEN d."inputs"->'notes' #>> '{}' END)
FROM "deliverables" d WHERE d."kind" IN ('flyer') AND (CASE WHEN jsonb_typeof(d."inputs"->'propertyName') = 'string' THEN d."inputs"->'propertyName' #>> '{}' END) IS NOT NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'address') = 'string' THEN d."inputs"->'address' #>> '{}' END) IS NOT NULL
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableFlyerHighlights" ("businessId", "deliverableId", "position", "label", "value")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'label')) = 'string' THEN (e.v->'label') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'value')) = 'string' THEN (e.v->'value') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'highlights') = 'array' THEN d."inputs"->'highlights' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('flyer') AND jsonb_typeof(e.v) = 'object' AND (CASE WHEN jsonb_typeof((e.v->'label')) = 'string' THEN (e.v->'label') #>> '{}' END) IS NOT NULL AND (CASE WHEN jsonb_typeof((e.v->'value')) = 'string' THEN (e.v->'value') #>> '{}' END) IS NOT NULL AND true
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverablePhotos" ("businessId", "deliverableId", "position", "mediaAssetId")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'photoAssetIds') = 'array' THEN d."inputs"->'photoAssetIds' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('flyer') AND (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "mediaAssets" x WHERE x.id = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND x."businessId" = d."businessId")
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableStatements" ("businessId", "deliverableId", "propertyName", "address", "periodLabel", "landlordName", "managerName", "managementFeePct", "managementFeeFlat", "openingBalance", "notes")
SELECT d."businessId", d.id, (CASE WHEN jsonb_typeof(d."inputs"->'propertyName') = 'string' THEN d."inputs"->'propertyName' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'address') = 'string' THEN d."inputs"->'address' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'periodLabel') = 'string' THEN d."inputs"->'periodLabel' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'landlordName') = 'string' THEN d."inputs"->'landlordName' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'managerName') = 'string' THEN d."inputs"->'managerName' #>> '{}' END), (CASE WHEN jsonb_typeof(d."inputs"->'managementFeePct') = 'number' THEN (d."inputs"->'managementFeePct' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'managementFeeFlat') = 'number' THEN (d."inputs"->'managementFeeFlat' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'openingBalance') = 'number' THEN (d."inputs"->'openingBalance' #>> '{}')::double precision END), (CASE WHEN jsonb_typeof(d."inputs"->'notes') = 'string' THEN d."inputs"->'notes' #>> '{}' END)
FROM "deliverables" d WHERE d."kind" IN ('property_report') AND (CASE WHEN jsonb_typeof(d."inputs"->'propertyName') = 'string' THEN d."inputs"->'propertyName' #>> '{}' END) IS NOT NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'address') = 'string' THEN d."inputs"->'address' #>> '{}' END) IS NOT NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'periodLabel') = 'string' THEN d."inputs"->'periodLabel' #>> '{}' END) IS NOT NULL
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableStatementUnits" ("businessId", "deliverableId", "position", "unit", "tenant", "rentDue", "rentPaid", "leaseExpiry", "status")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'unit')) = 'string' THEN (e.v->'unit') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'tenant')) = 'string' THEN (e.v->'tenant') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'rentDue')) = 'number' THEN ((e.v->'rentDue') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'rentPaid')) = 'number' THEN ((e.v->'rentPaid') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'leaseExpiry')) = 'string' THEN (e.v->'leaseExpiry') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'status')) = 'string' THEN (e.v->'status') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'units') = 'array' THEN d."inputs"->'units' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('property_report') AND jsonb_typeof(e.v) = 'object' AND (CASE WHEN jsonb_typeof((e.v->'unit')) = 'string' THEN (e.v->'unit') #>> '{}' END) IS NOT NULL AND true
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableStatementLines" ("businessId", "deliverableId", "position", "side", "label", "amount", "date", "note")
SELECT d."businessId", d.id, (e.n - 1)::int, 'other_income', e.v->>'label', (CASE WHEN jsonb_typeof((e.v->'amount')) = 'number' THEN ((e.v->'amount') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'date')) = 'string' THEN (e.v->'date') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'note')) = 'string' THEN (e.v->'note') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'otherIncome') = 'array' THEN d."inputs"->'otherIncome' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('property_report') AND jsonb_typeof(e.v->'label') = 'string' AND (CASE WHEN jsonb_typeof((e.v->'amount')) = 'number' THEN ((e.v->'amount') #>> '{}')::double precision END) IS NOT NULL
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableStatementLines" ("businessId", "deliverableId", "position", "side", "label", "amount", "date", "note")
SELECT d."businessId", d.id, ((CASE WHEN jsonb_typeof(d."inputs"->'otherIncome') = 'array' THEN jsonb_array_length(d."inputs"->'otherIncome') ELSE 0 END) + e.n - 1)::int, 'expense', e.v->>'label', (CASE WHEN jsonb_typeof((e.v->'amount')) = 'number' THEN ((e.v->'amount') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'date')) = 'string' THEN (e.v->'date') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'note')) = 'string' THEN (e.v->'note') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'expenses') = 'array' THEN d."inputs"->'expenses' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('property_report') AND jsonb_typeof(e.v->'label') = 'string' AND (CASE WHEN jsonb_typeof((e.v->'amount')) = 'number' THEN ((e.v->'amount') #>> '{}')::double precision END) IS NOT NULL
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableStatementRepairs" ("businessId", "deliverableId", "position", "date", "description", "cost", "vendor")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'date')) = 'string' THEN (e.v->'date') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'description')) = 'string' THEN (e.v->'description') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'cost')) = 'number' THEN ((e.v->'cost') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'vendor')) = 'string' THEN (e.v->'vendor') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'repairs') = 'array' THEN d."inputs"->'repairs' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('property_report') AND jsonb_typeof(e.v) = 'object' AND (CASE WHEN jsonb_typeof((e.v->'description')) = 'string' THEN (e.v->'description') #>> '{}' END) IS NOT NULL AND true
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableStatementMaintenance" ("businessId", "deliverableId", "position", "description", "urgency", "estimate")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'description')) = 'string' THEN (e.v->'description') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'urgency')) = 'string' THEN (e.v->'urgency') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'estimate')) = 'number' THEN ((e.v->'estimate') #>> '{}')::double precision END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'maintenance') = 'array' THEN d."inputs"->'maintenance' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('property_report') AND jsonb_typeof(e.v) = 'object' AND (CASE WHEN jsonb_typeof((e.v->'description')) = 'string' THEN (e.v->'description') #>> '{}' END) IS NOT NULL AND coalesce(e.v->>'urgency', 'routine') IN ('urgent', 'soon', 'routine')
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS ──
DO $$
DECLARE
  lo record;
  n integer := 0;
BEGIN
  FOR lo IN
    SELECT * FROM (SELECT d.id, 'offering_memorandum.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableMemoranda" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('offering_memorandum') AND k.key IN ('propertyName', 'address', 'askingPrice', 'buildingSf', 'landSf', 'occupancyPct', 'grossScheduledIncome', 'expenseRecoveries', 'operatingExpenses', 'notes') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'propertyName' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."propertyName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'address' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."address" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'askingPrice' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."askingPrice" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'buildingSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."buildingSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'landSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."landSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'occupancyPct' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."occupancyPct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'grossScheduledIncome' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."grossScheduledIncome" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'expenseRecoveries' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."expenseRecoveries" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'operatingExpenses' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."operatingExpenses" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'notes' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."notes" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q0
    UNION ALL
    SELECT * FROM (SELECT d.id, 'tenants[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'tenants') = 'array' THEN d."inputs"->'tenants' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableMemorandumTenants" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('offering_memorandum') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'name' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."name" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'sf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."sf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'leaseType' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."leaseType" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'expiry' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."expiry" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'annualRent' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."annualRent" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        ELSE true END))) q1
    UNION ALL
    SELECT * FROM (SELECT d.id, 'capitalImprovements[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'capitalImprovements') = 'array' THEN d."inputs"->'capitalImprovements' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableCapitalWorks" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('offering_memorandum') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'year' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."year" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'title' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."title" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'detail' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."detail" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q2
    UNION ALL
    SELECT * FROM (SELECT d.id, 'photoAssetIds[' || (e.n - 1) || ']' AS part, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'photoAssetIds') = 'array' THEN d."inputs"->'photoAssetIds' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      WHERE d."kind" IN ('offering_memorandum') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverablePhotos" p WHERE p."deliverableId" = d.id AND p."position" = (e.n - 1)::int AND p."mediaAssetId" = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END))) q3
    UNION ALL
    SELECT * FROM (SELECT d.id, 'bov.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableValuations" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('bov') AND k.key IN ('propertyName', 'address', 'ownerName', 'propertyType', 'buildingSf', 'landSf', 'yearBuilt', 'occupancyPct', 'tenantCount', 'grossScheduledIncome', 'expenseRecoveries', 'otherIncome', 'operatingExpenses', 'capRates', 'noiBasis', 'effectiveDate', 'recommendedListPrice', 'listPriceRationale', 'notes') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'propertyName' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."propertyName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'address' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."address" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'ownerName' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."ownerName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'propertyType' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."propertyType" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'buildingSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."buildingSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'landSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."landSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'yearBuilt' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."yearBuilt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'occupancyPct' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."occupancyPct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'tenantCount' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."tenantCount" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'grossScheduledIncome' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."grossScheduledIncome" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'expenseRecoveries' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."expenseRecoveries" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'otherIncome' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."otherIncome" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'operatingExpenses' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."operatingExpenses" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'capRates' THEN ((CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'number') THEN ARRAY(SELECT (na.nv #>> '{}')::double precision FROM jsonb_array_elements(k.value) WITH ORDINALITY na(nv, nord) ORDER BY na.nord) END) IS NULL OR o."capRates" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'number') THEN ARRAY(SELECT (na.nv #>> '{}')::double precision FROM jsonb_array_elements(k.value) WITH ORDINALITY na(nv, nord) ORDER BY na.nord) END))
        WHEN 'noiBasis' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."noiBasis" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'effectiveDate' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."effectiveDate" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'recommendedListPrice' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."recommendedListPrice" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'listPriceRationale' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."listPriceRationale" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'notes' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."notes" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q4
    UNION ALL
    SELECT * FROM (SELECT d.id, 'bov.assumptions.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableValuations" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof((d."inputs"->'assumptions')) = 'object' THEN (d."inputs"->'assumptions') ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('bov') AND k.key IN ('vacancyPct', 'managementPct', 'reservesPerSf') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'vacancyPct' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."vacancyPct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'managementPct' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."managementPct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'reservesPerSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."reservesPerSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        ELSE false END)) q5
    UNION ALL
    SELECT * FROM (SELECT d.id, 'comps[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'comps') = 'array' THEN d."inputs"->'comps' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableValuationComps" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('bov') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'address' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."address" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'saleDate' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."saleDate" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'salePrice' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."salePrice" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'buildingSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."buildingSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'capRatePct' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."capRatePct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'adjustmentPct' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."adjustmentPct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'adjustmentNote' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."adjustmentNote" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q6
    UNION ALL
    SELECT * FROM (SELECT d.id, 'flyer.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableFlyers" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('flyer') AND k.key IN ('propertyName', 'address', 'purpose', 'askingPrice', 'availableSf', 'propertyType', 'features', 'leaveOff', 'contactName', 'contactPhone', 'contactEmail', 'licenseNumber', 'notes') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'propertyName' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."propertyName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'address' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."address" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'purpose' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."purpose" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'askingPrice' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."askingPrice" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'availableSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."availableSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'propertyType' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."propertyType" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'features' THEN ((CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."features" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'leaveOff' THEN ((CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END) IS NULL OR o."leaveOff" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(k.value) xa(xv) WHERE jsonb_typeof(xa.xv) <> 'string') THEN ARRAY(SELECT ta.tv FROM jsonb_array_elements_text(k.value) WITH ORDINALITY ta(tv, tord) ORDER BY ta.tord) END))
        WHEN 'contactName' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."contactName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'contactPhone' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."contactPhone" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'contactEmail' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."contactEmail" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'licenseNumber' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."licenseNumber" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'notes' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."notes" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q7
    UNION ALL
    SELECT * FROM (SELECT d.id, 'highlights[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'highlights') = 'array' THEN d."inputs"->'highlights' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableFlyerHighlights" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('flyer') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'label' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."label" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'value' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."value" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q8
    UNION ALL
    SELECT * FROM (SELECT d.id, 'photoAssetIds[' || (e.n - 1) || ']' AS part, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'photoAssetIds') = 'array' THEN d."inputs"->'photoAssetIds' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      WHERE d."kind" IN ('flyer') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverablePhotos" p WHERE p."deliverableId" = d.id AND p."position" = (e.n - 1)::int AND p."mediaAssetId" = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END))) q9
    UNION ALL
    SELECT * FROM (SELECT d.id, 'property_report.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableStatements" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('property_report') AND k.key IN ('propertyName', 'address', 'periodLabel', 'landlordName', 'managerName', 'managementFeePct', 'managementFeeFlat', 'openingBalance', 'notes') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'propertyName' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."propertyName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'address' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."address" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'periodLabel' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."periodLabel" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'landlordName' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."landlordName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'managerName' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."managerName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'managementFeePct' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."managementFeePct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'managementFeeFlat' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."managementFeeFlat" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'openingBalance' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."openingBalance" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'notes' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."notes" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q10
    UNION ALL
    SELECT * FROM (SELECT d.id, 'units[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'units') = 'array' THEN d."inputs"->'units' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableStatementUnits" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('property_report') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'unit' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."unit" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'tenant' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."tenant" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'rentDue' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."rentDue" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'rentPaid' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."rentPaid" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'leaseExpiry' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."leaseExpiry" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'status' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."status" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q11
    UNION ALL
    SELECT * FROM (SELECT d.id, 'otherIncome[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'otherIncome') = 'array' THEN d."inputs"->'otherIncome' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableStatementLines" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('property_report') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'label' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."label" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'amount' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."amount" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'date' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."date" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'note' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."note" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q12
    UNION ALL
    SELECT * FROM (SELECT d.id, 'expenses[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'expenses') = 'array' THEN d."inputs"->'expenses' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableStatementLines" r ON r."deliverableId" = d.id AND r."position" = ((CASE WHEN jsonb_typeof(d."inputs"->'otherIncome') = 'array' THEN jsonb_array_length(d."inputs"->'otherIncome') ELSE 0 END) + e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('property_report') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'label' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."label" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'amount' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."amount" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'date' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."date" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'note' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."note" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q13
    UNION ALL
    SELECT * FROM (SELECT d.id, 'repairs[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'repairs') = 'array' THEN d."inputs"->'repairs' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableStatementRepairs" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('property_report') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'date' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."date" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'description' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."description" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'cost' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."cost" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'vendor' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."vendor" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q14
    UNION ALL
    SELECT * FROM (SELECT d.id, 'maintenance[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'maintenance') = 'array' THEN d."inputs"->'maintenance' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableStatementMaintenance" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('property_report') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'description' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."description" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'urgency' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."urgency" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'estimate' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."estimate" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        ELSE true END))) q15
  LOOP
    RAISE NOTICE 'leftover deliverables #%: % = %', lo.id, lo.part, left(lo.v::text, 400);
    n := n + 1;
  END LOOP;
  RAISE NOTICE '0063_document_form_values: % leftover', n;
  IF n > 0 THEN
    RAISE EXCEPTION '0063_document_form_values: % value(s) could not be typed (listed above); nothing was applied', n;
  END IF;
END $$;
