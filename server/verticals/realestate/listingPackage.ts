/**
 * A LISTING'S MARKETING PACKAGE, MADE THROUGH ITS TOOL AND FILED ON THE LISTING (fill_document listing_package; the realtor's
 * #3754: "updated internal marketing package" for a lease listing ran only reads, then a Word file was built by hand in
 * the sandbox and could not be filed on the listing). There was no tool for it: the offering memorandum is a sale's
 * package made only on the documents desk, and the flyer is one page for others. This is the smallest honest path:
 *
 *   - Claude reads the listing and his files and passes each fact typed, with where it came from (on record, the
 *     landlord's or seller's word, unverified, unresolved). Code checks the shape only and reads no words.
 *   - His draft label ("Internal draft, not for distribution") is printed at the top as he gave it.
 *   - It is a private page filed on the listing's deal: only he can open it until he publishes it. Nothing is sent.
 *   - Made again, the earlier package on the listing is kept, marked replaced (never deleted).
 *   - Every printed line and the page facts come back in the result, so a review is answered from it.
 */
import { getBusinessById, getDeliverablesByBusinessId } from "../../db";
import { fileDocument } from "./documentValues";
import { ENV } from "../../_core/env";
import { withoutEmDashes } from "../../../shared/noDashes";
import { resultLine, resultText } from "../../sendResult";
import { esc } from "./clientPage";
import { dealOfCall } from "./dealWork";
import { getDeal } from "./deals";
import { documentSlug } from "./docSlug";
import { isListing, LISTING_ROLES } from "./listingDeals";

type Biz = { id: number; name: string };

export const PACKAGE_KIND = "listing_package";

/** Where one fact came from, as Claude read it. The printed word is the owner's own label. */
export const FACT_SOURCES = ["on_record", "landlord_provided", "seller_provided", "unverified", "unresolved"] as const;
export type FactSource = (typeof FACT_SOURCES)[number];
export const SOURCE_WORD: Record<FactSource, string> = {
  on_record: "On record", landlord_provided: "Landlord provided", seller_provided: "Seller provided",
  unverified: "Unverified", unresolved: "Unresolved",
};

export type PackageFact = { label: string | null; value: string | null; source: FactSource; note: string | null };
export type PackageSection = { heading: string; facts: PackageFact[] };
export type PackageSections = {
  title: string;
  listing: string;
  draftLabel: string | null;
  sections: PackageSection[];
  confidentiality: { needsOwner: true; said: string };
};

export const PACKAGE_HELD = "A marketing package is shown only to you until you publish it.";

const plain = (x: unknown): string | null => (typeof x === "string" && x.trim() ? withoutEmDashes(x.trim()) : null);

/** The typed args, checked for shape only; every word kept whole as passed. Pure. */
export function packageArg(args: Record<string, unknown>): { draftLabel: string | null; title: string | null; sections: PackageSection[] } | { bad: string } {
  const raw = Array.isArray(args.sections) ? args.sections : null;
  if (!raw || !raw.length) return { bad: "sections came empty: pass each section with its heading and its facts" };
  const sections: PackageSection[] = [];
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    const o = (s && typeof s === "object" ? s : {}) as { heading?: unknown; facts?: unknown };
    const heading = plain(o.heading);
    if (!heading) return { bad: `sections[${i}].heading came empty` };
    const facts: PackageFact[] = [];
    const given: unknown[] = Array.isArray(o.facts) ? o.facts : [];
    for (let j = 0; j < given.length; j++) {
      const f = given[j];
      const g = (f && typeof f === "object" ? f : {}) as { label?: unknown; value?: unknown; source?: unknown; note?: unknown };
      const source = String(g.source ?? "").trim().toLowerCase() as FactSource;
      // parse-only: membership in a typed list of ids, keys or enum values
      if (!FACT_SOURCES.includes(source)) return { bad: `sections[${i}].facts[${j}].source came as "${String(g.source ?? "")}": it is one of ${FACT_SOURCES.join(", ")}` };
      const label = plain(g.label);
      const value = plain(g.value);
      if (!value && !(source === "unresolved" && label)) return { bad: `sections[${i}].facts[${j}] came with no value: a fact with nothing known yet is source unresolved with its label` };
      facts.push({ label, value, source, note: plain(g.note) });
    }
    if (!facts.length) return { bad: `sections[${i}] ("${heading}") came with no facts` };
    sections.push({ heading, facts });
  }
  return { draftLabel: plain(args.draftLabel), title: plain(args.title), sections };
}

