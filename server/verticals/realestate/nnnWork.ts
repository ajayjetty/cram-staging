/**
 * Triple-net reconciliation, said out loud.
 *
 * The workflow has two halves and they happen months apart: the figures filed ("the estimates at 2200 Alder are $450
 * taxes", "the actual bills for 2026 were...", "unit 110 is 40% of 2200 Alder"; the NNN figure's ops, entities/nnnOps.ts),
 * and the year-end reconciliation here ("reconcile the triple net at 2200 Alder for 2026").
 *
 * The arithmetic is in nnn.ts. This file is the account-touching half of the reconciliation: which property, which
 * year, the figures kept as typed rows in nnnEntries (g5-rent), and the refusal, which is the part that matters most. A reconciliation run
 * against half the bills is not a reconciliation with a caveat; it is a wrong number
 * with a caveat, and somebody's tenant gets invoiced for it. So a year with no actuals
 * on file REFUSES, names each missing bill, and says exactly what to say to fix it.
 */
import { backgroundWriteFailed } from "../../notRead";
import { and } from "drizzle-orm";
import { nnnEntries } from "../../../drizzle/schema";
import { insertFeedItem } from "../../db";
import { agentTypeFor } from "../../../shared/workOwners";
import type { ListCard } from "../../../shared/cards";
import { handOffCard } from "./cardText";
import { forClaude } from "../../whichOne";
import { failedWords } from "./typedArgs";
import { listProperties } from "./deals";
import { propertyForWrite } from "./tenantOps";
import { sayUnit } from "./units";
import { categoriesIn, sameCategoryIn, fmtUsd, reconcileNnn, settlementWords, tenantKey, tenantSaid, type NnnCategory, type NnnReconciliation, type Sourced } from "./nnn";

type Biz = { id: number; name: string };

/** One kept figure, as the table holds it (g5-rent). `amount` per kind: a month's estimate, a year's bill, a share's percent, a year's payment. */
export type EntryRow = {
  id: number; kind: string; period: string | null; category: string | null; amount: number;
  unit: string | null; label: string | null; tenancyId: number | null; createdAt: Date | string | null;
};

const dayOf = (n: EntryRow): string | null => {
  const d = n.createdAt ? new Date(n.createdAt) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null;
};

/** The building's current figures, newest first, read through the NNN figure's store (G3.2). A read that fails throws: the tool says it, never "nothing on file". */
async function currentEntries(businessId: number, propertyId: number): Promise<EntryRow[]> {
  const { NNN_ENTRY_STORE } = await import("./entities");
  const found = await NNN_ENTRY_STORE.find(businessId, { propertyId: [propertyId], current: true });
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found.map((p) => {
    const f = p.facts as { kind: string; period: string | null; category: string | null; amount: number; unit: string | null; label: string | null; tenancyId: number | null };
    return { id: p.id, kind: f.kind, period: f.period, category: f.category, amount: Number(f.amount), unit: f.unit, label: f.label, tenancyId: f.tenancyId, createdAt: (p.bookkeeping.createdAt as Date | null) ?? null };
  });
}

// ── What is on file for a property ──────────────────────────────────────────────

export type OnFile = {
  estimatedMonthly: Partial<Record<NnnCategory, Sourced>>;
  actualAnnual: Partial<Record<NnnCategory, Sourced>>;
  tenants: Array<{ label: string; unit: string | null; sharePct: number; source: string; tenancyId?: number | null }>;
  /** What each tenant paid for the period asked, one total each (newest per tenant). */
  paid: Array<{ unit: string | null; label: string | null; amount: number; source: string; tenancyId?: number | null }>;
  /** Every period any estimate, actual or payment was recorded for, newest first. */
  periods: string[];
  /** The rows each estimate and actual category is, by kind and the category as filed: what a later figure replaces. */
  ids: { estimate: Record<string, number>; actual: Record<string, number> };
};

/**
 * The figures on file for a building, from its current rows (newest first), for one period or all. Newest wins per
 * category, per tenant. Pure.
 */
