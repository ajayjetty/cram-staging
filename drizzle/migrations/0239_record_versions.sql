-- A version on contacts, buildings, listings, client searches and deals (task 36): every write through the record's store raises it, so
-- two edits made on the same reading cannot silently overwrite each other. Additive: every row on file starts at 0.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 0 NOT NULL;
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 0 NOT NULL;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 0 NOT NULL;
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 0 NOT NULL;
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 0 NOT NULL;
