/**
 * TO READ, ON TODAY (Bug 495; the owner's word through the desk, 10-09 night). The app tells him a follow-up it
 * filed, or a lease's PDF, is "under To read on your Dashboard". The phone's Today has that list; the new web
 * screen had no such place. It is the same list, under Today's "Waiting for you": things filed for him to read,
 * none of them waiting on a yes. Each opens what it is about when there is something to open: the file it
 * carries, the document's own page, or its deal. Pure.
 */
import { moreCount } from "@shared/moreLine";

export type ToReadItem = {
  id: number; title: string; summary: string;
  subjectType?: string | null; subjectId?: number | null;
  documentUrl?: string | null; fileUrl?: string | null;
  createdAt?: string | Date | null;
};

/**
 * The line under "To read". It said "Nothing here is waiting on a yes." and stood right above the one thing
 * waiting for him, under a tab that counted it (the owner's screen, 10-10). It says what these are for.
 */
export const TO_READ_UNDER = "For you to read. None of these needs a yes.";

/** How many show before "and N more", as on the phone. */
export const TO_READ_SHOWN = 6;

/** Where one item opens: a file or a page in a new tab (`url`), a deal on this screen (`link`), or nothing. */
export function opensAt(r: ToReadItem): { url?: string; link?: string } {
  if (r.fileUrl) return { url: r.fileUrl };
  if (r.documentUrl) return { url: r.documentUrl };
  if (r.subjectType === "deal" && r.subjectId) return { link: `/app/deals?deal=${r.subjectId}` };
  return {};
}

/**
 * The list as Today shows it: the first few, and how many more there are. `total` is the
 * server's real count (the read stops at 50); `all` is after the "N more" tap: every row read.
 */
export function toReadShown<T extends ToReadItem>(items: readonly T[] | undefined, opts: { total?: number; all?: boolean } = {}): { rows: T[]; more: number } {
  const all = items ?? [];
  const rows = opts.all ? all.slice() : all.slice(0, TO_READ_SHOWN);
  return { rows, more: moreCount(Math.max(opts.total ?? 0, all.length), rows.length) };
}
