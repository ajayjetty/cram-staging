-- RC1, DOCUMENTS, DRAFTS, PAGES AND POSTS (the owner 10-23: every link made at creation, by id; a snapshot marked with its date).
--  - "socialPosts"."draftId": the draft a post was made from, by its id, with its index. It was kept only as words in "requestedBy"
--    ("draft #12"); what the post is about is that draft's links (draftLinks), now reached by id.
--  - Comments mark the documents' own rows as snapshots of the document as made, each on its row's createdAt: a survey's rows and
--    spaces, a client page's rows, a flyer's figures and broker. A document made again reads its records fresh.
-- Additive only: one empty column, its index, comments; no rows changed, nothing dropped. Safe to run twice. Run BEFORE the code
-- that writes it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0136_rc1_post_draft_and_documents_dated
ALTER TABLE "socialPosts" ADD COLUMN IF NOT EXISTS "draftId" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_posts_business_draft_idx" ON "socialPosts" ("businessId", "draftId");
--> statement-breakpoint
COMMENT ON COLUMN "socialPosts"."requestedBy" IS 'Who asked for it, as words; a post made from a draft keeps the draft by draftId (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableSurveyRows"."address" IS 'Snapshot: the address as the survey showed it, on createdAt; the listing itself by its id (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableSurveySpaces"."basis" IS 'Snapshot: the basis as the survey showed it, on createdAt (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableClientPageRows"."address" IS 'Snapshot: the address as the client page showed it, on createdAt (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableClientPageRows"."buildingSf" IS 'Snapshot: the building size as the client page showed it, on createdAt (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableClientPageRows"."contactPhone" IS 'Snapshot: the broker''s number as the client page showed it, on createdAt (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableFlyers"."availableSf" IS 'Snapshot: the size as the flyer showed it, on createdAt (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableFlyers"."contactName" IS 'Snapshot: the broker as the flyer showed them, on createdAt (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableFlyers"."contactPhone" IS 'Snapshot: the broker''s number as the flyer showed it, on createdAt (RC1).';
--> statement-breakpoint
COMMENT ON COLUMN "deliverableFlyers"."contactEmail" IS 'Snapshot: the broker''s email as the flyer showed it, on createdAt (RC1).';
