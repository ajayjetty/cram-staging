/**
 * Triple-net reconciliation: the arithmetic, and where its inputs come from.
 *
 * THE WORKFLOW, in the design partner's own words on a recorded call. Taxes, insurance
 * and utilities are charged to the tenants on ESTIMATES. The monthly report is compared
 * against the bills as they arrive. At year end "you either are paying back the tenants
 * or the tenants owe you, it's all estimated and based on usage", and the actual figure
 * becomes next year's estimate: "this was actually cheaper and you didn't use that much,
 * then you can use that new number". His own example was a flat utility estimate around
 * $200 a month that sometimes over- and sometimes under-collected.
 *
 * That is four numbers per category and one subtraction, and it is done in a spreadsheet
 * once a year for every tenant in every building. It is also the piece where a wrong
 * number is a refund cheque or an invoice to somebody's tenant, so:
 *
 *   EVERY FIGURE ON THE PAGE IS COMPUTED HERE. Nothing is written by a model, nothing is
 *   interpolated, nothing is filled in from a typical year. The same rule the BOV and the
 *   landlord report already hold themselves to, for the same reason.
 *
 *   MISSING IS NAMED, NEVER FILLED. A category with an estimate and no actual bill is
 *   left OUT of the totals and said out loud. "We have no utility bill" and "the utility
 *   bill was zero" are different claims and only one of them is ours to make.
 *
 *   ROUNDING IS DONE ONCE, WHERE IT IS SHOWN. A tenant's collected and incurred are each
 *   rounded to the cent and the difference is computed FROM those rounded figures, so the
 *   three numbers the owner reads actually subtract to each other. A reconciliation whose
 *   own arithmetic does not add up in front of the person holding the bill is worthless.
 *
 * WHERE THE INPUTS LIVE. The nnnEntries table (g5-rent, 10-16): each estimate, actual bill, tenant's share and what a
 * tenant paid is one typed row, as Claude passed it (nnnWork.ts writes and reads them). Before that they were sentences
 * in the notes table read back by pattern; those sentences stay where they are and are read by nothing.
 *
 * Uploaded bills are deliberately NOT parsed into actuals today. A PDF utility bill read
 * by a model is a figure nobody computed, which is the one thing this file refuses; when
 * the owner states the year's actual in chat, Claude passes it as a typed charge.
 */

/** The three he named first; said first, in this order. Any other expense he names is kept too (below). */
export const NNN_CATEGORIES = ["taxes", "insurance", "utilities"] as const;
/**
 * AN EXPENSE OF ANY KIND HE NAMES (the realtor's account, 10-12, #3523: his common area maintenance ($30,000) and
 * landscaping ($6,000) for 1200 Broadway were not saved, the records took three kinds only). A category is his name for
 * the expense, as Claude typed it, kept in lower case; no list decides which are allowed.
 */
export type NnnCategory = string;

/** The key already in a figure set for this category, case aside ("cam" and "CAM" are one expense), else the category. Pure. */
export const sameCategoryIn = (set: Partial<Record<string, unknown>>, c: string): string =>
  Object.keys(set).find((k) => k.toLowerCase() === c.toLowerCase()) ?? c;

