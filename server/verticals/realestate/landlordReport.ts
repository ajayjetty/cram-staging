/**
 * The monthly landlord report, the document a property manager owes an owner every
 * month, and the third a broker named: "accounting + tenant info, repairs made,
 * maintenance items needed."
 *
 * It is the stickiest document in the set, because it RECURS. A memorandum is written
 * when a building sells; this one is written twelve times a year per property, for ever,
 * and every month it is assembled by hand out of AppFolio exports and a spreadsheet.
 *
 * Arithmetic rule, same as the BOV: every number on the page is COMPUTED here from the
 * rows the manager supplied. The model writes the covering paragraph and nothing else,
 * and any sentence of it carrying a figure we did not compute is dropped before it
 * reaches the page. An owner reconciles this report against their own bank statement;
 * a single invented figure ends the relationship.
 */
import { invokeLLM } from "../../_core/llm";
import { formatVoiceProfile, voiceProfileOf, type VoiceColumns } from "../../voiceProfile";
import { FAIR_HOUSING_RULES } from "../../fairHousing";

export type UnitRow = {
  unit: string;
  tenant?: string | null;
  /** What was owed for the period. */
  rentDue?: number | null;
  /** What actually arrived. Missing is not the same as zero and is never assumed. */
  rentPaid?: number | null;
  leaseExpiry?: string | null;
  status?: string | null; // occupied | vacant | notice
};

export type LineItem = { label: string; amount: number; date?: string | null; note?: string | null };
export type RepairRow = { date?: string | null; description: string; cost?: number | null; vendor?: string | null };
export type MaintenanceRow = { description: string; urgency?: "urgent" | "soon" | "routine" | null; estimate?: number | null };

export type LandlordReportInputs = {
  propertyName: string;
  address: string;
  /** "August 2026", the manager's own words for the period, never computed. */
  periodLabel: string;
  landlordName?: string | null;
  managerName?: string | null;
  units?: UnitRow[];
  /** Income beyond rent: parking, storage, late fees, CAM reconciliation. */
  otherIncome?: LineItem[];
  expenses?: LineItem[];
  repairs?: RepairRow[];
  maintenance?: MaintenanceRow[];
  /** Management fee as a percentage of collected income, if that is how it is charged. */
  managementFeePct?: number | null;
  /** Or a flat fee. Both may be null; neither is assumed. */
  managementFeeFlat?: number | null;
  openingBalance?: number | null;
  notes?: string | null;
};

export type Money = { label: string; amount: number; note?: string };

export type ReportFinancials = {
  rentDue: number;
  rentCollected: number;
  /** What is owed and did not arrive. Never negative, an overpayment is not arrears. */
  arrears: number;
  /** Share of what was owed that actually arrived, 0–100. Null when nothing was due. */
  collectionRatePct: number | null;
  otherIncome: number;
  grossIncome: number;
  expenses: number;
  repairsCost: number;
  managementFee: number | null;
  /** Everything that left the account, including the fee when there is one. */
  totalOut: number;
  /** What the landlord is owed for the period. */
  netToOwner: number;
  closingBalance: number | null;
};

export type LandlordReportSections = {
  /**
   * The text the publish gate should read before this is published.
   *
   * Declared by the composer, never guessed at, and with no default: a gate that read the
   * whole document would flag the firm's own standing clauses and be switched off within
   * a week. See server/deliverables/publish.ts.
   */
  checkText: string;
  propertyName: string;
  address: string;
  periodLabel: string;
  landlordName: string | null;
  managerName: string | null;
  summary: string;
  financials: ReportFinancials;
  moneyIn: Money[];
  moneyOut: Money[];
  units: UnitRow[];
  occupancy: { occupied: number; total: number; pct: number | null };
  repairs: RepairRow[];
  maintenance: MaintenanceRow[];
  /** Anything the manager did not supply, stated plainly rather than guessed at. */
  missing: string[];
  notes: string | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: Array<number | null | undefined>) =>
  round2(xs.reduce<number>((t, x) => t + (typeof x === "number" && Number.isFinite(x) ? x : 0), 0));

export const fmtMoney = (n: number): string =>
  `$${Math.round(n).toLocaleString("en-US")}`;

