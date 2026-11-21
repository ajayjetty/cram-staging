/**
 * THE BUSINESS'S TIME ZONE, OR NONE ON FILE SAID (BUILD-1031 rule 4, the desk's ruling 10-30): the rule is timezone.ts safeZone; this is
 * its form for a business row. A zone not on file is never America/Los_Angeles; anything dated or scheduled stops with his words.
 */
import { NO_TIME_ZONE, safeZone, shownZone } from "./timezone";

export { NO_TIME_ZONE };

/** The business's own IANA zone; throws, with his words, when none is on file. */
export function zoneOf(biz: { timezone?: string | null }): string {
  return safeZone(biz.timezone);
}

/** The zone option for a time only shown: the business's own, or none named when none is on file (timezone.ts shownZone). */
export type ShownZone = { timeZone?: string };
export async function shownZoneOfId(businessId: number): Promise<ShownZone> {
  const { getBusinessById } = await import("./db");
  return shownZone(((await getBusinessById(businessId)) as { timezone?: string | null } | null | undefined)?.timezone);
}

/** The zone of the business by its id, read from its row: throws his words when none is on file. */
export async function zoneOfId(businessId: number): Promise<string> {
  const { getBusinessById } = await import("./db");
  return safeZone(((await getBusinessById(businessId)) as { timezone?: string | null } | null | undefined)?.timezone);
}
