/**
 * EACH ACCOUNT'S OWN REPAIR APPROVAL LIMIT (New feature 50, the part that was not built; plan:
 * Next Phase - Planning Phase/PLAN-new-feature-50-repair-limit-per-account.md).
 *
 * A vendor's quote over the limit waits for the manager's yes. The limit was one figure for
 * every account (the server's REPAIR_APPROVAL_USD). Now an account may have its own, set in
 * words (the repair limit's op set, entities/repairOps.ts) or in Settings; until it sets one, the server's standard applies when the
 * server sets one. NO NUMBER IN CODE (#3675, 10-14): with neither, no limit is set (null) and
 * every quote waits for his yes.
 *
 * Kept on the business's own row, typed (businesses.repairApprovalOver, with when and how it was
 * last changed), written and read through its store (G3.3: entities/repair.ts REPAIR_LIMIT), each change on the
 * record of changes, so a limit moved by mistake is undone like any other change.
 *
 * THE LIMIT IS WHAT STANDS BETWEEN A QUOTE AND AN APPROVAL NOBODY GAVE, so the model must not
 * be able to move it by accident (an independent read, 10-01, found three ways it could):
 *   - a figure becomes his limit only through its own op (set), never beside a quote or a cost;
 *   - going back to the standard is its own op (standard);
 *   - for ten minutes after the limit is changed IN WORDS, no quote is approved by it: it waits
 *     for his yes. So a limit moved in the same turn as a quote can never approve that quote.
 * Moving the limit judges only what is recorded from then on.
 */

export const MAX_LIMIT = 1_000_000;
/** After a change in words, quotes wait for his yes for this long. */
export const FRESH_MS = 10 * 60_000;

type Kept = { amount: number | null; changedAt: Date | null; by: string | null };

/** The limit as kept, read through its store; null when the account is not on file. Throws when it cannot be read. */
async function readKept(businessId: number): Promise<Kept | null> {
  const { REPAIR_LIMIT_STORE } = await import("./entities");
  const p = await REPAIR_LIMIT_STORE.get(businessId, businessId);
  if (!p) return null;
  const at = p.facts.limitChangedAt;
  return { amount: (p.facts.limit as number | null) ?? null, changedAt: typeof at === "string" ? new Date(at) : null, by: (p.facts.limitBy as string | null) ?? null };
}

const amountOf = (k: Kept | null): number | null => {
  const n = k?.amount;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= MAX_LIMIT ? n : null;
};

/** The account's own limit, or null when it has set none. */
export async function readRepairLimit(businessId: number): Promise<number | null> {
  return amountOf(await readKept(businessId));
}

/** Set the account's own limit; null goes back to the standard. `by` says whether he typed it in Settings or said it. */
export async function saveRepairLimit(businessId: number, amount: number | null, by: "said" | "settings" = "settings", now = new Date(), said?: string): Promise<void> {
  const { REPAIR_LIMIT_STORE } = await import("./entities");
  // Through its store: checked, scoped to the account's own row, its change logged in one transaction. A refusal is thrown.
  const w = await REPAIR_LIMIT_STORE.update(businessId, businessId, { limit: amount, limitChangedAt: now.toISOString(), limitBy: by }, { op: "repair_limit", said });
  if (!w.ok) throw new Error(w.refused);
}

export type LimitNow = {
  /** Null: no limit is set (none of his own, none on the server), so every quote waits for his yes. */
  limit: number | null;
  own: boolean;
  /** It was changed in words within the last ten minutes: no quote is approved by it yet. */
  fresh: boolean;
  /** The record could not be read: nothing is approved on a guess, the quote waits. */
  unknown: boolean;
};

/** The limit a quote is judged by: the account's own when it has one, else the standard. Never throws. */
export async function approvalLimitFor(businessId: number, standard: number | null, now = Date.now()): Promise<LimitNow> {
  let kept: Kept | null;
  try { kept = await readKept(businessId); }
  catch { return { limit: standard, own: false, fresh: false, unknown: true }; }
  const own = amountOf(kept);
  const at = kept?.changedAt ? kept.changedAt.getTime() : NaN;
  const fresh = kept?.by === "said" && Number.isFinite(at) && now - at < FRESH_MS;
  return { limit: own ?? standard, own: own != null, fresh, unknown: false };
}
