/**
 * THE MODEL'S PART OF THE UPLOAD PIPELINE, STOOD IN (the owner's order: free proof, no model call): the hand-back Claude's parser
 * would write (listings.jsonl, properties.jsonl, report.json, parser.py), built from an answer key of the document, with every
 * line's page found in the document's own pages. Only the edge is replaced (uploadV2/job.ts modelPart); the pipeline's own code
 * runs whole: pages, fingerprint, the cache, zod, the fallback, the save through the stores, the checks. Test code only.
 */
import { NOT_STATED } from "../../server/verticals/realestate/uploadV2/handback";
import type { Page } from "../../server/verticals/realestate/uploadV2/pages";

type V = { value: unknown; unit?: string | null; basis?: string | null; raw: string; page: number | null; precision?: string | null };
const none = (): V => ({ value: null, unit: null, basis: null, raw: NOT_STATED, page: null });
const w = (x: string | null | undefined, page: number): V => (x == null || x === "" ? none() : { value: String(x), raw: String(x), page });
const n = (x: number | string | null | undefined, page: number, unit: string | null = null): V => {
  if (x == null || x === "") return none();
  const num = typeof x === "number" ? x : Number(String(x).split(",").join(""));
  return Number.isFinite(num) ? { value: num, unit, raw: String(x), page } : none();
};
const email = (x: string | null | undefined, page: number): V => (x ? { value: x.toLowerCase(), raw: x, page } : none());
/** Availability as Claude types it: "now", a day with its precision, or none (a notice period, negotiable): its raw kept. */
function avail(raw: string | null | undefined, page: number): V {
  if (!raw) return { ...none(), precision: null };
  const t = raw.trim();
  const lower = t.toLowerCase();
  if (lower === "available now") return { value: "now", precision: "day", raw: t, page };
  const day = t.split(" ").find((x) => x.length === 10 && x[4] === "-" && x[7] === "-");
  if (day) return { value: day, precision: "day", raw: t, page };
  return { value: null, precision: null, raw: t, page };
}
const rentOf = (value: number | null | undefined, unit: string | null | undefined, basis: string | null | undefined, raw: string | null | undefined, page: number): V =>
  value == null ? { value: null, unit: null, basis: basis ?? null, raw: raw ?? NOT_STATED, page: raw ? page : null } : { value, unit: unit ?? null, basis: basis ?? null, raw: raw ?? String(value), page };

/** The first page that prints this text (the stand-in placing Claude's lines on their page). */
export function pageOf(pages: Page[], text: string): number {
  const p = pages.find((x) => x.text.includes(text));
  return p ? p.pageNo : 1;
}

const contactOf = (p: { contact?: string; company?: string; phone?: string; email?: string }, page: number) => ({
  contact_name: w(p.contact, page), contact_company: w(p.company, page), contact_phone: w(p.phone, page), contact_email: email(p.email, page) });

export type KeyProperty = Record<string, unknown> & { pid: string; address: string; town: string; suites: Array<Record<string, unknown>> };
export type HandBackFiles = { listings: string; properties: string; report: string; program: string };

