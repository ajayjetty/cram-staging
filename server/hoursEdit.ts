import { safeZone } from "./timezone";
/**
 * Hours by voice, catalog row 5 ("menu / price / hours updates by voice, reflected on your
 * hosted pages same-day").
 *
 * WHAT THIS IS. The owner says "we're closed Mondays now" or "open till 9 on Fridays"; Claude
 * reads that and passes the days it changes as typed fields on the business door's op hours
 * (`hoursSet`: per day, open and close as HH:MM, or closed true), and his week (read as
 * Google's `weekday_text`, seven "Day: 9:00 AM – 5:00 PM" lines) is rewritten with exactly
 * those days and nothing else. It is kept as typed rows of businessHours (0045; hoursRows.ts,
 * hoursSave.ts), and read back as these lines by every surface: the microsites' hours block,
 * the Live Page's contact line, and the receptionist's prompt.
 *
 * NO READER OF HIS WORDS (the hardcoding audit, 10-05: "The model reads and understands
 * everything"). The day-word tables, the "9 to 5" / "till 9pm" / "from 8" patterns and the
 * clause splitter are gone; what is left reads the STORED week's shape and the typed fields.
 */

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type Day = (typeof DAYS)[number];

/** The short form of each day, for matching "Mon", "Tues", "Thur" and friends. */
function dayFromWord(w: string): Day | null {
  // parse-only: punctuation trimmed for display
  const x = w.trim().toLowerCase().replace(/\.$/, "");
  return DAYS.find((d) => d.toLowerCase() === x)
    ?? DAYS.find((d) => x.length >= 3 && d.toLowerCase().startsWith(x.slice(0, 3)))
    ?? null;
}

/**
 * The stored week, however it was written.
 *
 * ⚠️ TWO SHAPES EXIST IN THE WILD AND THE SECOND ONE NEARLY COST A BUSINESS ITS HOURS.
 * Google's Places import gives `weekday_text`, seven "Monday: 9:00 AM – 5:00 PM" lines.
 * Onboarding and hand-entry give a compact summary instead, ["Mon–Fri 4pm–12am", "Sat–Sun
 * 12pm–12am", "Member access 24/7"]. Reading only the first shape made the second parse as
 * an EMPTY week, so "closed Mondays" rewrote a real venue's hours to Closed every day -
 * caught live on Sound Urrow. Both shapes are read here, and a line that names no day at all
 * (a note like "Member access 24/7") is preserved rather than dropped.
 */
/**
 * A closure, not a day's hours: "Closed Thu, Dec 24, 2026", "Closed on Thanksgiving". The
 * Settings screen files these beside the seven day lines, and one that names a day inside
 * it ("Closed Thu...") must not be read as Thursday's hours. Read by the leading word.
 */
export function isClosureLine(line: string): boolean {
  // parse-only: the stored hours format: a closure line the Settings screen writes starts "Closed"
  return /^closed\b/i.test(line.trim());
}

export function parseWeekdayText(lines: unknown): Map<Day, string> {
  const out = new Map<Day, string>();
  for (const raw of Array.isArray(lines) ? lines : []) {
    if (typeof raw !== "string") continue;
    // parse-only: whitespace and character cleanup for display
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (isClosureLine(line)) continue; // a closure note, kept by noteLines()

    // Shape 1, "Monday: 9:00 AM – 5:00 PM".
    // parse-only: the stored hours format (day name, Closed, a time range)
    const colon = line.match(/^([A-Za-z.]+)\s*:\s*(.+)$/);
    if (colon) {
      const day = dayFromWord(colon[1]);
      if (day) { out.set(day, colon[2].trim()); continue; }
    }

    // Shape 2, "Mon–Fri 4pm–12am" / "Saturday 10-4" / "Sun closed", no colon.
    // parse-only: whitespace and character cleanup for display
    const compact = line.match(/^([A-Za-z.]+)(?:\s*(?:–|—|-|to|through|thru)\s*([A-Za-z.]+))?\s+(.+)$/i);
    if (!compact) continue;
    const from = dayFromWord(compact[1]);
    if (!from) continue; // a note line ("Member access 24/7") — kept by noteLines(), not here
    const to = compact[2] ? dayFromWord(compact[2]) : from;
    if (!to) continue;
    const value = compact[3].trim();
    const start = DAYS.indexOf(from);
    const end = DAYS.indexOf(to);
    // A range may wrap the week ("Fri–Mon"); walk forward from the first day either way.
    for (let i = 0; i <= (end - start + 7) % 7; i++) out.set(DAYS[(start + i) % 7], value);
  }
  return out;
}

