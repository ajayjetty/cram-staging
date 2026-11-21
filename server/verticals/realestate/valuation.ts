/**
 * Valuation arithmetic for a Broker Opinion of Value.
 *
 * EVERY NUMBER HERE IS COMPUTED IN CODE. The model never produces a figure in a
 * BOV, it writes the reasoning around figures it is handed. A hallucinated value
 * on a document a broker hands an owner to win a listing would end the relationship
 * and possibly his licence, which is a different order of risk from a clumsy sentence.
 *
 * Assumptions (vacancy, management, reserves) are EXPLICIT INPUTS with conservative
 * defaults, and the document prints them. A BOV that hides its assumptions is not a
 * BOV, it is a guess with a letterhead.
 */

export type Assumptions = {
  /** Vacancy and credit loss, percent of gross scheduled income. */
  vacancyPct: number;
  /** Management fee, percent of effective gross income. */
  managementPct: number;
  /** Replacement reserves, dollars per building SF per year. */
  reservesPerSf: number;
};

/** What a broker would use absent better information, and says so in the document. */
export const DEFAULT_ASSUMPTIONS: Assumptions = {
  vacancyPct: 5,
  managementPct: 3,
  reservesPerSf: 0.25,
};

export type IncomeInputs = {
  /** Annual gross scheduled rent at in-place or market rents. */
  grossScheduledIncome: number | null;
  /** Expense recoveries / CAM reimbursements, annual. */
  expenseRecoveries?: number | null;
  otherIncome?: number | null;
  /** Annual operating expenses BEFORE management and reserves. */
  operatingExpenses?: number | null;
  buildingSf?: number | null;
};