/** The V2 portfolio's answer key (ground-truth/expected-portfolio-v2.json) as Claude's hand-back. */
export function portfolioHandBack(key: KeyProperty[], pages: Page[], stated: { properties: number; spaces: number }): HandBackFiles {
  const props: unknown[] = [], suites: unknown[] = [];
  for (const p of key) {
    const pg = pageOf(pages, p.pid);
    props.push({ property_id: w(p.pid, pg), page: pg, name: none(), address: w(p.address, pg), city: w(p.town, pg), state: none(), zip: none(), property_type: { ...none(), value: "retail", raw: "Retail" },
      building_sf: n(p.buildingSf as string, pg, "sf"), year_built: n(p.yearBuilt as string, pg), ...contactOf(p as never, pg),
      extras: Object.fromEntries(([["renovated", p.renovated], ["parking", p.parking], ["zoning", p.zoning], ["loading", p.loading], ["access", p.access]] as Array<[string, unknown]>)
        .filter(([, x]) => x != null && x !== "").map(([k, x]) => [k, k === "renovated" ? { ...n(x as string, pg), unit: null, basis: null } : { ...w(x as string, pg), unit: null, basis: null }])) });
    for (const s of p.suites) {
      const sp = pageOf(pages.slice(pg - 1), String(s.suite)) + pg - 1;
      suites.push({ property_id: w(p.pid, sp), suite: w(s.suite as string, sp), page: sp, address: w(p.address, sp), city: w(p.town, sp), state: none(), zip: none(), floor: none(), space_use: none(), lease_type: none(),
        sf_min: n(s.sf as number, sp, "sf"), sf_max: n(s.sf as number, sp, "sf"),
        rent_min: rentOf(s.rentAmount as number | null, s.rentUnit as string | null, s.basis as string | null, s.rentRaw as string | null, sp),
        rent_max: rentOf(s.rentAmount as number | null, s.rentUnit as string | null, s.basis as string | null, s.rentRaw as string | null, sp),
        availability: avail(s.availability as string, sp), ...contactOf(p as never, sp),
        extras: s.powerAmps != null ? { power: { value: s.powerAmps, unit: "amps", basis: null, raw: `${s.powerAmps}A`, page: sp } } : {} });
    }
  }
  return files(props, suites, pages.length, stated);
}

/** The realistic 2026 report's answer key (night-1019/runs-1021/expected-realistic-2026.json) as Claude's hand-back. */
export function realisticHandBack(key: KeyProperty[], pages: Page[], stated: { properties: number; spaces: number }): HandBackFiles {
  const props: unknown[] = [], suites: unknown[] = [];
  for (const p of key) {
    const pg = pageOf(pages, p.pid);
    props.push({ property_id: w(p.pid, pg), page: pg, name: none(), address: w(p.address, pg), city: w(p.town, pg), state: none(), zip: none(), property_type: { ...none(), value: "retail", raw: "Retail" },
      building_sf: none(), year_built: n(p.year as string, pg), ...contactOf(p as never, pg),
      extras: { parking_ratio: { ...n(p.parkingPer1000 as string, pg), unit: "per_1000_sf", basis: null }, zoning: { ...w(p.zoning as string, pg), unit: null, basis: null },
        frontage: { ...n(p.frontageFt as string, pg), unit: "ft", basis: null }, power: { ...n(p.powerAmps as string, pg), unit: "amps", basis: null }, ceiling_height: { ...n(p.ceilingFt as string, pg), unit: "ft", basis: null } } });
    for (const s of p.suites) {
      const sp = pageOf(pages.slice(pg - 1), String(s.suite)) + pg - 1;
      suites.push({ property_id: w(p.pid, sp), suite: w(s.suite as string, sp), page: sp, address: w(p.address, sp), city: w(p.town, sp), state: none(), zip: none(), floor: none(), space_use: none(), lease_type: none(),
        sf_min: n(s.sf as number, sp, "sf"), sf_max: n(s.sf as number, sp, "sf"),
        rent_min: rentOf(s.rent as number, "usd_per_sf_per_month", s.basis as string, s.rentRaw as string, sp), rent_max: rentOf(s.rent as number, "usd_per_sf_per_month", s.basis as string, s.rentRaw as string, sp),
        availability: avail(s.avail as string, sp), ...contactOf(p as never, sp), extras: {} });
    }
  }
  return files(props, suites, pages.length, stated);
}

function files(props: unknown[], suites: unknown[], pages: number, stated: { properties: number; spaces: number }): HandBackFiles {
  const now = Date.now() / 1000;
  return {
    listings: suites.map((s) => JSON.stringify(s)).join("\n"),
    properties: props.map((p) => JSON.stringify(p)).join("\n"),
    report: JSON.stringify({ pages, stated_listings: stated.properties, stated_spaces: stated.spaces, stated_properties: stated.properties,
      rounds: [{ round: 1, started_at: now - 40, ended_at: now - 30, unparsed_lines: 3, pages_with_zero_rows: [], extracted_spaces: suites.length - 1, extracted_properties: props.length, failures: 4 },
        { round: 2, started_at: now - 30, ended_at: now - 20, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: suites.length, extracted_properties: props.length, failures: 0 }],
      flagged_pages: [] }),
    program: "# the stand-in's parser.py for this layout\nimport sys\n",
  };
}
