/**
 * A CLIENT RENAMED, EVERYWHERE THEIR NAME IS KEPT (the lead, 10-07: "rename the client Marrow
 * Instruments to Marrow Industries" ended in a hand-off, because no tool could change a client's
 * name). change_record op rename on the client's search (its #id, Claude's typed `renameTo`) renames, in one
 * call, every record that carries the client's name, found by record ids, never by his sentence:
 *   - their search (the requirement note's subject and the client on its criteria line)
 *   - their contact: the contact whose whole name was the search's own name, record against record
 *   - their deals: the deals with that contact on them, where the title holds the old name
 *   - their surveys and client pages: the documents kept with the search's id
 *   - their tour calls: the calls on his list kept with the search's id
 * In a title or a stored document only the old name, exactly as the record held it, is replaced.
 * The reply names each record renamed with its id.
 */
import { resultLine } from "../../sendResult";
import { getCustomersByBusinessId, getDeliverablesByBusinessId, getTasksByBusiness } from "../../db";
import { readDocumentValues, rewriteDocument } from "./documentValues";
import { writeTask } from "../../taskStore";
import { addContact, changeContact } from "../../contacts";
import { listDeals, partiesWithNames, updateDeal } from "./deals";
import { renameSearch } from "./scoreWork";
import { nameOfSearch, type StoredSearch } from "./clientSearch";
import { namePossessive } from "../../../shared/possessive";
import { sameValue } from "../../../shared/sameValue";

/** Every exact occurrence of the record's old name in a stored value, replaced. Format only: the record's own former value. Pure. */
export function withNewName<T>(v: T, from: string, to: string): T {
  if (!from || from === to) return v;
  if (typeof v === "string") return v.split(from).join(to) as T;
  if (Array.isArray(v)) return v.map((x) => withNewName(x, from, to)) as T;
  if (v && typeof v === "object" && !(v instanceof Date)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withNewName(x, from, to)])) as T;
  return v;
}


export async function renameClient(businessId: number, search: StoredSearch, renameTo: string): Promise<string> {
  const to = renameTo.trim().slice(0, 200);
  const from = nameOfSearch(search);
  if (!to) return `Nothing was renamed.\n${resultLine({ missing: ["renameTo"] })}`;
  if (from === to) return `${from} already has that name. Nothing was renamed.`;
  const done: string[] = [];

  // EVERYTHING THAT CARRIES THE NAME IS READ FIRST, AND A READ THAT FAILS RENAMES NOTHING (the build lane's sweep, 10-10):
  // each was read softly as it went, so a failed read left the new name on some places and the old on others, unsaid.
  type Doc = { id: number; kind: string; title: string; searchId: number | null; clientName: string | null; sections: unknown };
  type Call = { id: number; title: string; description?: string | null; searchId?: number | null };
  let contacts: Array<{ id: number; name: string }>;
  let deals: Awaited<ReturnType<typeof listDeals>>;
  let docs: Doc[];
  let calls: Call[];
  let partiesOf = new Map<number, Awaited<ReturnType<typeof partiesWithNames>>>();
  try {
    [contacts, deals, docs, calls] = await Promise.all([
      getCustomersByBusinessId(businessId) as Promise<Array<{ id: number; name: string }>>,
      listDeals(businessId),
      getDeliverablesByBusinessId(businessId) as Promise<Doc[]>,
      getTasksByBusiness(businessId) as Promise<Call[]>,
    ]);
    // The contact first: the one tied to the search by its id (10-16), never found by a name.
    const hit = search.clientContactId != null ? contacts.filter((c) => c.id === search.clientContactId) : [];
    // Every deal's people, so the deals renamed are the ones the client is a party on by contactId (item 2.8: never by a title's words).
    if (hit.length === 1) partiesOf = new Map(await Promise.all(deals.map(async (d) => [d.id, await partiesWithNames(businessId, d.id)] as const)));
  } catch (e) {
    console.error(`[rename client] biz=${businessId} search ${search.id}: what carries the name could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return `What carries ${namePossessive(from)} name (their contact, deals, documents or tour calls) could not be read just now, so nothing was renamed.`;
  }
  const contact = search.clientContactId != null ? contacts.find((c) => c.id === search.clientContactId) ?? null : null;

  await renameSearch(businessId, search, to);
  done.push(`their search #${search.id}`);

  if (contact) {
    await changeContact(businessId, contact.id, { name: to });
    done.push(`their contact #${contact.id}`);
    for (const d of deals) {
      const people = partiesOf.get(d.id) ?? [];
      // parse-only: the old name's text in a title, to be replaced there; the deal is chosen by its typed party contactId
      if (!people.some((p) => p.contactId === contact.id) || !d.title.includes(from)) continue;
      await updateDeal(businessId, d.id, { title: withNewName(d.title, from, to) });
      done.push(`deal #${d.id}`);
    }
  }

  // The documents made for this search (their searchId column): the name where each keeps it, its typed values (the name
  // its cover prints, the client its page names, the needs typed on its form) and the document as it renders.
  const mineDocs = docs.filter((d) => d.searchId === search.id);
  const values = await readDocumentValues(businessId, mineDocs.map((d) => d.id), ["clientPage", "survey"]);
  for (const d of mineDocs) {
    const v = values.get(d.id) ?? {};
    const sections = withNewName(d.sections, from, to);
    const title = withNewName(d.title, from, to);
    const clientName = withNewName(d.clientName, from, to);
    const page = v.clientPage ? { client: withNewName(v.clientPage.client ?? null, from, to) } : undefined;
    const survey = v.survey ? { criteria: withNewName(v.survey.criteria ?? null, from, to) } : undefined;
    if (sameValue([sections, title, clientName, page?.client ?? null, survey?.criteria ?? null], [d.sections, d.title, d.clientName, v.clientPage?.client ?? null, v.survey?.criteria ?? null])) continue;
    await rewriteDocument(businessId, d.id, { sections, title, clientName }, { ...(page ? { clientPage: page } : {}), ...(survey ? { survey } : {}) });
    done.push(`${d.kind === "client_page" ? "client page" : d.kind === "availability_survey" ? "survey" : "document"} #${d.id}`);
  }

  for (const t of calls) {
    if (t.searchId !== search.id) continue;
    const title = withNewName(t.title, from, to);
    const description = withNewName(t.description ?? null, from, to);
    if (title === t.title && description === (t.description ?? null)) continue;
    await writeTask(businessId, t.id, { title, description }, { op: "rename" });
    done.push(`tour call #${t.id}`);
  }

  console.log(`[rename] biz=${businessId} ${from} -> ${to}: ${done.join(", ")}`);
  return `${from} is now **${to}**. Renamed: ${done.join("; ")}.`
    + (contact ? "" : `\n\nNo contact is tied to ${namePossessive(from)} search, so no contact or deal was renamed.`);
}
