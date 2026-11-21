/**
 * INTAKE, the front half of "stop being the glue".
 *
 * Confirmation of the fragmentation thesis from a working broker: generating a description saves
 * ten minutes, but the two hours are spent moving a broker's own data between
 * systems by hand. So a broker should never retype what he already owns. Whatever
 * he has, a rent roll spreadsheet, a CoStar export, a PDF, a voice note, a
 * sloppy text, becomes structured document inputs here.
 *
 * The rules that keep it trustworthy:
 *  - Extraction NEVER invents. A field that isn't in the source comes back null,
 *    and the owner sees exactly which fields we couldn't find.
 *  - Numbers are normalised in code after the model reads them, so "$13.5M",
 *    "13,500,000" and "13500000" all land as one number and none of them become
 *    a different number.
 *  - Nothing auto-publishes. Intake produces a DRAFT the owner confirms.
 */
import { invokeLLM } from "../../_core/llm";
import type { OMInputs, TenantRow } from "./offeringMemorandum";
import type { SurveyInputs } from "./availabilitySurvey";
import { DOC_SPECS, cleanObject, exampleShape, missingFields, type DocKind } from "./docSpecs";

/**
 * The memorandum and the survey keep their own hand-tuned prompt and cleaning below; they
 * came first and have tests pinning their behaviour. Every other document reads through
 * its spec in docSpecs.ts, so a new document type needs a spec and nothing here.
 */
export type IntakeKind = DocKind;
const SPEC_READ: ReadonlySet<IntakeKind> = new Set<IntakeKind>(["flyer", "bov", "property_report"]);

export type IntakeResult<T> = {
  inputs: T;
  /** Fields we genuinely could not find, shown to the owner, never guessed. */
  missing: string[];
  /** What the model believed it was reading. One line, for the owner's sanity. */
  sourceSummary: string;
};

/**
 * READ WHOLE, IN PARTS (the desk's order 3, 10-13, under the owner's rule: no limit cuts a read short). The whole
 * source is read: a text longer than one part is read part by part, as the lease is, and what each part states is
 * put together (mergeIntake). One part is sized to sit well inside the reading model's window with its answer.
 */
export const PART_CHARS = 300_000;

