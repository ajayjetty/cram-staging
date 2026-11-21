/**
 * ONE SUMMARY OF A CLIENT, BY CODE (the owner's order BUILD-1030, F4: "catchUp(client) and handoff from one code summary, always these
 * sections: people with roles, requirements, deals with stage and rounds, documents, tasks, emails waiting, risks; empty = none").
 * Every fact is a typed read of the records; no word of his is read to decide anything, and nothing is filled in where a record is
 * silent. catchUp and handoff both say this one summary, so they can never tell the same client two ways. The model only picks the
 * workflow and names the client; what it answers is this.
 *
 * Days are said in the account's own time zone (America/Los_Angeles for 36), as every screen says them.
 */
import { optionalRead } from "../../notRead";
import { LEASE_BASIS_WORDS } from "./entities/vocabularies";

export type SummaryPerson = { contactId: number; name: string; role: string; email: string | null; phone: string | null };
export type SummaryRequirement = { searchId: number; sizeMinSf: number | null; sizeMaxSf: number | null; use: string | null; towns: string[]; rentMax: number | null; rentBasis: string | null; moveInSaid: string | null; musts: string[] };
/** A round as the registry shows it (its contract's display, display.ts displayLine): every term it holds, with its day and side. */
export type SummaryRound = { version: number; day: string; side: string; status: string; terms: string };
/** A deal by its registry name (its title), its client beside it (deals.ts clientRecordOf), its said status and its space gone, typed. */
export type SummaryDeal = { id: number; title: string; client: string | null; kind: string; space: string; stage: string; rounds: SummaryRound[]; landlordCounter: boolean;
  statusSaid?: { said: string; on: string | null }; spaceGone?: { as: string; on: string | null } };
export type SummaryDocument = { id: number; kind: string; day: string; blanks?: number };
export type SummaryTask = { id: number; title: string; status: string; due: string | null };
export type SummaryEmail = { to: string | null; draftId: number; documentId: number; state: string };
export type ClientSummary = {
  client: { contactId: number; name: string };
  people: SummaryPerson[];
  requirements: SummaryRequirement[];
  deals: SummaryDeal[];
  documents: SummaryDocument[];
  tasks: SummaryTask[];
  emailsWaiting: SummaryEmail[];
  risks: string[];
  /** The handoff's own sections (the owner's order 10-29, item 7), from each of the client's searches (searchViews.ts handoffOfSearch). */
  requirementChanges: string[]; toursAttended: string[]; toursScheduled: string[]; feedback: string[]; tasksDone: string[]; notOnFile: string[];
};

/** A day as YYYY-MM-DD in the account's time zone. Pure. */
const dayIn = (v: unknown, tz: string): string => new Date(String(v)).toLocaleDateString("en-CA", { timeZone: tz });
/** A typed code word as said ("tenant_rep" is "tenant rep"). Pure. */
const codeSaid = (v: unknown): string => String(v ?? "").split("_").join(" ");
/** The round's side, from its typed author: ours (we wrote it) or theirs. Pure. */
const sideOf = (authoredBy: unknown): string => (authoredBy === "us" ? "ours" : "theirs");
/** A round's typed status as said: a draft is "draft, not sent". Pure. */
const roundStatus = (status: unknown): string => (status === "draft" ? "draft, not sent" : codeSaid(status));
/**
 * THE SUMMARY: the client, the people tied to it with their roles, its searches (each requirement typed), the deals it is a party to
 * (stage and every round of terms), the documents on those deals or on the client, the open tasks on any of them, the emails waiting
 * to go (with the document each carries and whether its send is held for his yes), and the risks the records show: another client's
 * open deal on the same space, and a must-have need no typed fact of the space can check. Null: no such contact.
 */
