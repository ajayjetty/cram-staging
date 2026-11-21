import type { Express, Request, Response } from "express";
import { getBusinessById } from "./db";
import { getLivePage, type LivePageBlock } from "./livePage";
import { esc } from "./micrositePublic";
import { resolveAccents } from "./micrositePalettes";
import { defaultContent, readStore, renderWebsite, siteView, type SiteBiz } from "./siteBuilder";
import { signedInBusinessOf } from "./draftAccess";

// Public, server-rendered LIVE PAGE at /p/:businessId, the page the owner edits by
// talking to the Assistant ("publish this offer on my site"). Real HTML with meta +
// JSON-LD like the microsites (crawlers get content, not the React shell), plus an
// iframe-able variant at /embed/page/:businessId that a business drops into its OWN
// website, after which the embedded box changes every time the owner speaks.
//
// Same posture as micrositePublic:
//  ⚠️ PUBLIC and UNAUTHENTICATED, every interpolated value goes through `esc()`
//     (or `jsonLd()` inside a script). No exceptions.
//  - Blocks come from `getLivePage`, which already drops expired blocks and sorts
//    newest-first; this file only renders what it is handed.
//  - Empty is honest: a page with nothing published SAYS so (plus the business's
//    real name/contact), never filler copy.

const KIND_LABEL: Record<LivePageBlock["kind"], string> = {
  offer: "Offer",
  announcement: "Announcement",
  update: "Update",
};

