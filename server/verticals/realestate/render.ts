/**
 * Deliverable → document. Print-grade HTML, US Letter, one section per page.
 *
 * Same posture as micrositePublic/livePagePublic: this file only renders what it is
 * handed, every interpolated value goes through esc(), and the page is served
 * unauthenticated behind an unguessable slug (the link a broker emails a client).
 *
 * HTML first, deliberately: it is the shareable link brokers actually send, it prints
 * to PDF natively (@page rules below), and it is the same markup a headless-Chromium
 * PDF pass will consume when that lands.
 */
import { esc } from "../../micrositePublic";
import { daySaid } from "./daySaid";
import type { SurveySections } from "./availabilitySurvey";
import { sfLabel, SPACE_NOT_NUMBERED } from "./availabilitySurvey";

/** A rate as a client reads it: "to" between its two ends. A survey made before Bug 281 has a long dash stored there; it is not printed. */
// dash-ok: the dash a stored rate may carry, turned into "to"
const rateAsRead = (rate: string | null | undefined): string => String(rate ?? "").split("\u2013").join(" to ").split("\u2014").join(" to ").split("  ").join(" ").split("  ").join(" ");
import type { BOVSections } from "./bov";
import type { FlyerSections } from "./flyer";
import type { LandlordReportSections } from "./landlordReport";
import { fmtMoney } from "./landlordReport";
import { purposeSaid } from "./flyer";
import { NOI_BASIS_LABEL } from "./bov";
import type { OMSections } from "./offeringMemorandum";
import { fmtInt } from "./offeringMemorandum";

const money = (n: number | null | undefined) => (n == null ? null : `$${fmtInt(n)}`);

