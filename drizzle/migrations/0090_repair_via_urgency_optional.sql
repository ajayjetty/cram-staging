-- A REPAIR IS LOGGED WITH WHAT WAS SAID (the owner's yes, 10-21, D8: "Wexford says the roof over 210 is leaking, log it" was not
-- logged until how it came in and how urgent were given). How it came in and how urgent may be none (not said). Nothing changed
-- or removed: each column only stops requiring a value.
-- Safe to run twice. Run BEFORE the code that logs a repair without them goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0090_repair_via_urgency_optional
ALTER TABLE "repairs" ALTER COLUMN "via" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "repairs" ALTER COLUMN "urgency" DROP NOT NULL;
