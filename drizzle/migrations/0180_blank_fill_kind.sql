-- HOW EACH LINE OF A FORM IS FILLED, TYPED (L174, the owner's LOI retest 10-26: the acceptance block's Signature, Name and "Dated" lines were
-- counted as blanks to fill, so the letter could never be sent). Each place on a form's map is one of three kinds: "deal" (filled from the
-- deal or his records), "by_hand" (filled by hand before it is sent) or "signing" (left empty for signing; never a blank that blocks a send).
-- Old rows keep none: read as before, "deal" when a field is placed and "by_hand" otherwise (rule 18).
-- A FORM REPLACED BY ANOTHER, TYPED (L175, the owner 10-26: his LOI filed twice as forms #51 and #52; he keeps #52): the old form is marked
-- (removedAt) and names the form that replaced it (replacedById), never deleted.
-- Added: templatePlaceholders."fillKind", templateProposedBlanks."fillKind" and documentTemplates."replacedById". Additive only: three nullable
-- columns; nothing moved, dropped or changed. Safe to run twice. Run BEFORE the code that writes it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0180_blank_fill_kind
ALTER TABLE "templatePlaceholders" ADD COLUMN IF NOT EXISTS "fillKind" varchar(12);
ALTER TABLE "templateProposedBlanks" ADD COLUMN IF NOT EXISTS "fillKind" varchar(12);
ALTER TABLE "documentTemplates" ADD COLUMN IF NOT EXISTS "replacedById" integer;