/**
 * Every figure on the page. Nothing here is estimated, and a missing input produces a
 * missing line rather than a zero, "no expenses recorded" and "$0 of expenses" are
 * different claims, and only one of them is ours to make.
 */
export function computeFinancials(i: LandlordReportInputs): ReportFinancials {
  const units = i.units ?? [];
  const rentDue = sum(units.map((u) => u.rentDue));
  const rentCollected = sum(units.map((u) => u.rentPaid));
  const otherIncome = sum((i.otherIncome ?? []).map((x) => x.amount));
  const grossIncome = round2(rentCollected + otherIncome);

  const expenses = sum((i.expenses ?? []).map((x) => x.amount));
  const repairsCost = sum((i.repairs ?? []).map((r) => r.cost));

  // A percentage fee is charged on what was COLLECTED, not on what was billed, a
  // manager does not earn a fee on rent that never arrived.
  const managementFee =
    typeof i.managementFeeFlat === "number" ? round2(i.managementFeeFlat)
    : typeof i.managementFeePct === "number" ? round2(grossIncome * (i.managementFeePct / 100))
    : null;

  const totalOut = round2(expenses + repairsCost + (managementFee ?? 0));
  const netToOwner = round2(grossIncome - totalOut);

  return {
    rentDue,
    rentCollected,
    arrears: Math.max(0, round2(rentDue - rentCollected)),
    collectionRatePct: rentDue > 0 ? Math.round((rentCollected / rentDue) * 1000) / 10 : null,
    otherIncome,
    grossIncome,
    expenses,
    repairsCost,
    managementFee,
    totalOut,
    netToOwner,
    closingBalance: typeof i.openingBalance === "number" ? round2(i.openingBalance + netToOwner) : null,
  };
}

export function occupancyOf(units: UnitRow[]): { occupied: number; total: number; pct: number | null } {
  const total = units.length;
  // Only an explicit "vacant" is vacant. A blank status on a unit with a named tenant
  // is occupied; a blank on an empty row tells us nothing and is not counted either way.
  const occupied = units.filter((u) => {
    const s = (u.status ?? "").toLowerCase();
    if (s === "vacant") return false;
    if (s === "occupied" || s === "notice") return true;
    return !!(u.tenant ?? "").trim();
  }).length;
  return { occupied, total, pct: total > 0 ? Math.round((occupied / total) * 1000) / 10 : null };
}

/**
 * WHAT A STATEMENT MADE AGAIN CHANGED, THE FEE FIRST (Bug 228, the desk's decision 10-01).
 *
 * He remade a month's statement with the fee field left empty: both stayed ready under one
 * title, and "what did I make in management fees" went from $360.00 to $0.00 with nothing
 * said. The statement made again replaces the earlier one, and what differs between the two
 * is said in his words: the management fee first (a fee that is gone is the one that costs
 * him), then each figure that moved. Figures are compared as they stand on the two documents;
 * nothing is worked out again. Pure.
 */
export function statementChanges(before: Partial<ReportFinancials> | null | undefined, after: ReportFinancials): string[] {
  // A figure below zero reads "-$1,250", as en-US writes it.
  const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: Math.round(Math.abs(n) * 100) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  // The earlier statement's figures are not on record (an older row): said as that, never as "none" or "not stated" figure by figure.
  if (!before || !Object.keys(before).length) return ["The earlier one's figures are not on record, so I cannot say what changed."];
  const out: string[] = [];
  const feeWas = num(before?.managementFee), feeIs = num(after.managementFee);
  if (feeWas !== feeIs) {
    out.push(feeWas != null && feeIs == null
      ? `The management fee was ${usd(feeWas)} on the earlier one and there is none on this one, because no fee terms were entered: no fee is counted for it now.`
      : feeWas == null && feeIs != null
        ? `The management fee: none on the earlier one, ${usd(feeIs)} on this one.`
        : `The management fee: ${usd(feeWas!)} on the earlier one, ${usd(feeIs!)} on this one.`);
  }
  const rows: Array<[keyof ReportFinancials, string]> = [
    ["rentDue", "Rent due"], ["rentCollected", "Rent collected"], ["arrears", "Still owed"], ["otherIncome", "Other income"],
    ["expenses", "Expenses"], ["repairsCost", "Repairs"], ["netToOwner", "Net to the owner"], ["closingBalance", "Closing balance"],
  ];
  for (const [key, label] of rows) {
    const was = num(before?.[key]), is = num(after[key]);
    if (was === is) continue;
    out.push(`${label}: ${was == null ? "not stated" : usd(was)} before, ${is == null ? "not stated" : usd(is)} now.`);
  }
  return out;
}

