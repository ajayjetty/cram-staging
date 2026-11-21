-- A DATE AS HE SAID IT, AND RESOLVED (the owner 10-28, release 5 of 8: "next June" said on Oct 28, 2026 is June 2027; "end of Q1", "spring").
-- Beside each date he may say vaguely, typed on the thing it belongs to: the day (the period's first), its precision, the day it was said,
-- his words as said, and whether it is still to be made a day ("confirm").
--   deals:    "clientNeedsBySaid" text, "clientNeedsByConfirm" boolean   (precision and said-on since 0172)
--   searches: "moveInBySaid" text, "moveInByConfirm" boolean             (precision and said-on since 0172)
--   tasks:    "dueDayPrecision" varchar(8), "dueDaySaidOn" date, "dueDaySaid" text, "dueDayConfirm" boolean
--   dealTerms: "<term>OnPrecision" varchar(8) and "<term>OnConfirm" boolean for the four day terms (rentalCommencement,
--             deliveryOfPremises, closingDays, offerExpires); his words are the term's own text, the day said the round's own
-- And what a date blank of a form needs, typed: templatePlaceholders."dateNeeds", templateProposedBlanks."dateNeeds" varchar(8),
-- "day" | "month"; none (a map from before): filled as typed, as before.
-- Additive only: eighteen empty columns; nothing moved, dropped, filled or changed. Every old row reads as before: a day with no precision
-- is that exact day; a 0172 period with no confirm kept reads "to confirm" by its precision. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0182_dates_as_said
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clientNeedsBySaid" text;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clientNeedsByConfirm" boolean;
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "moveInBySaid" text;
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "moveInByConfirm" boolean;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "dueDayPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "dueDaySaidOn" date;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "dueDaySaid" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "dueDayConfirm" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "rentalCommencementOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "rentalCommencementOnConfirm" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "deliveryOfPremisesOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "deliveryOfPremisesOnConfirm" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingDaysOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "closingDaysOnConfirm" boolean;
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "offerExpiresOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "offerExpiresOnConfirm" boolean;
--> statement-breakpoint
ALTER TABLE "templatePlaceholders" ADD COLUMN IF NOT EXISTS "dateNeeds" varchar(8);
--> statement-breakpoint
ALTER TABLE "templateProposedBlanks" ADD COLUMN IF NOT EXISTS "dateNeeds" varchar(8);
