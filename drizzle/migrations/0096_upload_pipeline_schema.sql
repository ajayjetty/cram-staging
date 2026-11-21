-- THE UPLOAD PIPELINE'S FIXED SCHEMA (UPLOAD-PLAN phase 0, the owner's approval 10-22, with his additions: every stored row records
-- the pipeline that wrote it).
--   1. "listings" and "listingHistory" (suites and their observations): rentQuoteUnit, the raw twins sfRaw and rentRaw,
--      availablePrecision (day | month | quarter | year), sourcePage, extras jsonb ({key: {value, unit, basis, raw, page}}), contactId,
--      and pipeline, parserVersion, pipelineJobId; on "listingHistory" also fromFallback.
--   2. "properties": addressRaw, buildingSfRaw, yearBuiltRaw, sourcePage, sourceDocumentId, leasingContactId, extras, and the
--      pipeline columns.
--   3. "customers" (contacts): sourceDocumentId, sourcePage, company, nameRaw, and the pipeline columns.
--   4. "uploadReadings".format: which hand-back a kept reading holds ("sheet" for every row before; "jsonl" for the pipeline's).
--   5. New tables: "source_pages" (each page's text of an upload), "parser_cache" (programs by layout fingerprint, OUTSIDE account
--      data: no account column, no row wall), "extraction_runs" (each run's phase times, loop reports and after-save checks).
-- Additive: new empty columns and new tables; nothing is moved, changed or dropped. Safe to run twice. Run BEFORE the code that
-- writes them goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0096_upload_pipeline_schema
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentQuoteUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sfRaw" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "rentRaw" text;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "availablePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "sourcePage" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "extras" jsonb;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "pipeline" varchar(16);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "parserVersion" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "pipelineJobId" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "contactId" integer REFERENCES "customers"("id");
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentQuoteUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "sfRaw" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "rentRaw" text;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "availablePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "sourcePage" integer;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "extras" jsonb;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "pipeline" varchar(16);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "parserVersion" integer;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "pipelineJobId" integer;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "contactId" integer;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "fromFallback" boolean;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "addressRaw" text;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "buildingSfRaw" text;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "yearBuiltRaw" text;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "sourcePage" integer;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "sourceDocumentId" integer;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "leasingContactId" integer REFERENCES "customers"("id");
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "extras" jsonb;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "pipeline" varchar(16);
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "parserVersion" integer;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "pipelineJobId" integer;
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "sourceDocumentId" integer;
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "sourcePage" integer;
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "company" varchar(200);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "nameRaw" text;
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "pipeline" varchar(16);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "parserVersion" integer;
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "pipelineJobId" integer;
--> statement-breakpoint
ALTER TABLE "uploadReadings" ADD COLUMN IF NOT EXISTS "format" varchar(8) DEFAULT 'sheet' NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "source_pages" (
  "id" serial PRIMARY KEY NOT NULL,
  "business_id" integer NOT NULL,
  "doc_id" integer NOT NULL,
  "page_no" integer NOT NULL,
  "text" text NOT NULL,
  "method" varchar(12) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "source_pages_doc_page_uq" ON "source_pages" ("doc_id", "page_no");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "source_pages_business_doc_idx" ON "source_pages" ("business_id", "doc_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "source_pages" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "source_pages_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "source_pages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "source_pages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "source_pages_tenant" ON "source_pages";
--> statement-breakpoint
CREATE POLICY "source_pages_tenant" ON "source_pages" USING ("business_id" = current_business_id()) WITH CHECK ("business_id" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "parser_cache" (
  "id" serial PRIMARY KEY NOT NULL,
  "fingerprint" varchar(64) NOT NULL,
  "program" text NOT NULL,
  "schema_version" integer NOT NULL,
  "uses" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_used_at" timestamp with time zone,
  "fixed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "parser_cache_fingerprint_uq" ON "parser_cache" ("fingerprint");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "parser_cache" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "parser_cache_id_seq" TO cram_app;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "extraction_runs" (
  "id" serial PRIMARY KEY NOT NULL,
  "business_id" integer NOT NULL,
  "doc_id" integer NOT NULL,
  "job_id" integer,
  "status" varchar(8) NOT NULL,
  "fingerprint" varchar(64),
  "cache_hit" boolean DEFAULT false NOT NULL,
  "text_method" varchar(12),
  "pages" integer,
  "text_ms" integer,
  "parser_ms" integer,
  "fix_rounds_ms" integer[],
  "fallback_ms" integer,
  "save_ms" integer,
  "check_ms" integer,
  "total_ms" integer,
  "rounds" integer,
  "unparsed_lines" integer,
  "pages_with_zero_rows" integer[],
  "fallback_pages" integer[],
  "stated_listings" integer,
  "stated_spaces" integer,
  "extracted_listings" integer,
  "extracted_spaces" integer,
  "extracted_properties" integer,
  "stored_spaces" integer,
  "stored_properties" integer,
  "null_rate" jsonb,
  "rent_outliers" jsonb,
  "flags" text[],
  "status_line" text,
  "failed_why" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "extraction_runs_business_doc_idx" ON "extraction_runs" ("business_id", "doc_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "extraction_runs" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "extraction_runs_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "extraction_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "extraction_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "extraction_runs_tenant" ON "extraction_runs";
--> statement-breakpoint
CREATE POLICY "extraction_runs_tenant" ON "extraction_runs" USING ("business_id" = current_business_id()) WITH CHECK ("business_id" = current_business_id());
