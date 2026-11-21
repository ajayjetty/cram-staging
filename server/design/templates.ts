/**
 * THE TEMPLATE TABLE (2.12, desk 1fy item 6; IMPACT-2.12 sections 1 and "templates are registry entries"). Code, not rows of his: no
 * migration, no seed. Each template is one entry: its key, its version and its tokens; every library kind is drawn by the template's
 * tokens (design/sections.ts). `classic` 2026-11 is today's layout: its draws are today's renderers, unchanged, fed by the builders that
 * read the section rows, so every item made before renders exactly as now (rule 18). A `template` input is typed from these keys, so a key
 * not here is refused at the schema.
 *
 * Fonts: Google Fonts, each under the SIL Open Font License 1.1 (LICENSES.md).
 */
export type Tokens = {
  /** The page and its raised surfaces. */ background: string; surface: string;
  /** Words, quieter words, rules. */ ink: string; muted: string; rule: string;
  /** The accent (links, buttons) and the small letter-spaced line over a headline. */ accent: string; eyebrow: string;
  /** The hero's ground: a colour or a gradient, and the words on it. */ hero: string; heroInk: string;
  /** Headline and body faces, with their Google Fonts family line. */ headingFont: string; bodyFont: string; fontsHref: string;
  /** Headline weight and letter spacing; the eyebrow's letter spacing. */ headingWeight: number; headingTracking: string; eyebrowTracking: string;
  /** Corner radius and the space between sections, in px. */ radius: number; sectionGap: number;
};

export type Template = { key: string; version: string; label: string;
  /** null: today's renderers draw it (classic); else its tokens draw every library kind. */ tokens: Tokens | null };

const FONTS = (...families: string[]) => `https://fonts.googleapis.com/css2?${families.map((f) => `family=${f}`).join("&")}&display=swap`;

export const TEMPLATES = [
  { key: "classic", version: "2026-11", label: "Classic", tokens: null },
  {
    key: "navy_serif", version: "2026-11", label: "Navy serif",
    tokens: {
      // The owner's investor deck, page 1 (its style only; design-ref/, never in the repo): near-black navy with a soft glow high on the
      // right, a heavy high-contrast serif headline in warm white, a small orange letter-spaced eyebrow, a cool grey sans body.
      background: "#0f1a2c", surface: "#16233a", ink: "#f3eee4", muted: "#b4bccb", rule: "#24324b", accent: "#e8894a", eyebrow: "#e8894a",
      hero: "radial-gradient(900px 520px at 88% 8%, rgba(52,74,112,0.55) 0%, rgba(52,74,112,0) 70%), linear-gradient(165deg, #0d1626 0%, #13203a 60%, #1a2a46 100%)", heroInk: "#f3eee4",
      headingFont: "'Fraunces', Georgia, serif", bodyFont: "'DM Sans', system-ui, sans-serif", fontsHref: FONTS("Fraunces:opsz,wght@9..144,600;9..144,700", "DM+Sans:wght@400;500;700"),
      headingWeight: 700, headingTracking: "-0.015em", eyebrowTracking: "0.16em", radius: 6, sectionGap: 104,
    },
  },
  {
    key: "ivory_editorial", version: "2026-11", label: "Ivory editorial",
    tokens: {
      background: "#f8f4ec", surface: "#ffffff", ink: "#1c1a17", muted: "#6b645a", rule: "#e4dccd", accent: "#8a3b2e", eyebrow: "#8a3b2e",
      hero: "#f8f4ec", heroInk: "#1c1a17",
      headingFont: "'Cormorant Garamond', Georgia, serif", bodyFont: "'Source Sans 3', system-ui, sans-serif", fontsHref: FONTS("Cormorant+Garamond:wght@500;600", "Source+Sans+3:wght@400;600"),
      headingWeight: 600, headingTracking: "0", eyebrowTracking: "0.14em", radius: 2, sectionGap: 88,
    },
  },
  {
    key: "slate_modern", version: "2026-11", label: "Slate modern",
    tokens: {
      background: "#ffffff", surface: "#f3f5f8", ink: "#111827", muted: "#5b6472", rule: "#e2e6ec", accent: "#2563eb", eyebrow: "#2563eb",
      hero: "linear-gradient(180deg, #1f2937 0%, #111827 100%)", heroInk: "#ffffff",
      headingFont: "'Manrope', system-ui, sans-serif", bodyFont: "'Inter', system-ui, sans-serif", fontsHref: FONTS("Manrope:wght@600;800", "Inter:wght@400;500;600"),
      headingWeight: 800, headingTracking: "-0.02em", eyebrowTracking: "0.12em", radius: 12, sectionGap: 80,
    },
  },
  {
    key: "stone", version: "2026-11", label: "Stone",
    tokens: {
      background: "#efece6", surface: "#f8f6f2", ink: "#2b2a27", muted: "#77736b", rule: "#d9d4ca", accent: "#4d6b53", eyebrow: "#4d6b53",
      hero: "#d9d4ca", heroInk: "#2b2a27",
      headingFont: "'DM Serif Display', Georgia, serif", bodyFont: "'DM Sans', system-ui, sans-serif", fontsHref: FONTS("DM+Serif+Display", "DM+Sans:wght@400;500;700"),
      headingWeight: 400, headingTracking: "0", eyebrowTracking: "0.16em", radius: 4, sectionGap: 88,
    },
  },
] as const satisfies readonly Template[];

export const TEMPLATE_KEYS = TEMPLATES.map((t) => t.key) as unknown as readonly ["classic", "navy_serif", "ivory_editorial", "slate_modern", "stone"];
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
// The casts above equal TEMPLATES' own keys and versions, checked when it compiles (the build lane on slice 1): a template added to one and
// not the other fails tsc.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const keysMatch: Same<TemplateKey, (typeof TEMPLATES)[number]["key"]> = true;
/** The version a new item is drawn with: the template's own. Every item made before 2.12 is classic 2026-11 (0235's backfill). */
export const templateOf = (key: TemplateKey): Template => TEMPLATES.find((t) => t.key === key)!;
export const DRAWN_VERSIONS = Array.from(new Set(TEMPLATES.map((t) => t.version))) as unknown as readonly ["2026-11"];
const versionsMatch: Same<(typeof DRAWN_VERSIONS)[number], (typeof TEMPLATES)[number]["version"]> = true;
void keysMatch; void versionsMatch;
