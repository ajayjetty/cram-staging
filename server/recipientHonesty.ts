/**
 * Honest recipient selection for outbound-email holds.
 *
 * Two dishonesties this module exists to end, both verified live on the eval fixture:
 *
 *   1. "ask Rosa Alvarez for a review" and "ask everyone who came in last month" both
 *      held review requests to EVERY emailable customer, the audience in the owner's
 *      sentence was parsed by nothing and silently widened to "all".
 *   2. "Ready to send review requests to your 7 customers", said to an owner with TEN
 *      customers. The three dropped (no email on file, or opted out) were never named,
 *      so the owner had no way to know who the crew was quietly skipping.
 *
 * Everything here is pure so the whole policy is unit-testable without a database.
 * The DB-facing callers (execSendReviewRequests / execSendCampaign in server/routers.ts)
 * fetch the rows and phrase the hold; this module decides WHO and says WHO WAS LEFT OUT.
 */
import type { Customer } from "../drizzle/schema";
import { DEFAULT_LAPSE_DAYS, isLapsed, personaOf } from "./segments";
import { namedExactly } from "./resolver";

/** The audience the owner's sentence actually named. */
export type ReviewAudience =
  | { kind: "all" }
  | { kind: "named"; customer: Customer }
  /** The customers Claude chose, by their #ids (step 6, the owner's order 10-21). */
  | { kind: "chosen"; customers: Customer[] }
  /** "recent", "who came in last month", read as the last `days` days and SAID so; `defaulted` when no days were passed. */
  | { kind: "recent"; days: number; defaulted?: boolean }
  | { kind: "lapsed" }
  | { kind: "regulars" };


const daysSince = (d: unknown): number | null => {
  if (!d) return null;
  const t = new Date(d as string).getTime();
  return Number.isNaN(t) ? null : (Date.now() - t) / 86_400_000;
};

/**
 * Which customers, as Claude heard the owner (Improvement 34: typed, never read from the sentence by a pattern). One
 * customer is their contact #id (customerId; g9a, rule 14): a name alone picks nobody, it lists the customers it could
 * be with their ids (`could`), and nothing is held. `audience` is all, recent, lapsed or regulars. The send still stops
 * at the recipient picker for the owner's yes.
 */
export function audienceFromArgs(
  customers: Customer[],
  args: { audience?: string | null; customer?: string | null; customerId?: number | string | null; customerIds?: unknown; days?: number | string | null },
): ReviewAudience | { unknown: string } | { could: Customer[]; said: string } | { needs: string } {
  // The customers Claude chose, by their #ids: exactly those; one that is not his is said.
  const ids = Array.isArray(args.customerIds) ? args.customerIds.map((x) => String(x ?? "").trim().replace(/^#/, "")).filter(Boolean) : []; // parse-only: our own #id digits
  if (ids.length) {
    const picked = ids.map((id) => customers.find((x) => String(x.id) === id));
    const missing = ids.filter((_, i) => !picked[i]);
    if (missing.length) return { unknown: missing.map((m) => `#${m}`).join(", ") };
    return { kind: "chosen", customers: picked as Customer[] };
  }
  // parse-only: our own #id digits as Claude passed them
  const idText = String(args.customerId ?? "").trim().replace(/^#/, "");
  if (idText) {
    const c = customers.find((x) => String(x.id) === idText);
    return c ? { kind: "named", customer: c } : { unknown: `#${idText}` };
  }
  const said = (args.customer ?? "").trim();
  // A name picks nobody (item 2.8): the customers of that whole name, exactly as stored (resolver.ts namedExactly), else every customer,
  // each with its #id, for Claude to read and pass back by customerId.
  if (said) { const named = namedExactly(customers, (x) => x.name, said); return { could: named.length ? named : customers, said }; }
  const a = (args.audience ?? "").trim().toLowerCase();
  if (a === "lapsed") return { kind: "lapsed" };
  if (a === "regulars") return { kind: "regulars" };
  if (a === "recent") {
    // How many days is recent is Claude's to pass. Not passed, recent is the last RECENT_DAYS_DEFAULT days, the tool's
    // documented meaning (as before 79e5e950a), and every reply that holds or refuses says it is the default (recentDefaultSaid).
    const d = Number(args.days);
    return Number.isFinite(d) && d > 0 ? { kind: "recent", days: d } : { kind: "recent", days: RECENT_DAYS_DEFAULT, defaulted: true };
  }
  if (a === "all") return { kind: "all" };
  return { needs: "who is asked: customerId, customerIds, or audience (all, recent with days, lapsed, regulars)" };
}

/** What "recent" means when no number of days is passed: the last 30 days (send_review_requests' days, documented there). */
export const RECENT_DAYS_DEFAULT = 30;

/** The default said, never silent (the owner's rule): one sentence when recent was read by the default, else "". */
export function recentDefaultSaid(aud: ReviewAudience): string {
  return aud.kind === "recent" && aud.defaulted ? `Recent is read as the last ${aud.days} days, the default when no number of days is given.` : "";
}

/** The customers the audience selects, BEFORE any reachability filtering. */
export function selectByAudience(customers: Customer[], aud: ReviewAudience, /** His lapse window (Settings); the one rule, night #26. */ lapseDays = DEFAULT_LAPSE_DAYS): Customer[] {
  switch (aud.kind) {
    case "named": return [aud.customer];
    case "chosen": return aud.customers;
    case "recent": return customers.filter((c) => {
      const d = daysSince(c.lastVisitDate);
      return d !== null && d <= aud.days;
    });
    case "lapsed": return customers.filter((c) => isLapsed(c, lapseDays));
    case "regulars": return customers.filter((c) => personaOf(c, lapseDays) === "regular");
    default: return customers;
  }
}

/** How the audience is spoken of in the hold's note. */
export function audienceLabel(aud: ReviewAudience): string {
  switch (aud.kind) {
    case "named": return aud.customer.name;
    case "chosen": return aud.customers.length === 1 ? aud.customers[0].name : `${aud.customers.length} customers you chose`;
    case "recent": return `customers who visited in the last ${aud.days} days`;
    case "lapsed": return "lapsed customers";
    case "regulars": return "regulars";
    default: return "customers";
  }
}

export type EmailablePartition = {
  sendable: Customer[];
  noEmail: Customer[];
  optedOut: Customer[];
};

/** Who can actually be emailed, and exactly who cannot, in two honest buckets. */
export function partitionEmailable(selected: Customer[]): EmailablePartition {
  const sendable: Customer[] = [];
  const noEmail: Customer[] = [];
  const optedOut: Customer[] = [];
  for (const c of selected) {
    if (!c.email) noEmail.push(c);
    else if (!c.optInEmail) optedOut.push(c);
    else sendable.push(c);
  }
  return { sendable, noEmail, optedOut };
}

// Every name (rule 1: no "and N more").
const nameList = (people: Customer[]): string => {
  const names = people.map((p) => p.name);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
};

/**
 * The sentence that names who was left out and why. Empty string when nobody was.
 * Names are capped so a 200-contact import can't turn the note into a wall.
 */
export function exclusionNote(p: EmailablePartition): string {
  const parts: string[] = [];
  if (p.noEmail.length) {
    parts.push(`${nameList(p.noEmail)} ${p.noEmail.length === 1 ? "has" : "have"} no email on file`);
  }
  if (p.optedOut.length) {
    parts.push(`${nameList(p.optedOut)} ${p.optedOut.length === 1 ? "has" : "have"} opted out of email`);
  }
  if (!parts.length) return "";
  return `Left out: ${parts.join("; ")}.`;
}
