-- THE RECORD FACTS A REPLY STATED WITH NO READ, KEPT ON ITS TURN'S TRACE (BUILD-1031 rule 7, the release lane's count). One typed column on
-- chatTraces: each figure, day or street address the reply stated that neither the turn's tool results nor his message held (server/
-- replyFacts.ts unreadFacts). A measurement, never read to decide anything. Additive: one nullable column; rows before it keep null (not
-- measured). Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0208_trace_unread_facts
ALTER TABLE "chatTraces" ADD COLUMN IF NOT EXISTS "unreadFacts" text[];
