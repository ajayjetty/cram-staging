/**
 * CALCULATE: EXACT MONEY MATH ON SAVED FIGURES, THE ONE MODEL-FACING CALCULATION TOOL (step 4, the owner's order 10-21: "keep exact
 * arithmetic and reusable mathematical functions; remove duplicate calculation tools and embedded business-decision logic").
 * Claude names the calculation and everything it runs on: the records by their #ids, the round, the year, the months, the size.
 * Code does the arithmetic and answers each figure with what it was worked from; a figure not on file is named, never filled
 * in, and nothing is chosen here that Claude did not pass.
 *
 *   om_rerun            a memorandum's figures re-run under his own assumptions          buyWork.execRerunNumbers (rerun.ts)
 *   nnn_reconciliation  one building's triple-net year: estimated against billed, or     nnnWork.execReconcileNnn (nnn.ts)
 *                       each tenant's share against what they paid; statements filed
 *   lease_rent_by_year  a kept lease's rent each lease year from its stored yearly rise,   entities/leaseYears.rentYears and
 *                       and the coming dates its terms set                               leaseTerms.datesOf
 *   deal_over_term      one round's terms (the round Claude names): the rate over the      listingOffers.comparable, overTerm
 *                       whole term with the free months taken out, and the rent over
 *                       the whole term in dollars
 *   (listing_rent_month is gone: what spaces cost side by side is compare, match.ts; the plan 11-02, step 8)
 *                       (rent plus operating costs by its basis), the working, term, free
 *                       rent, direct or sublease; the cheapest of the full totals (Stable 1.0 item 6)
 *
 * Writes only what the reconciliation always wrote (its statements, filed private, and the feed line); every other one reads.
 */
import { z } from "zod";
import { defineCapability, ref } from "../../../capabilities/define";
import { brokerageRun } from "./call";
import { OM_CLAIMS } from "./market";

const CALCULATIONS = ["om_rerun", "nnn_reconciliation", "lease_rent_by_year", "deal_over_term"] as const;
type Calculation = (typeof CALCULATIONS)[number];

type Biz = { id: number; name: string; timezone: string };

// ── lease_rent_by_year ──────────────────────────────────────────────────────────────────────────────────────────

/** The kept lease the call names: a tenant's (tenancyId) or a client's on a deal (dealId), with whose it is. */
async function keptLease(biz: Biz, input: Record<string, unknown>): Promise<{ lease: import("../leaseRecordStore").LeaseRecord; whose: string } | { say: string }> {
  const tenancyId = typeof input.tenancyId === "number" ? input.tenancyId : null;
  const dealId = typeof input.dealId === "number" ? input.dealId : null;
  if (tenancyId != null) {
    const { tenancyById } = await import("../tenancyStore");
    const t = await tenancyById(biz.id, tenancyId);
    if (!t) return { say: "That tenant is not on file. Nothing was worked out." };
    const label = /* rule4-ok: the words said in place of a name not on file, never stored as a value */ (await (await import("../deals")).getProperty(biz.id, t.propertyId))?.address ?? "the building";
    const kept = (t.terms ?? null) as import("../leaseRecordStore").LeaseRecord | null;
    if (!kept) return { say: `No lease has been read for ${t.tenantName} at ${label}, so there is nothing to work out.` };
    return { lease: kept, whose: `${t.tenantName} at ${label}` };
  }
  if (dealId != null) {
    const { getDeal } = await import("../deals");
    const { clientOf, planForDeal } = await import("../followUpRules");
    const deal = await getDeal(biz.id, dealId);
    if (!deal) return { say: "That deal is not on the record. Nothing was worked out." };
    const who = await clientOf(biz.id, deal as never);
    const running = await planForDeal(biz.id, deal.id, who ? who.contactId : undefined);
    const kept = (running?.plan.lease ?? null) as import("../leaseRecordStore").LeaseRecord | null;
    const name = who?.client ?? deal.title;
    if (!kept) return { say: `No lease has been read for ${name} on ${deal.title}, so there is nothing to work out.` };
    return { lease: kept, whose: `${name} at ${who?.place ?? deal.title}` };
  }
  return { say: "Which lease? Nothing was worked out: tenancyId (a tenant's lease) or dealId (a client's lease on a deal)." };
}

