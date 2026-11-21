/**
 * THE CLIENT PAGE AND THE BROCHURE IN THE NEW DESIGN (the owner's word, 10-11 night: what goes out has to be beautiful;
 * the realtor said the web page and the brochure both look weird). Both are drawn here as typed blocks for
 * renderDesignedPage (server/pageDesign.ts), in the template the page was made in.
 *
 * Only a page MADE in the new design is drawn here: its sections carry `template`, written when it was made in the
 * new design. A page made before keeps the look it was made in, so a page
 * already published is never changed by this.
 *
 * Every word is from the sections as stored, as on the pages they replace: the client page from the export and the
 * requirement, the brochure from the deal and the flyer's copy. The questions and answers are written from those facts
 * only; a question with no answer on file is left out. Pure: the caller resolves the photos.
 */
import { blockDrawn, esc, footerWords, renderDesignedPage, templateFor, type PageBlock, type PageBrand, type PagePhoto } from "../../pageDesign";
import type { PageFigures } from "./documentFigures";
export { lookNamed, templateLabel, templateLine } from "../../pageLook";
import { fitSummary, latestReactions, rentText, sfText, type ClientPageSections } from "./clientPage";
import { purposeSaid, type FlyerSections } from "./flyer";

const commas = (n: number) => n.toLocaleString("en-US");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const NOT_STATED = `<span class="tbd">Not stated, to verify</span>`;
const cell = (v: string | null) => (v ? esc(v) : NOT_STATED);

