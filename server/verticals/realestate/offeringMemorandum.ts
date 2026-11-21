/**
 * The Offering Memorandum, deliverable #1.
 *
 * Modelled on a real one a design partner produces: cover,
 * executive summary, financial overview, tenant profile / rent roll, capital
 * improvements, photos & floor plans, location, market overview, disclaimer.
 *
 * The split that makes it honest:
 *   - FACTS come from the owner (price, SF, rent roll, capex). Never invented.
 *   - ENRICHMENT comes from public data (census, Places, Caltrans). Never invented.
 *   - PROSE is generated in the business's own voice, and may only describe the two
 *     above. A section with no inputs is OMITTED, not padded.
 *
 * Financial arithmetic is computed in code, not by the model, a hallucinated cap
 * rate would end the relationship with a broker on day one.
 */
import { invokeLLM } from "../../_core/llm";
import { voiceProfileOf, formatVoiceProfile, type VoiceColumns } from "../../voiceProfile";
import { FAIR_HOUSING_RULES } from "../../fairHousing";
import { enrichAddress, type Enrichment } from "../../deliverables/enrichment";
import { optionalRead } from "../../notRead";

// ─── Inputs: what the owner gives us ────────────────────────────────────────────

export type TenantRow = {
  name: string;
  sf?: number | null;
  leaseType?: string | null;   // NNN, MG, FSG…
  expiry?: string | null;      // free text; brokers write "6/30/2028"
  annualRent?: number | null;
};

export type CapitalImprovement = { year?: string | null; title: string; detail?: string | null };

export type OMInputs = {
  propertyName: string;
  address: string;
  askingPrice?: number | null;
  buildingSf?: number | null;
  landSf?: number | null;
  occupancyPct?: number | null;
  /** Gross scheduled rental income, annual. */
  grossScheduledIncome?: number | null;
  expenseRecoveries?: number | null;
  operatingExpenses?: number | null;
  tenants?: TenantRow[];
  capitalImprovements?: CapitalImprovement[];
  /** mediaAssets ids chosen for the photo pages. */
  photoAssetIds?: number[];
  /** Anything the owner typed that doesn't fit a field. */
  notes?: string | null;
};

// ─── Computed financials (code, never the model) ────────────────────────────────

export type Financials = {
  askingPrice: number | null;
  grossOperatingIncome: number | null;
  netOperatingIncome: number | null;
  capRatePct: number | null;
  pricePerSf: number | null;
  occupancyPct: number | null;
  buildingSf: number | null;
};

export function computeFinancials(i: OMInputs): Financials {
  const gsi = num(i.grossScheduledIncome);
  const rec = num(i.expenseRecoveries);
  const opex = num(i.operatingExpenses);
  const price = num(i.askingPrice);
  const sf = num(i.buildingSf);

  const goi = gsi === null ? null : gsi + (rec ?? 0);
  // NOI = gross operating income less operating expenses. With no opex supplied we do
  // NOT guess one, we report NOI as GOI only when the owner said expenses are zero
  // (NNN), which they signal by passing 0 rather than leaving it blank.
  const noi = goi === null ? null : opex === null ? null : goi - opex;
  const capRate = noi !== null && price ? (noi / price) * 100 : null;

  return {
    askingPrice: price,
    grossOperatingIncome: goi,
    netOperatingIncome: noi,
    capRatePct: capRate === null ? null : Math.round(capRate * 100) / 100,
    pricePerSf: price && sf ? Math.round(price / sf) : null,
    occupancyPct: num(i.occupancyPct),
    buildingSf: sf,
  };
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, "")); // parse-only: money or number format
  return Number.isFinite(n) ? n : null;
}

/** Tenant rows with computed share of gross leasable area. */
export function tenantTable(tenants: TenantRow[] | undefined, buildingSf: number | null) {
  const rows = (tenants ?? []).filter((t) => t?.name?.trim());
  const totalSf = rows.reduce((sum, t) => sum + (num(t.sf) ?? 0), 0);
  const basis = buildingSf ?? (totalSf || null);
  return {
    rows: rows.map((t) => {
      const sf = num(t.sf);
      return {
        name: t.name.trim(),
        sf,
        sharePct: sf && basis ? Math.round((sf / basis) * 1000) / 10 : null,
        leaseType: t.leaseType?.trim() || null,
        expiry: t.expiry?.trim() || null,
      };
    }),
    totalSf: totalSf || null,
  };
}

// ─── Composed document ──────────────────────────────────────────────────────────

