-- AN UPLOAD'S WHOLE READING, KEPT WITH IT (the owner's yes, 10-21, item 11): each report read that lands keeps the two files
-- Claude's program wrote (every row and value printed; the labels with the whole meanings map), the program that read it and the
-- hash of the file's text, so a later fix to the save saves again from it with no model call (scripts/resave-from-reading.ts).
--   1. The table "uploadReadings", one row per read that landed, under the account's row security like every record.
-- Additive: nothing is moved or dropped. Safe to run twice. Run BEFORE the code that writes it goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0093_upload_readings
CREATE TABLE IF NOT EXISTS "uploadReadings" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "uploadId" integer NOT NULL,
  "rowsFile" text NOT NULL,
  "labelsFile" text NOT NULL,
  "programUploadId" integer,
  "textHash" varchar(64) NOT NULL,
  "spaces" integer NOT NULL,
  "readAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "uploadReadings_business_upload_idx" ON "uploadReadings" ("businessId", "uploadId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "uploadReadings" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "uploadReadings_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "uploadReadings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "uploadReadings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "uploadReadings_tenant" ON "uploadReadings";
--> statement-breakpoint
CREATE POLICY "uploadReadings_tenant" ON "uploadReadings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
