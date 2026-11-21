/**
 * The business's own time zone, for every "today", "days left" and day the tools read.
 *
 * The chat hands a trade's tools the business as { id, name } only, so every tool read days in
 * Pacific time and a business anywhere else was a day off for part of each day (found by
 * review, 10-01). Read once and kept five minutes: a zone does not change mid-conversation.
 */
import { getBusinessById } from "../../db";
import { forClaude } from "../../whichOne";
import { safeZone } from "../../timezone";

const kept = new Map<number, { tz: string; at: number }>();

/**
 * The zone, and whether it was read.
 *
 * A ZONE THAT COULD NOT BE READ, OR IS NOT ON FILE, IS NEVER A DEFAULT (BUILD-1031 rule 4, the desk's ruling 10-30; timezone.ts
 * safeZone is the rule): a failed read throws that it could not be read just now, and none on file throws "Your time zone is not
 * set", so no day or time is worked out on Pacific's clock. Only a zone read and on file is kept, five minutes.
 */
export async function zoneRead(businessId: number, now = Date.now()): Promise<{ tz: string; read: boolean }> {
  const hit = kept.get(businessId);
  if (hit && now - hit.at < 5 * 60_000) return { tz: hit.tz, read: true };
  let row: { timezone?: string | null } | null | undefined;
  try { row = (await getBusinessById(businessId)) as { timezone?: string | null } | null | undefined; }
  catch (e) {
    console.error(`[zone] biz=${businessId}: the business's time zone could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    throw new Error("The business's time zone could not be read just now, so no day or time was worked out. Try again in a moment.");
  }
  // No row at all is no read (there was no database to read): the business a tool runs for is on file.
  if (!row) throw new Error("The business's time zone could not be read just now, so no day or time was worked out. Try again in a moment.");
  const tz = safeZone(row.timezone);
  kept.set(businessId, { tz, at: now });
  return { tz, read: true };
}

/**
 * A stamp on a record, "2026-10-15 22:47", on the business's own clock (the test lane's Flow 3, 10-15: a repair's log
 * read "2026-10-16 05:47" in UTC beside "Thursday, October 15 at 10:47 PM"). Pure.
 */
export function stampIn(tz: string, at: Date = new Date()): string {
  return at.toLocaleString("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

export async function zoneOf(businessId: number, now = Date.now()): Promise<string> {
  return (await zoneRead(businessId, now)).tz;
}

/**
 * The business with its zone on it, for a tool that reads days. One that already carries a zone is left as it is.
 * `zoneNotRead` is on it only when the zone could not be read for this call.
 */
export async function withZone<T extends { id: number }>(biz: T): Promise<T & { timezone: string; zoneNotRead?: true }> {
  const has = (biz as { timezone?: string | null }).timezone;
  if (has) return { ...biz, timezone: has };
  const zone = await zoneRead(biz.id);
  return { ...biz, timezone: zone.tz, ...(zone.read ? {} : { zoneNotRead: true as const }) };
}

/** For Claude alone, under a tool's answer in a call whose zone could not be read (the desk's words, 10-10). */
export const ZONE_NOT_READ_NOTE = forClaude("the days and times in this answer are in Pacific time, because his business's own time zone could not be read just now. If the answer says a day or a time, tell him so plainly; write no day from it without saying so.");
