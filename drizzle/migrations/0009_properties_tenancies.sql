-- Properties, tenants and named documents (plan item 5). Adds only; removes nothing.
CREATE TABLE IF NOT EXISTS "tenancies" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"propertyId" integer NOT NULL,
	"customerId" integer,
	"tenantName" varchar(255) NOT NULL,
	"unit" varchar(80),
	"leaseStart" varchar(40),
	"leaseEnd" varchar(40),
	"rent" varchar(60),
	"status" varchar(16) DEFAULT 'current' NOT NULL,
	"source" varchar(16) DEFAULT 'chat' NOT NULL,
	"externalRef" varchar(200),
	"notes" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tenancies_business_idx" ON "tenancies" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tenancies_property_idx" ON "tenancies" USING btree ("propertyId");--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "label" varchar(200);--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "propertyId" integer;--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "tenancyId" integer;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "managed" boolean DEFAULT false NOT NULL;
