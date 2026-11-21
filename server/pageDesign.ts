/**
 * ONE DESIGN FOR EVERY PAGE HE SENDS OUT (the owner's word, 10-11 night: the brochures, the listing websites and the client
 * survey pages "are the main things that get sent out, so being beautiful is very important"). One design system, three
 * templates, typed blocks. The website page (/s/), the client survey page and the brochure page all render through
 * `renderDesignedPage`, so a change of look is made once.
 *
 *   editorial       a magazine: warm paper, large serif headings, full-bleed photographs
 *   modern_dark     bold and dark, like today's product sites: glow, glass cards, large type
 *   classic_broker  clean and white, a deep maroon accent, serif titles over a quiet sans
 *
 * His own colour (brand.primary) replaces the template's accent when it is set; his logo sits in the header. Every
 * string handed in is text, escaped here: a caller never writes HTML, except through the one `raw` block it owns.
 * Photos are https addresses of HIS library, resolved by the caller; nothing here fetches or invents a picture.
 * Nothing in it says where a fact came from: a block holds only what the caller read from his records.
 *
 * Shared code: no trade words.
 */

export type PageTemplate = "editorial" | "modern_dark" | "classic_broker";

/** The templates, in the order they are offered, with the name he reads. */
export const PAGE_TEMPLATES: ReadonlyArray<{ key: PageTemplate; label: string }> = [
  { key: "classic_broker", label: "Classic broker" },
  { key: "editorial", label: "Editorial" },
  { key: "modern_dark", label: "Modern dark" },
];
export const DEFAULT_TEMPLATE: PageTemplate = "classic_broker";

/** A stored or typed template key, read: an unknown one is the default. Pure. */
export function templateFor(v: unknown): PageTemplate {
  return PAGE_TEMPLATES.some((t) => t.key === v) ? (v as PageTemplate) : DEFAULT_TEMPLATE;
}

/**
 * WHICH DESIGN A WEBSITE PAGE USES is the page's own fact (G3.8, 10-17): its `look` column (one of the templates above) and
 * its own colour, `accent`, "#rrggbb" (entities/horizontal/page.ts). A page with no look is one made before the design: it
 * keeps its first look. They were a design entry inside the page's sections; that entry was copied to its columns once
 * (scripts/copy-g3-8-1017.ts), and nothing reads it now.
 */
/** A colour in the "#rrggbb" form, or null. Pure. */
export function hexColour(v: unknown): string | null {
  // parse-only: a colour's own shape, #rrggbb
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toLowerCase() : null;
}

export type PageBrand = {
  name: string;
  logoUrl?: string | null;
  primary?: string | null;
  secondary?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
};
export type PagePhoto = { url: string; caption?: string | null };
export type PageFact = { label: string; value: string };
export type PageBlock =
  | { kind: "hero"; eyebrow?: string; title: string; subtitle?: string; photo?: PagePhoto | null; facts?: PageFact[]; cta?: { label: string; href: string } | null }
  | { kind: "facts"; heading?: string; items: PageFact[] }
  /** A deal's terms as a table: each row its value now and, when it moved, what it was. */
  | { kind: "terms"; heading?: string; rows: Array<{ label: string; value: string; was?: string }> }
  | { kind: "table"; heading?: string; columns: string[]; rows: string[][] }
  | { kind: "text"; heading?: string; body: string }
  | { kind: "features"; heading?: string; items: Array<{ title: string; description?: string }> }
  | { kind: "gallery"; heading?: string; photos: PagePhoto[] }
  | { kind: "cards"; heading?: string; cards: Array<{ title: string; subtitle?: string; photo?: PagePhoto | null; facts?: PageFact[]; note?: string; href?: string }> }
  | { kind: "faq"; heading?: string; items: Array<{ q: string; a: string }> }
  | { kind: "map"; heading?: string; address: string; href?: string }
  | { kind: "contact"; heading?: string; body?: string }
  | { kind: "disclaimer"; body: string }
  /** A form that posts to the page's own address (a website page's lead form). `done`: the line shown once sent. */
  | { kind: "form"; id?: string; heading: string; body?: string; action: string; fields: Array<{ name: string; label: string; type?: "text" | "email" | "tel"; required?: boolean }>; button: string; done?: string }
  | { kind: "raw"; html: string };

export type DesignedPage = {
  template: PageTemplate;
  brand: PageBrand;
  title: string;
  description?: string;
  blocks: PageBlock[];
  /** Extra head HTML the caller owns (JSON-LD and the like), passed through as given. */
  head?: string;
  canonical?: string;
  ogImage?: string | null;
};

// ─── Text ────────────────────────────────────────────────────────────────────

