// Per-industry theming. Each industry has one hue; we derive the accent AND a very
// subtle dark-surface tint from it, so the whole app feels tailored to the business
// while staying clean/minimal. Applied at runtime by overriding the :root --color-*
// vars (works because index.css uses non-inline @theme → utilities read the vars).
export type IndustryKey =
  | "dental" | "legal" | "medical" | "realestate" | "restaurant" | "retail" | "other";

type Theme = { label: string; hue: number; chroma: number };

const THEMES: Record<IndustryKey, Theme> = {
  dental:     { label: "Dental practice",  hue: 200, chroma: 0.13 }, // calm teal
  medical:    { label: "Medical practice", hue: 170, chroma: 0.14 }, // clinical green-teal
  legal:      { label: "Law firm",         hue: 85,  chroma: 0.13 }, // gold
  realestate: { label: "Real estate",      hue: 155, chroma: 0.15 }, // emerald
  restaurant: { label: "Restaurant",       hue: 45,  chroma: 0.16 }, // warm orange
  retail:     { label: "Retail store",     hue: 300, chroma: 0.18 }, // violet
  other:      { label: "Business",   hue: 250, chroma: 0.18 }, // default blue
};

export function industryTheme(industry?: string | null) {
  const t = THEMES[(industry as IndustryKey) ?? "other"] ?? THEMES.other;
  return { label: t.label, accent: `oklch(0.68 ${t.chroma} ${t.hue})` };
}
