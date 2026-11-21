-- ONE WAY OF WORKING FOR CONTENT (the owner's spec 10-22, HORIZONTAL-ONE-WAY.md): Claude writes every page, post, email, document,
-- image and reminder from the account's records; the app keeps it as a versioned draft, renders it, and does the real-world action
-- only on the owner's yes.
--   1. "drafts": one row per version (a revision is a new row pointing back to the one it revises; nothing is written over). A
--      page's versions share one address (slug).
--   2. "draftLinks": one row per record a draft is about, by its typed id.
--   3. "draftBindings": one row per bound figure of a living draft (a page): the view, the row's id, the column; rendered from the
--      view every time the page is shown, so a record's change shows on every page at once.
--   4. "draftFlags": one row per figure the number check flagged (never a block).
--   5. "draftActions": one row per action on a draft (send, post, publish, schedule): who approved it, when, what went out, result.
-- Each table under the account's row security like every record. Additive: nothing is moved or dropped. Safe to run twice.
-- Run BEFORE the code that writes them goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0102_drafts
CREATE TABLE IF NOT EXISTS "drafts" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "kind" varchar(32) NOT NULL,
  "version" integer NOT NULL,
  "previousDraftId" integer,
  "status" varchar(16) NOT NULL,
  "title" text,
  "content" text NOT NULL,
  "slug" varchar(120),
  "publishedAt" timestamp with time zone,
  "supersededAt" timestamp with time zone,
  "createdBy" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "drafts_business_kind_idx" ON "drafts" ("businessId", "kind");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "drafts_slug_idx" ON "drafts" ("slug");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "drafts_previous_idx" ON "drafts" ("previousDraftId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "drafts" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "drafts_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "drafts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "drafts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "drafts_tenant" ON "drafts";
--> statement-breakpoint
CREATE POLICY "drafts_tenant" ON "drafts" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "draftLinks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "draftId" integer NOT NULL,
  "propertyId" integer,
  "listingId" integer,
  "contactId" integer,
  "dealId" integer,
  "searchId" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "draftLinks_draft_idx" ON "draftLinks" ("businessId", "draftId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "draftLinks" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "draftLinks_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "draftLinks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "draftLinks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "draftLinks_tenant" ON "draftLinks";
--> statement-breakpoint
CREATE POLICY "draftLinks_tenant" ON "draftLinks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "draftBindings" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "draftId" integer NOT NULL,
  "marker" varchar(64) NOT NULL,
  "viewName" varchar(64) NOT NULL,
  "rowId" integer NOT NULL,
  "columnName" varchar(64) NOT NULL,
  "extrasKey" varchar(120),
  "format" varchar(16) NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "draftBindings_draft_idx" ON "draftBindings" ("businessId", "draftId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "draftBindings" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "draftBindings_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "draftBindings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "draftBindings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "draftBindings_tenant" ON "draftBindings";
--> statement-breakpoint
CREATE POLICY "draftBindings_tenant" ON "draftBindings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "draftFlags" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "draftId" integer NOT NULL,
  "figure" varchar(120) NOT NULL,
  "reason" varchar(16) NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "draftFlags_draft_idx" ON "draftFlags" ("businessId", "draftId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "draftFlags" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "draftFlags_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "draftFlags" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "draftFlags" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "draftFlags_tenant" ON "draftFlags";
--> statement-breakpoint
CREATE POLICY "draftFlags_tenant" ON "draftFlags" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "draftActions" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "draftId" integer NOT NULL,
  "action" varchar(16) NOT NULL,
  "heldTaskId" integer,
  "approvedBy" integer,
  "approvedAt" timestamp with time zone,
  "wentOut" text,
  "outcome" varchar(16) NOT NULL,
  "result" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "draftActions_draft_idx" ON "draftActions" ("businessId", "draftId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "draftActions" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "draftActions_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "draftActions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "draftActions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "draftActions_tenant" ON "draftActions";
--> statement-breakpoint
CREATE POLICY "draftActions_tenant" ON "draftActions" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