/** One fact as the page prints it. Pure. */
const factLine = (f: PackageFact): string =>
  // parse-only: punctuation trimmed for display
  `${f.label ? `${f.label}: ` : ""}${f.value ?? ""}`.trim().replace(/:$/, "") + ` (${SOURCE_WORD[f.source]})${f.note ? `. ${f.note}` : ""}`;

/** Every line the package prints, in order. Pure. */
export function packagePrintedLines(s: PackageSections, businessName: string | null): string[] {
  return [
    ...(s.draftLabel ? [s.draftLabel] : []),
    s.title,
    s.listing,
    ...s.sections.flatMap((x) => [x.heading, ...x.facts.map(factLine)]),
    `Each line says where it came from: ${FACT_SOURCES.filter((k) => s.sections.some((x) => x.facts.some((f) => f.source === k))).map((k) => SOURCE_WORD[k]).join(", ")}.`,
    ...(businessName ? [businessName] : []),
  ];
}

/** The page facts: its layout, sections in order and the count by source. Pure. */
export function packagePageFacts(s: PackageSections): string {
  const counts = FACT_SOURCES.map((k) => [k, s.sections.reduce((n, x) => n + x.facts.filter((f) => f.source === k).length, 0)] as const).filter(([, n]) => n);
  return `a Letter page that runs onto more pages as its lines need; its printed page count is not measured. Top: ${s.draftLabel ? "the draft label in a band, then " : "no draft label, "}the title and the listing. Sections in order: ${s.sections.map((x) => `${x.heading} (${x.facts.length})`).join("; ")}. Facts by source: ${counts.map(([k, n]) => `${SOURCE_WORD[k].toLowerCase()} ${n}`).join(", ")}. Each fact prints its source beside it; an unresolved fact with no value prints its label and Unresolved. Placeholders: none.`;
}

/** For Claude: what it prints and how it is changed. */
export function packageReviewForClaude(s: PackageSections, businessName: string | null): string {
  return resultLine({ printedLines: packagePrintedLines(s, businessName), page: packagePageFacts(s) });
}

export const PACKAGE_REDO = resultLine({ changedBy: "whole_package_again", earlierKept: true }, [{ job: "fill_document", kind: "listing_package" }]);

