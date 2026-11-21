/**
 * HIS DOCUMENTS, READ AS VIEWS OF THE DOCUMENT'S DESCRIPTION (the old list_documents, document_info and the reading part of
 * the old open_documents, rebuilt on the descriptions, 10-18). query_records kind document lists them generically (by the contract's
 * facts and the door's own filters); these views are what is more than a list:
 *   shelf       the Documents screen from chat: one row per document (its newest draft), each with its deal, what is still
 *               blank, whether it is out of date or behind its deal's terms; his own files under a deal's building named
 *               with the deal's documents; how many files he uploaded himself, kept apart (Bugs 264, 435);
 *   one         one document: its deal (or what it was made for), its kind, when it was made, its form, its blanks, what went
 *               on it, whether it is out of date, and a flyer's printed lines;
 *   memorandum  what is on file for a memorandum on a deal, and what it still lacks.
 * Read only: nothing is made, sent or changed here. A part that could not be read is said, never taken as none.
 */
import { z } from "zod";
import { LETTER_KINDS } from "../documentKinds";
import type { ListCard } from "../../../../shared/cards";
import type { RecordRow, ViewSpec } from "../../../records/types";
import { DOCUMENTS_SHELF, DOCUMENTS_WHERE } from "../../../../shared/newDocument";
import { agentTypeFor } from "../../../../shared/workOwners";
import { dealKindPhrase } from "../../../../shared/dealWords";
import { andMore, moreCount } from "../../../../shared/moreLine";
import { getBusinessDocumentList, getBusinessDocumentRows, getDb } from "../../../db";
import { forClaude } from "../../../whichOne";
import { couldNotRead } from "../../../notRead";
import { shownZone } from "../../../timezone";
import { OUT_OF_DATE_NOT_CHECKED_NOTE, outOfDateChecked, outOfDateLine } from "../documentSources";
import { deliverableHeadlines, onDeal } from "../deliverablesRead";
import { absoluteUrl, replyWithCard } from "../cardText";
import { DOCUMENT_KINDS, KIND_IDS, paperTag, pluralFor, storedKeysFor, wordFor } from "../documentKinds";
import { getDeal, listArchivedDeals, listDeals, listProperties } from "../deals";
import { partsNotRead, type PartsNotRead } from "../notRead";
import { workedOnDeal } from "../lastList";
import { notDone } from "../../../_core/notDone";

/** The parts of the shelf read softly, each by the words it is said in when it could not be read. */
const HIS_UPLOADS = "the files you uploaded yourself";
const THE_DEALS = "which deal each document belongs to";
const THE_BUILDINGS = "your buildings";

/** The day in his zone (the test lane's T7 31, 10-13). */
const when = (at: Date | string | null | undefined, tz?: string | null): string => {
  const d = at ? new Date(at) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...shownZone(tz) }) : "";
};

/** A replaced document, by the newer one's #id (the realtor's #3539). Pure. */
const replacedWord = (d: { supersededBy?: number | null }): string => `replaced by #${String(d.supersededBy ?? "").trim() || "?"}`;

/** What a row says about itself beside its own title; the kind word left off when the title opens with it. Pure. */
function metaFor(
  d: { kind: unknown; title: string; createdAt?: Date | string | null; blanks?: string[] | null; spaces?: number | null; clientName?: string | null },
  earlier: number, dealTitle: string | null | undefined, dealKind: string | null | undefined, tz: string,
): string {
  const word = paperTag(String(d.kind), dealKind);
  // parse-only: display: the kind word not printed twice; resolver-ok: a document title's wording for display
  const stutters = d.title.trim().toLowerCase().startsWith(word.toLowerCase());
  const holes = Array.isArray(d.blanks) ? d.blanks.length : 0;
  const forWho = dealTitle ?? (d.clientName ?? "").trim();
  // parse-only: display: the client not printed twice; resolver-ok: a document title's wording for display
  const forDeal = forWho && !d.title.toLowerCase().includes(forWho.toLowerCase()) ? `for ${forWho}` : "";
  return [
    stutters ? "" : word, forDeal,
    Number(d.spaces) > 0 ? `${d.spaces} ${Number(d.spaces) === 1 ? "space" : "spaces"}` : "",
    when(d.createdAt, tz),
    holes ? `${holes} still blank` : "",
    earlier ? `${earlier} earlier draft${earlier === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" · ");
}

/** How many files he uploaded himself, kept apart from what was made here (Bug 264). */
async function uploadsLine(businessId: number, missing: PartsNotRead): Promise<string> {
  const n = (await missing.part(HIS_UPLOADS, getBusinessDocumentList(businessId), [])).length;
  return n ? `You also have ${n} ${n === 1 ? "file" : "files"} you uploaded yourself, kept separately from these: ask for your uploaded files to see or read them.` : "";
}

/** His own files under a deal's building, named with the deal's documents (Bug 435). */
async function uploadsUnderDeal(businessId: number, propertyId: number | null | undefined, missing: PartsNotRead): Promise<{ line: string } | null> {
  if (!propertyId) return null;
  const rows = (await missing.part(HIS_UPLOADS, getBusinessDocumentRows(businessId), [])).filter((r) => Number(r.propertyId) === Number(propertyId));
  if (!rows.length) return null;
  // Each by its original name, his own name beside it (a file keeps its name on screen).
  const nameOf = (r: (typeof rows)[number]) => (r.label?.trim() ? `${r.fileName} ("${r.label.trim()}")` : r.fileName);
  const shown = rows.slice(0, 12);
  const more = rows.length > shown.length ? `, and ${rows.length - shown.length} more` : "";
  return {
    line: `On file under this deal's building, ${rows.length} ${rows.length === 1 ? "file" : "files"} you uploaded yourself: ${shown.map(nameOf).join("; ")}${more}.`,
  };
}