function day(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// The client page's own pieces on top of the shared design: the numbered pins, the checks against the requirement,
// the broker's confirmations and the client's answers. Colours mixed from transparent so they read on every template.
const CLIENT_CSS = `<meta name="robots" content="noindex,nofollow"><style>
.tbd{display:inline-block;font-size:12px;font-weight:500;color:#b7791f;background:color-mix(in srgb,#e0a030 16%,transparent);border-radius:6px;padding:1px 7px}
.okt{font-size:13px;color:#2e9b57;font-weight:600;white-space:nowrap}
.not{display:inline-block;font-size:12px;color:#d0473f;background:color-mix(in srgb,#d0473f 14%,transparent);border-radius:6px;padding:1px 7px;margin-left:4px}
i.ok,i.no{font-style:normal;font-size:12px;font-weight:600;border-radius:6px;padding:1px 7px;margin-left:6px;white-space:nowrap}
i.ok{color:#2e9b57;background:color-mix(in srgb,#2e9b57 14%,transparent)}i.no{color:#d0473f;background:color-mix(in srgb,#d0473f 14%,transparent)}
.terms table.side{min-width:880px;font-size:15px}.terms .sub{font-size:13px;color:var(--muted)}.terms td a{text-decoration:none;font-weight:600}
.terms td.n{font-weight:700;color:var(--accent-text,var(--accent))}
.prop .top2{display:flex;gap:14px;align-items:flex-start}
.pin{flex:none;width:34px;height:34px;border-radius:50%;background:var(--accent);color:var(--accent-ink);font-weight:700;display:flex;align-items:center;justify-content:center}
.use{font-size:13px;color:var(--accent-text,var(--accent));font-weight:600;margin-top:4px}
.prop h4{margin:6px 0 0;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.checks{list-style:none;margin:0;padding:0;display:grid!important;grid-template-columns:1fr!important;gap:6px!important;font-size:15px}
.checks li{display:flex;justify-content:space-between;gap:12px}.checks li>span{display:inline!important;font-size:15px!important;text-transform:none!important;letter-spacing:0!important}
.checks em{font-style:normal;text-align:right}
.flag{margin:0;font-size:14px;border-radius:8px;padding:8px 12px;color:#2e9b57;background:color-mix(in srgb,#2e9b57 12%,transparent)}
.flag.wait{color:var(--muted);background:color-mix(in srgb,var(--muted) 12%,transparent)}.flag.gone{color:#c2621a;background:color-mix(in srgb,#e07a2a 14%,transparent)}
.gonet{display:inline-block;margin-top:4px;font-size:12px;color:#c2621a;background:color-mix(in srgb,#e07a2a 14%,transparent);border-radius:6px;padding:1px 7px}
.said{margin:0;font-size:14.5px}
.react{border-top:1px solid var(--line);padding-top:12px}
.react textarea{width:100%;min-height:56px;border:1px solid var(--line);border-radius:10px;padding:8px 10px;font:inherit;font-size:14.5px;background:transparent;color:var(--ink)}
.react div{display:flex;gap:8px;margin-top:8px}.react button{flex:1;border:0;border-radius:999px;padding:11px;font:inherit;font-weight:600;background:var(--accent);color:var(--accent-ink);cursor:pointer}
.react button.pass{background:transparent;color:var(--ink);border:1px solid var(--line)}.react .ok{margin:8px 0 0;font-size:14px;color:#2e9b57}
.swipe{display:none;font-size:13px;color:var(--muted);margin:0 0 10px}@media (max-width:760px){.swipe{display:block}}
#map{height:420px;border-radius:var(--radius);border:1px solid var(--line);box-shadow:var(--shadow)}.fine{font-size:13px;color:var(--muted);margin:10px 0 0}
.leaflet-div-icon.num{background:var(--accent);color:var(--accent-ink);border:2px solid #fff;border-radius:50%;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35)}
@media print{.react{display:none}#map{display:none}.card{break-inside:avoid}}
</style>`;

const band = (id: string, heading: string, inner: string) =>
  `<section class="band"${id ? ` id="${id}"` : ""}><div class="wrap"><h2 class="sech">${esc(heading)}</h2>${inner}</div></section>`;

/** A client's options in the new design: the page renderClientPage draws, the same facts, as cards. Pure. */
export function renderClientPageDesigned(
  s: ClientPageSections & { template?: string },
  brand: PageBrand,
  /** `figures`: the page's count, ranges and towns, worked out by Postgres from its stored rows (documentFigures.ts; L43+). */
  opts: { react?: string; figures: PageFigures; /** His photos of each place, by its listing #id (spacePhotos.ts placedPhotos; tracker 21-25 T1). */ photosByListing?: Map<number, string[]> },
): string {
  const said = latestReactions(s);
  const props = s.properties;
  const unit = s.rentUnit;
  // The header's figures from the page's rows as stored (both ends of every row's rent, Bug 123), by Postgres.
  const f = opts.figures;
  const stats = [
    { label: f.properties === 1 ? "Property" : "Properties", value: String(f.properties) },
    f.sfMin != null && f.sfMax != null ? { label: "SF available", value: `${commas(f.sfMin)} to ${commas(f.sfMax)}` } : null,
    f.rentMin != null && f.rentMax != null ? { label: "Asking rent", value: rentText({ rentMin: f.rentMin, rentMax: f.rentMax }, unit) ?? "" } : null,
    f.towns.length ? { label: f.towns.length === 1 ? "Town" : "Towns", value: f.towns.join(", ") } : null,
  ].filter((x): x is { label: string; value: string } => !!x && !!x.value);
  const asOf = day(s.asOf);
  const blocks: PageBlock[] = [{
    kind: "hero", eyebrow: `Prepared for ${s.client}`, title: `Space options for ${s.client}`,
    subtitle: `Presented by ${brand.name}${asOf ? `, from the listing brokers' market data as of ${asOf}` : ""}.`,
    facts: stats, cta: props.length ? { label: "See the properties", href: "#options" } : null,
  }];

  if (s.requirement.length) {
    blocks.push({
      kind: "features", heading: `What ${s.client} needs`,
      items: s.requirement.map((r) => ({ title: cap(r.label), description: [r.value, r.mustHave ? "Must have" : "Preference"].filter(Boolean).join(" · ") })),
    });
  }

  const placed = props.map((p, i) => ({ p, n: i + 1 })).filter(({ p }) => p.lat != null && p.lon != null);
  const unplaced = props.map((p, i) => ({ p, n: i + 1 })).filter(({ p }) => p.lat == null || p.lon == null);
  if (placed.length) {
    blocks.push({ kind: "raw", html: band("", "On the map", `<div id="map" role="img" aria-label="Map of the properties"></div><p class="fine">Pins placed from each address by the US Census Bureau geocoder.${unplaced.length ? ` Not on the map, because the address could not be placed: ${unplaced.map(({ p, n }) => `${n}. ${esc(p.address)}`).join("; ")}.` : ""}</p>`) });
  }

  if (props.length) {
    blocks.push({ kind: "raw", html: band("", "Side by side", `<p class="swipe">Swipe the table sideways to see every column.</p><div class="terms"><table class="side">
<thead><tr><th>#</th><th>Property</th><th>Available</th><th>Asking rent</th><th>Lease structure</th><th>Availability</th><th>Against the requirement</th><th>Listing broker</th></tr></thead>
<tbody>${props.map((p, i) => `<tr><td class="n">${i + 1}</td>
<td><a href="#p${i + 1}">${esc(p.address)}</a>${p.town ? `<div class="sub">${esc(p.town)}</div>` : ""}${p.gone ? `<div class="gonet">${p.confirmed?.gone ? "No longer available" : "May have leased"}</div>` : ""}</td>
<td>${cell(sfText(p))}</td><td>${cell(rentText(p, unit))}</td><td>${cell(p.leaseStructure)}</td><td>${cell(p.availability)}</td><td>${fitSummary(f.checks.get(i))}</td>
<td>${[p.leasingCompany, p.contact].some(Boolean) ? `${esc(p.leasingCompany ?? "")}${p.contact ? `<div class="sub">${esc(p.contact)}${p.contactPhone ? `, ${esc(p.contactPhone)}` : ""}</div>` : ""}` : NOT_STATED}</td></tr>`).join("")}</tbody></table></div>`) });

    // A card per property: what the page it replaces shows, in the design's cards.
    const anyConfirmed = props.some((p) => !!p.confirmed);
    const fact = (label: string, v: string | null) => `<li><span>${esc(label)}</span><b>${cell(v)}</b></li>`;
    const cards = props.map((p, i) => {
      const r = said.get(i);
      const where = [p.town, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      return `<article class="card prop" id="p${i + 1}"><div class="body">
<div class="top2"><span class="pin">${i + 1}</span><div><h3>${esc(p.address)}</h3>${where ? `<p class="subt">${esc(where)}</p>` : ""}${p.spaceUse ? `<div class="use">${esc(p.spaceUse)}</div>` : ""}</div></div>
${(opts.photosByListing?.get(Number(p.listingId)) ?? []).length ? `<div class="pph">${opts.photosByListing!.get(Number(p.listingId))!.map((u) => `<img src="${esc(u)}" alt="${esc(p.address)}" />`).join("")}</div>` : ""}
${p.gone ? `<p class="flag gone">${esc(p.gone)}</p>` : ""}
${p.confirmed?.gone ? "" : p.confirmed ? `<p class="flag${p.confirmed.unsaid ? " wait" : ""}">${esc(p.confirmed.line)}</p>` : anyConfirmed ? `<p class="flag wait">Not yet confirmed with the listing broker.</p>` : ""}
<ul>${fact("Available", sfText(p))}${fact("Asking rent", rentText(p, unit))}${fact("Lease structure", p.leaseStructure)}${fact("Availability", p.availability)}${p.leaseType ? fact("Lease type", p.leaseType) : ""}${p.leaseTerm ? fact("Term", p.leaseTerm) : ""}${p.clearHeightFt != null ? fact("Clear height", `${p.clearHeightFt} ft`) : ""}${p.dockDoors != null ? fact("Dock doors", String(p.dockDoors)) : ""}${p.gradeDoors ? fact("Grade-level doors", p.gradeDoors) : ""}${p.buildingSf != null ? fact("Building size", `${commas(p.buildingSf)} SF`) : ""}${p.yearBuilt != null ? fact("Year built", String(p.yearBuilt)) : ""}${p.parking != null ? fact("Parking", `${commas(p.parking)} spaces`) : ""}</ul>
${p.checks.length ? `<h4>Against the requirement</h4><ul class="checks">${p.checks.map((c) => `<li><span>${esc(cap(c.label))}</span><em>${c.value ? `<b>${esc(c.value)}</b>` : NOT_STATED}${c.verdict === "meets" ? `<i class="ok">Meets</i>` : c.verdict === "misses" ? `<i class="no">Misses</i>` : ""}</em></li>`).join("")}</ul>` : ""}
<div class="note">${[p.leasingCompany, p.contact].some(Boolean) ? `Listed by ${esc([p.leasingCompany, p.contact].filter(Boolean).join(", "))}${p.contactPhone ? ` · ${esc(p.contactPhone)}` : ""}` : "Listing broker not stated"}</div>
${r ? `<p class="said">${r.name ? esc(r.name) : "The client"}: <b>${r.reaction === "like" ? "Likes it" : "Not for us"}</b>${r.note ? ` · "${esc(r.note)}"` : ""}</p>` : ""}
${opts.react ? `<form class="react" data-i="${i}" onsubmit="return false"><textarea maxlength="500" placeholder="A note for your broker (optional)"></textarea><div><button type="button" data-r="like">I like it</button><button type="button" data-r="pass" class="pass">Not for us</button></div><p class="ok" hidden>Thank you. Your broker has it.</p></form>` : ""}
</div></article>`;
    }).join("");
    blocks.push({ kind: "raw", html: band("options", "Each property", `<div class="cards">${cards}</div>`) });
  }

  // Questions a client asks, each answered from what is on this page; one with nothing on file is left out.
  const must = s.requirement.filter((r) => r.mustHave).map((r) => [cap(r.label), r.value].filter(Boolean).join(" "));
  const pref = s.requirement.filter((r) => !r.mustHave).map((r) => [cap(r.label), r.value].filter(Boolean).join(" "));
  const anyUnstated = props.some((p) => !sfText(p) || !rentText(p, unit) || !p.leaseStructure || !p.availability || p.checks.some((c) => !c.value));
  const reach = [brand.phone ? `call ${brand.phone}` : "", brand.email ? `email ${brand.email}` : ""].filter(Boolean).join(" or ");
  const faq = [
    s.requirement.length ? { q: "What were these chosen against?", a: [must.length ? `Must have: ${must.join("; ")}.` : "", pref.length ? `Preferences: ${pref.join("; ")}.` : ""].filter(Boolean).join(" ") } : null,
    asOf || s.updates?.length ? { q: "How current are the figures?", a: `They are from the listing brokers' market data${asOf ? ` as of ${asOf}` : ""}${s.updates?.length ? `, brought up to date from the newest export` : ""}.` } : null,
    unit ? { q: "Is the rent per month or per year?", a: `Asking rents are per square foot per ${unit}, as the listing brokers quote them.` } : null,
    anyUnstated ? { q: `What does "Not stated, to verify" mean?`, a: "The listing brokers' data does not state it, so it should be confirmed with the listing broker." } : null,
    f.towns.length ? { q: "Where are they?", a: `In ${f.towns.join(", ")}.${f.placed ? ` ${f.placed} of ${f.properties} are on the map.` : ""}` } : null,
    opts.react ? { q: `How do I tell ${brand.name} which ones I like?`, a: `Under each property, press "I like it" or "Not for us", with a note if you like. ${brand.name} sees it.` } : null,
    reach ? { q: `How do I reach ${brand.name}?`, a: `${cap(reach)}.` } : null,
  ].filter((x): x is { q: string; a: string } => !!x && !!x.a);
  if (faq.length) blocks.push({ kind: "faq", heading: "Questions", items: faq });
  blocks.push({ kind: "contact", heading: `Questions about these properties? Talk to ${brand.name}` });
  blocks.push({ kind: "disclaimer", body: `Figures are from the listing brokers' market data${asOf ? ` as of ${asOf}` : ""}. Anything marked "Not stated, to verify" is not in that data and should be confirmed with the listing broker.` });

  const pins = placed.map(({ p, n }) => ({ n, lat: p.lat, lon: p.lon, a: p.address, t: p.town ?? "", r: rentText(p, unit) ?? "", sf: sfText(p) ?? "" }));
  // The client's answer and the map: the same scripts the page it replaces runs.
  const scripts = `${opts.react ? `<script>(function(){document.querySelectorAll("form.react").forEach(function(f){f.querySelectorAll("button").forEach(function(b){b.addEventListener("click",function(){
var body={i:Number(f.getAttribute("data-i")),reaction:b.getAttribute("data-r"),note:f.querySelector("textarea").value};
f.querySelectorAll("button").forEach(function(x){x.disabled=true});
fetch("/d/${esc(opts.react)}/react",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).then(function(r){
var ok=f.querySelector(".ok");ok.hidden=false;ok.textContent=r.ok?"Thank you. Your broker has it.":"That did not go through. Please try again.";if(!r.ok)f.querySelectorAll("button").forEach(function(x){x.disabled=false});});});});});})();</script>` : ""}
${placed.length ? `<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
<script>(function(){if(!window.L)return;var pins=${JSON.stringify(pins).replace(/</g, "\\u003c") /* parse-only: escaping < in inline JSON */};
var m=L.map("map",{scrollWheelZoom:false});L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"&copy; OpenStreetMap contributors"}).addTo(m);
/* parse-only: HTML escaping in the page's own script */var b=[];pins.forEach(function(p){var e=function(t){return String(t).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})};
L.marker([p.lat,p.lon],{icon:L.divIcon({className:"leaflet-div-icon num",html:String(p.n),iconSize:[26,26]})}).addTo(m).bindPopup("<b>"+p.n+". "+e(p.a)+"</b>"+(p.t?"<br>"+e(p.t):"")+(p.sf?"<br>"+e(p.sf):"")+(p.r?"<br>"+e(p.r):""));b.push([p.lat,p.lon]);});
var el=document.getElementById("map"),w=0;var fit=function(){m.invalidateSize();var s=m.getSize();if(!s.x||!s.y||s.x===w)return;w=s.x;
if(b.length===1)m.setView(b[0],14);else m.fitBounds(b,{padding:[30,30],maxZoom:15});};
fit();window.addEventListener("load",fit);if(window.ResizeObserver)new ResizeObserver(fit).observe(el);else setTimeout(fit,500);})();</script>` : ""}`;
  blocks.push({ kind: "raw", html: scripts });

  return renderDesignedPage({
    template: templateFor(s.template), brand,
    title: `Space options for ${s.client} | ${brand.name}`,
    blocks,
    head: `${CLIENT_CSS}${placed.length ? `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="">` : ""}`,
  });
}

