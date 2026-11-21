-- His exports as one listings table (New feature 43; Next Phase - Planning Phase/
-- PLAN-new-feature-43-listings-table.md). One row per property per account with its newest
-- facts, and one history row per property per upload, never changed afterwards.
-- Additive and idempotent: two new tables, nothing existing changes. The row policies follow
-- 0003 (inert while the app connects as the owner role).
CREATE TABLE IF NOT EXISTS "listings" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "propertyKey" varchar(320) NOT NULL,
  "address" varchar(320) NOT NULL,
  "town" varchar(120),
  "zip" varchar(12),
  "spaceUse" varchar(120),
  "sfMin" integer,
  "sfMax" integer,
  "rentMonthMin" double precision,
  "rentMonthMax" double precision,
  "leaseStructure" varchar(120),
  "leasingCompany" varchar(200),
  "fields" jsonb NOT NULL,
  "files" integer DEFAULT 1 NOT NULL,
  "lastDocumentId" integer,
  "lastFileName" varchar(255),
  "firstSeenAt" timestamp with time zone NOT NULL,
  "lastSeenAt" timestamp with time zone NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "listings_business_key_uq" ON "listings" ("businessId", "propertyKey");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listings_business_town_idx" ON "listings" ("businessId", "town");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "listingHistory" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "propertyKey" varchar(320) NOT NULL,
  "documentId" integer NOT NULL,
  "fileName" varchar(255) NOT NULL,
  "observedAt" timestamp with time zone NOT NULL,
  "fields" jsonb NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "listingHistory_doc_key_uq" ON "listingHistory" ("documentId", "propertyKey");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listingHistory_business_key_idx" ON "listingHistory" ("businessId", "propertyKey");
--> statement-breakpoint
ALTER TABLE "listings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "listings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "listings_tenant" ON "listings";
--> statement-breakpoint
CREATE POLICY "listings_tenant" ON "listings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "listingHistory" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "listingHistory" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "listingHistory_tenant" ON "listingHistory";
--> statement-breakpoint
CREATE POLICY "listingHistory_tenant" ON "listingHistory" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
