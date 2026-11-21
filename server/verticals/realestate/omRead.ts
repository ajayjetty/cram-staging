/**
 * Reading the OTHER side's offering memorandum, the buy side of the lane.
 *
 * Everything else in this module produces documents; this one reads somebody else's, and
 * the posture is exactly inverted. A seller's OM is an advocacy document. Its figures were
 * chosen to make the asking price look inevitable, and the buyer's broker earns their fee
 * by finding the places where the document's own numbers do not hold together.
 *
 * Three rules, all inherited from bov.ts and quoted.ts:
 *
 *   EVERY COMPUTED FIGURE IS ARITHMETIC ON THE DOCUMENT'S OWN CLAIMS. Cap rate is their
 *   NOI over their price. Price per foot is their price over their square footage. No
 *   market data is fetched, assumed, or remembered from training, because "the market cap
 *   for that submarket is really 7" is exactly the invented figure this module refuses.
 *
 *   A CLAIM THE DOCUMENT CANNOT SUPPORT IS A QUESTION, NOT AN ACCUSATION. Claimed 96%
 *   occupancy with no rent roll attached is not a lie; it is unverifiable, and the honest
 *   output is the question a buyer should ask before an offer, naming the document that
 *   would answer it.
 *
 *   A DISAGREEMENT IS SHOWN AS THE ARITHMETIC, never as a verdict alone. "Their 6.0% cap
 *   computes to 5.1%" lets the broker check us in five seconds; "their cap is wrong"
 *   would ask to be trusted, which is the one thing a critique must never do.
 */
import { fmtInt } from "./offeringMemorandum";
import { r2 } from "./valuation";
import { numberArg } from "./typedArgs";
// The figures, declared once on the claim's contract (entities/documentParts.ts OM_CLAIM_FIGURES).
import { OM_CLAIM_FIGURES, OM_FIGURE_NAMES, type OmFigureName } from "./entities/documentParts";

/** A figure as the memorandum wrote it, kept verbatim beside its parsed value. */
export type Claim = { value: number; raw: string };

/**
 * WHAT A MEMORANDUM CLAIMS: its title, what it markets the building for, and each figure the claim's contract declares
 * (OM_CLAIM_FIGURES: the asking price, NOI, cap rate, size, occupancy, income, expenses, rent per SF, and the vacancy and credit
 * loss it takes off its income), each kept verbatim beside its value; null when not printed.
 */
export type OmClaims = {
  /** What the document calls the property, from its opening lines. */
  title: string | null;
  /**
   * What the memorandum markets the building for, as Claude read it from the file (the test lane's night #36, 10-12: a
   * for-lease memorandum was asked for its asking price, NOI and gross income). Null when not said.
   */
  offeredFor?: "lease" | "sale" | null;
} & { [K in OmFigureName]: Claim | null };

/** The figures a memorandum can claim, by the names Claude passes them under. */
export const OM_FIGURES = OM_FIGURE_NAMES;
type OmFigure = typeof OM_FIGURES[number];

/**
 * THE MEMORANDUM'S FIGURES AS CLAUDE READ THEM (the audit, 10-05): Claude opens the file and passes
 * each figure it prints, the number and the words as printed. No pattern reads the document, and
 * nothing checks Claude's words against it (the owner, 10-05). Code checks the shape only: a number
 * above zero, a percent at most 100. Pure.
 */
export function claimsArg(v: unknown, _text?: string): { claims: OmClaims; refused: string[] } {
  const given = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const refused: string[] = [];
  const claims = { title: null, ...Object.fromEntries(OM_FIGURES.map((k) => [k, null])) } as OmClaims;
  const offered = String(given.offeredFor ?? "").trim().toLowerCase();
  claims.offeredFor = offered === "lease" || offered === "sale" ? offered : null;
  const title = typeof given.title === "string" ? given.title.trim() : "";
  if (title && title.length <= 90) claims.title = title;
  for (const k of OM_FIGURES) {
    const c = given[k] as { value?: unknown; as?: unknown } | undefined;
    if (c == null) continue;
    const value = numberArg(c.value);
    const as = typeof c.as === "string" ? c.as.trim() : "";
    // A percent at most 100, by the figure's own unit on the claim's contract.
    const pct = OM_CLAIM_FIGURES[k].unit === "percent";
    if (value == null || value <= 0 || (pct && value > 100)) { refused.push(`${k} (${String(c.value ?? "")} is not a figure)`); continue; }
    claims[k as OmFigure] = { value, raw: as || String(value) };
  }
  return { claims, refused };
}

// ─── What the document's own figures compute to ─────────────────────────────────

