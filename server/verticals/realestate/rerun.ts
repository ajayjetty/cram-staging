/**
 * "Re-run it at 7 percent vacancy and $2.10 rents", the OM under the buyer's numbers.
 *
 * The memorandum states the seller's assumptions. The buyer's broker wants the same
 * building under their own: a realistic vacancy, the rent they believe the market pays,
 * the cap they would actually buy at. This recomputes the memorandum's figures under
 * assumptions the OWNER STATED and nothing else.
 *
 * Each assumption is typed by Claude as a kind and a number (the audit, 10-05); one of no known
 * kind or out of range is dropped and named rather than used. An assumption whose base
 * figure the memorandum never states is refused by naming the missing figure, "I cannot
 * apply 7% vacancy because the memorandum never states its gross income" is the honest
 * answer, and inventing a gross income to apply it to is the failure this file exists
 * to prevent.
 */
import { fmtInt } from "./offeringMemorandum";
import type { OmClaims } from "./omRead";
import { recomputeOm } from "./omRead";
import { r0, r2 } from "./valuation";
import { numberArg } from "./typedArgs";

export type Assumption =
  | { kind: "vacancyPct"; value: number; figure: string }
  | { kind: "rentPerSf"; value: number; figure: string }
  | { kind: "capPct"; value: number; figure: string }
  | { kind: "price"; value: number; figure: string };

export type ParsedAssumptions = {
  assumptions: Assumption[];
  /** Assumptions of no known kind or out of range, dropped and named rather than used. */
  dropped: string[];
};

/**
 * THE ASSUMPTIONS AS CLAUDE PASSES THEM (the owner, 10-05: no pattern code reads his words): each a
 * kind and a number, read by Claude from what he said ("7 percent vacancy" is {kind: vacancyPct,
 * value: 7}). Code checks only the kind and that the value is a number in its range. Pure.
 */
export function assumptionsArg(v: unknown): ParsedAssumptions {
  const assumptions: Assumption[] = [];
  const dropped: string[] = [];
  for (const raw of Array.isArray(v) ? v : []) {
    const a = raw as { kind?: unknown; value?: unknown } | null;
    const kind = String(a?.kind ?? "");
    const value = numberArg(a?.value) ?? NaN;
    const ok = Number.isFinite(value) && value > 0
      && (kind === "vacancyPct" ? value < 100 : kind === "capPct" ? value < 20 : kind === "rentPerSf" ? value < 100 : kind === "price");
    if (ok) assumptions.push({ kind: kind as Assumption["kind"], value, figure: String(value) });
    else dropped.push(`${kind || "an assumption"} (${String(a?.value ?? "")})`);
  }
  return { assumptions, dropped };
}

function label(a: Assumption): string {
  switch (a.kind) {
    case "vacancyPct": return `${a.value}% vacancy`;
    case "rentPerSf": return `$${a.value.toFixed(2)} rents`;
    case "capPct": return `a ${a.value} cap`;
    case "price": return `a price of $${fmtInt(a.value)}`;
  }
}

// ─── The re-run itself ──────────────────────────────────────────────────────────

export type RerunLine = {
  label: string;
  original: string;
  rerun: string;
  /** Which owner assumption moved this line, in the owner's terms. */
  drivenBy: string;
};

export type Rerun = {
  lines: RerunLine[];
  /** Assumptions that could not be applied, each naming the figure the OM lacks. */
  refusals: string[];
  /** The readings we made and said out loud, e.g. a rent read as monthly per foot. */
  readings: string[];
};

const money = (n: number) => `$${fmtInt(n)}`;

/**
 * Apply the owner's assumptions to the memorandum's own figures.
 *
 * Order matters and is fixed: a rent assumption rebuilds gross income, vacancy then
 * discounts whatever gross is current, NOI follows from the stated expenses, and a cap
 * or price assumption values whatever NOI is current. Each output line names the
 * assumption that drove it, so "which change did what" needs no untangling.
 */