/**
 * A page's questions from its facts on file (the owner's word, 10-12: "lots of FAQs" on every page). When the model
 * wrote questions they stay as they are (no text of theirs is read to find what they cover: that would be a rule on
 * words); when it wrote none, one for each figure on file and one for where it is (its own place). Either way, one for
 * how to reach the business (its phone and email on file). Nothing is asked whose answer is not on file. Format only:
 * the labels and values are the page's own. Pure.
 */
export function faqFromFacts(o: { asked: Array<{ q: string; a: string }>; facts: PageFact[]; place?: string | null; name?: string | null; phone?: string | null; email?: string | null }): Array<{ q: string; a: string }> {
  // parse-only: trailing full stop
  const sentence = (v: string) => (v.trim().endsWith(".") ? v.trim() : `${v.trim()}.`);
  // A label written in capitals (an abbreviation) keeps them; any other starts lower case inside the question.
  const inQuestion = (label: string) => (label.slice(0, 2) === label.slice(0, 2).toUpperCase() ? label : label.charAt(0).toLowerCase() + label.slice(1));
  const out = [...o.asked];
  if (!o.asked.length) {
    for (const f of o.facts) {
      if (!f.label.trim() || !f.value.trim()) continue;
      out.push({ q: `What about the ${inQuestion(f.label.trim())}?`, a: sentence(f.value) });
    }
    if (o.place?.trim()) out.push({ q: "Where is it?", a: sentence(o.place) });
  }
  const reach = [o.phone ? `call ${o.phone}` : "", o.email ? `email ${o.email}` : ""].filter(Boolean).join(" or ");
  if (reach) out.push({ q: "How do I ask a question or arrange a visit?", a: o.name ? `${o.name}: ${reach}.` : `${reach.charAt(0).toUpperCase()}${reach.slice(1)}.` });
  return out;
}