export function onFileFrom(rows: EntryRow[], periodLabel: string | null): OnFile {
  const out: OnFile = { estimatedMonthly: {}, actualAnnual: {}, tenants: [], paid: [], periods: [], ids: { estimate: {}, actual: {} } };
  const seenUnits = new Set<string>();
  const seenPaid = new Set<string>();
  for (const row of [...rows].sort((a, b) => b.id - a.id)) {
    const when = dayOf(row);
    if (row.kind === "share") {
      const id = tenantKey(row);
      if (seenUnits.has(id)) continue; // newest share per unit wins
      seenUnits.add(id);
      out.tenants.push({
        label: row.label ?? (row.unit ? `${sayUnit(row.unit)}` : "the tenant"),
        unit: row.unit,
        sharePct: row.amount,
        source: `the share you recorded${when ? ` on ${when}` : ""}`,
        tenancyId: row.tenancyId,
      });
      continue;
    }
    const period = row.period ?? "";
    if (row.kind !== "estimate" && row.kind !== "actual" && row.kind !== "paid") continue;
    // parse-only: a period in our own list
    if (period && !out.periods.includes(period)) out.periods.push(period);
    if (periodLabel && period !== periodLabel) continue;
    if (row.kind === "paid") {
      const k = tenantKey(row);
      if (seenPaid.has(k)) continue; // newest per tenant wins
      seenPaid.add(k);
      out.paid.push({ unit: row.unit, label: row.label, amount: row.amount, tenancyId: row.tenancyId, source: `what you recorded they paid for ${period}${when ? ` on ${when}` : ""}` });
      continue;
    }
    const c = row.category ?? "";
    if (!c) continue;
    const into = row.kind === "estimate" ? out.estimatedMonthly : out.actualAnnual;
    if (into[sameCategoryIn(into, c)] !== undefined) continue; // newest wins, "cam" and "CAM" one expense
    into[c] = { amount: row.amount, source: `the ${row.kind} you recorded for ${period}${when ? ` on ${when}` : ""}` };
    out.ids[row.kind][c] = row.id;
  }
  out.tenants.sort((a, b) => (a.unit ?? a.label).localeCompare(b.unit ?? b.label));
  return out;
}

export async function chargesOnFile(businessId: number, propertyId: number, periodLabel: string | null): Promise<OnFile> {
  return onFileFrom(await currentEntries(businessId, propertyId), periodLabel);
}

// ── The reconciliation ──────────────────────────────────────────────────────────

/** A unit as the NNN notes keep it: one token, its label word taken out, upper case (nnn.ts unitOf). Pure. */
// parse-only: a unit designator's format (unit, suite) kept as the unit's key
const unitToken = (raw: unknown): string => String(raw ?? "").trim().replace(/^(?:unit|suite|ste\.?)\s*/i, "").replace(/\s+/g, "").toUpperCase();

/**
 * Payments and shares put on one footing by the building's tenancies (#3538), BY THE TENANCY'S ID (g9a, rule 14): a
 * payment or a share kept with its tenancyId takes that tenancy's unit and name; one kept by unit alone takes the name of
 * the one tenancy on that unit. A name is never matched to a tenancy. One payment per tenant (the newest; the others
 * named back to him when their figure differs). A tenancies read that fails is thrown: nothing is reconciled on it.
 */
export async function resolvePayments(businessId: number, propertyId: number, onFile: OnFile): Promise<{ tenants: OnFile["tenants"]; paid: OnFile["paid"]; differs: string[] }> {
  const { tenanciesOf } = await import("./propertyWork");
  const leases = ((await tenanciesOf(businessId, propertyId)) as Array<{ id: number; tenantName: string; unit: string | null }>)
    .map((t) => ({ id: t.id, name: t.tenantName, unit: unitToken(t.unit) }));
  const byId = new Map(leases.map((t) => [t.id, t] as const));
  const tenants = onFile.tenants.map((t) => {
    const lease = t.tenancyId != null ? byId.get(t.tenancyId) : undefined;
    if (lease) return { ...t, unit: t.unit ?? (lease.unit || null), label: lease.name || t.label };
    // resolver-ok: a tenant line's printed wording ("unit "), not a record
    if (!t.unit || !t.label || !t.label.toLowerCase().startsWith("unit ")) return t;
    const onUnit = leases.filter((x) => x.unit === unitToken(t.unit));
    return onUnit.length === 1 ? { ...t, label: onUnit[0].name } : t;
  });
  const seen = new Map<string, OnFile["paid"][number]>();
  const differs: string[] = [];
  for (const p of onFile.paid) {
    const lease = p.tenancyId != null ? byId.get(p.tenancyId) : undefined;
    const unit = p.unit ? unitToken(p.unit) : lease?.unit || null;
    const x = { ...p, unit, label: p.label ?? lease?.name ?? null };
    const key = tenantKey(x);
    const was = seen.get(key);
    // Newest first (chargesOnFile): the first kept; the same figure again counts once and is not said.
    if (was) { if (was.amount !== x.amount) differs.push(`${x.label ?? `unit ${x.unit}`}: ${fmtUsd(was.amount)} (used, the newer) and ${fmtUsd(x.amount)}`); continue; }
    seen.set(key, x);
  }
  return { tenants, paid: Array.from(seen.values()), differs };
}

