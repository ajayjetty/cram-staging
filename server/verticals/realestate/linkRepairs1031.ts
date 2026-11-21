/**
 * THE LINKS OF RECORDS MADE BEFORE BUILD-1031 RULE 1C AND W1, FOR THE OWNER'S YES. No model call; no word is read: every proposal is
 * from typed rows (the record of changes, his messages' times and threads, the contacts' ties).
 *  - TASKS: a task on no search, no contact and no deal, made in a turn of his (from his message to his next one, in that thread) that
 *    changed exactly one client search, is listed with that search and its client. The same turn is no proof the task was for that
 *    search (code makes tasks of its own beside his work), so each is written only for a task the owner names. A task made in a turn
 *    that changed two or more is listed with them; one that changed none is counted only.
 *  - SEARCH OWNERS: a client search whose client is a person tied to exactly one company (contactTies, the person's side) is listed with
 *    the change W1 would have made (the company the client, the person its representative). Written only for a search the owner names.
 *  - CONTACT KINDS (0200): contacts with no kind on file, counted.
 * Every write goes through the record's own store, so what it replaces is kept on the change's line (rule 5).
 */
import { getSql } from "../../db";

export type TaskLink = { taskId: number; title: string; searchIds: number[]; searchId: number | null; clientContactId: number | null };
export type OwnerMove = { searchId: number; label: string; personId: number; person: string; companyId: number; company: string };
export type LinkPlan = { unlinkedTasks: number; tasks: TaskLink[]; owners: OwnerMove[]; contactsNoKind: number; contacts: number };

/** The plan on one account. Read only. */
export async function linkPlan(businessId: number): Promise<LinkPlan> {
  const sql = await getSql();
  if (!sql) throw new Error("the database is not available just now");
  const unlinked = await sql<Array<{ id: number; title: string; at: Date | null; thread: number | null }>>`
    select t.id, t.title,
           (select c."createdAt" from "recordChanges" c where c."businessId" = ${businessId} and c.kind = 'task_facts' and c."recordId" = t.id order by c.id limit 1) as at,
           (select c."threadId" from "recordChanges" c where c."businessId" = ${businessId} and c.kind = 'task_facts' and c."recordId" = t.id order by c.id limit 1) as thread
      from tasks t
     where t."businessId" = ${businessId} and t."searchId" is null and t."contactId" is null and t."dealId" is null
     order by t.id`;
  const tasks: TaskLink[] = [];
  for (const t of unlinked) {
    if (!t.at) continue;
    // His turn: from his last message at or before the task's line to his next one, in the same thread.
    const [from] = await sql<Array<{ at: Date }>>`select "createdAt" as at from "chatMessages" where "businessId" = ${businessId} and role = 'user'
      and "threadId" is not distinct from ${t.thread} and "createdAt" <= ${t.at} order by "createdAt" desc limit 1`;
    if (!from) continue;
    const [to] = await sql<Array<{ at: Date }>>`select "createdAt" as at from "chatMessages" where "businessId" = ${businessId} and role = 'user'
      and "threadId" is not distinct from ${t.thread} and "createdAt" > ${from.at} order by "createdAt" limit 1`;
    const changed = await sql<Array<{ id: number }>>`select distinct c."recordId" as id from "recordChanges" c where c."businessId" = ${businessId}
      and c.kind = 'client_search_facts' and c."threadId" is not distinct from ${t.thread} and c."createdAt" >= ${from.at}
      and (${to?.at ?? null}::timestamptz is null or c."createdAt" < ${to?.at ?? null}::timestamptz) order by 1`;
    const ids = changed.map((r) => Number(r.id));
    if (!ids.length) continue;
    const [s] = ids.length === 1 ? await sql<Array<{ client: number | null }>>`select "clientContactId" as client from searches where id = ${ids[0]} and "businessId" = ${businessId}` : [];
    tasks.push({ taskId: t.id, title: t.title, searchIds: ids, searchId: ids.length === 1 ? ids[0] : null, clientContactId: s?.client ?? null });
  }
  const owners = await sql<OwnerMove[]>`
    select s.id as "searchId", s.label, p.id as "personId", p.name as person, co.id as "companyId", co.name as company
      from searches s
      join customers p on p.id = s."clientContactId" and p."businessId" = s."businessId" and coalesce(p.kind, 'person') = 'person'
      join "contactTies" t on t."customerId" = p.id and t."businessId" = s."businessId" and t."ofCompany" = false and t."removedAt" is null
      join customers co on co.id = t."tiedContactId" and co."deletedAt" is null and co."mergedIntoId" is null
     where s."businessId" = ${businessId} and s.status <> 'archived'
       and (select count(*) from "contactTies" x where x."customerId" = p.id and x."ofCompany" = false and x."removedAt" is null) = 1
     order by s.id`;
  const [k] = await sql<Array<{ none: number; all: number }>>`select count(*) filter (where kind is null)::int as none, count(*)::int as all
    from customers where "businessId" = ${businessId} and "deletedAt" is null and "mergedIntoId" is null`;
  return { unlinkedTasks: unlinked.length, tasks, owners: [...owners], contactsNoKind: k.none, contacts: k.all };
}

