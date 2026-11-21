-- HIS DELETE REACHES THE CONVERSATION, AND HIS KNOWLEDGE PHOTOS ARE PRIVATE (the owner's decisions of 10-22 on the knowledge feed).
--   1. "noteTurns": which conversation turns kept, changed, listed or used each entry of his knowledge, by the entry's id and the
--      turn's own id (the same id the turn's trace, its job and its messages carry). His delete erases the words of exactly those
--      turns: his message and the answer (chatMessages, the feed), the thread's title when it was made from one of them, the turn's
--      trace and its job's result, each replaced with "Deleted by you on <date>". Ids only: no words are kept here.
--   2. "mediaAssets"."privateAt": when a photo was made private because it is the original of an entry of his knowledge. Its file
--      is moved to the private documents bucket (no public address at all) and it is shown only through a short-lived signed link;
--      nothing that builds a page, a post or his website is handed it.
-- Additive: one new table with its wall (row level security, as every business table: migration 0003) and its grants, one empty
-- column. Nothing is moved, dropped or rewritten. Safe to run twice.
-- DEPENDS ON 0130_knowledge_feed. Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0131_knowledge_turns_private_photos
CREATE TABLE IF NOT EXISTS "noteTurns" (
  "id" serial PRIMARY KEY,
  "businessId" integer NOT NULL,
  "noteId" integer NOT NULL REFERENCES "notes"("id"),
  "turnId" varchar(96) NOT NULL,
  "threadId" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "note_turns_note_turn_uq" ON "noteTurns" ("noteId", "turnId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_turns_business_idx" ON "noteTurns" ("businessId", "noteId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "noteTurns" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "noteTurns_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "noteTurns" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "noteTurns" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "noteTurns_tenant" ON "noteTurns";
--> statement-breakpoint
CREATE POLICY "noteTurns_tenant" ON "noteTurns" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "privateAt" timestamp with time zone;