/** How each kind of paper is made, for a shelf with none of it (the tools that make them; step 4's). */
const HOW: Record<string, string> = {
  loi: "fill_letter with dealId and his form's templateId fills his letter of intent from the deal's agreed terms.",
  survey: "survey_for_search with the client's searchId and the name it prints builds the survey of the spaces that fit.",
  addendum: "fill_document document addendum with dealId papers the agreed changes to a contract in place.",
  flyer: "make_flyer makes a flyer for one address on his letterhead.",
  bov: "fill_document document web_form with kind bov opens the form that makes the opinion of value for one address.",
  offering_memorandum: "fill_document document web_form with kind offering_memorandum opens the form that makes the memorandum for one address.",
  property_report: "fill_document document owner_statement builds the monthly owner statement for one building.",
  purchase_offer: "fill_letter with dealId and his form's templateId fills his purchase offer from the deal.",
};

const SHELF_FORM = {
  state: z.enum(["draft", "ready"]).optional().describe("draft: still being drafted, or a blank standing; ready: ready and with no blank."),
  paper: z.enum(KIND_IDS as [string, ...string[]]).optional().describe("The kind of paper, one of these ids (contract is letters and addenda together)."),
  city: z.string().trim().min(1).max(120).optional().describe("The town of the deal's building, whole, as written."),
  dealId: z.number().int().positive().optional().describe("One deal's documents (its own, and those put on it as well), by the deal's #id."),
  clientId: z.number().int().positive().optional().describe("One client's documents, by the client's contact #id: those on the client's searches, the client's deals, or the client."),
  searchId: z.number().int().positive().optional().describe("One client search's documents, by the search's #id: those made for it, and those on its deal."),
  madeOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Only those made on this day, YYYY-MM-DD, his own day."),
  offset: z.number().int().min(0).optional().describe("Where the next page starts, as the last page said."),
};

/**
 * WHOSE DOCUMENTS, BY THEIR LINKS (the owner's BUILD-1031, W3: a documents view never links a document to anyone but its own client
 * or deal; a read for one client's survey showed another client's two letters beside it). The ids of
 * the documents stored against one client or one search, read from the document's own columns (searchId, dealId, contactId) and its
 * put_on links; never from a title. A client is the contact and the people tied to it (contactEntities tiesOf), with their searches
 * (by the search's typed client) and the deals they are a party to. Null: no such client or search.
 */
export async function documentIdsOf(businessId: number, scope: { clientId?: number; searchId?: number }): Promise<{ ids: Set<number>; name: string } | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { deliverables, deliverableLinks } = await import("../../../../drizzle/schema");
  const { and, eq, inArray, isNull, or } = await import("drizzle-orm");
  const { listSearches, listArchivedSearches } = await import("../scoreWork");
  const searches = [...await listSearches(businessId), ...await listArchivedSearches(businessId)];
  let searchIds: number[] = [];
  let dealIds: number[] = [];
  let contactIds: number[] = [];
  let name = "";
  if (scope.searchId != null) {
    const s = searches.find((x) => x.id === scope.searchId);
    if (!s) return null;
    searchIds = [s.id];
    const { nameOfSearch } = await import("../clientSearch");
    name = nameOfSearch(s);
    dealIds = s.dealId != null ? [Number(s.dealId)] : [];
  } else if (scope.clientId != null) {
    const clientId = scope.clientId;
    const { getCustomersByBusinessId } = await import("../../../db");
    const contacts = (await getCustomersByBusinessId(businessId)) as Array<{ id: number; name: string }>;
    const client = contacts.find((c) => c.id === clientId);
    if (!client) return null;
    name = client.name;
    const { tiesOf } = await import("../../../contactEntities");
    const ties = (await tiesOf(businessId, [clientId])).get(clientId) ?? [];
    contactIds = Array.from(new Set([clientId, ...ties.map((t) => Number(t.contactId))]));
    searchIds = searches.filter((s) => s.clientContactId != null && contactIds.indexOf(Number(s.clientContactId)) >= 0).map((s) => s.id);
    const { DEAL_PARTY_STORE } = await import("../entities");
    const parties = await DEAL_PARTY_STORE.find(businessId, { contactId: contactIds });
    if (!Array.isArray(parties)) throw new Error(parties.refused);
    dealIds = Array.from(new Set(parties.filter((x) => x.facts.removedAt == null).map((x) => Number(x.facts.dealId))));
  } else return null;
  // The documents put on these deals, through the link row's own store (2.10 B, documents).
  const { DOCUMENT_LINK } = await import("./documentParts");
  const linked = dealIds.length ? (await (await import("../../../entities/store")).rowsOf<{ deliverableId: number }>(DOCUMENT_LINK, businessId, { dealId: dealIds },
    { where: [eq(deliverableLinks.role, "put_on"), isNull(deliverableLinks.removedAt)] })).map((l) => ({ id: l.deliverableId })) : [];
  const by = [
    searchIds.length ? inArray(deliverables.searchId, searchIds) : null,
    dealIds.length ? inArray(deliverables.dealId, dealIds) : null,
    contactIds.length ? inArray(deliverables.contactId, contactIds) : null,
    linked.length ? inArray(deliverables.id, linked.map((l) => l.id)) : null,
  ].filter((w): w is NonNullable<typeof w> => w != null);
  if (!by.length) return { ids: new Set(), name };
  const rows = await db.select({ id: deliverables.id }).from(deliverables).where(and(eq(deliverables.businessId, businessId), or(...by)));
  return { ids: new Set(rows.map((r) => r.id)), name };
}

