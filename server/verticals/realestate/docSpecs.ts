/**
 * What each document needs, written down once.
 *
 * The same list drives three things that used to be three copies: the JSON shape intake
 * asks the model for, the code that cleans what comes back, and the form the broker
 * checks before anything is made. A field added here appears in all three, so the form
 * can never ask for something intake was never told to look for.
 *
 * Pure data and pure functions, no server imports: the web client reads this file too.
 */

export type FieldType = "text" | "longtext" | "number" | "percent" | "enum" | "list" | "numlist" | "rows";

export type Field = {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** enum only: [value, label]. */
  options?: Array<[string, string]>;
  /** rows only: one object per row. A column may itself be rows (a survey's spaces). */
  columns?: Field[];
  /** Placeholder, in the broker's own format. */
  hint?: string;
  /** Top-level fields that are important enough to name when missing. */
  important?: boolean;
};

export type DocKind = "flyer" | "bov" | "property_report" | "availability_survey" | "offering_memorandum";

export type DocSpec = {
  kind: DocKind;
  label: string;
  /** One line under the label in the chooser. */
  blurb: string;
  /** What the model is reading for, in a sentence. */
  readingFor: string;
  /** Anything this kind needs said to the model beyond the common rules. */
  extraRules?: string[];
  fields: Field[];
};

const PROPERTY: Field[] = [
  { key: "propertyName", label: "Property", type: "text", required: true, important: true, hint: "Example Plaza" },
  { key: "address", label: "Address", type: "text", required: true, important: true, hint: "100 Example Way, San Jose CA" },
];

