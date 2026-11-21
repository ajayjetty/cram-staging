-- The business's website (ROADMAP "The table", New feature 17): the draft the owner edits by
-- talking, the version that is live, and the last few versions for undo. Shape: SiteStore in
-- server/website.ts. Additive, nullable: nothing existing reads it.
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteContent" jsonb;