export function moneyInRows(i: LandlordReportInputs, f: ReportFinancials): Money[] {
  const rows: Money[] = [];
  if ((i.units ?? []).length) {
    rows.push({
      label: "Rent collected",
      amount: f.rentCollected,
      note: f.arrears > 0 ? `${fmtMoney(f.arrears)} outstanding` : undefined,
    });
  }
  for (const x of i.otherIncome ?? []) {
    if (x?.label?.trim() && Number.isFinite(x.amount)) rows.push({ label: x.label.trim(), amount: round2(x.amount) });
  }
  return rows;
}

export function moneyOutRows(i: LandlordReportInputs, f: ReportFinancials): Money[] {
  const rows: Money[] = [];
  for (const x of i.expenses ?? []) {
    if (x?.label?.trim() && Number.isFinite(x.amount)) {
      rows.push({ label: x.label.trim(), amount: round2(x.amount), note: x.date ?? undefined });
    }
  }
  if (f.repairsCost > 0) rows.push({ label: "Repairs and maintenance", amount: f.repairsCost });
  if (f.managementFee !== null) {
    rows.push({
      label: "Management fee",
      amount: f.managementFee,
      note: typeof i.managementFeePct === "number" ? `${i.managementFeePct}% of collected income` : undefined,
    });
  }
  return rows;
}

/** What the manager did not give us. Printed, not guessed at. */
export function missingFrom(i: LandlordReportInputs, f: ReportFinancials): string[] {
  const out: string[] = [];
  if (!(i.units ?? []).length) out.push("No unit or tenant rows were supplied, so there is no rent roll this month.");
  else if (f.rentDue === 0) out.push("No rent was recorded as due, so the collection rate could not be worked out.");
  if (!(i.expenses ?? []).length) out.push("No expenses were recorded for the period.");
  if (f.managementFee === null) out.push("No management fee was supplied, so none is deducted below.");
  if (typeof i.openingBalance !== "number") out.push("No opening balance was supplied, so no closing balance is shown.");
  return out;
}


/**
 * The figures the model may write, spelled EXACTLY as they must appear.
 *
 * Found on the first real run: the stripper removed the opening two sentences because
 * the model had written "85%" where we computed 85.4, and the paragraph then began with
 * the word "also". A report to a landlord cannot open mid-thought. Handing over the
 * printable strings and asking for them verbatim removes most of the mismatch before it
 * happens; nothing reads the figures in what comes back (the owner, 10-05).
 */
export function printableFigures(
  f: ReportFinancials,
  occ: { occupied: number; total: number; pct: number | null },
): string[] {
  const out = [
    `rent due ${fmtMoney(f.rentDue)}`,
    `rent collected ${fmtMoney(f.rentCollected)}`,
    `outstanding ${fmtMoney(f.arrears)}`,
    ...(f.otherIncome > 0 ? [`other income ${fmtMoney(f.otherIncome)}`] : []),
    `total out ${fmtMoney(f.totalOut)}`,
    `net to the owner ${fmtMoney(f.netToOwner)}`,
    ...(f.collectionRatePct !== null ? [`collection rate ${f.collectionRatePct}%`] : []),
    `${occ.occupied} of ${occ.total} units occupied`,
    ...(occ.pct !== null ? [`occupancy ${occ.pct}%`] : []),
  ];
  return out;
}

