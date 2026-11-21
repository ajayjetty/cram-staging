/**
 * The addendum as a page.
 *
 * Plain, dense and unmistakably a legal instrument rather than a marketing piece. The
 * firm drops this into DocuSign, so the signature blocks have to sit where a signing
 * tool expects them: at the end, one per party, with room to write and a printed name
 * beneath the line.
 *
 * Deliberately no logo and no colour. An addendum carrying brand furniture reads as
 * marketing, and the one thing this document has to look like is part of the contract.
 */
import type { Addendum } from "./addendum";

const esc = (s: string): string =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); // parse-only: HTML escaping

export function addendumHtml(a: Addendum, opts: { footer?: string } = {}): string {
  const paragraphs = a.paragraphs
    .map((t, i) => `<li><span class="n">${i + 1}.</span><span class="t">${esc(t)}</span></li>`)
    .join("\n");

  const signatures = a.signature.parties
    .map(
      p => `
      <div class="sig">
        <div class="line"></div>
        <div class="who">${esc(p)}</div>
        <div class="meta">Name and title</div>
        <div class="line short"></div>
        <div class="meta">Date</div>
      </div>`
    )
    .join("\n");

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(a.heading)}</title>
<style>
  @page { size: Letter; margin: 0.9in 0.85in; }
  * { box-sizing: border-box; }
  body {
    font-family: "Times New Roman", Georgia, serif;
    font-size: 11.5pt; line-height: 1.5; color: #111; margin: 0;
  }
  h1 {
    font-size: 13pt; text-align: center; text-transform: uppercase;
    letter-spacing: 0.06em; margin: 0 0 1.6em; font-weight: bold;
  }
  .recital { margin: 0 0 1em; text-align: justify; }
  ol { list-style: none; padding: 0; margin: 1.4em 0 0; }
  li { display: flex; gap: 0.7em; margin: 0 0 0.9em; text-align: justify; page-break-inside: avoid; }
  .n { flex: 0 0 1.6em; }
  .t { flex: 1; }
  .sigs {
    margin-top: 3em; display: flex; flex-wrap: wrap; gap: 2.5em;
    page-break-inside: avoid;
  }
  .sig { flex: 1 1 42%; min-width: 240px; }
  .line { border-bottom: 1px solid #111; height: 2.2em; }
  .line.short { border-bottom: 1px solid #111; height: 2em; width: 60%; margin-top: 1.4em; }
  .who { font-weight: bold; margin-top: 0.3em; }
  .meta { font-size: 9pt; color: #555; }
  .foot {
    margin-top: 2.5em; padding-top: 0.8em; border-top: 0.5pt solid #bbb;
    font-size: 8.5pt; color: #555;
  }
</style></head>
<body>
  <h1>${esc(a.heading)}</h1>
  ${a.recitals.map(r => `<p class="recital">${esc(r)}</p>`).join("\n  ")}
  <ol>
${paragraphs}
  </ol>
  <div class="sigs">
${signatures}
  </div>
  ${opts.footer ? `<div class="foot">${esc(opts.footer)}</div>` : ""}
</body></html>`;
}