/** Whose a document with no client on its deal is, as its links name it: the client it was made for, else its deal's title. Pure. */
const ownerOfDoc = (dealTitle: string | null | undefined, d: { clientName?: string | null }): string => (d.clientName ?? "").trim() || (dealTitle ?? "").trim();

async function shelf(businessId: number, args: Record<string, unknown>, tz: string): Promise<{ text: string; card?: unknown }> {
  const missing = partsNotRead("the documents shelf", businessId);
  const out = await shelfRead(businessId, args, tz, missing);
  return missing.parts.length ? { ...out, text: `${out.text}\n\n${missing.note()}` } : out;
}

async function shelfRead(businessId: number, args: Record<string, unknown>, tz: string, missing: PartsNotRead): Promise<{ text: string; card?: unknown }> {
  const all0 = await deliverableHeadlines(businessId);
  const [openDeals, oldDeals, props] = await Promise.all([
    missing.part(THE_DEALS, listDeals(businessId), []), missing.part(THE_DEALS, listArchivedDeals(businessId), []), missing.part(THE_BUILDINGS, listProperties(businessId), []),
  ]);
  const dealById = new Map([...openDeals, ...oldDeals].map((dl) => [dl.id, dl] as const));
  const cityOfProp = new Map(props.map((p) => [p.id, (p.city ?? "").toLowerCase()] as const));
  const dealTitleOf = (d: { dealId?: number | null }) => (d.dealId ? dealById.get(Number(d.dealId))?.title ?? null : null);
  const dealKindOf = (d: { dealId?: number | null }) => (d.dealId ? dealById.get(Number(d.dealId))?.kind ?? null : null);
  const state = args.state as "draft" | "ready" | undefined;
  const holed = (d: { blanks?: string[] | null }) => Array.isArray(d.blanks) && d.blanks.length > 0;
  const byStatus = state === "draft" ? all0.filter((d) => d.status !== "ready" || holed(d)) : state === "ready" ? all0.filter((d) => d.status === "ready" && !holed(d)) : all0;
  // The stored town of the deal's building, whole (rule 14: no part of a town's name, no title or address text).
  const city = typeof args.city === "string" ? args.city.trim().toLowerCase() : "";
  const all = city ? byStatus.filter((d) => {
    const dl = d.dealId ? dealById.get(Number(d.dealId)) : undefined;
    return (dl?.propertyId ? cityOfProp.get(dl.propertyId) ?? "" : "").trim() === city;
  }) : byStatus;
  if (city && !all.length) return { text: `No documents on file for deals in ${args.city}. ${byStatus.length} ${state ? "matching " : ""}document${byStatus.length === 1 ? "" : "s"} elsewhere.` };
  if (state && !all.length) return { text: state === "ready" ? "No document on file is ready to send yet." : "No drafts on file: every document is finished and has no blanks." };
  // The kind is Claude's typed id, read through documentKinds to the keys it is stored under (one kind, two keys).
  const askedKind = typeof args.paper === "string" ? storedKeysFor(args.paper) : null;
  // parse-only: typed kind keys
  const byKind0 = askedKind ? all.filter((d) => askedKind.includes(String(d.kind).toLowerCase())) : all;
  const wantDeal = typeof args.dealId === "number" ? args.dealId : null;
  // One client's or one search's documents, by their links (W3).
  const scope = typeof args.searchId === "number" ? { searchId: args.searchId } : typeof args.clientId === "number" ? { clientId: args.clientId } : null;
  const ofScope = scope ? await documentIdsOf(businessId, scope) : null;
  if (scope && !ofScope) return { text: scope.searchId != null ? "That client search is not on file, so nothing was listed." : "That client is not on file, so nothing was listed." };
  const byScope0 = ofScope ? byKind0.filter((d) => ofScope.ids.has(d.id)) : byKind0;
  // The day each was made, in his zone, against the typed day asked (W2).
  const madeOn = typeof args.madeOn === "string" ? args.madeOn : null;
  const dayOf = (at: unknown) => { const t = at ? new Date(at as string) : null; return t && !Number.isNaN(t.getTime()) ? t.toLocaleDateString("en-CA", { ...shownZone(tz) }) : ""; };
  const byScope = madeOn ? byScope0.filter((d) => dayOf(d.createdAt) === madeOn) : byScope0;
  if ((scope || madeOn) && !byScope.length) return { text: `No ${askedKind ? pluralFor(askedKind[0]) : "documents"} on file${ofScope ? ` for ${ofScope.name}` : ""}${madeOn ? ` made on ${new Date(`${madeOn}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}` : ""}${byScope0.length && madeOn ? `; ${byScope0.length} made on other days` : byKind0.length && scope ? `; ${byKind0.length} on file for others` : ""}.` };
  const docs = wantDeal != null ? byScope.filter((d) => onDeal(d, wantDeal)) : byScope;
  if (wantDeal != null) workedOnDeal(businessId, wantDeal);
  if (wantDeal != null && !docs.length) {
    const title = dealById.get(wantDeal)?.title;
    // Never "No documents on file" while his own files sit under the deal's building (Bug 435).
    const under = title && !askedKind ? await uploadsUnderDeal(businessId, dealById.get(wantDeal)?.propertyId, missing) : null;
    if (title && under) return { text: `Nothing has been drafted here for ${title} (#${wantDeal}) yet${byKind0.length ? `; ${byKind0.length} drafted on other deals` : ""}. ${under.line}` };
    return { text: title ? `No ${askedKind ? pluralFor(askedKind[0]) : "documents"} on file for ${title} (#${wantDeal}) yet${byKind0.length ? `; ${byKind0.length} on other deals` : ""}.` : `There is no deal #${wantDeal}, so nothing was listed.` };
  }
  // parse-only: typed kind keys
  const what0 = askedKind ? (askedKind.includes("loi") && askedKind.includes("addendum") ? "contracts" : pluralFor(askedKind[0])) : "documents";
  const what = `${state === "ready" ? "ready " : ""}${what0}${state === "draft" ? " still drafts" : ""}${city ? ` on ${args.city} deals` : ""}`;
  if (!docs.length) {
    const how = askedKind?.length ? HOW[askedKind[0]] ?? "the tool that makes this kind needs the deal it is for." : "fill_letter with dealId and his form's templateId makes a letter of intent; survey_for_search with the client's searchId makes a survey.";
    const others = askedKind && all.length ? ` ${all.length} other document${all.length === 1 ? " is" : "s are"} on file.` : "";
    const uploaded = askedKind?.length ? "" : await uploadsLine(businessId, missing);
    // parse-only: spaces tidied in our own sentence
    return { text: `${`No ${what} on file yet.${others}${uploaded ? ` ${uploaded}` : ""}`.replace(/\s+/g, " ").trim()}` };
  }
  // ONE ROW PER DOCUMENT, NOT ONE PER DRAFT: the newest draft of each (its kind and its deal, or its title) stands for it.
  const groups = new Map<string, { doc: (typeof docs)[number]; earlier: number; older: Array<(typeof docs)[number]> }>();
  for (const d of docs) {
    // By its links (W2): its deal, else the client search it was made for, else its title.
    const k = `${String(d.kind).toLowerCase()}|${d.dealId ?? (d.searchId != null ? `search ${d.searchId}` : d.title.toLowerCase().trim())}`;
    const seen = groups.get(k);
    if (seen) { seen.earlier += 1; seen.older.push(d); } else groups.set(k, { doc: d, earlier: 0, older: [] });
  }
  // Newest first, by the day each was made (the test lane on T7, 10-13).
  const madeMs = (d: { createdAt?: unknown }) => { const t = d.createdAt ? new Date(d.createdAt as string).getTime() : NaN; return Number.isFinite(t) ? t : 0; };
  const unique = Array.from(groups.values()).sort((a, b) => madeMs(b.doc) - madeMs(a.doc) || b.doc.id - a.doc.id);
  // A sale's letter is a purchase offer, and the heading says so (the test lane's T5 3, 10-13).
  const tagCounts = new Map<string, number>();
  for (const { doc } of unique) { const t = paperTag(String(doc.kind), dealKindOf(doc)); tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1); }
  const manyOf = (tag: string) => (Object.values(DOCUMENT_KINDS).find((k) => k.one === tag)?.many ?? `${tag.toLowerCase()}s`);
  const head = askedKind && tagCounts.size > 1
    ? `${unique.length} on file (${Array.from(tagCounts.entries()).map(([t, n]) => `${n} ${n === 1 ? t.toLowerCase() : manyOf(t)}`).join(", ")})`
    : `${unique.length} ${unique.length === 1 ? wordFor(askedKind?.[0] ?? "document") : what} on file`;
  // Eight at a time, from `offset` (bug 5): the rest are read by calling again with the offset the page names.
  const from = Math.min(Number(args.offset ?? 0), unique.length);
  const shown = unique.slice(from, from + 8);
  const after = moreCount(unique.length, from + shown.length);
  // Each one shown and each earlier version of it: an earlier one out of date is said under it, by its own #id (the owner's order 10-29,
  // item 3: the older survey is flagged out of date), never folded into the count.
  const { stale, checked: staleChecked } = await outOfDateChecked(businessId, shown.flatMap(({ doc, older }) => [doc.id, ...older.map((o) => o.id)]));
  // A draft letter behind its deal is said too (the test lane's T5 3, 10-13).
  let behind = new Map<number, { version: number; what: string }>();
  let behindChecked = true;
  const draftLetters = shown.map(({ doc }) => doc).filter((d) => String(d.kind).toLowerCase() === "loi" && d.status !== "ready" && d.dealId && !stale.has(d.id));
  try { behind = await (await import("../loiWork")).draftsBehind(businessId, draftLetters.map((d) => ({ id: d.id, dealId: Number(d.dealId), dealKind: dealKindOf(d) }))); }
  catch { behindChecked = false; }
  const behindSay = (id: number) => { const b = behind.get(id); return b ? `behind ${b.version ? `round ${b.version}` : "its deal"}: ${b.what}` : ""; };
  const notChecked = "Whether any of these is out of date could not be checked just now.";
  // Whose each one is (W3): its deal's client by the typed party the deal's kind gives, else the client it was made for, else its deal.
  const { partiesOf } = await import("./dealWrites");
  const shownDealIds = Array.from(new Set(shown.map(({ doc }) => Number(doc.dealId)).filter((n) => n > 0)));
  const parties = await missing.part(THE_DEALS, partiesOf(businessId, shownDealIds), []);
  // The client of each deal by the one rule (documentRecords.ts clientOfDeal), named from its party; never the first party found.
  const { clientOfDeal: theClient } = await import("../documentRecords");
  const clients = new Map<number, number | null>(await missing.part(THE_DEALS, Promise.all(shownDealIds.map(async (id) => [id, (await theClient(businessId, id)).contactId] as const)), []));
  const clientOfDeal = (dealId: number): string | null => {
    const cid = clients.get(dealId);
    return cid == null ? null : parties.find((p) => p.dealId === dealId && Number(p.contactId) === cid)?.name ?? null;
  };
  const ownOf = (d: (typeof shown)[number]["doc"]): string => (d.dealId ? clientOfDeal(Number(d.dealId)) : null) ?? ownerOfDoc(dealTitleOf(d), d);
  const drafts = docs.length;
  const card: ListCard = {
    kind: "list",
    title: head,
    subtitle: drafts > unique.length ? `Newest first. ${drafts - unique.length} earlier draft${drafts - unique.length === 1 ? "" : "s"} not listed.` : "Newest first. Every one opens from here.",
    rows: shown.map(({ doc: d, earlier }) => ({
      name: d.title,
      meta: metaFor(d, earlier, dealTitleOf(d), dealKindOf(d), tz),
      right: d.status === "superseded" ? replacedWord(d) : holed(d) ? "needs filling" : stale.has(d.id) ? "out of date" : behind.has(d.id) ? "behind" : d.status === "ready" ? "ready" : String(d.status ?? ""),
      tone: holed(d) || stale.has(d.id) || behind.has(d.id) ? "gap" as const : d.status === "ready" ? "good" as const : "plain" as const,
    })),
    total: unique.length,
    links: [
      { label: "Open Documents", link: DOCUMENTS_SHELF, primary: true, icon: "open" },
      // Every document shown gets its link: on the phone the text is the answer. Each names its own deal or client, as its links
      // say (W3): a link never reads as another client's.
      ...shown.map(({ doc: d }) => {
        const own = ownOf(d);
        return { label: `Open ${paperTag(String(d.kind), dealKindOf(d)).toLowerCase()}${own ? ` for ${own}` : ""}${d.address ? `: ${d.address}` : ""}`.slice(0, 60), url: absoluteUrl(`/d/${encodeURIComponent(d.slug)}`), icon: "file" as const };
      }),
    ],
    note: `${staleChecked && behindChecked ? "" : `${notChecked} `}Nothing has been sent. Open one to read it, download it, or send it for review.`,
    agent: agentTypeFor("contract_addendum"),
  };
  const lines = [
    `${head}, newest first:`,
    ...shown.flatMap(({ doc: d, earlier, older }) => {
      const old = stale.get(d.id);
      const olderStale = older.filter((o) => stale.has(o.id)).map((o) => `  - Earlier: #${o.id} of ${when(o.createdAt, tz)}, out of date: ${stale.get(o.id)!.why}`);
      return [`- #${d.id} ${d.title} · ${metaFor(d, earlier, dealTitleOf(d), dealKindOf(d), tz)} · ${d.status === "superseded" ? replacedWord(d) : holed(d) ? "needs filling before it goes" : old ? `out of date: ${old.why}` : behind.has(d.id) ? `${d.status}, ${behindSay(d.id)}` : d.status}`, ...olderStale];
    }),
  ];
  if (!staleChecked || !behindChecked) lines.push(notChecked);
  const more = after ? `…and ${after} more in ${DOCUMENTS_WHERE}.` : "";
  const under = wantDeal != null && !askedKind?.length ? await uploadsUnderDeal(businessId, dealById.get(wantDeal)?.propertyId, missing) : null;
  // His own uploads are the account's, not one client's: a client's or a search's read leaves them out (W3).
  const uploaded = askedKind?.length || scope ? "" : under ? under.line : await uploadsLine(businessId, missing);
  if (uploaded) lines.push(uploaded);
  const listed = replyWithCard(card, lines) ?? [...lines.filter((l) => l !== uploaded), more, uploaded].filter(Boolean).join("\n");
  return { text: `${listed}${staleChecked ? "" : `\n\n${OUT_OF_DATE_NOT_CHECKED_NOTE}`}` };
}

// ── One document (the old document_info) ─────────────────────────────────────────

/** A flyer's every printed line and its page facts, read from its stored sections; said when they could not be read. */
async function flyerReviewOf(businessId: number, id: number): Promise<string[]> {
  try {
    const db = await getDb();
    if (!db) throw new Error("no database");
    const { deliverables } = await import("../../../../drizzle/schema");
    const { and, eq } = await import("drizzle-orm");
    const [row] = await db.select({ sections: deliverables.sections }).from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, id))).limit(1);
    const s = row?.sections as (import("../flyer").FlyerSections & { template?: string }) | null;
    if (!s || !Array.isArray(s.facts) || typeof s.headline !== "string") return ["What this flyer prints was not stored when it was made, so its lines cannot be said here."];
    const { getBusinessById } = await import("../../../db");
    const business = await getBusinessById(businessId);
    const { flyerReviewForClaude, FLYER_REDO } = await import("../flyerWork");
    return ["", flyerReviewForClaude({ ...s, features: s.features ?? [], photoAssetIds: s.photoAssetIds ?? [] }, business?.name ?? null, business), FLYER_REDO];
  } catch {
    return [notDone("What this flyer prints could not be read just now.")];
  }
}