export function rerunOm(claims: OmClaims, assumptions: Assumption[]): Rerun {
  const computed = recomputeOm(claims);
  const lines: RerunLine[] = [];
  const refusals: string[] = [];
  const readings: string[] = [];

  const sf = claims.buildingSf?.value ?? null;
  const statedGross = claims.grossIncome?.value ?? null;
  const opex = claims.operatingExpenses?.value ?? null;
  const statedNoi = claims.noi?.value ?? computed.noiFromIncome;

  let gross = statedGross;
  let noi = statedNoi;
  let incomeMoved = false;
  const incomeDrivers: string[] = [];

  const rent = assumptions.find(a => a.kind === "rentPerSf");
  if (rent) {
    if (sf === null) {
      refusals.push(`I cannot apply ${label(rent)}: the memorandum never states the building's square footage, so there is nothing to multiply the rent by.`);
    } else {
      // A rate under $10 in this trade is monthly per foot. The reading is SAID, so a
      // broker quoting annual industrial rents can catch it in one glance.
      const monthly = rent.value < 10;
      const newGross = monthly ? r0(sf * rent.value * 12) : r0(sf * rent.value);
      readings.push(`Read $${rent.value.toFixed(2)} as ${monthly ? "monthly" : "annual"} rent per square foot: ${fmtInt(sf)} SF × $${rent.value.toFixed(2)}${monthly ? " × 12" : ""} = ${money(newGross)} gross.`);
      lines.push({
        label: "Gross income",
        original: statedGross !== null ? money(statedGross) : "not stated",
        rerun: money(newGross),
        drivenBy: label(rent),
      });
      gross = newGross;
      incomeMoved = true;
      incomeDrivers.push(label(rent));
    }
  }

  const vac = assumptions.find(a => a.kind === "vacancyPct");
  let effectiveGross = gross;
  if (vac) {
    if (gross === null) {
      refusals.push(`I cannot apply ${label(vac)}: the memorandum never states its gross income, so there is nothing to take the vacancy out of.`);
    } else {
      // Kept whole through the sums and rounded only where it is said (the desk, 10-13, #3561: rounding here first put
      // the value at $5,048,415 where the figures give $5,048,418).
      // The credit loss it states stays taken off; only the vacancy is his.
      const credit = claims.creditLossPct?.value ?? 0;
      effectiveGross = gross * (1 - vac.value / 100 - credit / 100);
      // THE MEMORANDUM'S OWN EFFECTIVE GROSS, AFTER ITS OWN VACANCY (the test lane on e6c1d91d, 10-13: "Effective gross
      // income: $392,640 → $365,155" put the stated gross where the effective gross at its 5% is $373,008).
      const statedOff = (claims.vacancyPct?.value ?? 0) + credit;
      const originalEffective = statedGross !== null
        ? `${money(statedGross * (1 - statedOff / 100))}${claims.vacancyPct ? ` (after its ${claims.vacancyPct.value}% vacancy)` : " (no vacancy stated)"}`
        : "not stated";
      lines.push({
        label: "Effective gross income",
        original: originalEffective,
        rerun: money(effectiveGross),
        drivenBy: label(vac),
      });
      incomeMoved = true;
      incomeDrivers.push(label(vac));
    }
  }

  if (incomeMoved && effectiveGross !== null) {
    if (opex === null) {
      refusals.push(`I cannot carry that through to NOI: the memorandum never states its operating expenses.`);
    } else {
      const newNoi = effectiveGross - opex;
      lines.push({
        label: "Net operating income",
        original: statedNoi !== null ? money(statedNoi) : "not stated",
        rerun: money(newNoi),
        drivenBy: incomeDrivers.join(" and "),
      });
      noi = newNoi;
    }
  }

  const cap = assumptions.find(a => a.kind === "capPct");
  if (cap) {
    if (noi === null) {
      refusals.push(`I cannot value it at ${label(cap)}: the memorandum states no NOI and no income and expenses to compute one from.`);
    } else {
      const value = r0((noi / cap.value) * 100);
      lines.push({
        label: `Value at a ${cap.value} cap`,
        original: claims.askingPrice ? `${money(claims.askingPrice.value)} asked` : "no asking price stated",
        rerun: money(value),
        drivenBy: incomeMoved ? `${label(cap)} on the re-run NOI` : label(cap),
      });
    }
  }

  const price = assumptions.find(a => a.kind === "price");
  if (price) {
    if (noi === null) {
      refusals.push(`I cannot compute the cap at ${label(price)}: the memorandum states no NOI and no income and expenses to compute one from.`);
    } else {
      const capAt = r2((noi / price.value) * 100);
      lines.push({
        label: `Cap rate at ${money(price.value)}`,
        original: claims.capRatePct ? `${claims.capRatePct.value}% claimed at the ask` : "no cap claimed",
        rerun: `${capAt}%`,
        drivenBy: incomeMoved ? `${label(price)} on the re-run NOI` : label(price),
      });
    }
  }

  return { lines, refusals, readings };
}
