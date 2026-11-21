/**
 * A MARKET SNAPSHOT TO WIN CLIENTS (New feature 41; Next Phase - Planning Phase/
 * PLAN-new-feature-41-market-snapshot.md).
 *
 * A one-page leave-behind, on his brand, from his own exports: listings and SF available,
 * average asking rent by type and by town (each with how many state a rent), where the most
 * space is available (as a share of the building SF his exports state: never called a vacancy
 * rate, because his exports are what is for lease, not the whole market), what is new this
 * week, and the mix of direct and sublet and of lease structures.
 *
 * Every figure is computed from his listings on file, chosen by the one listing search (listingSearch.ts) with the
 * listing contract's own filters, the same listings query_records lists. No model call: nothing written, nothing invented. Private when made, like the
 * client page; "publish the snapshot" releases it.
 */
import { getDeliverablesByBusinessId } from "../../db";
import { fileDocument, readDocumentValues, rewriteDocument } from "./documentValues";
import { ENV } from "../../_core/env";
import { documentSlug } from "./docSlug";
import { esc } from "./clientPage";
import { measureOf, type ListingFields, type ListingRow } from "./listingsTable";
import { listingsFound, snapshotRowOf, SNAPSHOT_FORM } from "./listingSearch";
import { namePossessive } from "../../../shared/possessive";

export const SNAPSHOT_HELD = "A market snapshot is shown to you before it goes live.";

/** `doubtful`: listings stating a rent the one rule doubts (doubtfulRent.ts), left out of `avg` and `stated`. */
type Rate = { key: string; avg: number | null; stated: number; count: number; doubtful?: number };
/** A listing on the page, with whether its rent is doubtful by the rule query_records marks. */
export type SnapshotRow = ListingRow & { doubtful?: boolean };
export type SnapshotSections = {
  title: string;
  scope: string;
  asOf: string | null;
  count: number;
  availableSf: number;
  availableSfStated: number;
  rentByUse: Rate[];
  rentByTown: Rate[];
  space: Array<{ town: string; availableSf: number; buildingSf: number; share: number | null; statedBoth: number; count: number }>;
  newThisWeek: { count: number; examples: Array<{ address: string; town: string | null; sf: number | null }> };
  leaseTypes: Array<{ key: string; count: number }>;
  structures: Array<{ key: string; count: number }>;
  /** Signed leases and closed sales from his comps exports in the snapshot's towns, each a line with its day (Improvement 58). */
  comps?: string[];
  confidentiality: { needsOwner: boolean; said: string; releasedBy?: number; releasedAt?: string };
};

const groupBy = <T,>(xs: T[], k: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(k(x), [...(m.get(k(x)) ?? []), x]);
  return m;
};
// EMPTY MEANS UNKNOWN (build-1031 Rule 4): a space's size is its largest stated size; none stated is none.
const sfOf = (f: ListingFields) => f.sfMax ?? null;

