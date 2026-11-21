-- A FORM'S BLANK MAP AS CLAUDE PROPOSED IT, KEPT UNTIL HE CONFIRMS (the owner 10-24: "keep Claude's proposed map when the confirm ask is
-- shown, so my yes confirms exactly what I saw; a confirm that differs from it is refused"). When the map to confirm is shown to him,
-- the places as Claude placed them are kept here, one typed row each, the same parts as "templatePlaceholders"; nothing is written to
-- the form's map yet. His yes promotes exactly these rows (marked promotedAt); a newer proposal marks the older one removedAt. Never
-- deleted (rule 5).
-- Added: the table "templateProposedBlanks" (id, businessId, templateId REFERENCES "documentTemplates"("id"), position, token, label,
-- field, trailingWord, leadingWord, leadingMark, trailingWords, rowLabel, part, everyPlace, fillAs, unit, name, proposedAt, proposedBy,
-- promotedAt, removedAt, createdAt), its business and form indexes, and its row policy.
-- Additive only: a new table; nothing moved, dropped or changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0171_template_map_proposed
CREATE TABLE IF NOT EXISTS "templateProposedBlanks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "templateId" integer NOT NULL REFERENCES "documentTemplates"("id"),
  "position" integer NOT NULL,
  "token" text NOT NULL,
  "label" text NOT NULL,
  "field" text,
  "trailingWord" text,
  "leadingWord" text,
  "leadingMark" text,
  "trailingWords" text,
  "rowLabel" text,
  "part" text,
  "everyPlace" boolean,
  "fillAs" varchar(8),
  "unit" varchar(8),
  "name" text,
  "proposedAt" timestamp with time zone DEFAULT now() NOT NULL,
  "proposedBy" integer,
  "promotedAt" timestamp with time zone,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "template_proposed_blanks_business_idx" ON "templateProposedBlanks" USING btree ("businessId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "template_proposed_blanks_template_idx" ON "templateProposedBlanks" USING btree ("templateId");
--> statement-breakpoint
ALTER TABLE "templateProposedBlanks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "templateProposedBlanks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "templateProposedBlanks_tenant" ON "templateProposedBlanks";
--> statement-breakpoint
CREATE POLICY "templateProposedBlanks_tenant" ON "templateProposedBlanks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
