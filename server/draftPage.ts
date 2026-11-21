/**
 * A DRAFTED PAGE AT ITS ADDRESS, /s/<slug> (the owner's spec 10-22, HORIZONTAL-ONE-WAY, kind 1): the same addresses the landing
 * pages have. The page is the words Claude wrote, with each bound figure read from the views at the moment it is shown
 * (draftValues.ts), so a change to a record shows on every page that binds it, at once.
 *
 * WHO SEES WHAT (the owner's rule for public pages, 10-22):
 *  - THE BUSINESS IS THE STORED PAGE'S, NEVER THE REQUEST'S. The address finds the stored versions (drafts.ts versionsAtAddress);
 *    the business whose figures are read is the one on that stored row. Nothing in the URL, the query or a header names a business,
 *    a view, a row or a column: those come only from the page's own bindings (draftBindings), read for that page's business.
 *  - ONLY ITS OWN BOUND FIGURES: the renderer reads the bindings of the one version it shows and nothing else, through the
 *    read-only role behind the account wall (readBound): no general query.
 *  - A version nobody published opens only for its owner, signed in, with the draft line on top; anyone else gets the same
 *    "not available" as an address with no page. A published version opens for anyone.
 * Every interpolated value is escaped: this page is public.
 */
import type { Request, Response } from "express";
import { COOKIE_NAME } from "../shared/const";
import { verifyToken } from "./_core/auth";
import { bindingsOf, NOT_ON_FILE, versionsAtAddress, type DraftRow } from "./drafts";
import { readBound, type BoundValue } from "./draftValues";
import { esc, withDraftBanner } from "./micrositePublic";

/** The signed-in person's business, when the request carries a sign-in; null otherwise. */
async function signedInBusiness(req: Request): Promise<number | null> {
  const token = (req as { cookies?: Record<string, string> }).cookies?.[COOKIE_NAME];
  const user = token ? await verifyToken(token) : null;
  if (!user) return null;
  const { getBusinessByUserId } = await import("./db");
  const biz = await getBusinessByUserId(user.userId);
  return biz?.id ?? null;
}

// ── The words as a page ─────────────────────────────────────────────────────────────────────────────────────────────

/** Where a link may go: the web, an email, a phone. parse-only: a URL's scheme. Pure. */
const SAFE_LINK = (u: string): boolean => /^(https?:\/\/|mailto:|tel:)/i.test(u.trim());

/** One line's inline marks: **bold** and [words](link), on text already escaped. Pure. */
function inline(escaped: string): string {
  // parse-only: our own page text's inline marks (bold, a link), on escaped text
  const bold = escaped.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // parse-only: our own page text's link mark
  return bold.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, words: string, url: string) => {
    const raw = url.split("&amp;").join("&");
    return SAFE_LINK(raw) ? `<a href="${url}"${raw.startsWith("http") ? " rel=\"noopener\"" : ""}>${words}</a>` : words;
  });
}

/**
 * THE PAGE'S BODY FROM ITS WORDS: a line starting "# ", "## " or "### " is a heading, "- " or "* " a point in a list, a blank line
 * ends a paragraph. Each marker is its bound figure as written now, or "not on file". Everything is escaped first. Pure.
 */
export function pageBody(content: string, values: Map<string, BoundValue>): string {
  // The figures go in after the escape, each by a mark of ours no text can hold.
  const figures: string[] = [];
  const marked = (() => {
    let out = "";
    let i = 0;
    for (;;) {
      const at = content.indexOf("{{", i);
      const end = at < 0 ? -1 : content.indexOf("}}", at + 2);
      if (at < 0 || end < 0) break;
      const name = content.slice(at + 2, end).trim();
      const v = values.get(name);
      const shown = v?.shown ?? null;
      figures.push(shown == null ? `<span class="nof">${esc(NOT_ON_FILE)}</span>` : `<span class="fig">${esc(shown)}</span>`);
      out += content.slice(i, at) + `\u0000${figures.length - 1}\u0000`;
      i = end + 2;
    }
    return out + content.slice(i);
  })();
  const put = (html: string): string => {
    let out = "";
    const parts = html.split("\u0000");
    for (let k = 0; k < parts.length; k++) out += k % 2 === 1 ? figures[Number(parts[k])] ?? "" : parts[k];
    return out;
  };
  const html: string[] = [];
  let para: string[] = [];
  let list: string[] = [];
  let table: string[][] = [];
  /** A table's cells from one "| a | b |" line. Pure. */
  const cells = (t: string): string[] => { const inner = t.trim().replace(/^\|/, "").replace(/\|$/, ""); return inner.split("|").map((c) => c.trim()); }; // parse-only: our own page text's table mark
  const flushTable = () => {
    if (!table.length) return;
    const [headRow, ...rows] = table;
    html.push(`<div class="tw"><table><thead><tr>${headRow.map((c) => `<th>${inline(esc(c))}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(esc(c))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
    table = [];
  };
  const flush = () => {
    if (para.length) { html.push(`<p>${para.map((l) => inline(esc(l))).join("<br>")}</p>`); para = []; }
    if (list.length) { html.push(`<ul>${list.map((l) => `<li>${inline(esc(l))}</li>`).join("")}</ul>`); list = []; }
    flushTable();
  };
  for (const raw of marked.split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) { flush(); continue; }
    const t = line.trimStart();
    // A table: lines starting "|", the first its heading row; a "|---|---|" line under it is only the mark that it is one.
    if (t.startsWith("|")) {
      if (para.length || list.length) { const keep = table; table = []; flush(); table = keep; }
      // parse-only: our own page text's table separator line
      if (/^\|?[\s:|-]+\|?$/.test(t) && t.indexOf("-") >= 0) continue;
      table.push(cells(t));
      continue;
    }
    flushTable();
    const level = t.startsWith("### ") ? 3 : t.startsWith("## ") ? 2 : t.startsWith("# ") ? 1 : 0;
    if (level) { flush(); html.push(`<h${level}>${inline(esc(t.slice(level + 1).trim()))}</h${level}>`); continue; }
    if (t.startsWith("- ") || t.startsWith("* ")) { if (para.length) { html.push(`<p>${para.map((l) => inline(esc(l))).join("<br>")}</p>`); para = []; } list.push(t.slice(2)); continue; }
    if (list.length) { html.push(`<ul>${list.map((l) => `<li>${inline(esc(l))}</li>`).join("")}</ul>`); list = []; }
    para.push(t);
  }
  flush();
  return put(html.join("\n"));
}

