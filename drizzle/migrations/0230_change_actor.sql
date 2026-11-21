-- WHO MADE A CHANGE (tracker 21-25, DECISIONS 1ck 3): owner, claude or crew on every change line, written by the store's one writer.
-- Additive: older lines keep null and say no actor (rule 18). Numbered at merge, after the branches before it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0230_change_actor
ALTER TABLE "recordChanges" ADD COLUMN IF NOT EXISTS "actor" varchar(8);
