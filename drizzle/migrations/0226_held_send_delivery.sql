-- A HELD SEND'S DELIVERY, TYPED (plan 11-03, item 2.6 D1; DECISIONS 1x): when the mail provider said a document's email was delivered, bounced
-- or marked as spam, written on the held send itself (heldSends), found by its own provider id (providerRef) by the webhook
-- (server/resendWebhook.ts). Additive and shape only: three nullable timestamp columns, no row changed, no backfill (no data repair): a held
-- send kept before 0224 reads "no delivery word" as before. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0226_held_send_delivery
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "deliveredAt" timestamp with time zone;
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "bouncedAt" timestamp with time zone;
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "complainedAt" timestamp with time zone;
