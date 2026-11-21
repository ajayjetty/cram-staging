/**
 * READ MY REPORTS OVERNIGHT (plan item d, the owner's order 10-24: "the overnight queue first"). His setting, off unless he says
 * (businesses.readReportsTonight, set from his words through his profile like any setting of his; the hour readTonightHour, his time).
 *   - On, a report or flyer he adds (a screen, the phone, his reports address) waits: its upload gets readAfter, the next time the
 *     clock reaches his hour, and nothing is read yet. THE NIGHT RUNS FROM HIS HOUR UNTIL 6 AM, his time (the owner, 10-25: "until
 *     6 AM"): one added inside it is read at once; one added after 6 AM waits for that evening. Off, it is read at once, as before.
 *   - The scheduler's tick (startDueReads) starts each waiting read whose time has come, through the business's trade (its own
 *     startRead: a brokerage's one reader), and takes readAfter off once it has started. Nothing waits for ever: a read that could not
 *     start keeps its readAfter and is tried on the next tick.
 * Shared code: it names no trade and no kind of file; the trade says which of its files are read this way (realestate/index.ts).
 */
import { sql } from "drizzle-orm";
import { getDb } from "./db";
import { formatInZone, safeZone, wallClockToUtc, zoneParts } from "./timezone";

/** The hour the night ends, his time (the owner, 10-25: "until 6 AM"). */
export const NIGHT_ENDS_HOUR = 6;

/** When a read added now starts under his setting: null when it is off, or when now is inside his night (read at once). Pure. */
export function readAfterOf(setting: { readReportsTonight: boolean; readTonightHour: number; timezone?: string | null }, now: Date = new Date()): Date | null {
  if (!setting.readReportsTonight) return null;
  const tz = safeZone(setting.timezone);
  const p = zoneParts(now, tz);
  const from = setting.readTonightHour;
  // His night: from his hour to 6 AM, across midnight when his hour is after 6 (22 to 6), or inside one day when it is not (1 to 6).
  const inNight = from > NIGHT_ENDS_HOUR ? p.h >= from || p.h < NIGHT_ENDS_HOUR : p.h >= from && p.h < NIGHT_ENDS_HOUR;
  if (inNight) return null;
  // Waiting: his hour today when it is still ahead, else his hour tomorrow.
  if (p.h < from) return wallClockToUtc(p.y, p.mo, p.d, from, 0, tz);
  const next = new Date(wallClockToUtc(p.y, p.mo, p.d, 12, 0, tz).getTime() + 86_400_000);
  const q = zoneParts(next, tz);
  return wallClockToUtc(q.y, q.mo, q.d, from, 0, tz);
}

/**
 * WAIT FOR TONIGHT OR READ NOW, for one upload the trade reads: with his setting on and his hour not come, readAfter is kept on the
 * upload (its store) and the time is returned with the line the trade says; otherwise null, and the trade reads it at once.
 */
export async function holdForTonight(businessId: number, documentId: number, now: Date = new Date()): Promise<{ at: Date; said: string } | null> {
  const { getBusinessById, writeBusinessDocument } = await import("./db");
  const biz = (await getBusinessById(businessId)) as { readReportsTonight?: boolean; readTonightHour: number; timezone?: string | null } | undefined;
  const at = biz ? readAfterOf({ readReportsTonight: !!biz.readReportsTonight, readTonightHour: biz.readTonightHour /* Rule 4: the column is NOT NULL */, timezone: biz.timezone }, now) : null;
  if (!at) return null;
  if (!(await writeBusinessDocument(businessId, documentId, { readAfter: at } as never))) throw new Error(`the overnight read of upload #${documentId} could not be kept`);
  return { at, said: `It is read overnight, as you set: from ${formatInZone(at, biz?.timezone)}.` };
}

/** The waiting reads whose time has come, across every account (the scheduler's sweep, ours on purpose), each started in its own scope. */
export async function startDueReads(now: Date = new Date()): Promise<number> {
  const d = await getDb();
  if (!d) return 0;
  const due = (await d.execute(sql`SELECT id, "businessId", "fileName" FROM "businessDocuments" WHERE "readAfter" IS NOT NULL AND "readAfter" <= ${now.toISOString()}::timestamptz AND "removedAt" IS NULL ORDER BY "readAfter", id LIMIT 50`)) as unknown as Array<{ id: number; businessId: number; fileName: string }>;
  let started = 0;
  const { withBusinessScope } = await import("./tenant");
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  const { writeBusinessDocument } = await import("./db");
  for (const r of due) {
    await withBusinessScope(r.businessId, async () => {
      const trade = moduleById(await moduleForBusiness(r.businessId) as never);
      if (!trade?.startRead) { console.error(`[read tonight] biz=${r.businessId} doc=${r.id}: its trade reads no file overnight; left waiting`); return; }
      const ok = await trade.startRead(r.businessId, r.id, r.fileName).catch((e: unknown) => { console.error(`[read tonight] biz=${r.businessId} doc=${r.id}: the read could not start: ${(e as Error)?.message ?? e}`); return false; });
      if (!ok) return;
      if (!(await writeBusinessDocument(r.businessId, r.id, { readAfter: null } as never))) console.error(`[read tonight] biz=${r.businessId} doc=${r.id}: started; its wait could not be taken off`);
      started++;
      console.log(`[read tonight] biz=${r.businessId} doc=${r.id} "${r.fileName}": overnight read started`);
    });
  }
  return started;
}
