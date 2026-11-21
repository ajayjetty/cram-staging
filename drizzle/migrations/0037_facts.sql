-- Facts on things (the owner's design and go, 10-16, ~/Downloads/FACTS-ON-THINGS-BUILD-2026-10-16.md): any fact a person
-- states, kept as a labelled value on the thing it belongs to (server/facts.ts). The owner runs it on live:
--   npx tsx scripts/db-migrate.ts
--
-- One new table. NOTHING IS CHANGED OR TAKEN AWAY: no existing table or row changes, and every statement can be run
-- again without harm. Never deleted (rule 5): the app's role may read, add and mark, and has no DELETE on it.
-- THE CODE NEEDS IT FIRST: the tools that keep facts and the readers that say them read and write this table.

CREATE TABLE IF NOT EXISTS "facts" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "thingType" varchar(32) NOT NULL,
  "thingId" integer NOT NULL,
  "label" varchar(200) NOT NULL,
  "valueKind" varchar(8) NOT NULL,
  "valueText" text NOT NULL,
  "valueNumber" double precision,
  "valueMoney" double precision,
  "valueDate" varchar(10),
  "valueYes" boolean,
  "unit" varchar(40),
  "saidByUserId" integer,
  "saidBy" varchar(160),
  "fromFileId" integer,
  "saidAt" timestamp with time zone DEFAULT now() NOT NULL,
  "turnId" varchar(64),
  "current" boolean DEFAULT true NOT NULL,
  "replacedBy" integer
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "facts_business_thing_idx" ON "facts" USING btree ("businessId","thingType","thingId","current");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "facts" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "facts_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own facts are seen or written.
ALTER TABLE "facts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "facts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "facts_tenant" ON "facts";
--> statement-breakpoint
CREATE POLICY "facts_tenant" ON "facts" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