async function leaseRentByYear(biz: Biz, input: Record<string, unknown>): Promise<string> {
  const found = await keptLease(biz, input);
  if ("say" in found) return found.say;
  const { rentByYear, rentYears } = await import("../entities/leaseYears");
  const { datesOf, todayIn } = await import("../leaseTerms");
  const { leaseDaySaid } = await import("../../../../shared/leaseDaySaid");
  const terms = found.lease.terms;
  const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const years = rentYears(terms);
  const said = rentByYear(terms);
  const lines: string[] = [];
  if (years.length) {
    const worked = years.find((y) => y.worked)?.worked?.from ?? [...(terms.rentSteps ?? [])].filter((s) => !s.replacedBy && s.figures?.yearlyRisePct).pop();
    lines.push(`**Rent each lease year, ${found.whose}**, worked out from the kept terms (not written in the lease):`);
    years.forEach((y, i) => lines.push(`- ${said[i]}${y.worked ? ` (${money(y.worked.from.figures!.amount)} x ${1 + y.worked.pct / 100} for ${y.worked.rises} yearly rise${y.worked.rises === 1 ? "" : "s"}, to the cent)` : " (the lease's own step)"}`));
    if (worked?.figures) {
      lines.push("", `Worked from: the step from ${leaseDaySaid(worked.from)} at ${money(worked.figures.amount)} a ${worked.figures.per}, rising ${worked.figures.yearlyRisePct}% a year, compounded, until the lease ends on ${leaseDaySaid(terms.end?.on ?? "")}.`);
    }
  } else {
    const steps = (terms.rentSteps ?? []).filter((s) => !s.replacedBy);
    const why = !steps.some((s) => s.figures?.yearlyRisePct) ? "no rent step kept on it has a yearly rise as a figure"
      : !terms.end?.on ? "its end is not kept as a day"
      : "the step with the yearly rise has no day kept";
    lines.push(`No year-by-year rent is worked out for ${found.whose}: ${why}.`);
    if (steps.length) lines.push("The rent steps kept:", ...steps.map((s) => `- from ${leaseDaySaid(s.from)}: ${s.figures?.amount ? `${money(s.figures.amount)} a ${s.figures.per}` : s.value}`));
  }
  const dates = datesOf(terms, todayIn(biz));
  if (dates.length) {
    lines.push("", "Coming dates the terms set:");
    for (const d of dates) {
      const opt = d.kind === "optionNotice" ? (d.from as { noticeBy?: string; noticeDays?: number } | undefined) : undefined;
      const how = opt && !opt.noticeBy && opt.noticeDays && terms.end?.on ? ` (the lease's end, ${leaseDaySaid(terms.end.on)}, less ${opt.noticeDays} days)` : "";
      lines.push(`- ${d.what} on ${leaseDaySaid(d.on)}${d.after ? `: ${d.after}` : ""}${how}`);
    }
  }
  return lines.join("\n");
}

// ── deal_over_term ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * ONE ROUND'S TERMS OVER THE TERM: the round Claude names by its #id, its terms as they stand at that round (the deal's rounds
 * folded to it: each round carries the terms before it that it did not change). The size is the round's own premises figure, or
 * the size Claude passes (sizeSf, from the record it chose); none is looked up here.
 */
