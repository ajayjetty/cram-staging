-- ONE NAME, TWO NUMBERS, NO EMAIL TO DECIDE: A TYPED QUESTION, ASKED ONCE (Flow 11, the owner's run 10-23: a broker's name printed with
-- different numbers on different listings was never asked about). "customers" gains:
--  - "mayBeSameAs" (integer[]): the contacts of this one's whole name that the save could not tell apart by the one contact rule
--    (personMatch.ts matchPerson: no email or number decides it), by #id; recorded by the upload's save, never read for meaning.
--  - "sameAskedAt" (timestamptz): when Claude was handed the question to ask him, so it is asked once. His answer is kept as his word
--    already is: the same person, merged by marking (mergedIntoId; both numbers kept); different people, keptApartFrom on both.
-- Additive: two empty columns; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0149_contact_may_be_same
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "mayBeSameAs" integer[];
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "sameAskedAt" timestamp with time zone;
--> statement-breakpoint
COMMENT ON COLUMN "customers"."mayBeSameAs" IS 'Contacts of this one''s name the save could not tell apart by the contact rule, by id (Flow 11, 0149); asked once.';
--> statement-breakpoint
COMMENT ON COLUMN "customers"."sameAskedAt" IS 'When Claude was handed the may-be-the-same-person question for this contact (Flow 11, 0149), so it is asked once.';