export type OmComputed = {
  /** Their NOI over their price, as a percentage. The cap rate they actually stated. */
  capFromNoiAndPrice: number | null;
  /** Their stated income minus their stated expenses. What NOI should be, by them. */
  noiFromIncome: number | null;
  pricePerSf: number | null;
  noiPerSf: number | null;
  /** Their gross income spread over their square feet, monthly. */
  grossPerSfMonthly: number | null;
  /** Expenses as a share of gross income. */
  expenseRatioPct: number | null;
};

export function recomputeOm(c: OmClaims): OmComputed {
  const price = c.askingPrice?.value ?? null;
  const noi = c.noi?.value ?? null;
  const sf = c.buildingSf?.value ?? null;
  const gross = c.grossIncome?.value ?? null;
  const opex = c.operatingExpenses?.value ?? null;
  // What comes off the income before the expenses, as the memorandum states it (#3560).
  const off = gross !== null ? r2(gross * (((c.vacancyPct?.value ?? 0) + (c.creditLossPct?.value ?? 0)) / 100)) : 0;

  return {
    capFromNoiAndPrice: noi !== null && price ? r2((noi / price) * 100) : null,
    noiFromIncome: gross !== null && opex !== null ? r2(gross - off - opex) : null,
    pricePerSf: price !== null && sf ? r2(price / sf) : null,
    noiPerSf: noi !== null && sf ? r2(noi / sf) : null,
    grossPerSfMonthly: gross !== null && sf ? r2(gross / sf / 12) : null,
    expenseRatioPct: gross && opex !== null ? r2((opex / gross) * 100) : null,
  };
}

// ─── The critique ───────────────────────────────────────────────────────────────

export type CritiqueRow = {
  label: string;
  /** As the memorandum wrote it. Null when it never states one. */
  claimed: string | null;
  /** Our arithmetic on their figures, shown as the arithmetic. Null when uncheckable. */
  computed: string | null;
  verdict: "agrees" | "disagrees" | "unverifiable" | "computed" | "not stated";
  note: string;
};

export type OmCritique = {
  title: string;
  rows: CritiqueRow[];
  /** The findings, each carrying its arithmetic. */
  disagreements: string[];
  /** Unverifiable claims and absent figures, turned into what a buyer should ask for. */
  questions: string[];
};

const money = (n: number) => `$${fmtInt(n)}`;
const moneyFine = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/**
 * Tolerances exist because both sides round. A cap stated to one decimal can sit 0.05
 * off the exact quotient without anyone lying; past a tenth of a point, the difference
 * is a real disagreement worth a sentence.
 */
const CAP_TOLERANCE_PCT_POINTS = 0.1;
const noiTolerance = (claimed: number) => Math.max(1_000, Math.abs(claimed) * 0.005);

