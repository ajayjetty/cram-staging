-- One client, several companies or entities (the realtor's own words, 10-12, #3527): each entity is a contact of its
-- own, with its own phone and email, and the tie between a person and an entity is kept by record ids on both rows
-- (server/contactEntities.ts), never by a name. The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- One new column on customers, null on every contact until a tie is made. NOTHING IS CHANGED OR TAKEN AWAY, and the
-- statement can be run again without harm. THE CODE NEEDS IT FIRST: every read of contacts selects it.

ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "entities" jsonb;
