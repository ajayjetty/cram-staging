// ─── Capability registry ──────────────────────────────────────────────────────
// THE single source of truth for "which features does a business get?". Every
// business gets the BASE capabilities; VERTICAL capabilities are unlocked by the
// business's industry/vertical. This is the scalability spine of the platform:
//
//   Core platform  →  Capability modules (opt-in, reusable)  →  Vertical packs
//
// To add a vertical feature: add a Capability here + a matcher in VERTICAL_RULES,
// and gate the router/nav/page on hasCapability(). Do NOT scatter new
// `supportsX()` functions around the codebase, add them here.
//
// See docs/VERTICAL_ARCHITECTURE.md for the full pattern (and the Python mapping).

export type Capability =
  // ── Base (every business) ──
  | "assistant" | "reviews" | "reviewWall" | "campaigns" | "offers"
  | "receptionist" | "appointments" | "social" | "geo" | "coMarketing" | "analytics"
  // ── Vertical (opt-in) ──
  | "loyalty" // frequent-visit: food, cafés, salons, gyms, retail, dispensary
  | "auto";   // vehicle-aware CRM + predictive service + digital inspection

export const BASE_CAPABILITIES: Capability[] = [
  "assistant", "reviews", "reviewWall", "campaigns", "offers",
  "receptionist", "appointments", "social", "geo", "coMarketing", "analytics",
];

/** The capabilities a trade adds, by its typed key. Free text never switches a tool on. */
const TRADE_CAPABILITIES: Readonly<Record<string, readonly Capability[]>> = {
  restaurant: ["loyalty"], retail: ["loyalty"], fitness: ["loyalty"], dispensary: ["loyalty"], music: ["loyalty"], venue: ["loyalty"],
  auto: ["auto"],
};

/** All capabilities a business gets: the base, and those of its typed trade (the kind chosen, else the industry picked). */
export function capabilitiesFor(industry?: string | null, vertical?: string | null): Capability[] {
  const keys = [(vertical ?? "").trim().toLowerCase(), (industry ?? "").trim().toLowerCase()];
  const key = keys.find((k) => Object.prototype.hasOwnProperty.call(TRADE_CAPABILITIES, k));
  return [...BASE_CAPABILITIES, ...(key ? TRADE_CAPABILITIES[key] : [])];
}

export function hasCapability(cap: Capability, industry?: string | null, vertical?: string | null): boolean {
  // parse-only: membership in the typed capability list
  return capabilitiesFor(industry, vertical).includes(cap);
}

// Backwards-compatible named gates (thin wrappers over the registry) so existing
// call sites keep working while the registry stays the single source of truth.
export function supportsLoyalty(industry?: string | null, vertical?: string | null): boolean {
  return hasCapability("loyalty", industry, vertical);
}
export function supportsAuto(industry?: string | null, vertical?: string | null): boolean {
  return hasCapability("auto", industry, vertical);
}