export async function clientSummary(businessId: number, contactId: number, tz: string): Promise<ClientSummary | null> {
  const { getCustomersByBusinessId, getDeliverablesByBusinessId } = await import("../../db");
  const contacts = (await getCustomersByBusinessId(businessId)) as Array<{ id: number; name: string; email: string | null; phone: string | null }>;
  const client = contacts.find((c) => c.id === contactId);
  if (!client) return null;
  const { tiesOf } = await import("../../contactEntities");
  const ties = (await tiesOf(businessId, [contactId])).get(contactId) ?? [];
  const people: SummaryPerson[] = ties.flatMap((t) => {
    const c = contacts.find((x) => x.id === t.contactId);
    return c ? [{ contactId: c.id, name: c.name, role: String(t.role ?? ""), email: c.email ?? null, phone: c.phone ?? null }] : [];
  });
  const everyone = [contactId, ...people.map((p) => p.contactId)];

  // Requirements: every search on file for the client (by its typed client).
  const { listSearches } = await import("./scoreWork");
  const { dateAsSaid } = await import("../../entities/datePrecision");
  const searches = (await listSearches(businessId)).filter((s) => s.clientContactId != null && everyone.indexOf(s.clientContactId) >= 0);
  const requirements: SummaryRequirement[] = searches.map((s) => {
    const t = s.typed;
    return {
      searchId: s.id,
      sizeMinSf: t?.sizeMinSf ?? null, sizeMaxSf: t?.sizeMaxSf ?? null,
      use: t?.uses?.length ? t.uses.join(", ") : null,
      towns: t?.areas ?? [],
      rentMax: t?.rent?.value ?? null,
      rentBasis: t?.rent?.basis ? (LEASE_BASIS_WORDS as Record<string, string>)[t.rent.basis] ?? codeSaid(t.rent.basis) : null,
      moveInSaid: t?.moveInBy ? `by ${dateAsSaid(t.moveInBy, t.moveInByPrecision ?? null, null, false)}` : null,
      musts: (t?.features ?? []).filter((f) => (f as { class?: string }).class === "must").map((f) => f.label),
    };
  });

  // Deals: each deal the client or its people are a party to, with its stage and its rounds of terms.
  const { DEAL_PARTY_STORE } = await import("./entities");
  const parties = await DEAL_PARTY_STORE.find(businessId, { contactId: everyone });
  if (!Array.isArray(parties)) throw new Error(parties.refused);
  const dealIds = Array.from(new Set(parties.filter((x) => x.facts.removedAt == null).map((x) => Number(x.facts.dealId))));
  const { dealRec, roundsOf, stageSaid } = await import("./entities/dealWrites");
  const dealRows = (await Promise.all(dealIds.map((id) => dealRec(businessId, id)))).filter((d): d is NonNullable<typeof d> => !!d && !d.archivedAt);
  const { getProperty, listDeals, suiteSaid, clientRecordOf } = await import("./deals");
  const { TERMS_ROUND } = await import("./entities/termsRound");
  const { displayLine, displayOf } = await import("../../entities/display");
  /** A deal's said status and its space gone, from their typed columns (DECISIONS 1aw): his words as kept, never read for meaning. */
  const typedOf = (d: Record<string, unknown>) => ({
    ...(typeof d.statusSaid === "string" && d.statusSaid.trim() ? { statusSaid: { said: d.statusSaid.trim(), on: d.statusSaidAt ? dayIn(d.statusSaidAt, tz) : null } } : {}),
    ...(typeof d.spaceGoneAs === "string" && d.spaceGoneAs ? { spaceGone: { as: codeSaid(d.spaceGoneAs), on: d.spaceGoneOn ? String(d.spaceGoneOn).slice(0, 10) : null } } : {}),
  });
  const deals: SummaryDeal[] = [];
  for (const d of dealRows) {
    const property = d.propertyId != null ? await getProperty(businessId, Number(d.propertyId)) as { address?: string | null } | null : null;
    const space = [String(property?.address ?? "").trim(), suiteSaid(String(d.suite ?? ""))].filter(Boolean).join(" ");
    // EVERY TERM ON EACH ROUND, AS THE REGISTRY SHOWS A ROUND (plan 11-03, 2.3b): its contract's display, each fact with a value.
    const rounds = (await roundsOf(businessId, d.id)).map((r) => {
      const f = r.facts as Record<string, unknown>;
      return {
        version: Number(f.version), day: dayIn((r as { bookkeeping?: { createdAt?: unknown } }).bookkeeping?.createdAt, tz), side: sideOf(f.authoredBy),
        status: roundStatus(f.status), terms: displayLine(displayOf(TERMS_ROUND, r as never, tz)),
      };
    }).sort((a, b) => a.version - b.version);
    const client = await clientRecordOf(businessId, { id: d.id, kind: String(d.kind) }).catch((e) => optionalRead("clientRecordOf (an empty answer is used in its place)", e) ?? null);
    deals.push({ id: d.id, title: String(d.title ?? ""), client: client?.name ?? null, kind: codeSaid(d.kind), space: space || String(d.title ?? ""), stage: stageSaid(String(d.kind), d.stage),
      rounds, landlordCounter: rounds.some((r) => r.side === "theirs"), ...typedOf(d as unknown as Record<string, unknown>) });
  }

  // Documents: on the client's deals or on the client, not withdrawn; the blanks are said of each deal's newest letter (the earlier
  // versions are kept as its history).
  const docs = ((await getDeliverablesByBusinessId(businessId)) as Array<{ id: number; kind: string; status: string; createdAt: Date | string; dealId: number | null; contactId: number | null }>)
    .filter((x) => x.status !== "withdrawn" && x.status !== "failed" && ((x.dealId != null && dealIds.indexOf(x.dealId) >= 0) || (x.contactId != null && everyone.indexOf(x.contactId) >= 0)))
    .sort((a, b) => a.id - b.id);
  const { paperTag } = await import("./documentKinds");
  const { blanksOf } = await import("./filedPaper");
  const { getDb } = await import("../../db");
  const db = await getDb();
  // Each document's filled paper through the paper's own store (2.10 B, documents).
  const { DOCUMENT_PAPER } = await import("./entities/documentParts");
  const papers = db && docs.length ? (await (await import("../../entities/store")).rowsOf<{ id: number; deliverableId: number; blanks: unknown }>(DOCUMENT_PAPER, businessId, { deliverableId: docs.map((x) => x.id) })).sort((a, b) => a.id - b.id).map((p) => ({ id: p.deliverableId, blanks: p.blanks })) : [];
  const newestOf = new Map<string, number>();
  for (const x of docs) newestOf.set(`${x.kind}:${x.dealId ?? ""}`, x.id);
  const documents: SummaryDocument[] = docs.map((x) => {
    const kindDeal = dealRows.find((d) => d.id === x.dealId)?.kind;
    // THE BLANK COUNT FROM THE SAME CODE AS THE LETTER'S CARD (plan 11-03, 2.3b; filedPaper.ts blanksOf): each blank once, none empty.
    const blanks = blanksOf((papers.find((p) => p.id === x.id)?.blanks as unknown[] | null) ?? []);
    const newest = newestOf.get(`${x.kind}:${x.dealId ?? ""}`) === x.id;
    return { id: x.id, kind: paperTag(x.kind, kindDeal), day: dayIn(x.createdAt, tz), ...(newest && blanks.length ? { blanks: blanks.length } : {}) };
  });

  // Tasks: open, on the deals, the client and its people, or its searches.
  const { rowsOf } = await import("../../entities/store");
  const { TASK } = await import("../../entities/horizontal/task");
  type T = { id: number; title: string; status: string; dueAt: Date | string | null; removedAt?: unknown; recordKind?: string | null };
  const tasksById = new Map<number, T>();
  for (const filter of [dealIds.length ? { dealId: dealIds } : null, { contactId: everyone }, searches.length ? { searchId: searches.map((s) => s.id) } : null]) {
    if (!filter) continue;
    for (const t of await rowsOf<T>(TASK as never, businessId, filter as never)) if (!t.removedAt && !t.recordKind && t.status !== "done" && t.status !== "merged" && t.status !== "cancelled") tasksById.set(t.id, t);
  }
  const tasks: SummaryTask[] = Array.from(tasksById.values()).map((t) => ({ id: t.id, title: t.title, status: t.status, due: t.dueAt ? dayIn(t.dueAt, tz) : null }));

  // Emails waiting: each open email draft carrying a document of the client's deals, with its send's state (held for his yes or a draft).
  const { emailsCarryingLettersOf } = await import("./loiWork");
  const { HELD_SEND } = await import("../../entities/horizontal/heldSend");
  const emailsWaiting: SummaryEmail[] = [];
  for (const id of dealIds) {
    for (const e of await emailsCarryingLettersOf(businessId, id)) {
      const holds = await rowsOf<{ draftId: string | number | null; status: string }>(HELD_SEND as never, businessId, { draftId: [String(e.draftId)] } as never).catch(() => []);
      const held = holds.some((h) => h.status === "held");
      for (const doc of e.letters) emailsWaiting.push({ to: e.to, draftId: e.draftId, documentId: doc, state: held ? "held" : "not held" });
    }
  }

  // RISKS, FROM TYPED FACTS ONLY (plan 11-03, 2.3b; DECISIONS 1aw, 1ax): every other deal on the same space whatever its stage (the same
  // listing by its #id, or the same building with the very same stored suite), by its title with its client beside it, its said status
  // and its space gone; the client's own deals' said status and space gone; a must no fact of the space can check. No word is read.
  const risks: string[] = [];
  const allDeals = (await listDeals(businessId)) as unknown as Array<{ id: number; title: string; stage: string; kind: string; marketListingId: number | null; propertyId: number | null; suite: string | null; archivedAt?: unknown; outcome?: string | null }>;
  const typedLine = (t: ReturnType<typeof typedOf>) => [
    t.statusSaid ? `said: "${t.statusSaid.said}"${t.statusSaid.on ? ` (${t.statusSaid.on})` : ""}` : "",
    t.spaceGone ? `space ${t.spaceGone.as}${t.spaceGone.on ? ` (${t.spaceGone.on})` : ""}` : "",
  ].filter(Boolean).join("; ");
  for (const d of deals) { const t = typedLine(d); if (t) risks.push(`${d.title}: ${t}`); }
  for (const d of dealRows) {
    const space = deals.find((x) => x.id === d.id)?.space ?? String(d.title ?? "");
    const same = allDeals.filter((o) => o.id !== d.id && dealIds.indexOf(o.id) < 0 && !o.archivedAt
      && ((d.marketListingId != null && o.marketListingId === d.marketListingId) || (d.propertyId != null && o.propertyId === d.propertyId && o.suite === d.suite)));
    for (const o of same) {
      const client = await clientRecordOf(businessId, { id: o.id, kind: o.kind }).catch((e) => optionalRead("clientRecordOf (an empty answer is used in its place)", e) ?? null);
      const t = typedLine(typedOf(o as unknown as Record<string, unknown>));
      risks.push(`${o.title}${client ? ` · client: ${client.name}` : ""} is also on ${space}, at ${stageSaid(o.kind, o.stage)}${t ? `; ${t}` : ""}`);
    }
  }
  for (const r of searches) {
    for (const f of r.typed?.features ?? []) {
      const need = f as { label: string; class?: string; field?: string | null };
      if (need.class === "must" && !need.field) risks.push(`${need.label}: a must, and no fact of the space on file checks it (unverified)`);
    }
  }
  const { handoffOfSearch } = await import("./entities/searchViews");
  const parts = (await Promise.all(searches.map((s) => handoffOfSearch(businessId, s.id, tz)))).flatMap((h) => (h ? [h.parts] : []));
  const all = (k: keyof import("./entities/searchViews").HandoffParts) => Array.from(new Set(parts.flatMap((x) => x[k])));
  return { client: { contactId, name: client.name }, people, requirements, deals, documents, tasks, emailsWaiting, risks,
    requirementChanges: all("requirementChanges"), toursAttended: all("attended"), toursScheduled: all("scheduled"), feedback: all("feedback"), tasksDone: all("done"), notOnFile: all("notOnFile") };
}

