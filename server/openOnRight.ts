/**
 * WHAT IS OPEN ON THE RIGHT, as a line for Claude (Improvement 4). The owner's panel shows one
 * thing; the message he types next carries it. It goes first in "what the owner is on", and
 * Claude reads it: nothing here decides what his words mean.
 *
 * A document opened from its link is known by its slug; it is looked up in this business so the
 * line carries the document's #id, which is how the document tools name it.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { deliverables, jobs } from "../drizzle/schema";
import { OPEN_WORD, type OpenThing } from "../shared/openThing";
import { getDb } from "./db";

/** The line, from what is open. Pure. */
export function openLine(open: OpenThing | null | undefined): string | null {
  if (!open || !OPEN_WORD[open.type]) return null;
  // parse-only: whitespace and character cleanup for display
  const label = String(open.label ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  const id = Number.isInteger(open.id) && (open.id as number) > 0 ? ` (#${open.id})` : "";
  if (!label && !id) return null;
  return `Open on the right, where the owner is looking now: ${OPEN_WORD[open.type]}${label ? ` "${label}"` : ""}${id}. When they say it, this, that one or the letter without naming anything, they mean this first.`;
}

/**
 * The line, with a document's #id found from its slug in this business. A DOCUMENT IS READ AS ITS DEAL'S NEWEST OF ITS KIND (R1 fix 3, the
 * owner 11-04: the panel held the first letter while a later one was made, so the reply said the deposit was old and drafted a duplicate):
 * when a later document of the same kind is filed on the same deal, that one is the document he is on. Every document kind, one place.
 */
export async function openFact(businessId: number, open: OpenThing | null | undefined): Promise<string | null> {
  if (!open) return null;
  if (open.type !== "document" || (!open.id && !open.slug)) return openLine(open);
  const db = await getDb();
  let rows: Array<{ id: number; title: string; dealId: number | null; kind: string }>;
  let newest: Array<{ id: number; title: string }> = [];
  let making: Array<{ id: number }> = [];
  try {
    if (!db) throw new Error("Database not available");
    rows = await db.select({ id: deliverables.id, title: deliverables.title, dealId: deliverables.dealId, kind: deliverables.kind }).from(deliverables)
      .where(and(eq(deliverables.businessId, businessId), open.id ? eq(deliverables.id, open.id) : eq(deliverables.slug, open.slug!))).limit(1);
    const [row] = rows;
    if (row?.dealId != null) {
      newest = await db.select({ id: deliverables.id, title: deliverables.title }).from(deliverables)
        .where(and(eq(deliverables.businessId, businessId), eq(deliverables.dealId, row.dealId), eq(deliverables.kind, row.kind as never), eq(deliverables.status, "ready")))
        .orderBy(desc(deliverables.id)).limit(1);
      // A DOCUMENT JOB FOR THE SAME DEAL STILL RUNNING (2.7 G1's typed target, jobs.dealId): a newer one is being made now.
      making = await db.select({ id: jobs.id }).from(jobs)
        .where(and(eq(jobs.businessId, businessId), eq(jobs.kind, "document"), eq(jobs.dealId, row.dealId), inArray(jobs.status, ["queued", "running"]))).limit(1);
    }
  } catch (e) {
    // Said, never dropped: the line goes without its number and says the number could not be read.
    console.error(`[openOnRight] biz=${businessId}: the open document could not be read: ${(e as Error)?.message}`);
    const line = openLine(open);
    return line ? `${line} Its document number could not be read just now; do not act on a document by number until it is.` : null;
  }
  const [row] = rows;
  if (!row) return openLine(open);
  const [last] = newest;
  const being = making.length ? " A newer document for this deal is being made right now and comes into this chat when it is done: it is the one meant, so wait for it; do not make another." : "";
  if (last && last.id !== row.id) {
    return `${openLine({ ...open, id: last.id, label: last.title })} The panel shows an earlier one of this deal's (#${row.id}); this one, #${last.id}, is the newest and is the one meant.${being}`;
  }
  const line = openLine({ ...open, id: row.id, label: open.label || row.title });
  return line ? `${line}${being}` : line;
}