/** Lines that name no day, "Member access 24/7". Kept across a rewrite so an edit to one
 *  day never silently deletes something the owner wrote about the rest. */
export function noteLines(lines: unknown): string[] {
  const out: string[] = [];
  for (const raw of Array.isArray(lines) ? lines : []) {
    if (typeof raw !== "string") continue;
    // parse-only: whitespace and character cleanup for display
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (isClosureLine(line)) { out.push(line); continue; }
    // parse-only: the stored hours format (day name, Closed, a time range)
    const first = line.match(/^([A-Za-z.]+)/);
    if (first && dayFromWord(first[1])) continue;
    out.push(line);
  }
  return out;
}

/**
 * Why a week cannot be stored, said by the line (09-30: Settings refused every save with
 * "Each day needs a range", and the culprit was a "Closed on" line reading "Mon–Sun 8am–8pm
 * by appointment", which is a week of hours typed into the closures box). Null when it can.
 */
export function weekProblem(lines: unknown): string | null {
  const list = (Array.isArray(lines) ? lines : []).filter((l): l is string => typeof l === "string" && !!l.trim());
  for (const line of list) {
    if (isClosureLine(line)) continue;
    // parse-only: the stored hours format (day name, Closed, a time range)
    const first = line.match(/^([A-Za-z.]+)/);
    if (!first || !dayFromWord(first[1])) continue; // a note ("Member access 24/7")
    const one = parseWeekdayText([line]);
    if (!one.size) return `"${line}" names a day but I could not read its hours. Write it like "Monday: 9:00 AM – 5:00 PM", or "Closed".`;
    const value = one.values().next().value as string;
    // parse-only: the stored hours format (day name, Closed, a time range)
    if (!/^closed$/i.test(value) && !parseRange(value)) {
      return `"${line}": "${value}" is not a range like 9:00 AM – 5:00 PM, or Closed. If it is a closure, start it with "Closed".`;
    }
  }
  const map = parseWeekdayText(list);
  if (map.size && map.size !== 7) {
    const missing = DAYS.filter((d) => !map.has(d));
    return `${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} no hours. Give each day a range like 9:00 AM – 5:00 PM, or Closed.`;
  }
  return null;
}

export function formatWeekdayText(map: Map<Day, string>): string[] {
  return DAYS.map((d) => `${d}: ${map.get(d) ?? "Closed"}`);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "9", "9am", "9:30 pm", "17:00" → minutes since midnight, or null. `defaultPm` decides a
 *  bare "5" in a closing position (5 PM, not 5 AM). */
export function parseClock(s: string, defaultPm = false): number | null {
  // parse-only: number and money formatting
  const m = s.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/);
  if (!m) return null;
  let h = +m[1];
  const mi = m[2] ? +m[2] : 0;
  if (h > 24 || mi > 59) return null;
  // parse-only: punctuation trimmed for display
  const ap = m[3]?.replace(/\./g, "");
  if (ap === "pm" && h < 12) h += 12;
  else if (ap === "am" && h === 12) h = 0;
  else if (!ap && !m[2] && h <= 7 && defaultPm) h += 12; // "till 5" / "to 6" / "9 to 5"
  else if (!ap && h <= 7 && defaultPm && h !== 12) h += 12;
  return h * 60 + mi;
}

