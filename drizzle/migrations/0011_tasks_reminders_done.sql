-- Today in four tabs (Next Phase - Planning Phase/PLAN-today-tasks.md, blocks 1, 2 and 4).
-- Additive and idempotent: new nullable columns and one new table. Nothing existing reads them,
-- and every statement is IF NOT EXISTS, so it can run twice.
--
-- tasks.kind: who does it. 'we_do' (the crew), 'needs_you' (the owner), 'manager_only' (the
--   account manager). NULL on older rows, read as 'we_do' when the crew captured it
--   (capturedFrom = 'crew_said') and 'needs_you' otherwise.
-- tasks.reminder: made by "remind me ...". It shows in Reminders, not Tasks.
-- tasks.completedAt, tasks.completedBy: when it finished and who finished it ('crew', 'owner',
--   'manager').
-- doneLog: one line for everything that finished, newest first, for the Done tab.
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "kind" varchar(16);--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "reminder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "completedAt" timestamp;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "completedBy" varchar(16);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "doneLog" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "what" text NOT NULL,
  "who" varchar(16) NOT NULL,
  "kind" varchar(24) NOT NULL,
  "refType" varchar(24),
  "refId" integer,
  "link" text,
  "createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "doneLog_business_time_idx" ON "doneLog" ("businessId", "createdAt");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "doneLog_ref_uq" ON "doneLog" ("businessId", "refType", "refId");
