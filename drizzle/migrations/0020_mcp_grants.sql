-- Cram inside ChatGPT, Claude and Gemini (New feature 87). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- Two new tables. mcpGrants: each time he allows another assistant into his account, one row;
-- ending the row stops that assistant at once. mcpClients: what each assistant's app registered
-- with our sign-in (its return addresses and name). NOTHING ELSE IS CHANGED. Every statement can be run again without
-- harm. THE CODE NEEDS IT FIRST: until it runs, /mcp answers "not set up" and nothing else is touched.

CREATE TABLE IF NOT EXISTS "mcpGrants" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "userId" integer NOT NULL,
  "clientName" varchar(120),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "lastUsedAt" timestamp with time zone,
  "revokedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcpGrants_business_idx" ON "mcpGrants" USING btree ("businessId");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mcpClients" (
  "clientId" varchar(64) PRIMARY KEY NOT NULL,
  "info" jsonb NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- The wall (Improvement 36): a grant is its own business's; what an app registered is ours alone,
-- read and written only by our sign-in code, never by a request working for an account.
GRANT SELECT, INSERT, UPDATE, DELETE ON "mcpGrants", "mcpClients" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "mcpGrants_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "mcpGrants" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "mcpGrants" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "mcpGrants_tenant" ON "mcpGrants";
--> statement-breakpoint
CREATE POLICY "mcpGrants_tenant" ON "mcpGrants" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "mcpClients" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "mcpClients" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "mcpClients_tenant" ON "mcpClients";
--> statement-breakpoint
CREATE POLICY "mcpClients_tenant" ON "mcpClients" USING (false) WITH CHECK (false);
