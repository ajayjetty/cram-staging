-- HIS NOTIFICATION CHOICES, TYPED, AND A REMINDER'S HEADS-UP (the owner's phone redesign, 10-22: "each kind can be turned off;
-- quiet hours; reminders 15 min before"). "users" gains one column per kind of notification, each on (true) or off (false),
-- null while he has never chosen (then it is sent, as before): "notifyWaiting" (something waits for his yes), "notifyWorkDone"
-- (work finished), "notifyReminder" (a reminder due), "notifyKnowledgePrompt" (the daily question, scheduled on his phone);
-- "notifyDailyAt" (the daily question's time of day), "notifyQuietFrom" and "notifyQuietTo" (quiet hours, both null when he
-- has none; they may run past midnight), "notifyTimezone" (the IANA zone those times are in) and "notifyPrefsAt" (when he last
-- set them). Written by mobile.setNotifyPrefs; read by sendPush before it sends.
-- "tasks" gains "headsUpFor" (the due time a reminder's heads-up, 15 minutes before it, was sent for: a reminder moved to a new
-- time gets a heads-up for that time, with no reset anywhere) and "headsUpPhones" (how many phones took it).
-- Additive: empty columns only; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads them.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0140_notify_prefs
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyWaiting" boolean;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyWorkDone" boolean;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyReminder" boolean;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyKnowledgePrompt" boolean;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyDailyAt" time;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyQuietFrom" time;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyQuietTo" time;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyTimezone" varchar(64);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notifyPrefsAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "headsUpFor" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "headsUpPhones" integer;