export function formatClock(mins: number): string {
  const h24 = Math.floor(mins / 60) % 24;
  const mi = mins % 60;
  const ap = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(mi)} ${ap}`;
}

/** The open/close of an existing line, when it has one. */
function parseRange(text: string): { open: number; close: number } | null {
  // parse-only: time format
  const m = text.match(/^(.+?)\s*(?:–|-|—|to)\s*(.+?)$/);
  if (!m) return null;
  const open = parseClock(m[1]);
  const close = parseClock(m[2], true);
  return open != null && close != null ? { open, close } : null;
}

export type HoursChange = { day: Day; before: string; after: string };

/** One day as Claude typed it in `hoursSet`: open and close as "HH:MM", or closed. */
export type TypedDay = { open?: unknown; close?: unknown; closed?: unknown } | string | boolean | null;

// parse-only: coercing a typed boolean-ish arg
const yes = (v: unknown) => v === true || (typeof v === "string" && /^(true|yes)$/i.test(v.trim()));

/**
 * Apply the days Claude typed to the stored week. Returns the new seven lines, what changed, and
 * the keys or values it could not use (said back, never guessed); null when nothing could be
 * applied. Never touches a day that was not passed.
 *
 *   {"Monday":{"closed":true}}                          → Monday: Closed
 *   {"Friday":{"close":"21:00"}}                        → Friday keeps its open time, closes 9:00 PM
 *   {"Saturday":{"open":"10:00","close":"16:00"}}       → Saturday: 10:00 AM – 4:00 PM
 *
 * Forgiving about shape (parse-only): a day as "Mon", "monday" or "Monday"; a time as "9:00",
 * "09:00" or "9am"; a day given as the string "closed", or as "10:00-16:00".
 */
export function applyHoursSet(current: unknown, set: unknown): { next: string[]; changes: HoursChange[]; unread: string[] } | null {
  if (!set || typeof set !== "object" || Array.isArray(set)) return null;
  const map = parseWeekdayText(current);
  const before = new Map(map);
  // ⚠️ A partial change ("closed Mondays") MERGES into the stored week. If nothing was
  // stored in a shape we understand, there is no week to merge into, and writing one would
  // publish six days of "Closed" the owner never said. Refuse; the caller asks them instead.
  const hadContent = Array.isArray(current) && (current as unknown[]).some((l) => typeof l === "string" && l.trim());
  if (hadContent && map.size === 0) return null;
  const unread: string[] = [];
  let touched = 0;
  for (const [key, raw] of Object.entries(set as Record<string, TypedDay>)) {
    const day = dayFromWord(key);
    if (!day) { unread.push(`"${key}" is not a day`); continue; }
    const v = raw as TypedDay;
    // parse-only: the stored hours format (day name, Closed, a time range)
    if (yes(v) || (typeof v === "string" && /^closed$/i.test(v.trim())) || (v && typeof v === "object" && yes(v.closed))) {
      map.set(day, "Closed"); touched++; continue;
    }
    const range = typeof v === "string" ? parseRange(v.trim()) : null;
    const existing = parseRange(map.get(day) ?? "");
    const clock = (x: unknown) => (typeof x === "string" || typeof x === "number" ? parseClock(String(x)) : null);
    const open = range?.open ?? (v && typeof v === "object" ? clock(v.open) : null) ?? existing?.open ?? null;
    const close = range?.close ?? (v && typeof v === "object" ? clock(v.close) : null) ?? existing?.close ?? null;
    if (open == null || close == null) { unread.push(`${day}: no ${open == null ? "opening" : "closing"} time I could use`); continue; }
    map.set(day, `${formatClock(open)} – ${formatClock(close)}`);
    touched++;
  }
  if (!touched) return null;
  const changes: HoursChange[] = DAYS
    .filter((d) => (before.get(d) ?? "Closed") !== (map.get(d) ?? "Closed"))
    .map((d) => ({ day: d, before: before.get(d) ?? "not on file", after: map.get(d) ?? "Closed" }));
  return { next: [...formatWeekdayText(map), ...noteLines(current)], changes, unread };
}

/** Seven "Day: …" lines in order, or null, the shape every reader expects. Used to validate
 *  a model-written week before it is stored. */
export function validWeekdayText(lines: unknown): string[] | null {
  const map = parseWeekdayText(lines);
  if (map.size !== 7) return null;
  let bad = false;
  // parse-only: the stored hours format (day name, Closed, a time range)
  map.forEach((v) => { if (!/^closed$/i.test(v) && !parseRange(v)) bad = true; });
  if (bad) return null;
  const norm = new Map<Day, string>();
  // parse-only: the stored hours format (day name, Closed, a time range)
  map.forEach((v, d) => norm.set(d, /^closed$/i.test(v) ? "Closed" : v));
  return formatWeekdayText(norm);
}

/** "Mon–Fri 9:00 AM – 5:00 PM · Sat 10:00 AM – 4:00 PM · Sun closed", the compact line a page
 *  shows and the receptionist reads. Consecutive identical days collapse into a range. */
export function compactHours(lines: unknown): string {
  const map = parseWeekdayText(lines);
  const notes = noteLines(lines);
  if (!map.size) return notes.join(" · ");
  const short = (d: Day) => d.slice(0, 3);
  const out: string[] = [];
  let i = 0;
  while (i < DAYS.length) {
    const v = map.get(DAYS[i]) ?? "Closed";
    let j = i;
    while (j + 1 < DAYS.length && (map.get(DAYS[j + 1]) ?? "Closed") === v) j++;
    const label = j > i ? `${short(DAYS[i])}–${short(DAYS[j])}` : short(DAYS[i]);
    // parse-only: the stored hours format (day name, Closed, a time range)
    out.push(`${label} ${/^closed$/i.test(v) ? "closed" : v}`);
    i = j + 1;
  }
  return [...out, ...notes].join(" · ");
}

/**
 * Was the business OPEN at this instant, in its own timezone? Null when no hours are on
 * file, the caller must then say "we don't know", never "after hours".
 *
 * This is what makes the missed-inquiry digest (row 97) more than a list: a call at 7pm on
 * a Tuesday is an after-hours capture the owner could not have answered, and a call at 11am
 * on a Tuesday is one the business missed while open. Those are different problems and the
 * digest says which. Overnight ranges (a venue open "6:00 PM – 1:00 AM") count the small
 * hours as the previous day's shift.
 */
export function isOpenAt(hours: unknown, at: Date, tz?: string | null): boolean | null {
  const map = parseWeekdayText(hours);
  if (!map.size) return null;
  const zone = safeZone(tz);
  let p: Intl.DateTimeFormatPart[];
  try {
    p = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(at);
  } catch { return null; } // parse-only: a time zone name the runtime does not know
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const day = DAYS.find((d) => d === get("weekday")) ?? null;
  if (!day) return null;
  const h = get("hour") === "24" ? 0 : +get("hour");
  const mins = h * 60 + +get("minute");
  const prev = DAYS[(DAYS.indexOf(day) + 6) % 7];

  const window = (d: Day): { open: number; close: number } | null => {
    const v = map.get(d);
    // parse-only: the stored hours format (day name, Closed, a time range)
    if (!v || /^closed$/i.test(v)) return null;
    // parse-only: time format
    const m = v.match(/^(.+?)\s*(?:–|-|—|to)\s*(.+?)$/);
    if (!m) return null;
    const open = parseClock(m[1]);
    const close = parseClock(m[2], true);
    return open == null || close == null ? null : { open, close };
  };

  const today = window(day);
  if (today) {
    if (today.close > today.open && mins >= today.open && mins < today.close) return true;
    if (today.close <= today.open && mins >= today.open) return true; // opens today, closes tomorrow
  }
  const yesterday = window(prev);
  if (yesterday && yesterday.close <= yesterday.open && mins < yesterday.close) return true; // still in last night's shift
  return false;
}
