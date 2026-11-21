-- HIS PHOTOS PRIVATE, A PUBLIC COPY ONLY WHEN USED ON SOMETHING PUBLIC (the owner's yes, 10-25: "yes to the public-photo fix").
--   mediaAssets."publicUrl", "publicKey", "publicAt": the public copy a private photo or video gets the first time it goes on something
--   public (a page, a post, a document, an ad, his site), with its location and camera details taken out. None until then.
-- New photos and videos he sends in chat or adds to his Library, and photos taken out of his documents, are stored in the private bucket
-- (privateAt set), shown to him by short-lived signed links. Existing files are moved only by scripts/photos-private/move.ts, on his go.
-- DEPENDS ON 0131 (privateAt). Additive: four columns and a backfill of keptAt from privateAt; no file moved. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0178_photo_public_copy
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "publicUrl" text;
--> statement-breakpoint
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "publicKey" text;
--> statement-breakpoint
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "publicAt" timestamp with time zone;
--> statement-breakpoint
-- "keptAt": when a photo became the original of an entry of his knowledge. Until 0178 privateAt said that alone (every private photo was
-- one); from 0178 privateAt says only that its file is private. Backfilled from privateAt, so every photo reads as it did.
ALTER TABLE "mediaAssets" ADD COLUMN IF NOT EXISTS "keptAt" timestamp with time zone;
--> statement-breakpoint
UPDATE "mediaAssets" SET "keptAt" = "privateAt" WHERE "privateAt" IS NOT NULL AND "keptAt" IS NULL;
