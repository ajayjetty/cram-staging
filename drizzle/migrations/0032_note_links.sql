-- A note on a deal and on a client search too (the realtor's #3555: "link the findings directly to the deals and client
-- searches"), by record id: [{ "dealId": n } | { "searchId": n }] (server/verticals/realestate/noteLinks.ts). The owner
-- ran it on live on 10-12 ("Done: links added"):
--   npx tsx scripts/db-migrate.ts
--
-- One new column on notes, null on every note until one is linked. NOTHING IS CHANGED OR TAKEN AWAY, and the statement
-- can be run again without harm. THE CODE NEEDS IT FIRST: every read of notes selects it.

ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "links" jsonb;
