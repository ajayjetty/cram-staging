-- A REMINDER'S "MADE FROM" IS KEPT WHOLE (rule 1, the bridge's Flow 4, 10-22: a lease's renewal-option notice reminder was
-- refused, "made from (said): Too big: expected string to have <=255 characters", because its "made from" carries the lease's
-- own words for the term, a clause of 600 characters and more).
--   1. "tasks"."madeFromSaid": varchar(255) to text.
-- Widening only: every value stays exactly as it is (a varchar is read as text unchanged); nothing is dropped, renamed or
-- deleted. Safe to run twice (a text column altered to text is unchanged). Run BEFORE the code that writes a longer one goes
-- live: until then a value over 255 characters is refused by the column.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0094_task_made_from_whole
ALTER TABLE "tasks" ALTER COLUMN "madeFromSaid" TYPE text;
