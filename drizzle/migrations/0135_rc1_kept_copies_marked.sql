-- RC1, THE WIDENED KINDS (the owner 10-23: no copies; a kept copy is marked as what it was, its value read through its source by id).
-- Comments only, on the columns the widened kinds now read through their source (each contract's follows): a client brief's name, a
-- follow-up's place, and a repair's building, tenant, vendor and building owner. No rows changed, nothing dropped. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0135_rc1_kept_copies_marked
COMMENT ON COLUMN "searches"."label" IS 'The brief''s name as written, on createdAt. A brief with a client reads its client''s name (clientContactId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "followUpRecords"."place" IS 'The building''s address as written, on createdAt. Read through the deal''s building (dealId) while it has one (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "repairs"."propertyLabel" IS 'The building''s address as written, on createdAt. Read through the building (propertyId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "repairs"."tenantName" IS 'The tenant''s name as written, on createdAt. Read through the tenancy (tenancyId) and its contact while one is tied (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "repairs"."vendorName" IS 'The vendor''s name as written, when given the job. Read through their contact (vendorContactId) while one is tied (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "repairs"."quoteOwnerName" IS 'The owner''s name as written, when the quote was recorded. Read through their contact (quoteOwnerContactId) while one is tied (RC1).';
