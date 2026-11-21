/**
 * A PART OF TODAY THAT COULD NOT BE READ SAYS SO, AND NEVER THAT IT IS EMPTY (the desk, 10-10; his rule of 10-08).
 * Today is put together from a dozen reads, each softened so one failure does not blank the page. With the tasks
 * unreadable it then said "No open tasks" and "Nothing is waiting on you". The server now names each part whose
 * read failed (mobileApp.ts todayFor, `notRead`); this says what a tab shows for it. Pure.
 */
export type TodayPart = "tasks" | "waiting" | "done" | "week";

/**
 * What a tab shows: its rows; the line that it is empty (only when it was read and has none); that it could not be
 * read (nothing came and a read failed); or its rows with a line that part of it could not be read.
 */
export function tabShows(rows: number, notRead: boolean): "rows" | "empty" | "not read" | "rows, part not read" {
  if (!notRead) return rows > 0 ? "rows" : "empty";
  return rows > 0 ? "rows, part not read" : "not read";
}

/** The line under rows when part of the tab could not be read. */
export const PART_NOT_READ = "Part of this could not be read just now. Try again in a moment.";