export const DOC_SPECS: Record<DocKind, DocSpec> = {
  flyer: {
    kind: "flyer",
    label: "Flyer",
    blurb: "One page for a tour, an email or a listing.",
    readingFor: "a one-page commercial PROPERTY FLYER (for lease or for sale)",
    extraRules: [
      "askingPrice and availableSf stay as text in the broker's own format (\"$1.85/SF/MO NNN\", \"12,000 SF\").",
      "features are short bullet phrases actually stated in the source.",
    ],
    fields: [
      ...PROPERTY,
      { key: "purpose", label: "For", type: "enum", important: true, options: [["for_lease", "Lease"], ["for_sale", "Sale"]] },
      { key: "availableSf", label: "Available", type: "text", important: true, hint: "12,000 SF" },
      { key: "askingPrice", label: "Rate or price", type: "text", important: true, hint: "$1.85/SF/MO NNN" },
      { key: "propertyType", label: "Type", type: "text", hint: "Industrial" },
      { key: "features", label: "Features", type: "list", hint: "Ground-floor storefront" },
      { key: "highlights", label: "Other facts", type: "rows", columns: [
        { key: "label", label: "Label", type: "text", required: true, hint: "Zoning" },
        { key: "value", label: "Value", type: "text", required: true, hint: "M-1" },
      ] },
      { key: "contactName", label: "Contact", type: "text", important: true },
      { key: "contactPhone", label: "Phone", type: "text" },
      { key: "contactEmail", label: "Email", type: "text" },
      { key: "licenseNumber", label: "Licence no.", type: "text" },
      { key: "assetType", label: "Asset", type: "enum", options: [["commercial", "Commercial"], ["residential", "Residential"], ["unknown", "Not sure"]] },
      { key: "notes", label: "Anything else", type: "longtext" },
    ],
  },

  bov: {
    kind: "bov",
    label: "Opinion of value",
    blurb: "The listing pitch. Every figure computed, never called an appraisal.",
    readingFor: "a BROKER OPINION OF VALUE for a commercial property",
    extraRules: [
      "capRates are percentages as plain numbers (6.5 for 6.5%).",
      "comps are comparable SALES only, one per sale actually listed in the source.",
      "noiBasis is in_place, stabilized or pro_forma, and only if the source says which.",
    ],
    fields: [
      ...PROPERTY,
      { key: "ownerName", label: "Owner", type: "text" },
      { key: "propertyType", label: "Type", type: "text", hint: "Retail" },
      { key: "buildingSf", label: "Building SF", type: "number", important: true },
      { key: "landSf", label: "Land SF", type: "number" },
      { key: "yearBuilt", label: "Year built", type: "text" },
      { key: "occupancyPct", label: "Occupancy %", type: "percent" },
      { key: "tenantCount", label: "Tenants", type: "number" },
      { key: "grossScheduledIncome", label: "Gross income / yr", type: "number", important: true },
      { key: "expenseRecoveries", label: "Recoveries / yr", type: "number" },
      { key: "otherIncome", label: "Other income / yr", type: "number" },
      { key: "operatingExpenses", label: "Expenses / yr", type: "number", important: true },
      { key: "noiBasis", label: "Income basis", type: "enum", important: true, options: [["in_place", "In place"], ["stabilized", "Stabilized"], ["pro_forma", "Pro forma"]] },
      { key: "capRates", label: "Cap rates %", type: "numlist", hint: "6.0, 6.5, 7.0" },
      { key: "comps", label: "Comparable sales", type: "rows", columns: [
        { key: "address", label: "Address", type: "text", required: true },
        { key: "saleDate", label: "Sold", type: "text" },
        { key: "salePrice", label: "Price", type: "number" },
        { key: "buildingSf", label: "SF", type: "number" },
        { key: "capRatePct", label: "Cap %", type: "number" },
      ] },
      { key: "effectiveDate", label: "Effective date", type: "text", important: true, hint: "2026-09-15" },
      { key: "recommendedListPrice", label: "List price", type: "number" },
      { key: "listPriceRationale", label: "Why that price", type: "longtext" },
      { key: "notes", label: "Condition, upside", type: "longtext" },
    ],
  },

  property_report: {
    kind: "property_report",
    label: "Landlord report",
    blurb: "The monthly owner report, from the rent roll and the ledger.",
    readingFor: "a MONTHLY OWNER REPORT for a managed property (rent collected, expenses, repairs)",
    extraRules: [
      "units: one row per unit on the rent roll. rentDue is what was owed this period; rentPaid is what arrived. A blank payment is null, never 0.",
      "expenses and otherIncome are ledger lines with their amounts as numbers.",
      "periodLabel is the period in the source's own words (\"August 2026\").",
      "Work that still NEEDS doing (\"gutters need cleaning, about $150\", \"roof should be looked at\") goes in maintenance with its estimate, NEVER in expenses or repairs. expenses and repairs hold only money actually spent this period; an estimate is not money spent.",
      "A repair that was DONE and paid for (\"replaced the garbage disposal, $240\") is a repairs row, not an expenses row. expenses are bills and services (water, insurance, landscaping).",
      "The management fee is never a row: it is computed from managementFeePct or managementFeeFlat. Do not add a fee line to expenses.",
    ],
    fields: [
      ...PROPERTY,
      { key: "periodLabel", label: "Period", type: "text", required: true, important: true, hint: "August 2026" },
      { key: "landlordName", label: "Owner", type: "text" },
      { key: "managerName", label: "Manager", type: "text" },
      { key: "units", label: "Units", type: "rows", columns: [
        { key: "unit", label: "Unit", type: "text", required: true },
        { key: "tenant", label: "Tenant", type: "text" },
        { key: "rentDue", label: "Due", type: "number" },
        { key: "rentPaid", label: "Paid", type: "number" },
        { key: "leaseExpiry", label: "Lease ends", type: "text" },
        { key: "status", label: "Status", type: "text" },
      ] },
      { key: "otherIncome", label: "Other income", type: "rows", columns: [
        { key: "label", label: "Item", type: "text", required: true },
        { key: "amount", label: "Amount", type: "number", required: true },
        { key: "date", label: "Date", type: "text" },
      ] },
      { key: "expenses", label: "Expenses", type: "rows", columns: [
        { key: "label", label: "Item", type: "text", required: true },
        { key: "amount", label: "Amount", type: "number", required: true },
        { key: "date", label: "Date", type: "text" },
      ] },
      { key: "repairs", label: "Repairs done", type: "rows", columns: [
        { key: "description", label: "What", type: "text", required: true },
        { key: "date", label: "Date", type: "text" },
        { key: "cost", label: "Cost", type: "number" },
        { key: "vendor", label: "Vendor", type: "text" },
      ] },
      // Not spent yet. Shown under "needs your attention" on the report and kept out of
      // every total, an estimate that reached "money out" once took $150 off the owner's
      // net for work nobody had done.
      { key: "maintenance", label: "Needs doing (not yet spent)", type: "rows", columns: [
        { key: "description", label: "What", type: "text", required: true },
        { key: "urgency", label: "When", type: "enum", options: [["urgent", "Urgent"], ["soon", "Soon"], ["routine", "Routine"]] },
        { key: "estimate", label: "Estimate", type: "number" },
      ] },
      { key: "managementFeePct", label: "Mgmt fee %", type: "percent" },
      { key: "managementFeeFlat", label: "Mgmt fee (flat)", type: "number" },
      { key: "openingBalance", label: "Opening balance", type: "number" },
      { key: "notes", label: "Notes for the owner", type: "longtext" },
    ],
  },

  availability_survey: {
    kind: "availability_survey",
    label: "Availability survey",
    blurb: "Spaces for a tenant client, presented as your own work.",
    readingFor: "a commercial AVAILABILITY SURVEY (a list of spaces available for lease)",
    fields: [
      { key: "title", label: "Title", type: "text", hint: "Properties for Lease" },
      { key: "presentedBy", label: "Presented by", type: "text", important: true },
      { key: "criteria", label: "Client's brief", type: "longtext" },
      { key: "properties", label: "Properties", type: "rows", required: true, important: true, columns: [
        { key: "address", label: "Address", type: "text", required: true },
        { key: "status", label: "Status", type: "text" },
        { key: "notes", label: "Notes", type: "text" },
        { key: "spaces", label: "Spaces", type: "rows", columns: [
          { key: "label", label: "Suite", type: "text", required: true },
          { key: "sfMin", label: "SF min", type: "number" },
          { key: "sfMax", label: "SF max", type: "number" },
          { key: "rate", label: "Rate", type: "text" },
          { key: "leaseType", label: "Lease type", type: "text" },
          { key: "dateAvailable", label: "Available", type: "text" },
        ] },
      ] },
    ],
  },

  offering_memorandum: {
    kind: "offering_memorandum",
    label: "Offering memorandum",
    blurb: "The investment sale package.",
    readingFor: "a commercial OFFERING MEMORANDUM (an investment sale package)",
    fields: [
      ...PROPERTY,
      { key: "askingPrice", label: "Asking price", type: "number", important: true },
      { key: "buildingSf", label: "Building SF", type: "number", important: true },
      { key: "landSf", label: "Land SF", type: "number" },
      { key: "occupancyPct", label: "Occupancy %", type: "percent" },
      { key: "grossScheduledIncome", label: "Gross income / yr", type: "number" },
      { key: "expenseRecoveries", label: "Recoveries / yr", type: "number" },
      { key: "operatingExpenses", label: "Expenses / yr", type: "number" },
      { key: "tenants", label: "Tenants", type: "rows", columns: [
        { key: "name", label: "Tenant", type: "text", required: true },
        { key: "sf", label: "SF", type: "number" },
        { key: "leaseType", label: "Type", type: "text" },
        { key: "expiry", label: "Expires", type: "text" },
        { key: "annualRent", label: "Rent / yr", type: "number" },
      ] },
      { key: "notes", label: "Notes", type: "longtext" },
    ],
  },
};

