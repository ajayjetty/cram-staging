-- ONE EMAIL, SEVERAL NAMES: ASKED ONCE (the owner, 10-23, D5). The same email stays one contact; when the listings printed with that
-- email print different person names (a shared leasing inbox), Claude reads the names and asks him once. "customers" gains:
--  - "namesPrinted" (text[]): every person name an upload printed with this contact's email, each once, as printed (the upload's save).
--  - "inboxAskedAt" (timestamptz): when Claude was handed the question, so it is asked once.
--  - "sharedInbox" (boolean): his answer: true, the email is a shared inbox (each person then kept as a contact of their own, kept
--    apart by keptApartFrom); false, one person. None: not answered.
-- Additive: three empty columns; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0151_contact_names_printed
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "namesPrinted" text[];
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "inboxAskedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "sharedInbox" boolean;
--> statement-breakpoint
COMMENT ON COLUMN "customers"."namesPrinted" IS 'Person names an upload printed with this contact''s email, each once, as printed (D5, 0151).';
--> statement-breakpoint
COMMENT ON COLUMN "customers"."inboxAskedAt" IS 'When Claude was handed the one-email-several-names question (D5, 0151), so it is asked once.';
--> statement-breakpoint
COMMENT ON COLUMN "customers"."sharedInbox" IS 'His answer: true, the email is a shared inbox; false, one person; none, not answered (D5, 0151).';
