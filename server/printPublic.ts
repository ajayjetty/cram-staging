import type { Express, Request, Response } from "express";
import { designBlocks, getDesignAssetForPrint, getBusinessById } from "./db";

// Print-ready design assets at /print/:id, a self-contained HTML page styled for
// printing (the owner opens it and prints to PDF / paper). It pulls the business's
// Brand Kit (logo, colors) and the asset's hero image so the output looks designed,
// not like a text memo. QR via a free service (no lib). Registered before the SPA
// catch-all.

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ( // parse-only: HTML escaping
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string
  ));
}

const isHex = (s: unknown): s is string => /^#[0-9a-fA-F]{6}$/.test(String(s ?? "")); // parse-only: a hex colour

// Mix a hex color toward black/white by amount (0..1) for subtle gradients/tints.
function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const to = amt < 0 ? 0 : 255, p = Math.abs(amt);
  const r = Math.round(((n >> 16) & 255) * (1 - p) + to * p);
  const g = Math.round(((n >> 8) & 255) * (1 - p) + to * p);
  const b = Math.round((n & 255) * (1 - p) + to * p);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/**
 * A BROCHURE (New feature 3), as pages: the cover with his first picture, the sections each
 * beside the next of his pictures (alternating sides), and a back page with how to reach him.
 * Pure: the asset's parts in, the pages out.
 */
export function brochureSheet(p: {
  headline: string; subhead?: string | null; ctaText?: string | null; hero: string;
  body: Array<{ heading?: string; text: string; image?: string }>;
  eyebrow: string; nap: string; qrBlock: string;
}): string {
  const safeImg = (u?: string) => (u && /^(https?:|data:)/.test(u) ? u : ""); // parse-only: a URL's scheme
  const sections = p.body.map((b, i) => {
    const img = safeImg(b.image);
    return `<div class="sec${i % 2 ? " flip" : ""}">${img ? `<img src="${esc(img)}" alt="">` : ""}<div>${b.heading ? `<h2>${esc(b.heading)}</h2>` : ""}<p>${esc(b.text)}</p></div></div>`;
  }).join("");
  return `
        <div class="sheet brochure cover">
          ${p.hero ? `<div class="hero-bg" style="background-image:linear-gradient(180deg, rgba(0,0,0,.1), rgba(0,0,0,.7)), url('${esc(p.hero)}')"></div>` : `<div class="hero-bg solid"></div>`}
          ${p.eyebrow}
          <div class="cover-foot"><h1>${esc(p.headline)}</h1>${p.subhead ? `<p class="sub">${esc(p.subhead)}</p>` : ""}</div>
        </div>
        ${sections ? `<div class="sheet brochure inside">${sections}</div>` : ""}
        <div class="sheet brochure back">
          ${p.eyebrow}
          ${p.ctaText ? `<div><span class="cta">${esc(p.ctaText)}</span></div>` : ""}
          <div class="nap">${p.nap}</div>
          ${p.qrBlock}
        </div>`;
}

