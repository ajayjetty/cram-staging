/**
 * HIS OPENING HOURS AS TYPED ROWS, AND AS THE LINES EVERY SCREEN SHOWS (0045; the owner's rule 14). The hours are kept as rows
 * of businessHours (drizzle/schema.ts): a day's shift (its weekday, opening and closing as minutes after midnight), a day
 * closed, a closure on its days, or a line of his own words that names no day. A shift's note holds his words after its
 * times, as written ("by appointment"). Every reader that shows or quotes the hours
 * reads the lines made here from those rows ("Monday: 9:00 AM – 5:00 PM", "Closed Thu, Dec 24, 2026"), the shape the pages,
 * the receptionist and the chat already read.
 *
 * The lines a screen or Google gives (the Settings week, Google's weekday_text at onboarding, the week the chat writes) are
 * turned into rows once, here, by the stored hours format (parse-only, as hoursEdit.ts reads it, and as migration 0045 read
 * the old lines): a line that names a day and whose hours do not read is handed back unread, never stored as words. Pure.
 */
import { DAYS, formatClock, type Day } from "./hoursEdit";
import { closureLine } from "./profileWords";

/** One row of businessHours as kept (its typed parts). */
export type HoursRow = {
  weekday: string | null;
  opensMinute: number | null;
  closesMinute: number | null;
  closedAllDay: boolean | null;
  closedOn: string | null;
  closedUntil: string | null;
  note: string | null;
};

const EMPTY: HoursRow = { weekday: null, opensMinute: null, closesMinute: null, closedAllDay: null, closedOn: null, closedUntil: null, note: null };

const dayOf = (w: string | null): Day | null => (DAYS as readonly string[]).indexOf(w ?? "") >= 0 ? (w as Day) : null;

/** One shift said: "9:00 AM – 5:00 PM"; a day open round the clock "Open 24 hours"; his words after it as kept ("by appointment"). */
function shiftSaid(r: HoursRow): string | null {
  if (r.opensMinute == null || r.closesMinute == null) return null;
  const words = r.note && r.note.trim() ? ` ${r.note.trim()}` : "";
  if (r.opensMinute === 0 && r.closesMinute === 1440) return `Open 24 hours${words}`;
  return `${formatClock(r.opensMinute)} – ${formatClock(r.closesMinute)}${words}`;
}

/**
 * THE LINES, FROM THE ROWS (in their order): each day once, its shifts joined ("Monday: 9:00 AM – 12:00 PM, 1:00 PM – 5:00 PM")
 * or "Closed"; then each closure ("Closed Thu, Dec 24, 2026", " to <its last day>") and each line of his words, as kept.
 */
export function hoursLines(rows: readonly HoursRow[] | null | undefined): string[] {
  const days = new Map<Day, string[]>();
  const rest: string[] = [];
  for (const r of rows ?? []) {
    const day = dayOf(r.weekday);
    if (day) {
      const said = r.closedAllDay ? "Closed" : shiftSaid(r);
      if (!said) continue;
      const list = days.get(day) ?? [];
      // A day closed is closed whole; a shift beside it is not said twice.
      if (said === "Closed") days.set(day, ["Closed"]);
      else if (list[0] !== "Closed") days.set(day, [...list, said]);
      continue;
    }
    if (r.closedOn) { const line = closureLine(r.closedOn, r.closedUntil ?? undefined); if (line) rest.push(line); continue; }
    if (r.note && r.note.trim()) rest.push(r.note);
  }
  const week = Array.from(days.entries()).map(([d, said]) => `${d}: ${said.join(", ")}`);
  return [...week, ...rest];
}

/* ── lines into rows (parse-only: the stored hours format) ─────────────────────────────────────────────────────────────── */

// parse-only: the stored hours format (spaces and dashes Google and the screens write)
const clean = (s: string) => s.replace(/[   ]/g, " ").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();

/** A day word ("Monday", "Mon", "Tues", "Thur.") as its day, as hoursEdit.ts reads it. */
function dayWord(w: string): Day | null {
  // parse-only: punctuation trimmed for display
  const x = w.trim().toLowerCase().replace(/\.$/, "");
  return DAYS.find((d) => d.toLowerCase() === x) ?? DAYS.find((d) => x.length >= 3 && d.toLowerCase().startsWith(x.slice(0, 3))) ?? null;
}

/** A clock as minutes after midnight; one with no AM/PM takes the one given, a closing hour of 7 or less with neither is PM. */
function clock(t: string, apGiven: string | null, closing: boolean): number | null {
  // parse-only: time format
  const m = t.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/);
  if (!m) return null;
  let h = +m[1];
  const mi = m[2] ? +m[2] : 0;
  if (h > 24 || mi > 59) return null;
  // parse-only: punctuation trimmed for display
  const ap = (m[3] ?? apGiven ?? "").replace(/\./g, "");
  if (ap === "pm" && h < 12) h += 12;
  else if (ap === "am" && h === 12) h = 0;
  else if (!ap && closing && h <= 7 && h !== 12) h += 12;
  return h * 60 + mi;
}

