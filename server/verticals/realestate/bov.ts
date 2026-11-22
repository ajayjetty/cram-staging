/**
 * The Broker Opinion of Value, the document that WINS the listing.
 *
 * Different in kind from the offering memorandum. An OM markets a property the broker
 * already has. A BOV is produced speculatively, usually unpaid, to persuade an owner
 * to list with him. Research ranks it behind only the OM for effort, and it sits
 * directly upstream of every commission that follows. Making him able to produce
 * three a week instead of one is revenue, not time saved.
 *
 * Two rules govern this file:
 *  1. EVERY FIGURE IS COMPUTED (server/deliverables/valuation.ts). The model writes
 *     the reasoning around numbers it is handed and is told it may not produce a
 *     figure of its own. A hallucinated value here could cost a broker his licence.
 *  2. IT IS NOT AN APPRAISAL and says so, prominently. See BOV_DISCLAIMER.
 */
import { invokeLLM } from "../../_core/llm";
import type { Finding } from "../../deliverables/publish";
import { formatVoiceProfile, voiceProfileOf, type VoiceColumns } from "../../voiceProfile";
import { FAIR_HOUSING_RULES } from "../../fairHousing";
import { optionalRead } from "../../notRead";
import { enrichAddress, type Enrichment } from "../../deliverables/enrichment";
import { fmtInt, marketRows } from "./offeringMemorandum";
import {
  DEFAULT_ASSUMPTIONS, incomeApproach, reconcile, salesApproach,
  type Assumptions, type Comp, type IncomeApproach, type SalesApproach, type ValueRange,
} from "./valuation";

export type BOVInputs = {
  propertyName: string;
  address: string;
  ownerName?: string | null;
  propertyType?: string | null;      // retail, office, industrial, multifamily
  buildingSf?: number | null;
  landSf?: number | null;
  yearBuilt?: string | null;
  occupancyPct?: number | null;
  tenantCount?: number | null;
  /** Income, at in-place or market rents. */
  grossScheduledIncome?: number | null;
  expenseRecoveries?: number | null;
  otherIncome?: number | null;
  operatingExpenses?: number | null;
  /** Cap rates the broker wants to show. Defaults bracket the comps when absent. */
  capRates?: number[] | null;
  comps?: Comp[];
  assumptions?: Partial<Assumptions> | null;
  /** WHICH income stream is being capitalised. Required: an unlabelled NOI is the
   *  most criticised failing in a BOV. */
  noiBasis?: NoiBasis | null;
  /** The opinion's effective date. An opinion of value without one is indefensible. */
  effectiveDate?: string | null;
  /** Aspirational list price, distinct from where the market is expected to clear.
   *  Above the range top it must carry a reason (see composeBov). */
  recommendedListPrice?: number | null;
  listPriceRationale?: string | null;
  /** Anything the broker wants reflected, condition, deferred maintenance, upside. */
  notes?: string | null;
};

export type BOVSections = {
  /**
   * The text the publish gate should read before this is published.
   *
   * Declared by the composer, never guessed at, and with no default: a gate that read the
   * whole document would flag the firm's own standing clauses and be switched off within
   * a week. See server/deliverables/publish.ts.
   */
  checkText: string;
  /** Sentences that call it an appraisal, flagged for the publish gate, never cut (Improvement 34). */
  legalFlags?: Finding[];
  cover: {
    title: string; address: string; preparedFor: string | null;
    valueLine: string; effectiveDate: string | null;
  };
  valueRange: ValueRange;
  /** Aspirational ask beside the expected clearing range, the way brokers pitch it. */
  recommendedListPrice: number | null;
  listPriceRationale: string | null;
  noiBasis: NoiBasis;
  summary: string;
  propertyFacts: Array<{ label: string; value: string }>;
  income: IncomeApproach | null;
  assumptions: Assumptions;
  sales: SalesApproach | null;
  capRateNote: string;
  positioning: string;
  marketOverview: Array<{ label: string; value: string; note?: string }>;
  disclaimer: string;
};

/**
 * What keeps this a broker's opinion rather than an unlicensed appraisal.
 *
 * Cal. Bus. & Prof. Code § 11302(b) lets a licensed broker give an opinion of value
 * in the ordinary course of brokerage business WITHOUT an appraiser licence, on one
 * express statutory condition: the opinion shall not be referred to as an appraisal.
 * That is a prohibition, not a style note, which is why appraisalFlags() exists.
 *
 * California mandates no verbatim disclaimer text (unlike North Carolina and Texas),
 * so this is composed from N.C. G.S. § 93A-83's statutory language plus the standard
 * limiting conditions. The disclosure of interest in the final paragraph is the one
 * most tools omit and the first thing a plaintiff's lawyer would reach for: the
 * broker has a contemplated interest by definition, because the document exists to
 * win the listing.
 */
