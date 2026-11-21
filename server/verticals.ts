/**
 * Server-side vertical resolution + domain vocabulary.
 *
 * WHY THIS EXISTS: the client already classifies businesses richly
 * (`client/src/lib/industryProfile.ts`), but the SERVER only knew the 7-value
 * `businesses.industry` enum (dental|legal|medical|realestate|restaurant|retail|other).
 * A coworking space therefore collapsed to `other` → `industryLabel()` → "small
 * business", so every server prompt (orchestrator, microsites, receptionist, campaigns)
 * described it generically and talked about "customers" and "appointments" instead of
 * "members" and "tours". That is what made the product feel like it was only for
 * marketing a dental office.
 *
 * This module is the server's counterpart: it resolves a vertical from the same signals
 * the client uses, and, crucially, carries the DOMAIN VOCABULARY each vertical needs
 * so generated copy, landing pages and goals speak the business's own language.
 *
 * Keep the detection order in sync with `client/src/lib/industryProfile.ts` so the
 * badge the owner sees matches the language the crew writes in.
 */

export type VerticalKey =
  | "coworking"
  | "venue"
  | "music"
  | "dental"
  | "medical"
  | "legal"
  | "realestate"
  | "restaurant"
  | "dispensary"
  | "fitness"
  | "retail"
  | "generic";

export type VerticalProfile = {
  key: VerticalKey;
  /** How to describe the business in a prompt: "a coworking space". */
  label: string;
  /** What this business calls the people it serves (plural + singular). */
  audience: string;
  audienceSingular: string;
  /** The primary conversion the business wants. */
  conversion: string;
  /** The recurring commercial unit ("membership", "appointment", "table"). */
  unit: string;
  /** Things this vertical actually sells/offers, grounds copy without inventing facts. */
  offerings: string[];
  /** Goals that make sense here, used by the growth loop + onboarding. */
  goals: string[];
  /** Landing-page section types that suit this vertical, in a sensible default order. */
  sectionSkeleton: string[];

  // ── The playbook half ────────────────────────────────────────────────────────
  // Everything above describes WHAT the business is. These three describe HOW it
  // grows, and they differ enormously by vertical, a dental practice grows on
  // local search and reviews, a coworking space grows on partnerships and events.
  // Keeping them as DATA is deliberate: adding a vertical must be authoring a
  // profile, never branching the orchestrator.

  /** Where NEW people are, places this vertical reaches strangers it doesn't
   *  already have. This is the gap the rest of the product is weakest at: most
   *  actions only reach existing contacts, so the strategist needs to be told
   *  explicitly where else to look for this kind of business. */
  reach: string[];
  /** Hook archetypes, the reason a stranger acts NOW rather than later. */
  hooks: string[];
  /** What actually convinces someone in this vertical. Proof differs: a law firm
   *  converts on credentials and outcomes, a gym on transformation photos. */
  proof: string[];
};

const P = (p: VerticalProfile) => p;