/**
 * A LETTER AS IT STANDS, FROM ITS RECORDS (the owner's order 10-29, item 5):
 *  - its status: sent when shared (deliverables.sharedAt) or carried by an email that went (a done email draft linked to it, draftLinks);
 *    signed: no signing of a letter is recorded in the app yet, so it is said as not on file, never assumed;
 *  - which letter it is: the latest, or an earlier one, of the letters of its kind on its deal, newest by when each was made;
 *  - the round it was made from (deliverablePapers.termsRoundId) and each term it states against the deal's terms now (the round on the
 *    table, else the one agreed): "Base rate: $2.85/SF/mo NNN on the letter; $2.80/SF/mo NNN on the deal now". Each round's terms as the
 *    rounds up to it hold them (a term not said again carries).
 * Typed ids and typed terms only; nothing read from words.
 */
async function letterStanding(businessId: number, l: { id: number; kind: string; dealId: number; dealKind: string | null; createdAt?: unknown }, tz: string): Promise<string[]> {
  const db = await getDb();
  if (!db) return [notDone("Where this letter stands could not be read just now.")];
  const { deliverables, deliverablePapers } = await import("../../../../drizzle/schema");
  const { and, eq } = await import("drizzle-orm");
  const day = (v: unknown) => new Date(String(v)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...shownZone(tz) });
  const out: string[] = [];
  try {
    // The letter, and its filled paper's values through the paper's own store (2.10 B, documents).
    const { DOCUMENT_PAPER } = await import("./documentParts");
    const [doc] = await db.select({ sharedAt: deliverables.sharedAt, title: deliverables.title }).from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, l.id))).limit(1);
    const [paper] = doc ? await (await import("../../../entities/store")).rowsOf<{ termsRoundId: number | null; blanks: unknown }>(DOCUMENT_PAPER, businessId, { deliverableId: [l.id] }) : [];
    const row = doc ? { ...doc, roundId: paper?.termsRoundId ?? null, blanks: (paper?.blanks ?? null) as typeof deliverablePapers.$inferSelect.blanks } : undefined;
    const { draftLinksBy, draftsAmong } = await import("../../../drafts");
    const emailed = await draftsAmong(businessId, (await draftLinksBy(businessId, { documentId: [l.id] })).map((x) => x.draftId), "email", ["done"]);
    const sent = row?.sharedAt ? `sent ${day(row.sharedAt)}` : emailed.length ? "sent by email" : "not sent";
    // WHICH LETTER, BY ITS #id (the real run's T10, 10-30: this said where a letter stood and never which one, so the opener was called with the
    // deal alone and answered with a list).
    out.push(`Letter #${l.id}${row?.title ? `: ${row.title}` : ""}. open_letter with the deal's #id opens the newest with its card.`);
    out.push(`Status: ${sent === "not sent" ? "a draft, not sent" : sent}; signed: no signing of it is on file.`);
    // WHAT IS STILL BLANK ON IT, its own typed row (deliverablePapers.blanks), as its tool says it reads (the real run's T10: 12 blanks on
    // file, and the answer was "the check didn't list which blanks"). None on file is said as that, never as "none blank" (Rule 4).
    const blanks = row?.blanks;
    out.push(blanks == null ? "Which of its lines are still blank is not on file for this letter."
      : blanks.length ? `Still blank on it (${blanks.length}): ${blanks.join("; ")}.` : "Nothing on it is still blank.");
    // Which letter it is, among the letters of its kind on its deal.
    const mine = (await deliverableHeadlines(businessId)).filter((x) => String(x.kind) === l.kind && x.status !== "withdrawn" && onDeal(x as never, l.dealId))
      .sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime());
    const at = mine.findIndex((x) => x.id === l.id);
    if (mine.length > 1 && at >= 0) out.push(at === 0 ? `It is the latest of ${mine.length} on its deal.` : `It is an earlier one: ${at} made after it on its deal.`);
    // Its terms against the deal's terms now.
    const { roundsOf } = await import("./dealWrites");
    const { standing, termSaid } = await import("./dealViews");
    const { rowOfProjection } = await import("../../../records/doors");
    const { TERMS_ROUND, TERM_KEYS, TERM_LABELS } = await import("./termsRound");
    const { roundWhose } = await import("./vocabularies");
    const rounds = await roundsOf(businessId, l.dealId);
    const from = row?.roundId ? rounds.find((r) => r.id === row.roundId) : undefined;
    const st = standing(rounds);
    const now = st.onTable ?? st.agreed;
    if (!from) out.push(row?.roundId ? "The round it was made from is no longer on file." : "It was made from no round of terms.");
    else if (now) {
      const upTo = (v: number) => {
        const held: Partial<Record<string, string>> = {};
        for (const r of rounds.filter((x) => Number(x.facts.version) <= v)) {
          const f = rowOfProjection(TERMS_ROUND, r).fields;
          for (const k of TERM_KEYS) { const s = termSaid(f, k); if (s) held[k] = s; }
        }
        return held;
      };
      const was = upTo(Number(from.facts.version)), is = upTo(Number(now.facts.version));
      const whoseNow = `${roundWhose(l.dealKind ?? "", String(now.facts.authoredBy ?? ""))} round ${String(now.facts.version)}`;
      const diffs = TERM_KEYS.filter((k) => (was[k] ?? null) !== (is[k] ?? null))
        .map((k) => `- ${TERM_LABELS[k]}: ${was[k] ?? "none"} on the letter; ${is[k] ?? "none"} on the deal now.`);
      out.push(`Made from ${roundWhose(l.dealKind ?? "", String(from.facts.authoredBy ?? ""))} round ${String(from.facts.version)}.`);
      out.push(diffs.length ? `What differs from the deal now (${whoseNow}):` : `It states the deal's terms as they are now (${whoseNow}).`, ...diffs);
    }
  } catch (e) {
    console.error(`[document one] biz=${businessId} letter ${l.id}: its standing could not be read: ${(e as Error)?.message}`);
    out.push(notDone("Where this letter stands could not be read just now."));
  }
  return out;
}

