-- A contact taken off the list no longer holds its email and number against the list (Bug 236).
-- The owner runs it:
--   npx tsx scripts/db-migrate.ts
--
-- Email and phone are unique per business in "customers". Until now that counted every row,
-- so a contact taken off the list ("deletedAt" set) still held both: nobody on the list could
-- be given that email or that number, and the reply had to say a removed contact held it.
-- This makes the two rules count only the contacts ON the list. A removed contact keeps its
-- email and number on its own row, for the day it is brought back.
--
-- NO ROW CHANGES AND NO COLUMN CHANGES. Two indexes are replaced by narrower ones of the same
-- name. Every row that satisfied the old rule satisfies the new one, so it cannot fail on the
-- data. The table is briefly locked for writes while the two indexes are rebuilt (the migration
-- runs in one transaction, so there is no moment with no rule). Every statement can be run again
-- without harm.
--
-- THE CODE WORKS BEFORE AND AFTER IT. It reads from the database's own catalog which rule is
-- in force (server/removedContact.ts, ruleCountsRemoved): before this has run, a removed
-- contact's email or number is refused and the reply names who holds it; after, it is taken.
-- A removed contact who had opted out of email or texts keeps that with the address either way.

DROP INDEX IF EXISTS "customers_business_email_uq";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customers_business_email_uq" ON "customers" USING btree ("businessId","email") WHERE "deletedAt" IS NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS "customers_business_phone_uq";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customers_business_phone_uq" ON "customers" USING btree ("businessId","phone") WHERE "deletedAt" IS NULL;
