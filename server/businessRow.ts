/**
 * A BUSINESS ROW AS IT IS READ (0045; the owner's rule 14). Every read of a whole business row (the business contract's
 * ACCOUNT view, entities/horizontal/business.ts, which db.ts getBusinessById and its siblings read) selects these
 * columns: every typed column of "businesses", its opening hours from its businessHours rows (made into the lines every
 * reader quotes, hoursRows.ts) and its weekly learnings from its businessLearnings rows, in the same statement. The JSON
 * columns whose values moved to typed homes (schema.ts MOVED_BUSINESS_JSON) are left out: they are never read.
 */
import { getTableColumns, sql } from "drizzle-orm";
import { businesses, MOVED_BUSINESS_JSON } from "../drizzle/schema";
import { hoursLines, type HoursRow } from "./hoursRows";

const moved = new Set<string>(MOVED_BUSINESS_JSON);
const kept = Object.fromEntries(Object.entries(getTableColumns(businesses)).filter(([k]) => !moved.has(k))) as Omit<ReturnType<typeof getTableColumns<typeof businesses>>, (typeof MOVED_BUSINESS_JSON)[number]>;

/**
 * The columns of one business row, and its hours rows (live, in order) and learnings (oldest first) beside them.
 * EACH SUBSELECT NAMES THE BUSINESS AS "businesses"."id" (10-26): written ${businesses.id}, drizzle printed a bare "id", which inside
 * the subselect is the hours or learning row's OWN id, so every account read its hours and learnings as none, and the weekly learning
 * job, seeing no learning, wrote a quiet-week row every minute (11,675 rows by 10-26). The learnings read takes the weeks with a note
 * and the newest row (learning.ts learningNotes keeps exactly those); the quiet rows stay on file, unread.
 */
export const BUSINESS_SELECT = {
  ...kept,
  hoursRows: sql<HoursRow[] | null>`(select json_agg(json_build_object('weekday', h."weekday", 'opensMinute', h."opensMinute", 'closesMinute', h."closesMinute", 'closedAllDay', h."closedAllDay", 'closedOn', h."closedOn", 'closedUntil', h."closedUntil", 'note', h."note") order by h."position") from "businessHours" h where h."businessId" = "businesses"."id" and h."removedAt" is null)`,
  learningRows: sql<Array<{ day: string; note: string | null }> | null>`(select json_agg(json_build_object('day', l."day", 'note', l."note") order by l."position") from "businessLearnings" l where l."businessId" = "businesses"."id" and (l."note" is not null or l."position" = (select max(m."position") from "businessLearnings" m where m."businessId" = "businesses"."id")))`,
};

type Learning = { day: string; note: string | null };
type Read = { hoursRows: HoursRow[] | null; learningRows: Learning[] | null };

/** The row as every reader takes it: its hours as lines, its weekly learnings oldest first. Pure. */
export function businessOf<R extends Read>(r: R): Omit<R, keyof Read> & { openingHours: string[]; weeklyLearnings: Learning[] } {
  const { hoursRows, learningRows, ...rest } = r;
  return { ...rest, openingHours: hoursLines(hoursRows), weeklyLearnings: learningRows ?? [] };
}
