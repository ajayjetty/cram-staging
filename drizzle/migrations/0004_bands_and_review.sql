-- Made idempotent on 2026-09-19.
--
-- Every statement in this file had ALREADY been applied to the live database — the four
-- tables exist and both enum labels exist — but the migration was never recorded as run.
-- So it failed on its first line ("enum label 'contracts' already exists") and blocked
-- every migration after it, permanently.
--
-- IF NOT EXISTS makes it correct in both directions: a fresh database still gets
-- everything, and a database that already has it skips rather than dies.

ALTER TYPE "public"."feed_agent_type" ADD VALUE IF NOT EXISTS 'contracts';--> statement-breakpoint
ALTER TYPE "public"."feed_agent_type" ADD VALUE IF NOT EXISTS 'research';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "documentTemplates" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"name" varchar(200) NOT NULL,
	"kind" varchar(32) DEFAULT 'other' NOT NULL,
	"fileName" varchar(300) NOT NULL,
	"fileKey" varchar(512) NOT NULL,
	"placeholders" jsonb,
	"notes" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"kind" varchar(40) NOT NULL,
	"label" varchar(240) NOT NULL,
	"status" varchar(12) DEFAULT 'queued' NOT NULL,
	"result" jsonb,
	"error" text,
	"startedAt" timestamp with time zone,
	"finishedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reviewItems" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"kind" varchar(40) NOT NULL,
	"title" varchar(240) NOT NULL,
	"summary" text,
	"subjectType" varchar(24),
	"subjectId" integer,
	"status" varchar(12) DEFAULT 'open' NOT NULL,
	"payload" jsonb,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"readAt" timestamp with time zone,
	"resolvedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "standingPermissions" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"action" varchar(40) NOT NULL,
	"scope" jsonb NOT NULL,
	"grantedBy" integer NOT NULL,
	"grantedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp with time zone,
	"revokedAt" timestamp with time zone,
	"editedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "documentTemplates_business_idx" ON "documentTemplates" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobs_business_idx" ON "jobs" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobs_business_status_idx" ON "jobs" USING btree ("businessId","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reviewItems_business_idx" ON "reviewItems" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reviewItems_business_status_idx" ON "reviewItems" USING btree ("businessId","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "standingPermissions_business_idx" ON "standingPermissions" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "standingPermissions_business_action_idx" ON "standingPermissions" USING btree ("businessId","action");