CREATE TABLE "sentMessages" (
	"id" serial PRIMARY KEY NOT NULL,
	"businessId" integer NOT NULL,
	"sendKey" varchar(64) NOT NULL,
	"channel" varchar(8) NOT NULL,
	"recipient" varchar(200),
	"providerId" varchar(128),
	"status" varchar(16) DEFAULT 'claimed' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sentMessages_sendKey_uq" ON "sentMessages" USING btree ("sendKey");--> statement-breakpoint
CREATE INDEX "sentMessages_business_idx" ON "sentMessages" USING btree ("businessId");