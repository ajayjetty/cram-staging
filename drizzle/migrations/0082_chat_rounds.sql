-- WHAT ONE MODEL CALL WAS SENT AND GAVE BACK, PART BY PART (the owner's order, 10-21: "trace exactly what is sent to Claude on every
-- model round: conversation history, tool responses, record counts, payload sizes, input/cache/output tokens and time"). One row
-- a call inside a chat turn (server/_core/roundTrace.ts), each value its own typed column. A table of ours, as aiUsage is: written
-- outside any account's scope, each row carrying its own business.
-- Additive only: a new table; no row of any other table is changed. Safe to run twice.
-- Run: npx tsx scripts/db-migrate.ts --only 0082_chat_rounds
CREATE TABLE IF NOT EXISTS "chatRounds" (
  "id" serial PRIMARY KEY,
  "businessId" integer,
  "turnId" varchar(64),
  "round" integer NOT NULL,
  "model" varchar(96) NOT NULL,
  "purpose" varchar(64),
  "ms" integer NOT NULL,
  "firstWordMs" integer,
  "systemChars" integer NOT NULL,
  "toolsUpFrontChars" integer NOT NULL,
  "toolsCarriedChars" integer NOT NULL,
  "toolsDeferredChars" integer NOT NULL,
  "toolsUpFront" integer NOT NULL,
  "toolsCarried" text[],
  "historyChars" integer NOT NULL,
  "historyMessages" integer NOT NULL,
  "turnChars" integer NOT NULL,
  "toolResultChars" integer NOT NULL,
  "toolResults" integer NOT NULL,
  "inputTokens" integer NOT NULL,
  "cacheReadTokens" integer NOT NULL,
  "cacheWrite5mTokens" integer NOT NULL,
  "cacheWrite1hTokens" integer NOT NULL,
  "outputTokens" integer NOT NULL,
  "thinkingChars" integer NOT NULL,
  "textChars" integer NOT NULL,
  "toolInputChars" integer NOT NULL,
  "toolsCalled" text[],
  "stopReason" varchar(32),
  "toolsHeadPrint" varchar(16),
  "systemHeadPrint" varchar(16),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chatRounds_turn_idx" ON "chatRounds" ("turnId", "round");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chatRounds_business_time_idx" ON "chatRounds" ("businessId", "createdAt");
--> statement-breakpoint
GRANT SELECT, INSERT ON "chatRounds" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "chatRounds_id_seq" TO cram_app;
