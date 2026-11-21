/**
 * ONE CARD FOR ANYONE HE KNOWS (Stable 1.0 item 1, the owner's check on 36, 10-28: a customer opened as raw contact fields, "name as
 * printed" and a "Not stated" list of internal fields, "email allowed: yes" beside "Can email: No email on file", and the chat's
 * "Now" line inside it). Read from his records alone, no model call, in this order: who they are, permission to email or text, what
 * they need, their deals, tasks, documents and history. Plain words and figures; no field's key, no "not stated" list, and a
 * section with nothing in it is left out. The web's Customers and Clients panels and the phone's person screen draw this one card.
 *
 * Who they are reads their roles from the one roles view (answers.v_contact_roles, migration 0181; the desk 10-28: one place per rule):
 * the deals they are on (a company's person as its contact), the buildings they own, their tenancies, the companies they are of. The
 * deals' own facts, their client's searches, leads, tasks and documents are read through each record's store.
 * Permission: no permission record exists yet (consent is not built), so a yes is never said from a default: "no permission on file",
 * or "said no on <day>" where an opt-out is stored (customers.emailOptOutAt, smsOptOutAt).
 */
import { sql, type SQL } from "drizzle-orm";
import { dealKindSaid } from "../shared/dealWords";
import { inList } from "./inList";
import { getDb } from "./db";
import { contactTypeOf, type ContactType, type RoleFact } from "../shared/contactType";
import { isEndedStage } from "../shared/dealStage";
import { nameWithoutDashes } from "../shared/noDashes";

import { asksOf, type CardLine, type CardSection, type ContactCard } from "../shared/contactCard";
import { dealOpen } from "./verticals/realestate/entities/deal";
export type { CardLine, CardSection, ContactCard };

/** What the card is made from: typed facts read from his records (contactCardParts), nothing worded. */
export type CardParts = {
  id: number; name: string; contactType: string | null; company: string | null;
  /** His labels on them, as he wrote them, each once whatever its case (customers.tagList); never removed from the record. */
  tags: string[];
  email: string | null; phone: string | null; address: string | null;
  emailOptOutAt: Date | null; smsOptOutAt: Date | null;
  /** forCompany: on the deal as the contact of their company, which holds the role (the roles view's rule, 0181). */
  deals: Array<{ id: number; title: string; kind: string; stage: string; outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null; role: string; clientRole: string | null; forCompany: string | null; nextStep: string | null; nextStepAt: Date | null; neededBy: string | null }>;
  /** A person's companies (of: false, "owner at <client>"), or a company's people (of: true), each tie read one way (contactTies ofCompany false). */
  ties: Array<{ name: string; role: string | null; of: boolean }>;
  buildings: Array<{ address: string }>;
  tenancies: Array<{ where: string; status: string | null; endsOn: string | null }>;
  leads: Array<{ open: boolean; need: string | null }>;
  searches: Array<{ id: number; open: boolean; label: string | null; needs: Array<{ label: string; value: string; must: boolean }>; ranked: number | null; rankedAt: string | null;
    /** The client's use, as said (searches.useWords), and its typed kind of space (searches.kindKeys, the one typed field). */
    uses: string[]; kinds: string[] }>;
  tasks: Array<{ title: string; done: boolean; dueOn: string | null; doneAt: Date | null }>;
  documents: Array<{ title: string; kind: string; url: string | null; outOfDateAt: Date | null; madeAt: Date;
    /** Out of date by the app's own judge (documentSources.ts outOfDateChecked: a letter behind its deal, a survey behind a newer report
     *  or a changed requirement): why; null when current; "unchecked" when the check could not be made. */
    stale: string | null | "unchecked" }>;
  history: Array<{ at: Date; op: string; kind: string; tags?: string[] | null; /** A line of the client's own history (a tour, a round, a booking), as said. */ text?: string;
    /** Its order among lines of the same moment (a round's number): rounds kept in one moment read newest first. */ seq?: number }>;
};

