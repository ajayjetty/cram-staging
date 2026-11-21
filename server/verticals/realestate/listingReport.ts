/**
 * A LISTING ACTIVITY REPORT FOR THE OWNER OF THE BUILDING (New feature 71; the plan is at the
 * top of the plan, 10-01).
 *
 * A landlord or seller asks every week what is happening with their space. The answer was in
 * four places: the vacancy (who enquired, the showings), each company's deal (the offers), the
 * broker's head (what changed), and nothing put it on a page for them.
 *
 * One report for one listing over a period, counted from the records and nothing else: who
 * enquired, each showing and the feedback noted, each company's offer and his answer as said,
 * what changed, and his recommendation ONLY when he says one, in his words. No model call:
 * every line is a record, and nothing is written for him.
 *
 * It is a page on his brand, PRIVATE until he publishes it, the way a client page and a market
 * snapshot are. Nothing is sent by making it.
 */
import { resultLine } from "../../sendResult";
import { isWonStage } from "../../../shared/dealStage";
import { getBusinessById, getDeliverablesByBusinessId } from "../../db";
import { fileDocument, readDocumentValues } from "./documentValues";
import { ENV } from "../../_core/env";
import { safeZone } from "../../timezone";
import { DAY_SHAPE, isoDay } from "./isoDay";
import { esc } from "./clientPage";
import { dealOfCall } from "./dealWork";
import { dealsOnProperty, getDeal, listDeals, partiesWithNames } from "./deals";
import type { HeldDraft } from "./heldSend";
import { dealIsOffMarket } from "./offMarket";
import { isCarriedRow, listVersions } from "./dealTerms";
import { documentSlug } from "./docSlug";
import { dayIn, enquirerIsCompany, leasings, madeBySigning, type OpenLeasing } from "./leasingRules";
import { dealsOnListing, isListing, LISTING_ROLES, currentListingAsking } from "./listingDeals";
import { unitKey } from "./units";
import { listingKeyOf, listingName, offersOn, sayTerms, type OfferRow } from "./listingOffers";
import type { DealShowing } from "./dealStages";
import { attendingOf, showingsOf } from "./dealShowings";
import { namePossessive } from "../../../shared/possessive";
import { dealOpen } from "./entities/deal";

type Biz = { id: number; name: string; timezone?: string | null };

export const LISTING_REPORT_HELD = "An activity report is shown to you before the owner of the building can open it.";
/** With no period said, the report covers this many days. */
export const DEFAULT_DAYS = 30;
/** The longest span of days it takes: ten years. A date said has no limit. */
export const MAX_DAYS = 3660;

export type ReportEnquiry = { who: string; on: string; source?: string; need?: string; stage: string };
/** `at` orders it. A company's deal's showing with only its day said carries `day`; one held on a day he did not say, `dayUnknown` (at is the day it was recorded, for order and the period). */
/** `attending`: who attended or attends, as kept on the showing (#3755). */
export type ReportShowing = { who: string; at: string; status: string; feedback?: string; day?: string; dayUnknown?: true; attending?: string };
type ReportStanding = { by: "them" | "us"; on: string; terms: string; agreed?: boolean };
/** One company's deal: the terms as they stand and who moved last, and the round before from the other side. Never called one side's offer: a round carries what nobody changed. */
/** `discussed`: what the company asked or talked over that is not an offer, dated (exchange.ts, flow 2, 10-12). */
export type ReportOffer = { company: string; dealId: number; stage: string; standing?: ReportStanding; before?: ReportStanding; discussed?: Array<{ on: string; said: string }> };
export type ListingReportSections = {
  title: string;
  listing: string;
  /** "listing_lease" or "listing_sale": the words on the page follow it. */
  dealKind: string;
  owner: string | null;
  /** The period, "YYYY-MM-DD" to "YYYY-MM-DD", both days counted. */
  from: string; to: string;
  asking: string | null;
  enquiries: ReportEnquiry[];
  /** Everyone still live on the listing's OPEN vacancies on the report's last day. */
  live: number;
  showings: ReportShowing[];
  offers: ReportOffer[];
  /** How many companies have terms on the table on a deal still in play. */
  onTable: number;
  /** Who has the space, when a deal on the listing is signed: "leased to Made Up Robotics". */
  taken?: string;
  /** Why no enquiry or showing can be tied to this listing, when none can: it has no building on file, or it is a sale (they are kept on lease vacancies). */
  untied?: string;
  /** How many of the showings listed were held (done): booked, cancelled and missed ones are listed, not counted. */
  held: number;
  changes: string[];
  /** His recommendation, in his words; absent when he said none. */
  note?: string;
  confidentiality: { needsOwner: boolean; said: string; releasedBy?: number; releasedAt?: string };
};

