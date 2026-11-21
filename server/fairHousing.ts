/**
 * THE FAIR-HOUSING RULES, WRITTEN ONCE (the owner, 10-05: "The call that writes the copy is told the
 * fair-housing rules. Every outgoing piece still waits for my yes.").
 *
 * Every model call that writes copy a client or the public reads (listings, flyers, brochures,
 * client pages, microsites, websites, social posts, ads, emails and texts to customers, press
 * releases) carries this in its own system prompt. Nothing here reads the copy afterwards.
 */
export const FAIR_HOUSING_RULES = `FAIR HOUSING (applies to anything a client or the public reads):
- Describe the property and its features, never who should live, buy or rent there.
- Never state or imply a preference, limit or exclusion by race, color, religion, sex, national origin, disability or familial status, nor by state or local protected classes such as age, sexual orientation, gender identity or source of income (vouchers).
- No "perfect for families", "ideal for singles", "no kids", "adults only", "walking distance to church", or "exclusive" as code for a kind of person.
- State accessibility as features (step-free entry, elevator, grab bars), never as who may live there.`;
