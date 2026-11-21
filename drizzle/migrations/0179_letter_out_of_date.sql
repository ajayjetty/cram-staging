-- A LETTER MADE BEFORE ITS DEAL CHANGED IS SAID OUT OF DATE (L153, the owner 10-25: an out-of-date letter's card said "ready"). The moment
-- its deal's terms or facts changed after it was made; its status stays "ready" so the link he sent still opens (public.ts serves a ready
-- document). Old rows keep none: read as not marked (rule 18).
-- Added: deliverables."outOfDateAt". Additive only: one nullable column; nothing moved, dropped or changed. Safe to run twice. Run BEFORE
-- the code that writes it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0179_letter_out_of_date
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "outOfDateAt" timestamp with time zone;