export const BOV_DISCLAIMER_PARAGRAPHS = [
  "This is a Broker's Opinion of Value prepared by a licensed real estate broker in the ordinary course of brokerage business. It is not an appraisal of the market value of the property and may not be used in lieu of one. If an appraisal is desired, the services of a licensed or certified appraiser should be obtained.",
  "This opinion may not be used by any party as the primary basis to determine the value of a parcel of, or interest in, real property for a mortgage loan origination, including first and second mortgages, refinances, or equity lines of credit, and is not intended for use in any federally related transaction, or for litigation, tax, estate, or financial reporting purposes.",
  "This opinion is effective only as of the date stated above. It is based on information supplied by the owner and on third-party sources believed reliable but not independently verified. It assumes marketable title, no undisclosed environmental conditions, no deferred maintenance beyond that noted, compliance with applicable zoning and building codes, and no undisclosed leases or encumbrances. No engineering, environmental, survey or legal review has been performed.",
  "Disclosure of interest: this opinion has been prepared in connection with a proposed listing engagement, and the preparer has a contemplated interest in the subject property as prospective listing broker.",
];

export const BOV_DISCLAIMER = BOV_DISCLAIMER_PARAGRAPHS.join("\n\n");

/**
 * THE SENTENCES THAT CALL THIS AN APPRAISAL, FLAGGED. A broker's opinion of value may not be called an appraisal
 * (California B&P 11302(b)), while a sentence saying it is NOT one is the lawful use. Telling them apart is meaning, so
 * the model reads the draft and answers in typed fields. If it did not read it (no model, a failed call), the draft is
 * held all the same: an unchecked document is never treated as a clean one.
 */
const APPRAISAL_CHECK_SCHEMA = { name: "appraisal_check", strict: true, schema: {
  type: "object", additionalProperties: false, required: ["checked", "sentences"],
  properties: {
    checked: { type: "boolean", description: "true once you have read every sentence" },
    sentences: { type: "array", items: { type: "string" }, description: "Each sentence, word for word, that presents this document as an appraisal. Leave out a sentence that says it is not one." },
  },
} };

const appraisalFinding = (match: string, why: string): Finding => ({
  severity: "block", match: match.trim().slice(0, 240), category: "not_an_appraisal", why, suggestion: "Call it an opinion of value.",
});

export async function appraisalFlags(prose: string): Promise<Finding[]> {
  if (!prose.trim()) return [];
  const notRead = appraisalFinding(prose, "This draft could not be checked for being called an appraisal, so it is held for you to read (California B&P 11302(b)).");
  try {
    const res = await invokeLLM({ factsOnly: true, outputSchema: APPRAISAL_CHECK_SCHEMA,
      messages: [{ role: "system", content: "You check a broker's opinion of value. List each sentence that presents the document as an appraisal. A sentence stating that it is not an appraisal is allowed and is not listed." }, { role: "user", content: prose }],
    } as never);
    const said = JSON.parse(String((res as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0]?.message?.content ?? "")) as { checked?: unknown; sentences?: unknown }; // parse-only: the typed answer
    if (said.checked !== true || !Array.isArray(said.sentences)) return [notRead];
    return said.sentences.map((x) => appraisalFinding(String(x), "A broker's opinion of value may not be called an appraisal (California B&P 11302(b))."));
  } catch (e) {
    console.warn(`[bov] the appraisal check could not run: ${(e as Error)?.message}`);
    return [notRead];
  }
}

/** Which income stream was capitalised. Unlabelled NOI is the most criticised
 *  failing in a BOV, so this is required and printed beside every value. */
export type NoiBasis = "in_place" | "stabilized" | "pro_forma";

export const NOI_BASIS_LABEL: Record<NoiBasis, string> = {
  in_place: "In-place (trailing 12 months)",
  stabilized: "Stabilized",
  pro_forma: "Pro forma",
};

/** Cap rates to show when the broker names none: bracket the comps, else a default band. */
export function defaultCapRates(sales: SalesApproach | null): number[] {
  const indicated = sales?.indicatedCapRatePct;
  if (indicated && indicated > 0) {
    return [
      Math.round((indicated - 0.25) * 100) / 100,
      indicated,
      Math.round((indicated + 0.25) * 100) / 100,
    ].filter((c) => c > 0);
  }
  return [];
}

