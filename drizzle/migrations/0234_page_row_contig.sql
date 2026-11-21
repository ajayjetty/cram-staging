-- THE LARGEST CONTIGUOUS SIZE ON A CLIENT PAGE'S PLACE (R1 fix 2, the owner's test 11-04: a brochure stopped twice, "a document's pageRow was
-- given contigSf, which has no typed home"): tracker T2's page rows carry the listing's maxContigSf, typed, in its own column. Additive: older
-- pages keep none and print their size band as before (rule 18).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0234_page_row_contig
ALTER TABLE "deliverableClientPageRows" ADD COLUMN IF NOT EXISTS "contigSf" double precision;
