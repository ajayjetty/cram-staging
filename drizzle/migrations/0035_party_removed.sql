-- A role on a deal is marked, never deleted (the owner's rule 5; the desk, 10-15). Taking a contact off the list
-- deleted their roles on deals, and a merge deleted a role the kept contact already held. Now each is marked with
-- the day: every read of the roles on a deal leaves out a marked one, and the row keeps who it was and what role.
-- The owner runs it on live by the inline command the desk holds. IF NOT EXISTS makes a later db:migrate harmless.
--
-- One new column on dealParties, null on every role written before it. NOTHING IS CHANGED OR TAKEN AWAY. The table
-- already has its grants and its row policy; a table-level grant covers a new column, so neither is touched here.
-- THE CODE NEEDS IT FIRST: every read of the roles on a deal reads it.

ALTER TABLE "dealParties" ADD COLUMN IF NOT EXISTS "removedAt" timestamp with time zone;
