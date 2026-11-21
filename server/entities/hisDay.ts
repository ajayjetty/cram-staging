/**
 * TODAY IN HIS OWN TIME ZONE, THE ONE PLACE IT IS WORKED OUT (plan 11-02 step 9; the desk's ruling 11-02 on an account with no time
 * zone: "the write goes on, the day said stays empty (not on file), and the write's result names it once"). Every write's day (the
 * store, entities/store.ts), every day said (a search's move-in, a deal's needed-by) and every day a thing happened on (dealWrites.ts
 * todayFor) is read from here: never the server's clock in UTC or in the server's own zone. scripts/check-server-day-1102.mjs fails
 * the build on a write path that works the day out any other way.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { hasZone } from "../timezone";

/** What is said when his time zone is not on file: the day it was said is not on file either. */
export const DAY_NOT_ON_FILE = "his business's time zone is not on file, so the day this was said is not on file either: he can set it in Settings";

/** Today in his time zone, or none with why. */
export type HisDay = { day: string } | { day: null; why: string };

/** Today (or the day of `at`) in the zone given; none when no zone is on file. Pure but for the clock. */
export function hisDayIn(tz: string | null | undefined, at: Date = new Date()): HisDay {
  return hasZone(tz) ? { day: todayInZone(String(tz).trim(), at) } : { day: null, why: DAY_NOT_ON_FILE };
}

/** Today in a zone already checked as his (safeZone, zoneOf): the day a thing happened on, for a step that asks when none is on file. */
export function todayInZone(tz: string, at: Date = new Date()): string {
  return at.toLocaleDateString("en-CA", { timeZone: tz });
}

/** Today in the business's own time zone, read from its row; none when it has none on file. */
export async function hisDayOf(businessId: number): Promise<HisDay> {
  const { getBusinessById } = await import("../db");
  return hisDayIn(((await getBusinessById(businessId)) as { timezone?: string | null } | null | undefined)?.timezone);
}

/**
 * WHAT A CALL COULD NOT DATE, SAID ONCE (the ruling: "the write's result names it once"): each tool call of a turn collects the days it
 * left empty for want of his time zone, and its answer carries the line once (routers.ts, the chat's step).
 */
const NOT_DATED = new AsyncLocalStorage<Set<string>>();
export async function withDaysNotDated<T>(run: () => Promise<T>): Promise<{ out: T; notDated: string[] }> {
  const set = new Set<string>();
  const out = await NOT_DATED.run(set, run);
  return { out, notDated: Array.from(set) };
}
/** A day left empty for want of his time zone, named for this call's answer (once, however many writes left one). */
export function noteNotDated(why: string): void {
  NOT_DATED.getStore()?.add(why);
}

/** Today in his time zone for a day said; none, noted for the call's answer, when his time zone is not on file. */
export async function daySaidOf(businessId: number): Promise<string | null> {
  const d = await hisDayOf(businessId);
  if (d.day == null) noteNotDated(d.why);
  return d.day;
}