/** "2026-09-05T…" → "Sep 5". Display-only; anything unparseable renders nothing. */
function shortDate(iso?: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** One block → HTML. Shared by the full page and the embed so they can never drift. */
export function renderBlock(b: LivePageBlock): string {
  const when = shortDate(b.publishedAt);
  const until = shortDate(b.expiresAt);
  return `<article class="blk blk-${esc(b.kind)}">
  <div class="blkmeta"><span class="kind kind-${esc(b.kind)}">${esc(KIND_LABEL[b.kind])}</span>${when ? `<time>${esc(when)}</time>` : ""}${until ? `<span class="until">through ${esc(until)}</span>` : ""}</div>
  <h2>${esc(b.title)}</h2>
  ${b.body && b.body !== b.title ? `<p>${esc(b.body)}</p>` : ""}
</article>`;
}

const sharedCss = (primary: string, secondary: string) => `
  :root{--accent:${primary};--accent2:${secondary};--ink:#0f172a;--muted:#475569;--line:#e6e9f2;--surface:#ffffff}
  *{box-sizing:border-box} html,body{margin:0}
  body{font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:var(--ink);line-height:1.55}
  .blk{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:18px 22px;margin:0 0 14px;box-shadow:0 2px 12px rgba(15,23,42,.05)}
  .blk h2{margin:6px 0 4px;font-size:1.15rem;letter-spacing:-.01em}
  .blk p{margin:0;color:var(--muted);white-space:pre-wrap}
  .blkmeta{display:flex;align-items:center;gap:10px;font-size:.78rem;color:#94a3b8}
  .blkmeta time{font-weight:500}
  .kind{display:inline-block;font-size:.7rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;padding:3px 10px;border-radius:999px;background:color-mix(in srgb,var(--accent) 12%,#fff);color:var(--accent)}
  .kind-offer{background:color-mix(in srgb,var(--accent) 16%,#fff)}
  .until{color:var(--accent);font-weight:600}
  .empty{border:1px dashed var(--line);border-radius:16px;padding:26px;text-align:center;color:var(--muted)}
  @supports not (color: color-mix(in srgb, red 50%, white)){.kind{background:#eef2ff}}
`;

/**
 * Sam's chat widget, a floating bubble on the public Live Page. Vanilla JS, no
 * dependencies, transcript in sessionStorage (the SERVER is stateless; see samChat.ts).
 * The script is interpolation-free by construction: business id/name arrive via
 * data-attributes on the container, all visitor/assistant text is rendered with
 * textContent, never innerHTML.
 */
export function renderSamWidget(businessId: number, bizName: string): string {
  return `<button id="samfab" aria-expanded="false">💬 Chat with us</button>
<div id="sampanel" role="dialog" aria-label="Chat" data-biz="${esc(String(businessId))}" data-name="${esc(bizName)}">
  <div class="samhead"><b>Sam · ${esc(bizName)}</b><span>AI assistant. Answers from the business's info; the owner can reply here too.</span></div>
  <div id="samlog"></div>
  <form id="samform"><input type="text" maxlength="800" placeholder="Ask a question…" aria-label="Your message" /><button type="submit">Send</button></form>
</div>
<script>
(function () {
  var panel = document.getElementById('sampanel');
  var fab = document.getElementById('samfab');
  var log = document.getElementById('samlog');
  var form = document.getElementById('samform');
  var input = form.querySelector('input');
  var send = form.querySelector('button');
  var bizId = panel.getAttribute('data-biz');
  var key = 'sam-chat-' + bizId;
  var msgs = [];
  try { msgs = JSON.parse(sessionStorage.getItem(key) || '[]'); } catch (e) { msgs = []; }
  // The conversation is kept (New feature 36): a random key in this browser names it, so the
  // owner's replies from Cram reach this page and a returning visitor carries on.
  var vk = 'sam-visitor-' + bizId, visitorKey = '';
  try { visitorKey = localStorage.getItem(vk) || ''; } catch (e) { /* the browser has storage switched off: the chat still works, it just does not remember across pages */ }
  // parse-only: our own visitor key format
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(visitorKey)) {
    visitorKey = '';
    var bytes = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    for (var i = 0; i < bytes.length; i++) visitorKey += ('0' + bytes[i].toString(16)).slice(-2);
    try { localStorage.setItem(vk, visitorKey); } catch (e) { /* the browser has storage switched off: the chat still works, it just does not remember across pages */ }
  }
  var lastKey = 'sam-last-' + bizId, lastId = 0;
  try { lastId = Number(sessionStorage.getItem(lastKey) || 0) || 0; } catch (e) { /* the browser has storage switched off: the chat still works, it just does not remember across pages */ }

  function draw(m) {
    var d = document.createElement('div');
    d.className = 'sammsg ' + (m.role === 'user' ? 'u' : m.role === 'owner' ? 'a o' : 'a');
    d.textContent = m.role === 'owner' ? panel.getAttribute('data-name') + ': ' + m.content : m.content;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
  }
  function save() {
    try { sessionStorage.setItem(key, JSON.stringify(msgs.slice(-16))); sessionStorage.setItem(lastKey, String(lastId)); } catch (e) { /* the browser has storage switched off: the chat still works, it just does not remember across pages */ }
  }
  // The owner's replies, written in Cram.
  function poll() {
    fetch('/api/sam/' + bizId + '/chat?visitorKey=' + encodeURIComponent(visitorKey) + '&after=' + lastId)
      .then(function (r) { return r.json(); }).then(function (d) {
        var fresh = (d && d.messages) || [];
        fresh.forEach(function (m) {
          var o = { role: 'owner', content: m.body };
          msgs.push(o); draw(o);
          lastId = Math.max(lastId, m.id);
        });
        if (d && d.last) lastId = Math.max(lastId, d.last);
        if (fresh.length) { save(); if (!panel.classList.contains('open')) fab.textContent = '\ud83d\udcac New reply'; }
      }).catch(function () {});
  }
  setInterval(function () { if (panel.classList.contains('open') || msgs.length > 1) poll(); }, 8000);
  if (msgs.length === 0) {
    msgs.push({ role: 'assistant', content: 'Hi! I\\u2019m Sam, the assistant for ' + panel.getAttribute('data-name') + '. How can I help?' });
  }
  msgs.forEach(draw);

  fab.addEventListener('click', function () {
    var open = panel.classList.toggle('open');
    fab.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { input.focus(); fab.textContent = '\ud83d\udcac Chat with us'; poll(); }
  });

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var text = input.value.trim();
    if (!text || send.disabled) return;
    var m = { role: 'user', content: text };
    msgs.push(m); draw(m); save();
    input.value = '';
    send.disabled = true;
    fetch('/api/sam/' + bizId + '/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The owner's replies ride as what was said to the visitor; the key keeps the conversation.
      body: JSON.stringify({
        messages: msgs.slice(-16).map(function (x) { return x.role === 'owner' ? { role: 'assistant', content: x.content } : x; }),
        visitorKey: visitorKey
      })
    }).then(function (r) { return r.json(); }).then(function (data) {
      // A failed call shows the visitor nothing (the owner, 10-05); the owner is told in his feed.
      if (!data || !data.reply) return;
      var a = { role: 'assistant', content: data.reply };
      msgs.push(a); draw(a); save();
    }).catch(function () {}).finally(function () {
      send.disabled = false;
      input.focus();
    });
  });
})();
</script>`;
}

/**
 * The iframe variant: the SAME blocks with minimal chrome, no hero, no footer brand
 * band, because it renders inside someone's existing site. A one-line header keeps
 * attribution honest without shouting over the host page.
 */
export function renderLiveEmbed(
  biz: { id: number; name?: string | null } & Record<string, unknown>,
  blocks: LivePageBlock[],
  opts: { pageUrl: string },
): string {
  const bizName = biz?.name ?? "";
  const { primary, secondary } = resolveAccents(undefined, biz as any);
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(bizName)}: Latest</title>
<meta name="robots" content="noindex" />
<style>
  ${sharedCss(primary, secondary)}
  body{background:transparent;padding:4px}
  .ehead{display:flex;justify-content:space-between;align-items:baseline;margin:0 0 10px}
  .ehead b{font-size:.95rem}
  .ehead a{font-size:.75rem;color:var(--accent);text-decoration:none}
</style></head>
<body>
<div class="ehead"><b>${esc(bizName)}, latest</b><a href="${esc(opts.pageUrl)}" target="_blank" rel="noopener noreferrer">Open page →</a></div>
${blocks.length
    ? blocks.map(renderBlock).join("\n")
    : `<div class="empty">Nothing published yet.</div>`}
</body></html>`;
}

const notFoundPage = (res: Response) => res.status(404).type("html").send("<!doctype html><meta charset='utf-8'><meta name='robots' content='noindex'><title>Not found</title><body style='font-family:system-ui;padding:3rem'>This page isn't available.</body>");

/**
 * HIS HOME PAGE AND ITS EMBED, PUBLIC ONLY ON HIS YES (the owner, 10-25; sitePublic.ts siteOpen, the one rule). His home is at
 * /<site> (his site's address words); his draft opens there only for a signed-in login of his business (draftAccess.ts; tracker
 * 21-25 W4: no token in the address). Closed, it answers 404 to everyone else, as does the embed. An old /p/<id> address sends
 * visitors to /<site> only while it is open, or him signed in.
 */
export function registerLivePageRoutes(app: Express) {
  const baseOf = (req: Request) => `${req.protocol}://${req.get("host")}`;
  // HIS DRAFT, FOR HIM SIGNED IN (tracker 21-25 W4): his session, never a token in the address.
  const hisDraft = async (req: Request, businessId: number) => (await signedInBusinessOf(req)) === businessId;
  const home = async (req: Request, res: Response, businessId: number, slug: string) => {
    const biz = await getBusinessById(businessId);
    if (!biz) return notFoundPage(res);
    const base = baseOf(req);
    // The business's website (New feature 17): the approved words, or the draft for him signed in, over the facts read fresh
    // from the records on every request.
    const site = biz as unknown as SiteBiz;
    const store = readStore(site);
    const showDraft = !!store.draft && (await hisDraft(req, businessId));
    // CLOSED UNTIL HIS YES: only he, signed in, opens his draft then.
    const { siteOpen } = await import("./sitePublic");
    if (!showDraft && !(await siteOpen(businessId))) return notFoundPage(res);
    // 2.12: a site stored in one of the new templates is drawn from its section rows. Every site made before is classic (0235's
    // backfill) and takes the path below, unchanged (rule 18). Only a later step, on his yes, stores a new template.
    const drawn = (biz as { drawnTemplate?: string | null }).drawnTemplate;
    if (drawn && drawn !== "classic") {
      const { TEMPLATE_KEYS } = await import("./design/templates");
      // parse-only: the stored template key checked against the template table; a typed column, no words read
      if ((TEMPLATE_KEYS as readonly string[]).includes(drawn)) {
        const { sectionsFromRows } = await import("./design/fromRows");
        const { renderThemedPage } = await import("./design/render");
        const { getMediaAssetsByBusinessId } = await import("./db");
        const { publicUrlFor } = await import("./photoPublic");
        const assets = new Map((await getMediaAssetsByBusinessId(businessId)).map((a: any) => [a.id, a]));
        const { sections } = await sectionsFromRows(businessId, "website", businessId, async (ref) => {
          if (ref.kind !== "media") return null;
          const a = assets.get(ref.recordId) as any;
          if (!a || a.kind !== "photo") return null;
          const pub = await publicUrlFor(businessId, a);
          return "url" in pub ? { url: pub.url, caption: a.caption ?? null } : null;
        });
        const page = renderThemedPage({ template: drawn as never, title: biz.name ?? "", siteName: biz.name ?? "", sections });
        res.status(200).set("Cache-Control", "no-store").type("html").send(page.html);
        return;
      }
    }
    const content = (showDraft ? store.draft : store.live) ?? defaultContent(site);
    // The pages his trade serves on his site (a brokerage's listings): linked from his home page.
    const { moduleForBusiness } = await import("./verticalModule");
    const { moduleById } = await import("./verticals/registry");
    const trade = moduleById(await moduleForBusiness(businessId) as never);
    const { blogPostsOf, blogUrl } = await import("./blogPages");
    const links = [...(trade?.sitePages ? (await trade.sitePages(base, businessId)).links : []), ...((await blogPostsOf(businessId)).length ? [{ label: "Blog", url: blogUrl(base, slug) }] : [])];
    const html = renderWebsite(site, content, await siteView(site), {
      canonical: `${base}/${slug}`, links,
      draft: showDraft,
      chat: renderSamWidget(businessId, biz.name ?? ""),
    });
    res.status(200).set("Cache-Control", "no-store").type("html").send(html);
  };
  const failed = (res: Response, e: unknown) => { console.error("[livePagePublic]", (e as Error)?.message); res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>"); };

  // His home at his site's address; an address it had before sends visitors to the current one. Anything else is not his: next.
  app.get("/:site", async (req: Request, res: Response, next) => {
    try {
      const { businessOfSlug } = await import("./sitePublic");
      const f = await businessOfSlug(String(req.params.site));
      if (!f) return next();
      if (f.moved) { res.redirect(301, `${baseOf(req)}/${f.slug}`); return; }
      await home(req, res, f.id, f.slug);
    } catch (e) { failed(res, e); }
  });
  // THE OLD ADDRESS: to /<site> only while it is open, or for him signed in; otherwise 404, naming nothing.
  app.get("/p/:businessId", async (req: Request, res: Response) => {
    try {
      const businessId = Number(req.params.businessId);
      if (!Number.isInteger(businessId) || businessId <= 0 || !(await getBusinessById(businessId))) return notFoundPage(res);
      const { siteOpen, siteSlugOf } = await import("./sitePublic");
      const his = await hisDraft(req, businessId);
      if (!his && !(await siteOpen(businessId))) return notFoundPage(res);
      res.redirect(his ? 302 : 301, `${baseOf(req)}/${await siteSlugOf(businessId)}`);
    } catch (e) { failed(res, e); }
  });
  // The embed his own website carries: the same rule (closed until his yes).
  app.get("/embed/page/:businessId", async (req: Request, res: Response) => {
    try {
      const businessId = Number(req.params.businessId);
      const biz = Number.isInteger(businessId) && businessId > 0 ? await getBusinessById(businessId) : null;
      const { siteOpen, siteSlugOf } = await import("./sitePublic");
      if (!biz || !(await siteOpen(businessId))) return notFoundPage(res);
      res.status(200).type("html").send(renderLiveEmbed(biz as any, await getLivePage(businessId), { pageUrl: `${baseOf(req)}/${await siteSlugOf(businessId)}` }));
    } catch (e) { failed(res, e); }
  });
}
