-- A DOCUMENT'S STATUS COUNTS ITS BLANKS (B1, the owner's build-1030; inv-1029 (j): a letter with 12 blanks was said "ready" on its card
-- and on the next step's line). One typed count on the document beside its status: how many of its paper's blanks are still empty,
-- written with the blanks (documentValues.ts). The status stays as it is (a ready letter's link opens); the screen says "12 still blank".
-- Additive: one column, and each document that has a paper gets its count from that paper's own typed list (deliverablePapers.blanks);
-- nothing else is changed. A document with no paper keeps null. Safe to run twice (the fill sets only what is still null).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0191_document_blanks_left
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "blanksLeft" integer;
--> statement-breakpoint
UPDATE "deliverables" d SET "blanksLeft" = COALESCE(array_length(p."blanks", 1), 0) FROM "deliverablePapers" p WHERE p."deliverableId" = d."id" AND p."businessId" = d."businessId" AND d."blanksLeft" IS NULL;