const PROFILES: Record<VerticalKey, VerticalProfile> = {
  coworking: P({
    key: "coworking",
    label: "coworking space",
    audience: "members",
    audienceSingular: "member",
    conversion: "booking a tour or starting a membership",
    unit: "membership",
    offerings: ["hot desks", "dedicated desks", "private offices", "meeting rooms", "day passes", "community events"],
    goals: ["fill seats", "book more tours", "grow the community", "reduce member churn"],
    sectionSkeleton: ["amenities", "pricing_tiers", "gallery", "stats", "schedule", "testimonial", "map_hours", "lead_form"],
    reach: ["nearby accelerators, incubators and university entrepreneurship programmes", "local startup Slack/Discord/WhatsApp communities", "LinkedIn founders and remote workers within a few miles", "\"coworking <city>\" and \"office space near me\" search", "partner cafés, gyms and bookshops whose customers already work on laptops", "hosting or co-hosting a meetup, demo night or workshop in the space"],
    hooks: ["a free day pass", "first month discounted", "a launch/open-house mixer", "bring-a-friend for a week"],
    proof: ["which companies already work there", "photos of the space actually in use", "a member testimonial naming their company", "how fast someone can get a desk"],
  }),
  venue: P({
    key: "venue",
    label: "event & music venue",
    audience: "guests",
    audienceSingular: "guest",
    conversion: "buying a ticket or booking the space",
    unit: "booking",
    offerings: ["live shows", "private hire", "rehearsal space", "recording sessions", "bar & food"],
    goals: ["fill the room", "sell more tickets", "book more private hires", "grow the mailing list"],
    sectionSkeleton: ["schedule", "gallery", "feature_grid", "pricing_tiers", "testimonial", "map_hours", "lead_form"],
    reach: ["local gig listings, event aggregators and city what's-on guides", "bands, promoters and agents already touring the area", "partner bars, restaurants and hotels near the venue", "corporate event planners and PA networks for private hire", "\"venue hire <city>\" search"],
    hooks: ["a headline show announcement", "a discounted first private hire", "an open-house viewing for planners"],
    proof: ["photos of a full room", "acts who have played there", "capacity and tech spec", "a planner testimonial"],
  }),
  music: P({
    key: "music",
    label: "music studio",
    audience: "students and artists",
    audienceSingular: "student",
    conversion: "booking a session or lesson",
    unit: "session",
    offerings: ["recording sessions", "rehearsal rooms", "lessons", "production", "mixing & mastering"],
    goals: ["fill more sessions", "grow the student roster", "build the fanbase"],
    sectionSkeleton: ["services_list", "gallery", "pricing_tiers", "testimonial", "faq", "map_hours", "lead_form"],
    reach: ["local music schools, colleges and youth programmes", "bands and artists posting in local musician groups", "instrument shops and rehearsal spaces as referral partners", "\"recording studio near me\" and \"<instrument> lessons <city>\" search", "open-mic nights and showcases"],
    hooks: ["a discounted first session", "a free trial lesson", "a block-booking rate"],
    proof: ["tracks recorded there", "gear list", "student or artist testimonials", "photos of the live room"],
  }),
  dental: P({
    key: "dental",
    label: "dental practice",
    audience: "patients",
    audienceSingular: "patient",
    conversion: "booking an appointment",
    unit: "appointment",
    offerings: ["cleanings", "checkups", "whitening", "implants", "orthodontics", "emergency care"],
    goals: ["book more patients", "bring back lapsed patients", "grow reviews"],
    sectionSkeleton: ["services_list", "feature_grid", "testimonial", "faq", "map_hours", "lead_form"],
    reach: ["\"emergency dentist <city>\" and \"dentist near me\" local search", "Google Business Profile and the map pack", "local employers offering staff benefits", "nearby schools, gyms and family services as referral partners", "patient referrals, rewarded properly"],
    hooks: ["a new-patient exam-and-clean price", "free whitening with a checkup", "same-day emergency slots"],
    proof: ["star rating and review volume", "before/after photos", "clinician credentials", "how quickly someone can be seen"],
  }),
  medical: P({
    key: "medical",
    label: "medical practice",
    audience: "patients",
    audienceSingular: "patient",
    conversion: "booking an appointment",
    unit: "appointment",
    offerings: ["consultations", "checkups", "screenings", "treatments"],
    goals: ["book more patients", "reduce no-shows", "grow reviews"],
    sectionSkeleton: ["services_list", "feature_grid", "testimonial", "faq", "map_hours", "lead_form"],
    reach: ["\"<condition or service> <city>\" local search", "Google Business Profile and health directories", "GP and allied-health referral relationships", "local employer and insurer schemes"],
    hooks: ["a same-week appointment", "a health check or screening offer", "an open evening"],
    proof: ["clinician credentials and registrations", "patient reviews", "wait times", "accreditations"],
  }),
  legal: P({
    key: "legal",
    label: "law firm",
    audience: "clients",
    audienceSingular: "client",
    conversion: "booking a consultation",
    unit: "consultation",
    offerings: ["consultations", "case representation", "document review"],
    goals: ["convert more leads", "book more consults", "grow reviews"],
    sectionSkeleton: ["services_list", "stats", "testimonial", "faq", "map_hours", "lead_form"],
    reach: ["\"<practice area> solicitor <city>\" search", "legal directories and professional listings", "accountants, estate agents and financial advisers as referral sources", "local business networks and chambers of commerce", "a seminar or clinic on one specific problem"],
    hooks: ["a free 20-minute case review", "a fixed-fee first consultation", "a plain-English guide to their problem"],
    proof: ["case outcomes and settlements", "credentials and accreditations", "client testimonials", "a clear fee structure"],
  }),
  // NO PLAYBOOK IN CODE FOR REAL ESTATE (Flow 6 rows 4 and 8, 10-05): a commercial brokerage's copy
  // was handed a residential one ("houses for sale", "booking a viewing", solicitors and removal
  // firms). What the business does and who it serves come from its own profile in the business
  // context; nothing is written here for Claude to copy.
  realestate: P({
    key: "realestate",
    label: "real estate firm",
    audience: "clients",
    audienceSingular: "client",
    conversion: "",
    unit: "",
    offerings: [],
    goals: [],
    sectionSkeleton: ["gallery", "feature_grid", "stats", "testimonial", "map_hours", "lead_form"],
    reach: [],
    hooks: [],
    proof: [],
  }),
  restaurant: P({
    key: "restaurant",
    label: "restaurant",
    audience: "guests",
    audienceSingular: "guest",
    conversion: "making a reservation or ordering",
    unit: "reservation",
    offerings: ["dine-in", "takeout", "private events", "catering"],
    goals: ["fill more tables", "bring back regulars", "grow reviews"],
    sectionSkeleton: ["gallery", "services_list", "schedule", "testimonial", "map_hours", "lead_form"],
    reach: ["\"restaurants near me\" and cuisine-specific local search", "Google Business Profile, maps and reservation platforms", "local food bloggers and micro-influencers", "nearby hotels, theatres and venues as referral partners", "markets, festivals and pop-ups"],
    hooks: ["a set menu on a quiet night", "a first-visit discount", "a chef's table or tasting event"],
    proof: ["food photography", "star rating and recent reviews", "press mentions", "a full dining room"],
  }),
  dispensary: P({
    key: "dispensary",
    label: "dispensary",
    audience: "members",
    audienceSingular: "member",
    conversion: "visiting the store",
    unit: "visit",
    offerings: ["flower", "edibles", "concentrates", "accessories"],
    goals: ["bring back regulars", "grow the loyalty list", "increase basket size"],
    sectionSkeleton: ["feature_grid", "gallery", "testimonial", "faq", "map_hours", "lead_form"],
    reach: ["local dispensary directories and map listings", "\"dispensary near me\" search", "budtender and product-brand partnerships", "community education events where permitted"],
    hooks: ["a first-visit offer", "a loyalty tier", "a new-drop announcement"],
    proof: ["lab-tested product information", "staff knowledge", "reviews", "a clean, compliant storefront"],
  }),
  fitness: P({
    key: "fitness",
    label: "gym & fitness studio",
    audience: "members",
    audienceSingular: "member",
    conversion: "starting a membership or booking a class",
    unit: "membership",
    offerings: ["classes", "personal training", "memberships", "day passes"],
    goals: ["grow memberships", "fill classes", "reduce churn"],
    sectionSkeleton: ["schedule", "pricing_tiers", "gallery", "testimonial", "map_hours", "lead_form"],
    reach: ["\"gym near me\" and class-type local search", "local running and cycling clubs and sports teams", "nearby offices for corporate memberships", "physios, nutritionists and sports shops as referral partners", "a free community class in a park or public space"],
    hooks: ["a free trial week", "a bring-a-friend pass", "a 6-week challenge"],
    proof: ["member transformation stories", "class timetable and trainer credentials", "photos of the floor in use", "reviews"],
  }),
  retail: P({
    key: "retail",
    label: "retail store",
    audience: "customers",
    audienceSingular: "customer",
    conversion: "visiting the store",
    unit: "visit",
    offerings: ["products", "in-store services"],
    goals: ["bring back regulars", "grow foot traffic", "grow reviews"],
    sectionSkeleton: ["gallery", "feature_grid", "testimonial", "map_hours", "lead_form"],
    reach: ["\"<product> shop <city>\" and map-pack search", "local markets, fairs and pop-ups", "neighbouring shops for cross-promotion", "local press and community groups", "a launch or late-night shopping event"],
    hooks: ["an opening or seasonal offer", "a loyalty card", "an in-store-only exclusive"],
    proof: ["product photography", "reviews", "stockist or brand credentials", "a busy shop floor"],
  }),
  generic: P({
    key: "generic",
    label: "business",
    audience: "customers",
    audienceSingular: "customer",
    conversion: "getting in touch",
    unit: "booking",
    offerings: [],
    goals: ["get more customers", "bring back past customers", "grow reviews"],
    sectionSkeleton: ["services_list", "feature_grid", "testimonial", "map_hours", "lead_form"],
    reach: ["local search for what they actually sell", "Google Business Profile and map listings", "complementary local businesses as referral partners", "community groups and local press", "an event or workshop where their people already gather"],
    hooks: ["a first-time offer", "a time-boxed promotion", "a free consultation or trial"],
    proof: ["reviews and ratings", "photos of real work", "testimonials", "clear pricing"],
  }),
};

