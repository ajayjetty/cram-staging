/**
 * The referral program, catalog row 108 ("give/get offer, tracked").
 *
 * WHAT WE ADOPTED, from what actually works for businesses:
 *
 *  1. **Two-sided and symmetrical.** "Your friend gets X, you get Y", the giver looks
 *     generous and the friend has a reason to walk in. A one-sided reward reads as the
 *     business paying its customers to sell, and converts worse.
 *  2. **One plain sentence a customer could repeat to a friend.** If the terms cannot be
 *     said in one sentence, the program is too complicated to spread. `programSentence`
 *     builds exactly that sentence and it is the only copy anywhere.
 *  3. **A personal code, not a shared coupon.** A code per customer is what makes the graph
 *     real: who referred whom, and therefore who gets the reward.
 *  4. **The terms are the OWNER'S.** A model inventing "20% off" would be inventing a
 *     promise to real customers. `create_referral_program` is owner-input: with no give/get
 *     stated, it asks instead of guessing.
 *
 * ⚠️ A referral is only ever recorded from a REAL arrival, someone landing on a hosted page
 * with a code, or being added as a contact carrying one. Nothing here rewards anybody
 * automatically: the reward is applied by the owner, and the card says which are owed.
 */

/** Unambiguous alphabet, no 0/O, 1/I/L, so a code read aloud over a counter survives. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A short code from the customer's own name plus randomness: "MARIA-K7Q2". Readable enough
 *  to say out loud, unique enough not to collide inside one business. */
export function makeReferralCode(name: string, taken: Set<string> = new Set(), rand: () => number = Math.random): string {
  // The FIRST name only. "MARIA-K7Q2" is what someone says across a counter; running the
  // whole name together ("MARIAG-…") is neither their name nor a word.
  const stem = (name || "").trim().split(/\s+/)[0]
    // parse-only: builds a referral code from letters only
    .toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8) || "FRIEND";
  for (let attempt = 0; attempt < 50; attempt++) {
    let tail = "";
    for (let i = 0; i < 4; i++) tail += ALPHABET[Math.floor(rand() * ALPHABET.length) % ALPHABET.length];
    const code = `${stem}-${tail}`;
    if (!taken.has(code)) return code;
  }
  return `${stem}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

export type ReferralTerms = { give: string; get: string; startedAt?: string };

/** Pure: the terms as one repeatable sentence, or null when the owner has not set them. */
export function programSentence(terms: unknown, bizName = "us"): string | null {
  const t = (terms && typeof terms === "object" ? terms : {}) as ReferralTerms;
  const give = (t.give ?? "").trim();
  const get = (t.get ?? "").trim();
  if (!give || !get) return null;
  const lower = (s: string) => (s[0] === s[0]?.toUpperCase() && s.slice(1) !== s.slice(1).toUpperCase() ? s[0].toLowerCase() + s.slice(1) : s);
  return `Send a friend to ${bizName} and they get ${lower(give)}. You get ${lower(get)}.`;
}

export type ReferralRow = {
  id: number; referrerCustomerId: number; code: string;
  refereeCustomerId?: number | null; refereeName?: string | null;
  status: string; // landed | joined | rewarded
  createdAt: Date | string; joinedAt?: Date | string | null; rewardedAt?: Date | string | null;
};

export type ReferralStats = {
  landed: number; joined: number; rewarded: number; owed: number;
  thisMonth: number; topReferrers: Array<{ customerId: number; name: string; joined: number }>;
};

/** Pure: the numbers the readout shows, from the rows themselves. */
export function referralStats(
  rows: ReferralRow[],
  nameById: Map<number, string>,
  now = Date.now(),
): ReferralStats {
  const monthStart = new Date(now); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const joinedBy = new Map<number, number>();
  let landed = 0, joined = 0, rewarded = 0, thisMonth = 0;
  for (const r of rows) {
    const created = new Date(r.createdAt).getTime();
    if (Number.isFinite(created) && created >= monthStart.getTime()) thisMonth++;
    if (r.status === "rewarded") { rewarded++; joined++; }
    else if (r.status === "joined") joined++;
    else landed++;
    if (r.status === "joined" || r.status === "rewarded") {
      joinedBy.set(r.referrerCustomerId, (joinedBy.get(r.referrerCustomerId) ?? 0) + 1);
    }
  }
  const topReferrers = Array.from(joinedBy.entries())
    .map(([customerId, n]) => ({ customerId, name: nameById.get(customerId) ?? "A customer", joined: n }))
    .sort((a, b) => b.joined - a.joined);
  return { landed, joined, rewarded, owed: joined - rewarded, thisMonth, topReferrers };
}
