/**
 * THE SECTION LIBRARY'S DRAWS (2.12 slice 2a, IMPACT-2.12 sections 4 and 5). One draw per library kind, shared by the four new templates:
 * the template changes only the tokens (design/templates.ts), read through CSS variables set by design/render.ts. Classic is not drawn here;
 * its draws stay today's renderers (rule 18).
 *
 * Pure: the input is a section already read from its rows, with its refs resolved and its figures printed by the record's own formatter.
 * Code never reads the words to decide anything (rule 4). A figure is a slot `[[n]]` in the words, filled from figures[n-1]; a figure with
 * no value on file prints "not on file" and is named in notOnFile (rule 3).
 */
import type { LIBRARY_KINDS } from "../entities/horizontal/pageSection";

export type LibraryKind = (typeof LIBRARY_KINDS)[number];

/** A figure as the record's formatter printed it, or null when the record has no value on file. */
export type Figure = { label: string; printed: string | null };

/** One item, its parts as stored (pageSectionItems) or resolved from a ref (a photo's URL, a review's quote, a listing's title). */
export type SectionItem = {
  title?: string | null; detail?: string | null; label?: string | null; value?: string | null; was?: string | null;
  q?: string | null; a?: string | null; quote?: string | null; attribution?: string | null; rating?: number | null;
  price?: string | null; cadence?: string | null; when?: string | null; url?: string | null; caption?: string | null;
  cells?: string[] | null; href?: string | null;
};

export type DrawSection = {
  kind: LibraryKind; heading?: string | null; eyebrow?: string | null; words?: string | null;
  items?: SectionItem[]; figures?: Figure[];
  /** Header row for a table section. */ columns?: string[];
  /** Where a lead form posts; with none, the form is drawn without a send button (nothing sends from a draw). */ formAction?: string | null;
};

export type DrawResult = { html: string; notOnFile: string[] };

export const esc = (s: unknown): string =>
  // parse-only: HTML escaping of stored text for drawing; nothing is decided from it
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Only http(s), site-relative and mailto/tel addresses are drawn as links or images. */
const safeUrl = (u: string | null | undefined): string | null => {
  if (!u) return null;
  const t = u.trim();
  // parse-only: an address scheme checked so only web, mail and phone links are drawn; machine data
  return /^(https?:\/\/|\/(?!\/)|mailto:|tel:)/i.test(t) ? t : null;
};

/** Words to paragraphs, each `[[n]]` slot filled from figures. A slot with no figure behind it is also "not on file". */
export function fillWords(words: string | null | undefined, figures: Figure[] = [], notOnFile: string[]): string {
  if (!words) return "";
  return words
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const parts = p.split(/\[\[(\d+)\]\]/);
      const html = parts
        .map((part, i) => {
          // parse-only: line breaks drawn as <br>; formatting only
          if (i % 2 === 0) return esc(part).replace(/\n/g, "<br>");
          const f = figures[Number(part) - 1];
          if (f && f.printed != null) return `<span class="oj-fig">${esc(f.printed)}</span>`;
          notOnFile.push(f ? f.label : `figure ${part}`);
          return `<span class="oj-fig oj-nof">not on file</span>`;
        })
        .join("");
      return `<p>${html}</p>`;
    })
    .join("");
}

const head = (s: DrawSection) =>
  (s.eyebrow ? `<div class="oj-eyebrow">${esc(s.eyebrow)}</div>` : "") + (s.heading ? `<h2>${esc(s.heading)}</h2>` : "");

const img = (it: SectionItem, cls = "") => {
  const u = safeUrl(it.url);
  return u ? `<img class="${cls}" src="${esc(u)}" alt="${esc(it.caption ?? it.title ?? "")}" loading="lazy">` : "";
};

const card = (it: SectionItem, n: string[], figs: Figure[]) => {
  const href = safeUrl(it.href);
  const inner =
    img(it, "oj-card-img") +
    `<div class="oj-card-body">` +
    (it.label ? `<div class="oj-eyebrow">${esc(it.label)}</div>` : "") +
    (it.title ? `<h3>${esc(it.title)}</h3>` : "") +
    (it.price ? `<div class="oj-price">${esc(it.price)}${it.cadence ? ` <span>/ ${esc(it.cadence)}</span>` : ""}</div>` : "") +
    (it.detail ? fillWords(it.detail, figs, n) : "") +
    `</div>`;
  return href ? `<a class="oj-card" href="${esc(href)}">${inner}</a>` : `<div class="oj-card">${inner}</div>`;
};

const pairs = (items: SectionItem[]) =>
  `<dl class="oj-pairs">${items
    .map((it) => `<div><dt>${esc(it.label ?? it.title)}</dt><dd>${esc(it.value ?? it.detail ?? "")}${it.was ? ` <s>${esc(it.was)}</s>` : ""}</dd></div>`)
    .join("")}</dl>`;

const KIND_OF_DRAW: Record<LibraryKind, "hero" | "prose" | "grid" | "pairs" | "list" | "gallery" | "quotes" | "table" | "contact" | "cta" | "form" | "raw"> = {
  hero: "hero", cover: "hero",
  text: "prose", about: "prose", blog_post: "prose", disclaimer: "prose", location: "prose", map: "prose",
  features: "grid", cards: "grid", services: "grid", pricing: "grid", team: "grid", listings: "grid", blog_index: "grid",
  facts: "pairs", stats: "pairs", space_details: "pairs", terms: "pairs",
  faq: "list", schedule: "list",
  gallery: "gallery", photos: "gallery",
  testimonials: "quotes", table: "table", contact: "contact", cta: "cta", form: "form", raw: "raw",
};

