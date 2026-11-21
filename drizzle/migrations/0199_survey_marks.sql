-- A SURVEY'S MARKS, TYPED (the owner's BUILD-1031, W4: label one place preferred and another backup, include the open
-- follow-ups, say which places were toured, and make clear which report the availability is from; none of these had a column,
-- so fill_document could not carry them and a second survey was made without them).
--   deliverableSurveyRows."shortlistRole": preferred | backup, as Claude typed it from his words; null when he gave the place none.
--   deliverableSurveyRows."toured": whether a held showing of the place is on file for the client, read by code when the survey was made.
--   deliverableSurveyRows."availableAsOf": the day of the report its availability is from (the listing's sourceAsOf), read by code.
--   deliverableSurveys."followUps" / "followUpTaskIds": the client search's open tasks as the survey showed them, each with its task's id.
-- Additive: five nullable columns. Nothing is moved or dropped. A survey made before reads as before (no role, toured and date not
-- shown, no follow-ups) and is listed by scripts/feat1031-proof/survey-marks.ts (old-shape count). Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0199_survey_marks
ALTER TABLE "deliverableSurveyRows" ADD COLUMN IF NOT EXISTS "shortlistRole" varchar(12);
--> statement-breakpoint
COMMENT ON COLUMN "deliverableSurveyRows"."shortlistRole" IS 'preferred | backup, as Claude typed it from his words; null: none given (0199, BUILD-1031 W4).';
--> statement-breakpoint
ALTER TABLE "deliverableSurveyRows" ADD COLUMN IF NOT EXISTS "toured" boolean;
--> statement-breakpoint
COMMENT ON COLUMN "deliverableSurveyRows"."toured" IS 'Whether a held showing of the place was on file for the client when the survey was made; null on a survey made before 0199 (0199).';
--> statement-breakpoint
ALTER TABLE "deliverableSurveyRows" ADD COLUMN IF NOT EXISTS "availableAsOf" date;
--> statement-breakpoint
COMMENT ON COLUMN "deliverableSurveyRows"."availableAsOf" IS 'The day of the report its availability is from (the listing''s sourceAsOf when the survey was made) (0199).';
--> statement-breakpoint
ALTER TABLE "deliverableSurveys" ADD COLUMN IF NOT EXISTS "followUps" text[];
--> statement-breakpoint
ALTER TABLE "deliverableSurveys" ADD COLUMN IF NOT EXISTS "followUpTaskIds" integer[];
--> statement-breakpoint
COMMENT ON COLUMN "deliverableSurveys"."followUps" IS 'The client search''s open tasks as the survey showed them, in order; followUpTaskIds holds each one''s task id (0199).';
