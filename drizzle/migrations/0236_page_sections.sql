-- 2.12 (desk 1fy item 6; IMPACT-2.12, passed): a library of themes and sections. Additive: six new columns, three new tables; no row is
-- changed but the backfill of the drawn template, and none is removed (rules 5, 18). Numbered at merge, after the branches before it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0236_page_sections

-- The template and version each item is drawn with (IMPACT-2.12 section 1). Every existing website, post, page and document is drawn as
-- today's layout, `classic` / `2026-11`, so each renders exactly as now; only a new item, or one he moves on his word, takes another.
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "drawnTemplate" varchar(24);
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "drawnVersion" varchar(16);
--> statement-breakpoint
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "drawnTemplate" varchar(24);
--> statement-breakpoint
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "drawnVersion" varchar(16);
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "drawnTemplate" varchar(24);
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "drawnVersion" varchar(16);
--> statement-breakpoint
UPDATE "businesses" SET "drawnTemplate" = 'classic', "drawnVersion" = '2026-11' WHERE "drawnTemplate" IS NULL;
--> statement-breakpoint
UPDATE "microsites" SET "drawnTemplate" = 'classic', "drawnVersion" = '2026-11' WHERE "drawnTemplate" IS NULL;
--> statement-breakpoint
UPDATE "deliverables" SET "drawnTemplate" = 'classic', "drawnVersion" = '2026-11' WHERE "drawnTemplate" IS NULL;
--> statement-breakpoint

-- ONE ORDERED PART OF A PIECE (the kind page_section): its owner (website / page / document / design, by #id), its place, its library
-- kind, its heading and words. Taken off by removedAt, never deleted (rule 5).
CREATE TABLE IF NOT EXISTS "pageSections" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "ownerKind" varchar(16) NOT NULL,
  "ownerId" integer NOT NULL,
  "position" integer NOT NULL,
  "kind" varchar(24) NOT NULL,
  "heading" text,
  "words" text,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pageSections_owner_idx" ON "pageSections" USING btree ("businessId","ownerKind","ownerId","position");
--> statement-breakpoint

-- A SECTION'S ITEMS, EACH PART TYPED AS STORED (a feature, a term, a table row, a card, a question, a tier, a stat, a quote, an event, a
-- photo, a form field), so no part of a section he has is dropped (rule 1).
CREATE TABLE IF NOT EXISTS "pageSectionItems" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "sectionId" integer NOT NULL REFERENCES "pageSections"("id"),
  "position" integer NOT NULL,
  "title" text, "detail" text, "label" text, "value" text, "was" text,
  "q" text, "a" text, "quote" text, "attribution" text, "rating" integer,
  "price" text, "cadence" text, "when" text, "url" text, "caption" text,
  "cells" text[],
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pageSectionItems_section_idx" ON "pageSectionItems" USING btree ("businessId","sectionId","position");
--> statement-breakpoint

-- A SECTION'S RECORDS BY #ID (a photo, a review, a listing, a figure's record, an item of the kept read of his sources): resolved at
-- render through the one resolver; a record that is gone reads as not on file.
CREATE TABLE IF NOT EXISTS "pageSectionRefs" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "sectionId" integer NOT NULL REFERENCES "pageSections"("id"),
  "position" integer NOT NULL,
  "kind" varchar(24) NOT NULL,
  "recordId" integer NOT NULL,
  "field" varchar(64),
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pageSectionRefs_section_idx" ON "pageSectionRefs" USING btree ("businessId","sectionId","position");
--> statement-breakpoint

-- Each table behind the tenant wall, as every table of his.
ALTER TABLE "pageSections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageSections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pageSections_tenant" ON "pageSections";
--> statement-breakpoint
CREATE POLICY "pageSections_tenant" ON "pageSections" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "pageSections" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "pageSections_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "pageSectionItems" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageSectionItems" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pageSectionItems_tenant" ON "pageSectionItems";
--> statement-breakpoint
CREATE POLICY "pageSectionItems_tenant" ON "pageSectionItems" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "pageSectionItems" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "pageSectionItems_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "pageSectionRefs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pageSectionRefs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pageSectionRefs_tenant" ON "pageSectionRefs";
--> statement-breakpoint
CREATE POLICY "pageSectionRefs_tenant" ON "pageSectionRefs" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "pageSectionRefs" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "pageSectionRefs_id_seq" TO cram_app;
