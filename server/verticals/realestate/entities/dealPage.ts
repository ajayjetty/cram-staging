/**
 * A DEAL'S NEGOTIATION WRITTEN UP AS A PAGE, PRIVATE UNTIL HE PUBLISHES IT (deals rebuilt on the descriptions, 10-18; the old
 * negotiation_history's page, written fresh for the deal's op history_page). Every line is from the deal's typed records:
 * its rounds, the letters drafted on it, its closing's steps, what passed between him and his client (marked internal, left
 * out of any copy others open), and its close. The one part Claude adds is what to carry into the lease, kept as passed.
 * On a listing's own deal, one page covers every company with a deal on the listing, each in its own part. Nothing is sent
 * by making it; made again while private, it is the same page at the same link. The page is drawn by negotiationHistory.ts
 * (renderNegotiationHistory) from the sections kept on the document.
 */
import { optionalRead } from "../../../notRead";
import { resultLine } from "../../../sendResult";
import { isLostStage } from "../../../../shared/dealStage";
import { stageLabel } from "../../../../shared/dealStage";
import { isEndedStage, isWonStage } from "../../../../shared/dealStage";
import { z } from "zod";
import { and, asc, eq, inArray } from "drizzle-orm";
import { deliverables } from "../../../../drizzle/schema";
import { getDeliverablesByBusinessId } from "../../../db";
import { fileDocument, readDocumentValues, rewriteDocument } from "../documentValues";
import { ENV } from "../../../_core/env";
import type { Applied, ApplyCtx, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite, type EntityStore } from "../../../entities/store";
import type { Projection } from "../../../entities/defineEntity";
import type { CarryItem, NegotiationHistorySections } from "../negotiationHistory";
import { carryOf } from "../carryList";
import { documentSlug } from "../docSlug";
import { addPrivatePageCard } from "../filedPaper";
import { TERMS_ROUND, TERM_KEYS, TERM_LABELS, LEASE_TERMS, PURCHASE_TERMS, type TermKey } from "./termsRound";
import { CLIENT_ROLE, LISTING_ROLES, PURCHASE_KINDS, type DealKind } from "./vocabularies";
import { termSaid, standing } from "./dealViews";
import {
  buildingOf, closingsOf, db, dealRec, dealRow, dealsOnListing, isListingKind, listingOwnDeal, partiesOf, roundsOf, said, zoneFor, type DealRec,
} from "./dealWrites";

const HISTORY_KIND = "negotiation_history";
const HISTORY_HELD = "A negotiation history is shown to you before anyone else can open it.";
type Side = "us" | "them";
type Sections = Omit<NegotiationHistorySections, "confidentiality">;
type Issue = Sections["issues"][number];

export const HISTORY_PAGE_FORM = {
  carry: z.array(z.string().trim().min(1)).optional().describe("What to carry into the lease that the records cannot show (a term left unclear, a typo both sides know of), each as he said it or as the deal's notes say it."),
};

const dayIn = (at: Date | string, tz: string) => new Date(at).toLocaleDateString("en-CA", { timeZone: tz });
const sayDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const termOrder = (kind: string): readonly TermKey[] => ((PURCHASE_KINDS as readonly string[]).indexOf(kind) >= 0 ? PURCHASE_TERMS : LEASE_TERMS);
const fieldsOf = (r: Projection) => rowOfProjection(TERMS_ROUND, r).fields;
const termsLine = (kind: string, f: Record<string, unknown>) => termOrder(kind).map((k) => ({ k, v: termSaid(f, k) })).filter((x) => x.v).map((x) => `${TERM_LABELS[x.k]} ${x.v}`).join(", ");

/** The deal's side and the other side as the page names them, by who is on it. */
async function sidesOf(businessId: number, d: DealRec): Promise<{ us: string; them: string }> {
  const people = await partiesOf(businessId, [d.id]);
  const client = CLIENT_ROLE[d.kind as DealKind];
  const other = isListingKind(d.kind) ? LISTING_ROLES[d.kind].other : null;
  const ours = people.filter((p) => p.role === client && p.name).map((p) => p.name!);
  const theirs = people.filter((p) => p.role !== client && (other ? p.role === other : ["landlord", "seller", "tenant", "buyer"].indexOf(p.role) >= 0) && p.name).map((p) => p.name!);
  return { us: `your side${ours.length ? ` (${ours.join(" and ")})` : ""}`, them: theirs.length ? `the other side (${theirs.join(" and ")})` : "the other side" };
}