type BizLike = { industry?: string | null; vertical?: string | null; name?: string | null } | null | undefined;

/** Resolve a vertical from the same signals the client uses. */
export function resolveVertical(biz: BizLike): VerticalProfile {
  /**
   * WHAT HE CHOSE COMES BEFORE WHAT THE NAME SOUNDS LIKE (Bug 271, the desk's decision 10-02).
   * An account set up as real estate and named "Sound Realty Group" or "Venue Commercial Real
   * Estate" resolved to music or venue from its name, and lost every real-estate tool. Now the
   * kind of business he typed (vertical) is read first, then the industry he picked, and the
   * name only when neither says anything.
   */
  const chosen = detect(String(biz?.vertical ?? "").toLowerCase());
  if (chosen) return chosen;
  const byIndustry: Partial<Record<string, VerticalProfile>> = {
    dental: PROFILES.dental, medical: PROFILES.medical, legal: PROFILES.legal,
    realestate: PROFILES.realestate, restaurant: PROFILES.restaurant, retail: PROFILES.retail,
  };
  const fromEnum = biz?.industry ? byIndustry[biz.industry] : undefined;
  if (fromEnum) return fromEnum;
  return detect(String(biz?.name ?? "").toLowerCase()) ?? PROFILES.generic;
}

/**
 * The trade a piece of text names, or null. Order matters and mirrors `industryProfile()` on
 * the client: coworking BEFORE music ("Sound Urrow Work"), venue before music, and
 * dispensary/fitness before the retail words they would otherwise fall into.
 */
