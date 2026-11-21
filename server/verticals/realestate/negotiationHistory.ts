/**
 * THE NEGOTIATION HISTORY OF ONE DEAL, AS ONE DOCUMENT (New feature 81).
 *
 * The realtor wrote up one real lease negotiation by hand, start to accepted proposal, and that
 * write-up is the output he wants for any deal: (1) each issue, each side's opening position, how
 * it moved and where it stands; (2) a dated timeline of every exchange and what it changed; (3)
 * each version of the letter and what changed between them; (4) where it ended: who has
 * accepted, who has signed, what is being drafted; (5) what to carry into the lease.
 *
 * Every line is from the deal's records: its rounds, the letters drafted on it, the files under
 * its building, its closing. No model call. The one part Claude adds is (5), items it read in the
 * deal's notes or in his sentence; each is kept as Claude passed it.
 *
 * A page on his brand, PRIVATE until he publishes it, the way the activity report is. Nothing is
 * sent by making it.
 */
import { esc } from "./clientPage";
import { namePossessive } from "../../../shared/possessive";
type Side = "us" | "them";

type HistoryMove = { on: string; by: Side; to: string | null; dropped?: boolean };
type HistoryIssue = {
  field: string; label: string;
  /** Each side's first figure for it, and the day. Absent when that side never named one. */
  opening: Partial<Record<Side, { value: string; on: string }>>;
  /** The side whose round named it first (Flow 2 bridge, 10-06). Absent on a history saved before it was kept. */
  first?: Side;
  moves: HistoryMove[];
  /** Where it stands: agreed, on the table from one side, or dropped. */
  stands: { state: "agreed" | "on_table" | "dropped" | "declined"; value: string | null; by?: Side };
  /**
   * A side whose own round stated the term at the figure already on the table, never moving it (the test lane's night
   * questions on stable-38, 10-12, #39: "they named none" of a side whose round said 60 months too). Not an opening and
   * not a move (the same figure said again never is); said as kept.
   */
  kept?: Partial<Record<Side, { value: string; on: string }>>;
  /** The side that last stated it in a round of its own, moving it or keeping it. */
  lastBy?: Side;
};
/** internal: between him and his own client (Improvement 91); only his own held copy shows it. */
type HistoryEvent = { on: string; at: number; line: string; internal?: true };
type HistoryLetter = { on: string; title: string; changed: string[]; blanks: number; first: boolean };
type HistoryEnd = {
  stage: string;
  agreed: { on: string; terms: string } | null;
  onTable: { on: string; by: Side; terms: string } | null;
  signed: string | null;
  drafting: string[];
};
export type CarryItem = { item: string; from: "records" | "notes" | "said"; /** A line about the list, not an item to carry (nothing agreed yet). */ notice?: true };
export type NegotiationHistorySections = {
  title: string; deal: string; dealKind: string; address: string | null;
  /** How each side is called on the page: "your side (Made Up Robotics, the tenant)". */
  us: string; them: string;
  rounds: number;
  issues: HistoryIssue[];
  timeline: HistoryEvent[];
  letters: HistoryLetter[];
  end: HistoryEnd;
  carry: CarryItem[];
  madeOn: string;
  confidentiality?: { needsOwner: boolean; said: string };
  /**
   * A LISTING'S PAGE (Flow 2, 10-06): asked for the listing's own deal, one page covers every
   * company with a deal on the listing, each company's history in its own part. Absent on one
   * deal's page.
   */
  companies?: CompanyHistory[];
};
/** One company's part of its listing's page: that company's deal, written up as its own page would be. */
type CompanyHistory = Omit<NegotiationHistorySections, "confidentiality" | "companies"> & { dealId: number; company: string };

const sayDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const sideWord = (by: Side, s: { us: string; them: string }) => (by === "us" ? s.us : s.them);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The history as a page others can open: the internal lines left out (Improvement 91, desk 10-04).
 * Anything published can reach the other side, so only his own held copy keeps them. Pure.
 */
