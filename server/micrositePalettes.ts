/**
 * Per-page colour palettes.
 *
 * WHY NOT IN `details`: that record is the set of FACTS a page is allowed to state, and
 * every value in it is handed to Claude as the page's allow-list. Storing a palette there
 * would mean naming one "Sunset" read as a fact about the page. A colour is presentation, not an assertion, it gets its
 * own column.
 *
 * WHY NOT the business's brand colours: those are business-wide. Restyling one landing
 * page would repaint every other page and the rest of the brand kit. The owner asked for
 * this "for each site".
 *
 * Presets rather than a free colour picker, deliberately: these render as large areas of
 * colour behind white text on a PUBLIC page, so contrast is a correctness concern, not a
 * taste one. Every pair here is dark enough for white text.
 */

export type Palette = { key: string; label: string; primary: string; secondary: string };

/** `brand` is the default and means "inherit the business's own colours". */
export const BRAND_PALETTE_KEY = "brand";

export const PALETTES: Palette[] = [
  { key: "ocean",  label: "Ocean",  primary: "#0369a1", secondary: "#0891b2" },
  { key: "forest", label: "Forest", primary: "#15803d", secondary: "#059669" },
  { key: "sunset", label: "Sunset", primary: "#c2410c", secondary: "#db2777" },
  { key: "berry",  label: "Berry",  primary: "#9333ea", secondary: "#c026d3" },
  { key: "ink",    label: "Ink",    primary: "#1e293b", secondary: "#475569" },
  { key: "gold",   label: "Gold",   primary: "#a16207", secondary: "#ca8a04" },
];

const BY_KEY = new Map(PALETTES.map((p) => [p.key, p]));

/** Valid keys, including the "use my brand colours" default. */
export function isPaletteKey(v: unknown): boolean {
  return v === BRAND_PALETTE_KEY || (typeof v === "string" && BY_KEY.has(v));
}

/** Coerce stored/user input to a usable key. Anything unrecognised falls back to brand. */
export function normalizePaletteKey(v: unknown): string {
  return isPaletteKey(v) ? String(v) : BRAND_PALETTE_KEY;
}

const isHex = (s: unknown) => /^#[0-9a-fA-F]{6}$/.test(String(s ?? "")); // parse-only: a hex colour

/**
 * The two accent colours a page renders with.
 *
 * Falls through: chosen palette → the business's brand colours → the product defaults.
 * A page therefore never renders without valid accents, whatever is (or isn't) stored.
 */
export function resolveAccents(
  paletteKey: unknown,
  biz?: { brandColorPrimary?: unknown; brandColorSecondary?: unknown } | null,
): { primary: string; secondary: string } {
  const p = BY_KEY.get(normalizePaletteKey(paletteKey));
  if (p) return { primary: p.primary, secondary: p.secondary };
  return {
    primary: isHex(biz?.brandColorPrimary) ? String(biz!.brandColorPrimary) : "#4f46e5",
    secondary: isHex(biz?.brandColorSecondary) ? String(biz!.brandColorSecondary) : "#7c3aed",
  };
}
