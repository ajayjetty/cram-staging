-- Customer conversations (New feature 36, website chat first; Next Phase - Planning Phase/
-- PLAN-customer-support.md). A business's customer chatting on its website: the conversation
-- is kept, and reaches the owner in Cram, who can answer it there. Kept apart from the
-- owner's own chat: a customer's words must never read as the owner's instructions.
-- Additive and idempotent: two new tables, nothing existing changes.
CREATE TABLE IF NOT EXISTS "customerConversations" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "channel" varchar(12) DEFAULT 'web' NOT NULL,
  "visitorKey" varchar(64) NOT NULL,
  "visitorName" varchar(255),
  "visitorEmail" varchar(320),
  "visitorPhone" varchar(40),
  "status" varchar(12) DEFAULT 'open' NOT NULL,
  "lastMessageAt" timestamp with time zone DEFAULT now() NOT NULL,
  "ownerSeenAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customerConversations_visitor_uq" ON "customerConversations" ("businessId", "channel", "visitorKey");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customerConversations_business_time_idx" ON "customerConversations" ("businessId", "lastMessageAt");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "customerMessages" (
  "id" serial PRIMARY KEY NOT NULL,
  "conversationId" integer NOT NULL,
  "businessId" integer NOT NULL,
  "sender" varchar(10) NOT NULL,
  "body" text NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customerMessages_conversation_idx" ON "customerMessages" ("conversationId", "id");
