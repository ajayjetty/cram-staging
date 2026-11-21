-- THE CONTACT MATCH READS BY INDEX (the whole-account reads, 10-23): a person named in a sentence (personMatch.ts personRows) and a
-- booking's contact by name (appointmentOps.ts book) read only the contacts that could be them, not every contact of the account.
-- Each index is the coarse key the code narrows by, written exactly as the code writes it (so the database uses it):
--  - a name's and an email's printable ASCII, lowercased, but the letters i and k;
--  - a number's own digits;
--  - the contacts that keep other numbers.
-- Additive only: four indexes; no rows changed, nothing dropped. Safe to run twice. Run BEFORE the code that reads by them (the code
-- reads the same rows without them, by a scan of the account's contacts).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0137_contact_match_reads
CREATE INDEX IF NOT EXISTS "customers_business_name_key_idx" ON "customers" ("businessId", (regexp_replace(lower("name"), '[^!-hjl-~]', '', 'g'))) WHERE "deletedAt" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customers_business_email_key_idx" ON "customers" ("businessId", (regexp_replace(lower("email"), '[^!-hjl-~]', '', 'g'))) WHERE "deletedAt" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customers_business_phone_digits_idx" ON "customers" ("businessId", (regexp_replace(coalesce("phone", ''), '[^0-9]', '', 'g'))) WHERE "deletedAt" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customers_business_other_phones_idx" ON "customers" ("businessId") WHERE "deletedAt" IS NULL AND "otherPhones" IS NOT NULL;