// parse-only: time format (the AM/PM a clock carries)
const apOf = (t: string): string | null => (t.trim().toLowerCase().match(/(a\.?m\.?|p\.?m\.?)$/)?.[1] ?? null)?.replace(/\./g, "") ?? null;

/**
 * One day's hours as its shifts: "closed", or null when they do not read. A time range is two clocks joined by "-" or "to";
 * words after the second clock are his own, kept as written in the shift's note ("8am-8pm by appointment").
 */
function shiftsOf(v: string): Array<{ opens: number; closes: number; note: string | null }> | "closed" | null {
  const x = v.trim().toLowerCase();
  if (x === "closed") return "closed";
  // parse-only: the stored hours format (a day open round the clock)
  if (x === "open 24 hours" || x === "24 hours" || x === "open 24/7" || x === "24/7") return [{ opens: 0, closes: 1440, note: null }];
  const out: Array<{ opens: number; closes: number; note: string | null }> = [];
  for (const part of v.split(",")) {
    // parse-only: time format (a range of two clocks, then his own words kept as written)
    const m = part.trim().match(/^(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)\s*(?:-|to)\s*(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)(?:\s+(.+))?$/i);
    if (!m) return null;
    const closing = clock(m[2], null, true);
    const opens = clock(m[1], apOf(m[2]), false);
    if (opens == null || closing == null) return null;
    // A shift that closes at 12am closes at the day's end (midnight, 1440), never before it opened ("4pm-12am").
    const closes = closing === 0 && opens > 0 ? 1440 : closing;
    out.push({ opens, closes, note: m[3]?.trim() || null });
  }
  return out.length ? out : null;
}

/** Our own closure line ("Closed Thu, Dec 24, 2026", " to Sat, Dec 26, 2026") as its days, or null. */
function closureDays(line: string): { closedOn: string; closedUntil: string | null } | null {
  // parse-only: our own closure line, written by closureLine
  const m = line.match(/^closed [A-Za-z]{3}, ([A-Za-z]{3} \d{1,2}, \d{4})(?: to [A-Za-z]{3}, ([A-Za-z]{3} \d{1,2}, \d{4}))?$/i);
  if (!m) return null;
  const iso = (s: string): string | null => {
    const t = Date.parse(`${s} 12:00 UTC`);
    return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
  };
  const from = iso(m[1]);
  if (!from) return null;
  return { closedOn: from, closedUntil: m[2] ? iso(m[2]) : null };
}

/**
 * THE ROWS, FROM LINES (the Settings week, Google's weekday_text, the week the chat wrote), in order. `unread`: each line
 * that names a day and whose hours do not read, handed back as given; nothing of it is stored.
 */
export function hoursRowsOf(lines: readonly unknown[] | null | undefined): { rows: HoursRow[]; unread: string[] } {
  const rows: HoursRow[] = [];
  const unread: string[] = [];
  for (const raw of lines ?? []) {
    if (typeof raw !== "string") continue;
    const line = clean(raw);
    if (!line) continue;
    // parse-only: the stored hours format: a closure line starts "Closed"
    if (/^closed\b/i.test(line)) {
      const days = closureDays(line);
      rows.push(days ? { ...EMPTY, ...days } : { ...EMPTY, note: line });
      continue;
    }
    let from: Day | null = null;
    let to: Day | null = null;
    let value = "";
    // parse-only: the stored hours format ("Monday: <hours>")
    const colon = line.match(/^([A-Za-z.]+)\s*:\s*(.+)$/);
    if (colon && dayWord(colon[1])) { from = dayWord(colon[1]); to = from; value = colon[2]; }
    else {
      // parse-only: the stored hours format ("Mon-Fri 4pm-12am", "Saturday 10-4", "Sun closed")
      const compact = line.match(/^([A-Za-z.]+)(?:\s*(?:-|to|through|thru)\s*([A-Za-z.]+))?\s+(.+)$/i);
      if (!compact || !dayWord(compact[1])) {
        // parse-only: the stored hours format (does the line start with a day)
        const first = line.match(/^([A-Za-z.]+)/);
        if (first && dayWord(first[1])) unread.push(raw); else rows.push({ ...EMPTY, note: line });
        continue;
      }
      from = dayWord(compact[1]);
      to = compact[2] ? dayWord(compact[2]) : from;
      value = compact[3];
    }
    const shifts = from && to ? shiftsOf(value) : null;
    if (!from || !to || !shifts) { unread.push(raw); continue; }
    const start = DAYS.indexOf(from);
    const span = (DAYS.indexOf(to) - start + 7) % 7;
    for (let i = 0; i <= span; i++) {
      const weekday = DAYS[(start + i) % 7];
      if (shifts === "closed") rows.push({ ...EMPTY, weekday, closedAllDay: true });
      else for (const s of shifts) rows.push({ ...EMPTY, weekday, opensMinute: s.opens, closesMinute: s.closes, closedAllDay: false, note: s.note });
    }
  }
  return { rows, unread };
}
