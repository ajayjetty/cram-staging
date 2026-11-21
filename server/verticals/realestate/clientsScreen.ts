/**
 * THE CLIENTS TAB (New feature 89; the owner, 10-04: "let's add that search thing also, so that
 * they can see the client searches").
 *
 * EVERY CLIENT IS ON IT (the pictures of 10-10: a tenant-rep client and a buyer with open deals were not, because
 * only a client with a search on file was listed). A client is whoever he acts for: someone with a search, and
 * anyone who is his client on an open deal (the tenant on a tenant rep, the buyer on a buyer rep, the landlord or
 * seller on a listing). Each with what is open for them. Who is his client on a deal is read from the deal's own
 * side and the person's role on it (peopleSides.ts), never from a name's words.
 *
 * Every client he is finding space for, newest first, read from what is already kept: the
 * client's needs (a client search), the ranking kept for it, the survey and the client page made
 * for it, a tour planned for it, and an open deal with the client on it. Who has the client, when
 * several people share the account. Nothing is stored here and nothing changes: the tab reads.
 */

import { dealKindSaid } from "../../../shared/dealWords";
import { inArray } from "drizzle-orm";
import { deliverables } from "../../../drizzle/schema";
import { DOCUMENT_SEARCHES } from "../../entities/horizontal/document";
import { getTasksByBusiness } from "../../db";
import { peopleNames } from "../../people";
import { nameOfSearch } from "./clientSearch";
import { listDeals, partiesByDeal } from "./deals";
import { partySide } from "./peopleSides";
import { readKept } from "./rankingKept";
import { readRequirement, requirementRows } from "./requirement";
import { listSearchesStrict, readingOfSearch } from "./scoreWork";
import { searchHolderOf } from "./teamHolders";
import { dealOpen } from "./entities/deal";

export type ClientRow = {
  id: number;
  name: string;
  /** What they need, one line: size, rent, towns, the musts. */
  needs: string;
  /** Each need as its own row, for the panel. */
  needRows: Array<{ label: string; value: string; must: boolean }>;
  /** Where they stand, in plain words. */
  stage: "needs only" | "ranked" | "survey made" | "tour planned" | "client page made" | "deal open";
  touchedAt: number;
  holder: string | null;
  ranking: { count: number; at: string; files: string } | null;
  survey: { title: string; url: string } | null;
  page: { title: string; url: string } | null;
  tour: boolean;
  deal: { id: number; title: string; stage: string } | null;
  /** Every open deal they are his client on, newest first (`deal` is the first of them). */
  deals: Array<{ id: number; title: string; stage: string; kind: string }>;
  /** The notes he linked to this search (#3555). */
  linkedNotes?: string[];
  /** The person this client is (customers.id), when one is on file: the row opens their one card (Stable 1.0 item 1). An added field. */
  contactId?: number | null;
};

/** A kind of deal in his words, for the line of what a client has open. */

/** What a client with no search on file has open, one line: "Tenant rep: 15 Pelican Wharf (negotiating)". Pure. */
export function openSaid(deals: ClientRow["deals"]): string {
  return deals.map((d) => `${dealKindSaid(d.kind) ?? d.kind.replace(/_/g, " ")}: ${d.title} (${d.stage})`).join(" · "); // parse-only: our own enum key shown as words
}

/** Where a client stands, from what has been made for them: the furthest piece. Pure. */
export function stageOf(r: Pick<ClientRow, "ranking" | "survey" | "page" | "tour" | "deal">): ClientRow["stage"] {
  if (r.deal) return "deal open";
  if (r.page) return "client page made";
  if (r.tour) return "tour planned";
  if (r.survey) return "survey made";
  if (r.ranking) return "ranked";
  return "needs only";
}