/** The categories in one figure set, the three first in their order, then the rest as recorded. Pure. */
export const categoriesIn = (...sets: Array<Partial<Record<string, unknown>>>): string[] => {
  const all = Array.from(new Set(sets.flatMap((x) => Object.keys(x))));
  const known = (c: string) => (NNN_CATEGORIES as readonly string[]).includes(c.toLowerCase()); // parse-only: a typed category enum
  return [...NNN_CATEGORIES.flatMap((k) => all.filter((c) => c.toLowerCase() === k)), ...all.filter((c) => !known(c))];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "$450" when it is whole, "$229.17" when it is not. Never a rounded-away cent. */
export function fmtUsd(n: number): string {
  const r = round2(n);
  const whole = Number.isInteger(r);
  return `$${r.toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

// ── The recorded facts ──────────────────────────────────────────────────────────

/** One recorded figure and the words that make it traceable. */
export type Sourced = { amount: number; source: string };

export type NnnInput = {
  propertyLabel: string;
  /** The owner's own word for the period, "2026". Never computed. */
  periodLabel: string;
  /** How many months were charged. 12 unless the owner said otherwise. */
  months: number;
  estimatedMonthly: Partial<Record<NnnCategory, Sourced>>;
  actualAnnual: Partial<Record<NnnCategory, Sourced>>;
  tenants: Array<{ label: string; unit: string | null; sharePct: number; source: string }>;
  /**
   * WHAT EACH TENANT PAID FOR THE YEAR, as one total (#3523: "$27,000 / $42,000 / $30,000"). When any is on file the year is
   * reconciled per tenant: their share of ALL the year's actual bills, minus what they paid. Matched to a share by its
   * unit, else by its name.
   */
  paid?: Array<{ unit: string | null; label: string | null; amount: number; source: string }>;
};

/** One tenant's key, to match what they paid to their share: the unit, else the name. Pure. */
// A unit kept as written ("Tenant A") and one kept squashed before 10-16 ("TENANTA") are one key.
export const tenantKey = (t: { unit: string | null; label: string | null }): string => (t.unit ? `unit:${t.unit.replace(/\s+/g, "").toUpperCase()}` : `name:${String(t.label ?? "").trim().toLowerCase()}`); // parse-only: a unit label's key form

export type CategoryLine = {
  category: NnnCategory;
  estimatedMonthly: number | null;
  estimatedAnnual: number | null;
  actualAnnual: number | null;
  /** Actual minus estimated. Positive means the estimate under-collected. */
  variance: number | null;
  /** The actual, spread back over the same months, next year's estimate. */
  recommendedMonthly: number | null;
  estimateSource: string | null;
  actualSource: string | null;
  /** In the totals only when BOTH halves are on file. */
  counted: boolean;
};

export type TenantLine = {
  tenant: string;
  unit: string | null;
  sharePct: number;
  /** This tenant's share of what the estimates collected over the period. */
  collected: number;
  /** This tenant's share of the bills that actually arrived. */
  incurred: number;
  /** collected minus incurred, from the two rounded figures above. */
  difference: number;
  direction: "owed_to_tenant" | "owed_by_tenant" | "square";
  source: string;
  /** Collected is what they PAID for the year, as recorded (not their share of the estimates). */
  paidRecorded?: string;
  /** What they paid is not on file: no balance is given for them. */
  unpaidUnknown?: true;
};

export type NnnReconciliation = {
  propertyLabel: string;
  periodLabel: string;
  months: number;
  categories: CategoryLine[];
  estimatedCollectedTotal: number;
  actualIncurredTotal: number;
  /** Actual minus estimated, over the counted categories. */
  varianceTotal: number;
  recommendedMonthlyTotal: number | null;
  tenants: TenantLine[];
  /** Everything not on file, named. Never a zero and never a guess. */
  missing: string[];
  /** True when at least one category has both an estimate and an actual, or bills and what a tenant paid are on file. */
  complete: boolean;
  /** Reconciled from what each tenant paid (input.paid), over every actual bill. */
  byPaid?: boolean;
};

/**
 * The whole reconciliation, computed.
 *
 * A category appears only if the owner recorded something for it, a building that does
 * not pass through insurance simply has no insurance line, rather than a line of zeroes.
 */
export function reconcileNnn(input: NnnInput): NnnReconciliation {
  const months = Number.isFinite(input.months) && input.months > 0 ? Math.round(input.months) : 12;
  const missing: string[] = [];

  const present = categoriesIn(input.estimatedMonthly, input.actualAnnual);
  const paid = input.paid ?? [];
  const byPaid = paid.length > 0;

  const categories: CategoryLine[] = present.map((category) => {
    const est = input.estimatedMonthly[category] ?? null;
    const act = input.actualAnnual[category] ?? null;
    const estimatedAnnual = est ? round2(est.amount * months) : null;
    const actualAnnual = act ? round2(act.amount) : null;
    const counted = estimatedAnnual !== null && actualAnnual !== null;
    if (est && !act) {
      missing.push(`no actual ${category} bill on file for ${input.periodLabel}, so ${category} is left out of the totals`);
    }
    if (act && !est && !byPaid) {
      missing.push(`no ${category} estimate on file, so there is nothing to compare the ${fmtUsd(actualAnnual as number)} ${category} bill against`);
    }
    return {
      category,
      estimatedMonthly: est ? round2(est.amount) : null,
      estimatedAnnual,
      actualAnnual,
      variance: counted ? round2((actualAnnual as number) - (estimatedAnnual as number)) : null,
      recommendedMonthly: actualAnnual !== null ? round2(actualAnnual / months) : null,
      estimateSource: est?.source ?? null,
      actualSource: act?.source ?? null,
      counted,
    };
  });

  if (!present.length) {
    missing.push(`nothing is recorded for ${input.propertyLabel}, no estimates and no actual bills`);
  }

  const counted = categories.filter((c) => c.counted);
  // By what they paid: every actual bill of the year is in the total, whether or not it had an estimate.
  const billed = byPaid ? categories.filter((c) => c.actualAnnual !== null) : counted;
  const actualIncurredTotal = round2(billed.reduce((t, c) => t + (c.actualAnnual as number), 0));
  const withActuals = categories.filter((c) => c.recommendedMonthly !== null);
  const recommendedMonthlyTotal = withActuals.length
    ? round2(withActuals.reduce((t, c) => t + (c.recommendedMonthly as number), 0))
    : null;

  const shareTotal = round2(input.tenants.reduce((t, x) => t + x.sharePct, 0));
  if (!input.tenants.length) {
    missing.push(`no tenant share is recorded for ${input.propertyLabel}, so this is the building's own reconciliation and not a per-tenant bill`);
  } else if (Math.abs(shareTotal - 100) > 0.01) {
    missing.push(`the recorded tenant shares add up to ${shareTotal}%, not 100%, the per-tenant figures below cover only what is recorded`);
  }

  const estimatedTotal = round2(counted.reduce((t, c) => t + (c.estimatedAnnual as number), 0));
  const paidBy = new Map(paid.map((x) => [tenantKey(x), x] as const));
  const tenants: TenantLine[] = input.tenants.map((t) => {
    const p = byPaid ? paidBy.get(tenantKey({ unit: t.unit, label: t.label })) ?? (t.unit ? paidBy.get(tenantKey({ unit: null, label: t.label })) : undefined) : undefined;
    if (byPaid && p) paidBy.delete(tenantKey(p));
    const collected = byPaid ? round2(/* rule4-ok: flagged unpaidUnknown; no balance is given or said for that tenant */ p?.amount ?? 0) : round2(estimatedTotal * (t.sharePct / 100));
    const incurred = round2(actualIncurredTotal * (t.sharePct / 100));
    const difference = round2(collected - incurred);
    // The name, when only what they paid carries it (a share by unit, a payment by name and unit).
    // resolver-ok: a tenant line's printed wording ("unit "), not a record
    const unitOnly = !t.label || (!!t.unit && t.label.toLowerCase().startsWith("unit "));
    return {
      tenant: unitOnly && p?.label ? p.label : t.label,
      unit: t.unit,
      sharePct: t.sharePct,
      collected,
      incurred,
      difference,
      direction: difference > 0 ? "owed_to_tenant" : difference < 0 ? "owed_by_tenant" : "square",
      source: t.source,
      ...(p ? { paidRecorded: p.source } : {}),
      ...(byPaid && !p ? { unpaidUnknown: true as const } : {}),
    };
  });
  if (byPaid) {
    for (const t of tenants.filter((x) => x.unpaidUnknown)) missing.push(`what ${tenantSaid(t)} paid for ${input.periodLabel} is not on file, so no balance is given for them`);
    for (const x of Array.from(paidBy.values())) missing.push(`${x.unit ? `unit ${x.unit}` : x.label} paid ${fmtUsd(x.amount)}, but no share of the building is on file for them, so no balance is given for them`);
  }
  const estimatedCollectedTotal = byPaid ? round2(tenants.filter((t) => !t.unpaidUnknown).reduce((a, t) => a + t.collected, 0)) : estimatedTotal;

  return {
    propertyLabel: input.propertyLabel,
    periodLabel: input.periodLabel,
    months,
    categories,
    estimatedCollectedTotal,
    actualIncurredTotal,
    varianceTotal: round2(actualIncurredTotal - estimatedCollectedTotal),
    recommendedMonthlyTotal,
    tenants,
    missing,
    complete: byPaid ? billed.length > 0 && tenants.some((t) => !t.unpaidUnknown) : counted.length > 0,
    ...(byPaid ? { byPaid: true } : {}),
  };
}

/**
 * A tenant as he reads them: their NAME, with the unit when there is one ("Harbor Deli (Unit A)"); the unit alone only
 * when no name is on file (the test lane's hand run, 10-12: the statements said "Unit A" where the tenant's name belongs). Pure.
 */
export const tenantSaid = (t: { unit: string | null; tenant: string }): string => {
  const unitWord = t.unit ? `Unit ${t.unit}` : "";
  const named = t.tenant && t.tenant.toLowerCase() !== unitWord.toLowerCase() && !t.tenant.toLowerCase().startsWith("unit ");
  // THE NAME ALONE WHEN THERE IS ONE (the realtor's rerun, 10-12, #3538: "Unit TENANTA" printed where Broadway Coffee
  // belongs; a unit's stored code is not a word for him). The unit only when no name is on file.
  return named ? t.tenant : unitWord || t.tenant;
};

/** "owes you $360" / "is owed $420 back" / "is square", the sentence, once. */
export function settlementWords(t: TenantLine): string {
  if (t.direction === "square") return "is square, nothing owed either way";
  return t.direction === "owed_by_tenant"
    ? `owes you ${fmtUsd(Math.abs(t.difference))}`
    : `is owed ${fmtUsd(t.difference)} back`;
}