/** One deal's history, from its records. Null when it has no round. A failed read throws. */
async function historyOfDeal(businessId: number, d: DealRec, tz: string, today: string, extra: CarryItem[]): Promise<Sections | null> {
  const rounds = await roundsOf(businessId, d.id);
  if (!rounds.length) return null;
  const building = await buildingOf(businessId, d.propertyId);
  const names = await sidesOf(businessId, d);
  const sideWord = (by: Side) => (by === "us" ? names.us : names.them);
  const issues = new Map<string, Issue>();
  const issue = (k: TermKey): Issue => {
    let it = issues.get(k);
    if (!it) { it = { field: k, label: TERM_LABELS[k], opening: {}, moves: [], stands: { state: "on_table", value: null } }; issues.set(k, it); }
    return it;
  };
  const events: Sections["timeline"] = [];
  let before: Record<string, unknown> = {};
  let real = 0;
  for (const r of rounds) {
    const f = fieldsOf(r);
    const on = dayIn(r.bookkeeping.createdAt as string, tz);
    const at = new Date(r.bookkeeping.createdAt as string).getTime();
    const by: Side = r.facts.authoredBy === "them" ? "them" : "us";
    const moved: string[] = [];
    for (const k of TERM_KEYS) {
      const was = termSaid(before, k), now = termSaid(f, k);
      if (was === now) {
        if (now != null) { const it = issue(k); if (!it.opening[by] && !it.kept?.[by]) it.kept = { ...it.kept, [by]: { value: now, on } }; it.lastBy = by; }
        continue;
      }
      const it = issue(k);
      if (now != null && !it.opening[by]) { it.opening[by] = { value: now, on }; it.first ??= by; }
      it.moves.push({ on, by, to: now, ...(now == null ? { dropped: true } : {}) });
      it.lastBy = by;
      moved.push(now == null ? `${TERM_LABELS[k]} dropped` : was == null ? `${TERM_LABELS[k]} ${now}` : `${TERM_LABELS[k]} ${was} to ${now}`);
    }
    before = f;
    if (r.facts.status === "amendment") { events.push({ on, at, line: `Added to the agreed terms: ${moved.join("; ") || "no change"}.` }); continue; }
    if (!(r.facts.status === "accepted" && !moved.length)) real++;
    const what = `${cap(sideWord(by))} ${r.facts.status === "accepted" ? "accepted" : "put forward"}${moved.length ? `: ${moved.join("; ")}` : " the same terms again"}`;
    events.push({ on, at, line: `${what}.${r.facts.status === "declined" ? " Declined: another company signed." : ""}${typeof r.facts.note === "string" && r.facts.note.trim() ? ` Note: ${r.facts.note.trim()}` : ""}` });
  }
  const { agreed, onTable } = standing(rounds);
  const latest = rounds[rounds.length - 1];
  const lf = fieldsOf(latest);
  for (const it of Array.from(issues.values())) {
    const k = it.field as TermKey;
    const now = termSaid(lf, k);
    const agreedVal = agreed ? termSaid(fieldsOf(agreed), k) : null;
    if (now == null) it.stands = { state: "dropped", value: null };
    else if (latest.facts.status === "declined" && !agreed) it.stands = { state: "declined", value: now };
    else if (agreed && (!onTable || agreedVal === now)) it.stands = { state: "agreed", value: now };
    else it.stands = { state: "on_table", value: now, ...(it.lastBy ? { by: it.lastBy } : {}) };
  }
  const order = termOrder(d.kind);
  const issueList = Array.from(issues.values()).sort((a, b) => (order.indexOf(a.field as TermKey) + 1 || 999) - (order.indexOf(b.field as TermKey) + 1 || 999));
  // Each letter drafted on the deal, and what changed from the one before (its filled fields as kept on the document).
  const kinds: Record<string, string> = { loi: "Letter of intent", purchase_offer: "Purchase offer", addendum: "Addendum" };
  const letterRows = await (await db()).select({ id: deliverables.id, kind: deliverables.kind, title: deliverables.title, createdAt: deliverables.createdAt })
    .from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.dealId, d.id), inArray(deliverables.kind, Object.keys(kinds)))).orderBy(asc(deliverables.id));
  // Each letter's fields and blanks, from its own typed rows (documentValues.ts).
  const letterValues = await readDocumentValues(businessId, letterRows.map((l) => l.id), ["fields", "paper"]);
  const letters: Sections["letters"] = [];
  let last: Map<string, string> | null = null;
  for (const l of letterRows) {
    const inputs = { fields: letterValues.get(l.id)?.fields ?? [], blanks: letterValues.get(l.id)?.paper?.blanks ?? undefined };
    const fields = new Map((inputs.fields ?? []).filter((x) => x.state === "ok" && (x.value ?? "").trim()).map((x) => [String(x.name), String(x.value).trim()] as const));
    const changed: string[] = [];
    if (last) for (const n of Array.from(new Set([...Array.from(last.keys()), ...Array.from(fields.keys())]))) {
      const a = last.get(n), b = fields.get(n);
      if (a !== b) changed.push(a == null ? `${n} added: ${b}` : b == null ? `${n} left blank (was ${a})` : `${n}: ${a} to ${b}`);
    }
    const on = dayIn(l.createdAt ?? new Date(), tz);
    const title = kinds[l.kind] ?? l.title;
    letters.push({ on, title, changed, blanks: Array.isArray(inputs.blanks) ? inputs.blanks.length : 0, first: !last });
    events.push({ on, at: new Date(l.createdAt ?? new Date()).getTime(), line: `${title} drafted${!last ? "" : changed.length ? `, changed from the one before: ${changed.join("; ")}` : ", the same as the one before"}.` });
    last = fields;
  }
  // The closing's steps done, and what passed between him and his client (internal: only his own copy shows it).
  const { CLOSING_STEP_STORE, CLIENT_TALK_STORE, CLIENT_TALK_ENTRY_STORE } = await import("./index");
  const found = async (store: EntityStore, filter: Record<string, unknown>) => { const x = await store.find(businessId, filter); if (!Array.isArray(x)) throw new RefusedWrite(x.refused); return x; };
  const closing = (await closingsOf(businessId, d.id)).pop();
  const steps = closing ? (await found(CLOSING_STEP_STORE, { closingId: [closing.id] })).filter((x) => !x.facts.removedAt) : [];
  for (const x of steps) if (x.facts.done && typeof x.facts.doneOn === "string") events.push({ on: x.facts.doneOn, at: new Date(`${x.facts.doneOn}T23:00:00Z`).getTime(), line: `Closing: ${String(x.facts.name)}.` });
  const talks = await found(CLIENT_TALK_STORE, { dealId: [d.id] });
  const entries = talks.length ? (await found(CLIENT_TALK_ENTRY_STORE, { clientTalkId: talks.map((t) => t.id) })).filter((x) => !x.facts.removedAt) : [];
  for (const e of entries) {
    // rule4-ok: the order of a page's entries: an entry kept before keptAt existed sorts by when it was made; a sort key
    const at = new Date(String(e.facts.keptAt ?? e.bookkeeping.createdAt)).getTime();
    events.push({ on: dayIn(new Date(at), tz), at, line: `Internal, between you and your client (never shown to the other side): ${String(e.facts.said)}.`, internal: true });
  }
  if (d.closedAt && (isEndedStage(d.stage))) events.push({ on: dayIn(d.closedAt, tz), at: new Date(d.closedAt).getTime(), line: isWonStage(d.stage) ? "The deal was marked won." : "The deal was marked lost." });
  // Where it ended.
  // resolver-ok: a closing step in our own list of steps, not a record found by his words
  const doneStep = (name: string) => steps.some((x) => x.facts.done && String(x.facts.name).trim().toLowerCase() === name);
  const sale = (PURCHASE_KINDS as readonly string[]).indexOf(d.kind) >= 0;
  const signed = sale ? (doneStep("purchase agreement signed") ? "The purchase agreement is signed (a closing step marked done)." : null)
    : doneStep("lease signed by the tenant") && doneStep("lease signed by the landlord") ? "The lease is signed by both sides (closing steps marked done)."
      : doneStep("lease signed by the tenant") ? "The tenant has signed the lease; the landlord's signature is not marked done."
        : doneStep("lease signed by the landlord") ? "The landlord has signed the lease; the tenant's signature is not marked done." : null;
  const drafting: string[] = [];
  const lastLetter = letters[letters.length - 1];
  const agreedAt = agreed ? new Date(agreed.bookkeeping.createdAt as string).getTime() : NaN;
  const lastAt = letterRows.reduce((m, l) => Math.max(m, new Date(/* rule4-ok: a sort key only, never said or stored */ l.createdAt ?? 0).getTime()), -Infinity);
  if (agreed && lastLetter) drafting.push(lastAt >= agreedAt ? `${lastLetter.title} drafted ${sayDay(lastLetter.on)}, after the terms were agreed${lastLetter.blanks ? `, with ${lastLetter.blanks} blank${lastLetter.blanks === 1 ? "" : "s"} still to fill` : ""}.` : `The last letter (${lastLetter.title}, ${sayDay(lastLetter.on)}) was drafted before the terms were agreed; no letter has been drafted from the agreed terms yet.`);
  if (agreed && !lastLetter) drafting.push("No letter has been drafted from the agreed terms yet.");
  const open = steps.filter((x) => !x.facts.done).map((x) => String(x.facts.name));
  if (open.length) drafting.push(`Closing steps still open: ${open.join("; ")}.`);
  const lost = isLostStage(d.stage) || d.stage === "ended";
  const end: Sections["end"] = {
    stage: stageLabel(d.kind, d.stage).toLowerCase(),
    agreed: agreed ? { on: dayIn(agreed.bookkeeping.createdAt as string, tz), terms: termsLine(d.kind, fieldsOf(agreed)) } : null,
    onTable: onTable ? { on: dayIn(onTable.bookkeeping.createdAt as string, tz), by: onTable.facts.authoredBy === "them" ? "them" : "us", terms: termsLine(d.kind, fieldsOf(onTable)) } : null,
    signed: signed ?? (lost ? null : isWonStage(d.stage) ? "The deal is marked won; no signing is recorded on it." : null),
    drafting,
  };
  // What carries into the lease: what the records show is still open, then what was kept before and what Claude passed.
  const carry: CarryItem[] = [];
  if (agreed && onTable) for (const it of issueList.filter((i) => i.stands.state === "on_table")) carry.push({ item: `${it.label} is not agreed: ${it.stands.value} is on the table${it.stands.by ? ` from ${sideWord(it.stands.by)}` : ", from a side not on file"}; the agreed round had ${termSaid(fieldsOf(agreed), it.field as TermKey) ?? "nothing"}.`, from: "records" });
  else if (!agreed && lost) carry.push({ item: `The deal is marked lost${d.closedAt ? ` (${sayDay(dayIn(d.closedAt, tz))})` : ""}: nothing from it carries into a lease.`, from: "records", notice: true });
  else if (!agreed && issueList.length) carry.push({ item: "Nothing is recorded as agreed yet: every term above is still a proposal.", from: "records", notice: true });
  const kept = (await carryOf(businessId, d.id))?.items ?? [];
  for (const c of [...kept.filter((x) => x.from !== "records"), ...extra]) if (!carry.some((x) => x.item === c.item)) carry.push(c);
  return {
    title: `Negotiation history: ${d.title}`, deal: d.title, dealKind: d.kind, address: building?.address ?? null,
    us: names.us, them: names.them, rounds: real, issues: issueList, timeline: events.sort((a, b) => a.at - b.at), letters, end, carry, madeOn: today,
  };
}