async function oneDocument(businessId: number, row: RecordRow, tz: string): Promise<{ text: string }> {
  const d = (await deliverableHeadlines(businessId)).find((x) => x.id === row.id);
  if (!d) return { text: `**${row.label}** is taken off the shelf. Op restore brings it back, as it was.` };
  const { documentTemplates } = await import("../../../../drizzle/schema");
  const { and, eq, isNull } = await import("drizzle-orm");
  const db = await getDb();
  // Its filled fields, from its own typed rows (documentValues.ts).
  const fields = (await (await import("../documentValues")).valuesOf(businessId, d.id, ["fields"])).fields ?? [];
  const dealId = d.dealId ? Number(d.dealId) : null;
  let deal: Awaited<ReturnType<typeof getDeal>> | null;
  try { deal = dealId ? await getDeal(businessId, dealId) : null; }
  catch (e) { console.error(`[document one] biz=${businessId} deal ${dealId}: ${(e as Error)?.message}`); return { text: couldNotRead("the deal this document is on") }; }
  if (deal) workedOnDeal(businessId, deal.id);
  // What a document with no deal is for, by the id it was made with (the retest, 10-15): a tenancy, a client search, or neither.
  const noDeal = Number(d.tenancyId) > 0 ? "a tenant, not a deal" : Number(d.searchId) > 0 ? "a client search, not a deal" : "no deal";
  const templateId = Number(d.templateId) || null;
  let templateName: string | null = null;
  if (templateId && db) {
    const [t] = await db.select({ name: documentTemplates.name }).from(documentTemplates)
      .where(and(isNull(documentTemplates.removedAt), eq(documentTemplates.businessId, businessId), eq(documentTemplates.id, templateId))).limit(1);
    templateName = t?.name ?? null;
  }
  const blanks = Array.isArray(d.blanks) ? d.blanks : [];
  const sources = await outOfDateChecked(businessId, [d.id]);
  const stale = sources.stale.get(d.id) ?? null;
  const state = d.status === "superseded" ? replacedWord(d) : blanks.length ? `${blanks.length} still blank` : stale ? "out of date" : d.status === "ready" ? "ready" : "still a draft";
  const url = absoluteUrl(`/d/${encodeURIComponent(d.slug)}`);
  const card: ListCard = {
    kind: "list",
    title: d.title,
    rows: [
      { name: "Deal", right: deal ? deal.title : dealId ? "a deal no longer on file" : noDeal === "no deal" ? "no deal" : `no deal: filed for ${noDeal.replace(", not a deal", "")}` },
      { name: "Kind", right: wordFor(String(d.kind)) },
      { name: "Made", right: when(d.createdAt, tz) },
      { name: "State", right: state, tone: blanks.length || stale ? "gap" : d.status === "ready" ? "good" : "plain" },
      ...(stale ? [{ name: "Out of date", meta: stale.why }] : []),
      ...(sources.checked ? [] : [{ name: "Out of date", meta: "Could not be checked just now" }]),
      ...(templateName ? [{ name: "Form", right: templateName }] : []),
      ...(blanks.length ? [{ name: "Blank", meta: blanks.join(", ") }] : []),
    ],
    total: 1,
    links: [{ label: "Open it", url, primary: true, icon: "file" }, ...(deal ? [{ label: "View deal", link: `/deals/${deal.id}`, icon: "deal" as const }] : [])],
    agent: agentTypeFor("letter_of_intent"),
  };
  const lines = [
    `**${d.title}** ${deal ? `is for **${deal.title}**` : dealId ? "is for a deal no longer on file" : noDeal === "no deal" ? "is on no deal" : `is for ${noDeal}`}. Made ${when(d.createdAt, tz)}${templateName ? ` on your ${templateName}` : ""}; ${state}.`,
    ...(blanks.length ? [`Still blank: ${blanks.join(", ")}.`] : []),
    ...(stale ? [outOfDateLine(stale)] : []),
    // A LETTER'S STANDING FROM RECORDS (the owner's order 10-29, item 5): its status (sent, not sent, signed), which letter it is on its
    // deal, and each term it states against the deal's terms now. Code computes; Claude explains.
    ...(LETTER_KINDS.has(String(d.kind)) && dealId ? await letterStanding(businessId, { id: d.id, kind: String(d.kind), dealId, dealKind: deal?.kind ?? null, createdAt: d.createdAt }, tz) : []),
    // What went on it (the tester's #3706): a filled letter's own blanks with their values, kept when it was filled.
    ...(fields.length ? [(await import("../tenancyLetter")).filledSaidOf(fields as unknown[])].filter(Boolean) : []),
    ...(sources.checked ? [] : ["Whether it is out of date could not be checked just now.", "", OUT_OF_DATE_NOT_CHECKED_NOTE]),
    // A flyer's lines and page, from what was stored when it was made (the realtor's #3743).
    ...(String(d.kind) === "flyer" ? await flyerReviewOf(businessId, d.id) : []),
  ];
  return { text: replyWithCard(card, lines) ?? [...lines, `Open it: ${url}`].join("\n") };
}

