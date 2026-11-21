-- WHAT A PERSON IS AT A CLIENT COMPANY, TYPED (the plan 11-02, step 4; the desk's ruling Q2 (a)): the kind of role on a tie between a person
-- and a company (contact.ts TIE_ROLE_KINDS: representative, broker, decision_maker, finance, operations, other), his words kept beside it in
-- role as before. Additive and shape only: one nullable column, no row changed, no backfill (no data repair): a tie kept before 0223 reads
-- "role not typed" with its words shown. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0223_contact_tie_role_kind
ALTER TABLE "contactTies" ADD COLUMN IF NOT EXISTS "roleKind" varchar(24);