/**
 * THE PRINTED FLYER IS ONE LETTER PAGE, BY ITS LAYOUT (the test lane, 10-15: 3 pages with long copy, 2 with normal).
 * Print only; the web page is untouched. Every word and photo stays: only spacing, type sizes, the cover photograph
 * beside the words, the photos as tiles in one row, and Key numbers beside Photos and Location beside the contact
 * (each grows to the full width when its partner is not there). `html body` puts these over the design's own print
 * rules (pageDesign.ts), which come after them in the page.
 */
const FLYER_PRINT = `@media print{
html body{font-size:13px;line-height:1.4}
html body .wrap{padding:0 30px}
html body main{display:flex;flex-wrap:wrap;align-items:flex-start}
html body main>*{flex:1 1 100%;min-width:0}
html body main>section.band:has(.facts),html body main>section.band:has(.gallery),html body main>section.band:has(.mapcard),html body main>section.band:has(.contact){flex:1 1 40%}
html body .hero.plain{padding:18px 0 2px}
html body .hero h1{font-size:25px!important;line-height:1.15;max-width:none!important}
html body .hero:not(.plain){display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,.8fr);align-items:stretch;flex-direction:row;min-height:0!important;background:var(--bg)!important;color:var(--ink)!important}
html body .hero:not(.plain) .media{position:relative!important;inset:auto;grid-column:2;grid-row:1;height:auto!important;min-height:200px!important}
html body .hero:not(.plain) .shade{display:none}
html body .hero:not(.plain) .inner{grid-column:1;grid-row:1;align-self:center;padding:14px 0!important}
html body .hero:not(.plain) .inner .wrap{max-width:none;padding:0 18px 0 30px}
html body .hero:not(.plain) .chips li{background:var(--surface);border-color:var(--line);color:var(--ink)}
html body .eyebrow{margin-bottom:4px;font-size:11px}
html body .hero p.sub{font-size:13px;margin-top:5px}
html body .chips{margin-top:6px;gap:5px}html body .chips li{padding:2px 8px;font-size:11px}
html body .hero .cta{margin-top:6px}html body .btn{padding:4px 11px;font-size:11.5px}
html body section.band{padding:8px 0}html body section.band+section.band{padding-top:3px}
html body .sech{font-size:18px;margin-bottom:5px}
html body .lead p{font-size:13px;margin:0 0 4px;max-width:none}
html body .facts{gap:5px}html body .fact{padding:5px 10px}html body .fact span{font-size:9.5px}html body .fact b{font-size:14.5px;margin-top:1px}
html body .feat{gap:5px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}html body .feat div{padding:5px 10px}html body .feat h3{font-size:12px}html body .feat p{font-size:11px;margin-top:2px}
html body .gallery{grid-template-columns:repeat(4,minmax(0,1fr))!important;grid-auto-rows:100px!important;gap:5px}html body .gallery.g1{grid-template-columns:1fr!important;grid-auto-rows:150px!important}html body .gallery.g2{grid-template-columns:1fr 1fr!important;grid-auto-rows:120px!important}html body .gallery.g3{grid-template-columns:repeat(3,minmax(0,1fr))!important;grid-auto-rows:110px!important}
html body .gallery figure{grid-column:auto!important;grid-row:auto!important}
html body .mapcard{padding:6px 12px;gap:8px}html body .mapcard b{font-size:13px}
html body .contact{padding:8px 14px;gap:8px}html body .contact h2{font-size:17px}html body .contact p{margin-top:2px}
html body footer{padding:6px 0 0;font-size:11px}
}`;