export { tenantSaid };

/**
 * BY WHAT EACH TENANT PAID (#3523): every expense of the year, the building's total, then each tenant's share of it,
 * what they paid, and the balance. Every figure from the records; what is not on file is named. Pure.
 */
export function paidLines(r: NnnReconciliation): string[] {
  const bills = r.categories.filter((c) => c.actualAnnual !== null);
  const who = tenantSaid;
  return [
    `${r.propertyLabel}, ${r.periodLabel} triple-net reconciliation, by what each tenant paid.`,
    "",
    `Expenses for ${r.periodLabel}:`,
    ...bills.map((c) => `- ${c.category}: ${fmtUsd(c.actualAnnual as number)}`),
    `Total: ${fmtUsd(r.actualIncurredTotal)}.`,
    "",
    "Per tenant (share of the total, minus what they paid):",
    ...r.tenants.map((t) => t.unpaidUnknown
      ? `- ${who(t)} at ${t.sharePct}%: share ${fmtUsd(t.incurred)}; what they paid is not on file, so no balance.`
      : `- ${who(t)} at ${t.sharePct}%: share ${fmtUsd(t.incurred)}, paid ${fmtUsd(t.collected)}: ${settlementWords(t)}.`),
    "",
    `Collected from the tenants above: ${fmtUsd(r.estimatedCollectedTotal)}.`,
    ...(r.missing.length ? ["", `What I did NOT include: ${r.missing.join("; ")}.`] : []),
    "",
    `Every figure above is computed from what you recorded: the ${r.periodLabel} expenses, each tenant's share and what each paid.`,
  ];
}

function reconciliationCard(r: NnnReconciliation): ListCard {
  const rows = r.tenants.length
    ? r.tenants.map((t) => ({
        name: tenantSaid(t),
        meta: t.unpaidUnknown ? `${t.sharePct}% · share ${fmtUsd(t.incurred)}` : `${t.sharePct}% · ${t.paidRecorded ? "paid" : "collected"} ${fmtUsd(t.collected)} · share ${fmtUsd(t.incurred)}`,
        right: t.unpaidUnknown ? "paid not on file" : t.direction === "square"
          ? "square"
          : t.direction === "owed_by_tenant"
            ? `owes ${fmtUsd(Math.abs(t.difference))}`
            : `refund ${fmtUsd(t.difference)}`,
        tone: (t.unpaidUnknown ? "plain" : t.direction === "owed_by_tenant" ? "good" : t.direction === "owed_to_tenant" ? "gap" : "plain") as "good" | "gap" | "plain",
      }))
    : r.categories.filter((c) => c.counted).map((c) => ({
        name: c.category,
        meta: `estimated ${fmtUsd(c.estimatedAnnual as number)} · billed ${fmtUsd(c.actualAnnual as number)}`,
        right: `${(c.variance as number) >= 0 ? "+" : "-"}${fmtUsd(Math.abs(c.variance as number))}`,
        tone: ((c.variance as number) > 0 ? "warn" : "plain") as "warn" | "plain",
      }));
  return {
    kind: "list",
    title: `${r.propertyLabel}: ${r.periodLabel} triple-net reconciliation`,
    subtitle: `Estimated collected ${fmtUsd(r.estimatedCollectedTotal)} · bills ${fmtUsd(r.actualIncurredTotal)} · ${
      r.varianceTotal > 0 ? `under-collected by ${fmtUsd(r.varianceTotal)}` :
      r.varianceTotal < 0 ? `over-collected by ${fmtUsd(Math.abs(r.varianceTotal))}` : "exactly square"}`,
    rows,
    rightLabel: r.tenants.length ? "Year-end" : "Variance",
    ...(r.recommendedMonthlyTotal !== null
      ? { note: `Next year's estimate from these actuals: ${fmtUsd(r.recommendedMonthlyTotal)} a month in all.` }
      : {}),
    // No next step of ours on the card (audit category C, 10-06): the next move is Claude's to offer.
    agent: agentTypeFor("monthly_landlord_report"),
  };
}