export function critiqueOm(claims: OmClaims): OmCritique {
  const computed = recomputeOm(claims);
  const rows: CritiqueRow[] = [];
  const disagreements: string[] = [];
  const questions: string[] = [];

  // Cap rate: the one figure nearly every OM states AND makes checkable.
  if (claims.capRatePct && computed.capFromNoiAndPrice !== null) {
    const diff = Math.abs(claims.capRatePct.value - computed.capFromNoiAndPrice);
    const agrees = diff <= CAP_TOLERANCE_PCT_POINTS;
    const note = `Stated NOI ${money(claims.noi!.value)} on the ${money(claims.askingPrice!.value)} ask computes to ${computed.capFromNoiAndPrice}%` +
      (agrees ? ", as claimed." : `, not the ${claims.capRatePct.value}% claimed.`);
    rows.push({
      label: "Cap rate", claimed: claims.capRatePct.raw,
      computed: `${computed.capFromNoiAndPrice}%`,
      verdict: agrees ? "agrees" : "disagrees", note,
    });
    if (!agrees) disagreements.push(note);
  } else if (claims.capRatePct) {
    const missing = !claims.noi ? "an NOI" : "an asking price";
    const note = `The memorandum claims a ${claims.capRatePct.raw} cap but never states ${missing}, so the claim cannot be checked against its own figures.`;
    rows.push({ label: "Cap rate", claimed: claims.capRatePct.raw, computed: null, verdict: "unverifiable", note });
    questions.push(`What NOI and price is the ${claims.capRatePct.raw} cap computed from? The document does not state ${missing}.`);
  } else if (computed.capFromNoiAndPrice !== null) {
    const note = `No cap rate is claimed; the stated NOI and price put it at ${computed.capFromNoiAndPrice}%.`;
    rows.push({ label: "Cap rate", claimed: null, computed: `${computed.capFromNoiAndPrice}%`, verdict: "computed", note });
  }

  // NOI against the document's own income and expense lines.
  if (claims.noi && computed.noiFromIncome !== null) {
    const diff = Math.abs(claims.noi.value - computed.noiFromIncome);
    const agrees = diff <= noiTolerance(claims.noi.value);
    // Each thing taken off said with its figure, so the sum can be followed (#3560).
    const lessPct = (c: Claim | null | undefined, what: string) => c ? `, less ${what} ${c.raw} (${money(Math.round(claims.grossIncome!.value * c.value) / 100)})` : "";
    const note = `Stated income ${money(claims.grossIncome!.value)}${lessPct(claims.vacancyPct, "vacancy")}${lessPct(claims.creditLossPct, "credit loss")}, minus stated expenses ${money(claims.operatingExpenses!.value)}, is ${money(computed.noiFromIncome)}` +
      (agrees ? ", consistent with the NOI claimed." : `, not the ${money(claims.noi.value)} NOI the memorandum states${
        // WHAT THE SUM DID AND DID NOT TAKE OFF (the desk, 10-13, #3560): never "the document doesn't explain" while a
        // deduction it may state was not passed as a figure.
        claims.vacancyPct && claims.creditLossPct ? "" : ` (this sum takes off only ${[claims.vacancyPct ? "the vacancy" : "", claims.creditLossPct ? "the credit loss" : "", "the expenses"].filter(Boolean).join(" and ")} passed as figures; any ${[claims.vacancyPct ? "" : "vacancy", claims.creditLossPct ? "" : "credit loss", "reserves"].filter(Boolean).join(", ")} the memorandum states was not taken off)`}.`);
    rows.push({
      label: "Net operating income", claimed: claims.noi.raw,
      computed: money(computed.noiFromIncome),
      verdict: agrees ? "agrees" : "disagrees", note,
    });
    if (!agrees) {
      disagreements.push(note);
      questions.push(`What sits between the ${money(computed.noiFromIncome)} the stated lines produce and the ${money(claims.noi.value)} NOI stated${claims.vacancyPct || claims.creditLossPct ? "" : ", a vacancy allowance or credit loss not stated as a figure,"} or something not in the document?`);
    }
  } else if (claims.noi) {
    const missing = [
      !claims.grossIncome ? "gross income" : null,
      !claims.operatingExpenses ? "operating expenses" : null,
    ].filter(Boolean).join(" or ");
    const note = `NOI is stated as ${claims.noi.raw} with no ${missing} to check it against.`;
    rows.push({ label: "Net operating income", claimed: claims.noi.raw, computed: null, verdict: "unverifiable", note });
    questions.push(`What income and expenses produce the ${money(claims.noi.value)} NOI? Ask for the trailing-12 operating statement.`);
  }

  // Per-foot figures: pure arithmetic, shown so different buildings can be compared.
  if (computed.pricePerSf !== null) {
    rows.push({
      label: "Asking price per SF", claimed: null, computed: `${moneyFine(computed.pricePerSf)}/SF`,
      verdict: "computed",
      note: `${money(claims.askingPrice!.value)} over ${fmtInt(claims.buildingSf!.value)} SF is ${moneyFine(computed.pricePerSf)}/SF.`,
    });
  }
  if (computed.expenseRatioPct !== null) {
    rows.push({
      label: "Expense ratio", claimed: null, computed: `${computed.expenseRatioPct}%`,
      verdict: "computed",
      note: `Stated expenses are ${computed.expenseRatioPct}% of stated gross income.`,
    });
  }

  // Claims the document cannot support from inside itself. Questions, never verdicts.
  if (claims.occupancyPct) {
    const note = `Occupancy is claimed at ${claims.occupancyPct.raw}. Nothing in the document verifies it.`;
    rows.push({ label: "Occupancy", claimed: claims.occupancyPct.raw, computed: null, verdict: "unverifiable", note });
    questions.push(`What supports the ${claims.occupancyPct.raw} occupancy, can we see the current rent roll?`);
  }
  const forLease = claims.offeredFor === "lease";
  if (claims.rentPerSf && forLease) {
    // On a building offered for lease the rent is the asking rent, not rents in place (night #36).
    rows.push({ label: "Asking rent", claimed: claims.rentPerSf.raw, computed: null, verdict: "unverifiable", note: `The asking rent is ${claims.rentPerSf.raw}.` });
  } else if (claims.rentPerSf) {
    const note = `Rents are claimed at ${claims.rentPerSf.raw}. In-place rents can only be verified against the leases.`;
    rows.push({ label: "Rents", claimed: claims.rentPerSf.raw, computed: null, verdict: "unverifiable", note });
    questions.push(`Are the ${claims.rentPerSf.raw} rents in place today or pro forma? Ask for the rent roll and the leases behind it.`);
  }

  // Figures the memorandum simply never states. Absence is a finding too.
  // Each with the word that stands for it in the question ("for them" after operating expenses; the test lane, night #36).
  const absent: Array<[Claim | null, string, string, string]> = [
    [claims.askingPrice, "Asking price", "the asking price", "it"],
    [claims.noi, "Net operating income", "an NOI", "it"],
    [claims.grossIncome, "Gross income", "its gross income", "it"],
    [claims.operatingExpenses, "Operating expenses", "its operating expenses", "them"],
    [claims.buildingSf, "Building size", "the building's square footage", "it"],
  ];
  // A building offered for lease is not asked a sale's figures (night #36): no asking price, NOI or gross income.
  const saleOnly = new Set(["Asking price", "Net operating income", "Gross income"]);
  for (const [claim, label, phrase, them] of absent) {
    if (claim) continue;
    if (forLease && saleOnly.has(label)) continue;
    if (rows.some(r => r.label === label)) continue;
    rows.push({ label, claimed: null, computed: null, verdict: "not stated", note: `The memorandum never states ${phrase}.` });
    // Said as his next step, never as work of ours (night #36: "before anything is modelled" read as a promise).
    questions.push(`The memorandum never states ${phrase}. Ask the listing side for ${them}.`);
  }

  return { title: claims.title ?? "the memorandum", rows, disagreements, questions };
}