export type DealDay = {
  id: number; title: string; kind: string | null; stage: string; outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null; openedAt: Date | string | null; closedAt: Date | string | null; company: string;
  /** When the COMPANY's first round was said: the day it came into negotiation. Null when it has made none (the listing's own asking, written when it was taken on, is not theirs). */
  firstRoundAt: Date | string | null;
  /** The showings recorded on this company's own deal (R11, dealShowings.ts). */
  showings?: DealShowing[];
  /** What the company asked or talked over on its deal that is not an offer, dated (exchange.ts). */
  discussed?: Array<{ on: string; said: string }>;
};

const sayDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const who = (p: { name: string; company?: string }) => (p.company ? `${p.name} (${p.company})` : p.name);
/** A stage as the owner of the building reads it: a deal closed as won is signed (a sale, sold), not shut. */
// parse-only: stage key shown as words / whitespace
const stageWord = (stage: string, kind = "listing_lease") => (stage === "closed" ? (kind === "listing_sale" ? "sold" : "signed") : stage.replace(/_/g, " "));
const moved = (st: ReportStanding, us: string) => (st.agreed ? "agreed" : st.by === "them" ? "they moved last" : `${us} moved last`);

/**
 * Everything on the report, from the records. Pure: the listing's vacancies, its deals as the
 * side by side reads them, each deal's own days, the period, the zone, and his note.
 * A day counts when it is inside the period, both ends included, in the business's own zone.
 */
