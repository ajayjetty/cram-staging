CREATE TABLE "chatTraces" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"message" text NOT NULL,
	"outcome" varchar(16) NOT NULL,
	"steps" jsonb,
	"model" varchar(64),
	"ms" integer,
	"promptTokens" integer,
	"completionTokens" integer,
	"cachedTokens" integer,
	"reason" text,
	"flaggedAt" timestamp with time zone,
	"flagNote" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "chatTraces_business_idx" ON "chatTraces" USING btree ("businessId");--> statement-breakpoint
CREATE INDEX "chatTraces_flagged_idx" ON "chatTraces" USING btree ("businessId","flaggedAt");