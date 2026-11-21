-- WHO HIS EMAILS ARE SIGNED AS, CONFIRMED ONCE (L133, the owner's choice 10-23: "ask every business once before its first email: show who
-- it is signed as and where to change it in Settings"). "businesses" gains "senderAskedAt" (when he was first shown the name and reply
-- address his emails go out under) and "senderConfirmedAt" (when his yes after that, or a save of his Settings, confirmed them). Every
-- business starts unconfirmed, so each is asked once before its next email.
-- Additive: two empty columns; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0163_business_sender_confirmed
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "senderAskedAt" timestamptz;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "senderConfirmedAt" timestamptz;