/** A deal kind and a role in his words. */
const ROLE_WORDS: Record<string, string> = { landlord: "landlord", tenant: "tenant", buyer: "buyer", seller: "seller", co_broker: "listing broker", vendor: "vendor", attorney: "attorney", lender: "lender", title: "title", escrow: "escrow", city: "city", prospect: "prospect", other: "on the deal" };
/** A record of changes' operation in his words, for the history (an operation not listed reads "changed"). */
const DOC_WORDS: Record<string, string> = { loi: "Letter of intent", availability_survey: "Survey", client_page: "Client page", lease: "Lease", listing_package: "Listing package", bov: "Opinion of value", tour_plan: "Tour plan" };
const OP_WORDS: Record<string, string> = { add: "added to your contacts", create: "added to your contacts", import: "imported from a file", tags: "tags changed", tie: "tied to a company", untie: "untied from a company", merge: "a duplicate folded in", update: "details changed", edit: "details changed", open: "a deal opened", open_deal: "a deal opened" };
// parse-only: our own enum key shown as words
const words = (k: string) => k.replace(/_/g, " ");
/** The first letter made a capital (a sentence's start). Pure. */
const upFirst = (w: string) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w);
const day = (d: Date | string | null | undefined, tz: string): string => {
  if (!d) return "";
  const v = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`) : new Date(d); // parse-only: a stored day
  return Number.isNaN(v.getTime()) ? "" : v.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: tz });
};

/** The roles they hold, as the type rule reads them. Pure. */
export function rolesOf(p: CardParts): RoleFact[] {
  return [
    ...p.deals.map((d) => ({ on: "deal" as const, role: d.role, clientRole: d.clientRole, ended: isEndedStage(d.stage) })),
    ...p.searches.map((s) => ({ on: "search" as const, open: s.open })),
    ...p.buildings.map(() => ({ on: "building" as const })),
    ...p.tenancies.map(() => ({ on: "tenancy" as const })),
    ...p.leads.map((l) => ({ on: "lead" as const, open: l.open })),
  ];
}

/** The card from its parts: every section in its order, a section with no line left out. Pure. */
export function cardOf(p: CardParts, tz: string): ContactCard {
  const type = contactTypeOf(rolesOf(p), p.contactType);
  const who: CardLine[] = [
    ...(type ? [{ text: type.charAt(0).toUpperCase() + type.slice(1) }] : []),
    ...p.deals.map((d) => ({ text: d.forCompany ? `Contact for ${d.forCompany} on ${d.title}` : `${upFirst(ROLE_WORDS[d.role] ?? words(d.role))} on ${d.title}`, ...(isEndedStage(d.stage) ? { right: "ended" } : {}) })),
    ...p.buildings.map((b) => ({ text: `Owns ${b.address}` })),
    ...p.tenancies.map((t) => ({ text: `Tenant at ${t.where}`, ...(t.endsOn ? { right: `lease ends ${day(t.endsOn, tz)}` } : {}) })),
    ...(p.company ? [{ text: p.company }] : []),
    ...p.ties.map((t) => ({ text: t.of ? `${t.name}${t.role ? `, ${words(t.role)}` : ""}` : `${t.role ? `${upFirst(words(t.role))} at` : "At"} ${t.name}` })),
    ...(p.phone ? [{ text: p.phone }] : []),
    ...(p.email ? [{ text: p.email }] : []),
    ...(p.address ? [{ text: p.address }] : []),
    ...(p.tags.length ? [{ text: `Tags: ${p.tags.join(", ")}` }] : []),
  ];
  const permission: CardLine[] = [
    { text: p.emailOptOutAt ? `Email: said no on ${day(p.emailOptOutAt, tz)}` : "Email: no permission on file" },
    { text: p.smsOptOutAt ? `Texts: said no on ${day(p.smsOptOutAt, tz)}` : "Texts: no permission on file" },
  ];
  const requirements: CardLine[] = p.searches.filter((s) => s.open).flatMap((s) => [
    ...s.needs.map((n) => ({ text: `${n.label} ${n.value}`, ...(n.must ? { right: "must" } : {}) })),
    // THE CLIENT'S USE (the owner's order 10-29, item 1): as said, with its typed kind of space when it is on file (searches.kindKeys).
    ...(s.uses.length || s.kinds.length ? [{ text: `Use: ${s.uses.length ? s.uses.join(" or ") : s.kinds.join(" or ")}`, ...(s.kinds.length && s.uses.length ? { detail: `${s.kinds.join(" or ")} space` } : {}) }] : []),
    ...(s.ranked != null ? [{ text: `${s.ranked} spaces ranked`, right: day(s.rankedAt, tz) }] : []),
  ]);
  const deals: CardLine[] = p.deals.filter((d) => dealOpen(d)).map((d) => ({
    text: d.title,
    detail: [dealKindSaid(d.kind) ?? words(d.kind), words(d.stage), d.nextStep ? `next: ${d.nextStep}${d.nextStepAt ? ` ${day(d.nextStepAt, tz)}` : ""}` : null].filter(Boolean).join(", "),
    ...(d.neededBy ? { right: `needed by ${day(d.neededBy, tz)}` } : {}),
    dealId: d.id,
  }));
  const tasks: CardLine[] = [...p.tasks.filter((t) => !t.done), ...p.tasks.filter((t) => t.done)].map((t) => ({
    text: t.title, ...(t.done ? { right: `done ${day(t.doneAt, tz)}`.trim() } : t.dueOn ? { right: `due ${day(t.dueOn, tz)}` } : {}),
  }));
  const documents: CardLine[] = p.documents.map((d) => ({
    // resolver-ok: a document title's wording for display, not a record found by name
    text: d.title, ...(d.title.toLowerCase().startsWith((DOC_WORDS[d.kind] ?? words(d.kind)).toLowerCase()) ? {} : { detail: DOC_WORDS[d.kind] ?? words(d.kind) }), right: day(d.madeAt, tz), ...(d.url ? { url: d.url } : {}),
    // OUT OF DATE BY THE APP'S OWN JUDGE (the owner's order 10-29, item 1): a survey behind a newer report is flagged as a letter is.
    ...(d.stale === "unchecked" ? { flag: "whether it is out of date could not be checked just now" } : d.stale ? { flag: `out of date: ${d.stale}` } : d.outOfDateAt ? { flag: `out of date since ${day(d.outOfDateAt, tz)}` } : {}),
  }));
  const history: CardLine[] = p.history.map((h) => ({
    text: h.text ?? (h.op === "tags" && h.tags?.length ? `Tags: ${h.tags.join(", ")}` : upFirst(OP_WORDS[h.op] ?? "changed")),
    right: day(h.at, tz),
  })).filter((l, i, all) => !i || l.text !== all[i - 1].text || l.right !== all[i - 1].right);
  const sections: CardSection[] = ([
    { key: "who", title: "Who", lines: who },
    { key: "permission", title: "Permission to contact", lines: permission },
    { key: "requirements", title: "What they need", lines: requirements },
    { key: "deals", title: "Deals", lines: deals },
    { key: "tasks", title: "Tasks", lines: tasks },
    { key: "documents", title: "Documents", lines: documents },
    { key: "history", title: "History", lines: history },
  ] as CardSection[]).filter((s) => s.lines.length)
    // NO DASH ON SCREEN (rule 9; the desk 10-28): every line of the card is a record's name or the card's own words, so each goes through
    // the name rule (shared/noDashes.ts nameWithoutDashes): a deal's or a document's name Claude wrote with a dash reads with a comma; the
    // stored names are untouched. The asks are chosen from these lines.
    .map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l, text: nameWithoutDashes(l.text), ...(l.detail ? { detail: nameWithoutDashes(l.detail) } : {}), ...(l.right ? { right: nameWithoutDashes(l.right) } : {}), ...(l.flag ? { flag: nameWithoutDashes(l.flag) } : {}) })) }));
  const open = p.deals.filter((d) => dealOpen(d)).length;
  const card = { id: p.id, name: p.name, type, subtitle: [type, open ? `${open} open ${open === 1 ? "deal" : "deals"}` : null].filter(Boolean).join(", "), sections };
  return { ...card, asks: asksOf(card) };
}

type Row = Record<string, unknown>;
/** His tags, each once: two that differ only in case are one, said as he first wrote it ("Past Client", "past client"). Pure. */
export function tagsOnce(v: unknown): string[] {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).map((t) => String(t).trim()).filter((t) => t && !seen.has(t.toLowerCase()) && !!seen.add(t.toLowerCase()));
}
const str = (v: unknown): string | null => (v == null || v === "" ? null : String(v));
const dateOf = (v: unknown): Date | null => (v ? new Date(v as string) : null);

/** The client's role for each deal kind (vocabularies CLIENT_ROLE). */
async function clientRoles(): Promise<Record<string, string>> {
  return (await import("./verticals/realestate/entities/vocabularies")).CLIENT_ROLE as Record<string, string>;
}
/** A contract by its name, from the stores made (each read below goes through its record's own store). */
async function contract(name: string) {
  // The stores are made as their modules load: the horizontal ones with the module registry, the trade's with its entities.
  await import("./verticalModule");
  await import("./verticals/realestate/entities");
  const c = (await import("./entities/store")).contractNamed(name);
  if (!c) throw new Error(`the ${name} records could not be read: no store`);
  return c;
}
const read = async (name: string, businessId: number, filter: Record<string, unknown>, where: SQL[] = []): Promise<Row[]> =>
  (await import("./entities/store")).rowsOf<Row>(await contract(name), businessId, filter, { where });

/** One row of the roles view (answers.v_contact_roles, migration 0181): one role a contact holds, on the relationship it is of. */
export type ViewRole = {
  contact_id: number; contact_name: string; role: string; for_role: string | null; for_contact_id: number | null; for_contact_name: string | null;
  on_kind: "deal" | "building" | "tenancy" | "company"; on_id: number; on_label: string | null; is_primary: boolean | null;
  deal_kind: string | null; deal_stage: string | null; deal_archived: boolean | null; tenancy_status: string | null; started_at: string | null; ended_at: string | null;
};
/**
 * THE ROLES, FROM THE ONE ROLES VIEW (the desk 10-28: one place per rule; answers.v_contact_roles reads every role each contact holds, a
 * company's person on its deal as its contact). Read as Claude's SQL is read, behind the account wall (answers/querySql.ts), in pages by
 * contact so no person is cut; `where` is our own SQL over the view's typed columns with whole numbers only. A refusal or a failure throws.
 */
async function viewRoles(businessId: number, where: string): Promise<ViewRole[]> {
  const { execQuerySql } = await import("./answers/querySql");
  const out: ViewRole[] = [];
  let after = 0;
  for (;;) {
    const got = await execQuerySql(businessId, `SELECT * FROM v_contact_roles WHERE (${where}) AND contact_id > ${after} ORDER BY contact_id, on_kind, on_id`);
    if ("refused" in got) throw new Error(`the roles could not be read: ${got.refused.join("; ")}`);
    if ("failed" in got) throw new Error(`the roles could not be read: ${got.failed}`);
    const rows = got.rows as unknown as ViewRole[];
    if (!got.more) { out.push(...rows); return out; }
    // A page that ends inside one contact's rows: that contact is read whole with the next page.
    const last = rows[rows.length - 1].contact_id;
    const whole = rows.filter((r) => r.contact_id !== last);
    if (!whole.length) throw new Error(`the roles could not be read: contact ${last} holds more roles than one answer takes`);
    out.push(...whole);
    after = whole[whole.length - 1].contact_id;
  }
}
/** A role of the view as the type rule reads it: a company's contact on its deal holds the company's role there. Pure. */
export function roleFactOf(r: ViewRole, clientRole: Record<string, string>): RoleFact | null {
  if (r.on_kind === "deal") return r.deal_archived ? null : { on: "deal", role: r.for_role ?? r.role, clientRole: clientRole[String(r.deal_kind)] ?? null, ended: isEndedStage(r.deal_stage) };
  if (r.on_kind === "building") return r.role === "owner" ? { on: "building" } : null;
  if (r.on_kind === "tenancy") return { on: "tenancy" };
  return null;
}

/** The card's parts, read from his records through each record's store, by the person's #id. */
export async function contactCardParts(businessId: number, contactId: number): Promise<CardParts | null> {
  const store = await import("./entities/store");
  const c = await store.rowOf<Row>(await contract("contact"), businessId, contactId);
  if (!c || c.deletedAt || c.mergedIntoId) return null;
  const roleOf = await clientRoles();
  const { customers, deals, deliverables } = await import("../drizzle/schema");
  const roles = await viewRoles(businessId, `contact_id = ${contactId} OR (on_kind = 'company' AND on_id = ${contactId})`);
  const mineRoles = roles.filter((r) => r.contact_id === contactId);
  const dealRolesOf = mineRoles.filter((r) => r.on_kind === "deal" && !r.deal_archived);
  const dealIds = Array.from(new Set(dealRolesOf.map((r) => Number(r.on_id))));
  const { dealRowsOf } = await import("./verticals/realestate/deals");
  // Each deal's own facts (its next step through the deal contract's read, the day the client needs it by), through its store.
  const dealRows = dealIds.length ? await dealRowsOf(businessId, {}, [inList(deals.id, dealIds)]) as unknown as Row[] : [];
  const leads = await read("lead", businessId, { contactId: [contactId] });
  const searches: CardParts["searches"] = [];
  const { listSearchesStrict, readingOfSearch } = await import("./verticals/realestate/scoreWork");
  const mine = (await listSearchesStrict(businessId)).filter((x) => (x as { clientContactId?: number | null }).clientContactId === contactId);
  if (mine.length) {
    const { requirementRows } = await import("./verticals/realestate/requirement");
    const { readKept } = await import("./verticals/realestate/rankingKept");
    for (const s of mine) {
      const kept = await readKept(businessId, s.id);
      searches.push({ id: s.id, open: (s as { status?: string }).status !== "archived", label: (s as { label?: string | null }).label ?? null,
        needs: requirementRows(readingOfSearch(s)).map((n) => ({ label: n.label, value: n.value, must: n.mustHave })), ranked: kept ? kept.rows.length : null, rankedAt: kept?.at ?? null,
        // The search's typed facts as its columns hold them (StoredSearch.typed: uses is searches.useWords, kinds is searches.kindKeys).
        uses: listOf(s.typed?.uses), kinds: listOf(s.typed?.kinds) });
    }
  }
  const taskRows = [...await read("task", businessId, { contactId: [contactId] }), ...(dealIds.length ? await read("task", businessId, { dealId: dealIds }) : [])];
  const tasks = Array.from(new Map(taskRows.filter((t) => t.status !== "merged" && !t.mergedIntoId).map((t) => [Number(t.id), t])).values())
    // rule4-ok: a sort key only: a task with no due date orders by when it was made; no value shown
    .sort((a, b) => (dateOf(b.dueAt ?? b.createdAt)?.getTime() ?? 0) - (dateOf(a.dueAt ?? a.createdAt)?.getTime() ?? 0)).slice(0, 25);
  const searchIds = searches.map((s) => s.id);
  const docRows = [...await read("document", businessId, { contactId: [contactId] }), ...(dealIds.length ? await read("document", businessId, { dealId: dealIds }) : []),
    ...(searchIds.length ? await read("document", businessId, {}, [inList(deliverables.searchId, searchIds)]) : [])];
  const documents = Array.from(new Map(docRows.filter((d) => !d.withdrawnAt && !d.supersededAt).map((d) => [Number(d.id), d])).values())
    .sort((a, b) => (dateOf(b.createdAt)?.getTime() ?? 0) - (dateOf(a.createdAt)?.getTime() ?? 0)).slice(0, 25);
  // The record of changes is the system's own log (systemTables.ts), read here for this person's lines only.
  const db = await getDb();
  if (!db) throw new Error("the database could not be reached");
  const history = rowsOfResult(await db.execute(sql`select "createdAt" as at, op, kind, after from "recordChanges" where "businessId" = ${businessId} and "recordId" = ${contactId} and kind in ('customer', 'contact') and status = 'applied' order by id desc limit 10`));
  // THE CLIENT'S OWN HISTORY BESIDE THE CONTACT'S CHANGES (the owner's order 10-29, item 1): on each of their deals, each tour (a showing
  // held or booked, with its feedback as recorded) and each round of terms (whose, its base rate); and each booking of theirs or of
  // the people tied to them. Typed statuses, days and terms only.
  const told = await clientHistory(businessId, contactId, dealIds, roles.filter((r) => r.on_kind === "company" && r.on_id === contactId && r.contact_id !== contactId).map((r) => r.contact_id));
  const { outOfDateChecked } = await import("./verticals/realestate/documentSources");
  const judged = await outOfDateChecked(businessId, documents.map((d) => Number(d.id)));
  const byId = new Map(dealRows.map((d) => [Number(d.id), d]));
  return {
    id: Number(c.id), name: String(c.name), contactType: str(c.contactType), company: str(c.company), tags: tagsOnce(c.tags),
    email: str(c.email), phone: str(c.phone), address: str(c.address), emailOptOutAt: dateOf(c.emailOptOutAt), smsOptOutAt: dateOf(c.smsOptOutAt),
    deals: dealRolesOf.flatMap((r) => {
      const d = byId.get(Number(r.on_id));
      if (!d) return [];
      return [{ id: Number(d.id), title: String(d.title), kind: String(d.kind), stage: String(d.stage), outcome: str(d.outcome), archivedAt: dateOf(d.archivedAt), deletedAt: dateOf(d.deletedAt), role: r.for_role ?? r.role, clientRole: roleOf[String(d.kind)] ?? null,
        forCompany: r.for_contact_name ?? null, nextStep: str(d.nextStep), nextStepAt: dateOf(d.nextStepAt), neededBy: str(d.clientNeedsBy) }];
    }),
    ties: [...mineRoles.filter((r) => r.on_kind === "company").map((r) => ({ name: String(r.on_label ?? ""), role: r.role === "of_company" ? null : r.role, of: false })),
      ...roles.filter((r) => r.on_kind === "company" && r.on_id === contactId && r.contact_id !== contactId).map((r) => ({ name: r.contact_name, role: r.role === "of_company" ? null : r.role, of: true }))].filter((t) => t.name),
    buildings: mineRoles.filter((r) => r.on_kind === "building" && r.role === "owner").map((r) => ({ address: String(r.on_label ?? "") })),
    tenancies: mineRoles.filter((r) => r.on_kind === "tenancy").map((r) => ({ where: String(r.on_label ?? ""), status: r.tenancy_status, endsOn: r.ended_at ? String(r.ended_at).slice(0, 10) : null })),
    leads: leads.map((l) => ({ open: l.step !== "signed" && l.step !== "lost", need: str(l.need) })),
    searches,
    tasks: tasks.map((t) => ({ title: String(t.title), done: t.status === "done", dueOn: str(t.dueDay) ?? (t.dueAt ? new Date(t.dueAt as string).toISOString().slice(0, 10) : null), doneAt: dateOf(t.completedAt) })),
    documents: documents.map((d) => ({ title: String(d.title), kind: String(d.kind), url: d.slug ? `/d/${d.slug}` : null, outOfDateAt: dateOf(d.outOfDateAt), madeAt: new Date(d.createdAt as string),
      stale: !judged.checked ? "unchecked" as const : judged.stale.get(Number(d.id))?.why ?? null })),
    history: ([...told, ...history.map((h) => ({ at: new Date(h.at as string), op: String(h.op), kind: String(h.kind), tags: Array.isArray((h.after as { tags?: unknown } | null)?.tags) ? ((h.after as { tags: unknown[] }).tags.map(String)) : null }))] as CardParts["history"])
      .sort((a, b) => b.at.getTime() - a.at.getTime() || (b.seq ?? 0) - (a.seq ?? 0)),
  };
}

/** A typed list as kept, its blanks left out. Pure. */
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : []);

/**
 * THE CLIENT'S OWN HISTORY (the owner's order 10-29, item 1): on each of their deals, each tour (a showing held, or booked, with its feedback
 * as recorded) and each round of terms (whose, and its base rate as kept); each booking of theirs or of their people, scheduled or done. Each
 * a line with its day, from typed records. A part that cannot be read throws (the card says it could not be read, never "no history").
 */
async function clientHistory(businessId: number, contactId: number, dealIds: number[], people: number[]): Promise<Array<{ at: Date; op: string; kind: string; text: string; seq?: number }>> {
  const out: Array<{ at: Date; op: string; kind: string; text: string; seq?: number }> = [];
  const { dealRec, roundsOf } = await import("./verticals/realestate/entities/dealWrites");
  const { readTrack } = await import("./verticals/realestate/dealStages");
  const { termSaid } = await import("./verticals/realestate/entities/dealViews");
  const { rowOfProjection } = await import("./records/doors");
  const { TERMS_ROUND } = await import("./verticals/realestate/entities/termsRound");
  const { roundWhose } = await import("./verticals/realestate/entities/vocabularies");
  const shown = new Set<number>();
  for (const id of dealIds) {
    const d = await dealRec(businessId, id);
    if (!d) continue;
    for (const s of readTrack(d.stageTrack).showings ?? []) {
      if (typeof s.appointmentId === "number") shown.add(s.appointmentId);
      const at = s.at ? new Date(s.at) : s.day ? new Date(`${s.day}T12:00:00Z`) : null;
      if (!at || (s.status !== "held" && s.status !== "booked")) continue;
      out.push({ at, op: "tour", kind: "deal", text: `${s.status === "held" ? "Toured" : "Tour booked at"} ${d.title}${s.feedback ? `: ${s.feedback}` : ""}` });
    }
    for (const r of await roundsOf(businessId, id)) {
      const rate = termSaid(rowOfProjection(TERMS_ROUND, r).fields, "baseRate");
      out.push({ at: new Date(String(r.bookkeeping.createdAt)), op: "round", kind: "deal", seq: Number(r.facts.version), text: `${d.title}: ${roundWhose(d.kind, String(r.facts.authoredBy ?? ""))} round ${String(r.facts.version)}${rate ? `, base rate ${rate}` : ""}` });
    }
  }
  const who = [contactId, ...people];
  for (const a of await read("appointment", businessId, { contactId: who })) {
    if (a.status === "cancelled" || shown.has(Number(a.id))) continue;
    out.push({ at: new Date(String(a.startsAt)), op: "booking", kind: "appointment", text: `${a.status === "completed" ? "Attended" : "Booked"}: ${a.service ? String(a.service) : "service not on file" /* Rule 4 */}${a.customerName ? ` with ${String(a.customerName)}` : ""}${a.status === "completed" ? "" : ", no attendance on file"}` });
  }
  return out;
}

const rowsOfResult = (r: unknown): Row[] => (Array.isArray(r) ? r : ((r as { rows?: unknown[] })?.rows ?? [])) as Row[];

/** The card of one person, read from his records. Null when they are not on file. */
export async function contactCard(businessId: number, contactId: number, tz: string): Promise<ContactCard | null> {
  const p = await contactCardParts(businessId, contactId);
  return p ? cardOf(p, tz) : null;
}

/** Each person's type in plain words, for the list and its filter: one read of each kind of role, through each record's store. */
export async function contactTypes(businessId: number): Promise<Map<number, ContactType | null>> {
  const roleOf = await clientRoles();
  const store = await import("./entities/store");
  const people = await store.rowsOf<Row>(await contract("contact"), businessId, {});
  const roles = new Map<number, RoleFact[]>(people.map((p) => [Number(p.id), []]));
  const add = (id: unknown, r: RoleFact) => roles.get(Number(id))?.push(r);
  for (const r of await viewRoles(businessId, "true")) { const f = roleFactOf(r, roleOf); if (f) add(r.contact_id, f); }
  const { listSearchesStrict } = await import("./verticals/realestate/scoreWork");
  for (const s of await listSearchesStrict(businessId)) { const c = (s as { clientContactId?: number | null }).clientContactId; if (c != null) add(c, { on: "search", open: (s as { status?: string }).status !== "archived" }); }
  for (const l of await read("lead", businessId, {})) if (l.contactId != null) add(l.contactId, { on: "lead", open: l.step !== "signed" && l.step !== "lost" });
  return new Map(people.map((p) => [Number(p.id), contactTypeOf(roles.get(Number(p.id)) ?? [], str(p.contactType))]));
}