/** The source in parts of at most PART_CHARS, cut at a line break where one is near. Whole when it fits. Pure. */
export function partsOf(source: string, size = PART_CHARS): string[] {
  const parts: string[] = [];
  let rest = source;
  while (rest.length > size) {
    const nl = rest.lastIndexOf("\n", size);
    const at = nl > size / 2 ? nl + 1 : size;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  if (rest.trim() || !parts.length) parts.push(rest);
  return parts;
}

/** The text kept on a reading's job row to read it again after a restart (Bug 304): the whole of it. Pure. */
export const keptForRerun = (source: string): string => source;

/** "$13.5M" · "13,500,000" · "1.35m" → 13500000. Returns null when it isn't a number. */
export function parseMoney(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  // parse-only: number format (figures, k/m, percent) / code fence / typed keys
  const raw = String(v).trim().toLowerCase().replace(/[$,\s]/g, "");
  // parse-only: number format (figures, k/m, percent) / code fence / typed keys
  const m = raw.match(/^(-?\d+(?:\.\d+)?)([km])?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  if (m[2] === "k") return n * 1_000;
  if (m[2] === "m") return n * 1_000_000;
  return n;
}

/** Percentages tolerate "100%", "100", 1.0 → 100. */
export function parsePercent(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  // parse-only: number format (figures, k/m, percent) / code fence / typed keys
  const n = typeof v === "number" ? v : Number(String(v).replace(/[%\s]/g, ""));
  if (!Number.isFinite(n)) return null;
  if (n > 0 && n <= 1) return Math.round(n * 1000) / 10; // 0.955 → 95.5
  return Math.min(100, Math.max(0, Math.round(n * 10) / 10));
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const str = (v: unknown, max = 240): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? clip(t, max) : null;
};

// ─── Prompts ────────────────────────────────────────────────────────────────────

const OM_SCHEMA = `{
  "propertyName": "", "address": "",
  "askingPrice": null, "buildingSf": null, "landSf": null, "occupancyPct": null,
  "grossScheduledIncome": null, "expenseRecoveries": null, "operatingExpenses": null,
  "tenants": [{"name": "", "sf": null, "leaseType": "", "expiry": "", "annualRent": null}],
  "capitalImprovements": [{"year": "", "title": "", "detail": ""}],
  "notes": ""
}`;

const SURVEY_SCHEMA = `{
  "title": "", "presentedBy": "", "criteria": "",
  "properties": [{
    "address": "", "status": "", "propertyDescription": "", "notes": "",
    "spaces": [{"label": "", "sfMin": null, "sfMax": null, "rate": "", "rateMin": null, "rateMax": null, "rateUnit": "month|year|null", "maxContiguousSf": null,
                "leaseType": "", "dateAvailable": "", "serviceType": "", "description": ""}]
  }]
}`;

export function buildIntakePrompt(kind: IntakeKind, source: string, hint?: string): string {
  if (SPEC_READ.has(kind)) return buildSpecPrompt(kind, source, hint);
  const what = kind === "offering_memorandum"
    ? "a commercial OFFERING MEMORANDUM (an investment sale package)"
    : "a commercial AVAILABILITY SURVEY (a list of spaces available for lease)";
  const schema = kind === "offering_memorandum" ? OM_SCHEMA : SURVEY_SCHEMA;

  return `You are reading a commercial real estate broker's own source material and extracting the facts needed for ${what}.

The source may be a rent roll, a spreadsheet export, a PDF, a voice note transcript, or an informal message. It will be messy.

SOURCE:
"""
${source}
"""
${hint ? `\nThe broker adds: ${hint}\n` : ""}
RULES: these matter more than completeness:
1. Extract ONLY what is present. If a field is not in the source, use null (or omit the key). Never estimate, never infer a market figure, never fill a gap with something plausible.
2. Copy numbers exactly as written; do not convert or round. "$13.5M" stays "$13.5M".
3. Tenant/space rows: one object per row you can actually see. Do not invent rows to look complete.
4. Dates and lease types stay in the broker's own wording ("NNN", "6/30/2028", "30 Days").
5. propertyName is the BUILDING's name ("Kestrow & Marrick"), never the document's
   heading, the file name, or the brokerage's name. If the building has no name, use
   the street address.
6. "missing" must list the important fields you could NOT find, by name.
7. "sourceSummary" is one plain sentence describing what this document appears to be.

Respond with ONLY a JSON object, no code fences:
{"inputs": ${schema}, "missing": [], "sourceSummary": ""}`;
}

function buildSpecPrompt(kind: IntakeKind, source: string, hint?: string): string {
  const spec = DOC_SPECS[kind];
  const extra = (spec.extraRules ?? []).map((r, i) => `${8 + i}. ${r}`).join("\n");
  return `You are reading a commercial real estate broker's own source material and extracting the facts needed for ${spec.readingFor}.

The source may be a spreadsheet export, a PDF, a voice note transcript, or an informal message. It will be messy.

SOURCE:
"""
${source}
"""
${hint ? `\nThe broker adds: ${hint}\n` : ""}
RULES: these matter more than completeness:
1. Extract ONLY what is present. If a field is not in the source, use null (or omit the key). Never estimate, never infer a market figure, never fill a gap with something plausible.
2. Numbers are plain numbers without symbols or commas (13500000, not "$13.5M"), unless the field is text.
3. Rows: one object per row you can actually see. Do not invent rows to look complete.
4. Dates and lease types stay in the broker's own wording.
5. propertyName is the BUILDING's name, never the document's heading, the file name, or the brokerage's name. If the building has no name, use the street address.
6. "missing" must list the important fields you could NOT find, by name.
7. "sourceSummary" is one plain sentence describing what this document appears to be.
${extra}

Respond with ONLY a JSON object, no code fences:
{"inputs": ${JSON.stringify(exampleShape(spec.fields))}, "missing": [], "sourceSummary": ""}`;
}

// ─── Parsing + normalisation (code, not the model) ──────────────────────────────

/**
 * The building's name as the model read it, or the street line when it read none.
 *
 * A word list once judged the name ("realty", "rent roll", "report", an all-capitals line)
 * and swapped in the address when it "read like a heading". That was code judging what
 * the model extracted (Improvement 34). The prompt's rule 5 says what the name is, and
 * the broker checks every value on the form before anything is made. Only an EMPTY name
 * falls back, to the street line of the address, which is a format, not a judgement.
 */
export function cleanPropertyName(name: string | null, address: string | null): string {
  const n = (name ?? "").trim();
  if (n) return n;
  const addr = (address ?? "").trim();
  // "1601 El Paseo Real, Belmont CA 94002" → "1601 El Paseo Real"
  if (addr) return addr.split(",")[0].trim() || addr;
  return "Untitled property";
}

function normaliseOm(raw: any): OMInputs {
  const tenants: TenantRow[] = Array.isArray(raw?.tenants)
    ? raw.tenants
        .filter((t: any) => str(t?.name))
        .map((t: any) => ({
          name: str(t.name, 120)!,
          sf: parseMoney(t.sf),
          leaseType: str(t.leaseType, 24),
          expiry: str(t.expiry, 40),
          annualRent: parseMoney(t.annualRent),
        }))
    : [];

  const capex = Array.isArray(raw?.capitalImprovements)
    ? raw.capitalImprovements
        .filter((c: any) => str(c?.title))
        .map((c: any) => ({ year: str(c.year, 12), title: str(c.title, Infinity)!, detail: str(c.detail, Infinity) }))
    : [];

  return {
    propertyName: cleanPropertyName(str(raw?.propertyName, 160), str(raw?.address, 240)),
    address: str(raw?.address, 240) ?? "",
    askingPrice: parseMoney(raw?.askingPrice),
    buildingSf: parseMoney(raw?.buildingSf),
    landSf: parseMoney(raw?.landSf),
    occupancyPct: parsePercent(raw?.occupancyPct),
    grossScheduledIncome: parseMoney(raw?.grossScheduledIncome),
    expenseRecoveries: parseMoney(raw?.expenseRecoveries),
    operatingExpenses: parseMoney(raw?.operatingExpenses),
    tenants,
    capitalImprovements: capex,
    notes: str(raw?.notes, Infinity),
  };
}

function normaliseSurvey(raw: any): SurveyInputs {
  const properties = Array.isArray(raw?.properties)
    ? raw.properties
        .filter((p: any) => str(p?.address))
        .map((p: any) => ({
          address: str(p.address, 240)!,
          status: str(p.status, 40),
          propertyDescription: str(p.propertyDescription, Infinity),
          notes: str(p.notes, Infinity),
          spaces: Array.isArray(p?.spaces)
            ? p.spaces
                .filter((sp: any) => str(sp?.label))
                .map((sp: any) => ({
                  label: str(sp.label, 80)!,
                  sfMin: parseMoney(sp.sfMin),
                  sfMax: parseMoney(sp.sfMax),
                  rate: str(sp.rate, 60),
                  // The rate as figures with its unit, as Claude read them (the owner, 10-05: never read from the rate's words here).
                  rateMin: typeof sp.rateMin === "number" ? sp.rateMin : null,
                  rateMax: typeof sp.rateMax === "number" ? sp.rateMax : null,
                  rateUnit: sp.rateUnit === "month" || sp.rateUnit === "year" ? sp.rateUnit : null,
                  maxContiguousSf: parseMoney(sp.maxContiguousSf),
                  leaseType: str(sp.leaseType, 40),
                  dateAvailable: str(sp.dateAvailable, 40),
                  serviceType: str(sp.serviceType, 60),
                  basis: str(sp.basis, 40),
                  description: str(sp.description, Infinity),
                }))
            : [],
        }))
    : [];
  return {
    title: str(raw?.title, 120),
    presentedBy: str(raw?.presentedBy, 120),
    criteria: str(raw?.criteria, Infinity),
    properties,
  };
}

export function parseIntake<T>(kind: IntakeKind, rawText: string): IntakeResult<T> | null {
  if (!rawText) return null;
  // parse-only: number format (figures, k/m, percent) / code fence / typed keys
  const text = rawText.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    const o = JSON.parse(text.slice(start, end + 1));
    if (SPEC_READ.has(kind)) {
      const spec = DOC_SPECS[kind];
      const inputs = cleanObject(spec.fields, o?.inputs);
      if ("propertyName" in inputs) {
        inputs.propertyName = cleanPropertyName(inputs.propertyName as string | null, inputs.address as string | null);
      }
      // What is missing is worked out from the values, not taken from the model: it
      // regularly lists a field it did fill, and misses one it left blank.
      return {
        inputs: inputs as T,
        missing: missingFields(spec, inputs, "important"),
        sourceSummary: str(o?.sourceSummary, 240) ?? "",
      };
    }
    const inputs = kind === "offering_memorandum" ? normaliseOm(o?.inputs) : normaliseSurvey(o?.inputs);
    const missing = Array.isArray(o?.missing)
      ? o.missing.filter((m: unknown): m is string => typeof m === "string" && !!m.trim()).map((m: string) => m.trim())
      : [];
    return {
      inputs: inputs as unknown as T,
      missing,
      sourceSummary: str(o?.sourceSummary, 240) ?? "",
    };
  } catch {
    return null;
  }
}

/** The one call: messy source in, structured draft out. */
export async function intakeFromSource<T = OMInputs | SurveyInputs>(
  kind: IntakeKind,
  source: string,
  hint?: string,
): Promise<IntakeResult<T> | null> {
  if (!source?.trim()) return null;
  // Every part is read; a part that could not be read fails the whole reading, said by the caller, never taken as
  // a part with nothing in it (the owner's rule: a failed read is never "empty").
  const read: Array<IntakeResult<T>> = [];
  for (const part of partsOf(source)) {
    const res = await invokeLLM({
      messages: [{ role: "user", content: buildIntakePrompt(kind, part, hint) }],
    } as any);
    const raw = ((res as any)?.choices?.[0]?.message?.content ?? "") as string;
    const one = parseIntake<T>(kind, typeof raw === "string" ? raw : "");
    if (!one) return null;
    read.push(one);
  }
  return mergeIntake<T>(kind, read);
}

/** A value with nothing in it: null, "", or an empty list. */
const blank = (v: unknown) => v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);