export function propertyFacts(i: BOVInputs): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  const push = (label: string, v: string | number | null | undefined, suffix = "") => {
    if (v === null || v === undefined || v === "") return;
    out.push({ label, value: typeof v === "number" ? `${fmtInt(v)}${suffix}` : String(v) });
  };
  push("Property type", i.propertyType);
  push("Rentable area", i.buildingSf ?? null, " SF");
  push("Parcel", i.landSf ?? null, " SF");
  push("Year built", i.yearBuilt);
  if (i.occupancyPct !== null && i.occupancyPct !== undefined) out.push({ label: "Occupancy", value: `${i.occupancyPct}%` });
  push("Tenants", i.tenantCount ?? null);
  return out;
}

export function buildBovPrompt(
  biz: { name: string } & VoiceColumns,
  inputs: BOVInputs,
  range: ValueRange,
  income: IncomeApproach | null,
  sales: SalesApproach | null,
  e: Enrichment,
): string {
  const voice = voiceProfileOf(biz);
  const facts: string[] = [
    `Property: ${inputs.propertyName}`,
    `Address: ${inputs.address}`,
    `Indicated value range: $${fmtInt(range.low)} to $${fmtInt(range.high)}`,
    `Basis: ${range.basis.join(" and ")}`,
  ];
  if (inputs.propertyType) facts.push(`Type: ${inputs.propertyType}`);
  if (inputs.buildingSf) facts.push(`Rentable area: ${fmtInt(inputs.buildingSf)} SF`);
  if (inputs.occupancyPct != null) facts.push(`Occupancy: ${inputs.occupancyPct}%`);
  if (income?.netOperatingIncome != null) facts.push(`Net operating income: $${fmtInt(income.netOperatingIncome)}`);
  if (income?.valueAtCap.length) {
    facts.push(`Capitalised: ${income.valueAtCap.map((v) => `${v.capRatePct}% → $${fmtInt(v.value)}`).join("; ")}`);
  }
  if (sales?.comps.length) {
    facts.push(`Comparable sales: ${sales.comps
      .filter((c) => c.adjustedPricePerSf)
      .map((c) => `${c.address} at $${fmtInt(c.adjustedPricePerSf!)}/SF${c.saleDate ? ` (${c.saleDate})` : ""}`)
      .join("; ")}`);
  }
  if (sales?.indicatedCapRatePct) facts.push(`Comparable cap rates average ${sales.indicatedCapRatePct}%`);
  if (e.demographics?.medianHouseholdIncome) facts.push(`Area median household income: $${fmtInt(e.demographics.medianHouseholdIncome)}`);
  if (e.anchors.length) facts.push(`Nearby: ${e.anchors.map((a) => a.name).join(", ")}`);
  if (inputs.notes?.trim()) facts.push(`Broker notes: ${inputs.notes.trim()}`);

  return `You are ${biz.name}, a commercial real estate broker, writing two sections of a BROKER OPINION OF VALUE for the owner of this property.

COMPUTED FIGURES AND VERIFIED FACTS: these are the only facts you have:
${facts.join("\n")}
${voice ? `\n${formatVoiceProfile(voice)}\n` : ""}
Write:
1. SUMMARY: 110-150 words. What the property is, what it is worth and why, in the owner's terms. Reference the approaches that produced the range. Confident, not salesy.
2. POSITIONING: 70-100 words. How you would take it to market and who the likely buyer is. This is the part that wins the listing, so it must sound like someone who has done it before, not like a brochure.

ABSOLUTE RULES:
- You may NOT produce any number that is not listed above. Not a value, not a rate, not a projection, not a timeline. Numbers are computed elsewhere and handed to you.
- Do not guarantee a sale price, a timeline, or a return.
- Do not describe the owner, the tenants, or any likely occupant by any personal characteristic.
- No bracketed placeholders. No bullet points. No em-dashes.

Respond with ONLY a JSON object, no code fences:
{"summary": "...", "positioning": "..."}`;
}

export function parseBovProse(raw: string): { summary: string; positioning: string } | null {
  if (!raw) return null;
  // parse-only: strips markdown fences around model JSON
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    const o = JSON.parse(text.slice(start, end + 1));
    const summary = typeof o.summary === "string" ? o.summary.trim() : "";
    if (!summary) return null;
    return { summary, positioning: typeof o.positioning === "string" ? o.positioning.trim() : "" };
  } catch {
    return null;
  }
}


// ─── The composer ───────────────────────────────────────────────────────────────

