import { z } from "zod";
import type { Customer } from "../drizzle/schema";

// ─── Customer segments ──────────────────────────────────────────────────────
// A segment is a set of AND-combined filters over the customer fields we already
// store. Resolved to real recipients at send time and used to tailor copy. Kept as
// a leaf module (no DB import) so it can be reused anywhere without an import cycle.

export const segmentCriteriaSchema = z.object({
  // customer.persona ∈ this set (new | regular | occasional | lapsed | lost)
  personas: z.array(z.string()).optional(),
  // customer.tags intersects ANY of these (e.g. genres/interests like "rock", "VIP")
  tags: z.array(z.string()).optional(),
  // totalVisits >= minVisits
  minVisits: z.number().int().min(0).optional(),
  // lastVisitDate within the last N days (active/engaged)
  visitedWithinDays: z.number().int().min(1).optional(),
  // lastVisitDate older than N days, or never visited (lapsed / win-back)
  notVisitedForDays: z.number().int().min(1).optional(),
  // LAPSED, ONE RULE (the test lane's night #26, 10-12; the desk): past his own lapse window (Settings) with at least
  // one visit, read from the dates; a persona he set by hand decides instead (personaOf).
  lapsed: z.boolean().optional(),
  // Never visited: no visit on file and no persona set by hand. Its own group, never "lapsed".
  neverVisited: z.boolean().optional(),
  // An explicit set of contacts, for an audience defined by what happened, not by who they
  // are: the people who did not open a specific campaign. AND-combined like the rest.
  customerIds: z.array(z.number().int().positive()).optional(),
});
export type SegmentCriteria = z.infer<typeof segmentCriteriaSchema>;

const PERSONA_LABEL: Record<string, string> = {
  new: "New", regular: "Regulars", occasional: "Occasional", lapsed: "Lapsed", lost: "Lost",
};

const daysSince = (d: unknown): number | null => {
  if (!d) return null;
  const t = new Date(d as string).getTime();
  if (Number.isNaN(t)) return null;
  return (Date.now() - t) / 86_400_000;
};

// Auto-classify a contact into a persona from their visit history, the SAME rule the
// rest of the app uses (retention list/stats). Segments must match on this, not on the
// raw `persona` column, which is almost never persisted (it's derived on read).
export function computePersona(c: {
  lastVisitDate?: Date | string | null; totalVisits?: number | null; createdAt?: Date | string | null;
}, lapseDays = DEFAULT_LAPSE_DAYS): string {
  // The dates' group, his own label left aside: the one rule (personaOf, night #26).
  return personaOf({ ...c, persona: null }, lapseDays);
}

/** His lapse window when none is passed: the Settings default (businesses.winbackLapseDays). */
export const DEFAULT_LAPSE_DAYS = 90;

/** Past his lapse window with at least one visit, from the dates alone. Pure. */
export function lapsedByDates(c: { lastVisitDate?: Date | string | null }, lapseDays = DEFAULT_LAPSE_DAYS): boolean {
  const last = daysSince(c.lastVisitDate);
  return last != null && last > lapseDays;
}

/**
 * WHICH GROUP A CUSTOMER IS IN, ONE RULE EVERYWHERE (the test lane's night #26, 10-12: the audience called someone who
 * never came "lapsed", the radar used his window, and the customer list counted a stored label). A persona he set by
 * hand decides. Else, from the dates: not seen in over 90 days is lost, as it always was; past his lapse window is
 * lapsed; no visit on file is new (added in the last 30 days) or never visited; otherwise regular (3 visits or more)
 * or occasional. Who counts as lapsed for an audience, the radar or a count is isLapsed. Pure.
 */
export function personaOf(c: {
  persona?: string | null; lastVisitDate?: Date | string | null; totalVisits?: number | null; createdAt?: Date | string | null;
}, lapseDays = DEFAULT_LAPSE_DAYS): string {
  if (c.persona) return c.persona;
  const last = daysSince(c.lastVisitDate);
  if (last != null && last > 90) return "lost";
  if (lapsedByDates(c, lapseDays)) return "lapsed";
  // Rule 4: a visit count not on file is never 0 and never counted as met.
  if (daysSince(c.lastVisitDate) != null) return c.totalVisits != null && c.totalVisits >= 3 ? "regular" : "occasional";
  const created = daysSince(c.createdAt);
  return (created == null || created <= 30) && c.totalVisits != null && c.totalVisits <= 1 ? "new" : "never visited";
}

/**
 * LAPSED, AS AN AUDIENCE, THE RADAR AND A COUNT READ IT (the desk on night #26): marked lapsed or lost by him; else past
 * his lapse window with a visit, from the dates (so the lost by the dates are lapsed too when past his window). Pure.
 */
export function isLapsed(c: { persona?: string | null; lastVisitDate?: Date | string | null }, lapseDays = DEFAULT_LAPSE_DAYS): boolean {
  return c.persona ? c.persona === "lapsed" || c.persona === "lost" : lapsedByDates(c, lapseDays);
}

/**
 * Where his own label and the dates disagree on lapsed, both said once ("you marked them regular; last visit 4 months
 * ago"); "" when they agree or he set none. Pure.
 */
export function labelAgainstDates(c: { persona?: string | null; lastVisitDate?: Date | string | null }, lapseDays = DEFAULT_LAPSE_DAYS): string {
  if (!c.persona) return "";
  const byDates = lapsedByDates(c, lapseDays);
  if (isLapsed(c, lapseDays) === byDates) return "";
  const last = daysSince(c.lastVisitDate);
  const ago = last == null ? "no visit on file" : last < 60 ? `last visit ${Math.round(last)} days ago` : `last visit ${Math.round(last / 30)} months ago`;
  return `you marked them ${c.persona}; ${ago}`;
}