async function dealOverTerm(biz: Biz, input: Record<string, unknown>): Promise<string> {
  const roundId = typeof input.roundId === "number" ? input.roundId : null;
  if (roundId == null) return "Which round? Nothing was worked out: roundId, the round of terms by its #id.";
  const { dealOfVersion, foldRounds, listVersions } = await import("../dealTerms");
  const dealId = await dealOfVersion(biz.id, roundId);
  if (dealId == null) return "That round of terms is not on file. Nothing was worked out.";
  const { getDeal } = await import("../deals");
  const deal = await getDeal(biz.id, dealId);
  if (!deal) return "That round's deal is not on the record. Nothing was worked out.";
  const { PURCHASE_KINDS } = await import("../entities/vocabularies");
  if ((PURCHASE_KINDS as readonly string[]).indexOf(deal.kind) >= 0) return `${deal.title} is a purchase: there is no rent over a term to work out.`;
  const round = foldRounds(await listVersions(biz.id, deal.id), deal.kind).find((r) => (r as { id?: number }).id === roundId);
  if (!round) return "That round of terms is not on file. Nothing was worked out.";
  const terms = Object.fromEntries(Object.entries(round.fullTerms).filter(([, v]) => String(v ?? "").trim())) as Record<string, string>;
  const figures = round.fullFigures ?? {};
  const { comparable, overTerm } = await import("../listingOffers");
  const { months, ratePerSfMonth, squareFeet } = await import("../termFigures");
  // THE SIZE: the one Claude passes, else the deal's own, read through the listing it is on by its #id (RC1, Flow 11: "what would it
  // cost per month" was worked out over the term only, the deal's 4,100 SF not taken).
  const passed = typeof input.sizeSf === "number" && input.sizeSf > 0 ? input.sizeSf : null;
  const onDeal = passed == null ? (await (await import("../entities/dealWrites")).dealRec(biz.id, deal.id))?.spaceSf ?? null : null;
  const sizeSf = passed ?? (typeof onDeal === "number" && onDeal > 0 ? onDeal : null);
  const cmp = comparable(terms, figures);
  const total = overTerm(terms, figures, sizeSf, false, false, passed != null ? "the size given" : "the deal's size, from its listing");
  const lines = [`**${deal.title}, round ${(round as { version?: number }).version ?? ""}**, worked out here, not kept on the deal:`];
  // A MONTH OF BASE RENT: the rate per SF a month times the size, to the cent, for a month rent is paid.
  const rate = ratePerSfMonth(figures.baseRate);
  if (rate != null && sizeSf != null) lines.push(`- A month of base rent at ${sizeSf.toLocaleString("en-US")} SF: $${(Math.round(rate * sizeSf * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, in each month rent is paid.`);
  if (cmp) lines.push(`- Over the term: ${cmp.how}.`);
  if (total) lines.push(`- Rent over the whole term: ${total.how}. Over its ${total.months} months that is ${total.perYear} a year on average.`);
  if (!cmp || !total) {
    // What the arithmetic lacks, from the figures on the round (the same conditions comparable and overTerm hold to).
    const steps = String(terms.annualIncrease ?? "").trim();
    const term = months(figures.term), free = months(figures.freeRent);
    const missing: string[] = [];
    if (steps) missing.push(`the rent steps up over the term (${steps}), so no one rate covers it`);
    else {
      if (ratePerSfMonth(figures.baseRate) == null) missing.push("no rate per SF as a figure");
      if (term == null) missing.push("no term in months or years as a figure");
      if (!cmp && term != null) {
        if (!String(terms.freeRent ?? "").trim()) missing.push("no free rent is on the round, so the rate over the term is the rate itself");
        else if (free == null || free <= 0) missing.push("the free rent has no months as a figure");
        else if (free >= term) missing.push("the free months are not fewer than the term");
      }
      const premises = String(terms.premises ?? "").trim();
      if (!total && (premises ? squareFeet(figures.premises) == null : sizeSf == null)) missing.push(premises ? "the premises have no size in SF as a figure" : "no size in SF on the round, and none was given");
    }
    if (missing.length) lines.push(`- Not worked out${cmp || total ? " for the rest" : ""}: ${missing.join("; ")}.`);
  }
  return lines.join("\n");
}


// ── The capability ──────────────────────────────────────────────────────────────────────────────────────────────

const CALCULATE = defineCapability({
  name: "calculate",
  answers: "strategy",
  label: "Working out the figures",
  module: "realestate",
  catalog: "Use when the owner wants exact money figures worked out from what is on file: a memorandum re-run, a triple-net year reconciled, a lease's rent each year, a round's rent over its term.",
  input: {
    calculation: z.enum(CALCULATIONS),
    memorandumId: ref("upload?"),
    claims: OM_CLAIMS.optional(),
    assumptions: z.array(z.object({
      kind: z.enum(["vacancyPct", "rentPerSf", "capPct", "price"]),
      value: z.union([z.number(), z.string()]),
    })).optional(),
    propertyId: ref("property?"),
    year: z.number().int().min(2000).max(2099).optional(),
    months: z.number().int().min(1).max(12).optional(),
    tenancyId: ref("tenancy?"),
    dealId: ref("deal?"),
    roundId: ref("termsRound?"),
    sizeSf: z.number().positive().optional(),
  },
  tier: "record",
  why: "Arithmetic on his own figures; the reconciliation files each paying tenant's statement privately; nothing is sent",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const calc = input.calculation as Calculation;
    if (calc === "om_rerun") return (await import("../buyWork")).execRerunNumbers(biz, input, ctx.said);
    if (calc === "nnn_reconciliation") return (await import("../nnnWork")).execReconcileNnn(biz, input);
    if (calc === "lease_rent_by_year") return leaseRentByYear(biz, input);
    return dealOverTerm(biz, input);
  }),
});

/** The calculation group: one capability. */
export const CALCULATE_CAPABILITIES = [CALCULATE];