export function registerPrintRoutes(app: Express) {
  app.get("/print/:id", async (req: Request, res: Response) => {
    try {
      const id = parseInt(req.params.id, 10);
      const a = id ? await getDesignAssetForPrint(id) : undefined;
      if (!a) { res.status(404).type("html").send("<!doctype html><title>Not found</title><body style='font-family:system-ui;padding:3rem'>Design not found.</body>"); return; }
      const biz = await getBusinessById(a.businessId);

      // ── Brand Kit → this design's palette. Asset accent, then brand primary, then default.
      const primary = isHex(biz?.brandColorPrimary) ? biz!.brandColorPrimary! : (isHex(a.accent) ? a.accent! : "#4f46e5");
      const secondary = isHex(biz?.brandColorSecondary) ? biz!.brandColorSecondary! : shade(primary, -0.35);
      const logo = biz?.logoUrl && /^https?:\/\//.test(biz.logoUrl) ? biz.logoUrl : ""; // parse-only: a URL's scheme
      const hero = a.imageUrl && /^(https?:|data:)/.test(a.imageUrl) ? a.imageUrl : ""; // parse-only: a URL's scheme

      const body = (await designBlocks(a.businessId, [a.id])).get(a.id)!;
      const kind = a.assetType;
      const isMenu = kind === "menu";
      const isPoster = kind === "poster" || kind === "table_tent";
      const isCard = kind === "business_card";
      const nap = [biz?.name, biz?.address, biz?.phone].filter(Boolean).map(esc).join("  ·  ");
      const qr = a.qrData ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(a.qrData)}` : "";

      const logoImg = logo ? `<img class="logo" src="${esc(logo)}" alt="">` : "";
      const eyebrow = biz?.name ? `<div class="eyebrow">${logoImg}<span>${esc(biz.name)}</span></div>` : "";
      const qrBlock = qr ? `<div class="qr"><img src="${qr}" width="96" height="96" alt="QR"><span>Scan me</span></div>` : "";

      const bulletsHtml = body.length
        ? `<ul class="bullets">${body.map((b) => `<li>${b.heading ? `<strong>${esc(b.heading)}</strong>: ` : ""}${esc(b.text)}</li>`).join("")}</ul>`
        : "";
      const menuHtml = `<div class="menu">${body.map((b) => `<div class="mrow"><span class="mname">${esc(b.heading || "")}</span><span class="mdesc">${esc(b.text)}</span></div>`).join("")}</div>`;

      // ── Layout per asset type ──────────────────────────────────────────────────
      let sheet = "";
      if (kind === "brochure") {
        sheet = brochureSheet({ headline: a.headline || a.title, subhead: a.subhead, ctaText: a.ctaText, hero, body, eyebrow, nap, qrBlock });
      } else if (isPoster) {
        // Full-bleed hero with a dark gradient and big centered headline over it.
        sheet = `
        <div class="sheet poster">
          ${hero ? `<div class="hero-bg" style="background-image:linear-gradient(180deg, rgba(0,0,0,.15), rgba(0,0,0,.72)), url('${esc(hero)}')"></div>` : `<div class="hero-bg solid"></div>`}
          <div class="poster-top">${eyebrow}</div>
          <div class="poster-center">
            <h1>${esc(a.headline || a.title)}</h1>
            ${a.subhead ? `<p class="sub">${esc(a.subhead)}</p>` : ""}
            ${bulletsHtml}
            ${a.ctaText ? `<span class="cta">${esc(a.ctaText)}</span>` : ""}
          </div>
          <div class="poster-foot"><div class="nap">${nap}</div>${qrBlock}</div>
        </div>`;
      } else if (isCard) {
        // Compact two-tone business card, logo + name + contact + QR, no hero.
        sheet = `
        <div class="sheet card">
          <div class="card-bar"></div>
          <div class="card-body">
            <div class="card-main">
              ${logoImg ? `<div class="card-logo">${logoImg}</div>` : ""}
              <h1>${esc(a.headline || biz?.name || a.title)}</h1>
              ${a.subhead ? `<p class="sub">${esc(a.subhead)}</p>` : ""}
              <div class="card-contact">${body.map((b) => `<div>${b.heading ? `<strong>${esc(b.heading)}</strong> ` : ""}${esc(b.text)}</div>`).join("")}</div>
            </div>
            ${qr ? `<div class="qr"><img src="${qr}" width="84" height="84" alt="QR"></div>` : ""}
          </div>
        </div>`;
      } else {
        // Flyer / menu, logo header, hero band, headline, content, CTA, footer.
        const content = isMenu
          ? menuHtml
          : `${bulletsHtml}${a.ctaText ? `<span class="cta">${esc(a.ctaText)}</span>` : ""}`;
        sheet = `
        <div class="sheet flyer">
          <div class="head">${eyebrow}</div>
          ${hero ? `<div class="hero"><img src="${esc(hero)}" alt=""></div>` : ""}
          <div class="content">
            <h1>${esc(a.headline || a.title)}</h1>
            ${a.subhead ? `<p class="sub">${esc(a.subhead)}</p>` : ""}
            ${content}
          </div>
          <div class="footer"><div class="nap">${nap}</div>${qrBlock}</div>
        </div>`;
      }

      const html = `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(a.title)}: ${esc(biz?.name ?? "")}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@600;700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  :root{ --p:${primary}; --s:${secondary}; --pd:${shade(primary, -0.5)}; --pl:${shade(primary, 0.9)}; color-scheme:light }
  *{box-sizing:border-box} html,body{margin:0}
  body{font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#14161a;background:#e5e7eb;padding:24px}
  h1{font-family:'Poppins',system-ui,sans-serif;letter-spacing:-.02em}
  .toolbar{max-width:794px;margin:0 auto 14px;display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#374151}
  .btn{background:var(--p);color:#fff;border:0;border-radius:9px;padding:9px 18px;font-weight:600;cursor:pointer;text-decoration:none}
  .sheet{background:#fff;max-width:794px;margin:0 auto;position:relative;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.18)}
  .eyebrow{display:flex;align-items:center;gap:10px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--p);font-weight:700}
  .eyebrow .logo{height:30px;width:auto;max-width:130px;object-fit:contain}
  .sub{color:#3f4753;line-height:1.5}
  .bullets{list-style:none;padding:0;margin:0 0 26px} .bullets li{position:relative;padding-left:26px;margin-bottom:11px;font-size:17px;line-height:1.5}
  .bullets li:before{content:"";position:absolute;left:0;top:8px;width:12px;height:12px;border-radius:4px;background:var(--p)}
  .cta{display:inline-block;background:var(--p);color:#fff;font-weight:700;font-size:18px;padding:14px 32px;border-radius:12px;box-shadow:0 6px 18px color-mix(in srgb, var(--p) 40%, transparent)}
  .qr{text-align:center} .qr img{display:block;border-radius:8px} .qr span{font-size:10px;color:#9ca3af;display:block;margin-top:3px}
  .nap{font-size:13px;color:#6b7280;max-width:70%;line-height:1.5}

  /* Flyer / menu */
  .flyer .head{padding:34px 48px 0}
  .flyer .hero{margin:20px 48px 0;height:300px;border-radius:16px;overflow:hidden;background:var(--pl)}
  .flyer .hero img{width:100%;height:100%;object-fit:cover;display:block}
  .flyer .content{padding:30px 48px 20px}
  .flyer h1{font-size:44px;line-height:1.04;margin:0 0 12px}
  .flyer .sub{font-size:19px;margin:0 0 24px}
  .flyer .footer{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;padding:20px 48px 40px;margin-top:6px;border-top:3px solid var(--s)}
  .menu{margin:0 0 26px} .mrow{display:flex;justify-content:space-between;gap:14px;padding:11px 0;border-bottom:1px dashed #e3e6ea;font-size:16px}
  .mname{font-weight:600;color:#14161a} .mdesc{color:#6b7280;text-align:right;max-width:52%}

  /* Poster / table tent */
  .poster{min-height:1080px;color:#fff;display:flex;flex-direction:column;justify-content:space-between}
  .poster .hero-bg{position:absolute;inset:0;background-size:cover;background-position:center;z-index:0}
  .poster .hero-bg.solid{background:linear-gradient(160deg,var(--p),var(--pd))}
  .poster>*{position:relative;z-index:1}
  .poster .poster-top{padding:44px 52px 0} .poster .eyebrow{color:#fff}
  .poster .poster-center{padding:0 52px;text-align:center}
  .poster h1{font-size:70px;font-weight:800;line-height:1.02;margin:0 0 18px;text-shadow:0 2px 24px rgba(0,0,0,.35)}
  .poster .sub{font-size:24px;color:#f1f2f4;margin:0 auto 28px;max-width:80%}
  .poster .bullets{display:inline-block;text-align:left;margin-bottom:28px} .poster .bullets li:before{background:#fff}
  .poster .cta{background:#fff;color:var(--pd)}
  .poster .poster-foot{display:flex;justify-content:space-between;align-items:flex-end;padding:0 52px 48px} .poster .nap{color:#e5e7eb}

  /* Business card (landscape 3.5x2) */
  .card{max-width:660px;min-height:0;aspect-ratio:1.75/1;display:flex}
  .card .card-bar{width:14px;background:linear-gradient(var(--p),var(--s))}
  .card .card-body{flex:1;display:flex;justify-content:space-between;align-items:center;gap:20px;padding:34px 40px}
  .card .card-logo .logo{height:40px;max-width:170px;object-fit:contain;margin-bottom:12px}
  .card h1{font-size:30px;margin:0 0 4px;color:#14161a} .card .sub{color:var(--p);font-weight:600;font-size:15px;margin:0 0 14px}
  .card .card-contact{font-size:13px;color:#4b5563;line-height:1.7}

  /* Brochure (New feature 3): a cover, the sections beside his pictures, a back page */
  .brochure{margin-bottom:24px}
  .brochure.cover{min-height:1080px;color:#fff;display:flex;flex-direction:column;justify-content:space-between}
  .brochure.cover .hero-bg{position:absolute;inset:0;background-size:cover;background-position:center;z-index:0}
  .brochure.cover .hero-bg.solid{background:linear-gradient(160deg,var(--p),var(--pd))}
  .brochure.cover>*{position:relative;z-index:1}
  .brochure.cover .eyebrow{color:#fff;padding:44px 52px 0}
  .brochure.cover .cover-foot{padding:0 52px 60px}
  .brochure.cover h1{font-size:60px;font-weight:800;line-height:1.04;margin:0 0 14px;text-shadow:0 2px 24px rgba(0,0,0,.35)}
  .brochure.cover .sub{font-size:22px;color:#f1f2f4;margin:0;max-width:85%}
  .brochure.inside{padding:52px}
  .brochure .sec{display:flex;gap:28px;align-items:center;margin-bottom:34px}
  .brochure .sec.flip{flex-direction:row-reverse}
  .brochure .sec img{width:44%;height:220px;object-fit:cover;border-radius:14px;flex-shrink:0;background:var(--pl)}
  .brochure .sec h2{font-family:'Poppins',system-ui,sans-serif;font-size:24px;margin:0 0 8px;color:var(--pd)}
  .brochure .sec p{font-size:16px;line-height:1.6;margin:0;color:#3f4753}
  .brochure.back{padding:60px 52px;text-align:center}
  .brochure.back .cta{margin:18px 0 26px}
  .brochure.back .nap{max-width:none;margin:0 auto 20px}
  .brochure.back .qr{display:inline-block}

  @media print{ body{background:#fff;padding:0} .toolbar{display:none} .sheet{box-shadow:none;max-width:none} .brochure{margin:0;page-break-after:always} @page{margin:0} }
</style></head><body>
<div class="toolbar"><span>Print or save as PDF, ${esc(kind.replace("_"," "))}</span><a href="#" class="btn" onclick="window.print();return false">Print / Save PDF</a></div>
${sheet}
</body></html>`;

      res.status(200).type("html").send(html);
    } catch (e: any) {
      console.error("[printPublic]", e?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });
}