export function computeListingReport(input: {
  listing: string; dealKind: string; owner: string | null; asking: string | null;
  vacancies: Array<Pick<OpenLeasing, "prospects"> & { closed?: boolean }>; offers: OfferRow[]; deals: DealDay[];
  from: string; to: string; tz: string; note?: string; untied?: string;
}): Omit<ListingReportSections, "confidentiality"> {
  const { from, to, tz } = input;
  const inside = (day: string) => day >= from && day <= to;
  const dayOf = (at: Date | string) => dayIn(new Date(at).getTime(), tz);
  // A signing writes the company onto the vacancy as signed: that row is the signing, not an enquiry.
  const prospects = input.vacancies.flatMap((l) => l.prospects).filter((p) => !madeBySigning(p));
  const open = input.vacancies.filter((l) => !l.closed).flatMap((l) => l.prospects).filter((p) => !madeBySigning(p));

  // A COMPANY'S OWN DEAL ON THE LISTING IS AN ENQUIRY TOO (the realtor's account, 10-12, #3517: three companies each with
  // their own deal on the listing, and the report to the owner of the building read "Enquiries (0)"). Each company deal
  // opened in the period counts, on the day it was opened, unless that company is already a vacancy's enquirer (by its
  // stored name); so is one still in play counted live. From the stored deals; no word is read.
  // A signed deal is the signing, never an enquiry (as the row a signing writes is not); a company on any vacancy row is known.
  const allOnVacancies = input.vacancies.flatMap((l) => l.prospects);
  const known = (company: string) => allOnVacancies.some((p) => enquirerIsCompany(p.name, company) || enquirerIsCompany(p.company, company));
  const companyDeals = input.deals.filter((d) => d.company && !isWonStage(d.stage) && !known(d.company));
  const enquiries: ReportEnquiry[] = [
    ...prospects.filter((p) => inside(p.addedOn)).map((p) => ({ e: { who: who(p), on: p.addedOn, ...(p.source ? { source: p.source } : {}), ...(p.need ? { need: p.need } : {}), stage: p.stage }, id: p.id })),
    ...companyDeals.filter((d) => d.openedAt && inside(dayOf(d.openedAt))).map((d) => ({ e: { who: d.company, on: dayOf(d.openedAt!), stage: stageWord(d.stage, input.dealKind) }, id: d.id })),
  ].sort((a, b) => a.e.on.localeCompare(b.e.on) || a.id - b.id).map((x) => x.e);
  // AND EACH SHOWING ON A COMPANY'S OWN DEAL (R11): held is counted as held, ahead as booked; one with only its day said is
  // in the period by that day, and one held on a day he did not say by the day it was recorded, said as not known.
  const onDeals: ReportShowing[] = input.deals.filter((d) => d.company).flatMap((d) => (d.showings ?? []).map((x) => ({
// rule4-ok: one day kept under its older name (on) on rows made before day; the same fact
    who: d.company, at: x.at ?? `${x.day ?? x.on}T12:00:00.000Z`, status: x.status === "held" ? "done" : x.status,
    ...(x.feedback ? { feedback: x.feedback } : {}), ...(!x.at && x.day ? { day: x.day } : {}), ...(!x.at && !x.day ? { dayUnknown: true as const } : {}),
    ...(attendingOf(x) ? { attending: attendingOf(x) } : {}),
  })));
  const showings: ReportShowing[] = [
    ...prospects.flatMap((p) => p.showings.map((s): ReportShowing => ({ who: who(p), at: s.at, status: s.status, ...(s.feedback ? { feedback: s.feedback } : {}) }))),
    ...onDeals,
  // A tour booked for after the period is listed too, as booked (the test lane's W06 and B15, 10-16: a tour booked for
  // October 22 was left out and the report read "none in the period"); one held, cancelled or missed after it is not.
  ].filter((x) => { const d = x.day ?? (x.dayUnknown ? x.at.slice(0, 10) : dayOf(x.at)); return inside(d) || (x.status === "booked" && d > to); })
    .sort((a, b) => a.at.localeCompare(b.at));
  const standing = (st: NonNullable<OfferRow["latest"]>): ReportStanding => ({ by: st.by, on: dayOf(st.on), terms: sayTerms(input.dealKind, st.terms), ...(st.agreed ? { agreed: true } : {}) });
  const offers: ReportOffer[] = input.offers.filter((r) => r.deal.other.length).map((r) => ({
    company: r.deal.other.map((o) => o.name).join(" and "), dealId: r.deal.id, stage: r.deal.stage,
    ...(r.latest ? { standing: standing(r.latest) } : {}),
    ...(r.before ? { before: standing(r.before) } : {}),
    // Discussed, not offered: in the period, by the deal's own record.
    ...((() => { const d = (input.deals.find((x) => x.id === r.deal.id)?.discussed ?? []).filter((x) => inside(x.on)); return d.length ? { discussed: d } : {}; })()),
  }));
  const sale = input.dealKind === "listing_sale";
  // What changed, each at the moment it happened, so one day's events read in their order
  // (a deal closed BY a signing was listed before the signing; the read, 10-01).
  const events: Array<{ at: number; id: number; line: string }> = [];
  const add = (at: Date | string | null, id: number, text: string) => {
    if (!at || !inside(dayOf(at))) return;
    events.push({ at: new Date(at).getTime(), id, line: `${sayDate(dayOf(at))}: ${text}` });
  };
  for (const d of input.deals) {
    // A company came in on the day of its first round, not the day the listing was taken on.
    if (d.company) add(d.firstRoundAt, d.id, `${d.company} came into negotiation.`);
    if (isWonStage(d.stage)) add(d.closedAt, d.id, d.company ? `${d.company} ${sale ? "bought it" : "signed"}.` : `The listing was marked ${sale ? "sold" : "leased"}.`);
    if (d.stage === "lost") add(d.closedAt, d.id, d.company ? `${d.company} is no longer in it.` : "The listing's deal was marked lost.");
  }
  const changes = events.sort((a, b) => a.at - b.at || a.id - b.id).map((e) => e.line);
  // Who has the space: the NEWEST signing, and only while nothing newer is in play. A space let
  // before and on the market again is not "leased to" its last tenant (the read, 10-01).
  const newest = [...input.offers].reverse().find((r) => isWonStage(r.deal.stage) && r.deal.other.length);
  const won = newest && !input.offers.some((r) => dealOpen(r.deal) && r.deal.id > newest.deal.id) ? newest : undefined;

  return {
    title: `Activity report: ${input.listing}, ${shortDate(from)} to ${shortDate(to)}`,
    listing: input.listing, dealKind: input.dealKind, owner: input.owner,
    from, to, asking: input.asking,
    enquiries, live: open.filter((p) => p.stage !== "signed" && p.stage !== "lost").length + companyDeals.filter((d) => dealOpen(d)).length,
    showings, held: showings.filter((x) => x.status === "done").length, offers,
    // On the table: a company that has made an offer, on a deal still in play. The listing's own asking on a deal with a company put on it is not an offer.
    onTable: input.offers.filter((r) => r.deal.other.length && r.offered && r.latest && dealOpen(r.deal)).length,
    ...(won ? { taken: `${sale ? "sold" : "leased"} to ${won.deal.other.map((o) => o.name).join(" and ")}` } : {}),
    ...(input.untied ? { untied: input.untied } : {}),
    changes,
    ...(input.note ? { note: input.note } : {}),
  };
}

