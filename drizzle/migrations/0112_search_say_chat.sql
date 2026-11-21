-- EACH BRIEF CHANGE KEPT AS A DATED VERSION WITH THE CHAT IT WAS SAID IN (#118 with #104, the owner's engineer 10-22: the status
-- answer from a new chat found no history). A client search's says are already one row each (searchSays, 0046) with the day they
-- were said (createdAt) and his words one per say (searches.saidSays, 0091); this adds the chat each was said in:
--   searchSays."threadId", the conversation (chatThreads.id) the say was made in; none for a say made before this column, or
--   outside a chat (a screen).
-- Additive: one new empty column; nothing moved, changed or dropped. Safe to run twice. Run BEFORE the code that writes it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0112_search_say_chat
ALTER TABLE "searchSays" ADD COLUMN IF NOT EXISTS "threadId" integer;