/** The private page. Pure. */
export function renderListingPackage(s: PackageSections, opts: { businessName: string; accent?: string }): string {
  // parse-only: hex colour
  const accent = opts.accent && /^#[0-9a-f]{6}$/i.test(opts.accent) ? opts.accent : "#0F2B46";
  const tag = (k: FactSource) => `<span class="tag ${k}">${esc(SOURCE_WORD[k])}</span>`;
  const used = FACT_SOURCES.filter((k) => s.sections.some((x) => x.facts.some((f) => f.source === k)));
  const sections = s.sections.map((x) => `<h2>${esc(x.heading)}</h2><table>${x.facts.map((f) =>
    `<tr><td class="l">${esc(f.label ?? "")}</td><td>${esc(f.value ?? "")}${f.note ? `<div class="note">${esc(f.note)}</div>` : ""}</td><td class="s">${tag(f.source)}</td></tr>`).join("")}</table>`).join("");
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(s.title)}</title>
<meta name="robots" content="noindex" />
<style>
  @page { size: Letter; margin: 0.6in 0.55in; }
  :root { --accent: ${accent}; --ink: #14202C; --muted: #5B6B7C; --line: #E3E8EF; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #F4F6F9; }
  body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); font-size: 13px; line-height: 1.55; }
  .page { max-width: 7.4in; margin: 22px auto; background: #fff; padding: 30px 36px 36px; box-shadow: 0 2px 18px rgba(20,32,44,.10); }
  .draft { background: #FFF4D6; border: 1px solid #E8C766; color: #5C4500; font-weight: 800; padding: 8px 12px; border-radius: 6px; margin-bottom: 16px; text-transform: uppercase; letter-spacing: .6px; font-size: 12px; }
  header { border-bottom: 3px solid var(--accent); padding-bottom: 12px; margin-bottom: 8px; }
  h1 { font-size: 22px; font-weight: 900; margin: 0 0 3px; }
  .sub { color: var(--muted); font-size: 13px; }
  h2 { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.2px; color: var(--muted); margin: 22px 0 6px; }
  table { width: 100%; border-collapse: collapse; }
  td { border-top: 1px solid var(--line); padding: 7px 8px; vertical-align: top; }
  td.l { width: 32%; font-weight: 600; }
  td.s { width: 1%; white-space: nowrap; text-align: right; }
  .note { color: var(--muted); font-size: 12px; margin-top: 2px; }
  .tag { display: inline-block; font-size: 11px; font-weight: 700; border-radius: 999px; padding: 2px 8px; background: #EEF2F6; color: #34465A; }
  .tag.on_record { background: #E6F4EA; color: #1E5E33; }
  .tag.landlord_provided, .tag.seller_provided { background: #E8F0FB; color: #1F4A80; }
  .tag.unverified { background: #FFF4D6; color: #6B5000; }
  .tag.unresolved { background: #FDE8E8; color: #8A1F1F; }
  footer { margin-top: 24px; color: var(--muted); font-size: 12px; border-top: 1px solid var(--line); padding-top: 10px; }
  @media (max-width: 600px) { .page { margin: 0; padding: 20px 16px; box-shadow: none; } td.l { width: auto; } }
  @media print { body { background: #fff; } .page { box-shadow: none; margin: 0; max-width: none; } }
</style></head><body><div class="page">
${s.draftLabel ? `<div class="draft">${esc(s.draftLabel)}</div>` : ""}
<header><h1>${esc(s.title)}</h1><div class="sub">${esc(s.listing)}</div></header>
${sections}
<footer>Each line says where it came from: ${used.map((k) => esc(SOURCE_WORD[k])).join(", ")}.${opts.businessName ? `<br>${esc(opts.businessName)}` : ""}</footer>
</div></body></html>`;
}

/** fill_document listing_package: the package filed on the listing's deal, as a private page, and every line said back. */
export async function execMakeListingPackage(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  const ref = typeof args.deal === "string" ? args.deal.trim() : "";
  const found = await dealOfCall(biz.id, ref || undefined, undefined, args.dealId as never);
  if ("ask" in found) return found.ask;
  const deal = await getDeal(biz.id, found.dealId);
  if (!deal) return "I could not find that listing on the record. No package was made.";
  // parse-only: our own key or enum shown as words, or words back to the key
  if (!isListing(deal.kind)) return `**${deal.title}** is a ${deal.kind.replace(/_/g, " ")} deal. A marketing package is made for a listing, where you act for the landlord or the seller. No package was made.`;
  const got = packageArg(args);
  if ("bad" in got) return resultText("No package was made: the package did not come through whole.", { made: false, why: got.bad }, [{ job: "fill_document", kind: "listing_package" }]);
  const ours = LISTING_ROLES[deal.kind].ours;
  const wrongSide = got.sections.flatMap((x) => x.facts).some((f) => f.source === (ours === "landlord" ? "seller_provided" : "landlord_provided"));
  if (wrongSide) return `No package was made: a fact came marked as the ${ours === "landlord" ? "seller's" : "landlord's"} word on a listing where you act for the ${ours}.\n\n${resultLine({ made: false, ownersSource: `${ours}_provided` }, [{ job: "fill_document", kind: "listing_package" }])}`;

  // The earlier packages on this listing, read before this one is filed; a failed read makes no package rather than leave two open.
  let before: Array<{ id: number; kind: string; status: string; dealId: number | null }>;
  try { before = (await getDeliverablesByBusinessId(biz.id)).filter((d) => d.kind === PACKAGE_KIND && d.dealId === deal.id); }
  catch { return "I could not read your documents just now, so no package was made. That is a fault on our side. Try again in a moment."; }

  // Read before anything is filed: a failure throws and nothing is written.
  const business = await getBusinessById(biz.id);
  const businessName = business?.name ?? biz.name;
  const s: PackageSections = {
    title: got.title ?? `Marketing package: ${deal.title}`,
    listing: deal.title,
    draftLabel: got.draftLabel,
    sections: got.sections,
    confidentiality: { needsOwner: true, said: PACKAGE_HELD },
  };
  const slug = documentSlug(PACKAGE_KIND, deal.title);
  const row = await fileDocument({
    businessId: biz.id, kind: PACKAGE_KIND, title: `Marketing package: ${deal.title}`.slice(0, 240), status: "needs_owner",
    dealId: deal.id, heldForOwner: true, heldSaid: PACKAGE_HELD, sections: s, slug,
  }, { detail: { draftLabel: got.draftLabel ?? null } }).catch((e: unknown) => { console.error(`[listing package] biz=${biz.id} deal #${deal.id}: the package could not be filed: ${(e as Error)?.message}`); return null; }) as { id?: number } | null;
  if (!row?.id) return "I could not file the package just now. Nothing was made; try again in a moment.";

  // THE EARLIER PACKAGES ARE KEPT AS REPLACED, as flyers and letters are, never deleted. Read back: replaced only when the record says so.
  const replaced: number[] = [];
  const notReplaced: number[] = [];
  const notKnown: number[] = [];
  const open = before.filter((d) => d.status !== "superseded" && d.status !== "withdrawn" && d.status !== "failed");
  if (open.length) {
    const { execChangeRecord } = await import("../../records/change");
    const REAL_ESTATE_KINDS = (await import("../../records/registry")).kindsFor((await import("./index")).REAL_ESTATE_MODULE);
    for (const d of open) {
      await execChangeRecord(biz.id, { kind: "document", targetId: d.id, op: "supersede", patch: { by: row.id }, reason: `the package was made again as #${row.id}` }, "the package made again", REAL_ESTATE_KINDS).catch((e: unknown) => console.error(`[listing package] biz=${biz.id}: package #${d.id} could not be marked replaced: ${(e as Error)?.message}`));
      // Read back: whether it was marked is said from the record; unread, it is said as not known, never as not marked.
      const now = await getDeliverablesByBusinessId(biz.id).then((rows) => (rows as Array<{ id: number; status: string }>).find((x) => x.id === d.id), (e: unknown) => {
        console.error(`[listing package] biz=${biz.id}: package #${d.id} could not be read back: ${(e as Error)?.message}`);
        return null;
      });
      (now === null ? notKnown : now?.status === "superseded" ? replaced : notReplaced).push(d.id);
    }
  }
  (await import("./filedPaper")).addPrivatePageCard({ kind: PACKAGE_KIND, title: s.title, slug, about: deal.title, dealId: deal.id });
  const facts = s.sections.reduce((n, x) => n + x.facts.length, 0);
  return [
    `**The marketing package for ${deal.title} is filed on the listing**: ${s.sections.length} ${s.sections.length === 1 ? "section" : "sections"}, ${facts} ${facts === 1 ? "fact" : "facts"}, each with where it came from.`,
    s.draftLabel ? `Printed at the top: ${s.draftLabel}.` : "No draft label is printed at the top.",
    ...(replaced.length ? [`The earlier ${replaced.length === 1 ? "package is" : `${replaced.length} packages are`} kept, marked replaced.`] : []),
    ...(notKnown.length ? [`Whether the earlier ${notKnown.length === 1 ? "package was" : `${notKnown.length} packages were`} marked replaced could not be read just now.`] : []),
    ...(notReplaced.length ? [`The earlier ${notReplaced.length === 1 ? "package" : `${notReplaced.length} packages`} could not be marked replaced just now; ${notReplaced.length === 1 ? "it is" : "they are"} still listed.`] : []),
    // parse-only: URL syntax
    `It is a page only you can open until you publish it: ${ENV.appUrl.replace(/\/+$/, "")}/d/${slug}. Nothing has been sent.`,
    "",
    packageReviewForClaude(s, businessName),
    PACKAGE_REDO,
    resultLine({ documentId: row.id, earlier: [...replaced, ...notReplaced] }, [{ job: "change_a_record", kind: "document", ids: { targetId: row.id }, args: { op: "release" } }]),
  ].join("\n");
}