/** The summary said as one answer: the sections that have something, in a set order; an empty one is not printed. Pure. */
export function summarySaid(s: ClientSummary, title: string): string {
  // AN EMPTY SECTION IS NOT PRINTED (screen-rules M1, the owner 11-04): the reply check reads its nones from labelSummary, not this text.
  const sec = (name: string, lines: string[]) => (lines.length ? `**${name}**\n${lines.map((l) => `- ${l}`).join("\n")}` : "");
  const money = (n: number | null) => (n == null ? "" : `$${n.toFixed(2)}`);
  return [
    `**${title}: ${s.client.name}**`,
    sec("People", s.people.map((p) => `${p.name}, ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ p.role || "no role on file"}${p.email ? `, ${p.email}` : ""}${p.phone ? `, ${p.phone}` : ""}`)),
    sec("Requirements", s.requirements.map((r) => [
      r.sizeMinSf != null || r.sizeMaxSf != null ? `${r.sizeMinSf?.toLocaleString("en-US") ?? "not on file"} to ${r.sizeMaxSf?.toLocaleString("en-US") ?? "not on file"} SF` : "",
      r.use ?? "", r.towns.length ? r.towns.join(", ") : "", r.rentMax != null ? `at most ${money(r.rentMax)}/SF/mo${r.rentBasis ? ` ${r.rentBasis}` : ""}` : "",
      r.moveInSaid ?? "", r.musts.length ? `must: ${r.musts.join(", ")}` : "",
    ].filter(Boolean).join("; "))),
    sec("Deals", s.deals.map((d) => `${d.title}${d.client ? ` · client: ${d.client}` : ""}, ${d.kind}, ${d.stage}, on ${d.space}. Rounds: ${d.rounds.length ? d.rounds.map((r) => `v${r.version} ${r.day} ${r.side}, ${r.status}: ${r.terms}`).join("; ") : "none"}. ${d.landlordCounter ? "A landlord counter is on file." : "No landlord counter."}`)),
    sec("Documents", s.documents.map((d) => `${d.kind}, ${d.day}${d.blanks != null ? `, ${d.blanks} blank${d.blanks === 1 ? "" : "s"}` : ""}`)),
    sec("Tasks", s.tasks.map((t) => `${t.title}${t.due ? `, due ${t.due}` : ""}`)),
    sec("Emails waiting", s.emailsWaiting.map((e) => `to ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ e.to ?? "no one named"}, carrying the ${s.documents.find((d) => d.id === e.documentId)?.kind ?? "document"} of ${s.documents.find((d) => d.id === e.documentId)?.day ?? "a day not on file"}, ${e.state === "held" ? "held for your yes" : "a draft, not held, not sent"}`)),
    sec("Risks", s.risks),
    sec("Requirement changes", s.requirementChanges),
    sec("Tours attended", s.toursAttended),
    sec("Tours scheduled, no attendance on file", s.toursScheduled),
    sec("Feedback, as recorded", s.feedback),
    sec("Done, kept apart", s.tasksDone),
    sec("Not on file", s.notOnFile),
  ].filter(Boolean).join("\n\n");
}