/**
 * What the parts of one source state, put together: a figure or a line from the first part that states it, every
 * row of every part (a row a later part repeats whole is kept once), and missing only what no part states. Pure.
 */
export function mergeIntake<T>(kind: IntakeKind, read: Array<IntakeResult<T>>): IntakeResult<T> | null {
  if (!read.length) return null;
  if (read.length === 1) return read[0];
  const inputs: Record<string, unknown> = {};
  for (const r of read) {
    for (const [k, v] of Object.entries(r.inputs as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        const had = (Array.isArray(inputs[k]) ? inputs[k] : []) as unknown[];
        const seen = new Set(had.map((x) => JSON.stringify(x)));
        inputs[k] = [...had, ...v.filter((x) => !seen.has(JSON.stringify(x)))];
      } else if (blank(inputs[k]) && !blank(v)) inputs[k] = v;
      else if (!(k in inputs)) inputs[k] = v;
    }
  }
  const missing = SPEC_READ.has(kind)
    ? missingFields(DOC_SPECS[kind], inputs, "important")
    // parse-only: number format (figures, k/m, percent) / code fence / typed keys
    : read[0].missing.filter((m) => read.every((r) => r.missing.includes(m)));
  return { inputs: inputs as T, missing, sourceSummary: read[0].sourceSummary };
}
