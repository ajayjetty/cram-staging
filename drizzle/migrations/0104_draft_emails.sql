-- AN EMAIL AS A DRAFT (the owner's spec 10-22, HORIZONTAL-ONE-WAY, kind 4): an email Claude writes is a draft of kind email; who it
-- goes to and what it is for are typed, each in its own column or row.
--   1. "draftRecipients": one row per person an email draft goes to: the contact by id when on file, the name and address as
--      drafted (an address not on file is null: the email cannot go to them until he gives one). Under the account's row security.
--   2. drafts.purpose: message (to the people named), campaign (to a list of his contacts, with its opens tracked) or review_ask
--      (asks for a review, with the business's review page link); drafts.reviewSite: the review site a review ask is for.
--   3. draftLinks.documentId: a document of his a draft is about or carries (a survey to email).
-- Additive: one new table, three nullable columns; nothing is moved or dropped. Safe to run twice. Run BEFORE the code that
-- writes them goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0104_draft_emails
CREATE TABLE IF NOT EXISTS "draftRecipients" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "draftId" integer NOT NULL,
  "position" integer NOT NULL,
  "contactId" integer,
  "name" text,
  "email" varchar(320),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "draftRecipients_draft_idx" ON "draftRecipients" ("businessId", "draftId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "draftRecipients" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "draftRecipients_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "draftRecipients" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "draftRecipients" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "draftRecipients_tenant" ON "draftRecipients";
--> statement-breakpoint
CREATE POLICY "draftRecipients_tenant" ON "draftRecipients" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN IF NOT EXISTS "purpose" varchar(16);
--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN IF NOT EXISTS "reviewSite" varchar(32);
--> statement-breakpoint
ALTER TABLE "draftLinks" ADD COLUMN IF NOT EXISTS "documentId" integer;