/** Does one customer match every criterion in the segment? */
export function matchesSegment(c: Customer, crit: SegmentCriteria, lapseDays = DEFAULT_LAPSE_DAYS): boolean {
  if (crit.personas?.length) {
    // Fall back to the computed persona when the column isn't stored (the common case).
    const persona = c.persona ?? computePersona(c, lapseDays);
    // parse-only: a typed persona key in a typed list
    if (!crit.personas.includes(persona)) return false;
  }
  if (crit.tags?.length) {
    const tags = Array.isArray(c.tags) ? (c.tags as string[]).map((t) => String(t).toLowerCase()) : [];
    const want = crit.tags.map((t) => t.toLowerCase());
    // parse-only: exact stored tags in a typed list
    if (!want.some((t) => tags.includes(t))) return false;
  }
  if (typeof crit.minVisits === "number") {
    if (c.totalVisits == null || c.totalVisits < crit.minVisits) return false; // Rule 4: not on file is never met
  }
  if (typeof crit.visitedWithinDays === "number") {
    const d = daysSince(c.lastVisitDate);
    if (d === null || d > crit.visitedWithinDays) return false;
  }
  if (typeof crit.notVisitedForDays === "number") {
    const d = daysSince(c.lastVisitDate);
    if (d !== null && d <= crit.notVisitedForDays) return false; // visited recently → excluded
  }
  if (crit.customerIds?.length) {
    // parse-only: a customer id in a typed list of ids
    if (!crit.customerIds.includes(c.id)) return false;
  }
  if (crit.lapsed && !isLapsed(c, lapseDays)) return false;
  if (crit.neverVisited && personaOf(c, lapseDays) !== "never visited") return false;
  return true;
}

/** All customers in a business that match the segment. */
export function filterBySegment(customers: Customer[], crit: SegmentCriteria, /** His lapse window (Settings). */ lapseDays = DEFAULT_LAPSE_DAYS): Customer[] {
  return customers.filter((c) => matchesSegment(c, crit, lapseDays));
}

/** Email-reachable subset: matches + has an email + opted in. */
export function emailReachable(customers: Customer[]): Customer[] {
  return customers.filter((c) => c.email && c.optInEmail);
}

/** A short plain-English description, shown in the UI and fed to the copy LLM so the
 *  message is written for this audience (personalization). */
export function describeSegment(crit: SegmentCriteria): string {
  const parts: string[] = [];
  if (crit.personas?.length) parts.push(crit.personas.map((p) => PERSONA_LABEL[p] ?? p).join(" / ") + " customers");
  if (crit.tags?.length) parts.push(`tagged ${crit.tags.map((t) => `"${t}"`).join(" or ")}`);
  if (typeof crit.minVisits === "number") parts.push(`${crit.minVisits}+ visits`);
  if (typeof crit.visitedWithinDays === "number") parts.push(`visited in the last ${crit.visitedWithinDays} days`);
  if (typeof crit.notVisitedForDays === "number") parts.push(`not seen in ${crit.notVisitedForDays}+ days`);
  if (crit.lapsed) parts.push("not seen within your lapse window");
  if (crit.neverVisited) parts.push("never visited");
  return parts.length ? parts.join(", ") : "All customers";
}

/** A richer, interpretive brief for the copy LLM, turns raw criteria into WHO these
 *  people are and HOW to speak to them, so the generated email reads differently than
 *  it would to a general list. (The terse `describeSegment` is for UI; this is the steer.) */
export function describeAudienceForCopy(crit: SegmentCriteria): string {
  const steers: string[] = [];
  const personaSteer: Record<string, string> = {
    new: "brand-new customers, warmly welcome them and help them feel at home",
    regular: "loyal regulars who come in often, speak to them as valued, familiar faces",
    occasional: "occasional customers, gently nudge them to come in more often",
    lapsed: "customers who've drifted away, a warm win-back that acknowledges it's been a while",
    lost: "customers you haven't seen in a very long time, a heartfelt win-back",
  };
  if (crit.personas?.length) steers.push(crit.personas.map((p) => personaSteer[p] ?? `${p} customers`).join("; "));
  if (typeof crit.notVisitedForDays === "number") {
    const months = Math.round(crit.notVisitedForDays / 30);
    const span = months >= 2 ? `${months}+ months` : `${crit.notVisitedForDays}+ days`;
    steers.push(`people who haven't visited in ${span}. This is a WIN-BACK: acknowledge the gap warmly (never guilt them) and give one clear reason to come back now`);
  }
  if (crit.lapsed) steers.push("customers who have been before and have not been back for a while. This is a WIN-BACK: acknowledge the gap warmly (never guilt them) and give one clear reason to come back now");
  if (crit.neverVisited) steers.push("people who have never visited yet, an invitation to come in for the first time; do NOT imply they have been before");
  if (typeof crit.minVisits === "number" && crit.minVisits >= 3) {
    steers.push(`frequent, loyal customers (${crit.minVisits}+ visits), reward their loyalty and make them feel appreciated, not sold to; do NOT imply it's been a while since they visited`);
  }
  if (typeof crit.visitedWithinDays === "number") {
    steers.push(`customers who were just in (last ${crit.visitedWithinDays} days), build on that recent visit`);
  }
  // A TAG IS HIS LABEL FOR THE GROUP, NOT THEIR INTEREST (the bridge, 10-06): "past client" was
  // written to as an interest in past clients. Said to the writer as the fact it is.
  if (crit.tags?.length) steers.push(`the contacts the owner has tagged ${crit.tags.map((t) => `"${t}"`).join(" or ")}. A tag is the owner's own label for this group of people, not a topic they are interested in: write to them as that group, and never name the tag to them or treat it as their interest`);
  return steers.length ? steers.join(". ") : "your general customer base";
}
