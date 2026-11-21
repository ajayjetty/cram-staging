-- WHAT A FORM CALLS ITSELF, TYPED (FIX4 D, the owner's yes 11-01: "the document's kind and title come from its template: a proposal is
-- 'Proposal to Lease', not 'letter of intent'"; rule 14). A form's own title as it prints at its top, read from the form by Claude and kept
-- on the form; a document made from it is titled and named by it. None on a form kept before 0220: a letter of intent form is still named
-- by its kind, and a form of any other kind is read for its title at its next fill. Additive: one nullable column, no row changed. Safe to
-- run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0220_template_form_title
ALTER TABLE "documentTemplates" ADD COLUMN IF NOT EXISTS "formTitle" varchar(120);