/** The report as the reply says it: the counts, and each line he would want to check before publishing. Pure. */
export function sayReport(s: Omit<ListingReportSections, "confidentiality">, tz: string): string[] {
  const word = s.dealKind === "listing_sale" ? "price" : "rent";
  // The year is said when the period runs across one: two Septembers read alike without it.
  const time = (at: string) => new Date(at).toLocaleString("en-US", { month: "long", day: "numeric", ...(s.from.slice(0, 4) !== s.to.slice(0, 4) ? { year: "numeric" as const } : {}), hour: "numeric", minute: "2-digit", timeZone: tz });
  const none = s.untied ? ` ${s.untied}, so none can be tied to this listing.` : " none in the period.";
  const others = s.showings.length - s.held;
  return [
    `**${s.title}**${s.owner ? `, for ${s.owner}` : ""}. ${s.asking ? `Asking ${word}: ${s.asking}.` : `No asking ${word} is on file.`}${s.taken ? ` The space is ${s.taken}.` : ""}`,
    `Enquiries (${s.enquiries.length}; ${s.live} live on it as of ${sayDate(s.to)}):${s.enquiries.length ? "" : none}`,
    ...s.enquiries.map((e) => `- ${sayDate(e.on)}: ${e.who}${e.source ? `, ${e.source}` : ""}${e.need ? `; needs ${e.need}` : ""} (${e.stage}).`),
    `Showings (${s.held} held${others ? `; ${others} more booked, cancelled or missed` : ""}):${s.showings.length ? "" : none}`,
    // parse-only: stage key shown as words / whitespace
    ...s.showings.map((x) => `- ${x.dayUnknown ? "Day not known" : x.day ? sayDate(x.day) : time(x.at)}: ${x.who}, ${x.status.replace(/_/g, " ")}${x.attending ? `, attending ${x.attending}` : ""}${x.feedback ? `. Feedback: ${x.feedback}` : ""}.`),
    `Companies with a deal on it (${s.offers.length}; ${s.onTable} with terms on the table):${s.offers.length ? "" : " none."}`,
    ...s.offers.flatMap((o) => [
      `- ${o.company} (${stageWord(o.stage, s.dealKind)})${o.standing ? `. As it stands (${moved(o.standing, "you")}, ${sayDate(o.standing.on)}): ${o.standing.terms}` : ": no offer yet"}.`,
      ...(o.before ? [`  Before that (${moved(o.before, "you")}, ${sayDate(o.before.on)}): ${o.before.terms}.`] : []),
      ...(o.discussed ?? []).map((d) => `  Discussed, not an offer (${sayDate(d.on)}): ${d.said}.`),
    ]),
    ...(s.changes.length ? ["What changed:", ...s.changes.map((c) => `- ${c}`)] : []),
    ...(s.note ? [`Your recommendation: "${s.note}"`] : ["No recommendation is on it: say one and I will add it, in your words."]),
  ];
}