/** The page's lines in the reply: where it ended, then term by term. Pure. */
function sayPage(s: Sections): string[] {
  const one = (x: Sections) => [
    `**${x.title}**: ${x.rounds} round${x.rounds === 1 ? "" : "s"}.`,
    x.end.agreed ? `Agreed: ${x.end.agreed.terms}.` : x.end.stage === "lost" ? "Nothing was agreed; the deal is marked lost." : "Nothing is recorded as agreed yet.",
    ...(x.end.onTable ? [`On the table from ${x.end.onTable.by === "us" ? x.us : x.them}: ${x.end.onTable.terms}.`] : []),
    ...x.issues.map((i) => `- ${i.label}: ${i.opening.us ? `your side opened at ${i.opening.us.value}` : "your side named none"}; ${i.opening.them ? `they opened at ${i.opening.them.value}` : "they named none"}; ${i.moves.length} move${i.moves.length === 1 ? "" : "s"}; ${i.stands.state === "agreed" ? `agreed at ${i.stands.value}` : i.stands.state === "dropped" ? "dropped" : i.stands.state === "declined" ? `declined at ${i.stands.value}` : `${i.stands.value} on the table`}.`),
  ];
  return s.companies?.length ? [`**${s.title}**: ${s.companies.length} compan${s.companies.length === 1 ? "y" : "ies"} on the listing.`, ...s.companies.flatMap((c) => ["", `${c.company}:`, ...one(c)])] : one(s);
}

