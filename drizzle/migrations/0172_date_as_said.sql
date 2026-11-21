-- A DAY AS EXACT AS HE SAID IT (L65, the owner 10-25: "relative dates get stored as exact dates ('by spring', 'next June' -> June 30). Keep
-- them as stated, with the anchor date, or ask"). Beside the day a client must be in by (searches.moveInBy) and the day a deal's client
-- needs the space by (deals.clientNeedsBy): how exact it was said (day | month | season | quarter | year; the day is the period's first)
-- and the day he said it. Old rows keep none: read as the day they were kept (rule 18).
-- Added: searches."moveInByPrecision", searches."moveInBySaidOn", deals."clientNeedsByPrecision", deals."clientNeedsBySaidOn".
-- Additive only: four new nullable columns; nothing moved, dropped or changed. Safe to run twice. Run BEFORE the code that writes them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0172_date_as_said
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "moveInByPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "moveInBySaidOn" date;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clientNeedsByPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clientNeedsBySaidOn" date;
