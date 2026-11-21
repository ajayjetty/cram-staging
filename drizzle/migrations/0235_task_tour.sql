-- A TOUR'S TASK FOLLOWS ITS TOUR (fix round 4, item 3, the owner 11-04): a task made as the call for a tour keeps the tour's appointment by
-- its #id, typed, so moving the tour moves the task's due time and cancelling the tour marks the task cancelled (a status of its own, never
-- done). Additive: older tasks keep no appointment and read as before (rule 18).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0235_task_tour
ALTER TYPE "task_status" ADD VALUE IF NOT EXISTS 'cancelled';
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "appointmentId" integer;