/** Draw one section in the library's markup; the template is applied by render.ts's stylesheet. */
export function drawSection(s: DrawSection): DrawResult {
  const notOnFile: string[] = [];
  const items = s.items ?? [];
  const figs = s.figures ?? [];
  const words = fillWords(s.words, figs, notOnFile);
  const draw = KIND_OF_DRAW[s.kind];
  let body: string;
  switch (draw) {
    case "hero": {
      const photo = items.find((i) => safeUrl(i.url));
      body =
        `<div class="oj-hero-inner">${s.eyebrow ? `<div class="oj-eyebrow">${esc(s.eyebrow)}</div>` : ""}` +
        (s.heading ? `<h1>${esc(s.heading)}</h1>` : "") + `<div class="oj-lede">${words}</div></div>` +
        (photo ? img(photo, "oj-hero-img") : "");
      return { html: `<section class="oj-s oj-hero oj-k-${s.kind}">${body}</section>`, notOnFile };
    }
    case "prose": body = head(s) + `<div class="oj-prose">${words}</div>` + (items.length ? pairs(items) : ""); break;
    case "grid": body = head(s) + (words ? `<div class="oj-prose">${words}</div>` : "") + `<div class="oj-grid">${items.map((i) => card(i, notOnFile, figs)).join("")}</div>`; break;
    case "pairs": body = head(s) + (words ? `<div class="oj-prose">${words}</div>` : "") + pairs(items); break;
    case "list":
      body = head(s) + (words ? `<div class="oj-prose">${words}</div>` : "") +
        `<div class="oj-list">${items
          .map((i) => s.kind === "faq"
            ? `<details><summary>${esc(i.q ?? i.title)}</summary><p>${esc(i.a ?? "")}</p></details>`
            : `<div class="oj-row"><div class="oj-when">${esc(i.when ?? i.label ?? "")}</div><div><strong>${esc(i.title ?? "")}</strong>${i.detail ? `<p>${esc(i.detail)}</p>` : ""}</div></div>`)
          .join("")}</div>`;
      break;
    case "gallery":
      body = head(s) + (words ? `<div class="oj-prose">${words}</div>` : "") +
        `<div class="oj-gallery">${items.filter((i) => safeUrl(i.url)).map((i) => `<figure>${img(i)}${i.caption ? `<figcaption>${esc(i.caption)}</figcaption>` : ""}</figure>`).join("")}</div>`;
      break;
    case "quotes":
      body = head(s) + `<div class="oj-grid">${items
        .map((i) => `<blockquote class="oj-card"><div class="oj-card-body">${i.rating ? `<div class="oj-stars" aria-label="${esc(i.rating)} of 5">${"★".repeat(Math.max(0, Math.min(5, i.rating)))}</div>` : ""}<p>${esc(i.quote ?? "")}</p>${i.attribution ? `<cite>${esc(i.attribution)}</cite>` : ""}</div></blockquote>`)
        .join("")}</div>`;
      break;
    case "table":
      body = head(s) + `<div class="oj-table-wrap"><table>${s.columns?.length ? `<thead><tr>${s.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>` : ""}<tbody>${items
        .map((i) => `<tr>${(i.cells ?? []).map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table></div>`;
      break;
    case "contact":
      body = head(s) + `<div class="oj-prose">${words}</div><dl class="oj-pairs">${items
        .map((i) => { const h = safeUrl(i.href); return `<div><dt>${esc(i.label ?? "")}</dt><dd>${h ? `<a href="${esc(h)}">${esc(i.value ?? h)}</a>` : esc(i.value ?? "")}</dd></div>`; })
        .join("")}</dl>`;
      break;
    case "cta": {
      const link = items.map((i) => ({ i, h: safeUrl(i.href) })).find((x) => x.h);
      body = `<div class="oj-cta">${head(s)}<div class="oj-prose">${words}</div>${link ? `<a class="oj-button" href="${esc(link.h)}">${esc(link.i.title ?? link.i.label ?? "")}</a>` : ""}</div>`;
      break;
    }
    case "form": {
      const action = safeUrl(s.formAction);
      const fields = items.map((i, n) => `<label>${esc(i.label ?? i.title)}<input name="f${n}" type="text"></label>`).join("");
      body = head(s) + `<div class="oj-prose">${words}</div>` +
        (action ? `<form class="oj-form" method="post" action="${esc(action)}">${fields}<button class="oj-button" type="submit">Send</button></form>` : `<div class="oj-form">${fields}</div>`);
      break;
    }
    case "raw": body = head(s) + `<div class="oj-prose">${words}</div>`; break;
  }
  return { html: `<section class="oj-s oj-k-${s.kind}"><div class="oj-wrap">${body}</div></section>`, notOnFile };
}

/** Every library kind has a draw (D8's 25 of 25, plus the new kinds). */
export const DRAWN_KINDS = Object.keys(KIND_OF_DRAW) as LibraryKind[];