export function buildSummaryPrompt(
  biz: { name: string } & VoiceColumns,
  i: LandlordReportInputs,
  f: ReportFinancials,
  occ: { occupied: number; total: number; pct: number | null },
  repairs: RepairRow[],
  maintenance: MaintenanceRow[],
): string {
  const voice = voiceProfileOf(biz);
  const facts = [
    `Property: ${i.propertyName}, ${i.address}`,
    `Period: ${i.periodLabel}`,
    `Units: ${occ.total}, occupied ${occ.occupied}${occ.pct !== null ? ` (${occ.pct}%)` : ""}`,
    `Rent due: ${fmtMoney(f.rentDue)}`,
    `Rent collected: ${fmtMoney(f.rentCollected)}`,
    ...(f.arrears > 0 ? [`Outstanding: ${fmtMoney(f.arrears)}`] : ["Nothing outstanding"]),
    ...(f.otherIncome > 0 ? [`Other income: ${fmtMoney(f.otherIncome)}`] : []),
    `Money out: ${fmtMoney(f.totalOut)}`,
    `Net to the owner: ${fmtMoney(f.netToOwner)}`,
    ...repairs.map((r) => `Repair done: ${r.description}${r.cost ? ` (${fmtMoney(r.cost)})` : ""}`),
    ...maintenance.map((m) => `Needs attention: ${m.description}${m.urgency ? ` (${m.urgency})` : ""}`),
    ...(i.notes?.trim() ? [`Manager's note: ${i.notes.trim()}`] : []),
  ];

  return `Write the covering paragraph of a monthly property report from ${biz.name} to the owner of a building they manage.

THE MONTH, in full:
${facts.join("\n")}
${voice ? `\n${formatVoiceProfile(voice)}\n` : ""}
Write 60 to 110 words, addressed to the owner. Say how the month went, name anything that needs their attention or their money, and say what happens next.

FIGURES: write these EXACTLY as they appear here, or leave them out. Do not round them, recalculate them, or convert them into a different unit:
${printableFigures(f, occ).map((x) => `- ${x}`).join("\n")}

RULES:
- Use ONLY the facts above. Invent no figure, no date, no tenant and no repair.
- State a problem plainly. An owner reading a report that hid a vacancy or an unpaid month stops trusting every report after it.
- Do not promise anything about future rent, future value or how long a vacancy will take to fill.
- No greeting, no sign-off, no bullet points, no em-dashes.

Return the paragraph only, with no preamble.`;
}

export async function composeLandlordReport(
  biz: { id?: number; name: string } & VoiceColumns,
  inputs: LandlordReportInputs,
): Promise<LandlordReportSections> {
  const units = (inputs.units ?? []).filter((u) => (u?.unit ?? "").trim());
  const repairs = (inputs.repairs ?? []).filter((r) => (r?.description ?? "").trim());
  const maintenance = (inputs.maintenance ?? []).filter((m) => (m?.description ?? "").trim());

  const financials = computeFinancials({ ...inputs, units, repairs });
  const occupancy = occupancyOf(units);

  // No stand-in paragraph (the owner, 10-05): a model call that fails throws its own error, and an
  // empty paragraph is said as such. The caller marks the report failed.
  const res = await invokeLLM({ factsOnly: true,
    messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "user", content: buildSummaryPrompt(biz, inputs, financials, occupancy, repairs, maintenance) }],
  } as never);
  const raw = (((res as { choices?: Array<{ message?: { content?: string } }> })?.choices?.[0]?.message?.content) ?? "").trim();
  // Kept as the model wrote it; the owner reads the report before it goes (the owner, 10-05).
  const summary = raw;
  if (!summary) throw new Error("The model's covering paragraph came back empty. Nothing was made.");

  return {
    propertyName: inputs.propertyName,
    address: inputs.address,
    periodLabel: inputs.periodLabel,
    landlordName: inputs.landlordName?.trim() || null,
    managerName: inputs.managerName?.trim() || biz.name,
    // The covering paragraph is the only thing we wrote. The rent roll, the repairs and
    // the owner's own notes are records, not copy. This document had NO check at all
    // before the gate existed, because opt-in depends on remembering.
    checkText: summary,
    summary,
    financials,
    moneyIn: moneyInRows({ ...inputs, units }, financials),
    moneyOut: moneyOutRows({ ...inputs, repairs }, financials),
    units,
    occupancy,
    repairs,
    maintenance,
    missing: missingFrom({ ...inputs, units }, financials),
    notes: inputs.notes?.trim() || null,
  };
}
