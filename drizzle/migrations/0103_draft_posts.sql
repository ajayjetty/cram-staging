-- A POST AS A DRAFT (the owner's spec 10-22, HORIZONTAL-ONE-WAY, kind 3): a social post Claude writes is a draft of kind post; it
-- needs the account it is for and its picture, each its own typed column on the draft.
--   1. drafts.platform: the account a post is for (facebook, instagram, twitter, google, yelp), as the post table names them.
--   2. drafts.imageUrl: the picture drawn for it, or his own photo's address; null when none.
-- Additive: two nullable columns; nothing is moved or dropped. Safe to run twice. Run BEFORE the code that writes them goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0103_draft_posts
ALTER TABLE "drafts" ADD COLUMN IF NOT EXISTS "platform" varchar(32);
--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN IF NOT EXISTS "imageUrl" text;