export async function composeBov(
  biz: { id?: number; name: string } & VoiceColumns,
  inputs: BOVInputs,
): Promise<BOVSections | null> {
  const assumptions: Assumptions = { ...DEFAULT_ASSUMPTIONS, ...(inputs.assumptions ?? {}) };
  // None typed in: the closed sales from his comps exports in the property's town, each with its day (Improvement 58).
  if (!inputs.comps?.length && biz.id) {
    const onFile = await (await import("./compsStore")).saleCompsForAddress(biz.id, inputs.address);
    if (onFile.length) inputs = { ...inputs, comps: onFile };
  }
  const sales = inputs.comps?.length ? salesApproach(inputs.comps, inputs.buildingSf ?? null) : null;

  // Cap rates: the broker's, else bracketing what his own comps indicate. We never
  // invent a market cap rate out of nothing, with no comps and no stated rates the
  // income approach simply does not run.
  const capRates = (inputs.capRates?.length ? inputs.capRates : defaultCapRates(sales)) ?? [];

  const income = capRates.length
    ? incomeApproach(
        {
          grossScheduledIncome: inputs.grossScheduledIncome ?? null,
          expenseRecoveries: inputs.expenseRecoveries,
          otherIncome: inputs.otherIncome,
          operatingExpenses: inputs.operatingExpenses,
          buildingSf: inputs.buildingSf,
        },
        capRates,
        assumptions,
      )
    : null;

  const valueRange = reconcile(income, sales);
  if (!valueRange) return null; // nothing to value: say so rather than invent a number

  // Area facts from outside services: optional by design, named when missing.
  const enrichment = (await enrichAddress(inputs.address).catch((e) => optionalRead("the area facts for the address", e))) ?? ({
    coords: null, demographics: null, traffic: null, anchors: [], fetchedAt: new Date().toISOString(),
  } as Enrichment);

  // The summary and the positioning are Claude's to write. A failed call throws as it is,
  // and a reply without them is an error too: a BOV missing its prose is never built.
  const res = await invokeLLM({ factsOnly: true,
    messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "user", content: buildBovPrompt(biz, inputs, valueRange, income, sales, enrichment) }],
  } as any);
  const raw = ((res as any)?.choices?.[0]?.message?.content ?? "") as string;
  const prose = parseBovProse(raw);
  if (!prose || !prose.positioning) {
    throw new Error(`The opinion of value was not built: Claude's reply had no ${prose ? "positioning" : "summary"}. Its reply was: ${raw.trim().slice(0, 300) || "(empty)"}`);
  }


  // The prose as Claude wrote it (the owner, 10-05: no figure is checked by reading words); the BOV is his to read before it goes.
  const summary = prose.summary;
  const positioning = prose.positioning;
  const legalFlags = [...(await appraisalFlags(summary)), ...(await appraisalFlags(positioning))];

  // The narrative only: the disclaimer is required text we must not flag.
  const checkText = [summary, positioning].filter(Boolean).join("\n\n");

  // The day he gave, else his own today (entities/hisDay.ts daySaidOf; the desk's ruling 11-02); none with no time zone on file, said as none.
  const effectiveDate = inputs.effectiveDate ? inputs.effectiveDate.slice(0, 10) : biz.id != null ? await (await import("../../entities/hisDay")).daySaidOf(biz.id) : null;
  const noiBasis: NoiBasis = /* rule4-ok: the valuation's basis when none is asked; the opinion states its basis */ inputs.noiBasis ?? "in_place";

  // A list price above the top of the range needs a stated reason, the documented
  // criticism of BOVs is exactly an unjustified ask above the indicated range.
  const listPrice = inputs.recommendedListPrice ?? null;
  const needsReason = listPrice !== null && listPrice > valueRange.high;
  const listPriceRationale = needsReason
    ? (inputs.listPriceRationale?.trim() || "No rationale supplied for an asking price above the indicated range.")
    : (inputs.listPriceRationale?.trim() || null);

  const capRateNote = sales?.indicatedCapRatePct
    ? `Capitalisation rates applied are supported by the comparable sales listed, which average ${sales.indicatedCapRatePct}%.`
    : capRates.length
      ? "Capitalisation rates applied were supplied by the broker."
      : "";

  return {
    cover: {
      title: inputs.propertyName,
      address: inputs.address,
      preparedFor: inputs.ownerName?.trim() || null,
      valueLine: `$${fmtInt(valueRange.low)} to $${fmtInt(valueRange.high)}`,
      effectiveDate,
    },
    valueRange,
    recommendedListPrice: listPrice,
    listPriceRationale,
    noiBasis,
    summary,
    propertyFacts: propertyFacts(inputs),
    income,
    assumptions,
    sales,
    capRateNote,
    positioning,
    marketOverview: marketRows(enrichment),
    disclaimer: BOV_DISCLAIMER,
    checkText,
    // Flagged beside the draft by the publish gate, which holds it (Improvement 34).
    legalFlags,
  };
}