function detect(hay: string): VerticalProfile | null {
  if (!hay.trim()) return null;
  const has = (re: RegExp) => re.test(hay); // owner-held: resolveVertical/detect trade words; removing could switch tools off for live accounts
  if (has(/cowork|co-work|shared (office|workspace)|flex(ible)? (office|workspace)|hot desk|desk space/)) return PROFILES.coworking;
  if (has(/venue|concert|live music|night ?club|event space|theatre|theater|amphitheat|ballroom/)) return PROFILES.venue;
  if (has(/music|sound|studio|record|instrument|guitar|drums|piano|violin|vinyl|\bband\b|\bdj\b|karaoke|rehears|audio/)) return PROFILES.music;
  if (has(/dispensary|cannabis|weed|marijuana|budtender|\bthc\b|\bcbd\b/)) return PROFILES.dispensary;
  if (has(/\bgym\b|fitness|crossfit|yoga|pilates|martial arts|climbing/)) return PROFILES.fitness;
  if (has(/dental|dentist|orthodon/)) return PROFILES.dental;
  if (has(/clinic|medical|doctor|physician|health|therapy|chiro/)) return PROFILES.medical;
  if (has(/\blaw\b|legal|attorney|solicitor/)) return PROFILES.legal;
  if (has(/real estate|realtor|realty|property|mortgage/)) return PROFILES.realestate;
  if (has(/restaurant|cafe|coffee|bistro|eatery|kitchen|grill|pizz/)) return PROFILES.restaurant;
  if (has(/retail|store|shop|boutique|salon|spa/)) return PROFILES.retail;
  return null;
}

/** Convenience: just the key. */
export function verticalKey(biz: BizLike): VerticalKey {
  return resolveVertical(biz).key;
}

/**
 * A compact vocabulary block to append to any LLM prompt so generated copy uses the
 * business's own language ("members"/"tours", not "customers"/"appointments").
 * Deliberately short, it rides along with the existing business context.
 */
export function buildVerticalContext(biz: BizLike): string {
  const v = resolveVertical(biz);
  const lines = [
    `Business type: ${v.label}.`,
    `Call the people it serves "${v.audience}" (singular "${v.audienceSingular}"), never generic "customers" unless that IS the word above.`,
  ];
  if (v.conversion && v.unit) lines.push(`The primary conversion is ${v.conversion}; the recurring unit is a ${v.unit}.`);
  if (v.offerings.length) {
    lines.push(`Typical offerings for this type: ${v.offerings.join(", ")}. Only mention ones the business context confirms, never invent specifics.`);
  }
  // The playbook. This is the part that stops a plan reading like every other plan:
  // where a business of THIS type finds people it doesn't already have, what makes
  // them act, and what actually convinces them.
  if (v.reach.length) {
    lines.push(
      `WHERE NEW ${v.audience.toUpperCase()} COME FROM for this type of business (they are NOT already on the owner's email list or following their page, reaching them is the hard part, so a real plan must name at least one of these):\n` +
      v.reach.map((r) => `  - ${r}`).join("\n")
    );
  }
  if (v.hooks.length) lines.push(`Hooks that make a ${v.audienceSingular} act NOW for this type: ${v.hooks.join("; ")}.`);
  if (v.proof.length) lines.push(`What actually convinces a ${v.audienceSingular} here: ${v.proof.join("; ")}.`);
  return lines.join("\n");
}
