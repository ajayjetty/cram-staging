-- RC1, LEADS (the owner 10-23: a lead is its contact and its company; every link made at creation, by id; no copies).
--  - "leadRecords"."companyContactId": the company's own contact, by its id, linked when the lead opens (it was kept as its name only,
--    "company"), with its index. The lead identity rule (leadIdentity.ts) compares it.
--  - Comments mark the kept copies: the person's, the company's and the referrer's names, each read through its contact by id while
--    one is tied (the lead contract's follows); the agreement's title as it was filed (a snapshot: no document id is kept for it).
-- Additive only: one empty column, its index, comments; no rows changed, nothing dropped. Safe to run twice. Run BEFORE the code
-- that writes it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0133_rc1_lead_company
ALTER TABLE "leadRecords" ADD COLUMN IF NOT EXISTS "companyContactId" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lead_records_business_company_idx" ON "leadRecords" ("businessId", "companyContactId");
--> statement-breakpoint
COMMENT ON COLUMN "leadRecords"."client" IS 'The person''s name as written, on createdAt. Read through their contact (contactId) while one is tied (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "leadRecords"."company" IS 'The company''s name as written, on createdAt. Read through its contact (companyContactId) while one is tied (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "leadRecords"."referrerName" IS 'The referrer''s name as written, on createdAt. Read through their contact (referrerContactId) while one is tied (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "leadRecords"."agreementTitle" IS 'Snapshot: the agreement''s title as filed, on agreementFiledOn (RC1).';