/** Photo urls are resolved by the caller (mediaAssets lookup) and passed in. */
export function renderOfferingMemorandum(
  s: OMSections,
  opts: { businessName: string; accent?: string; contact?: string; photoUrls?: string[] },
): string {
  const accent = opts.accent && /^#[0-9a-f]{6}$/i.test(opts.accent) ? opts.accent : "#0F2B46"; // parse-only: hex colour
  const photos = opts.photoUrls ?? [];

  const statCard = (label: string, value: string | null) =>
    value ? `<div class="stat"><div class="statv">${esc(value)}</div><div class="statl">${esc(label)}</div></div>` : "";

  const finRow = (label: string, value: string | null) =>
    value ? `<tr><td>${esc(label)}</td><td class="num">${esc(value)}</td></tr>` : "";

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(s.cover.title)}: Offering Memorandum</title>
<meta name="robots" content="noindex" />
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  @page { size: Letter; margin: 0; }
  :root { --accent: ${accent}; --ink: #14202C; --muted: #5B6B7C; --line: #E3E8EF; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #F4F6F9; }
  body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); line-height: 1.55; }
  .page {
    width: 8.5in; min-height: 11in; margin: 24px auto; background: #fff; padding: 0.75in 0.8in;
    box-shadow: 0 2px 18px rgba(20,32,44,.10); position: relative; page-break-after: always;
  }
  .page:last-child { page-break-after: auto; }
  h1 { font-size: 34px; line-height: 1.1; margin: 0 0 8px; letter-spacing: -0.5px; }
  h2 { font-size: 13px; letter-spacing: 2px; text-transform: uppercase; color: var(--accent); margin: 0 0 18px; font-weight: 800; }
  p { margin: 0 0 12px; }
  .muted { color: var(--muted); }
  /* cover */
  .cover { background: var(--accent); color: #fff; display: flex; flex-direction: column; justify-content: flex-end; }
  .cover .eyebrow { font-size: 12px; letter-spacing: 3px; text-transform: uppercase; opacity: .75; margin-bottom: 14px; }
  .cover h1 { font-size: 46px; }
  .cover .addr { font-size: 15px; opacity: .85; margin-bottom: 28px; }
  .cover .heads { display: flex; gap: 38px; border-top: 1px solid rgba(255,255,255,.25); padding-top: 18px; }
  .cover .heads div { font-size: 22px; font-weight: 700; }
  /* stats */
  .stats { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 26px; }
  .stat { flex: 1 1 120px; border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; }
  .statv { font-size: 22px; font-weight: 800; color: var(--accent); letter-spacing: -0.3px; }
  .statl { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); margin-top: 3px; }
  /* tables */
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); border-bottom: 2px solid var(--line); padding: 8px 6px; }
  td { padding: 9px 6px; border-bottom: 1px solid var(--line); }
  td.num, th.num { text-align: right; }
  tfoot td { font-weight: 700; border-top: 2px solid var(--line); border-bottom: none; }
  /* lists */
  .capex { display: grid; gap: 14px; }
  .capex .item { border-left: 3px solid var(--accent); padding-left: 14px; }
  .capex .yr { font-size: 11px; font-weight: 800; letter-spacing: 1px; color: var(--accent); }
  .anchors { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
  .chip { border: 1px solid var(--line); border-radius: 999px; padding: 5px 12px; font-size: 12px; color: var(--muted); }
  .photos { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .photos img { width: 100%; height: 2.6in; object-fit: cover; border-radius: 8px; }
  .foot { position: absolute; bottom: 0.45in; left: 0.8in; right: 0.8in; display: flex; justify-content: space-between; font-size: 10.5px; color: var(--muted); border-top: 1px solid var(--line); padding-top: 8px; }
  .disclaimer { font-size: 10px; color: var(--muted); line-height: 1.5; }
  /* A client opens this link on a phone. The Letter sheet is 816px wide and clipped the
     right half of every page there; under 700px it goes fluid and each table scrolls
     sideways inside itself. Screen only, print and the PDF keep the Letter geometry. */
  @media screen and (max-width: 700px) {
    .page { width: auto; min-height: 0; margin: 0 0 10px; padding: 28px 18px 24px; box-shadow: none; }
    .cover { min-height: 70vh; }
    .cover h1 { font-size: 32px; }
    h1 { font-size: 26px; }
    .cover .heads { flex-wrap: wrap; gap: 14px 24px; }
    .cover .heads div { font-size: 18px; }
    .photos { grid-template-columns: 1fr; }
    .photos img { height: 2in; }
    table { display: block; overflow-x: auto; -webkit-overflow-scrolling: touch; white-space: nowrap; }
    .foot { position: static; margin-top: 22px; flex-direction: column; gap: 4px; }
  }
  @media print { html, body { background: #fff; } .page { margin: 0; box-shadow: none; } }
</style></head>
<body>

<section class="page cover">
  <div class="eyebrow">Offering Memorandum</div>
  <h1>${esc(s.cover.title)}</h1>
  <div class="addr">${esc(s.cover.address)}</div>
  ${s.cover.headline.length ? `<div class="heads">${s.cover.headline.map((h) => `<div>${esc(h)}</div>`).join("")}</div>` : ""}
</section>

${s.executiveSummary ? `<section class="page">
  <h2>Executive Summary</h2>
  <p>${esc(s.executiveSummary)}</p>
  <div class="stats" style="margin-top:26px">
    ${statCard("Asking Price", money(s.financials.askingPrice))}
    ${statCard("Cap Rate", s.financials.capRatePct != null ? `${s.financials.capRatePct}%` : null)}
    ${statCard("Occupancy", s.financials.occupancyPct != null ? `${s.financials.occupancyPct}%` : null)}
    ${statCard("Rentable SF", s.financials.buildingSf ? fmtInt(s.financials.buildingSf) : null)}
  </div>
  ${foot(opts.businessName, "Executive Summary")}
</section>` : ""}

${hasFinancials(s) ? `<section class="page">
  <h2>Financial Overview</h2>
  <table>
    <tbody>
      ${finRow("Asking Price", money(s.financials.askingPrice))}
      ${finRow("Gross Operating Income", money(s.financials.grossOperatingIncome))}
      ${finRow("Net Operating Income", money(s.financials.netOperatingIncome))}
      ${finRow("Cap Rate", s.financials.capRatePct != null ? `${s.financials.capRatePct}%` : null)}
      ${finRow("Price per SF", money(s.financials.pricePerSf))}
      ${finRow("Rentable Building Area", s.financials.buildingSf ? `${fmtInt(s.financials.buildingSf)} SF` : null)}
      ${finRow("Occupancy", s.financials.occupancyPct != null ? `${s.financials.occupancyPct}%` : null)}
    </tbody>
  </table>
  ${foot(opts.businessName, "Financial Overview")}
</section>` : ""}

${s.tenants.rows.length ? `<section class="page">
  <h2>Tenant Profile</h2>
  <table>
    <thead><tr><th>Tenant</th><th class="num">Approx. SF</th><th class="num">% of GLA</th><th>Lease</th><th>Expiration</th></tr></thead>
    <tbody>
      ${s.tenants.rows.map((t) => `<tr>
        <td>${esc(t.name)}</td>
        <td class="num">${t.sf ? `${esc(fmtInt(t.sf))} SF` : NOT_ON_FILE}</td>
        <td class="num">${t.sharePct != null ? `${esc(String(t.sharePct))}%` : NOT_ON_FILE}</td>
        <td>${esc(t.leaseType ?? NOT_ON_FILE)}</td>
        <td>${esc(t.expiry ?? NOT_ON_FILE)}</td>
      </tr>`).join("")}
    </tbody>
    ${s.tenants.totalSf ? `<tfoot><tr><td>Total</td><td class="num">${esc(fmtInt(s.tenants.totalSf))} SF</td><td class="num"></td><td></td><td></td></tr></tfoot>` : ""}
  </table>
  ${foot(opts.businessName, "Tenant Profile")}
</section>` : ""}

${s.capitalImprovements.length ? `<section class="page">
  <h2>Capital Improvements</h2>
  <div class="capex">
    ${s.capitalImprovements.map((c) => `<div class="item">
      ${c.year ? `<div class="yr">${esc(c.year)}</div>` : ""}
      <div style="font-weight:600">${esc(c.title)}</div>
      ${c.detail ? `<div class="muted" style="font-size:13px">${esc(c.detail)}</div>` : ""}
    </div>`).join("")}
  </div>
  ${foot(opts.businessName, "Capital Improvements")}
</section>` : ""}

${photos.length ? `<section class="page">
  <h2>Property Photographs</h2>
  <div class="photos">${photos.map((u) => `<img src="${esc(u)}" alt="" />`).join("")}</div>
  ${foot(opts.businessName, "Photographs")}
</section>` : ""}

${s.location.blurb || s.location.anchors.length ? `<section class="page">
  <h2>Location</h2>
  ${s.location.blurb ? `<p>${esc(s.location.blurb)}</p>` : ""}
  ${s.location.anchors.length ? `<div class="anchors">${s.location.anchors.map((a) => `<span class="chip">${esc(a.name)} · ${esc(String(a.meters))}m</span>`).join("")}</div>` : ""}
  ${foot(opts.businessName, "Location")}
</section>` : ""}

${s.marketOverview.length ? `<section class="page">
  <h2>Market Overview</h2>
  <table>
    <tbody>
      ${s.marketOverview.map((r) => `<tr>
        <td>${esc(r.label)}${r.note ? `<div class="muted" style="font-size:11px">${esc(r.note)}</div>` : ""}</td>
        <td class="num">${esc(r.value)}</td>
      </tr>`).join("")}
    </tbody>
  </table>
  <p class="muted" style="font-size:11px;margin-top:16px">Demographic figures: U.S. Census Bureau, American Community Survey. Traffic volumes: Caltrans, nearest state highway segment.</p>
  ${foot(opts.businessName, "Market Overview")}
</section>` : ""}

<section class="page">
  <h2>Disclaimer</h2>
  <p class="disclaimer">${esc(s.disclaimer)}</p>
  ${opts.contact ? `<p class="muted" style="margin-top:24px;font-size:12px">${esc(opts.contact)}</p>` : ""}
  ${foot(opts.businessName, "Disclaimer")}
</section>

</body></html>`;
}

function hasFinancials(s: OMSections): boolean {
  const f = s.financials;
  return [f.askingPrice, f.grossOperatingIncome, f.netOperatingIncome, f.capRatePct, f.buildingSf].some((v) => v != null);
}

function foot(businessName: string, section: string): string {
  return `<div class="foot"><span>${esc(businessName)}</span><span>${esc(section)}</span></div>`;
}

// ─── Availability survey ────────────────────────────────────────────────────────

/**
 * A space's name on the survey's page: its own suite or unit as it is on file; one with none is named by its size,
 * which is what is on file for it (a survey keeps no floor for a space). Never our stored word for "no number". Pure.
 */
export function spaceNamed(sp: SurveySections["properties"][number]["spaces"][number]): string {
  const label = String(sp.label ?? "").trim();
  return label && label !== SPACE_NOT_NUMBERED ? label : sfLabel(sp);
}

/**
 * Which columns a survey's tables carry: Available and Rate always; each of the others only when some space in the
 * whole survey has something in it. The Space column is drawn only when some space has a suite or unit of its own:
 * with none, every cell would repeat the size beside it. Pure.
 */
export function surveyColumns(s: SurveySections): { space: boolean; contig: boolean; lease: boolean; date: boolean; service: boolean; count: number } {
  const all = s.properties.flatMap((p) => p.spaces ?? []);
  const said = (v: unknown) => typeof v === "string" ? !!v.trim() : !!v;
  const c = {
    space: all.some((sp) => { const l = String(sp.label ?? "").trim(); return !!l && l !== SPACE_NOT_NUMBERED; }),
    contig: all.some((sp) => said(sp.maxContiguousSf)),
    lease: all.some((sp) => said(sp.leaseType)),
    date: all.some((sp) => said(sp.dateAvailable)),
    service: all.some((sp) => said(sp.serviceType)),
  };
  return { ...c, count: 2 + [c.space, c.contig, c.lease, c.date, c.service].filter(Boolean).length };
}

/**
 * The tenant-rep deliverable: every available space, under the broker's brand.
 * Properties flow continuously rather than one-per-page, a 25-property survey
 * as 25 pages would be unreadable; the real PA-SC document runs them together.
 */
/** A space with no rent on file says so, never an empty cell or a share of another space's range (W4). */
const RENT_NOT_LISTED = "Rent not listed";
/** A stored day, YYYY-MM-DD, as he reads it ("October 29, 2026"). Pure. */
const dayWords = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** An empty field, said as unknown (Rule 4, BUILD-1031: never "n/a" or a guess). */
const NOT_ON_FILE = "not on file";

export function renderAvailabilitySurvey(
  s: SurveySections,
  opts: { businessName: string; accent?: string; contact?: string; /** His photos of each place, by its listing #id (spacePhotos.ts placedPhotos). */ photosByListing?: Map<number, string[]> },
): string {
  // HIS PHOTOS OF EACH PLACE, UNDER IT (tracker 21-25 T1): the survey's own photos, each under the place it shows, by its typed id.
  const photosOf = (p: SurveySections["properties"][number]) => opts.photosByListing?.get(Number(p.listingId)) ?? [];
  const accent = opts.accent && /^#[0-9a-f]{6}$/i.test(opts.accent) ? opts.accent : "#0F2B46"; // parse-only: hex colour

  // A COLUMN WITH NOTHING IN IT FOR EVERY ROW IS NOT DRAWN, AND NO SPACE IS CALLED "space, not numbered" (the page his
  // client opens, 10-10: every row read "space, not numbered" under Space, and "Max Contig." was empty all the way
  // down). Decided over the whole survey, so every property's table has the same columns.
  const cols = surveyColumns(s);
  const spaceRows = (p: SurveySections["properties"][number]) =>
    (p.spaces ?? []).map((sp) => `<tr>
      ${cols.space ? `<td>${esc(spaceNamed(sp))}</td>` : ""}
      <td class="num">${esc(sfLabel(sp))}</td>
      <td class="num">${esc(rateAsRead(sp.rate) || (sp.rateMin == null ? RENT_NOT_LISTED : ""))}</td>
      ${cols.contig ? `<td class="num">${sp.maxContiguousSf ? `${esc(fmtInt(sp.maxContiguousSf))} SF` : ""}</td>` : ""}
      ${cols.lease ? `<td>${esc(sp.leaseType ?? "")}</td>` : ""}
      ${cols.date ? `<td>${esc(sp.dateAvailable ?? "")}</td>` : ""}
      ${cols.service ? `<td>${esc(sp.serviceType ?? "")}</td>` : ""}
    </tr>${sp.description ? `<tr class="desc"><td colspan="${cols.count}">${esc(sp.description)}</td></tr>` : ""}`).join("");

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(s.title)}${s.presentedBy ? `: ${esc(s.presentedBy)}` : ""}</title>
<meta name="robots" content="noindex" />
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  @page { size: Letter; margin: 0.55in 0.6in; }
  :root { --accent: ${accent}; --ink: #14202C; --muted: #5B6B7C; --line: #E3E8EF; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #F4F6F9; }
  body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); line-height: 1.5; }
  .sheet { width: 8.5in; margin: 24px auto; background: #fff; padding: 0.6in; box-shadow: 0 2px 18px rgba(20,32,44,.10); }
  header { border-bottom: 3px solid var(--accent); padding-bottom: 16px; margin-bottom: 20px; }
  h1 { font-size: 26px; margin: 0 0 4px; letter-spacing: -0.4px; }
  .by { color: var(--muted); font-size: 13.5px; }
  .cover { font-size: 13.5px; margin: 16px 0 22px; }
  .summary { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 26px; }
  .sm { border: 1px solid var(--line); border-radius: 10px; padding: 10px 14px; }
  .smv { font-size: 17px; font-weight: 800; color: var(--accent); }
  .sml { font-size: 10.5px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); }
  .prop { margin-bottom: 26px; page-break-inside: avoid; }
  .prop h2 { font-size: 15px; margin: 0 0 2px; }
  .prop h2 .n { color: var(--accent); margin-right: 8px; }
  .prop .meta { color: var(--muted); font-size: 12px; margin-bottom: 10px; }
  .prop .pph { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0 0 10px; }
  .prop .pph img { width: 100%; height: 1.6in; object-fit: cover; border-radius: 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; font-size: 9.5px; text-transform: uppercase; letter-spacing: .6px; color: var(--muted); border-bottom: 2px solid var(--line); padding: 6px 5px; }
  td { padding: 7px 5px; border-bottom: 1px solid var(--line); vertical-align: top; }
  td.num, th.num { text-align: right; }
  tr.desc td { color: var(--muted); font-size: 11.5px; border-bottom: 1px solid var(--line); padding-top: 0; }
  .pdesc { color: var(--muted); font-size: 12px; margin-top: 8px; }
  footer { margin-top: 30px; border-top: 1px solid var(--line); padding-top: 10px; font-size: 11px; color: var(--muted); display: flex; justify-content: space-between; gap: 12px; }
  .tblwrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  /* On a phone the fixed Letter sheet overflows and clips; go fluid and let each
     property's table scroll sideways inside its own container. Screen only
     print keeps the Letter geometry. */
  @media screen and (max-width: 700px) {
    .sheet { width: auto; margin: 0; padding: 26px 18px 32px; box-shadow: none; }
    h1 { font-size: 22px; }
    .tblwrap table { min-width: 640px; }
    footer { flex-direction: column; gap: 4px; }
  }
  /* Both html and body: Chrome prints the html background, and the grey "desk" around the
     sheet filled the page under the last property (Bug 72, the survey's "empty map"). */
  @media print { html, body { background: #fff; } .sheet { margin: 0; box-shadow: none; width: auto; padding: 0; } }
</style></head>
<body><div class="sheet">
<header>
  <h1>${esc(s.title)}</h1>
  ${s.presentedBy
    ? `<div class="by">Presented by ${esc(s.presentedBy)}${opts.businessName && opts.businessName !== s.presentedBy ? ` · ${esc(opts.businessName)}` : ""}</div>`
    : `<div class="by">${esc(opts.businessName)}</div>`}
</header>

${s.coverNote ? `<p class="cover">${esc(s.coverNote)}</p>` : ""}

<div class="summary">
  <div class="sm"><div class="smv">${esc(String(s.summary.propertyCount))}</div><div class="sml">Properties</div></div>
  <div class="sm"><div class="smv">${esc(String(s.summary.spaceCount))}</div><div class="sml">Available Spaces</div></div>
  ${s.summary.sizeRange ? `<div class="sm"><div class="smv">${esc(s.summary.sizeRange)}</div><div class="sml">Space Sizes</div></div>` : ""}
  ${s.summary.rateKinds?.length
    // Rents of more than one kind: one line for each, never one range over all (Bug 269).
    ? `<div class="sm">${s.summary.rateKinds.map((k) => `<div class="smv">${esc(k.range)}</div>`).join("")}<div class="sml">Asking Rates, by kind of rent</div></div>`
    : s.summary.rateRange ? `<div class="sm"><div class="smv">${esc(s.summary.rateRange)}</div><div class="sml">Asking Rates</div></div>` : ""}
</div>

${s.properties.map((p) => `<div class="prop">
  <h2><span class="n">${esc(String(p.index))}</span>${esc(p.address)}</h2>
  <div class="meta">${[p.shortlistRole ? (p.shortlistRole === "preferred" ? "Preferred" : "Backup") : null, p.status ? `Status: ${p.status}` : null, `${(p.spaces ?? []).length} space${(p.spaces ?? []).length === 1 ? "" : "s"}`,
      p.toured == null ? null : p.toured ? "Toured" : "Not toured", p.availableAsOf ? `Availability as of ${dayWords(p.availableAsOf)}` : null]
    .filter(Boolean).map((x) => esc(String(x))).join("  ·  ")}</div>
  ${photosOf(p).length ? `<div class="pph">${photosOf(p).map((u) => `<img src="${esc(u)}" alt="${esc(p.address)}" />`).join("")}</div>` : ""}
  ${(p.spaces ?? []).length ? `<div class="tblwrap"><table>
    <thead><tr>${cols.space ? "<th>Space</th>" : ""}<th class="num">Available</th><th class="num">Rate</th>${cols.contig ? '<th class="num">Max Contig.</th>' : ""}${cols.lease ? "<th>Lease</th>" : ""}${cols.date ? "<th>Date</th>" : ""}${cols.service ? "<th>Service</th>" : ""}</tr></thead>
    <tbody>${spaceRows(p)}</tbody>
  </table></div>` : ""}
  ${p.propertyDescription ? `<div class="pdesc">${esc(p.propertyDescription)}</div>` : ""}
  ${p.notes ? `<div class="pdesc">${esc(p.notes)}</div>` : ""}
  ${p.fits?.length ? `<div class="pdesc"><b>Fits:</b> ${p.fits.map((x) => esc(x)).join("; ")}</div>` : ""}
  ${p.tradeOffs?.length ? `<div class="pdesc"><b>Trade-offs:</b> ${p.tradeOffs.map((x) => esc(x)).join("; ")}</div>` : ""}
</div>`).join("")}
${s.followUps?.length ? `<div class="prop"><h2>Follow-ups</h2>${s.followUps.map((f) => `<div class="pdesc">${esc(f)}</div>`).join("")}</div>` : ""}
${s.basedOn ? `<p class="pdesc">${esc(s.basedOn)}</p>` : ""}

<footer><span>${/* rule4-ok: the page footer's sign-off, the business itself when no contact */ esc(opts.contact ?? opts.businessName)}</span><span>${esc(s.title)}</span></footer>
</div></body></html>`;
}

// ─── Broker Opinion of Value ────────────────────────────────────────────────────

/**
 * The listing-winning document. Two things are non-negotiable in the layout: the
 * EFFECTIVE DATE sits on the cover (an opinion of value without one is
 * indefensible), and the NOI basis is stamped beside every value so nobody can
 * mistake which income stream was capitalised.
 */
export function renderBov(
  s: BOVSections,
  opts: { businessName: string; accent?: string; contact?: string; licenseNumber?: string },
): string {
  const accent = opts.accent && /^#[0-9a-f]{6}$/i.test(opts.accent) ? opts.accent : "#0F2B46"; // parse-only: hex colour
  const money = (n: number | null | undefined) => (n == null ? NOT_ON_FILE : `$${fmtInt(n)}`);
  const i = s.income;

  const incomeRow = (label: string, value: string, muted = false) =>
    `<tr class="${muted ? "muted-row" : ""}"><td>${esc(label)}</td><td class="num">${esc(value)}</td></tr>`;

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(s.cover.title)}: Broker Opinion of Value</title>
<meta name="robots" content="noindex" />
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  @page { size: Letter; margin: 0; }
  :root { --accent: ${accent}; --ink: #14202C; --muted: #5B6B7C; --line: #E3E8EF; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #F4F6F9; }
  body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); line-height: 1.55; }
  .page { width: 8.5in; min-height: 11in; margin: 24px auto; background: #fff; padding: 0.75in 0.8in;
          box-shadow: 0 2px 18px rgba(20,32,44,.10); position: relative; page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  h1 { font-size: 32px; line-height: 1.1; margin: 0 0 8px; letter-spacing: -0.5px; }
  h2 { font-size: 13px; letter-spacing: 2px; text-transform: uppercase; color: var(--accent); margin: 0 0 18px; font-weight: 800; }
  p { margin: 0 0 12px; }
  .muted { color: var(--muted); }
  .cover { background: var(--accent); color: #fff; display: flex; flex-direction: column; justify-content: flex-end; }
  .cover .eyebrow { font-size: 12px; letter-spacing: 3px; text-transform: uppercase; opacity: .75; margin-bottom: 14px; }
  .cover h1 { font-size: 42px; }
  .cover .addr { font-size: 15px; opacity: .85; margin-bottom: 10px; }
  .cover .prep { font-size: 13px; opacity: .8; margin-bottom: 26px; }
  .cover .value { border-top: 1px solid rgba(255,255,255,.25); padding-top: 18px; }
  .cover .value .label { font-size: 11px; letter-spacing: 2px; text-transform: uppercase; opacity: .75; }
  .cover .value .amount { font-size: 30px; font-weight: 800; margin-top: 4px; }
  .cover .eff { font-size: 12px; opacity: .75; margin-top: 14px; }
  .range { display: flex; gap: 14px; margin-bottom: 22px; }
  .range div { flex: 1; border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; }
  .range .v { font-size: 21px; font-weight: 800; color: var(--accent); }
  .range .l { font-size: 10.5px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); margin-top: 3px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); border-bottom: 2px solid var(--line); padding: 8px 6px; }
  td { padding: 8px 6px; border-bottom: 1px solid var(--line); }
  td.num, th.num { text-align: right; }
  tr.muted-row td { color: var(--muted); }
  tr.total td { font-weight: 800; border-top: 2px solid var(--line); }
  .basis { display: inline-block; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px;
           background: rgba(15,43,70,.07); color: var(--accent); border-radius: 999px; padding: 3px 10px; margin-bottom: 14px; }
  .assump { font-size: 11.5px; color: var(--muted); margin-top: 12px; }
  .warn { border-left: 3px solid #C77700; background: #FFF8EC; padding: 10px 14px; font-size: 12.5px; margin-top: 14px; }
  .disc p { font-size: 10.5px; color: var(--muted); line-height: 1.55; }
  .foot { position: absolute; bottom: 0.45in; left: 0.8in; right: 0.8in; display: flex; justify-content: space-between;
          font-size: 10.5px; color: var(--muted); border-top: 1px solid var(--line); padding-top: 8px; }
  /* Phone screens: the Letter sheet goes fluid (see the memorandum's note). Print keeps Letter. */
  @media screen and (max-width: 700px) {
    .page { width: auto; min-height: 0; margin: 0 0 10px; padding: 28px 18px 24px; box-shadow: none; }
    .cover { min-height: 70vh; }
    .cover h1 { font-size: 30px; }
    .cover .value .amount { font-size: 24px; }
    h1 { font-size: 24px; }
    .range { flex-direction: column; }
    table { display: block; overflow-x: auto; -webkit-overflow-scrolling: touch; white-space: nowrap; }
    .foot { position: static; margin-top: 22px; flex-direction: column; gap: 4px; }
  }
  @media print { html, body { background: #fff; } .page { margin: 0; box-shadow: none; } }
</style></head>
<body>

<section class="page cover">
  <div class="eyebrow">Broker Opinion of Value</div>
  <h1>${esc(s.cover.title)}</h1>
  <div class="addr">${esc(s.cover.address)}</div>
  ${s.cover.preparedFor ? `<div class="prep">Prepared for ${esc(s.cover.preparedFor)}</div>` : ""}
  <div class="value">
    <div class="label">Indicated value range</div>
    <div class="amount">${esc(s.cover.valueLine)}</div>
    <div class="eff">${s.cover.effectiveDate ? `Effective ${esc(daySaid(s.cover.effectiveDate))}` : "Effective date not on file"}${opts.businessName ? ` · ${esc(opts.businessName)}` : ""}</div>
  </div>
</section>

<section class="page">
  <h2>Opinion of Value</h2>
  <span class="basis">${esc(NOI_BASIS_LABEL[s.noiBasis])} income basis</span>
  <div class="range">
    <div><div class="v">${esc(money(s.valueRange.low))}</div><div class="l">Low</div></div>
    <div><div class="v">${esc(money(s.valueRange.midpoint))}</div><div class="l">Midpoint</div></div>
    <div><div class="v">${esc(money(s.valueRange.high))}</div><div class="l">High</div></div>
  </div>
  ${s.summary ? `<p>${esc(s.summary)}</p>` : ""}
  <p class="muted" style="font-size:12px">Derived from ${esc(s.valueRange.basis.join(" and "))}.</p>
  ${s.recommendedListPrice ? `<table style="margin-top:18px"><tbody>
    <tr><td>Recommended list price</td><td class="num">${esc(money(s.recommendedListPrice))}</td></tr>
    <tr><td>Indicated range midpoint</td><td class="num">${esc(money(s.valueRange.midpoint))}</td></tr>
  </tbody></table>
  ${s.recommendedListPrice > s.valueRange.high ? `<div class="warn"><strong>Asking above the indicated range.</strong> ${esc(s.listPriceRationale ?? "")}</div>` : (s.listPriceRationale ? `<p class="muted" style="font-size:12px;margin-top:10px">${esc(s.listPriceRationale)}</p>` : "")}` : ""}
  ${foot(opts.businessName, "Opinion of Value")}
</section>

${s.propertyFacts.length ? `<section class="page">
  <h2>Property</h2>
  <table><tbody>
    ${s.propertyFacts.map((f) => `<tr><td>${esc(f.label)}</td><td class="num">${esc(f.value)}</td></tr>`).join("")}
  </tbody></table>
  ${foot(opts.businessName, "Property")}
</section>` : ""}

${i ? `<section class="page">
  <h2>Income Approach</h2>
  <span class="basis">${esc(NOI_BASIS_LABEL[s.noiBasis])}</span>
  <table><tbody>
    ${incomeRow("Gross scheduled income", money(i.grossScheduledIncome))}
    ${incomeRow(`Less vacancy and credit loss (${s.assumptions.vacancyPct}%)`, `(${fmtInt(i.vacancyLoss)})`, true)}
    ${incomeRow("Effective gross income", money(i.effectiveGrossIncome))}
    ${i.operatingExpenses !== null ? incomeRow("Less operating expenses", `(${fmtInt(i.operatingExpenses)})`, true) : ""}
    ${incomeRow(`Less management (${s.assumptions.managementPct}% of EGI)`, `(${fmtInt(i.managementFee)})`, true)}
    ${i.reserves ? incomeRow(`Less reserves ($${s.assumptions.reservesPerSf}/SF)`, `(${fmtInt(i.reserves)})`, true) : ""}
    ${i.netOperatingIncome !== null
      ? `<tr class="total"><td>Net operating income</td><td class="num">${esc(money(i.netOperatingIncome))}</td></tr>`
      : `<tr class="total"><td>Net operating income</td><td class="num">Not stated</td></tr>`}
  </tbody></table>
  ${i.netOperatingIncome === null
    ? `<div class="warn">Operating expenses were not supplied, so no net operating income and no capitalised value are shown. An NOI estimated from a general expense ratio would not be defensible.</div>`
    : `<table style="margin-top:20px">
        <thead><tr><th>Capitalisation rate</th><th class="num">Indicated value</th></tr></thead>
        <tbody>${i.valueAtCap.map((v) => `<tr><td>${esc(String(v.capRatePct))}%</td><td class="num">${esc(money(v.value))}</td></tr>`).join("")}</tbody>
      </table>`}
  ${s.capRateNote ? `<p class="assump">${esc(s.capRateNote)}</p>` : ""}
  <p class="assump">Assumptions: ${esc(String(s.assumptions.vacancyPct))}% vacancy and credit loss, ${esc(String(s.assumptions.managementPct))}% management fee on effective gross income, reserves at $${esc(String(s.assumptions.reservesPerSf))} per square foot per year. Management is deducted whether or not the owner self-manages, because a purchaser will incur it.</p>
  ${foot(opts.businessName, "Income Approach")}
</section>` : ""}

${s.sales?.comps.length ? `<section class="page">
  <h2>Sales Comparison</h2>
  <table>
    <thead><tr><th>Comparable</th><th>Date</th><th class="num">Price</th><th class="num">SF</th><th class="num">$/SF</th><th class="num">Adj.</th><th class="num">Adj. $/SF</th></tr></thead>
    <tbody>
      ${s.sales.comps.map((c) => `<tr>
        <td>${esc(c.address)}${c.adjustmentNote ? `<div class="muted" style="font-size:11px">${esc(c.adjustmentNote)}</div>` : ""}</td>
        <td>${esc(c.saleDate ?? NOT_ON_FILE)}</td>
        <td class="num">${esc(money(c.salePrice ?? null))}</td>
        <td class="num">${c.buildingSf ? esc(fmtInt(c.buildingSf)) : NOT_ON_FILE}</td>
        <td class="num">${c.pricePerSf ? esc(money(c.pricePerSf)) : NOT_ON_FILE}</td>
        <td class="num">${c.adjustmentPct ? `${esc(String(c.adjustmentPct))}%` : NOT_ON_FILE}</td>
        <td class="num">${c.adjustedPricePerSf ? esc(money(c.adjustedPricePerSf)) : NOT_ON_FILE}</td>
      </tr>`).join("")}
    </tbody>
  </table>
  ${s.sales.impliedLow && s.sales.impliedHigh ? `<div class="range" style="margin-top:20px">
    <div><div class="v">${esc(money(s.sales.lowPerSf))}</div><div class="l">Low $/SF</div></div>
    <div><div class="v">${esc(money(s.sales.medianPerSf))}</div><div class="l">Median $/SF</div></div>
    <div><div class="v">${esc(money(s.sales.highPerSf))}</div><div class="l">High $/SF</div></div>
  </div>
  <p class="assump">Applied to the subject's area, the adjusted range indicates ${esc(money(s.sales.impliedLow))} to ${esc(money(s.sales.impliedHigh))}.</p>` : ""}
  ${foot(opts.businessName, "Sales Comparison")}
</section>` : ""}

${s.positioning ? `<section class="page">
  <h2>Taking It to Market</h2>
  <p>${esc(s.positioning)}</p>
  ${foot(opts.businessName, "Taking It to Market")}
</section>` : ""}

${s.marketOverview.length ? `<section class="page">
  <h2>Market Overview</h2>
  <table><tbody>
    ${s.marketOverview.map((r) => `<tr>
      <td>${esc(r.label)}${r.note ? `<div class="muted" style="font-size:11px">${esc(r.note)}</div>` : ""}</td>
      <td class="num">${esc(r.value)}</td>
    </tr>`).join("")}
  </tbody></table>
  <p class="assump">Demographic figures: U.S. Census Bureau, American Community Survey. Traffic volumes: Caltrans, nearest state highway segment.</p>
  ${foot(opts.businessName, "Market Overview")}
</section>` : ""}

<section class="page">
  <h2>Assumptions and Limiting Conditions</h2>
  <div class="disc">
    ${s.disclaimer.split("\n\n").map((para) => `<p>${esc(para)}</p>`).join("")}
  </div>
  <p class="muted" style="margin-top:22px;font-size:12px">
    ${/* rule4-ok: the page footer's sign-off, the business itself when no contact */ esc(opts.contact ?? opts.businessName)}${opts.licenseNumber ? ` · Licence ${esc(opts.licenseNumber)}` : ""}<br/>
    ${s.cover.effectiveDate ? `Effective ${esc(daySaid(s.cover.effectiveDate))}` : "Effective date not on file"}
  </p>
  ${foot(opts.businessName, "Assumptions and Limiting Conditions")}
</section>

</body></html>`;
}

// ─── Property flyer ─────────────────────────────────────────────────────────────

/**
 * One page, read standing up. A hero photograph, the headline, the facts strip, the
 * blurb, features, and the broker's contact block with a licence number, which is
 * not decoration: California requires the licence identification number and the
 * responsible broker's name on solicitation material (B&P 10140.6, 10 CCR 2773),
 * and a flyer is solicitation material.
 */
export function renderFlyer(
  s: FlyerSections,
  opts: { businessName: string; accent?: string; logoUrl?: string; photoUrls?: string[] },
): string {
  const accent = opts.accent && /^#[0-9a-f]{6}$/i.test(opts.accent) ? opts.accent : "#0F2B46"; // parse-only: hex colour
  const photos = opts.photoUrls ?? [];
  const hero = photos[0] ?? null;
  const rest = photos.slice(1);
  const facts = s.facts;

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc([s.propertyName, purposeSaid(s.purpose)].filter(Boolean).join(": "))}</title>
<meta name="robots" content="noindex" />
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
<style>
  @page { size: Letter; margin: 0; }
  :root { --accent: ${accent}; --ink: #14202C; --muted: #5B6B7C; --line: #E3E8EF; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #F4F6F9; }
  body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); line-height: 1.5; }
  /* One page means one page. A fixed height with the overflow clipped is the only
     thing that survives Chrome's sub-pixel rounding at Letter size; the composer
     caps the blurb, the features and the facts so nothing real reaches the edge. */
  .page { width: 8.5in; height: 11in; overflow: hidden; margin: 24px auto; background: #fff;
          box-shadow: 0 2px 18px rgba(20,32,44,.10); display: flex; flex-direction: column; }
  .badge { display: inline-block; background: var(--accent); color: #fff; font-size: 11px; font-weight: 800;
           letter-spacing: 2px; text-transform: uppercase; padding: 5px 14px; border-radius: 3px; }
  .hero { position: relative; height: 4in; background: #E9EDF2; overflow: hidden; flex: none; }
  .hero img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .hero .scrim { position: absolute; inset: 0; background: linear-gradient(to top, rgba(10,18,28,.80) 0%, rgba(10,18,28,.18) 46%, transparent 72%); }
  .hero .over { position: absolute; left: 0.55in; right: 0.55in; bottom: 0.34in; color: #fff; text-shadow: 0 2px 18px rgba(0,0,0,.55); }
  .nopic { flex: none; display: flex; flex-direction: column; justify-content: flex-end;
           padding: 0.55in; height: 2.35in; background: var(--accent); color: #fff; }
  h1 { font-size: 31px; font-weight: 900; letter-spacing: -0.7px; margin: 11px 0 5px; line-height: 1.08; }
  .addr { font-size: 13.5px; opacity: .95; }
  .body { padding: 0.42in 0.55in 0; flex: 1; min-height: 0; }
  .facts { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid var(--line);
           border-radius: 10px; overflow: hidden; margin-bottom: 20px; }
  .facts div { padding: 11px 13px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .facts div:nth-child(4n) { border-right: none; }
  .facts div:nth-last-child(-n+4) { border-bottom: none; }
  .facts .l { font-size: 9px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); }
  .facts .v { font-size: 15px; font-weight: 800; color: var(--accent); margin-top: 2px; line-height: 1.25; }
  .blurb { font-size: 13.5px; line-height: 1.65; margin: 0 0 18px; }
  .cols { display: flex; gap: 24px; align-items: flex-start; }
  ul.feat { margin: 0; padding-left: 17px; font-size: 12.5px; line-height: 1.8; flex: 1; }
  .thumbs { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; width: 2.9in; flex: none; }
  .thumbs img { width: 100%; height: 1.15in; object-fit: cover; border-radius: 6px; display: block; }
  .contact { flex: none; border-top: 3px solid var(--accent); margin: 0 0.55in; padding: 14px 0 0.42in;
             display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; }
  .contact .who { font-size: 15px; font-weight: 800; }
  .contact .det { font-size: 12px; color: var(--muted); margin-top: 3px; }
  .contact .lic { font-size: 10px; color: var(--muted); margin-top: 6px; }
  .logo { max-height: 44px; max-width: 2in; object-fit: contain; }
  /* Phone screens: one Letter page, fixed at 8.5 x 11in with the overflow clipped, showed
     a client the left half of the flyer. Under 700px it flows instead, no fixed height,
     facts two across, photos under the features. Print keeps the one-page Letter sheet. */
  @media screen and (max-width: 700px) {
    .page { width: auto; height: auto; overflow: visible; margin: 0; box-shadow: none; }
    .hero { height: 56vw; min-height: 200px; }
    .hero .over { left: 18px; right: 18px; bottom: 16px; }
    .nopic { height: auto; padding: 32px 18px 22px; }
    h1 { font-size: 24px; }
    .body { padding: 20px 18px 0; }
    /* Two across. The grid is padded to four cells with empty ones for the Letter layout,
       and ".facts div" also borders the label and value inside each cell; on a phone the
       dividers come from a 1px gap instead, and the padding cells are hidden. */
    .facts { grid-template-columns: repeat(2, 1fr); gap: 1px; background: var(--line); }
    .facts div { border: none !important; }
    .facts > div { background: #fff; }
    .facts > div:empty { display: none; }
    .facts div div { padding: 0; }
    .cols { flex-direction: column; gap: 16px; }
    .thumbs { width: 100%; }
    .thumbs img { height: 28vw; }
    .contact { margin: 18px 18px 0; padding: 14px 0 24px; flex-direction: column; align-items: flex-start; gap: 12px; }
  }
  @media print { html, body { background: #fff; } .page { margin: 0; box-shadow: none; height: 10.98in; } }
</style></head>
<body>
<div class="page">

  ${hero ? `<div class="hero">
    <img src="${esc(hero)}" alt="" />
    <div class="scrim"></div>
    <div class="over">
      ${purposeSaid(s.purpose) ? `<span class="badge">${esc(purposeSaid(s.purpose))}</span>` : ""}
      <h1>${esc(s.headline)}</h1>
      <div class="addr">${esc(s.address)}</div>
    </div>
  </div>` : `<div class="nopic">
    ${purposeSaid(s.purpose) ? `<span class="badge" style="background:rgba(255,255,255,.16)">${esc(purposeSaid(s.purpose))}</span>` : ""}
    <h1>${esc(s.headline)}</h1>
    <div class="addr">${esc(s.address)}</div>
  </div>`}

  <div class="body">
    ${facts.length ? `<div class="facts">
      ${facts.map((f) => `<div><div class="l">${esc(f.label)}</div><div class="v">${esc(f.value)}</div></div>`).join("")}
      ${Array.from({ length: (4 - (facts.length % 4)) % 4 }, () => "<div></div>").join("")}
    </div>` : ""}

    ${s.blurb ? `<p class="blurb">${esc(s.blurb)}</p>` : ""}

    <div class="cols">
      ${s.features.length ? `<ul class="feat">${s.features.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : "<div style=\"flex:1\"></div>"}
      ${rest.length ? `<div class="thumbs">${rest.map((u) => `<img src="${esc(u)}" alt="" />`).join("")}</div>` : ""}
    </div>
  </div>

  <div class="contact">
    <div>
      <div class="who">${esc(s.contact.name ?? opts.businessName)}</div>
      <div class="det">${[s.contact.phone, s.contact.email].filter(Boolean).map((x) => esc(String(x))).join("  ·  ")}</div>
      ${s.contact.name && opts.businessName ? `<div class="det">${esc(opts.businessName)}</div>` : ""}
      ${s.contact.licenseNumber ? `<div class="lic">Licence ${esc(s.contact.licenseNumber)}</div>` : ""}
    </div>
    ${opts.logoUrl ? `<img class="logo" src="${esc(opts.logoUrl)}" alt="" />` : ""}
  </div>

</div></body></html>`;
}

// ─── Monthly landlord report ────────────────────────────────────────────────────

/**
 * The month, on paper. Ordered the way an owner reads it: what happened, what came in,
 * what went out, what is left for them, then the detail behind each of those.
 *
 * The "not supplied" block is printed, not hidden. A report that silently shows nil for
 * something nobody recorded is how an owner finds out in March that December was never
 * reconciled.
 */
export function renderLandlordReport(
  s: LandlordReportSections,
  opts: { businessName: string; accent?: string; logoUrl?: string },
): string {
  const accent = opts.accent && /^#[0-9a-f]{6}$/i.test(opts.accent) ? opts.accent : "#0F2B46"; // parse-only: hex colour
  const f = s.financials;
  const money = (n: number) => esc(fmtMoney(n));

  const unitRows = s.units.map((u) => {
    const due = typeof u.rentDue === "number" ? fmtMoney(u.rentDue) : NOT_ON_FILE;
    const paid = typeof u.rentPaid === "number" ? fmtMoney(u.rentPaid) : NOT_ON_FILE;
    const short = typeof u.rentDue === "number" && typeof u.rentPaid === "number" && u.rentPaid < u.rentDue;
    return `<tr>
      <td><b>${esc(u.unit)}</b></td>
      <td>${/* rule4-ok: says a unit's tenant as not on file, the unknown said */ esc(u.tenant ?? "No tenant on file")}</td>
      <td class="r">${esc(due)}</td>
      <td class="r${short ? " bad" : ""}">${esc(paid)}</td>
      <td>${esc(u.leaseExpiry ?? "")}</td>
    </tr>`;
  }).join("");

  const table = (rows: Array<{ label: string; amount: number; note?: string }>, total: number, totalLabel: string) =>
    rows.length
      ? `<table class="t">
          ${rows.map((r) => `<tr><td>${esc(r.label)}${r.note ? `<span class="note">${esc(r.note)}</span>` : ""}</td><td class="r">${money(r.amount)}</td></tr>`).join("")}
          <tr class="tot"><td>${esc(totalLabel)}</td><td class="r">${money(total)}</td></tr>
        </table>`
      : `<p class="none">Nothing recorded.</p>`;

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(s.propertyName)}: ${esc(s.periodLabel)}</title>
<meta name="robots" content="noindex" />
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
<style>
  @page { size: Letter; margin: 0.6in 0.55in; }
  :root { --accent: ${accent}; --ink: #14202C; --muted: #5B6B7C; --line: #E3E8EF; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #F4F6F9; }
  body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); font-size: 13px; line-height: 1.55; }
  .page { max-width: 7.4in; margin: 22px auto; background: #fff; padding: 34px 38px 40px; box-shadow: 0 2px 18px rgba(20,32,44,.10); }
  header { border-bottom: 3px solid var(--accent); padding-bottom: 14px; margin-bottom: 22px; display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; }
  h1 { font-size: 22px; font-weight: 900; margin: 0 0 3px; letter-spacing: -0.4px; }
  .sub { font-size: 12.5px; color: var(--muted); }
  .period { font-size: 12px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 1.2px; }
  .logo { max-height: 42px; max-width: 1.8in; object-fit: contain; }
  h2 { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.2px; color: var(--muted); margin: 26px 0 8px; }
  .summary { font-size: 13.5px; line-height: 1.7; }
  .cards { display: flex; gap: 10px; margin: 4px 0 6px; }
  .card { flex: 1; border: 1px solid var(--line); border-radius: 10px; padding: 11px 13px; }
  .card .l { font-size: 9.5px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); }
  .card .v { font-size: 19px; font-weight: 900; color: var(--accent); margin-top: 2px; }
  .card .n { font-size: 10.5px; color: var(--muted); margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-size: 9.5px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); font-weight: 800; }
  td.r, th.r { text-align: right; font-variant-numeric: tabular-nums; }
  td.bad { color: #B42318; font-weight: 700; }
  .note { display: block; font-size: 10.5px; color: var(--muted); }
  .t tr.tot td { border-top: 2px solid var(--ink); border-bottom: none; font-weight: 900; padding-top: 9px; }
  .split { display: flex; gap: 26px; }
  .split > div { flex: 1; min-width: 0; }
  .net { margin-top: 18px; border: 2px solid var(--accent); border-radius: 12px; padding: 14px 16px; display: flex; justify-content: space-between; align-items: center; }
  .net .l { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); }
  .net .v { font-size: 24px; font-weight: 900; color: var(--accent); }
  .none { color: var(--muted); font-size: 12.5px; margin: 4px 0 0; }
  ul.plain { margin: 4px 0 0; padding-left: 17px; }
  ul.plain li { margin-bottom: 4px; }
  .missing { margin-top: 24px; border-left: 3px solid #E0A800; background: #FFFBF0; padding: 10px 14px; font-size: 12px; color: #6B5300; }
  .missing b { display: block; margin-bottom: 4px; }
  footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 10.5px; color: var(--muted); }
  /* Phone screens: the sheet already shrinks, but its padding, the side-by-side cards and
     the income/expense split still pushed past the edge. Print keeps the report layout. */
  @media screen and (max-width: 700px) {
    .page { margin: 0; padding: 22px 16px 28px; box-shadow: none; }
    header { flex-direction: column; align-items: flex-start; gap: 10px; }
    .cards { flex-wrap: wrap; }
    .card { flex: 1 1 40%; }
    .split { flex-direction: column; gap: 0; }
    table { display: block; overflow-x: auto; -webkit-overflow-scrolling: touch; }
    .net { flex-direction: column; align-items: flex-start; gap: 4px; }
  }
  @media print { html, body { background: #fff; } .page { margin: 0; box-shadow: none; max-width: none; padding: 0; } }
</style></head>
<body><div class="page">

  <header>
    <div>
      <div class="period">${esc(s.periodLabel)}</div>
      <h1>${esc(s.propertyName)}</h1>
      <div class="sub">${esc(s.address)}</div>
      ${s.landlordName ? `<div class="sub">Prepared for ${esc(s.landlordName)}${s.managerName ? ` by ${esc(s.managerName)}` : ""}</div>` : ""}
    </div>
    ${opts.logoUrl ? `<img class="logo" src="${esc(opts.logoUrl)}" alt="" />` : ""}
  </header>

  ${s.summary ? `<p class="summary">${esc(s.summary)}</p>` : ""}

  <h2>The month at a glance</h2>
  <div class="cards">
    <div class="card">
      <div class="l">Collected</div><div class="v">${money(f.rentCollected)}</div>
      ${f.collectionRatePct !== null ? `<div class="n">${esc(String(f.collectionRatePct))}% of ${money(f.rentDue)} due</div>` : ""}
    </div>
    <div class="card">
      <div class="l">Outstanding</div><div class="v">${money(f.arrears)}</div>
      ${f.arrears > 0 ? `<div class="n">Not yet paid</div>` : `<div class="n">Nothing owed</div>`}
    </div>
    <div class="card">
      <div class="l">Occupancy</div>
      <div class="v">${s.occupancy.pct !== null ? `${esc(String(s.occupancy.pct))}%` : NOT_ON_FILE}</div>
      <div class="n">${esc(String(s.occupancy.occupied))} of ${esc(String(s.occupancy.total))} units</div>
    </div>
  </div>

  <div class="split">
    <div>
      <h2>Money in</h2>
      ${table(s.moneyIn, f.grossIncome, "Total in")}
    </div>
    <div>
      <h2>Money out</h2>
      ${table(s.moneyOut, f.totalOut, "Total out")}
    </div>
  </div>

  <div class="net">
    <div class="l">Net to you${s.landlordName ? "" : ""}</div>
    <div class="v">${money(f.netToOwner)}</div>
  </div>
  ${f.closingBalance !== null ? `<p class="none">Closing balance after this month: ${money(f.closingBalance)}.</p>` : ""}

  ${s.units.length ? `<h2>Rent roll</h2>
  <table>
    <tr><th>Unit</th><th>Tenant</th><th class="r">Due</th><th class="r">Paid</th><th>Lease ends</th></tr>
    ${unitRows}
  </table>` : ""}

  ${s.repairs.length ? `<h2>Repairs done</h2>
  <table>
    <tr><th>Date</th><th>What was done</th><th>Vendor</th><th class="r">Cost</th></tr>
    ${s.repairs.map((r) => `<tr>
      <td>${esc(r.date ?? "")}</td>
      <td>${esc(r.description)}</td>
      <td>${esc(r.vendor ?? "")}</td>
      <td class="r">${typeof r.cost === "number" ? money(r.cost) : NOT_ON_FILE}</td>
    </tr>`).join("")}
  </table>` : ""}

  ${s.maintenance.length ? `<h2>Needs your attention</h2>
  <table>
    <tr><th>Item</th><th>When</th><th class="r">Estimate</th></tr>
    ${s.maintenance.map((m) => `<tr>
      <td>${esc(m.description)}</td>
      <td>${esc(m.urgency ?? "")}</td>
      <td class="r">${typeof m.estimate === "number" ? money(m.estimate) : NOT_ON_FILE}</td>
    </tr>`).join("")}
  </table>` : ""}

  ${s.notes ? `<h2>Notes</h2><p>${esc(s.notes)}</p>` : ""}

  ${s.missing.length ? `<div class="missing">
    <b>Not supplied this month</b>
    <ul class="plain">${s.missing.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>
  </div>` : ""}

  <footer>
    Prepared by ${/* rule4-ok: who prepared it, the business itself when no manager named */ esc(s.managerName ?? opts.businessName)} for ${esc(s.periodLabel)}. Figures are taken from the records held for this property and should be read alongside your own statements.
  </footer>

</div></body></html>`;
}
