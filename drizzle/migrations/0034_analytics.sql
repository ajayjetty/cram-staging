-- ANALYTICS ON THE STAFF SCREEN (the owner's plan, 10-14, Cram-work/PLAN-ANALYTICS-2026-10-14.md).
-- Run by hand on live by the owner (as 0031 to 0033), statement by statement; not through db-migrate.
--
-- 1. Each account's status (trial, paid or churned), set by hand on Staff now and by Stripe later. One new column on
--    businesses, null on every account until it is set. It is read only by the Staff screen's own query, never by a
--    general read of businesses, so the code runs the same before this is run (the status then reads "not set up").
-- 2. A small table of what an owner did on the screen (a card, panel or download opened, an onboarding step done),
--    each with the turn it came from. Nothing reads it but the Staff screen; until this is run, nothing is recorded.
-- NOTHING IS CHANGED OR TAKEN AWAY, and every statement can be run again without harm.

ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "accountStatus" varchar(16);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "uiEvents" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "userId" integer,
  "kind" varchar(32) NOT NULL,
  "traceId" integer,
  "detail" jsonb,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "uiEvents_business_time_idx" ON "uiEvents" USING btree ("businessId","createdAt");
--> statement-breakpoint
-- The app's own role reads and writes it, as every table of an account's own rows.
GRANT SELECT, INSERT, UPDATE, DELETE ON "uiEvents" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "uiEvents_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows).
ALTER TABLE "uiEvents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "uiEvents" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "uiEvents_tenant" ON "uiEvents";
--> statement-breakpoint
CREATE POLICY "uiEvents_tenant" ON "uiEvents" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
