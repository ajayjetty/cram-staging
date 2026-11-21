/**
 * Deciding which optional blocks belong in a document.
 *
 * Filling a blank is substitution: the rent goes where the rent goes. Deciding whether a
 * guarantor rider belongs in the document at all is something else entirely. It is a
 * judgement with money attached, and if it is wrong nobody notices until the clause is
 * needed and is not there.
 *
 * So it is a RULE over typed facts, evaluated in code, and never a model's opinion. A
 * model asked "should this lease include a guarantor rider" will answer confidently and
 * be right most of the time, and the times it is wrong are the times that matter.
 *
 * The rules are data and live in the trade's package (server/domains). This file knows
 * only that rules exist and how to evaluate one. Nothing here is real estate, and nothing
 * here should ever become real estate: the same machinery decides whether a hazardous
 * disposal notice belongs on a work authorisation, or a lien waiver on a pay application.
 *
 * Two things it always does, because a decision nobody can question is a decision nobody
 * will trust:
 *
 *   It says WHY each clause went in, in the words the rule was written in.
 *   It says which rules it could not evaluate, rather than treating a missing fact as a no.
 */
import type { ClauseCondition, ClauseRule } from "../../shared/capabilities";

export type Facts = Record<string, string | number | boolean | null | undefined>;

export type ClauseDecision = {
  /** Clause ids to include, in the order the rules were declared. */
  include: string[];
  /** Why each one went in, for the owner to read and argue with. */
  because: Array<{ clauseId: string; rule: string }>;
  /**
   * Rules that could not be decided because a fact was missing.
   *
   * Deliberately NOT treated as a no. "We do not know whether the tenant is a new entity"
   * is a different answer from "the tenant is not a new entity", and quietly turning the
   * first into the second is how a required rider goes missing.
   */
  undecided: Array<{ clauseId: string; rule: string; missing: string[] }>;
};

const present = (v: unknown): boolean =>
  v !== undefined && v !== null && String(v).trim() !== "";

const asNumber = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  // "$2,450" and "2450" are the same threshold. A rule about money should not care how
  // somebody typed it.
  const cleaned = String(v ?? "").replace(/[^0-9.-]/g, ""); // parse-only: the digits of a number
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

export type ConditionResult = { verdict: boolean | "unknown"; missing?: string };

/**
 * One condition against the facts.
 *
 * "unknown" is a real answer and the most important one here. A rule that needs the
 * tenant's age and has not been told it has not been satisfied and has not been failed;
 * it has not been decided, and the owner is the one who should decide it.
 */
export function evaluateCondition(cond: ClauseCondition, facts: Facts): ConditionResult {
  const raw = facts[cond.field];

  // Existence questions are always answerable: absence IS the answer.
  if (cond.op === "exists") return { verdict: present(raw) };
  if (cond.op === "missing") return { verdict: !present(raw) };

  if (!present(raw)) return { verdict: "unknown", missing: cond.field };

  const value = raw as string | number | boolean;

  switch (cond.op) {
    case "equals":
      // resolver-ok: a form clause's condition on a value, the form's own logic, not a record
      return { verdict: String(value).trim().toLowerCase() === String(cond.value ?? "").trim().toLowerCase() };
    case "notEquals":
      // resolver-ok: a form clause's condition on a value, the form's own logic, not a record
      return { verdict: String(value).trim().toLowerCase() !== String(cond.value ?? "").trim().toLowerCase() };
    // "contains" is not evaluated: a fact's words are never searched to decide a clause (the owner's rule 14).
    // A stored rule that still says it is undecided, and the owner decides it.
    case "greaterThan":
    case "lessThan": {
      const left = asNumber(value);
      const right = asNumber(cond.value);
      // A comparison against something that is not a number is not false, it is
      // undecidable, and saying false would silently drop the clause.
      if (left === null || right === null) return { verdict: "unknown", missing: cond.field };
      return { verdict: cond.op === "greaterThan" ? left > right : left < right };
    }
    default:
      return { verdict: "unknown", missing: cond.field };
  }
}

/**
 * Which clauses belong.
 *
 * A rule with no conditions always applies, which is how a trade expresses "this block is
 * standard". Every condition must hold: rules are read as "include when ALL of these are
 * true", because that is how a person writes one down and surprising them is worse than
 * being less expressive.
 */
export function decideClauses(rules: ClauseRule[], facts: Facts): ClauseDecision {
  const include: string[] = [];
  const because: ClauseDecision["because"] = [];
  const undecided: ClauseDecision["undecided"] = [];

  for (const rule of rules) {
    if (!rule.when?.length) {
      include.push(rule.clauseId);
      because.push({ clauseId: rule.clauseId, rule: rule.describedAs });
      continue;
    }

    const results = rule.when.map((c) => evaluateCondition(c, facts));
    const missing = results.filter((r) => r.verdict === "unknown").map((r) => r.missing!).filter(Boolean);
    const anyFalse = results.some((r) => r.verdict === false);

    // A definite no wins over a missing fact: if one condition is plainly false the rule
    // does not apply, and asking the owner about the others would be noise.
    if (anyFalse) continue;
    if (missing.length) {
      undecided.push({ clauseId: rule.clauseId, rule: rule.describedAs, missing: Array.from(new Set(missing)) });
      continue;
    }

    include.push(rule.clauseId);
    because.push({ clauseId: rule.clauseId, rule: rule.describedAs });
  }

  return { include, because, undecided };
}

