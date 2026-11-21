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

// Each vertical capability declares how to detect the businesses it applies to.
// Matched against a lowercased "vertical industry" string.
const VERTICAL_RULES: Array<{ cap: Capability; match: (industry: string, vertical: string) => boolean }> = [
  {
    cap: "loyalty",
    match: (ind, v) => {
      // owner-held: which trades get loyalty, read from the free-text vertical; removing it could switch tools off for live accounts
      if (["dental", "legal", "medical", "realestate"].includes(ind)) return false;
      // owner-held: which trades get loyalty, read from the free-text industry; owner decides
      if (["restaurant", "retail"].includes(ind)) return true;
      // owner-held: loyalty switched on by trade words in the free-text vertical; needs a typed trade key (migration), owner decides
      return /caf|coffee|restaurant|bar|brew|taproom|pub|tavern|winery|distiller|ice cream|dessert|bakery|salon|spa|barber|nail|gym|fitness|studio|smoothie|juice|boba|tea|pizza|deli|grill|eatery|food|dispensary|cannabis|music venue/.test(v);
    },
  },
  {
    cap: "auto",
    // owner-held: auto tools switched on by trade words in the free-text vertical; needs a typed trade key (migration), owner decides
    match: (ind, v) => /\bauto\b|automotive|car (repair|wash|dealer|detail)|mechanic|body shop|collision|tire|brake|transmission|oil change|lube|muffler|dealership|vehicle|garage|smog|detailing|windshield|auto glass/.test(`${v} ${ind}`),
  },
];

/** All capabilities a business gets (base + any unlocked verticals). */
export function capabilitiesFor(industry?: string | null, vertical?: string | null): Capability[] {
  const ind = (industry ?? "").toLowerCase();
  const v = (vertical ?? "").toLowerCase();
  const out = [...BASE_CAPABILITIES];
  // owner-held: runs the trade word rules above
  for (const r of VERTICAL_RULES) if (r.match(ind, v)) out.push(r.cap);
  return out;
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
