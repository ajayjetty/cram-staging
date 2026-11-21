/**
 * DAYS AND WINDOWS IN THE BUSINESS'S OWN ZONE (kept from the old counting tool, records/query.ts, when it was replaced by the one
 * typed read, query_records): a typed window's instants and its plain label, and a month as a window. Pure.
 */
const DAY_MS = 86_400_000;
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Parts = { y: number; m: number; d: number; hour: number; minute: number; weekday: number };

/** The wall-clock date and hour in `tz` for an instant. */
export function zoned(ms: number, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return {
    y: Number(p.year), m: Number(p.month), d: Number(p.day),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

/** The instant a wall-clock midnight falls at in `tz`. */
export function midnight(y: number, m: number, d: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d);
  const offsetAt = (ms: number) => {
    const z = zoned(ms, tz);
    // Minutes, not hours: half-hour zones (India, parts of Australia) exist.
    return Date.UTC(z.y, z.m - 1, z.d, z.hour, z.minute) - Math.floor(ms / 60_000) * 60_000;
  };
  // Twice: the offset at the guess can differ from the offset at the answer across DST.
  let at = guess - offsetAt(guess);
  at = guess - offsetAt(at);
  return at;
}

const addMonths = (y: number, m: number, n: number) => {
  const i = y * 12 + (m - 1) + n;
  return { y: Math.floor(i / 12), m: (i % 12) + 1 };
};

export type Range = { fromMs: number; toMs: number; label: string };

/** "in Sep 2026", but "this week", "last month", "today", "the week of Sep 14": no "in". */
export function inWindow(label: string): string {
  return /^(?:this|last|today|yesterday|the week of|from|on)\b/.test(label) ? label : `in ${label}`; // parse-only: our own window label form
}

/** How a window's dates are written, in the tools' own words and in a note for Claude. */
// for-claude: the form of a window's dates, used only in tool descriptions and in a note for Claude alone.
export const EXACT_DATES = "fromDate and toDate, each YYYY-MM-DD, both days included (one day: the same day twice)";

/** A typed day, YYYY-MM-DD, as its parts, when it is a real day. Parse-only: a typed date's form. */
export function dayParts(v: unknown): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v === "string" ? v.trim() : ""); // parse-only: a typed date's form
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate() ? { y, m: mo, d } : null;
}

/**
 * THE WINDOW CLAUDE TYPED (rule 14, 10-17): its first and last day, YYYY-MM-DD, both included, as instants in
 * the business's zone. Claude knows today's date and works out "last month", "Q3" or "the week before" itself;
 * no word of the owner's is read here. Null when neither day is passed (all of time). "unreadable" when a day is
 * not a real YYYY-MM-DD, only one end is passed, or the last day is before the first: the caller refuses rather
 * than guessing, because a window read wrong is a number that looks right. The label is worked out from the two
 * days against today ("this month", "Q3 2026", "the week of Sep 14"); nothing is read from words. Pure.
 */
export function dateWindow(fromDate: unknown, toDate: unknown, nowMs: number, tz: string): Range | null | "unreadable" {
  const given = (v: unknown) => v != null && String(v).trim() !== "";
  if (!given(fromDate) && !given(toDate)) return null;
  const a = dayParts(fromDate), b = dayParts(toDate);
  if (!a || !b) return "unreadable";
  const day = (y: number, m: number, d: number) => midnight(y, m, d, tz);
  const nextDay = (y: number, m: number, d: number) => { const z = zoned(day(y, m, d) + DAY_MS * 1.5, tz); return day(z.y, z.m, z.d); };
  const fromMs = day(a.y, a.m, a.d);
  const toMs = nextDay(b.y, b.m, b.d);
  if (toMs <= fromMs) return "unreadable";
  const now = zoned(nowMs, tz);
  const key = (p: { y: number; m: number; d: number }) => p.y * 10000 + p.m * 100 + p.d;
  const today = { y: now.y, m: now.m, d: now.d };
  const shift = (p: { y: number; m: number; d: number }, days: number) => { const z = zoned(day(p.y, p.m, p.d) + DAY_MS * (days + 0.5), tz); return { y: z.y, m: z.m, d: z.d }; };
  const said = (p: { y: number; m: number; d: number }) => `${MONTH_SHORT[p.m - 1]} ${p.d}${p.y === now.y ? "" : ` ${p.y}`}`;
  const lastOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const label = ((): string => {
    if (key(a) === key(b)) {
      if (key(a) === key(today)) return "today";
      if (key(a) === key(shift(today, 1))) return "tomorrow";
      if (key(a) === key(shift(today, -1))) return "yesterday";
      return `on ${said(a)}`;
    }
    // A whole calendar month, quarter or year.
    if (a.d === 1 && b.d === lastOfMonth(b.y, b.m)) {
      const months = (b.y - a.y) * 12 + (b.m - a.m) + 1;
      if (months === 1) {
        const back = addMonths(now.y, now.m, -1), next = addMonths(now.y, now.m, 1);
        if (a.y === now.y && a.m === now.m) return "this month";
        if (a.y === back.y && a.m === back.m) return "last month";
        if (a.y === next.y && a.m === next.m) return "next month";
        return `${MONTH_SHORT[a.m - 1]} ${a.y}`;
      }
      if (months === 3 && (a.m - 1) % 3 === 0) return `Q${(a.m - 1) / 3 + 1} ${a.y}`;
      if (months === 12 && a.m === 1) return a.y === now.y ? "this year" : `${a.y}`;
    }
    // A week, Monday to Sunday.
    const days = Math.round((toMs - fromMs) / DAY_MS);
    if (days === 7 && zoned(fromMs + DAY_MS / 2, tz).weekday === 1) {
      const thisMonday = shift(today, -((now.weekday + 6) % 7));
      if (key(a) === key(thisMonday)) return "this week";
      if (key(a) === key(shift(thisMonday, -7))) return "last week";
      if (key(a) === key(shift(thisMonday, 7))) return "next week";
      return `the week of ${said(a)}`;
    }
    return `from ${said(a)} to ${said(b)}`;
  })();
  return { fromMs, toMs, label };
}

/** The whole of one calendar month as a window ("2026-09"'s first to last day). Pure. */
export function monthWindow(y: number, m: number, nowMs: number, tz: string): Range {
  const pad = (n: number) => String(n).padStart(2, "0");
  return dateWindow(`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`, nowMs, tz) as Range;
}

/** A period he named, read by Claude into one of these typed names; its days are computed here from today in the business's zone. */
export const PERIODS = ["today", "tomorrow", "yesterday", "this_week", "next_week", "last_week"] as const;
export type Period = (typeof PERIODS)[number];
/** A period's first and last day, YYYY-MM-DD, in `tz` (a week runs Monday through Sunday). Pure. */
export function periodSpan(period: Period, nowMs: number, tz: string): { from: string; to: string } {
  const z = zoned(nowMs, tz);
  const base = Date.UTC(z.y, z.m - 1, z.d);
  const day = (n: number) => new Date(base + n * DAY_MS).toISOString().slice(0, 10);
  const monday = -((z.weekday + 6) % 7);
  switch (period) {
    case "today": return { from: day(0), to: day(0) };
    case "tomorrow": return { from: day(1), to: day(1) };
    case "yesterday": return { from: day(-1), to: day(-1) };
    case "this_week": return { from: day(monday), to: day(monday + 6) };
    case "next_week": return { from: day(monday + 7), to: day(monday + 13) };
    case "last_week": return { from: day(monday - 7), to: day(monday - 1) };
  }
}