/** The brochure's blocks, in order, and the contact it is drawn with: what renderFlyerDesigned draws. Pure. */
function flyerBlocks(s: FlyerSections & { template?: string }, brand: PageBrand, photos: PagePhoto[]): { blocks: PageBlock[]; who: PageBrand } {
  const facts = s.facts.filter((f) => f.label?.trim() && f.value?.trim());
  const c = s.contact ?? { name: null, phone: null, email: null, licenseNumber: null };
  // His contact on the flyer, else the business's, as the flyer printed it.
  const who: PageBrand = { ...brand, phone: c.phone || brand.phone, email: c.email || brand.email };
  const fact = (label: string) => facts.find((f) => f.label === label)?.value;
  const reach = [who.phone ? `call ${who.phone}` : "", who.email ? `email ${who.email}` : ""].filter(Boolean).join(" or ");
  const faq = [
    fact("Rate") ? { q: "What is the asking rate?", a: `${fact("Rate")}.` } : null,
    fact("Price") ? { q: "What is the asking price?", a: `${fact("Price")}.` } : null,
    fact("Available") ? { q: "How much space is there?", a: `${fact("Available")}.` } : null,
    fact("Type") ? { q: "What kind of property is it?", a: `${fact("Type")}.` } : null,
    s.address ? { q: "Where is it?", a: `${s.address}.` } : null,
    reach ? { q: "How do I arrange a tour or ask a question?", a: `${cap(reach)}${c.name && c.name !== brand.name ? `, ${c.name}` : ""}.` } : null,
  ].filter((x): x is { q: string; a: string } => !!x);

  const blocks: PageBlock[] = [
    // rule4-ok: the page's heading: the headline he wrote, else the building's own name; a heading, not a record's value
    { kind: "hero", eyebrow: purposeSaid(s.purpose) || undefined, title: s.headline || s.propertyName, // The name and the address, each once: a name that is the street is not said again before it (the build lane's picture).
    // resolver-ok: a page subtitle's wording for display
    subtitle: s.headline && s.headline !== s.propertyName && !s.address.toLowerCase().startsWith(s.propertyName.trim().toLowerCase()) ? `${s.propertyName} · ${s.address}` : s.address, photo: photos[0] ?? null, facts: facts.slice(0, 3) },
    { kind: "text", heading: s.propertyName, body: s.blurb },
    { kind: "facts", heading: "Key numbers", items: facts },
    { kind: "features", heading: "Highlights", items: s.features.map((f) => ({ title: f })) },
    { kind: "gallery", heading: "Photos", photos: photos.slice(1) },
    { kind: "map", heading: "Location", address: s.address },
    { kind: "faq", heading: "Questions", items: faq },
    { kind: "contact", heading: `Talk to ${c.name || brand.name}`, body: c.licenseNumber ? `License ${c.licenseNumber}` : undefined },
  ];
  return { blocks, who };
}

