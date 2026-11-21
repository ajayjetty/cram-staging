-- Several people on one account, each with a login of their own (New feature 83). The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- Two new tables: the people on an account, each with a role ("owner" or "member"; what each
-- may do is in server/access.ts), and the sign-up links the owner makes for them (only a hash of
-- each link's code is kept). A "who did it" column on chat messages, chats, record changes,
-- sends, done lines, chat log lines, uploads and made documents; a "who has it" column on deals
-- and on notes (a client's search is a note). Every account holder gets their own row, as owner.
--
-- NOTHING IS CHANGED OR TAKEN AWAY. Every new column is empty and may stay empty: an empty
-- "who did it" is the crew, or something from before; an empty "who has it" is the owner. No
-- row is deleted. Every statement can be run again without harm.
--
-- THE CODE NEEDS IT FIRST: the new code reads these columns, so this runs before the code that
-- reads them goes live.
--
-- The last part is the database wall's rules for the two new tables and the widened rule on
-- logins (server/tenantPolicies.ts, PEOPLE_RULES; a test fails if they differ). The wall is
-- switched off (TENANT_RLS unset), so they change nothing until it is switched on.

CREATE TABLE IF NOT EXISTS "accountMembers" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"userId" integer NOT NULL,
	"role" varchar(32) DEFAULT 'member' NOT NULL,
	"name" varchar(255) NOT NULL,
	"email" varchar(320) NOT NULL,
	"addedBy" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "accountMembers_user_uq" ON "accountMembers" USING btree ("userId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "accountMembers_business_idx" ON "accountMembers" USING btree ("businessId");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "accountInvites" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(255) NOT NULL,
	"email" varchar(320) NOT NULL,
	"role" varchar(32) DEFAULT 'member' NOT NULL,
	"codeHash" varchar(64) NOT NULL,
	"invitedBy" integer,
	"expiresAt" timestamp with time zone NOT NULL,
	"usedAt" timestamp with time zone,
	"cancelledAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "accountInvites_code_uq" ON "accountInvites" USING btree ("codeHash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "accountInvites_business_idx" ON "accountInvites" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "chatMessages" ADD COLUMN IF NOT EXISTS "userId" integer;
--> statement-breakpoint
ALTER TABLE "chatThreads" ADD COLUMN IF NOT EXISTS "userId" integer;
--> statement-breakpoint
ALTER TABLE "doneLog" ADD COLUMN IF NOT EXISTS "userId" integer;
--> statement-breakpoint
ALTER TABLE "sentMessages" ADD COLUMN IF NOT EXISTS "userId" integer;
--> statement-breakpoint
ALTER TABLE "recordChanges" ADD COLUMN IF NOT EXISTS "userId" integer;
--> statement-breakpoint
ALTER TABLE "chatTraces" ADD COLUMN IF NOT EXISTS "userId" integer;
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "uploadedBy" integer;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "createdBy" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "assignedTo" integer;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "createdBy" integer;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "assignedTo" integer;
--> statement-breakpoint
INSERT INTO "accountMembers" ("businessId", "userId", "role", "name", "email")
SELECT b."id", b."userId", 'owner', coalesce(nullif(u."name", ''), u."email"), u."email"
FROM "businesses" b JOIN "users" u ON u."id" = b."userId"
ON CONFLICT ("userId") DO NOTHING;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO cram_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cram_app;
--> statement-breakpoint
ALTER TABLE "accountMembers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "accountMembers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "accountMembers_tenant" ON "accountMembers";
--> statement-breakpoint
CREATE POLICY "accountMembers_tenant" ON "accountMembers" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "accountInvites" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "accountInvites" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "accountInvites_tenant" ON "accountInvites";
--> statement-breakpoint
CREATE POLICY "accountInvites_tenant" ON "accountInvites" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "users_tenant" ON "users";
--> statement-breakpoint
CREATE POLICY "users_tenant" ON "users" USING ("id" = tenant_owner() OR EXISTS (SELECT 1 FROM "accountMembers" m WHERE m."userId" = "users"."id" AND m."businessId" = current_business_id() AND m."removedAt" IS NULL)) WITH CHECK (("id" = tenant_owner() AND ("role"::text || ':' || coalesce("isSuperAdmin", false)::text) = tenant_login_marks()) OR (EXISTS (SELECT 1 FROM "accountMembers" m WHERE m."userId" = "users"."id" AND m."businessId" = current_business_id() AND m."removedAt" IS NULL) AND "role"::text = 'user' AND coalesce("isSuperAdmin", false) = false));
