-- RC1 (the owner 10-23: no copies, one identity rule per kind, every link made at creation). Additive only: new empty columns, their
-- indexes, and column comments that mark the kept copies as what they were when written; nothing moved, changed or deleted.
--  - customers."otherPhones": a contact's other numbers. One email is one contact; a file printing another number for it adds that
--    number here, flagged, never dropped (contacts.ts holderOf matches on it).
--  - customers."keptApartFrom": the contacts he said are not this one, by id, on both of the pair (his word on two brokers of one email);
--    the contact rule never takes one of them for the other.
--  - appointments."dealId": the deal a booking is for, by id, linked when it is booked (L76), with its index.
--  - deliverables."listingId" and "contactId": the space and the client a document is about, by id, linked when it is made, indexed.
--  - Every kept copy of another record's value is marked, by a comment on its column, as what it was on its row's date; the value is
--    read through its source by id (defineEntity follows). A snapshot (a sent message, a document as made, a shortlist as shown) is
--    marked as one with its date column. Comments only: no row changes.
--  - listingChecks."listingId": the listing a broker's answer is about, by id, linked when it is recorded, indexed.
-- Safe to run twice. Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0129_rc1_links_and_numbers
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "otherPhones" text[];
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "keptApartFrom" integer[];
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "dealId" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "appointments_business_deal_idx" ON "appointments" ("businessId", "dealId");
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "listingId" integer;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "contactId" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliverables_business_listing_idx" ON "deliverables" ("businessId", "listingId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliverables_business_contact_idx" ON "deliverables" ("businessId", "contactId");
--> statement-breakpoint
COMMENT ON COLUMN "appointments"."customerName" IS 'As booked, on createdAt. Read through its contact (customerId) while one is tied (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "appointments"."customerPhone" IS 'As booked, on createdAt. Read through its contact (customerId) while one is tied (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "appointments"."customerEmail" IS 'As booked, on createdAt. Read through its contact (customerId) while one is tied (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "tasks"."contactName" IS 'The contact''s name on createdAt. Read through its contact (contactId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "tasks"."dealTitle" IS 'The deal''s title on createdAt. Read through its deal (dealId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "dealShowingAttendees"."name" IS 'Their name on createdAt. Read through their contact (contactId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "closingRecords"."dealTitle" IS 'The deal''s title as last written (updatedAt). Read through its deal (dealId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "followUpRecords"."dealTitle" IS 'The deal''s title as last written (updatedAt). Read through its deal (dealId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "exchangeRecords"."dealTitle" IS 'The deal''s title as last written (updatedAt). Read through its deal (dealId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "signatureRecords"."dealTitle" IS 'The deal''s title as last written (updatedAt). Read through its deal (dealId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "carryRecords"."dealTitle" IS 'The deal''s title as last written (updatedAt). Read through its deal (dealId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "heldSends"."recipient" IS 'Snapshot once sent (sentAt): the address it went to. While held, read through its first recipient''s contact (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "heldSendRecipients"."name" IS 'Snapshot once its message was sent (heldSends.sentAt); while held, read through the contact (contactId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "heldSendRecipients"."email" IS 'Snapshot once its message was sent (heldSends.sentAt); while held, read through the contact (contactId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "heldSendRecipients"."phone" IS 'Snapshot once its message was sent (heldSends.sentAt); while held, read through the contact (contactId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "draftRecipients"."name" IS 'Snapshot once the draft is done or replaced; while open, read through the contact (contactId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "draftRecipients"."email" IS 'Snapshot once the draft is done or replaced; while open, read through the contact (contactId) (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "searchRankingRows"."address" IS 'Snapshot: the row as shown, on createdAt; the listing itself by listingId (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "searchRankingRows"."facts" IS 'Snapshot: the facts as shown, on createdAt; the listing itself by listingId (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverables"."clientName" IS 'Snapshot: the client as named when the document was made (createdAt); the client by contactId (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deals"."spaceSf" IS 'The size said for the deal itself; a deal on a listing reads the listing''s one size by marketListingId when none is said (RC1). A value kept before RC1 was copied from the listing at the open, on openedAt.';
--> statement-breakpoint
COMMENT ON COLUMN "listings"."contactPhone" IS 'The broker''s number as the listing''s latest reading prints it (lastSeenAt); the broker contact by contactId (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "listings"."contactEmail" IS 'The broker''s email as the listing''s latest reading prints it (lastSeenAt); the broker contact by contactId (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "leadRecords"."client" IS 'The person''s name on createdAt; the person by contactId (RC1 audit: not yet read through).';
--> statement-breakpoint
COMMENT ON COLUMN "repairs"."tenantName" IS 'The tenant''s name on createdAt; the tenancy by tenancyId (RC1 audit: not yet read through).';
--> statement-breakpoint
COMMENT ON COLUMN "repairs"."vendorName" IS 'The vendor''s name as written; the vendor by vendorContactId (RC1 audit: not yet read through).';
--> statement-breakpoint
COMMENT ON COLUMN "tenancies"."tenantName" IS 'The tenant''s name as written; the tenant by customerId (RC1 audit: not yet read through).';
--> statement-breakpoint
ALTER TABLE "listingChecks" ADD COLUMN IF NOT EXISTS "listingId" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listing_checks_business_listing_idx" ON "listingChecks" ("businessId", "listingId");
