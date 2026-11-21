/**
 * Letting the owner stop being asked, without letting the system off the leash.
 *
 * A standing permission promotes one band 3 action to band 1 for a NAMED scope. "Send
 * review requests to past customers." "Publish flyers for my own listings." It is the
 * mechanism that stops the product being a queue of prompts, and it is the only thing
 * that makes the approval gate survive contact with somebody busy.
 *
 * It is also the most dangerous thing in the system, so three rules hold it down.
 *
 * A grant is never global. There is no "stop asking me" and no setting that turns
 * approvals off, because a blanket yes is indistinguishable from no gate at all. Every
 * grant names what it covers and a test fails on one with an empty scope.
 *
 * A grant is ledgered. Everything that went out under it is listed with what it was and
 * who it reached, so the owner can audit a week later and revoke in one click. A
 * permission you cannot see the consequences of is one you cannot meaningfully give.
 *
 * A grant does not apply to the unusual. This is the important one. The owner consented
 * to the routine, and anomalyCheck below decides what counts as routine: a recipient
 * they have never contacted, a count above what they agreed, a figure out of range, a
 * confidentiality flag. Anything unusual escalates back to band 3 and asks. Without that
 * rule nobody should grant a standing permission, and with it the grant is safe, because
 * what they said yes to is the boring case and the boring case is what it covers.
 */
import type { TerminalApproval } from "./approvals";

export type GrantScope = {
  /** Who it may reach. */
  audience?: "past_customers" | "own_listings" | "named_segment" | "one_deal";
  segmentId?: number;
  dealId?: number;
  /** Above this many recipients it asks anyway, whatever else is true. */
  maxRecipients?: number;
};

export type StandingPermission = {
  id: number;
  businessId: number;
  action: TerminalApproval;
  scope: GrantScope;
  grantedBy: number;
  grantedAt: Date | string;
  expiresAt?: Date | string | null;
  revokedAt?: Date | string | null;
};

/** A scope that names nothing is a blanket yes wearing a scope's clothes. */
export function scopeIsNamed(scope: GrantScope | null | undefined): boolean {
  if (!scope) return false;
  return Boolean(
    scope.audience || scope.segmentId != null || scope.dealId != null || scope.maxRecipients != null
  );
}

export function grantIsLive(g: StandingPermission, nowMs: number): boolean {
  if (g.revokedAt) return false;
  if (g.expiresAt && new Date(g.expiresAt).getTime() <= nowMs) return false;
  return scopeIsNamed(g.scope);
}

// ── What makes a request unusual ────────────────────────────────────────────────

export type ActionFacts = {
  action: string;
  /** How many people this reaches. */
  recipientCount?: number;
  /** Recipients we have never sent to before. */
  firstTimeRecipients?: string[];
  /** The confidentiality gate's verdict on the content. */
  confidentialFlagged?: boolean;
  /** Compliance findings at block or warn. Notes do not count. */
  complianceFlags?: number;
  /** A money figure in the content, and the range seen on this deal before. */
  figure?: number;
  figureRange?: { min: number; max: number } | null;
  /** Parties named in the content who are not on the deal. */
  strangersNamed?: string[];
  /** The grant was edited and has not been used since. */
  grantEditedSinceLastUse?: boolean;
};

export type AnomalyResult = {
  /** Empty means routine, and a standing permission may cover it. */
  reasons: string[];
  routine: boolean;
};

/**
 * An order of magnitude, not a percentage.
 *
 * A rent that moved twenty percent is a negotiation. A rent ten times the range is a
 * typo or a units bug, and those are what this is for. A tight threshold would fire on
 * ordinary movement and the owner would learn to ignore it.
 */
const OUT_OF_RANGE = 10;

export function anomalyCheck(facts: ActionFacts, grant?: StandingPermission | null): AnomalyResult {
  const reasons: string[] = [];

  if (facts.confidentialFlagged) {
    reasons.push("this repeats something from a file that stays in his account unless he approves the send");
  }
  if ((facts.complianceFlags ?? 0) > 0) {
    const n = facts.complianceFlags!;
    reasons.push(`${n} compliance ${n === 1 ? "finding" : "findings"} on the wording`);
  }
  if (facts.firstTimeRecipients?.length) {
    const names = facts.firstTimeRecipients;
    reasons.push(
      names.length === 1
        ? `${names[0]} has not been contacted before`
        : `${names.length} recipients have not been contacted before`
    );
  }
  const cap = grant?.scope?.maxRecipients;
  if (cap != null && (facts.recipientCount ?? 0) > cap) {
    reasons.push(`${facts.recipientCount} recipients, above the ${cap} you agreed to`);
  }
  if (facts.figure != null && facts.figureRange) {
    const { min, max } = facts.figureRange;
    if (facts.figure > max * OUT_OF_RANGE || (min > 0 && facts.figure < min / OUT_OF_RANGE)) {
      reasons.push(`${facts.figure} is far outside anything seen on this deal before`);
    }
  }
  if (facts.strangersNamed?.length) {
    reasons.push(`names ${facts.strangersNamed.join(", ")}, who are not on this deal`);
  }
  if (facts.grantEditedSinceLastUse) {
    reasons.push("you changed this permission since it was last used");
  }

  return { reasons, routine: reasons.length === 0 };
}

export type Decision = {
  /** The band this actually runs in, after grants and anomalies. */
  band: 1 | 3;
  /** Why the owner is being asked, when they are. */
  because: string[];
  /** The grant that covered it, when one did. */
  coveredBy?: number;
};

/**
 * The one function every band 3 action calls.
 *
 * Two conditions, both required: a live grant whose scope names this, and nothing
 * unusual about the request. Either failing means the owner is asked, and they are told
 * which of the two it was, because "we asked anyway" without a reason reads as the
 * permission not working.
 */
export function decide(
  facts: ActionFacts,
  grants: StandingPermission[],
  nowMs: number
): Decision {
  const grant = grants.find(
    g => g.action === facts.action && grantIsLive(g, nowMs)
  );
  if (!grant) {
    return { band: 3, because: ["no standing permission covers this"] };
  }
  const anomaly = anomalyCheck(facts, grant);
  if (!anomaly.routine) {
    return { band: 3, because: anomaly.reasons, coveredBy: grant.id };
  }
  return { band: 1, because: [], coveredBy: grant.id };
}
