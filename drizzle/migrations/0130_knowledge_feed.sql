-- THE OWNER'S KNOWLEDGE FEED (the owner's spec and go, 10-22; REQUESTS-1022 item 8): what he tells the app, types, says or sends as a
-- photo is kept as dated, typed knowledge on the notes he already keeps (no second store). Each entry gains, typed, on "notes":
--   summary           text: Claude's one line for it (his own words stay whole in "body")
--   medium            text | voice | photo: how it came in ("source" keeps its own meaning: said | explicit | manual)
--   kind              deal news | space news | market take | client story | business update | photo | personal, or a word of his
--   usage             private (never outside his own chat) | internal (the default: reason, rank, remind; never sent or published)
--                     | publishable (on his yes to the entry, or to a draft that quotes it), with usageApprovedAt / usageApprovedBy
--   sensitivity       ten typed flags Claude sets reading the entry at save time (client or deal confidential, deal terms or rents
--                     not public, personal, complaint, opinion about a person, competitor, profanity, health, legal, money), and
--                     sensitivityReadAt (when Claude read it). A flagged entry is never publishable without his own per-entry
--                     override (publishOverrideAt / publishOverrideBy); the database refuses it (notes_publishable_ck).
--   version           1 for a new entry; an edit is a new entry with the version after, the old one archived with supersededBy
--   photoOriginalId   his photo as he sent it (his library, private to him)
--   photoPublicId     the copy for public use: location and every other camera detail taken out
--   extras            every other value he gave, typed: {key: {value, unit, raw}}
--   deletedAt/By      his own delete: the words, the summary, the extras and the photos are erased for good; the bare row stays
--                     ("deleted by you on <date>") so what pointed at it still points somewhere
-- "noteLinks" gains contactId and listingId (a contact and a space, by id, with a real foreign key), beside deal, client search,
-- tenant and building. "draftLinks" gains noteId: every draft lists the entries it used.
-- The view answers.v_knowledge: the entries approved for public use only (usage publishable, not deleted, standing), with their
-- links and the public photo; owner cram_answers, SELECT to cram_reader, behind the account wall (row level security on
-- notes, noteLinks and mediaAssets, migration 0003 and 0058). Posts, emails, outreach, blogs and website text read entries here.
-- Additive: new empty columns (usage set to internal on every row, the meaning every note had), two checks every row already meets,
-- two foreign keys, one view and its grants. Nothing is moved, dropped or rewritten. Safe to run twice.
-- DEPENDS ON 0097 (the answers schema and its roles). Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0130_knowledge_feed
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "summary" text;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "medium" varchar(8);
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "kind" varchar(40);
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "usage" varchar(16) DEFAULT 'internal' NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "usageApprovedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "usageApprovedBy" integer;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "sensitivityReadAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagClientConfidential" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagDealTerms" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagPersonal" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagComplaint" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagOpinionOfPerson" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagCompetitor" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagProfanity" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagHealth" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagLegal" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "flagMoney" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "publishOverrideAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "publishOverrideBy" integer;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "photoOriginalId" integer REFERENCES "mediaAssets"("id");
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "photoPublicId" integer REFERENCES "mediaAssets"("id");
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "extras" jsonb;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "deletedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "deletedBy" integer;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "notes" ADD CONSTRAINT "notes_usage_ck" CHECK ("usage" IN ('private', 'internal', 'publishable'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "notes" ADD CONSTRAINT "notes_medium_ck" CHECK ("medium" IS NULL OR "medium" IN ('text', 'voice', 'photo'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
-- Publishable only with his yes on file, after Claude read the entry, and, when any flag is set, his own override.
DO $$ BEGIN
  ALTER TABLE "notes" ADD CONSTRAINT "notes_publishable_ck" CHECK (
    "usage" <> 'publishable' OR (
      "usageApprovedAt" IS NOT NULL AND "sensitivityReadAt" IS NOT NULL AND "deletedAt" IS NULL AND (
        "publishOverrideAt" IS NOT NULL OR NOT (
          "flagClientConfidential" OR "flagDealTerms" OR "flagPersonal" OR "flagComplaint" OR "flagOpinionOfPerson"
          OR "flagCompetitor" OR "flagProfanity" OR "flagHealth" OR "flagLegal" OR "flagMoney"
        )
      )
    )
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notes_business_created_idx" ON "notes" ("businessId", "createdAt");
--> statement-breakpoint
ALTER TABLE "noteLinks" ADD COLUMN IF NOT EXISTS "contactId" integer REFERENCES "customers"("id");
--> statement-breakpoint
ALTER TABLE "noteLinks" ADD COLUMN IF NOT EXISTS "listingId" integer REFERENCES "listings"("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_links_contact_idx" ON "noteLinks" ("businessId", "contactId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_links_listing_idx" ON "noteLinks" ("businessId", "listingId");
--> statement-breakpoint
ALTER TABLE "draftLinks" ADD COLUMN IF NOT EXISTS "noteId" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "draftLinks_note_idx" ON "draftLinks" ("businessId", "noteId");
--> statement-breakpoint
GRANT SELECT ON "notes", "noteLinks", "mediaAssets" TO cram_answers;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_knowledge AS
SELECT
  n."id" AS entry_id,
  n."createdAt" AS created_at,
  n."kind" AS kind,
  n."summary" AS summary,
  n."body" AS words,
  n."medium" AS medium,
  n."usageApprovedAt" AS approved_at,
  pm."url" AS photo_url,
  n."extras" AS extras,
  coalesce((SELECT array_agg(DISTINCT l."propertyId") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL AND l."propertyId" IS NOT NULL), '{}') AS property_ids,
  coalesce((SELECT array_agg(DISTINCT l."listingId") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL AND l."listingId" IS NOT NULL), '{}') AS suite_ids,
  coalesce((SELECT array_agg(DISTINCT l."dealId") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL AND l."dealId" IS NOT NULL), '{}') AS deal_ids,
  coalesce((SELECT array_agg(DISTINCT l."contactId") FROM "noteLinks" l WHERE l."noteId" = n."id" AND l."removedAt" IS NULL AND l."contactId" IS NOT NULL), '{}') AS contact_ids
FROM "notes" n
LEFT JOIN "mediaAssets" pm ON pm."id" = n."photoPublicId" AND pm."removedAt" IS NULL
WHERE n."usage" = 'publishable' AND n."status" = 'active' AND n."deletedAt" IS NULL;
--> statement-breakpoint
ALTER VIEW answers.v_knowledge OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_knowledge TO cram_reader;