/** Every figure on the page, from the listings Claude's condition picked (the removal pass, 10-05). Pure. */
export function computeSnapshot(r: SnapshotRow[], scope: string, now: Date, asOf: string | null): Omit<SnapshotSections, "confidentiality"> {
  // The average leaves out the rents the one rule doubts, as query_records marks them: the same listings, the
  // same per-month rent, the same doubtful-rent rule (break 44).
  const rates = (by: (f: ListingFields) => string | null, unstated: string): Rate[] =>
    Array.from(groupBy(r, (x) => by(x.fields) ?? unstated).entries())
      .map(([key, rs]) => {
        const m = measureOf(rs.filter((x) => !x.doubtful), "avgRent");
        const doubtful = rs.filter((x) => x.doubtful).length;
        return { key, avg: m.value, stated: m.stated, count: rs.length, ...(doubtful ? { doubtful } : {}) };
      })
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const sfRows = r.filter((x) => sfOf(x.fields) != null);
// rule4-ok: the heading of the group whose town is not on file, said as not stated
  const space = Array.from(groupBy(r, (x) => x.fields.town ?? "No town stated").entries()).map(([town, rs]) => {
    const both = rs.filter((x) => sfOf(x.fields) != null && x.fields.buildingSf != null && x.fields.buildingSf > 0);
    const avail = both.reduce((s, x) => s + Number(sfOf(x.fields)), 0);
    // Only rows that state both are summed (the filter above); no size is taken as 0.
    const building = both.reduce((s, x) => s + Number(x.fields.buildingSf), 0);
    return {
      town,
      availableSf: rs.reduce((s, x) => s + (sfOf(x.fields) ?? 0), 0),
      buildingSf: building,
      share: both.length && building ? Math.round((avail / building) * 1000) / 10 : null,
      statedBoth: both.length,
      count: rs.length,
    };
  }).sort((a, b) => b.availableSf - a.availableSf);
  const weekAgo = now.getTime() - 7 * 24 * 60 * 60_000;
  const fresh = r.filter((x) => x.firstSeenAt.getTime() >= weekAgo).sort((a, b) => b.firstSeenAt.getTime() - a.firstSeenAt.getTime());
  const kinds = (by: (f: ListingFields) => string | null, unstated: string) =>
    Array.from(groupBy(r, (x) => by(x.fields) ?? unstated).entries()).map(([key, rs]) => ({ key, count: rs.length })).sort((a, b) => b.count - a.count);
  return {
    title: `Market snapshot: ${scope}`,
    scope,
    asOf,
    count: r.length,
    availableSf: sfRows.reduce((s, x) => s + (sfOf(x.fields) ?? 0), 0),
    availableSfStated: sfRows.length,
    rentByUse: rates((f) => f.spaceUse, "Type not stated"),
    rentByTown: rates((f) => f.town, "No town stated"),
    space,
    newThisWeek: { count: fresh.length, examples: fresh.map((x) => ({ address: x.fields.address, town: x.fields.town, sf: sfOf(x.fields) })) },
    // As the file writes it: no rule on its words decides Direct or Sublet.
    leaseTypes: kinds((f) => f.leaseType, "Not stated"),
    structures: kinds((f) => f.leaseStructure, "Not stated"),
  };
}

const commas = (n: number) => Math.round(n).toLocaleString("en-US");
const money = (n: number | null) => (n == null ? "not stated" : `$${n.toFixed(2)}/SF/mo`);

export function renderSnapshot(s: SnapshotSections, brand: { businessName: string; accent?: string | null; phone?: string | null; email?: string | null }): string {
  const accent = typeof brand.accent === "string" && /^#[0-9a-f]{3,8}$/i.test(brand.accent) ? brand.accent : "#1f4e79"; // parse-only: a hex colour
  const rateRows = (xs: Rate[]) => xs.map((x) => `<tr><td>${esc(x.key)}</td><td class="n">${commas(x.count)}</td><td class="n">${money(x.avg)}</td><td class="n dim">${commas(x.stated)} state a rent${x.doubtful ? `; ${commas(x.doubtful)} doubtful left out` : ""}</td></tr>`).join("");
  const contact = [brand.phone, brand.email].filter(Boolean).map((x) => esc(x)).join(" · ");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.title)} | ${esc(brand.businessName)}</title><meta name="robots" content="noindex,nofollow">
