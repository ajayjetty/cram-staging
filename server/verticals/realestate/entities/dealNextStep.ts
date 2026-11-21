/**
 * A DEAL'S NEXT STEP, THE ONE RULE (Flow 11, the owner's run 10-23: the final summary said "Next step: none on file" for Alder Law
 * Partners while its tour Monday at 2 was booked on the deal). Read in SQL by the deal's #id from typed rows only: of its open steps
 * (tasks.dealId, not done or merged, not taken off, not a kept record or a scheduled run, not kept private: taskStore.ts openTasksOnDeals'
 * rule) and its upcoming bookings (appointments.dealId, requested, scheduled or confirmed, not yet started), the one due or starting
 * soonest (an undated step after every dated one, the oldest made first). Its words are the step's title or the booking's purpose (else
 * whom it is with), as he or the booking wrote them; its moment beside it. Read by every deal read (query_records on a deal or a listing,
 * the deal's status, the deals board and the phone's card), never written.
 */
import { sql } from "drizzle-orm";

const soonest = (pick: "line" | "at" | "kind") => sql.raw(`(select s.${pick} from (
    select t."title"::text as line, coalesce(t."dueAt", (t."dueDay"::timestamp at time zone 'UTC')) as at, t."createdAt" as made, 'step'::text as kind
      from "tasks" t where t."businessId" = "deals"."businessId" and t."dealId" = "deals"."id" and t."status" not in ('done', 'merged')
        and t."removedAt" is null and t."recordKind" is null and t."scheduledActionName" is null and t."keptPrivate" is not true
    union all
    select coalesce(nullif(btrim(a."service"), ''), a."customerName")::text, a."startsAt", a."createdAt", 'booking'::text
      from "appointments" a where a."businessId" = "deals"."businessId" and a."dealId" = "deals"."id"
        and a."status" in ('requested', 'scheduled', 'confirmed') and a."startsAt" >= now()
  ) s order by s.at asc nulls last, s.made asc limit 1)`);

/** The deal's next step as three reads of its contract (EntitySpec.reads): its words, its moment, and whether it is a step or a booking. */
export const DEAL_NEXT_STEP_READS = {
  nextStep: { label: "next step", describe: "Its next step: the open step due soonest or the upcoming booking (a tour) starting soonest, in its own words.", sql: soonest("line") },
  nextStepAt: { label: "next step at", describe: "When its next step is due or its booking starts.", sql: soonest("at") },
  nextStepKind: { label: "next step is", describe: "step (one of his steps on it) or booking (a tour or meeting booked on it).", sql: soonest("kind") },
};
