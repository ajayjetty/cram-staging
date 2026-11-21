/**
 * The buy-side documents, rendered. Same posture as render.ts: print-grade HTML,
 * every value through esc(), served unauthenticated behind an unguessable slug.
 *
 * These pages contain no generated prose at all. Every sentence on them was composed
 * in code from the memorandum's own figures (omRead.ts), which is why there is no
 * compliance pass here: there is nothing model-written to check.
 */
import { esc } from "../../micrositePublic";
import { daySaid } from "./daySaid";
import type { CompareRow, CritiqueRow } from "./omRead";

export type OmCritiqueSections = {
  title: string;
  /** The uploaded file the critique reads. Named so the owner knows what was read. */
  sourceFile: string;
  rows: CritiqueRow[];
  disagreements: string[];
  questions: string[];
  preparedOn: string | null;
};

export type OmComparisonSections = {
  title: string;
  aName: string;
  bName: string;
  aSource: string;
  bSource: string;
  rows: CompareRow[];
  preparedOn: string | null;
};

const VERDICT_LABEL: Record<CritiqueRow["verdict"], string> = {
  agrees: "Checks out",
  disagrees: "Does not reconcile",
  unverifiable: "Cannot be verified from the document",
  computed: "Computed from their figures",
  "not stated": "Not stated",
};

const VERDICT_TONE: Record<CritiqueRow["verdict"], string> = {
  agrees: "good",
  disagrees: "bad",
  unverifiable: "warn",
  computed: "calc",
  "not stated": "warn",
};

const SHELL_CSS = `
  @page { size: Letter; margin: 0; }
  :root { --ink: #14202C; --muted: #5B6B7C; --line: #E3E8EF; --accent: #0F2B46; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #F4F6F9; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); line-height: 1.55; }
  .page { width: 8.5in; min-height: 11in; margin: 24px auto; background: #fff; padding: 0.75in 0.8in; box-shadow: 0 2px 18px rgba(20,32,44,.10); }
  h1 { font-size: 26px; margin: 0 0 4px; letter-spacing: -0.4px; }
  h2 { font-size: 12px; letter-spacing: 2px; text-transform: uppercase; color: var(--accent); margin: 26px 0 12px; font-weight: 800; }
  .sub { color: var(--muted); font-size: 13px; margin-bottom: 20px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); border-bottom: 2px solid var(--line); padding: 7px 6px; }
  td { padding: 8px 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
  .tag { display: inline-block; font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
  .tag.good { background: #E7F3EB; color: #1E6B3A; }
  .tag.bad { background: #FBE9E7; color: #A03020; }
  .tag.warn { background: #FCF3E3; color: #8A6014; }
  .tag.calc { background: #EAF0F7; color: #0F2B46; }
  ul { margin: 0; padding-left: 18px; font-size: 13px; }
  li { margin-bottom: 8px; }
  .honesty { margin-top: 28px; font-size: 11px; color: var(--muted); border-top: 1px solid var(--line); padding-top: 10px; line-height: 1.5; }
  .tblwrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  /* On a phone the fixed Letter sheet overflows and clips; go fluid and let the
     tables scroll sideways inside their own container instead. Screen only
     print keeps the Letter geometry. */
  @media screen and (max-width: 700px) {
    .page { width: auto; min-height: 0; margin: 0; padding: 26px 18px 32px; box-shadow: none; }
    h1 { font-size: 21px; }
    .tblwrap table { min-width: 560px; }
  }
  @media print { html, body { background: #fff; } .page { margin: 0; box-shadow: none; } }
`;

const HONESTY_LINE =
  "Every figure on this page is either quoted from the memorandum as written, or arithmetic on figures the memorandum itself states. " +
  "No market data, comparable sales, or outside assumptions were used. An item that reads \"Cannot be verified from the document\" is a claim the document does not support from within itself, a question to ask, not a finding of fault.";

export function renderOmCritique(
  s: OmCritiqueSections,
  opts: { businessName: string },
): string {
  const rowHtml = (r: CritiqueRow) => `<tr>
    <td><strong>${esc(r.label)}</strong></td>
    <td>${r.claimed ? esc(r.claimed) : "<span style='color:#5B6B7C'>n/a</span>"}</td>
    <td>${r.computed ? esc(r.computed) : "<span style='color:#5B6B7C'>n/a</span>"}</td>
    <td><span class="tag ${VERDICT_TONE[r.verdict]}">${esc(VERDICT_LABEL[r.verdict])}</span><div style="color:#5B6B7C;margin-top:4px">${esc(r.note)}</div></td>
  </tr>`;

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(s.title)}: memorandum review</title>
<meta name="robots" content="noindex" />
<style>${SHELL_CSS}</style></head>
<body><div class="page">
  <h1>Memorandum review: ${esc(s.title)}</h1>
  <div class="sub">Their figures, checked against each other. Read from ${esc(s.sourceFile)}${s.preparedOn ? ` on ${esc(daySaid(s.preparedOn))}` : ""} by ${esc(opts.businessName)}.</div>

  <h2>Claimed against computed</h2>
  <div class="tblwrap"><table>
    <thead><tr><th style="width:20%">Figure</th><th style="width:18%">As the memorandum states it</th><th style="width:18%">As their own figures compute</th><th>Reading</th></tr></thead>
    <tbody>${s.rows.map(rowHtml).join("")}</tbody>
  </table></div>

  ${s.disagreements.length ? `<h2>Where the document disagrees with itself</h2>
  <ul>${s.disagreements.map(d => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}

  ${s.questions.length ? `<h2>What to ask before an offer</h2>
  <ul>${s.questions.map(q => `<li>${esc(q)}</li>`).join("")}</ul>` : ""}

  <div class="honesty">${esc(HONESTY_LINE)}</div>
</div></body></html>`;
}

export function renderOmComparison(
  s: OmComparisonSections,
  opts: { businessName: string },
): string {
  const cell = (v: string) =>
    v === "not stated" ? `<span style="color:#8A6014">not stated</span>` : esc(v);

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(s.title)}</title>
<meta name="robots" content="noindex" />
<style>${SHELL_CSS}</style></head>
<body><div class="page">
  <h1>${esc(s.title)}</h1>
  <div class="sub">Side by side on the figures each memorandum states, per square foot where both sizes are known.
  Read from ${esc(s.aSource)} and ${esc(s.bSource)}${s.preparedOn ? ` on ${esc(daySaid(s.preparedOn))}` : ""} by ${esc(opts.businessName)}.</div>

  <div class="tblwrap"><table>
    <thead><tr><th style="width:34%">Figure</th><th style="width:28%">${esc(s.aName)}</th><th style="width:28%">${esc(s.bName)}</th><th></th></tr></thead>
    <tbody>${s.rows.map(r => `<tr>
      <td><strong>${esc(r.label)}</strong></td>
      <td>${cell(r.a)}</td>
      <td>${cell(r.b)}</td>
      <td>${r.computed ? `<span class="tag calc">computed</span>` : `<span class="tag warn" style="background:#F1F4F8;color:#5B6B7C">as claimed</span>`}</td>
    </tr>`).join("")}</tbody>
  </table></div>

  <div class="honesty">${esc(HONESTY_LINE)} A figure one memorandum states and the other does not is shown as "not stated" for the one that lacks it. It is never estimated to fill the table.</div>
</div></body></html>`;
}