<style>:root{--a:${accent};--ink:#1b1f24;--dim:#5b6470;--line:#e3e7ec}*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:var(--ink);font:14.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
header{background:var(--a);color:#fff;padding:18px 20px}header .in,main{max-width:900px;margin:0 auto}header .b{font-weight:600;opacity:.9}h1{margin:6px 0 0;font-size:26px}
.stats{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}.stat{background:rgba(255,255,255,.14);border-radius:10px;padding:8px 12px}.stat b{display:block;font-size:17px}.stat span{font-size:12px;opacity:.85}
main{padding:14px 16px 30px}.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin:12px 0}h2{font-size:16px;margin:0 0 8px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}.two .card{margin:0}table{width:100%;border-collapse:collapse;font-size:13.5px}td,th{padding:6px 4px;border-bottom:1px solid var(--line);text-align:left}th{font-size:11.5px;text-transform:uppercase;color:var(--dim)}
.n{text-align:right;white-space:nowrap}.dim{color:var(--dim);font-size:12px}.chips span{display:inline-block;margin:2px 6px 2px 0;padding:2px 8px;border-radius:999px;background:#eef2f6;font-size:12.5px}
footer{max-width:900px;margin:0 auto;padding:0 16px 30px;font-size:12.5px;color:var(--dim)}@media(max-width:640px){.two{grid-template-columns:1fr}}@media print{body{background:#fff}header{-webkit-print-color-adjust:exact;print-color-adjust:exact}.card{break-inside:avoid}}</style></head>
<body><header><div class="in"><div class="b">${esc(brand.businessName)}</div><h1>${esc(s.title)}</h1>
<div class="stats"><div class="stat"><b>${commas(s.count)}</b><span>listings</span></div><div class="stat"><b>${commas(s.availableSf)} SF</b><span>available (${commas(s.availableSfStated)} state a size)</span></div><div class="stat"><b>${commas(s.newThisWeek.count)}</b><span>new this week</span></div></div></div></header>
<main>
<div class="two">
<section class="card"><h2>Asking rent by type</h2><table><tr><th>Type</th><th class="n">Listings</th><th class="n">Average</th><th></th></tr>${rateRows(s.rentByUse)}</table></section>
<section class="card"><h2>Asking rent by town</h2><table><tr><th>Town</th><th class="n">Listings</th><th class="n">Average</th><th></th></tr>${rateRows(s.rentByTown)}</table></section>
</div>
<section class="card"><h2>Where the most space is available</h2><table><tr><th>Town</th><th class="n">Available SF</th><th class="n">Share of building SF</th><th></th></tr>
${s.space.map((x) => `<tr><td>${esc(x.town)}</td><td class="n">${commas(x.availableSf)}</td><td class="n">${x.share == null ? "not stated" : `${x.share}%`}</td><td class="n dim">${x.statedBoth} of ${x.count} state both</td></tr>`).join("")}</table>
<p class="dim">The share is available SF over the building SF, for the listings that state both. It is not a vacancy rate: these are the listings for lease, not every building.</p></section>
<div class="two">
<section class="card"><h2>New this week</h2>${s.newThisWeek.count ? `<p>${commas(s.newThisWeek.count)} listing${s.newThisWeek.count === 1 ? "" : "s"} first seen in the last 7 days${s.newThisWeek.examples.length ? `, including:` : "."}</p><ul>${s.newThisWeek.examples.map((x) => `<li>${esc(x.address)}${x.town ? `, ${esc(x.town)}` : ""}${x.sf != null ? ` · ${commas(x.sf)} SF` : ""}</li>`).join("")}</ul>` : "<p>None in the last 7 days.</p>"}</section>
<section class="card"><h2>The mix</h2><p class="chips">${s.leaseTypes.map((x) => `<span>${esc(x.key)}: ${commas(x.count)}</span>`).join("")}</p><p class="chips">${s.structures.slice(0, 6).map((x) => `<span>${esc(x.key)}: ${commas(x.count)}</span>`).join("")}</p></section>
</div>
</main>
${s.comps?.length ? `<section class="card"><h2>Recent signed leases and closed sales</h2><ul>${s.comps.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p class="dim">From your comps exports: what space actually leased or sold for, and when.</p></section>` : ""}
<footer><p>Presented by <b>${esc(brand.businessName)}</b>${contact ? ` · ${contact}` : ""}</p><p>From ${namePossessive(esc(brand.businessName))} market exports${s.asOf ? `, as of ${esc(s.asOf)}` : ""}. Figures are the listing brokers'; averages count only the listings that state the figure, and leave out a rent far below the rest (probably a yearly figure or a typo).</p></footer>
</body></html>`;
}

export async function execMakeMarketSnapshot(biz: { id: number; name: string }, args: Record<string, unknown>): Promise<string> {
  // A FILTER IT DOES NOT TAKE IS SAID, NEVER DROPPED (break 43): refused before it runs by the loop's check of its
  // fields (validateArgs, unknownArgs.ts), now that no merged family offers other tools' fields beside it (Phase 4).
  // Which listings: his listings on file (listingSearch.ts), the very listings query_records lists with the same
  // filters, each with the same doubtful-rent flag, so the two never give two figures for one thing (break 44).
  const parsed = SNAPSHOT_FORM.safeParse(args ?? {});
  if (!parsed.success) return `Nothing was made: ${parsed.error.issues.slice(0, 4).map((i) => `${i.path.join(".") || "the choice of listings"}: ${i.message}`).join("; ")}.`;
  const { scope: _scope, ...asked } = parsed.data as Record<string, unknown>;
  const { inFiles, inEveryFile, ...filters } = asked as Record<string, unknown> & { inFiles?: number[]; inEveryFile?: number[] };
  const found = await listingsFound(biz.id, filters, { inFiles, inEveryFile });
  if ("refused" in found) return found.refused.replace("Nothing was searched", "Nothing was made");
  // Each listing's typed facts: the snapshot's figures read no cell of a file's row (fix 4: every listing's cells were read for none).
  const rows: SnapshotRow[] = found.rows.map((p) => snapshotRowOf(p, found.doubtful.has(p.id)));
  const scope = (typeof args?.scope === "string" && args.scope.trim()) || (Object.keys(asked).length ? "the listings you asked for" : "all your exports");
  const newest = found.rows.reduce<Date | null>((m, p) => { const at = new Date(String(p.facts.lastSeenAt)); return !m || at > m ? at : m; }, null);
  const s = computeSnapshot(rows, scope, new Date(), newest ? newest.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : null);
  if (!s.count) return `No listing in your exports fits ${s.scope}, so no snapshot was made. Widen it and ask again.`;
  // The comps on file in the towns with the most listings, newest first (Improvement 58).
  const { compLine, compsNear } = await import("./compsStore");
  const towns = s.rentByTown.map((x) => x.key).filter((t) => t !== "No town stated");
  const near = (await Promise.all(towns.flatMap((town) => (["lease", "sale"] as const).map((kind) => compsNear(biz.id, { kind, town }))))).flat();
  const compsCited = near.sort((a, b) => (b.dealDate ?? "").localeCompare(a.dealDate ?? "")).map(compLine);
  if (compsCited.length) s.comps = compsCited;
  const sections = { ...s, confidentiality: { needsOwner: true, said: SNAPSHOT_HELD } };
  // A SNAPSHOT MADE AGAIN FOR THE SAME SCOPE REPLACES ITS PRIVATE DRAFT (break 43: three tries left
  // three snapshots on file). Only while that draft is still private; a published one stays as it went
  // out, and the new one is its own.
  const docs = (await getDeliverablesByBusinessId(biz.id)).filter((d) => d.kind === "market_snapshot" && d.status === "needs_owner" && !!d.slug);
  // Each private snapshot's scope, from its own typed row (documentValues.ts).
  const scopes = await readDocumentValues(biz.id, docs.map((d) => d.id), ["detail"]);
  // resolver-ok: a snapshot's scope in our own vocabulary, not a record
  const sameScope = (d: (typeof docs)[number]) => String(scopes.get(d.id)?.detail?.scope ?? "").trim().toLowerCase() === scope.trim().toLowerCase();
  const earlier = docs.find(sameScope);
  // What it covers, as said, and its hold (typed, step 6). The filters Claude passed are what was searched; nothing reads them back.
  const values = { detail: { scope } };
  const held = { heldForOwner: true, heldSaid: SNAPSHOT_HELD };
  let slug = "";
  let replaced = false;
  if (earlier) {
    replaced = await rewriteDocument(biz.id, earlier.id, { title: s.title, ...held, sections, createdAt: new Date() }, values, { ifStatus: "needs_owner" })
      .catch((e) => { console.error(`[snapshot] biz=${biz.id}: the private draft #${earlier.id} could not be written over:`, (e as Error)?.message); return false; });
    if (replaced) slug = earlier.slug!;
  }
  if (!replaced) {
    slug = documentSlug("market_snapshot", s.scope);
    await fileDocument({
      businessId: biz.id, kind: "market_snapshot", title: s.title, status: "needs_owner",
      ...held, sections, slug,
    }, values);
  }
  const top = s.rentByTown.filter((x) => x.avg != null).map((x) => `${x.key} ${money(x.avg)} (${x.stated} state a rent${x.doubtful ? `, ${x.doubtful} doubtful left out` : ""})`).join("; ");
  const doubtfulAll = s.rentByTown.reduce((n, x) => n + (x.doubtful ?? 0), 0);
  return [
    `**${s.title}**, private until you publish it: ${commas(s.count)} listings, ${commas(s.availableSf)} SF available, ${commas(s.newThisWeek.count)} new this week.`,
    replaced ? "It replaces the private draft made earlier for the same listings; the link is the same." : "",
    top ? `Average asking rent by town: ${top}.` : "",
    doubtfulAll ? `${commas(doubtfulAll)} listing${doubtfulAll === 1 ? " states" : "s state"} a rent far below the rest (probably a yearly figure or a typo), left out of the averages.` : "",
    compsCited.length ? `It cites ${compsCited.length} recent signed lease${compsCited.length === 1 ? "" : "s"} and closed sales from your comps exports, each with its date.` : "",
    "Every figure is computed from your exports; nothing was written in.",
    `Only you can open it until you publish it: ${ENV.appUrl.replace(/\/+$/, "")}/d/${slug}`, // parse-only: a URL's trailing slash
  ].filter(Boolean).join("\n");
}
