-- A REVIEW ASK'S SITE AND A FEEDBACK'S SENTIMENT, AS SAID (the owner's BUILD-1031 Rule 4: empty means unknown).
--   reviewRequests."platform": an ask whose draft named no review site was kept as a Google ask; the site is now kept only as said.
--   feedback."sentiment": a text the reader could not read, or read with no sentiment, was kept as neutral (and the column's default was
--   positive); it is now kept only as read.
-- Additive: each column's NOT NULL (and the sentiment default) is dropped. Nothing is moved, filled or dropped; every row on file keeps its
-- value. Old-shape count: none (a row with no value cannot exist before this). Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0206_review_site_and_feedback_sentiment_unknown
ALTER TABLE "reviewRequests" ALTER COLUMN "platform" DROP NOT NULL;
--> statement-breakpoint
COMMENT ON COLUMN "reviewRequests"."platform" IS 'The review site the ask is for, as said; null when none was (0206, BUILD-1031 Rule 4).';
--> statement-breakpoint
ALTER TABLE "feedback" ALTER COLUMN "sentiment" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "feedback" ALTER COLUMN "sentiment" DROP NOT NULL;
--> statement-breakpoint
COMMENT ON COLUMN "feedback"."sentiment" IS 'positive | neutral | negative, as read; null when it was not read (0206, BUILD-1031 Rule 4).';