// ─── Side by side ───────────────────────────────────────────────────────────────

export type CompareSide = { name: string; claims: OmClaims };

export type CompareRow = {
  label: string;
  /** "not stated" is a value here, never an estimate. */
  a: string;
  b: string;
  /** Marked when the row is our arithmetic rather than either document's claim. */
  computed?: boolean;
};

const NOT_STATED = "not stated";

/**
 * Two memoranda on the figures both could state, per-foot normalised so a 76,000 SF
 * building and a 31,000 SF building compare honestly. A figure only one side states
 * shows as "not stated" for the other, estimating the gap would put an invented
 * number in the exact place a buyer is trying to see clearly.
 */
export function compareOms(a: CompareSide, b: CompareSide): CompareRow[] {
  const ca = recomputeOm(a.claims);
  const cb = recomputeOm(b.claims);

  const claim = (c: Claim | null, fmt?: (v: number) => string) =>
    c ? (fmt ? fmt(c.value) : c.raw) : NOT_STATED;
  const comp = (v: number | null, fmt: (v: number) => string) => (v === null ? NOT_STATED : fmt(v));

  const pct = (v: number) => `${v}%`;
  const perSf = (v: number) => `${moneyFine(v)}/SF`;

  return [
    { label: "Asking price", a: claim(a.claims.askingPrice, money), b: claim(b.claims.askingPrice, money) },
    { label: "Building size", a: claim(a.claims.buildingSf, (v) => `${fmtInt(v)} SF`), b: claim(b.claims.buildingSf, (v) => `${fmtInt(v)} SF`) },
    { label: "Asking price per SF", a: comp(ca.pricePerSf, perSf), b: comp(cb.pricePerSf, perSf), computed: true },
    { label: "Net operating income", a: claim(a.claims.noi, money), b: claim(b.claims.noi, money) },
    { label: "NOI per SF", a: comp(ca.noiPerSf, perSf), b: comp(cb.noiPerSf, perSf), computed: true },
    { label: "Cap rate, as claimed", a: claim(a.claims.capRatePct, pct), b: claim(b.claims.capRatePct, pct) },
    { label: "Cap rate, as their figures compute", a: comp(ca.capFromNoiAndPrice, pct), b: comp(cb.capFromNoiAndPrice, pct), computed: true },
    { label: "Gross income", a: claim(a.claims.grossIncome, money), b: claim(b.claims.grossIncome, money) },
    { label: "Gross income per SF, monthly", a: comp(ca.grossPerSfMonthly, perSf), b: comp(cb.grossPerSfMonthly, perSf), computed: true },
    { label: "Operating expenses", a: claim(a.claims.operatingExpenses, money), b: claim(b.claims.operatingExpenses, money) },
    { label: "Expense ratio", a: comp(ca.expenseRatioPct, pct), b: comp(cb.expenseRatioPct, pct), computed: true },
    { label: "Occupancy, as claimed", a: claim(a.claims.occupancyPct, pct), b: claim(b.claims.occupancyPct, pct) },
    // The vacancy each takes off its income (the test lane on e6c1d91d, 10-13: both stated one and no row showed it).
    { label: "Vacancy, as stated", a: claim(a.claims.vacancyPct ?? null, pct), b: claim(b.claims.vacancyPct ?? null, pct) },
  ];
}
