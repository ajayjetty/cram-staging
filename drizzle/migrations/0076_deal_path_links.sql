-- EVERY LINK ON THE PATH CLIENT -> REQUIREMENTS -> SHORTLIST -> LISTING -> BUILDING -> DEAL -> LETTER IS A REAL FOREIGN KEY, AND A
-- LETTER KEEPS THE ROUND OF TERMS IT STATES (10-20; the owner's lifecycle order, rule 4: explicit relationships, never only in
-- notes or JSON). 0071 made the listing's building, the deal's listing and a round's deal real keys; this makes the rest.
--   1. "deliverablePapers"."termsRoundId": the round of terms a letter (an LOI, a purchase offer) was filled from, dealTerms.id.
--      Written by draft_loi with the letter (loiWork.ts, generate.ts roundId).
--   2. A foreign key on each id column of the path that held an id with none: a client search's client ("searches"."clientContactId")
--      and its deal ("searches"."dealId"); a document's deal ("deliverables"."dealId") and building ("deliverables"."propertyId");
--      a deal's signing ties ("deals"."letDealId", "tiedListingId", "lostToDealId") and the upload its agreement was read from
--      ("deals"."agreementReadUploadId"). Each is added NOT VALID: every new or changed value is checked from now on, and no
--      row on file is read, changed or refused by adding it (a row on file whose id points at nothing stays exactly as it is).
-- Additive only: one column and one index added, nine constraints added; nothing is dropped, renamed, deleted or rewritten;
-- every row keeps every value. Safe to run twice (IF NOT EXISTS, and each constraint only when it is not on file by its name).
-- Run: npx tsx scripts/db-migrate.ts --only 0076_deal_path_links
ALTER TABLE "deliverablePapers" ADD COLUMN IF NOT EXISTS "termsRoundId" integer REFERENCES "dealTerms"("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliverable_papers_terms_round_idx" ON "deliverablePapers" USING btree ("termsRoundId");
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'searches_clientContactId_customers_id_fk') THEN
    ALTER TABLE "searches" ADD CONSTRAINT "searches_clientContactId_customers_id_fk" FOREIGN KEY ("clientContactId") REFERENCES "customers"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'searches_dealId_deals_id_fk') THEN
    ALTER TABLE "searches" ADD CONSTRAINT "searches_dealId_deals_id_fk" FOREIGN KEY ("dealId") REFERENCES "deals"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deliverables_dealId_deals_id_fk') THEN
    ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_dealId_deals_id_fk" FOREIGN KEY ("dealId") REFERENCES "deals"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deliverables_propertyId_properties_id_fk') THEN
    ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_propertyId_properties_id_fk" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_letDealId_deals_id_fk') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_letDealId_deals_id_fk" FOREIGN KEY ("letDealId") REFERENCES "deals"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_tiedListingId_deals_id_fk') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_tiedListingId_deals_id_fk" FOREIGN KEY ("tiedListingId") REFERENCES "deals"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_lostToDealId_deals_id_fk') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_lostToDealId_deals_id_fk" FOREIGN KEY ("lostToDealId") REFERENCES "deals"("id") NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_agreementReadUploadId_businessDocuments_id_fk') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_agreementReadUploadId_businessDocuments_id_fk" FOREIGN KEY ("agreementReadUploadId") REFERENCES "businessDocuments"("id") NOT VALID;
  END IF;
END $$;