export function forOthers<T extends { timeline: HistoryEvent[]; companies?: Array<{ timeline: HistoryEvent[] }> }>(s: T): T {
  // The line's own opening as well as the flag: a history saved after 91 merged and before the flag
  // existed carries the line without it. A format we wrote, not a reading of his words.
  // parse-only: our own internal line
  const open = (t: HistoryEvent[] | undefined) => (t ?? []).filter((e) => !e.internal && !e.line.startsWith("Internal, between you and your client"));
  return { ...s, timeline: open(s.timeline), ...(s.companies ? { companies: s.companies.map((c) => ({ ...c, timeline: open(c.timeline) })) } : {}) };
}

export function renderNegotiationHistory(s: NegotiationHistorySections, brand: { businessName: string; accent?: string | null; phone?: string | null; email?: string | null }): string {
  // parse-only: typed kinds / stage key shown as words / whitespace
  const accent = typeof brand.accent === "string" && /^#[0-9a-f]{3,8}$/i.test(brand.accent) ? brand.accent : "#1f4e79";
  const contact = [brand.phone, brand.email].filter(Boolean).map((x) => esc(x)).join(" · ");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.title)} | ${esc(brand.businessName)}</title><meta name="robots" content="noindex,nofollow">
<style>:root{--a:${accent};--ink:#1b1f24;--dim:#5b6470;--line:#e3e7ec}*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:var(--ink);font:14.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
header{background:var(--a);color:#fff;padding:18px 20px}header .in,main{max-width:960px;margin:0 auto}header .b{font-weight:600;opacity:.9}h1{margin:6px 0 0;font-size:24px}header p{margin:4px 0 0;opacity:.9}
main{padding:14px 16px 30px}.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin:12px 0;overflow-x:auto}h2{font-size:16px;margin:0 0 8px}
table{width:100%;border-collapse:collapse;font-size:13.5px}td,th{padding:6px 4px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{font-size:11.5px;text-transform:uppercase;color:var(--dim)}
ol,ul{margin:0;padding-left:18px}.dim{color:var(--dim);font-size:12.5px}.end{border-left:4px solid var(--a)}
footer{max-width:960px;margin:0 auto;padding:0 16px 30px;font-size:12.5px;color:var(--dim)}h2.co{font-size:19px;margin:22px 2px 0}@media print{body{background:#fff}header{-webkit-print-color-adjust:exact;print-color-adjust:exact}.card{break-inside:avoid}}</style></head>
<body><header><div class="in"><div class="b">${esc(brand.businessName)}</div><h1>${esc(s.title)}</h1>
<p>${s.address ? `${esc(s.address)} · ` : ""}${s.rounds} round${s.rounds === 1 ? "" : "s"} · made ${esc(sayDay(s.madeOn))}</p><p>${esc(cap(s.us))} and ${esc(s.them)}</p></div></header>
<main>
${s.companies?.length ? `${s.carry.length ? `<section class="card"><h2>To carry into the lease, for the listing</h2><ul>${s.carry.map((c) => `<li>${esc(c.item)}</li>`).join("")}</ul></section>` : ""}${s.companies.map((c) => `<h2 class="co">${esc(c.company)}</h2>${cardsOf(c)}`).join("")}` : cardsOf(s)}
</main>
<footer><p>Prepared by <b>${esc(brand.businessName)}</b>${contact ? ` · ${contact}` : ""}</p><p>Every line is from ${namePossessive(esc(brand.businessName))} own records of this ${s.companies?.length ? "listing's deals" : "deal"}: its rounds of terms, the letters drafted on it, the files under its building and its closing. A term nobody changed carries from the round before.</p></footer>
</body></html>`;
}

/** One deal's cards: where it ended, term by term, the timeline, the letters, what carries. Pure. */
function cardsOf(s: Omit<NegotiationHistorySections, "confidentiality" | "companies">): string {
  const names = { us: s.us, them: s.them };
  const none = (t: string) => `<p class="dim">${esc(t)}</p>`;
  const stands = (i: HistoryIssue) => i.stands.state === "agreed" ? `<b>Agreed:</b> ${esc(i.stands.value)}` : i.stands.state === "dropped" ? "Dropped" : i.stands.state === "declined" ? `<b>Declined:</b> ${esc(i.stands.value)}` : `${esc(i.stands.value)}<div class="dim">on the table${i.stands.by ? `, from ${esc(sideWord(i.stands.by, names))}` : ""}</div>`;
  // A SIDE THAT KEPT THE FIGURE ON THE TABLE IS NOT "NONE NAMED" (the test lane's night run, 10-13, T2 8: the page said
  // their term was none named while their round 2 carried 60 months and the chat said "they kept 60 months").
  const opening = (o?: { value: string; on: string }, kept?: { value: string; on: string }) => (o ? `${esc(o.value)}<div class="dim">${esc(sayDay(o.on))}</div>`
    : kept ? `${esc(kept.value)}<div class="dim">kept, ${esc(sayDay(kept.on))}</div>` : `<span class="dim">none named</span>`);
  const moves = (i: HistoryIssue) => i.moves.length ? `<ol>${i.moves.map((m) => `<li>${esc(sayDay(m.on))}, ${esc(sideWord(m.by, names))}: ${m.dropped ? "dropped it" : esc(m.to)}</li>`).join("")}</ol>` : "";
  return `<section class="card end"><h2>Where it ended</h2><ul>
<li>${s.end.agreed ? `Agreed (entered here ${esc(sayDay(s.end.agreed.on))}): ${esc(s.end.agreed.terms)}` : s.end.stage === "lost" ? "Nothing was agreed; the deal is marked lost." : "Nothing is recorded as agreed yet."}</li>
${s.end.onTable ? `<li>On the table since ${esc(sayDay(s.end.onTable.on))}, from ${esc(sideWord(s.end.onTable.by, names))}: ${esc(s.end.onTable.terms)}</li>` : ""}
<li>${esc(/* rule4-ok: the words said in place of a name not on file, never stored as a value */ s.end.signed ?? "No signing is recorded.")}</li>${s.end.drafting.map((d) => `<li>${esc(d)}</li>`).join("")}
<li>Stage: ${esc(s.end.stage)}.</li></ul></section>
<section class="card"><h2>Term by term</h2>${s.issues.length ? `<table><tr><th>Term</th><th>${esc(cap(s.us))} opened</th><th>${esc(cap(s.them))} opened</th><th>How it moved</th><th>Where it stands</th></tr>${s.issues.map((i) => `<tr><td><b>${esc(i.label)}</b></td><td>${opening(i.opening.us, i.kept?.us)}</td><td>${opening(i.opening.them, i.kept?.them)}</td><td>${moves(i)}</td><td>${stands(i)}</td></tr>`).join("")}</table>` : none("No terms are recorded on this deal.")}</section>
<section class="card"><h2>Timeline</h2>${s.timeline.length ? `<table><tr><th>Date</th><th>What happened</th></tr>${s.timeline.map((e) => `<tr><td>${esc(sayDay(e.on))}</td><td>${esc(e.line)}</td></tr>`).join("")}</table>` : none("Nothing is recorded yet.")}</section>
<section class="card"><h2>Each version of the letter</h2>${s.letters.length ? `<table><tr><th>Date</th><th>Letter</th><th>What changed from the one before</th></tr>${s.letters.map((l) => `<tr><td>${esc(sayDay(l.on))}</td><td>${esc(l.title)}${l.blanks ? `<div class="dim">${l.blanks} blank${l.blanks === 1 ? "" : "s"}</div>` : ""}</td><td>${l.first ? `<span class="dim">The first one.</span>` : l.changed.length ? `<ul>${l.changed.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : `<span class="dim">The same as the one before.</span>`}</td></tr>`).join("")}</table>` : none("No letter has been drafted on this deal.")}</section>
<section class="card"><h2>To carry into the lease</h2>${s.carry.length ? `<ul>${s.carry.map((c) => `<li>${esc(c.item)}${c.from === "records" ? "" : `<span class="dim"> (${c.from === "notes" ? "from the deal's notes" : "from what you said"})</span>`}</li>`).join("")}</ul>` : none("Nothing is marked to carry into the lease.")}</section>`;
}