export function esc(s: unknown): string {
  // parse-only: HTML/JSON escaping
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}
// parse-only: a colour's own shape, #rrggbb
const HEX = /^#[0-9a-fA-F]{6}$/;
// parse-only: hex colour format
const hexOr = (v: unknown, fallback: string): string => (HEX.test(String(v ?? "")) ? String(v) : fallback);
/** An https address only: a photo or a logo that is not one is not shown. Pure. */
export const httpsUrl = (v: unknown): string => {
  const s = String(v ?? "").trim();
  // parse-only: URL scheme
  return s.startsWith("https://") ? s : "";
};
const paragraphs = (body: string): string =>
  // parse-only: HTML/JSON escaping
  String(body ?? "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
// parse-only: digits of a phone / number
const telOf = (phone: string): string => phone.replace(/[^0-9+]/g, "");

// ─── The templates' own tokens ───────────────────────────────────────────────

type Tokens = {
  fonts: string; heading: string; body: string;
  bg: string; surface: string; ink: string; muted: string; line: string; accent: string; accentInk: string;
  heroOverlay: string; radius: string; shadow: string; headingWeight: number; headingCase: string; tracking: string;
  dark: boolean;
};

const FONT_LINK = (families: string) =>
  `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?${families}&display=swap" rel="stylesheet">`;

function tokensFor(t: PageTemplate, brand: PageBrand): Tokens {
  if (t === "editorial") {
    return {
      fonts: FONT_LINK("family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Inter:wght@400;500;600"),
      heading: "'Fraunces',Georgia,serif", body: "'Inter',-apple-system,'Segoe UI',Roboto,sans-serif",
      bg: "#f7f3ec", surface: "#fffdf9", ink: "#1c1a17", muted: "#625b52", line: "#e6ddd0",
      accent: hexOr(brand.primary, "#a4472a"), accentInk: "#ffffff",
      heroOverlay: "linear-gradient(180deg,rgba(20,16,12,.05) 0%,rgba(20,16,12,.25) 45%,rgba(20,16,12,.78) 100%)",
      radius: "6px", shadow: "0 1px 2px rgba(28,26,23,.06),0 12px 32px rgba(28,26,23,.08)",
      headingWeight: 600, headingCase: "none", tracking: "-0.015em", dark: false,
    };
  }
  if (t === "modern_dark") {
    return {
      fonts: FONT_LINK("family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600"),
      heading: "'Space Grotesk','Inter',sans-serif", body: "'Inter',-apple-system,'Segoe UI',Roboto,sans-serif",
      bg: "#0a0c11", surface: "rgba(255,255,255,.045)", ink: "#f1f4fa", muted: "#9aa4b8", line: "rgba(255,255,255,.10)",
      accent: hexOr(brand.primary, "#7c6cff"), accentInk: "#ffffff",
      heroOverlay: "linear-gradient(90deg,rgba(10,12,17,.78) 0%,rgba(10,12,17,.45) 55%,rgba(10,12,17,.10) 100%),linear-gradient(180deg,rgba(10,12,17,.35) 0%,rgba(10,12,17,.45) 50%,rgba(10,12,17,.96) 100%)",
      radius: "18px", shadow: "0 0 0 1px rgba(255,255,255,.06),0 24px 60px rgba(0,0,0,.45)",
      headingWeight: 700, headingCase: "none", tracking: "-0.025em", dark: true,
    };
  }
  return {
    fonts: FONT_LINK("family=Playfair+Display:wght@600;700&family=Inter:wght@400;500;600"),
    heading: "'Playfair Display',Georgia,serif", body: "'Inter',-apple-system,'Segoe UI',Roboto,sans-serif",
    bg: "#ffffff", surface: "#ffffff", ink: "#1b1d22", muted: "#5d6370", line: "#e7e4e1",
    accent: hexOr(brand.primary, "#7b1e2e"), accentInk: "#ffffff",
    heroOverlay: "linear-gradient(180deg,rgba(18,14,16,.10) 0%,rgba(18,14,16,.35) 50%,rgba(18,14,16,.82) 100%)",
    radius: "10px", shadow: "0 1px 2px rgba(27,29,34,.05),0 10px 28px rgba(27,29,34,.07)",
    headingWeight: 700, headingCase: "none", tracking: "-0.01em", dark: false,
  };
}

function css(k: Tokens): string {
  return `
:root{--bg:${k.bg};--surface:${k.surface};--ink:${k.ink};--muted:${k.muted};--line:${k.line};--accent:${k.accent};--accent-ink:${k.accentInk};--accent-text:${k.dark ? "color-mix(in srgb,var(--accent) 45%,#fff)" : "var(--accent)"};
  --radius:${k.radius};--shadow:${k.shadow};--heading:${k.heading};--body:${k.body};--wrap:1120px}
*{box-sizing:border-box}html,body{margin:0}
body{font-family:var(--body);color:var(--ink);background:var(--bg);line-height:1.65;font-size:17px;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
${k.dark ? "body{background:radial-gradient(1200px 600px at 80% -10%,color-mix(in srgb,var(--accent) 22%,transparent),transparent 60%),var(--bg)}" : ""}
img{max-width:100%;display:block}
a{color:inherit}
h1,h2,h3{font-family:var(--heading);font-weight:${k.headingWeight};letter-spacing:${k.tracking};line-height:1.12;margin:0;text-transform:${k.headingCase}}
.wrap{max-width:var(--wrap);margin:0 auto;padding:0 22px}
.top{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--bg) 86%,transparent);backdrop-filter:saturate(1.4) blur(12px);-webkit-backdrop-filter:saturate(1.4) blur(12px);border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;height:64px}
.brand{display:flex;align-items:center;gap:12px;font-weight:600;font-size:15px;text-decoration:none;min-width:0}
.brand img{height:34px;width:auto;object-fit:contain}
.brand span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 20px;border-radius:999px;font-weight:600;font-size:15px;text-decoration:none;border:1px solid transparent;transition:transform .15s ease,box-shadow .15s ease;white-space:nowrap}
.btn:hover{transform:translateY(-1px)}
.btn.primary{background:var(--accent);color:var(--accent-ink);box-shadow:0 8px 24px color-mix(in srgb,var(--accent) 35%,transparent)}
.btn.ghost{border-color:var(--line);color:var(--ink);background:var(--surface)}
.top .btn{padding:9px 16px;font-size:14px}
.hero{position:relative;min-height:min(78vh,720px);display:flex;align-items:flex-end;color:#fff;overflow:hidden;background:color-mix(in srgb,var(--accent) 80%,#000)}
.hero.plain{min-height:auto;color:var(--ink);background:transparent;padding:72px 0 24px}
.hero .media{position:absolute;inset:0}
.hero img.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hero .shade{position:absolute;inset:0;background:${k.heroOverlay}}
/* Classic broker: the words on white beside the photograph, as a printed brochure's cover. */
.t-classic_broker .hero:not(.plain){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);min-height:auto;background:var(--bg);color:var(--ink);align-items:stretch}
.t-classic_broker .hero:not(.plain) .media{position:relative;grid-column:2;grid-row:1;min-height:560px}
.t-classic_broker .hero:not(.plain) .shade{display:none}
.t-classic_broker .hero:not(.plain) .inner{grid-column:1;grid-row:1;align-self:center;padding:64px 0}
.t-classic_broker .hero:not(.plain) .inner .wrap{max-width:none;padding:0 48px 0 max(22px,calc((100vw - var(--wrap))/2 + 22px))}
.t-classic_broker .hero:not(.plain) .eyebrow{color:var(--accent-text)}
.t-classic_broker .hero:not(.plain) h1{font-size:clamp(34px,4.4vw,58px)}
.t-classic_broker .hero:not(.plain) .chips li{background:var(--surface);border-color:var(--line);backdrop-filter:none}
.t-classic_broker .hero:not(.plain) .btn.ghost{border-color:var(--line)}
.t-classic_broker .hero:not(.plain)::after{content:"";position:absolute;left:0;right:0;bottom:0;height:6px;background:var(--accent)}
/* Editorial: a magazine cover, the title large on paper and the photograph full width beneath it. */
.t-editorial .hero:not(.plain){display:flex;flex-direction:column-reverse;align-items:stretch;min-height:auto;background:var(--bg);color:var(--ink)}
.t-editorial .hero:not(.plain) .media{position:relative;height:min(64vh,620px)}
.t-editorial .hero:not(.plain) .shade{display:none}
.t-editorial .hero:not(.plain) .inner{padding:64px 0 40px}
.t-editorial .hero:not(.plain) .eyebrow{color:var(--accent-text)}
.t-editorial .hero:not(.plain) h1{font-size:clamp(44px,8vw,104px);max-width:14ch;font-weight:600}
.t-editorial .hero:not(.plain) .chips li{background:transparent;border-color:var(--ink);backdrop-filter:none}
.t-editorial .hero:not(.plain) .btn.ghost{border-color:var(--ink)}
.hero .inner{position:relative;padding:72px 0 56px;width:100%}
/* A hero with no photo has its room from its own padding; the words' box adds none, so no blank band above them. */
.hero.plain .inner{padding:0}
.eyebrow{display:inline-block;font-size:13px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;opacity:.9;margin-bottom:14px}
.hero.plain .eyebrow{color:var(--accent-text)}
.hero h1{font-size:clamp(36px,6.2vw,72px);max-width:16ch}
.hero p.sub{font-size:clamp(17px,2vw,21px);max-width:60ch;margin:18px 0 0;opacity:.92}
.chips{display:flex;flex-wrap:wrap;gap:10px;margin:26px 0 0;padding:0;list-style:none}
.chips li{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:9px 14px;border-radius:999px;font-size:14px}
.hero.plain .chips li{background:var(--surface);border-color:var(--line)}
.chips b{font-weight:600}
.hero .cta{margin-top:30px;display:flex;gap:12px;flex-wrap:wrap}
section.band{padding:72px 0}
section.band+section.band{padding-top:8px}
.sech{font-size:clamp(26px,3.4vw,38px);margin-bottom:28px}
.lead p{font-size:19px;max-width:68ch;color:var(--ink);margin:0 0 16px}
.facts{display:grid;grid-template-columns:repeat(var(--cols,3),1fr);gap:14px}
.fact{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:20px 22px;box-shadow:var(--shadow)}
.fact span{display:block;font-size:13px;color:var(--muted);letter-spacing:.04em;text-transform:uppercase}
.fact b{display:block;font-family:var(--heading);font-size:24px;margin-top:6px;line-height:1.2;word-break:break-word}
.terms{overflow-x:auto;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);box-shadow:var(--shadow)}
.terms table{width:100%;border-collapse:collapse;font-size:16px}
.terms th{text-align:left;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:600;padding:14px 20px;border-bottom:1px solid var(--line)}
.terms td{padding:14px 20px;border-bottom:1px solid var(--line);vertical-align:top}
.terms tr:last-child td{border-bottom:0}
.terms td s{color:var(--muted)}
.terms.grid td:first-child{font-weight:600}
.terms .none{color:var(--muted);font-size:14px}
.feat{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}
.feat div{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:22px 24px;box-shadow:var(--shadow)}
.feat h3{font-size:19px;display:flex;gap:10px;align-items:baseline}
.feat h3::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--accent);transform:translateY(-2px)}
.feat p{margin:8px 0 0;color:var(--muted)}
.gallery{display:grid;grid-template-columns:repeat(4,1fr);grid-auto-rows:220px;gap:12px}
.gallery figure{margin:0;position:relative;border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow)}
.gallery figure:first-child{grid-column:span 2;grid-row:span 2}
.gallery.g1{grid-template-columns:1fr;grid-auto-rows:min(60vh,520px)}
.gallery.g1 figure:first-child,.gallery.g2 figure:first-child{grid-column:auto;grid-row:auto}
.gallery.g2{grid-template-columns:1fr 1fr;grid-auto-rows:380px}
.gallery.g3{grid-template-columns:2fr 1fr;grid-auto-rows:220px}
.gallery.g3 figure:first-child{grid-column:1;grid-row:span 2}
.gallery.g4{grid-template-columns:1fr 1fr;grid-auto-rows:300px}
.gallery.g4 figure:first-child,.gallery.gm figure:first-child{grid-column:auto;grid-row:auto}
.gallery.gm{grid-template-columns:repeat(3,1fr);grid-auto-rows:240px}
.gallery.gm.r1 figure:last-child{grid-column:span 3}
.gallery.gm.r2 figure:last-child{grid-column:span 2}
.gallery img{width:100%;height:100%;object-fit:cover}
.gallery figcaption{position:absolute;left:0;right:0;bottom:0;padding:22px 14px 10px;font-size:13px;color:#fff;background:linear-gradient(180deg,transparent,rgba(0,0,0,.6))}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px}
.pph{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:10px 0}.pph img{width:100%;height:110px;object-fit:cover;border-radius:6px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow);display:flex;flex-direction:column;text-decoration:none}
.card img{width:100%;aspect-ratio:16/10;object-fit:cover}
.card .body{padding:20px 22px 22px;display:flex;flex-direction:column;gap:10px;flex:1}
.card h3{font-size:21px}
.card .subt{color:var(--muted);font-size:15px;margin:0}
.card ul{list-style:none;margin:4px 0 0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:8px 14px}
.card li span{display:block;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.card li b{font-weight:600;font-size:15px}
.card .note{margin-top:auto;padding-top:12px;border-top:1px solid var(--line);font-size:15px;color:var(--ink)}
.faq{max-width:820px}
.faq details{border-bottom:1px solid var(--line);padding:4px 0}
.faq summary{cursor:pointer;list-style:none;font-weight:600;font-size:18px;padding:18px 40px 18px 0;position:relative}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";position:absolute;right:4px;top:12px;font-size:26px;font-weight:400;color:var(--accent-text);transition:transform .2s}
.faq details[open] summary::after{transform:rotate(45deg)}
.faq details p{margin:0 0 18px;color:var(--muted);max-width:70ch}
.mapcard{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:24px 26px;box-shadow:var(--shadow)}
.mapcard b{font-family:var(--heading);font-size:22px}
.contact{background:var(--accent);color:var(--accent-ink);border-radius:calc(var(--radius) + 6px);padding:44px 36px;display:flex;flex-wrap:wrap;gap:24px;align-items:center;justify-content:space-between}
.contact h2{font-size:clamp(26px,3vw,36px)}
.contact p{margin:8px 0 0;opacity:.9;max-width:52ch}
.contact .btn.primary{background:var(--accent-ink);color:var(--accent-text);box-shadow:none}
.contact .btn.ghost{background:transparent;border-color:color-mix(in srgb,var(--accent-ink) 45%,transparent);color:var(--accent-ink)}
.formcard{max-width:640px;background:var(--surface);border:1px solid var(--line);border-radius:calc(var(--radius) + 6px);padding:34px 32px;box-shadow:var(--shadow)}
.formcard .sech{margin-bottom:10px}
.formbody{color:var(--muted);margin:0 0 20px}
.formcard form{display:grid;gap:14px}
.formcard label span{display:block;font-size:13px;font-weight:600;margin-bottom:6px;color:var(--muted)}
.formcard input{width:100%;padding:13px 15px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit}
.formcard input:focus{outline:2px solid var(--accent);outline-offset:1px}
.formcard .btn{justify-self:start;border:0;cursor:pointer;font:inherit;font-weight:600}
.done{background:color-mix(in srgb,var(--accent) 12%,transparent);border-radius:12px;padding:12px 16px;font-weight:600;margin:0 0 18px}
.disclaimer{font-size:13px;color:var(--muted);max-width:90ch}
footer{padding:36px 0 110px;border-top:1px solid var(--line);color:var(--muted);font-size:14px}
footer .wrap{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between}
.bar{position:fixed;left:12px;right:12px;bottom:12px;z-index:30;display:none;gap:10px;padding:10px;border-radius:999px;background:color-mix(in srgb,var(--surface) 92%,transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid var(--line);box-shadow:0 12px 40px rgba(0,0,0,.18)}
.bar .btn{flex:1}
@media (max-width:760px){
  body{font-size:16px;padding-bottom:88px}
  .top .btn{display:none}
  .bar{display:flex}
  .hero{min-height:72vh}
  .t-classic_broker .hero:not(.plain){grid-template-columns:1fr}
  .t-classic_broker .hero:not(.plain) .media{grid-column:1;grid-row:1;min-height:300px}
  .t-classic_broker .hero:not(.plain) .inner{grid-column:1;grid-row:2;padding:36px 0 44px}
  .t-classic_broker .hero:not(.plain) .inner .wrap{padding:0 22px}
  .t-editorial .hero:not(.plain) .media{height:46vh}
  /* On a phone the cover's title leaves room for its subtitle, figures and button on the first screen. */
  .t-editorial .hero:not(.plain) h1{font-size:clamp(32px,9.5vw,40px)}
  .t-editorial .hero:not(.plain) .inner{padding:40px 0 28px}
  .chips li{padding:7px 12px;font-size:13.5px}
  .hero .inner{padding:56px 0 40px}
  .hero.plain{padding:36px 0 8px}
  /* The call bar at the foot carries the call on a phone: the hero's own call button is not said twice. */
  .hero .btn.call{display:none}
  .terms.grid{overflow:visible;border:0;background:transparent;box-shadow:none}
  .terms.grid thead{display:none}
  .terms.grid table,.terms.grid tbody,.terms.grid tr,.terms.grid td{display:block;width:100%}
  .terms.grid tr{border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);box-shadow:var(--shadow);padding:6px 0;margin-bottom:12px}
  .terms.grid td{display:flex;justify-content:space-between;gap:16px;padding:8px 16px;border:0;text-align:right}
  .terms.grid td::before{content:attr(data-label);color:var(--muted);font-size:13px;font-weight:500;text-align:left}
  section.band{padding:52px 0}
  .facts{grid-template-columns:1fr 1fr}
  .fact{padding:16px 16px}
  .fact b{font-size:18px}
  .gallery{grid-template-columns:1fr 1fr;grid-auto-rows:150px}
  .gallery figure:first-child{grid-column:span 2;grid-row:span 2}
  .gallery.g1,.gallery.g2{grid-template-columns:1fr;grid-auto-rows:240px}
  .gallery.g1 figure:first-child,.gallery.g2 figure:first-child{grid-column:auto;grid-row:auto}
  .gallery.g3{grid-template-columns:1fr 1fr;grid-auto-rows:150px}
  .gallery.g3 figure:first-child{grid-column:span 2;grid-row:span 1}
  .gallery.g4,.gallery.gm{grid-template-columns:1fr 1fr;grid-auto-rows:150px}
  .gallery.gm.r1 figure:last-child,.gallery.gm.r2 figure:last-child{grid-column:auto}
  .gallery.gm.p1 figure:last-child{grid-column:span 2}
  .contact{padding:32px 24px}
}
@media print{.top,.bar{display:none}.hero{min-height:0}.hero .inner{padding:0 0 16px!important}.hero h1{font-size:30px!important;line-height:1.15}.fact{padding:10px 14px}.fact b{font-size:19px;margin-top:2px}.hero .cta{margin-top:14px}section.band{padding:18px 0}section.band+section.band{padding-top:4px}.sech{margin-bottom:10px}.contact{padding:18px 24px}.fact,.card,.contact,.map{break-inside:avoid}.sech{break-after:avoid;page-break-after:avoid}*{box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}footer{padding:12px 0 0;break-before:avoid;break-inside:avoid}}
`;
}

// ─── Blocks ──────────────────────────────────────────────────────────────────

const head2 = (h?: string) => (h ? `<h2 class="sech">${esc(h)}</h2>` : "");
const band = (inner: string, cls = "") => `<section class="band${cls ? ` ${cls}` : ""}"><div class="wrap">${inner}</div></section>`;
const imgOf = (p: PagePhoto | null | undefined, alt: string, cls = "") => {
  const url = httpsUrl(p?.url);
  // Eager, never lazy: a page is also printed to PDF and photographed whole, and a lazy image never paints there.
  return url ? `<img${cls ? ` class="${cls}"` : ""} src="${esc(url)}" alt="${esc(p?.caption || alt)}">` : "";
};

function block(b: PageBlock, brand: PageBrand): string {
  switch (b.kind) {
    case "hero": {
      const bg = imgOf(b.photo, b.title, "bg");
      const media = bg ? `<div class="media">${bg}<div class="shade"></div></div>` : "";
      const facts = (b.facts ?? []).filter((f) => f.label && f.value);
      const cta = b.cta && b.cta.href ? `<a class="btn primary" href="${esc(b.cta.href)}">${esc(b.cta.label)}</a>` : "";
      const call = brand.phone ? `<a class="btn ghost call" href="tel:${esc(telOf(brand.phone))}">Call ${esc(brand.phone)}</a>` : "";
      return `<header class="hero${bg ? "" : " plain"}">${media}<div class="inner"><div class="wrap">`
        + `${b.eyebrow ? `<span class="eyebrow">${esc(b.eyebrow)}</span>` : ""}<h1>${esc(b.title)}</h1>`
        + `${b.subtitle ? `<p class="sub">${esc(b.subtitle)}</p>` : ""}`
        + `${facts.length ? `<ul class="chips">${facts.map((f) => `<li>${esc(f.label)} <b>${esc(f.value)}</b></li>`).join("")}</ul>` : ""}`
        + `${cta || call ? `<div class="cta">${cta}${call}</div>` : ""}</div></div></header>`;
    }
    case "facts": {
      const items = b.items.filter((f) => f.label && f.value);
      // Columns by count, so a row is never left with one alone: 6 is two rows of 3, 8 two of 4.
      const cols = items.length <= 4 ? items.length : items.length % 3 === 0 ? 3 : 4;
      return items.length ? band(head2(b.heading) + `<div class="facts" style="--cols:${cols}">${items.map((f) => `<div class="fact"><span>${esc(f.label)}</span><b>${esc(f.value)}</b></div>`).join("")}</div>`) : "";
    }
    case "terms": {
      const rows = b.rows.filter((r) => r.label && r.value);
      if (!rows.length) return "";
      const was = rows.some((r) => r.was);
      return band(head2(b.heading) + `<div class="terms"><table><thead><tr><th>Term</th><th>Now</th>${was ? "<th>Was</th>" : ""}</tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td><b>${esc(r.value)}</b></td>${was ? `<td>${r.was ? `<s>${esc(r.was)}</s>` : ""}</td>` : ""}</tr>`).join("")}</tbody></table></div>`);
    }
    case "table": {
      // A row as a card on a phone: each cell carries its column's name, shown beside it there (no sideways scroll). A cell
      // not on file is a plain dash for visitors. A table of two columns (a label and its figure) stays rows on a phone. The gaps are said to him in the reply, never on the page (the desk, 10-12).
      const rows = b.rows.filter((r) => r.some(Boolean));
      if (!b.columns.length || !rows.length) return "";
      return band(head2(b.heading) + `<div class="terms${b.columns.length > 2 ? " grid" : ""}"><table><thead><tr>${b.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${b.columns.map((c, i) => `<td data-label="${esc(c)}">${r[i] ? esc(r[i]) : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
    }
    case "text":
      return b.body?.trim() ? band(head2(b.heading) + `<div class="lead">${paragraphs(b.body)}</div>`) : "";
    case "features": {
      const items = b.items.filter((i) => i.title);
      return items.length ? band(head2(b.heading) + `<div class="feat">${items.map((i) => `<div><h3>${esc(i.title)}</h3>${i.description ? `<p>${esc(i.description)}</p>` : ""}</div>`).join("")}</div>`) : "";
    }
    case "gallery": {
      const photos = b.photos.filter((p) => httpsUrl(p.url));
      // Laid out by count, so no space is left empty: 1 wide, 2 side by side, 3 one large beside two, 4 and up a grid.
      // A layout for each count, so no row is left with an empty place: 1, 2, 3, 4 and 5 have their own; six or more are
      // tiles of three (two on a phone) with the last photo widened over what is left of its row.
      const n = photos.length;
      const shape = n === 1 ? "g1" : n === 2 ? "g2" : n === 3 ? "g3" : n === 4 ? "g4" : n === 5 ? "gn" : `gm r${n % 3} p${n % 2}`;
      return photos.length ? band(head2(b.heading) + `<div class="gallery ${shape}">${photos.map((p, i) => `<figure>${imgOf(p, `${brand.name}, photo ${i + 1}`)}${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ""}</figure>`).join("")}</div>`) : "";
    }
    case "cards": {
      const cards = b.cards.filter((c) => c.title);
      return cards.length ? band(head2(b.heading) + `<div class="cards">${cards.map((c) => {
        const facts = (c.facts ?? []).filter((f) => f.label && f.value);
        const inner = `${imgOf(c.photo, c.title)}<div class="body"><h3>${esc(c.title)}</h3>${c.subtitle ? `<p class="subt">${esc(c.subtitle)}</p>` : ""}`
          + `${facts.length ? `<ul>${facts.map((f) => `<li><span>${esc(f.label)}</span><b>${esc(f.value)}</b></li>`).join("")}</ul>` : ""}`
          + `${c.note ? `<div class="note">${esc(c.note)}</div>` : ""}</div>`;
        return c.href ? `<a class="card" href="${esc(c.href)}">${inner}</a>` : `<div class="card">${inner}</div>`;
      }).join("")}</div>`) : "";
    }
    case "faq": {
      const items = b.items.filter((i) => i.q?.trim() && i.a?.trim());
      return items.length ? band(head2(b.heading) + /* Rule 4: no heading on file, none shown, as every other block */ `<div class="faq">${items.map((i) => `<details><summary>${esc(i.q)}</summary><p>${esc(i.a)}</p></details>`).join("")}</div>`, "faq-band") : "";
    }
    case "map": {
      if (!b.address?.trim()) return "";
      const href = b.href || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address)}`;
      return band(head2(b.heading) + /* Rule 4: no heading on file, none shown */ `<div class="mapcard"><b>${esc(b.address)}</b><a class="btn ghost" href="${esc(href)}" target="_blank" rel="noreferrer">Open in Maps</a></div>`);
    }
    case "contact": {
      const call = brand.phone ? `<a class="btn primary" href="tel:${esc(telOf(brand.phone))}">Call ${esc(brand.phone)}</a>` : "";
      const mail = brand.email ? `<a class="btn ghost" href="mailto:${esc(brand.email)}">Email</a>` : "";
      if (!call && !mail && !b.body) return "";
      return band(`<div class="contact"><div><h2>${esc(b.heading ?? `Talk to ${brand.name}`)}</h2>${b.body ? `<p>${esc(b.body)}</p>` : ""}</div><div class="cta" style="display:flex;gap:12px;flex-wrap:wrap">${call}${mail}</div></div>`);
    }
    case "form": {
      const fields = b.fields.map((f) => `<label><span>${esc(f.label)}</span><input name="${esc(f.name)}" type="${f.type ?? "text"}"${f.required ? " required" : ""}></label>`).join("");
      return `<section class="band"${b.id ? ` id="${esc(b.id)}"` : ""}><div class="wrap"><div class="formcard">${b.done ? `<p class="done">${esc(b.done)}</p>` : ""}<h2 class="sech">${esc(b.heading)}</h2>${b.body ? `<p class="formbody">${esc(b.body)}</p>` : ""}<form method="POST" action="${esc(b.action)}">${fields}<button class="btn primary" type="submit">${esc(b.button)}</button></form></div></div></section>`;
    }
    case "disclaimer":
      return b.body?.trim() ? band(`<p class="disclaimer">${esc(b.body)}</p>`) : "";
    case "raw":
      return b.html ?? "";
    default:
      return "";
  }
}

/** Whether a block draws anything on the page: a block with nothing to show is left off by block() above. Pure. */
export function blockDrawn(b: PageBlock, brand: PageBrand): boolean {
  return block(b, brand).trim() !== "";
}

/** The foot every designed page prints (renderDesignedPage below), its words in order. Pure. */
export function footerWords(brand: PageBrand): string[] {
  return [`${brand.name}${brand.address ? ` · ${brand.address}` : ""}`, "Powered by Cram"].filter((x) => x.trim());
}

/** A whole page in one of the three templates, from typed blocks. Pure. */
export function renderDesignedPage(p: DesignedPage): string {
  const t = templateFor(p.template);
  const k = tokensFor(t, p.brand);
  const logo = httpsUrl(p.brand.logoUrl);
  const call = p.brand.phone ? `<a class="btn primary" href="tel:${esc(telOf(p.brand.phone))}">Call</a>` : "";
  const mail = p.brand.email ? `<a class="btn ghost" href="mailto:${esc(p.brand.email)}">Email</a>` : "";
  const firstPhoto = httpsUrl(p.ogImage) || httpsUrl((p.blocks.find((b) => b.kind === "hero") as { photo?: PagePhoto | null } | undefined)?.photo?.url);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)}</title>${p.description ? `<meta name="description" content="${esc(p.description)}">` : ""}
${p.canonical ? `<link rel="canonical" href="${esc(p.canonical)}">` : ""}
<meta property="og:title" content="${esc(p.title)}">${p.description ? `<meta property="og:description" content="${esc(p.description)}">` : ""}
${firstPhoto ? `<meta property="og:image" content="${esc(firstPhoto)}"><meta name="twitter:card" content="summary_large_image">` : ""}
${k.fonts}${p.head ?? ""}<style>${css(k)}</style></head>
<body class="t-${t}">
<nav class="top"><div class="wrap"><span class="brand">${logo ? `<img src="${esc(logo)}" alt="${esc(`${p.brand.name} logo`)}">` : ""}<span>${esc(p.brand.name)}</span></span>${call}</div></nav>
<main>${p.blocks.map((b) => block(b, p.brand)).join("\n")}</main>
<footer><div class="wrap"><span>${esc(p.brand.name)}${p.brand.address ? ` · ${esc(p.brand.address)}` : ""}</span><span>Powered by Cram</span></div></footer>
${call || mail ? `<div class="bar">${call}${mail}</div>` : ""}
</body></html>`;
}
