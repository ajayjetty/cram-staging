CREATE TABLE "capabilityGaps" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"topic" varchar(200) NOT NULL,
	"asked" text NOT NULL,
	"ran" text,
	"timesAsked" integer DEFAULT 1 NOT NULL,
	"votes" integer DEFAULT 0 NOT NULL,
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chatTraces" ADD COLUMN IF NOT EXISTS "rewrite" jsonb;--> statement-breakpoint
ALTER TABLE "chatTraces" ADD COLUMN IF NOT EXISTS "shortlist" jsonb;--> statement-breakpoint
ALTER TABLE "chatTraces" ADD COLUMN IF NOT EXISTS "resolved" jsonb;--> statement-breakpoint
ALTER TABLE "chatTraces" ADD COLUMN IF NOT EXISTS "diff" jsonb;--> statement-breakpoint
ALTER TABLE "chatTraces" ADD COLUMN IF NOT EXISTS "verdicts" jsonb;--> statement-breakpoint
CREATE INDEX "capabilityGaps_business_idx" ON "capabilityGaps" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX "capabilityGaps_topic_idx" ON "capabilityGaps" USING btree ("topic");