export function renderListingReport(s: ListingReportSections, brand: { businessName: string; accent?: string | null; phone?: string | null; email?: string | null; tz?: string | null }): string {
  // parse-only: stage key shown as words / whitespace
  const accent = typeof brand.accent === "string" && /^#[0-9a-f]{3,8}$/i.test(brand.accent) ? brand.accent : "#1f4e79";
  const tz = safeZone(brand.tz);
  const time = (at: string) => new Date(at).toLocaleString("en-US", { month: "long", day: "numeric", ...(s.from.slice(0, 4) !== s.to.slice(0, 4) ? { year: "numeric" as const } : {}), hour: "numeric", minute: "2-digit", timeZone: tz });
  const word = s.dealKind === "listing_sale" ? "price" : "rent";
  const contact = [brand.phone, brand.email].filter(Boolean).map((x) => esc(x)).join(" · ");
  const none = (text: string) => `<p class="dim">${text}</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.title)} | ${esc(brand.businessName)}</title><meta name="robots" content="noindex,nofollow">
<style>:root{--a:${accent};--ink:#1b1f24;--dim:#5b6470;--line:#e3e7ec}*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:var(--ink);font:14.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
header{background:var(--a);color:#fff;padding:18px 20px}header .in,main{max-width:900px;margin:0 auto}header .b{font-weight:600;opacity:.9}h1{margin:6px 0 0;font-size:24px}header p{margin:4px 0 0;opacity:.9}
.stats{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}.stat{background:rgba(255,255,255,.14);border-radius:10px;padding:8px 12px}.stat b{display:block;font-size:17px}.stat span{font-size:12px;opacity:.85}
main{padding:14px 16px 30px}.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin:12px 0}h2{font-size:16px;margin:0 0 8px}
table{width:100%;border-collapse:collapse;font-size:13.5px}td,th{padding:6px 4px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{font-size:11.5px;text-transform:uppercase;color:var(--dim)}
.dim{color:var(--dim);font-size:13px}.rec{border-left:4px solid var(--a)}ul{margin:0;padding-left:18px}
footer{max-width:900px;margin:0 auto;padding:0 16px 30px;font-size:12.5px;color:var(--dim)}@media print{body{background:#fff}header{-webkit-print-color-adjust:exact;print-color-adjust:exact}.card{break-inside:avoid}}</style></head>
<body><header><div class="in"><div class="b">${esc(brand.businessName)}</div><h1>${esc(s.title)}</h1>
<p>${esc(sayDate(s.from))} to ${esc(sayDate(s.to))}${s.owner ? ` · prepared for ${esc(s.owner)}` : ""}</p>${s.taken ? `<p><b>The space is ${esc(s.taken)}.</b></p>` : ""}
<div class="stats"><div class="stat"><b>${s.enquiries.length}</b><span>enquir${s.enquiries.length === 1 ? "y" : "ies"}</span></div><div class="stat"><b>${s.held}</b><span>showing${s.held === 1 ? "" : "s"} held</span></div><div class="stat"><b>${s.onTable}</b><span>offer${s.onTable === 1 ? "" : "s"} on the table</span></div><div class="stat"><b>${s.asking ? esc(s.asking) : "not set"}</b><span>asking ${word}</span></div></div></div></header>
<main>
${s.note ? `<section class="card rec"><h2>Our recommendation</h2><p>${esc(s.note)}</p></section>` : ""}
<section class="card"><h2>Enquiries</h2>${s.enquiries.length ? `<table><tr><th>Date</th><th>Who</th><th>How they heard</th><th>What they need</th><th>Where it stands</th></tr>${s.enquiries.map((e) => `<tr><td>${esc(sayDate(e.on))}</td><td>${esc(e.who)}</td><td>${esc(e.source ?? "")}</td><td>${esc(e.need ?? "")}</td><td>${esc(e.stage)}</td></tr>`).join("")}</table>` : none(s.untied ? `${s.untied.charAt(0).toUpperCase()}${s.untied.slice(1)}, so none can be tied to this listing.` : "None in this period.")}
<p class="dim">${s.live} still live on it as of ${esc(sayDate(s.to))}.</p></section>
<section class="card"><h2>Showings</h2>${s.showings.length ? `<table><tr><th>When</th><th>Who</th><th>Outcome</th><th>Feedback</th></tr>${s.showings.map((x) => `<tr><td>${esc(x.dayUnknown ? "Day not known" : x.day ? sayDate(x.day) : time(x.at))}</td><td>${esc(x.who)}${x.attending ? `<div class="dim">Attending ${esc(x.attending)}</div>` : ""}</td><td>${esc(/* parse-only: our own status key shown as words */ x.status.replace(/_/g, " "))}</td><td>${esc(x.feedback ?? "")}</td></tr>`).join("")}</table>` : none("None in this period.")}</section>
<section class="card"><h2>Companies with a deal on it</h2>${s.offers.length ? `<table><tr><th>Company</th><th>Where it stands</th><th>The terms as they stand</th><th>Before that</th></tr>${s.offers.map((o) => `<tr><td>${esc(o.company)}</td><td>${esc(stageWord(o.stage, s.dealKind))}</td><td>${o.standing ? `${esc(o.standing.terms)}<div class="dim">${moved(o.standing, "we")}, ${esc(sayDate(o.standing.on))}</div>` : "no offer yet"}${(o.discussed ?? []).map((d) => `<div class="dim">Discussed, not an offer (${esc(sayDate(d.on))}): ${esc(d.said)}</div>`).join("")}</td><td>${o.before ? `${esc(o.before.terms)}<div class="dim">${moved(o.before, "we")}, ${esc(sayDate(o.before.on))}</div>` : ""}</td></tr>`).join("")}</table>` : none("No company has a deal on it.")}</section>
${s.changes.length ? `<section class="card"><h2>What changed</h2><ul>${s.changes.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></section>` : ""}
</main>
<footer><p>Prepared by <b>${esc(brand.businessName)}</b>${contact ? ` · ${contact}` : ""}</p><p>Every line is from ${namePossessive(esc(brand.businessName))} own records for this listing. Each company's terms are the terms as they stand on its deal: a term nobody changed carries from the round before.</p></footer>
</body></html>`;
}

export type Period = { from: string } | { why: string };

/**
 * The first day of the period, as Claude passes it (the owner, 10-05: no pattern code reads his words):
 * `since` the day itself, YYYY-MM-DD ("this month" is its first day), or `days` a whole number of days
 * back ending today, else the last thirty days. Code checks only the shape and that the day is behind
 * us. Pure.
 */
export function periodStart(since: string, days: unknown, today: string): Period {
  const back = (n: number) => new Date(new Date(`${today}T12:00:00Z`).getTime() - (n - 1) * 86_400_000).toISOString().slice(0, 10);
  if (since) {
    const from = isoDay(since);
    // Said to him plainly; how the start came and the form of a date are for Claude alone (notKept.ts, the desk 10-10).
    if (!from || from > today) return { why: `No report was made: the day it starts from could not be kept.\n\n${resultLine({ notKept: { field: "since", came: since, takes: "YYYY-MM-DD", ...(from ? { after: "today" } : {}) } }, [{ job: "listing_report" }])}` };
    return { from };
  }
  if (days == null || days === "") return { from: back(DEFAULT_DAYS) };
  const n = typeof days === "number" ? days : Number(String(days).trim());
  return Number.isInteger(n) && n >= 1 && n <= MAX_DAYS ? { from: back(n) } : { why: `days must be a whole number from 1 to ${MAX_DAYS}. No report was made.` };
}

/** The vacancies one listing's report counts, and the enquiries on its building it cannot place. Pure. */
export function vacanciesFor<T extends { unit: string; propertyLabel?: string }>(suite: string, onBuilding: T[], otherSuites: Set<string>): { mine: T[]; unplaced: T[] } {
  // A vacancy's own unit, keyed as every unit is (units.ts); no label is read for a suite (g12). `suite` is the listing's suite column, keyed the same way.
  const key = (l: T) => unitKey(l.unit);
  // The suite's own vacancies. A vacancy that names no suite belongs to no suite's report: it is said, not dropped in silence.
  if (suite) return { mine: onBuilding.filter((l) => key(l) === suite), unplaced: onBuilding.filter((l) => !key(l)) };
  // A listing with no suite stands for the building, less the suites that have a listing of their own.
  return { mine: onBuilding.filter((l) => !otherSuites.has(key(l))), unplaced: [] };
}

/** listing_report: one listing's activity over a period, as a private page and in the reply. */
export async function execListingReport(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  const ref = typeof args.deal === "string" ? args.deal.trim() : "";
  const found = await dealOfCall(biz.id, ref || undefined, undefined, args.dealId as never, "read");
  if ("ask" in found) return found.ask;
  const deal = await getDeal(biz.id, found.dealId);
  if (!deal) return "I could not find that deal on the record. Nothing was made.";
  // parse-only: stage key shown as words / whitespace
  if (!isListing(deal.kind)) return `**${deal.title}** is a ${deal.kind.replace(/_/g, " ")} deal. An activity report is for a listing, where you act for the landlord or the seller. Nothing was made.`;

  const full = (await getBusinessById(biz.id)) as { timezone?: string | null } | null;
  const tz = safeZone(biz.timezone ?? full?.timezone);
  const today = dayIn(Date.now(), tz);
  const sinceRaw = typeof args.since === "string" ? args.since.trim() : "";
  const period = periodStart(sinceRaw, args.days, today);
  if ("why" in period) return period.why;
  const from = period.from;
  const both = !!sinceRaw && String(args.days ?? "").trim() !== "";
  // parse-only: stage key shown as words / whitespace
  const noteRaw = typeof args.note === "string" ? args.note.replace(/\s+/g, " ").trim() : "";
  const newNote = noteRaw;

  // A DEAL'S TERMS ARE THAT DEAL'S ROUNDS ONLY (the test lane, 10-15): the listing's asking is never a company's terms.
  const rows = await offersOn(biz.id, deal, { ownRoundsOnly: true });
  const listing = listingName(rows.map((r) => r.deal)) || deal.title;
  const suite = unitKey(deal.suite);
  const onBuilding = deal.propertyId ? (await leasings(biz.id)).filter((l) => l.propertyId === deal.propertyId) : [];
  const onListing = new Set(rows.map((r) => r.deal.id));
  const otherSuites = new Set(deal.propertyId
    ? ((await dealsOnProperty(biz.id, deal.propertyId)) as Array<{ id: number; kind: string; title: string; suite: string | null }>)
      .filter((d) => d.kind === deal.kind && !onListing.has(d.id)).map((d) => unitKey(d.suite)).filter(Boolean)
    : []);
  // Enquiries and showings are kept on the building's vacancy records. On a building that is also
  // listed for lease they are the lease's, never interest in the sale (the read, 10-01). On a building
  // listed for sale only they are the sale's (break 67, 10-05: a sale listing could never show any).
  const sale = deal.kind === "listing_sale";
  const leaseListed = sale && !!deal.propertyId && ((await dealsOnProperty(biz.id, deal.propertyId)) as Array<{ kind: string }>).some((d) => d.kind === "listing_lease");
  const { mine: vacancies, unplaced } = leaseListed ? { mine: [], unplaced: [] } : vacanciesFor(suite, onBuilding, otherSuites);
  const untied = !deal.propertyId ? "this listing has no building on file" : leaseListed ? "the enquiries and showings on this building are kept on its lease listing" : "";
  // What each company asked or talked over that is not an offer (exchange.ts). A read that fails is said, never "none".
  const talks = await (await import("./exchangeRules")).discussionsByDeal(biz.id).catch((e: unknown) => { console.error(`[listing_report] biz=${biz.id}: the discussions could not be read: ${(e as Error)?.message}`); return null; });
  const days: DealDay[] = [];
  for (const r of rows) {
    const d = (await getDeal(biz.id, r.deal.id)) as { openedAt?: Date | null; closedAt?: Date | null } | null;
    // The company's own first round: the listing's asking, written when it was taken on, is ours.
    const first = (await listVersions(biz.id, r.deal.id)).find((v) => !isCarriedRow(v as { note?: string | null }) && (v as { authoredBy?: string }).authoredBy === "them") as { createdAt?: Date | string } | undefined;
    days.push({ id: r.deal.id, title: r.deal.title, kind: r.deal.kind, stage: r.deal.stage, outcome: r.deal.outcome, archivedAt: r.deal.archivedAt, deletedAt: r.deal.deletedAt, openedAt: d?.openedAt ?? null, closedAt: d?.closedAt ?? null, company: r.deal.other.map((o) => o.name).join(" and "), firstRoundAt: first?.createdAt ?? null,
      showings: showingsOf((d as { stageTrack?: unknown } | null)?.stageTrack), ...(talks?.get(r.deal.id) ? { discussed: talks.get(r.deal.id) } : {}) });
  }
  const owner = (rows.find((r) => dealOpen(r.deal) && r.deal.ours.length) ?? rows.find((r) => r.deal.ours.length))?.deal.ours.map((o) => o.name).join(" and ") ?? null;
  const listingKey = listingKeyOf(deal);
  // Every report of this listing: by its key, or filed on one of its deals (a deal renamed out of its suite changes the key; the report is still this listing's).
  const ids = new Set(rows.map((r) => r.deal.id));
  const reportRows = (await getDeliverablesByBusinessId(biz.id)).filter((d) => d.kind === "listing_report");
  // Each report's listing key and the recommendation it printed, from its own typed row (documentValues.ts).
  const reportValues = await readDocumentValues(biz.id, reportRows.map((d) => d.id), ["detail"]);
  const reports = reportRows
    .filter((d) => reportValues.get(d.id)?.detail?.listingKey === listingKey || (d.dealId != null && ids.has(d.dealId)))
    .sort((a, b) => b.id - a.id);
  const privates = reports.filter((d) => d.status === "needs_owner" && !!d.slug);
  const earlier = privates[0];
  // HIS RECOMMENDATION CARRIES TO THE NEW VERSION (the realtor's #3755, 10-15: made again, the words he had put in the
  // recommendation spot were gone). The newest version's, as stored, unless this call passes a new one.
  const latest = reports.find((d) => d.status !== "withdrawn" && d.status !== "failed");
  const stored = latest ? reportValues.get(latest.id)?.detail?.note : undefined;
  const keptNote = !newNote && typeof stored === "string" ? stored : "";
  const note = newNote || keptNote;
  const s = computeListingReport({ listing, dealKind: deal.kind, owner, asking: currentListingAsking(rows.map((r) => r.deal))?.words ?? null, vacancies, offers: rows, deals: days, from, to: today, tz, ...(note ? { note } : {}), ...(untied ? { untied } : {}) });

  // IT IS FILED ON THE LISTING, not on whichever company's deal he named: the listing's first
  // deal, with the listing's own key. Made from the second company's deal it could not be
  // found from the listing's own, and read as that company's document (the read, 10-01).
  const filedOn = rows[0]?.deal.id ?? deal.id;
  const sections = { ...s, confidentiality: { needsOwner: true, said: LISTING_REPORT_HELD } };
  // A listing marked off-market keeps the gate on its report: the flag was dropped when the report was made again, and a new one was never flagged.
  const offMarket = dealIsOffMarket(deal) || rows.some((r) => dealIsOffMarket(r.deal)) || earlier?.offMarket === true;
  // Filed on the listing's deal (its dealId column), its key, its days and the recommendation it prints (typed, step 6).
  const columns = { dealId: filedOn, ...(offMarket ? { offMarket: true } : {}), heldForOwner: true, heldSaid: LISTING_REPORT_HELD };
  const values = { detail: { listingKey, periodFrom: from, periodTo: today, note: (s as { note?: string | null }).note ?? null } };
  // MADE AGAIN, IT IS A NEW VERSION, NEVER WRITTEN OVER (the realtor's #3755, 10-15: the private report was replaced in
  // place and what he had on it was gone). Each private report of this listing is kept as its own record, marked
  // replaced by this one (records.ts supersede through change_record, as letters and flyers are), and still opens to
  // him alone at its own link. A published one stays as it is, live at its own link.
  const slug = documentSlug("listing_report", listing);
  const id = await fileDocument({ businessId: biz.id, kind: "listing_report", title: s.title, status: "needs_owner", ...columns, sections, slug }, values)
    .then((row) => (row as { id?: number } | undefined)?.id ?? null)
    .catch((e) => { console.error(`[listing_report] biz=${biz.id}: the page was not saved: ${(e as Error)?.message}`); return null; });
  const replaced: number[] = [];
  const notReplaced: number[] = [];
  const unchecked: number[] = [];
  if (id != null && privates.length) {
    const { execChangeRecord } = await import("../../records/change");
    const REAL_ESTATE_KINDS = (await import("../../records/registry")).kindsFor((await import("./index")).REAL_ESTATE_MODULE);
    for (const d of privates) {
      await execChangeRecord(biz.id, { kind: "document", targetId: d.id, op: "supersede", patch: { by: id }, reason: `the activity report was made again as #${id}` }, "the activity report made again", REAL_ESTATE_KINDS)
        .catch((e) => { console.error(`[listing_report] biz=${biz.id} #${d.id}: not marked replaced: ${(e as Error)?.message}`); return null; });
      const all = await getDeliverablesByBusinessId(biz.id)
        .catch((e) => { console.error(`[listing_report] biz=${biz.id}: the reports could not be read back: ${(e as Error)?.message}`); return null; });
      if (all === null) { unchecked.push(d.id); continue; }
      const now = (all as Array<{ id: number; status: string }>).find((x) => x.id === d.id);
      (now?.status === "superseded" ? replaced : notReplaced).push(d.id);
    }
  }
  // Its card, so he can open it from the chat (the harness, flow 2, 10-12).
  if (id != null) (await import("./filedPaper")).addPrivatePageCard({ kind: "listing_report", title: s.title, slug, about: listing, dealId: filedOn });
  const ownerWord = LISTING_ROLES[deal.kind]?.ours ?? "owner";
  const lost = unplaced.flatMap((l) => l.prospects).filter((p) => !madeBySigning(p) && p.addedOn >= from && p.addedOn <= today);
  return [
    ...sayReport(s, tz),
    ...(lost.length ? [`${lost.length === 1 ? "One enquiry" : `${lost.length} enquiries`} on this building in the period ${lost.length === 1 ? "names" : "name"} no suite (${lost.map((p) => (p.company ? `${p.name} of ${p.company}` : p.name)).join("; ")}) and ${lost.length === 1 ? "is" : "are"} not in this report: say which suite ${lost.length === 1 ? "it was" : "they were"} for.`] : []),
    ...(replaced.length ? [`This is a new version; the earlier ${replaced.length === 1 ? "one" : "ones"} (${replaced.map((n) => `#${n}`).join(", ")}) ${replaced.length === 1 ? "is" : "are"} kept, marked replaced, and still open to you at ${replaced.length === 1 ? "its" : "their"} own link.`] : []),
    ...(notReplaced.length ? [`The earlier private ${notReplaced.length === 1 ? "report" : "reports"} (${notReplaced.map((n) => `#${n}`).join(", ")}) could not be marked replaced just now; ${notReplaced.length === 1 ? "it is" : "they are"} still on file as ${notReplaced.length === 1 ? "it was" : "they were"}.`] : []),
    ...(unchecked.length ? [`Whether the earlier private ${unchecked.length === 1 ? "report" : "reports"} (${unchecked.map((n) => `#${n}`).join(", ")}) ${unchecked.length === 1 ? "was" : "were"} marked replaced could not be read just now.`] : []),
    ...(keptNote && id != null ? ["Your recommendation from the earlier version is carried onto this one, as you wrote it."] : []),
    ...(both ? [`The period starts on the date you said (${sayDate(from)}); the number of days was not used.`] : []),
    ...(talks === null ? ["What the companies discussed that is not an offer could not be read just now, so none is on it; ask again in a moment."] : []),
    id != null
      // parse-only: stage key shown as words / whitespace
      ? `It is a page, #${id}, private until you publish it: ${ENV.appUrl.replace(/\/+$/, "")}/d/${slug}. Nothing has been sent.\n\n${resultLine({ page: { documentId: id } }, [{ job: "change_a_record", kind: "document", ids: { targetId: id }, args: { op: "release" } }])}`
      : "I could not save it as a page just now; the figures above are from the records. Ask again in a moment for the page.",
  ].join("\n");
}

/**
 * Whether a held email of an activity report may still go, read at the moment it is sent
 * (heldSend.ts through listingOffers.stillStands): null when it may, else why not. The report is
 * still published; the deal it is filed on is still a listing in the book; the person it is
 * addressed to is still the landlord or seller on that listing, is not a company on any of its
 * deals, and is still at that address. Five emails held for a landlord who was then replaced
 * all went to the old one (the third read, 10-01).
 */
export async function reportEmailStands(businessId: number, draft: Pick<HeldDraft, "rests" | "recipients" | "to">): Promise<string | null> {
  const [, docId, contactId] = (draft.rests?.stamp ?? "").split(":").map(Number);
  const doc = ((await getDeliverablesByBusinessId(businessId)) as Array<{ id: number; kind: string; status: string }>).find((d) => d.id === docId);
  if (!doc || doc.kind !== "listing_report" || doc.status !== "ready") return "the activity report is no longer published, so it was not sent";
  const deal = (await listDeals(businessId)).find((d) => d.id === draft.rests?.dealId);
  const roles = deal ? LISTING_ROLES[deal.kind] : undefined;
  if (!deal || !roles) return "the deal the report is filed on is no longer a listing in the book, so it was not sent";
  const onListing = await dealsOnListing(businessId, deal.kind, [deal.propertyId], deal.suite, deal.id);
  const companies = new Set(onListing.flatMap((d) => d.other.map((o) => o.contactId)));
  const party = ((await partiesWithNames(businessId, deal.id)) as Array<{ contactId: number; role: string; email: string | null }>).find((p) => p.contactId === contactId && p.role === roles.ours);
  if (!party || companies.has(contactId)) return `the person it is addressed to is no longer the ${roles.ours} on this listing, so it was not sent. Ask for it again and it goes to the ${roles.ours} on file now`;
  if ((party.email ?? "").trim().toLowerCase() !== (draft.to ?? "").trim().toLowerCase()) return `the ${namePossessive(roles.ours)} address on file has changed since this was written, so it was not sent to the old one. Ask for it again`;
  return null;
}