/**
 * THE SUMMARY'S JUDGMENTS AS LABELS (the owner's PLAN 11-02 step 5: every workflow gives the reply check its labels, not only match()):
 * each section read and found empty is a none of that section's records, by its own names; an email waiting held for his yes is held; a
 * deal with no landlord counter on file is a none of landlord counters. So "No tours are booked" said from a catch-up passes, as its
 * "- none" line says, and a none of a section that has records is still caught.
 */
async function labelSummary(s: ClientSummary): Promise<void> {
  const { labelJudgment } = await import("../../_core/judgmentLabels");
  const sections: Array<[unknown[], string[]]> = [
    [s.people, ["person", "people", "contact", "contacts"]], [s.requirements, ["requirement", "requirements", "need", "needs"]],
    [s.deals, ["deal", "deals"]], [s.documents, ["document", "documents", "letter", "letters"]], [s.tasks, ["task", "tasks"]],
    [s.emailsWaiting, ["email waiting", "emails waiting", "email", "emails"]], [s.risks, ["risk", "risks"]],
    [s.requirementChanges, ["requirement change", "requirement changes"]], [s.toursAttended, ["tour attended", "tours attended"]],
    [s.toursScheduled, ["tour scheduled", "tours scheduled"]], [s.feedback, ["feedback"]],
  ];
  for (const [rows, names] of sections) if (!rows.length) labelJudgment("none", "client_summary", [], names);
  if (!s.toursAttended.length && !s.toursScheduled.length) labelJudgment("none", "client_summary", [], ["tour", "tours"]);
  const held = s.emailsWaiting.filter((e) => e.state === "held");
  if (held.length) labelJudgment("held", "document", held.map((e) => e.documentId).filter((n): n is number => typeof n === "number"));
  if (s.deals.some((d) => !d.landlordCounter)) labelJudgment("none", "client_summary", [], ["landlord counter", "landlord counters"]);
}

/** CATCH ME UP ON A CLIENT (F4): the one summary, typed, with its words. Null: no such contact. */
export async function catchUp(businessId: number, input: { contactId: number }): Promise<(ClientSummary & { text: string }) | null> {
  const s = await clientSummary(businessId, input.contactId, await (await import("./zone")).zoneOf(businessId));
  if (s) await labelSummary(s);
  return s ? { ...s, text: summarySaid(s, "Catch-up") } : null;
}
/** A HANDOFF ON A CLIENT (F4): the same summary, the same sections, said as a handoff. Null: no such contact. */
export async function handoff(businessId: number, input: { contactId: number }): Promise<(ClientSummary & { text: string }) | null> {
  const s = await clientSummary(businessId, input.contactId, await (await import("./zone")).zoneOf(businessId));
  if (s) await labelSummary(s);
  return s ? { ...s, text: summarySaid(s, "Handoff") } : null;
}