export type IncomeApproach = {
  grossScheduledIncome: number;
  vacancyLoss: number;
  effectiveGrossIncome: number;
  operatingExpenses: number | null;
  managementFee: number;
  reserves: number;
  netOperatingIncome: number | null;
  /** Value at each cap rate in the range, low cap → high value. */
  valueAtCap: Array<{ capRatePct: number; value: number }>;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const r0 = (n: number) => Math.round(n);

/**
 * Direct capitalisation, stepped out the way a broker shows it:
 *   GSI − vacancy + recoveries + other = EGI
 *   EGI − opex − management − reserves = NOI
 *   NOI ÷ cap rate = value
 * Returns null NOI when operating expenses were not supplied, because an NOI
 * invented from a guessed expense ratio is the single most dangerous number here.
 */
export function incomeApproach(
  inputs: IncomeInputs,
  capRates: number[],
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): IncomeApproach | null {
  const gsi = numOrNull(inputs.grossScheduledIncome);
  if (gsi === null || gsi <= 0) return null;

  const vacancyLoss = r0(gsi * (assumptions.vacancyPct / 100));
  const egi = r0(gsi - vacancyLoss + (numOrNull(inputs.expenseRecoveries) ?? 0) + (numOrNull(inputs.otherIncome) ?? 0));

  const opex = numOrNull(inputs.operatingExpenses);
  const managementFee = r0(egi * (assumptions.managementPct / 100));
  const sf = numOrNull(inputs.buildingSf);
  const reserves = sf ? r0(sf * assumptions.reservesPerSf) : 0;

  const noi = opex === null ? null : r0(egi - opex - managementFee - reserves);

  const valueAtCap = noi === null || noi <= 0
    ? []
    : capRates
        .filter((c) => Number.isFinite(c) && c > 0)
        .map((capRatePct) => ({ capRatePct: r2(capRatePct), value: r0((noi / capRatePct) * 100) }))
        .sort((a, b) => a.capRatePct - b.capRatePct);

  return {
    grossScheduledIncome: gsi,
    vacancyLoss,
    effectiveGrossIncome: egi,
    operatingExpenses: opex,
    managementFee,
    reserves,
    netOperatingIncome: noi,
    valueAtCap,
  };
}

// ─── Sales comparison ───────────────────────────────────────────────────────────

export type Comp = {
  address: string;
  saleDate?: string | null;
  salePrice?: number | null;
  buildingSf?: number | null;
  capRatePct?: number | null;
  /** Net percentage adjustment the broker applied, positive or negative. */
  adjustmentPct?: number | null;
  adjustmentNote?: string | null;
};

export type CompRow = Comp & {
  pricePerSf: number | null;
  adjustedPricePerSf: number | null;
};

export type SalesApproach = {
  comps: CompRow[];
  /** Adjusted $/SF across usable comps. */
  lowPerSf: number | null;
  highPerSf: number | null;
  medianPerSf: number | null;
  /** Subject value implied by the adjusted range, when subject SF is known. */
  impliedLow: number | null;
  impliedHigh: number | null;
  /** Average of the usable comps' cap rates, the market evidence for the cap. */
  indicatedCapRatePct: number | null;
};

export function salesApproach(comps: Comp[], subjectSf: number | null): SalesApproach {
  const rows: CompRow[] = (comps ?? [])
    .filter((c) => c?.address?.trim())
    .map((c) => {
      const price = numOrNull(c.salePrice);
      const sf = numOrNull(c.buildingSf);
      const perSf = price && sf ? r2(price / sf) : null;
      const adj = numOrNull(c.adjustmentPct) ?? 0;
      return {
        ...c,
        pricePerSf: perSf,
        adjustedPricePerSf: perSf === null ? null : r2(perSf * (1 + adj / 100)),
      };
    });

  const perSfValues = rows
    .map((r) => r.adjustedPricePerSf)
    .filter((v): v is number => v !== null && v > 0)
    .sort((a, b) => a - b);

  const caps = rows
    .map((r) => numOrNull(r.capRatePct))
    .filter((v): v is number => v !== null && v > 0);

  const median = perSfValues.length
    ? perSfValues.length % 2
      ? perSfValues[(perSfValues.length - 1) / 2]
      : r2((perSfValues[perSfValues.length / 2 - 1] + perSfValues[perSfValues.length / 2]) / 2)
    : null;

  const low = perSfValues.length ? perSfValues[0] : null;
  const high = perSfValues.length ? perSfValues[perSfValues.length - 1] : null;
  const sf = numOrNull(subjectSf);

  return {
    comps: rows,
    lowPerSf: low,
    highPerSf: high,
    medianPerSf: median,
    impliedLow: low !== null && sf ? r0(low * sf) : null,
    impliedHigh: high !== null && sf ? r0(high * sf) : null,
    indicatedCapRatePct: caps.length ? r2(caps.reduce((a, b) => a + b, 0) / caps.length) : null,
  };
}

// ─── Reconciliation: the value range ────────────────────────────────────────────

export type ValueRange = {
  low: number;
  high: number;
  /** Midpoint, which is what an owner will quote back at you. */
  midpoint: number;
  /** Which approaches actually contributed. Named, never implied. */
  basis: string[];
};

/**
 * A range, not a point. Brokers give ranges because a point estimate invites an
 * argument it cannot win, and because the honest precision of this exercise is
 * roughly plus or minus five percent, not to the dollar.
 */
export function reconcile(
  income: IncomeApproach | null,
  sales: SalesApproach | null,
): ValueRange | null {
  const candidates: number[] = [];
  const basis: string[] = [];

  if (income?.valueAtCap.length) {
    for (const v of income.valueAtCap) candidates.push(v.value);
    basis.push("income capitalisation");
  }
  if (sales?.impliedLow && sales?.impliedHigh) {
    candidates.push(sales.impliedLow, sales.impliedHigh);
    basis.push("sales comparison");
  }
  if (candidates.length === 0) return null;

  const low = Math.min(...candidates);
  const high = Math.max(...candidates);
  // A single approach with a single data point still needs a range: a point estimate
  // dressed as a range is worse than admitting the band. ±5% is the convention.
  const spread = high === low ? Math.round(low * 0.05) : 0;
  const lo = roundTo(low - spread, low);
  const hi = roundTo(high + spread, high);
  return { low: lo, high: hi, midpoint: roundTo((lo + hi) / 2, (lo + hi) / 2), basis };
}

/** Round to a sensible presentation figure: nearest 25k under 10m, else 100k. */
function roundTo(value: number, scale: number): number {
  const step = scale >= 10_000_000 ? 100_000 : scale >= 1_000_000 ? 25_000 : 5_000;
  return Math.round(value / step) * step;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  // parse-only: number and money formatting
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export { numOrNull, r0, r2 };