// ─── Values ─────────────────────────────────────────────────────────────────────

/** "$13.5M" · "13,500,000" · "1.35m" → 13500000. Null when it is not a number. */
export function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  // parse-only: a typed number with $, commas, k or m
  const raw = String(v).trim().toLowerCase().replace(/[$,\s%]/g, "");
  // parse-only: a typed number with $, commas, k or m
  const m = raw.match(/^(-?\d+(?:\.\d+)?)([km])?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return m[2] === "k" ? n * 1_000 : m[2] === "m" ? n * 1_000_000 : n;
}

function toPercent(v: unknown): number | null {
  const n = toNumber(v);
  if (n === null) return null;
  if (n > 0 && n <= 1 && typeof v !== "string") return Math.round(n * 1000) / 10;
  return Math.min(100, Math.max(0, Math.round(n * 10) / 10));
}

/** A text value, whole. Whole, never cut mid-word (the desk's order 6, the owner's go, 10-14): a document shows the whole of a field, or leaves it blank. */
const text = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t || null;
};

/** Is a value empty, for the purposes of "you still need to fill this"? */
export function isBlank(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === "string") return !v.trim();
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

/**
 * One value, cleaned to its field's type. Deterministic: whatever the model or the form
 * sent, a number lands as a number and an unreadable one lands as null, never as a guess.
 */
