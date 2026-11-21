/**
 * THE PROFILE'S WORDS, PURE (was accountWork.ts; the account's read and the customer book moved to the business and contact
 * doors' views, entities/horizontal/businessViews.ts and contactViews.ts, 10-18): a colour as said (hex or a colour word, a
 * lookup, never the nearest guess), a closure line on the ISO days Claude typed, and the team said in words.
 *
 * Horizontal: every business has a profile. Nothing here knows a trade, reads the database or reads his words to decide.
 */
import { formatWeekdayText, noteLines, parseWeekdayText } from "./hoursEdit";


/* ── colours ──────────────────────────────────────────────────────────────── */

/**
 * The colour words an owner says, as hex. A lookup, not a guess: a word that is not here
 * is refused with the list, never mapped to the nearest thing. Hex is accepted as said.
 */
const NAMED_COLOURS: Record<string, string> = {
  black: "#111111", white: "#ffffff", grey: "#6b7280", gray: "#6b7280", charcoal: "#374151", silver: "#c0c0c0",
  red: "#dc2626", crimson: "#b91c1c", maroon: "#7f1d1d", burgundy: "#7c2d3a", coral: "#f97362", pink: "#ec4899", rose: "#e11d48",
  orange: "#f97316", amber: "#f59e0b", gold: "#d4a017", yellow: "#facc15", cream: "#f5f0e1", beige: "#e8dcc4", tan: "#d2b48c", brown: "#78350f",
  green: "#16a34a", "forest green": "#166534", olive: "#6b7c2e", lime: "#84cc16", mint: "#6ee7b7", teal: "#0d9488", emerald: "#059669",
  blue: "#1e4bff", navy: "#1f2a44", "sky blue": "#38bdf8", "royal blue": "#1d4ed8", "light blue": "#93c5fd", cyan: "#06b6d4", indigo: "#4f46e5",
  purple: "#7c3aed", violet: "#8b5cf6", lavender: "#c4b5fd", plum: "#6b21a8", magenta: "#d946ef",
};

/** A colour as said: "#1a2b3c", "#abc", "navy", "forest green". Null when it is neither. */
export function readColour(said: string | undefined | null): string | null {
  const s = (said ?? "").trim().toLowerCase();
  if (!s) return null;
  // The hex format is a known shape; this is a format check, not a judgement (regex).
  // parse-only: hex colour format
  const hex = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1];
    return `#${h.length === 3 ? h.split("").map((c) => c + c).join("") : h}`;
  }
  // parse-only: whitespace / typography
  return NAMED_COLOURS[s] ?? NAMED_COLOURS[s.replace(/\s+/g, " ")] ?? null;
}

export const COLOUR_WORDS = Object.keys(NAMED_COLOURS).join(", ");

/* ── closures ─────────────────────────────────────────────────────────────── */

/**
 * A closure on the days Claude typed (the business door's op closure: `closedOn`, and `closedUntil` for
 * the last day of a run), ISO: "2026-12-24" is "Closed Thu, Dec 24, 2026". No code reads the
 * owner's words for the date (the hardcoding audit, 10-05). Stored as a note line beside the
 * seven day lines, so every reader of the hours (the pages, the receptionist, `compactHours`)
 * quotes it. Null when `closedOn` is not an ISO day; the caller asks.
 *
 * Forgiving (parse-only): unpadded digits count, and two ISO days in `closedOn` with no
 * `closedUntil` ("2026-12-24 to 2026-12-26") are the first and last day.
 */
/** Whether what came for a closure's day holds a real day at all (parse-only, as closureLine reads it). */
export function closureDayRead(v: unknown): boolean {
  // parse-only: ISO date format
  return Array.from(String(v ?? "").matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})/g))
    .some((m) => +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate());
}

export function closureLine(closedOn: unknown, closedUntil?: unknown): string | null {
  // parse-only: ISO date format
  const days = (v: unknown) => Array.from(String(v ?? "").matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})/g))
    .map((m) => [+m[1], +m[2], +m[3]] as const)
    .filter(([y, mo, d]) => mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate())
    .map(([y, mo, d]) => `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  const from = days(closedOn);
  const startDate = from[0];
  if (!startDate) return null;
  const endDate = days(closedUntil)[0] ?? from[1];
  const label = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return endDate && endDate > startDate ? `Closed ${label(startDate)} to ${label(endDate)}` : `Closed ${label(startDate)}`;
}

/** The hours with one more closure on them; the same closure twice is one line. */
export function withClosure(hours: unknown, line: string): string[] {
  const days = parseWeekdayText(hours);
  const week = days.size ? formatWeekdayText(days) : [];
  const notes = noteLines(hours).filter((n) => n.toLowerCase() !== line.toLowerCase());
  return [...week, ...notes, line];
}

/* ── the team ─────────────────────────────────────────────────────────────── */

/** One person on his team, by their own #id on the team (G3.15: changed and taken off by it, never by their name). */
export type TeamMember = { id: number; name: string; role?: string; phone?: string; email?: string };


export function describeTeam(team: TeamMember[]): string {
  return team.length ? team.map((m) => `${m.name}${m.role ? ` (${m.role})` : ""}`).join(", ") : "just you";
}

/** His team with their #ids, for Claude: a change or a removal names the person by it. Pure. */
export const teamIds = (team: TeamMember[]): string => team.map((m) => `${m.name} #${m.id}`).join(", ");