const same = (a: string | null | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();

/** A part of the Clients list that is read on its own, and named when it could not be read. */
export type ClientPart = "searches" | "made" | "tours" | "deals" | "ranking" | "holder" | "notes";

/** Every client, every read strict: any part unreadable throws. For a caller that must have all of it or nothing. */
export async function clientsForScreen(businessId: number): Promise<ClientRow[]> {
  return (await readClients(businessId, true)).rows;
}

/**
 * The Clients screen's own read: the rows, and the parts that could not be read just now (the desk, 10-10: one
 * part unreadable keeps what was read and names the part; it does not take the whole list, and it is never shown
 * as none). With the searches unreadable the clients on an open deal are still listed; with the deals unreadable
 * the clients with a search are; the screen says which part is missing.
 */
export async function clientsWithParts(businessId: number): Promise<{ rows: ClientRow[]; notRead: ClientPart[] }> {
  return readClients(businessId, false);
}

async function readClients(businessId: number, strict: boolean): Promise<{ rows: ClientRow[]; notRead: ClientPart[] }> {
  // A READ THAT FAILS IS NOT "NONE" (the desk, 10-10: each read below used to be swallowed, so a failed read of the
  // deals showed every client at "needs only" and left out everyone who has only a deal, with nothing saying a read
  // failed). Each read is strict; one that fails either throws (strict) or is named in `notRead`.
  const notRead: ClientPart[] = [];
  const part = <T,>(name: ClientPart, p: Promise<T>, empty: T): Promise<T> => p.catch((e: unknown) => {
    if (strict) throw e;
    if (!notRead.includes(name)) notRead.push(name); // parse-only: membership in a typed list, our own keys or ids
    console.error(`[clients] biz=${businessId} the ${name} could not be read: ${(e as Error)?.message ?? String(e)}`);
    return empty;
  });
  // Strictly: listSearches answers "none" when its read fails, which left every client with a search off the list.
  const searches = await part("searches", listSearchesStrict(businessId), [] as Awaited<ReturnType<typeof listSearchesStrict>>);
  // The newest survey and client page made for each search, through the document's contract (its named view DOCUMENT_SEARCHES).
  const docsRead = DOCUMENT_SEARCHES.rows(businessId, [inArray(deliverables.kind, ["availability_survey", "client_page"])]);
  const docs = await part("made", docsRead, [] as Awaited<typeof docsRead>);
  const newest = (searchId: number, kind: string) => docs
    .filter((d) => d.kind === kind && d.status !== "withdrawn" && d.status !== "failed" && d.searchId === searchId && d.slug)
    .sort((a, b) => b.id - a.id)[0] ?? null;

  // A tour planned for a search: its task carries the search's id.
  const tasks = (await part("tours", getTasksByBusiness(businessId) as Promise<unknown[]>, [])) as Array<{ searchId?: number | null; status?: string }>;
  const toured = new Set<number>();
  for (const t of tasks) if (t.searchId != null) toured.add(t.searchId);

  // An open deal with the client on it, by the client's name.
  // The deals and who is on them are one part: with either unreadable no client shows a deal, and the part is named.
  const dealsRead = (async () => {
    const open = (await listDeals(businessId)).filter((d) => dealOpen(d)) as Array<{ id: number; title: string; stage: string; kind: string; side: string | null; updatedAt?: Date | string | null }>;
    return { open, parties: await partiesByDeal(businessId, open.map((d) => d.id)) };
  })();
  const { open, parties } = await part("deals", dealsRead, { open: [], parties: new Map() } as Awaited<typeof dealsRead>);
  type Party = { name: string | null; role: string; contactId: number | null };
  const partiesOf = (dealId: number) => (parties.get(dealId) ?? []) as Party[];
  const asRow = (d: (typeof open)[number]) => ({ id: d.id, title: d.title, stage: d.stage.replace(/_/g, " "), kind: d.kind }); // parse-only: our own enum key shown as words

  // Who has each client.
  // Who has it is read with each search, through its store (G3.11); the people's names are their own read.
  const people = await part("holder", peopleNames(businessId), { holder: null, names: new Map<number, string>() } as Awaited<ReturnType<typeof peopleNames>>);

  const out: ClientRow[] = [];
  for (const s of searches) {
    const name = nameOfSearch(s);
    const rows = requirementRows(readingOfSearch(s));
    const kept = await part("ranking", readKept(businessId, s.id), null);
    const survey = newest(s.id, "availability_survey");
    const page = newest(s.id, "client_page");
    // The deals these needs are for, by ids (10-16): the deal the search is tied to, and any open deal with the
    // search's client on it by their contact id. Never by a name.
    const theirs = open.filter((d) => s.dealId === d.id || (s.clientContactId != null && partiesOf(d.id).some((p) => p.contactId === s.clientContactId)));
    const deal = theirs[0];
    const row: Omit<ClientRow, "stage"> = {
      id: s.id, name, contactId: s.clientContactId ?? null,
      needs: rows.map((r) => `${r.label} ${r.value}${r.mustHave ? " (must)" : ""}`).join(" · ") || "no needs read yet",
      needRows: rows.map((r) => ({ label: r.label, value: r.value, must: r.mustHave })),
      touchedAt: s.touchedAt,
      holder: people && people.names.size > 1 ? searchHolderOf(s.assignedTo, s.createdBy, people).who : null,
      ranking: kept ? { count: kept.rows.length, at: kept.at, files: kept.files } : null,
      survey: survey ? { title: survey.title, url: `/d/${survey.slug}` } : null,
      page: page ? { title: page.title, url: `/d/${page.slug}` } : null,
      tour: toured.has(s.id),
      deal: deal ? { id: deal.id, title: deal.title, stage: deal.stage.replace(/_/g, " ") } : null, // parse-only: our own enum key shown as words
      deals: theirs.map(asRow),
      ...await (async () => { const n = await part("notes", (await import("./noteLinks")).linkedNotes(businessId, { searchId: s.id }), [] as Awaited<ReturnType<typeof import("./noteLinks").linkedNotes>>); return n.length ? { linkedNotes: n.map((x) => x.body) } : {}; })(),
    };
    out.push({ ...row, stage: stageOf(row) });
  }

  // HIS CLIENT ON AN OPEN DEAL, WITH NO SEARCH ON FILE: listed too, with the deals they are on. One row a person
  // (by the contact on file, else by the name), never a second row for someone a search already lists.
  // A search already lists them: by their contact id on it, else by the name as before.
  const listed = (name: string, contactId?: number | null) => (contactId != null && searches.some((s) => s.clientContactId === contactId)) || out.some((r) => same(r.name, name));
  const byPerson = new Map<string, { name: string; contactId: number | null; deals: typeof open }>();
  for (const d of open) {
    for (const p of partiesOf(d.id)) {
      const name = (p.name ?? "").trim();
      if (!name || partySide(d.side, p.role) !== "your client" || listed(name, p.contactId)) continue;
      const key = p.contactId ? `c${p.contactId}` : `n${name.toLowerCase()}`;
      const at = byPerson.get(key) ?? { name, contactId: p.contactId ?? null, deals: [] };
      if (!at.deals.some((x) => x.id === d.id)) at.deals.push(d);
      byPerson.set(key, at);
    }
  }
  for (const c of Array.from(byPerson.values())) {
    const deals = c.deals.map(asRow);
    const touched = Math.max(0, ...c.deals.map((d) => { const t = d.updatedAt ? new Date(d.updatedAt as never).getTime() : 0; return Number.isNaN(t) ? 0 : t; }));
    out.push({
      // Not a search's id: a number below zero, the contact's own when one is on file, so a row's key never meets a search's.
      id: c.contactId ? -c.contactId : -(1_000_000_000 + c.deals[0].id),
      name: c.name, contactId: c.contactId ?? null, needs: openSaid(deals), needRows: [], stage: "deal open", touchedAt: touched, holder: null,
      ranking: null, survey: null, page: null, tour: false, deal: { id: deals[0].id, title: deals[0].title, stage: deals[0].stage }, deals,
    });
  }
  return { rows: out.sort((a, b) => b.touchedAt - a.touchedAt), notRead };
}