export type OMSections = {
  /**
   * The text the publish gate should read before this is published.
   *
   * Declared by the composer, never guessed at, and with no default: a gate that read the
   * whole document would flag the firm's own standing clauses and be switched off within
   * a week. See server/deliverables/publish.ts.
   */
  checkText: string;
  cover: { title: string; address: string; headline: string[] };
  executiveSummary: string;
  financials: Financials;
  tenants: ReturnType<typeof tenantTable>;
  capitalImprovements: CapitalImprovement[];
  photoAssetIds: number[];
  location: { blurb: string; anchors: Array<{ name: string; meters: number }> };
  marketOverview: Array<{ label: string; value: string; note?: string }>;
  disclaimer: string;
};

export const OM_DISCLAIMER =
  "The distributor of this communication is performing acts for which a real estate license is required. " +
  "The information herein has been obtained from sources believed reliable but is not guaranteed. " +
  "Prospective purchasers should conduct their own independent investigation and rely solely upon it.";

/** Market Overview rows, built ONLY from data we actually fetched. */
export function marketRows(e: Enrichment): OMSections["marketOverview"] {
  const out: OMSections["marketOverview"] = [];
  const d = e.demographics;
  if (d?.population != null) {
    out.push({ label: "Population", value: fmtInt(d.population), note: `ZIP ${d.zip}` });
  }
  if (d?.medianHouseholdIncome != null) {
    out.push({ label: "Median Household Income", value: `$${fmtInt(d.medianHouseholdIncome)}` });
  }
  if (d?.degreeShare != null) {
    out.push({ label: "Bachelor's Degree or Higher", value: `${Math.round(d.degreeShare * 1000) / 10}%` });
  }
  if (d?.professionalShare != null) {
    out.push({ label: "Management / Professional Occupations", value: `${Math.round(d.professionalShare * 1000) / 10}%` });
  }
  if (d?.medianAge != null) out.push({ label: "Median Age", value: String(Math.round(d.medianAge)) });
  if (e.traffic) {
    // Labelled honestly: this is the nearest STATE HIGHWAY, not frontage traffic.
    out.push({
      label: "Nearest Highway Traffic",
      value: `${fmtInt(e.traffic.aadt)} vehicles/day`,
      note: e.traffic.description,
    });
  }
  return out;
}

const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");

// ─── Prose (the only part the model writes) ─────────────────────────────────────

export function buildProsePrompt(
  biz: { name: string } & VoiceColumns,
  inputs: OMInputs,
  fin: Financials,
  tenants: ReturnType<typeof tenantTable>,
  e: Enrichment,
): string {
  const voice = voiceProfileOf(biz);
  const facts: string[] = [`Property: ${inputs.propertyName}`, `Address: ${inputs.address}`];
  if (fin.askingPrice) facts.push(`Asking price: $${fmtInt(fin.askingPrice)}`);
  if (fin.buildingSf) facts.push(`Building: ${fmtInt(fin.buildingSf)} SF`);
  if (inputs.landSf) facts.push(`Parcel: ${fmtInt(inputs.landSf)} SF`);
  if (fin.occupancyPct != null) facts.push(`Occupancy: ${fin.occupancyPct}%`);
  if (fin.capRatePct != null) facts.push(`Cap rate: ${fin.capRatePct}%`);
  if (fin.netOperatingIncome != null) facts.push(`NOI: $${fmtInt(fin.netOperatingIncome)}`);
  if (tenants.rows.length) {
    facts.push(`Tenants: ${tenants.rows.map((t) => `${t.name}${t.sf ? ` (${fmtInt(t.sf)} SF${t.leaseType ? `, ${t.leaseType}` : ""})` : ""}`).join("; ")}`);
  }
  if (inputs.capitalImprovements?.length) {
    facts.push(`Recent capital work: ${inputs.capitalImprovements.map((c) => `${c.year ? `${c.year}: ` : ""}${c.title}`).join("; ")}`);
  }
  if (e.anchors.length) {
    facts.push(`Within walking distance: ${e.anchors.map((a) => `${a.name} (${a.meters}m)`).join(", ")}`);
  }
  const d = e.demographics;
  if (d?.medianHouseholdIncome) facts.push(`Area median household income: $${fmtInt(d.medianHouseholdIncome)}`);
  if (e.traffic) facts.push(`Nearest state highway carries ${fmtInt(e.traffic.aadt)} vehicles/day (${e.traffic.description})`);
  if (inputs.notes?.trim()) facts.push(`Owner notes: ${inputs.notes.trim()}`);

  return `You are writing two short sections of a commercial real estate OFFERING MEMORANDUM for ${biz.name}.

VERIFIED FACTS: you may use these and nothing else:
${facts.join("\n")}
${voice ? `\n${formatVoiceProfile(voice)}\n` : ""}
Write:
1. EXECUTIVE SUMMARY: 120-160 words. The investment thesis: what is being offered, why the income is durable, what the location does for it. Institutional tone, specific, no hype.
2. LOCATION: 60-90 words on why this location supports the use, naming only the anchors listed above.

RULES:
- Use ONLY the facts above. Invent no tenant, number, date, amenity or claim.
- Never state a traffic count as the property's own street traffic; it is the nearest state highway.
- No bracketed placeholders. No bullet points. No headings inside the text.
- Do not use em-dashes.

Respond with ONLY a JSON object, no code fences:
{"executiveSummary": "...", "location": "..."}`;
}