/**
 * WHAT THE BROCHURE DRAWS, READ FROM THE BLOCKS IT DRAWS (the test lane, 10-15: Claude was told of a heading "Talk to
 * ..." the page did not have, as the contact band is left off with no phone, email or licence). A block with nothing
 * to show has no heading here; the questions are on the web page only. Photos stand in by their count. Pure.
 */
export function flyerDrawn(s: FlyerSections & { template?: string }, brand: PageBrand, photoCount: number): {
  /** The section headings the printed page shows, in order; `webOnly` those on the web page alone. */
  printed: string[]; webOnly: string[];
  /** The call button at the top, when there is one; the contact band's lines, when it is drawn. */
  topCall: string | null; contact: string[];
  footer: string[];
} {
  const photos: PagePhoto[] = Array.from({ length: photoCount }, (_, i) => ({ url: `https://photo/${i}` }));
  const { blocks, who } = flyerBlocks(s, brand, photos);
  const printed: string[] = [];
  const webOnly: string[] = [];
  for (const b of blocks) {
    const heading = b.kind === "hero" || b.kind === "contact" || !("heading" in b) ? undefined : b.heading;
    if (!heading || !blockDrawn(b, who)) continue;
    (b.kind === "faq" ? webOnly : printed).push(heading);
  }
  const band = blocks.find((b): b is Extract<PageBlock, { kind: "contact" }> => b.kind === "contact");
  const contact = band && blockDrawn(band, who)
    ? [`heading "${band.heading ?? `Talk to ${who.name}`}"`, band.body ? `"${band.body}"` : "", who.phone ? `button "Call ${who.phone}"` : "", who.email ? `button "Email" (to ${who.email})` : ""].filter(Boolean)
    : [];
  return { printed, webOnly, topCall: who.phone ? `Call ${who.phone}` : null, contact, footer: footerWords(brand) };
}

/** The brochure in the new design: the flyer's facts and copy, his photographs, as a page. Pure. */
export function renderFlyerDesigned(
  s: FlyerSections & { template?: string },
  brand: PageBrand,
  photoUrls: string[],
): string {
  const photos: PagePhoto[] = photoUrls.map((url) => ({ url }));
  const { blocks, who } = flyerBlocks(s, brand, photos);
  return renderDesignedPage({
    template: templateFor(s.template), brand: who,
    // The building's name and lease or sale, each only when on file (Rule 4).
    title: [s.propertyName, purposeSaid(s.purpose)].filter(Boolean).join(": "),
    description: s.blurb.slice(0, 300),
    blocks,
    // THE PRINTED FLYER LEAVES THE QUESTIONS OUT (the tester's #3584, 10-13: printed closed, they showed as headings with
    // no answers on a page of their own; each answer is on the page already). The web page keeps them.
    head: `<meta name="robots" content="noindex"><style>@media print{.faq-band{display:none}}${FLYER_PRINT}</style>`,
    ogImage: photos[0]?.url ?? null,
  });
}
