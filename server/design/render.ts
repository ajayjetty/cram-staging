/**
 * THE ONE RENDERER FOR THE NEW TEMPLATES (2.12 slice 2a). A page is its title and its sections in place order; the template's tokens become
 * CSS variables, and every library kind is drawn by design/sections.ts. Classic is refused here: classic items are drawn by today's
 * renderers, fed by the row builders (slice 2b), so every item made before keeps its look (rule 18).
 *
 * Not wired to any route or job yet. Nothing publishes or sends from a draw.
 */
import { drawSection, esc, type DrawSection } from "./sections";
import { templateOf, type TemplateKey, type Tokens } from "./templates";

export type ThemedPage = { template: Exclude<TemplateKey, "classic">; title: string; siteName?: string | null; sections: DrawSection[] };
export type ThemedResult = { html: string; notOnFile: string[]; template: string; version: string };

export function stylesheet(t: Tokens): string {
  return `:root{--bg:${t.background};--surface:${t.surface};--ink:${t.ink};--muted:${t.muted};--rule:${t.rule};--accent:${t.accent};--eyebrow:${t.eyebrow};--hero:${t.hero};--hero-ink:${t.heroInk};--hf:${t.headingFont};--bf:${t.bodyFont};--hw:${t.headingWeight};--ht:${t.headingTracking};--et:${t.eyebrowTracking};--r:${t.radius}px;--gap:${t.sectionGap}px}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--bf);font-size:17px;line-height:1.65;overflow-x:hidden}
img{max-width:100%;display:block}a{color:var(--accent)}
h1,h2,h3{font-family:var(--hf);font-weight:var(--hw);letter-spacing:var(--ht);line-height:1.15;margin:0 0 .5em;overflow-wrap:anywhere}
h1{font-size:clamp(2.2rem,6vw,4.2rem)}h2{font-size:clamp(1.6rem,3.6vw,2.5rem)}h3{font-size:1.2rem}
.oj-eyebrow{color:var(--eyebrow);font-size:.75rem;font-weight:600;letter-spacing:var(--et);text-transform:uppercase;margin-bottom:.8em}
.oj-nav{display:flex;justify-content:space-between;align-items:center;padding:20px 16px;max-width:1120px;margin:0 auto;font-family:var(--hf);font-size:1.15rem}
.oj-wrap{max-width:1120px;margin:0 auto;padding:0 16px}
.oj-s{padding:calc(var(--gap)/2) 0}.oj-s+.oj-s{border-top:1px solid var(--rule)}
.oj-hero{background:var(--hero);color:var(--hero-ink);padding:calc(var(--gap)*1.1) 16px;display:grid;gap:32px;max-width:none}
.oj-hero-inner{max-width:1120px;margin:0 auto;width:100%}.oj-hero .oj-lede{font-size:1.2rem;max-width:40em;opacity:.9}
.oj-hero-img{max-width:1120px;width:100%;margin:0 auto;border-radius:var(--r);aspect-ratio:16/9;object-fit:cover}
.oj-prose{max-width:44em}.oj-prose p{margin:0 0 1em}
.oj-grid{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));margin-top:24px}
.oj-card{display:block;background:var(--surface);border:1px solid var(--rule);border-radius:var(--r);overflow:hidden;color:inherit;text-decoration:none;margin:0}
.oj-card-img{aspect-ratio:4/3;object-fit:cover;width:100%}.oj-card-body{padding:20px}.oj-card-body p{margin:.4em 0 0;color:var(--muted)}
.oj-price{font-family:var(--hf);font-size:1.6rem}.oj-price span{font-size:.9rem;color:var(--muted)}
.oj-pairs{display:grid;gap:0 32px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));margin:24px 0 0}
.oj-pairs div{border-top:1px solid var(--rule);padding:12px 0}.oj-pairs dt{color:var(--muted);font-size:.85rem}.oj-pairs dd{margin:0;font-family:var(--hf);font-size:1.25rem;overflow-wrap:anywhere}
.oj-list details{border-top:1px solid var(--rule);padding:14px 0}.oj-list summary{cursor:pointer;font-weight:600}
.oj-row{display:grid;grid-template-columns:minmax(0,9em) minmax(0,1fr);gap:16px;border-top:1px solid var(--rule);padding:14px 0}.oj-when{color:var(--muted)}
.oj-gallery{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));margin-top:24px}
.oj-gallery figure{margin:0}.oj-gallery img{border-radius:var(--r);aspect-ratio:4/3;object-fit:cover;width:100%}.oj-gallery figcaption{color:var(--muted);font-size:.85rem;padding-top:6px}
.oj-stars{color:var(--accent)}blockquote cite{display:block;margin-top:12px;font-style:normal;color:var(--muted)}
.oj-table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--rule)}th{color:var(--muted);font-weight:600}
.oj-cta{background:var(--surface);border-radius:var(--r);padding:40px 24px;text-align:center}.oj-cta .oj-prose{margin:0 auto}
.oj-button{display:inline-block;background:var(--accent);color:#fff;border:0;border-radius:var(--r);padding:12px 22px;font:600 1rem var(--bf);text-decoration:none;cursor:pointer}
.oj-form{display:grid;gap:12px;max-width:32em;margin-top:16px}.oj-form label{display:grid;gap:4px;font-size:.9rem;color:var(--muted)}
.oj-form input{font:inherit;padding:10px 12px;border:1px solid var(--rule);border-radius:var(--r);background:var(--surface);color:var(--ink)}
.oj-nof{color:var(--muted);font-style:italic}
.oj-foot{padding:32px 16px;text-align:center;color:var(--muted);font-size:.85rem}
@media print{.oj-s{break-inside:avoid}.oj-hero{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`;
}

export function renderThemedPage(page: ThemedPage): ThemedResult {
  const tpl = templateOf(page.template);
  if (!tpl.tokens) throw new Error(`template ${page.template} has no tokens`);
  const notOnFile: string[] = [];
  const body = page.sections
    .map((s) => { const r = drawSection(s); notOnFile.push(...r.notOnFile); return r.html; })
    .join("\n");
  const name = page.siteName ? esc(page.siteName) : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(page.title)}</title><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${esc(tpl.tokens.fontsHref)}">
<style>${stylesheet(tpl.tokens)}</style></head><body data-template="${tpl.key}" data-version="${tpl.version}">
${name ? `<header class="oj-nav">${name}</header>` : ""}<main>
${body}
</main>${name ? `<footer class="oj-foot">${name}</footer>` : ""}</body></html>`;
  return { html, notOnFile, template: tpl.key, version: tpl.version };
}