/** The first paragraph's words, for the page's description line (a published page only). Pure. */
function firstWords(body: string): string {
  const p = body.indexOf("<p>");
  if (p < 0) return "";
  const end = body.indexOf("</p>", p);
  // parse-only: HTML markup stripped from our own rendered body
  return body.slice(p + 3, end < 0 ? undefined : end).replace(/<[^>]+>/g, " ").split(/\s+/).join(" ").trim().slice(0, 300);
}

/** The whole page, from one version and its figures as read now. Pure. */
export function renderDraftPage(version: DraftRow, values: BoundValue[], opts: { canonical: string; draft: boolean }): string {
  const byMarker = new Map(values.map((v) => [v.marker, v] as const));
  const body = pageBody(version.content, byMarker);
  const title = (version.title ?? "").trim() || "Page";
  const description = opts.draft ? "" : firstWords(body);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
${description ? `<meta name="description" content="${esc(description)}">` : ""}
<link rel="canonical" href="${esc(opts.canonical)}">
${opts.draft ? `<meta name="robots" content="noindex,nofollow">` : ""}
<style>
:root{--ink:#1d2433;--muted:#5b6475;--line:#e3e7ee;--accent:#1f5fbf;--bg:#fbfcfe}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:960px;margin:0 auto;padding:48px 20px 64px}
h1{font-size:2.1rem;line-height:1.2;margin:0 0 16px}h2{font-size:1.35rem;margin:36px 0 10px}h3{font-size:1.1rem;margin:24px 0 8px}
p{margin:0 0 14px}ul{margin:0 0 16px;padding-left:22px}li{margin:4px 0}a{color:var(--accent)}
.fig{font-weight:600}.nof{color:var(--muted);font-style:italic}
.tw{overflow-x:auto;margin:0 0 18px}table{border-collapse:collapse;width:100%;font-size:15px}th,td{border:1px solid var(--line);padding:7px 9px;text-align:left;vertical-align:top}th{background:#f1f4f9}
</style></head>
<body><main>
${body}
</main></body></html>`;
  return opts.draft ? withDraftBanner(html) : html;
}

/**
 * THE /s/<slug> ANSWER FOR A DRAFTED PAGE: true when the address is a drafted page's and the answer was sent (the page, or the
 * same "not available" a missing page gets); false when no drafted page has the address (the landing pages answer it then).
 */
export async function serveDraftPage(req: Request, res: Response): Promise<boolean> {
  const slug = String(req.params.slug ?? "");
  const versions = await versionsAtAddress(slug);
  if (!versions.length) return false;
  // Every version of one address is one business's: the stored rows say whose, nothing else does.
  const businessId = versions[0].businessId;
  const published = versions.find((v) => v.publishedAt != null) ?? null;
  const owner = (await signedInBusiness(req)) === businessId;
  // The owner sees the newest version; anyone else the newest published one, or nothing.
  const shown = owner ? versions[0] : published;
  if (!shown) {
    res.status(404).type("html").send("<!doctype html><meta charset='utf-8'><title>Not found</title><body style='font-family:system-ui;padding:3rem'>This page isn't available.</body>");
    return true;
  }
  // Only this version's own bindings, read for the stored page's business.
  const { values } = await readBound(businessId, await withBusiness(businessId, () => bindingsOf(businessId, shown.id)));
  const draft = shown.publishedAt == null;
  const canonical = `${req.protocol}://${req.get("host")}/s/${encodeURIComponent(slug)}`;
  if (draft) { res.setHeader("Cache-Control", "private, no-store"); res.setHeader("X-Robots-Tag", "noindex, nofollow"); }
  else res.setHeader("Cache-Control", "no-cache");
  res.status(200).type("html").send(renderDraftPage(shown, values, { canonical, draft }));
  return true;
}

/** A read of the stored page's own rows, inside that business's wall. */
async function withBusiness<T>(businessId: number, fn: () => Promise<T>): Promise<T> {
  const { withBusinessScope } = await import("./tenant");
  return withBusinessScope(businessId, fn);
}