export function cleanValue(field: Field, v: unknown): unknown {
  switch (field.type) {
    case "text": return text(v);
    case "longtext": return text(v);
    case "number": return toNumber(v);
    case "percent": return toPercent(v);
    case "enum": {
      // parse-only: case and spacing of a typed option
      const s = String(v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      // parse-only: a typed option against the field's own options
      const hit = field.options?.find(([value, label]) => value === s || label.toLowerCase().replace(/\s+/g, "_") === s);
      return hit ? hit[0] : null;
    }
    case "list": {
      const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/\n|;/) : [];
      // Each item whole, every one kept.
      return arr.map((x) => text(x)).filter((x): x is string => !!x);
    }
    case "numlist": {
      const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;\s]+/) : [];
      return arr.map(toNumber).filter((x): x is number => x !== null);
    }
    case "rows": {
      if (!Array.isArray(v)) return [];
      const cols = field.columns ?? [];
      return v
        .filter((r) => r && typeof r === "object")
        .map((r) => cleanObject(cols, r as Record<string, unknown>))
        // A row without its identifying column is not a row anyone wrote.
        .filter((r) => cols.filter((c) => c.required).every((c) => !isBlank(r[c.key])));
    }
  }
}

/** Every field of a spec, cleaned. Keys the spec does not know are dropped. */
export function cleanObject(fields: Field[], raw: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) out[f.key] = cleanValue(f, raw?.[f.key]);
  return out;
}

/** Required or important top-level fields still empty, by label. */
export function missingFields(spec: DocSpec, values: Record<string, unknown>, which: "required" | "important"): string[] {
  return spec.fields
    .filter((f) => (which === "required" ? f.required : f.important || f.required))
    .filter((f) => isBlank(values[f.key]))
    .map((f) => f.label);
}

/** A blank object in the shape the model is asked to fill. */
export function exampleShape(fields: Field[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.type === "rows") out[f.key] = [exampleShape(f.columns ?? [])];
    else if (f.type === "list") out[f.key] = [""];
    else if (f.type === "numlist") out[f.key] = [];
    else if (f.type === "number" || f.type === "percent") out[f.key] = null;
    else if (f.type === "enum") out[f.key] = (f.options ?? []).map(([v]) => v).join("|");
    else out[f.key] = "";
  }
  return out;
}

/** Strip nulls and empty arrays, so a create call only sends what the broker has. */
export function compact(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (isBlank(v)) continue;
    out[k] = Array.isArray(v) && v.length && typeof v[0] === "object"
      ? v.map((r) => compact(r as Record<string, unknown>))
      : v;
  }
  return out;
}