// ── What is on file for a memorandum (the reading part of the old open_documents; fill_document web_form says it too) ────────

/**
 * WHAT IS ON FILE FOR A MEMORANDUM ON A DEAL (the test lane's T5 16, 10-13): the deal, its building and its latest terms, and
 * what a memorandum needs that is not on file, named, for Claude to ask him. A failed read is said, never "none".
 */
export async function memorandumOnFile(businessId: number, dealId: number): Promise<string> {
  const { propertyOfDeal } = await import("../deals");
  const { latestVersion, humanTerm, labelInSentence, LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS } = await import("../dealTerms");
  let deal: Awaited<ReturnType<typeof getDeal>>;
  let building: Awaited<ReturnType<typeof propertyOfDeal>>;
  let terms: Record<string, unknown>;
  try {
    deal = await getDeal(businessId, dealId);
    if (!deal) return `There is no deal #${dealId} on file.`;
    building = await propertyOfDeal(businessId, dealId);
    terms = ((await (await import("../listingDeals")).shownLatestOf(businessId, deal, await latestVersion(businessId, dealId, deal.kind)))?.terms ?? {}) as Record<string, unknown>;
  } catch {
    return notDone("What is on file for that deal could not be read just now.");
  }
  workedOnDeal(businessId, deal.id);
  const labels = (deal.kind === "listing_sale" || deal.kind === "buyer_rep" ? PURCHASE_FIELD_LABELS : LEASE_FIELD_LABELS) as Record<string, string>;
  const sf = building?.buildingSf ? `${building.buildingSf.toLocaleString("en-US")} SF` : "";
  const termLines = Object.entries(terms).filter(([, v]) => typeof v === "string" ? v.trim() : typeof v === "number").map(([k, v]) => `${labelInSentence(labels[k] ?? humanTerm(k))} ${String(v).trim()}`);
  const have = [building ? [building.address, building.city].filter(Boolean).join(", ") : "", building?.propertyType ?? "", sf, ...termLines].filter(Boolean);
  const lacks = [sf ? "" : "the building's size", "its income", "its expenses"].filter(Boolean);
  return [
    // parse-only: a typed deal-kind key shown with spaces
    `On file for ${deal.title} (${dealKindPhrase(deal.kind) ?? deal.kind.replace(/_/g, " ")}): ${have.length ? have.join("; ") : "nothing of the building yet"}.`,
    `Not on file for a memorandum: ${lacks.join(", ")}.`,
  ].join("\n");
}

