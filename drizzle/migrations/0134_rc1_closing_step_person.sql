-- RC1, CLOSINGS (the owner 10-23: a closing is its deal; every link made at creation, by id; no copies). A closing step's person was
-- matched to his contacts (personOf) and then kept by name only ("who"). "closingSteps"."whoContactId" keeps them by their contact's
-- id, linked when he names them, with its index; the name is read through the contact (the step contract's follows), and "who" is
-- marked as the name as written. Additive only: one empty column, its index, a comment; no rows changed, nothing dropped.
-- Safe to run twice. Run BEFORE the code that writes it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0134_rc1_closing_step_person
ALTER TABLE "closingSteps" ADD COLUMN IF NOT EXISTS "whoContactId" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "closing_steps_business_who_idx" ON "closingSteps" ("businessId", "whoContactId");
--> statement-breakpoint
COMMENT ON COLUMN "closingSteps"."who" IS 'The person''s name as written, on updatedAt. Read through their contact (whoContactId) while one is tied (RC1).';