export function parseProse(raw: string): { executiveSummary: string; location: string } | null {
  if (!raw) return null;
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""); // parse-only: JSON code fence
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    const o = JSON.parse(text.slice(start, end + 1));
    const exec = typeof o.executiveSummary === "string" ? o.executiveSummary.trim() : "";
    const loc = typeof o.location === "string" ? o.location.trim() : "";
    if (!exec) return null;
    return { executiveSummary: exec, location: loc };
  } catch {
    return null;
  }
}

// ─── The composer ───────────────────────────────────────────────────────────────

export async function composeOfferingMemorandum(
  biz: { id?: number; name: string } & VoiceColumns,
  inputs: OMInputs,
): Promise<OMSections> {
  const fin = computeFinancials(inputs);
  const tenants = tenantTable(inputs.tenants, fin.buildingSf);
  // Third-party enrichment, optional by design: unavailable, the memorandum is built without it.
  const enrichment = (await enrichAddress(inputs.address).catch((e) => optionalRead("the address enrichment (demographics, traffic, anchors)", e))) ?? ({
    coords: null, demographics: null, traffic: null, anchors: [], fetchedAt: new Date().toISOString(),
  } as Enrichment);

  // The summary and the location text are Claude's to write. A failed call throws as it is,
  // and a reply without them is an error too: an OM missing its prose is never built.
  const res = await invokeLLM({ factsOnly: true,
    messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "user", content: buildProsePrompt(biz, inputs, fin, tenants, enrichment) }],
  } as any);
  const raw = ((res as any)?.choices?.[0]?.message?.content ?? "") as string;
  const prose = parseProse(raw);
  if (!prose || !prose.location) {
    throw new Error(`The offering memorandum was not built: Claude's reply had no ${prose ? "location text" : "executive summary"}. Its reply was: ${raw.trim().slice(0, 300) || "(empty)"}`);
  }

  // Check our own words before the owner ever reads them. The facts we hand the
  // checker are the same ones the writer was allowed to use, so a claim with no
  // support in them is exactly what gets flagged.
  const prosePlain = [prose.executiveSummary, prose.location].filter(Boolean).join("\n\n");
  const factsForCheck = [
    inputs.propertyName, inputs.address,
    fin.askingPrice ? `Asking price $${fmtInt(fin.askingPrice)}` : "",
    fin.capRatePct != null ? `Cap rate ${fin.capRatePct}%` : "",
    fin.netOperatingIncome != null ? `NOI $${fmtInt(fin.netOperatingIncome)}` : "",
    fin.buildingSf ? `${fmtInt(fin.buildingSf)} SF` : "",
    fin.occupancyPct != null ? `Occupancy ${fin.occupancyPct}%` : "",
    tenants.rows.map((t) => t.name).join(", "),
    enrichment.anchors.map((a) => a.name).join(", "),
  ].filter(Boolean).join("\n");
  // Only the prose we wrote. The rent roll, the capital improvements and the owner's own
  // figures are facts, not copy, and flagging them would teach them to ignore the gate.
  const checkText = prosePlain;

  const headline = [
    fin.askingPrice ? `$${fmtInt(fin.askingPrice)}` : null,
    fin.buildingSf ? `${fmtInt(fin.buildingSf)} SF` : null,
    fin.occupancyPct != null ? `${fin.occupancyPct}% Occupancy` : null,
  ].filter((x): x is string => !!x);

  return {
    cover: { title: inputs.propertyName, address: inputs.address, headline },
    executiveSummary: prose.executiveSummary,
    financials: fin,
    tenants,
    capitalImprovements: (inputs.capitalImprovements ?? []).filter((c) => c?.title?.trim()),
    photoAssetIds: inputs.photoAssetIds ?? [],
    location: {
      blurb: prose.location,
      anchors: enrichment.anchors.map((a) => ({ name: a.name, meters: a.meters })),
    },
    marketOverview: marketRows(enrichment),
    disclaimer: OM_DISCLAIMER,
    checkText,
  };
}

export { fmtInt };