export const DOCUMENT_VIEWS: Record<string, ViewSpec> = {
  shelf: {
    one: false, form: SHELF_FORM,
    describe: "the Documents screen: each document once (its newest draft), its deal, what is still blank, out of date or behind its deal; his own files under a deal's building with that deal's documents",
    example: { say: "which of my documents are still drafts?", args: { state: "draft" } },
    run: async (biz, _row, args, ctx) => shelf(biz, args, ctx.tz),
  },
  one: {
    one: true,
    describe: "one document: which deal it is for, its kind, when it was made, its form, what is still blank, what went on it, whether it is out of date (a flyer's printed lines too)",
    example: { say: "which deal is this LOI for?" },
    run: async (biz, row, _args, ctx) => oneDocument(biz, row!, ctx.tz),
  },
  memorandum: {
    one: false, form: { dealId: z.number().int().positive().describe("The deal the memorandum is for, by #id.") },
    describe: "what is on file for an offering memorandum on a deal (its building, its terms) and what it still lacks",
    example: { say: "what do we have for the memorandum on the Harrison listing?", args: { dealId: 41 } },
    run: async (biz, _row, args) => ({ text: await memorandumOnFile(biz, Number(args.dealId)) }),
  },
};

/**
 * WHERE THE DEAL'S LETTER STANDS (the owner's order BUILD-1030, F4): the one answer to "what about the letter", by code (letterStanding:
 * sent or not, signed or not, which version it is, each term against the deal's terms now), on the deal's newest letter. Null: the deal
 * has no letter on file.
 */
export async function openLetterOfDeal(businessId: number, input: { dealId: number }, tz: string): Promise<{ dealId: number; documentId: number; lines: string[] } | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { deliverables } = await import("../../../../drizzle/schema");
  const { and, eq, desc, inArray, notInArray } = await import("drizzle-orm");
  const [l] = await db.select({ id: deliverables.id, kind: deliverables.kind, createdAt: deliverables.createdAt }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.dealId, input.dealId), inArray(deliverables.kind, Array.from(LETTER_KINDS)), notInArray(deliverables.status, ["withdrawn", "failed"])))
    .orderBy(desc(deliverables.id)).limit(1);
  if (!l) return null;
  const { dealRec } = await import("./dealWrites");
  const deal = await dealRec(businessId, input.dealId);
  return { dealId: input.dealId, documentId: l.id, lines: await letterStanding(businessId, { id: l.id, kind: String(l.kind), dealId: input.dealId, dealKind: deal?.kind ?? null, createdAt: l.createdAt }, tz) };
}
