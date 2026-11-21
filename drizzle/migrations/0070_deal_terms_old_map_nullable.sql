-- A ROUND OF TERMS CAN BE SAVED AGAIN (10-20). The old any-key map "dealTerms"."terms" is retired: every term is its own typed
-- column since migration 0050, and the app never reads the map. It stayed NOT NULL with no default, so every new round written
-- since 93b049b68 (10-18), which writes only the typed columns, was refused by Postgres (23502, not-null violation) and no round
-- of terms was saved. This lets the retired column be empty on a new round.
-- Additive only: nothing is dropped, renamed, deleted or rewritten; every row keeps every value. Safe to run twice.
-- Run: npx tsx scripts/db-migrate.ts --only 0070_deal_terms_old_map_nullable
ALTER TABLE "dealTerms" ALTER COLUMN "terms" DROP NOT NULL;
