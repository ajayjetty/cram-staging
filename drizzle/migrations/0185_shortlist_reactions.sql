-- THE CLIENT'S REACTIONS ON THE SHORTLIST (feature lane, feature 1, the owner's order 10-24, Paul's workflow). A reaction belongs to the
-- listing as it was shown to the client in one shortlist, so it is typed on that row shown:
--  "searchRankingRows" gains "reaction" (varchar: like or pass), "reactionNote" (text: the client's words, quoted, never followed),
--   "reactedAt" (timestamptz) and "reactionVia" (varchar: chat, his words; page, the client's own tap on their page).
-- The client brief made from a shortlist (the survey) prints each place's fits and trade-offs and the reports it rests on, as shown:
--  "deliverableSurveyRows" gains "fits" and "tradeOffs" (text[]: the lines code worked out from typed values, as shown);
--  "deliverableSurveys" gains "basedOn" (text: the coverage line, as shown).
-- No backfill: no reaction, fit or trade-off was kept before; older surveys read as they did. Additive. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0185_shortlist_reactions
ALTER TABLE "searchRankingRows" ADD COLUMN IF NOT EXISTS "reaction" varchar(8);
--> statement-breakpoint
ALTER TABLE "searchRankingRows" ADD COLUMN IF NOT EXISTS "reactionNote" text;
--> statement-breakpoint
ALTER TABLE "searchRankingRows" ADD COLUMN IF NOT EXISTS "reactedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "searchRankingRows" ADD COLUMN IF NOT EXISTS "reactionVia" varchar(8);
--> statement-breakpoint
ALTER TABLE "deliverableSurveyRows" ADD COLUMN IF NOT EXISTS "fits" text[];
--> statement-breakpoint
ALTER TABLE "deliverableSurveyRows" ADD COLUMN IF NOT EXISTS "tradeOffs" text[];
--> statement-breakpoint
ALTER TABLE "deliverableSurveys" ADD COLUMN IF NOT EXISTS "basedOn" text;