/** The plan as lines for the owner. Pure. */
export function linkLines(p: LinkPlan): string[] {
  const sure = p.tasks.filter((t) => t.searchId != null);
  const listed = p.tasks.filter((t) => t.searchId == null);
  return [
    `Tasks on no search, contact or deal (the old-shape count): ${p.unlinkedTasks}. Made in a turn that changed one client search (written only with --task <id>): ${sure.length}. In a turn that changed two or more: ${listed.length}. The rest were made in a turn that changed none.`,
    ...sure.map((t) => `- task #${t.taskId} "${t.title}": takes client search #${t.searchId}${t.clientContactId ? ` and its client, contact #${t.clientContactId}` : ""}`),
    ...listed.map((t) => `- task #${t.taskId} "${t.title}": its turn changed client searches ${t.searchIds.map((i) => `#${i}`).join(", ")}; left as it is`),
    `Client searches whose client is a person tied to one company (listed; written only with --search <id>): ${p.owners.length}.`,
    ...p.owners.map((o) => `- search #${o.searchId} "${o.label}": client ${o.person} (#${o.personId}) would become ${o.company} (#${o.companyId}), a company, with ${o.person} its representative`),
    `Contacts with no kind on file (company or person): ${p.contactsNoKind} of ${p.contacts}.`,
  ];
}

/** Writes the task links of the tasks named in `onlyTasks`, and the owner moves of the searches named in `only` (his yes). */
export async function applyLinks(businessId: number, p: LinkPlan, only: number[] = [], onlyTasks: number[] = []): Promise<{ tasks: number; searches: number }> {
  const { writeTask } = await import("../../taskStore");
  let tasks = 0, searches = 0;
  const namedTasks = new Set(onlyTasks);
  for (const t of p.tasks) {
    if (t.searchId == null || !namedTasks.has(t.taskId)) continue;
    if (await writeTask(businessId, t.taskId, { searchId: t.searchId, ...(t.clientContactId ? { contactId: t.clientContactId } : {}) }, { op: "linked", said: "linked to the client search changed in its turn (BUILD-1031 1C repair)" })) tasks++;
  }
  const named = new Set(only);
  if (named.size) {
    const { SEARCH_STORE } = await import("./entities");
    const { CONTACT_STORE } = await import("../../entities/horizontal");
    const { setEntityLink } = await import("../../contactEntities");
    const said = "the named company made the client, the person its representative (BUILD-1031 W1 repair)";
    for (const o of p.owners) {
      if (!named.has(o.searchId)) continue;
      for (const [id, kind] of [[o.companyId, "company"], [o.personId, "person"]] as const) {
        const w = await CONTACT_STORE.update(businessId, id, { kind }, { op: "kind_kept", said });
        if (!w.ok) throw new Error(`contact #${id}: ${w.refused}`);
      }
      if (!(await setEntityLink(businessId, o.personId, o.companyId, "representative", false, said, null))) throw new Error(`contact #${o.personId} could not be tied`);
      const w = await SEARCH_STORE.update(businessId, o.searchId, { clientContactId: o.companyId, label: o.company }, { op: "owner_moved", said });
      if (!w.ok) throw new Error(`search #${o.searchId}: ${w.refused}`);
      searches++;
    }
  }
  return { tasks, searches };
}