/** op history_page: the page made from the records (one deal, or a listing's own deal with every company's part), private. */
export async function historyPageOp(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const d = row ? await dealRec(businessId, row.id) : null;
  if (!d) throw new RefusedWrite("That deal is not on file. Nothing was made.");
  if (d.kind === "management") throw new RefusedWrite(`**${d.title}** is a management engagement: it has no negotiation to write up. Nothing was made.`);
  const before = await dealRow(businessId, d.id, d.kind);
  const tz = await zoneFor(businessId);
  const today = dayIn(new Date(), tz);
  const extra: CarryItem[] = (Array.isArray(patch.carry) ? patch.carry : []).map((item) => ({ item: String(item), from: "said" as const }));
  // A listing's own deal: one page, each company's deal on the listing in its own part.
  let s: Sections | null = null;
  const companies: NonNullable<Sections["companies"]> = [];
  if (isListingKind(d.kind)) {
    const on = await dealsOnListing(businessId, d);
    const own = await listingOwnDeal(businessId, on);
    if (own?.id === d.id) {
      const people = await partiesOf(businessId, on.map((x) => x.id));
      for (const x of on.filter((y) => y.id !== d.id)) {
        const co = people.filter((p) => p.dealId === x.id && p.role === LISTING_ROLES[d.kind as "listing_lease"].other);
        if (!co.length) continue;
        const one = await historyOfDeal(businessId, x, tz, today, []);
        if (one) companies.push({ ...one, dealId: x.id, company: co.map((p) => p.name ?? "a company").join(" and ") });
      }
      if (companies.length) {
        const names = await sidesOf(businessId, d);
        const signedBy = companies.find((c) => c.end.stage === "won");
        const kept = (await carryOf(businessId, d.id))?.items ?? [];
        s = {
          title: `Negotiation history: ${d.title}`, deal: d.title, dealKind: d.kind, address: (await buildingOf(businessId, d.propertyId))?.address ?? null,
          us: names.us, them: `the companies (${companies.map((c) => c.company).join(", ")})`, rounds: companies.reduce((n, c) => n + c.rounds, 0),
          issues: [], timeline: [], letters: [],
          end: { stage: stageLabel(d.kind, d.stage).toLowerCase(), agreed: null, onTable: null, signed: signedBy ? `${signedBy.company}'s deal is marked won.` : null, drafting: [] },
          carry: [...kept.filter((c) => c.from !== "records"), ...extra], madeOn: today, companies,
        };
      }
    }
  }
  s ??= await historyOfDeal(businessId, d, tz, today, extra);
  if (!s) throw new RefusedWrite(`No rounds of terms are recorded on **${d.title}** yet, so there is no history to write. Nothing was made.`);
  const sections: NegotiationHistorySections = { ...s, confidentiality: { needsOwner: true, said: HISTORY_HELD } };
  // Made again while still private: the same page, at the same link.
  const earlier = (await getDeliverablesByBusinessId(businessId))
    .filter((x) => x.kind === HISTORY_KIND && x.status === "needs_owner" && !!x.slug && x.dealId === d.id)
    .sort((a, b) => b.id - a.id)[0];
  // Made on this deal (its dealId column); a listing's page covers each company's deal as well (its company links).
  // Its lists to carry into the lease, each for its deal: the page's own, then each company's (typed, step 6).
  const carry = [...(s.carry ?? []).map((c) => ({ ...c, dealId: d.id })), ...(s.companies ?? []).flatMap((c) => (c.carry ?? []).map((x) => ({ ...x, dealId: c.dealId })))];
  const values = { links: { company: companies.map((c) => c.dealId) }, carry };
  const held = { heldForOwner: true, heldSaid: HISTORY_HELD };
  let slug = earlier?.slug ?? "";
  let pageId: number | undefined = earlier?.id;
  let over = false;
  if (earlier) over = await rewriteDocument(businessId, earlier.id, { title: s.title, dealId: d.id, ...held, sections, createdAt: new Date() }, values, { ifStatus: "needs_owner" }).catch((e) => optionalRead("rewriteDocument (an empty answer is used in its place)", e) ?? false);
  if (!over) {
    slug = documentSlug(HISTORY_KIND, d.title);
    const made = await fileDocument({ businessId, kind: HISTORY_KIND, title: s.title, status: "needs_owner", ...held, sections, slug, dealId: d.id }, values);
    pageId = (made as { id?: number } | null)?.id ?? undefined;
  }
  addPrivatePageCard({ kind: HISTORY_KIND, title: s.title, slug, about: d.title, dealId: d.id });
  const lines = [
    ...sayPage(s),
    `It is a page, private until you publish it: ${ENV.appUrl.replace(/\/+$/, "")}/d/${slug}. ${over ? "The private history already on file for this deal was written over, at the same link. " : ""}Nothing has been sent.`, // parse-only: trailing slash on our own URL
    resultLine({ page: { documentId: pageId ?? null } }, pageId != null ? [{ job: "change_a_record", kind: "document", ids: { targetId: pageId }, args: { op: "release" } }] : []),
  ];
  void ctx;
  return { before, after: before, changed: [], said: lines.join("\n") };
}
