-- Comparables from his comps exports (Improvement 58). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One new table: what space actually leased or sold for, and when, read from a comps export
-- (signed leases, closed sales), so an opinion of value, a market snapshot and the renewals list
-- can cite real comparables with their dates.
--
-- NOTHING IS CHANGED OR TAKEN AWAY. No existing table or row changes. Every statement can be run
-- again without harm. THE CODE NEEDS IT FIRST: import_comps and list_comps read and write this
-- table, so this runs before the code that uses it goes live.

CREATE TABLE IF NOT EXISTS "comps" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "documentId" integer NOT NULL,
  "fileName" varchar(255) NOT NULL,
  "rowNo" integer NOT NULL,
  "kind" varchar(8) NOT NULL,
  "address" varchar(320) NOT NULL,
  "town" varchar(120),
  "sizeSf" integer,
  "rentYear" double precision,
  "price" double precision,
  "pricePerSf" double precision,
  "dealDate" varchar(10),
  "term" varchar(120),
  "leaseType" varchar(120),
  "fields" jsonb NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comps_doc_row_uq" ON "comps" USING btree ("documentId","rowNo");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comps_business_town_idx" ON "comps" USING btree ("businessId","kind","town");
--> statement-breakpoint
-- The app's own role reads and writes it, as every table of an account's own rows.
GRANT SELECT, INSERT, UPDATE, DELETE ON "comps" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "comps_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own comps are seen or written.
ALTER TABLE "comps" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "comps" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "comps_tenant" ON "comps";
--> statement-breakpoint
CREATE POLICY "comps_tenant" ON "comps" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