export async function execReconcileNnn(biz: Biz, _args: Record<string, unknown>): Promise<string> {
  const properties = await listProperties(biz.id);
  if (!properties.length) {
    return "I don't have a property on this account yet, so there's nothing to reconcile.";
  }
  const picked = propertyForWrite(properties, _args?.propertyId, "");
  if ("ask" in picked) return picked.ask;
  const property = picked.found;

  // THE YEAR AND THE MONTHS ARE CLAUDE'S, TYPED (step 4, the owner's order 10-21): never the newest on file, never twelve by default.
  // parse-only: digits of Claude's own argument
  const yearArg = /^(20\d{2})$/.exec(String(_args?.year ?? "").trim())?.[1];
  const monthsArg = Number(String(_args?.months ?? "").trim());
  const monthsOk = Number.isInteger(monthsArg) && monthsArg >= 1 && monthsArg <= 12;
  if (!yearArg || !monthsOk) return `Nothing was reconciled for ${property.address}: not given: ${[!yearArg ? "the year" : "", !monthsOk ? "the months billed" : ""].filter(Boolean).join(" and ")}.`;
  let all: OnFile;
  try { all = await chargesOnFile(biz.id, property.id, null); }
  catch (e) { return `The triple-net figures on file for ${property.address} could not be read just now, so nothing was reconciled (${failedWords(e)}).`; }
  const periodLabel = yearArg;
  if (!all.periods.length) return `Nothing is recorded for ${property.address}, no estimates and no bills, so there is nothing to reconcile.`;
  const onFile = onFileFrom((await currentEntries(biz.id, property.id)), periodLabel);
  // A PAYMENT IS ITS TENANCY'S, BY THE TENANCY'S ID (#3538; g9a): kept with its tenancyId it is on that tenancy's unit; a
  // share kept by unit alone takes that tenancy's name. No name is matched to a tenancy. The same payment twice counts once.
  let sameNow: Awaited<ReturnType<typeof resolvePayments>>;
  try { sameNow = await resolvePayments(biz.id, property.id, onFile); }
  catch (e) { return `The tenancies at ${property.address} could not be read just now, so nothing was reconciled (${failedWords(e)}).`; }
  onFile.tenants = sameNow.tenants;
  onFile.paid = sameNow.paid;

  const months = monthsArg;

  const r = reconcileNnn({
    propertyLabel: property.address,
    periodLabel,
    months,
    estimatedMonthly: onFile.estimatedMonthly,
    actualAnnual: onFile.actualAnnual,
    tenants: onFile.tenants,
    paid: onFile.paid,
  });

  // THE REFUSAL. Not a caveat on a number, no number at all.
  if (!r.complete) {
    const haveEst = categoriesIn(onFile.estimatedMonthly);
    const haveAct = categoriesIn(onFile.actualAnnual);
    if (onFile.paid.length) {
      return [
        `I can't reconcile ${property.address} for ${periodLabel} by what each tenant paid: ${!haveAct.length ? `no ${periodLabel} expenses are on file` : "no tenant with a share on file has a payment on file"}, and I'm not going to fill either in.`,
        haveAct.length ? `Expenses on file: ${haveAct.map((c) => `${c} ${fmtUsd(onFile.actualAnnual[c]!.amount)}`).join(", ")}.` : "",
        `Paid on file: ${onFile.paid.map((x) => `${x.unit ? `unit ${x.unit}` : x.label} ${fmtUsd(x.amount)}`).join(", ")}.`,
        `Shares on file: ${onFile.tenants.length ? onFile.tenants.map((t) => `${t.unit ? `unit ${t.unit}` : t.label} ${t.sharePct}%`).join(", ") : "none"}.`,
      ].filter(Boolean).join("\n");
    }
    return [
      `I can't reconcile ${property.address} for ${periodLabel}, not one category has both halves on file, and I'm not going to estimate the missing side of a tenant's bill.`,
      haveEst.length
        ? `Estimates on file: ${haveEst.map((c) => `${c} ${fmtUsd(onFile.estimatedMonthly[c]!.amount)} a month`).join(", ")}.`
        : `No estimates on file at all.`,
      haveAct.length
        ? `Actual bills on file: ${haveAct.map((c) => `${c} ${fmtUsd(onFile.actualAnnual[c]!.amount)}`).join(", ")}.`
        : `No actual bills on file at all.`,
      // Only the half that is actually missing for a category the owner charges. A
      // building that does not pass insurance through has no insurance line to miss.
      `Missing: ${[
        ...haveEst.filter((c) => onFile.actualAnnual[c] === undefined).map((c) => `the ${periodLabel} ${c} bill`),
        ...haveAct.filter((c) => onFile.estimatedMonthly[c] === undefined).map((c) => `the ${c} estimate`),
      ].join(", ") || "the other half of every category"}.`,
    ].join("\n");
  }

  const counted = r.categories.filter((c) => c.counted);
  if (r.byPaid) {
    const lines = paidLines(r);
    handOffCard(reconciliationCard(r));
    // THE STATEMENTS (#3524): one for each tenant whose payment is on file, and the owner's summary, filed private.
    const filed = await (await import("./nnnStatement")).fileNnnStatements(biz.id, r, property.id);
    // Two different payments on file for one tenant: the newer is used, and both are said (never a silent pick).
    const twice = sameNow.differs.length ? [`Two different payments are on file for: ${sameNow.differs.join("; ")}.`] : [];
    return [...lines, ...twice, "", ...filed].join("\n");
  }
  const direction = r.varianceTotal > 0
    ? `under-collected by ${fmtUsd(r.varianceTotal)}, the bills came in higher than the estimates`
    : r.varianceTotal < 0
      ? `over-collected by ${fmtUsd(Math.abs(r.varianceTotal))}, the estimates took more than the bills came to`
      : `exactly square`;

  const lines = [
    `${property.address}, ${periodLabel} triple-net reconciliation, over ${r.months} months.`,
    "",
    ...counted.map((c) =>
      `- ${c.category}: ${fmtUsd(c.estimatedMonthly as number)} a month estimated x ${r.months} = ${fmtUsd(c.estimatedAnnual as number)} collected; ` +
      `bills came to ${fmtUsd(c.actualAnnual as number)}; ${(c.variance as number) === 0 ? "square" : (c.variance as number) > 0 ? `${fmtUsd(c.variance as number)} short` : `${fmtUsd(Math.abs(c.variance as number))} over`}. ` +
      `Next year: ${fmtUsd(c.recommendedMonthly as number)} a month.`),
    "",
    `Estimated collected ${fmtUsd(r.estimatedCollectedTotal)} against ${fmtUsd(r.actualIncurredTotal)} of actual bills: ${direction}.`,
    ...(r.tenants.length
      ? ["", "Per tenant:",
         ...r.tenants.map((t) =>
           `- ${tenantSaid(t)} at ${t.sharePct}%: collected ${fmtUsd(t.collected)}, share of the bills ${fmtUsd(t.incurred)}: ${settlementWords(t)}.`)]
      : []),
    ...(r.recommendedMonthlyTotal !== null
      ? ["", `From these actuals, next year's estimate is ${fmtUsd(r.recommendedMonthlyTotal)} a month in all` +
          `${counted.length ? ` (${counted.map((c) => `${c.category} ${fmtUsd(c.recommendedMonthly as number)}`).join(", ")})` : ""}.`]
      : []),
    ...(r.missing.length ? ["", `What I did NOT include: ${r.missing.join("; ")}.`] : []),
    "",
    `Every figure above is computed from what you recorded: ${counted.map((c) => `${c.category} from ${c.estimateSource} and ${c.actualSource}`).join("; ")}.`,
  ];

  handOffCard(reconciliationCard(r));

  await insertFeedItem({
    businessId: biz.id,
    feedType: "task_update",
    agentType: agentTypeFor("monthly_landlord_report"),
    content: `🧾 Reconciled the ${periodLabel} triple net at ${property.address}: ${fmtUsd(r.estimatedCollectedTotal)} collected against ${fmtUsd(r.actualIncurredTotal)} of bills: ${direction}.`,
    metadata: { link: "/task-queue", cta: "Open your list" },
  } as never).catch((e) => backgroundWriteFailed("the reconciliation note in the feed", e));

  return lines.join("\n");
}
