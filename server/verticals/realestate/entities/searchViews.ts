/**
 * WHAT IS READ OVER HIS CLIENTS' SEARCHES, DECLARED ON THEIR DESCRIPTION (client searches rebuilt on the descriptions, 10-18):
 * named views query_records runs. A view reads through the search's store and the records tied to it by #id; it writes
 * nothing. A part that cannot be read is said as not read, never as none.
 */
import { changeLine } from "../../../../shared/changeLine";
import { z } from "zod";
import type { RecordRow, ViewSpec, ViewOnly } from "../../../records/types";
import type { Projection } from "../../../entities/defineEntity";
import { forClaude } from "../../../whichOne";
import { daySaid } from "../../../entities/display";
import { readingOfFacts, requirementOfFacts } from "./search";
import { findSearchRecords, getSearchRecord } from "./searchParts";
import { describeRequirement, readRequirement, requirementRows } from "../requirement";
import { nameOfSearch } from "../clientSearch";
import type { Requirement } from "../requirement";
import { notDone } from "../../../_core/notDone";

const nameOf = (p: Projection) => nameOfSearch({ label: String(p.facts.label ?? p.label), criteria: (p.facts.criteria as Requirement["criteria"]) ?? [] });
const readingOf = (p: Projection) => readingOfFacts(requirementOfFacts(p.facts));
const stamp = (v: unknown) => { const t = v instanceof Date ? v.getTime() : v ? new Date(String(v)).getTime() : NaN; return Number.isFinite(t) ? t : 0; };
const touched = (p: Projection) => stamp(p.bookkeeping.updatedAt) || stamp(p.bookkeeping.createdAt);
const notRead = (what: string) => (e: unknown): null => { console.error(`[client search] ${what} not read: ${(e as Error)?.message ?? String(e)}`); return null; };

/** One search as a line: size, the money, where; else its first needs. Pure. */
function searchLine(p: Projection): string {
  const rows = requirementRows(readingOf(p));
  const at = (label: string) => rows.find((r) => r.label === label)?.value;
  const parts = [at("size"), at("rent per square foot") ?? at("monthly budget") ?? at("price"), at("location")].filter((x): x is string => !!x && !!x.trim());
  if (parts.length) return parts.join(" · ");
  const rest = rows.slice(0, 3).map((r) => `${r.label}${r.value ? ` ${r.value}` : ""}`);
  return rest.length ? rest.join(" · ") : "nothing scoreable said yet";
}

type Doc = { kind: string; title: string; slug: string | null; status: string; createdAt: unknown; searchId: number | null };
/** The documents made from a search (each keeps its id, its searchId column), newest first, said by kind, day and link. */
async function madeFrom(businessId: number): Promise<((id: number) => string) | null> {
  const { getDeliverablesByBusinessId } = await import("../../../db");
  const docs = (await (getDeliverablesByBusinessId(businessId) as Promise<Doc[]>).catch(notRead("documents"))) as Doc[] | null;
  if (!docs) return null;
  const { ENV } = await import("../../../_core/env");
  const home = ENV.appUrl.replace(/\/+$/, ""); // parse-only: trailing slash on a URL
  const zone = await (await import("../../../zone")).shownZoneOfId(businessId);
  return (id: number) => {
    const mine = docs.filter((d) => d.searchId === id && d.status !== "failed")
      .sort((a, b) => stamp(b.createdAt) - stamp(a.createdAt));
    if (!mine.length) return "Nothing made from it yet.";
    const day = (v: unknown) => new Date(String(v)).toLocaleDateString("en-US", { month: "short", day: "numeric", ...zone });
    // parse-only: a typed kind key shown with spaces
    return `Made from it: ${mine.map((d) => `${d.kind.split("_").join(" ")} of ${day(d.createdAt)}${d.status === "needs_owner" ? " (private until you publish it)" : ""}${d.slug ? `, ${home}/d/${d.slug}` : ""}`).join("; ")}.`;
  };
}

/** The notes he tied to a search (link op on a note), oldest first; null when not read. */
async function notesOnSearch(businessId: number, id: number): Promise<Array<{ id: number; body: string }> | null> {
  return (await import("../noteLinks")).linkedNotes(businessId, { searchId: id }).catch(notRead(`notes on search #${id}`));
}

/** EVERY CLIENT'S SEARCH ON THE BOOK, most recently touched first, each with what was made from it and his notes on it. */
async function book(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { nowMs: number; only?: ViewOnly }): Promise<{ text: string }> {
  const found = await findSearchRecords(businessId, args.archived === true ? {} : { status: ["active"] });
  if (!Array.isArray(found)) return { text: found.refused };
  let rows = found.sort((a, b) => touched(b) - touched(a) || b.id - a.id);
  if (ctx.only) rows = rows.filter((p) => ctx.only!.ids.has(p.id));
  const archivedToday = (await findSearchRecords(businessId, { status: ["archived"] }).then((r) => (Array.isArray(r) ? r : null), notRead("archived searches")))
    ?.filter((p) => ctx.nowMs - touched(p) <= 24 * 60 * 60_000) ?? null;
  if (!rows.length) return { text: ctx.only ? `No client search of yours matches that (${ctx.only.said.join("; ")}).` : "No client's needs are on file. Who is the client and what do they need?" };
  const made = await madeFrom(businessId);
  const lines: string[] = [];
  let notesUnread = false;
  for (const p of rows) {
    const notes = await notesOnSearch(businessId, p.id);
    if (!notes) notesUnread = true;
    lines.push(`- #${p.id} ${nameOf(p)}${p.facts.status === "archived" ? " (archived)" : ""}: ${searchLine(p)}. ${made ? made(p.id) : ""}${notes?.length ? ` Notes kept on it: ${notes.map((n) => `"${n.body.trim()}"`).join("; ")}.` : ""}`);
  }
  return { text: [
    `${rows.length} client${rows.length === 1 ? "" : "s"} with needs on file${ctx.only?.said.length ? ` (${ctx.only.said.join("; ")})` : ""}, most recently touched first:`,
    ...lines,
    ...(ctx.only?.none.length ? ctx.only.none.map((n) => `Not counted, ${n.what}: ${n.records.map((r) => `#${r.id} ${r.label}`).join(", ")}.`) : []),
    ...(made ? [] : [notDone("Your documents could not be read just now, so what was made from each search is not shown.")]),
    ...(notesUnread ? [notDone("The notes kept on some searches could not be read just now, so they are not shown.")] : []),
    ...(archivedToday === null ? [notDone("The searches archived today could not be read just now.")]
      : archivedToday.length ? ["", `Archived today: ${archivedToday.map((p) => `#${p.id} ${nameOf(p)}`).join(", ")}.`] : []),
  ].join("\n") };
}

/** Each instruction on a search as said, in order, with the day it was said (its say's row, in his time zone). Pure over the rows read. */
/** The chat a say was made in, as he reads it: this chat, another by its name, another, or none kept (null). By the chat's own number,
 *  0 included (1ei-a). Pure. */
export function chatSaid(v: unknown, here: number | null, titles: ReadonlyMap<number, string>): string | null {
  return typeof v !== "number" ? null : v === here ? "in this chat" : titles.has(v) ? `in the chat "${titles.get(v)}"` : "in another chat";
}

async function saysOnFile(businessId: number, p: Projection): Promise<Array<{ words: string; day: string | null; at: number | null; chat: string | null }>> {
  const words = Array.isArray(p.facts.saidSays) && (p.facts.saidSays as unknown[]).length ? (p.facts.saidSays as unknown[]).map(String) : [String(p.facts.said ?? "")];
  const { SEARCH_SAY_STORE } = await import("./index");
  const found = await SEARCH_SAY_STORE.find(businessId, { searchId: [p.id] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  const rows = found.sort((a, b) => Number(a.facts.position) - Number(b.facts.position));
  const { changeZoneOf } = await import("../../../records/change");
  const { safeZone } = await import("../../../timezone");
  const tz = safeZone((await changeZoneOf(businessId)).tz);
  const dayOf = (v: unknown) => { const t = stamp(v); return t ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz }) : null; };
  // The chat each was said in, by its title (#118): this chat, another by its name, or none kept. By the chat's own number, 0 included
  // (1ei-a: threadScope.ts chatNumber); a say stored with none (before 0112, on a screen, or in the first chat before 1ei-a) is none kept.
  const { chatNumber } = await import("../../../_core/threadScope");
  const here = chatNumber();
  const threadIds = Array.from(new Set(rows.map((r) => r.facts.threadId).filter((n): n is number => typeof n === "number")));
  const titles = new Map<number, string>();
  if (threadIds.length) {
    const { getDb } = await import("../../../db");
    const { chatThreads } = await import("../../../../drizzle/schema");
    const { and, eq } = await import("drizzle-orm");
    const { inList } = await import("../../../inList");
    const db = await getDb();
    if (db) for (const t of await db.select({ id: chatThreads.id, title: chatThreads.title }).from(chatThreads).where(and(eq(chatThreads.businessId, businessId), inList(chatThreads.id, threadIds)))) titles.set(t.id, t.title);
  }
  const chatOf = (v: unknown): string | null => chatSaid(v, here, titles);
  return words.map((w, i) => ({ words: w.trim(), day: dayOf(rows[i]?.bookkeeping.createdAt), at: stamp(rows[i]?.bookkeeping.createdAt) || null, chat: chatOf(rows[i]?.facts.threadId) })).filter((h) => h.words);
}

/** ONE CLIENT'S NEEDS AS ON FILE: the requirement read back, whose and which deal, his notes on it and on the client, what was made from it, its last ranking. */
/**
 * A HANDOFF ON ONE CLIENT, FROM RECORDS ONLY (the owner's order 10-29, item 7; code computes, Claude explains). From the client's search: the
 * client and the people tied to it; the needs now and each need a later say replaced (the earlier version, #96); every space considered (each
 * deal the client is on, and each tour booked for their people with no deal); tours attended (a showing held, a booking completed) apart from
 * tours only scheduled (no attendance on file); each tour's feedback as recorded; each deal's stage, rounds and the latest; open tasks and
 * questions apart from done ones; and what is not on file, said as not on file. Every line is a record said as recorded; nothing is assumed.
 * Typed ids, statuses and figures only; no word is read.
 */
/** A handoff's sections that a client's summary says too (clientSummary.ts, BUILD-1030 F4), each line as the handoff says it. */
export type HandoffParts = { requirementChanges: string[]; attended: string[]; scheduled: string[]; feedback: string[]; done: string[]; notOnFile: string[] };
/** THE HANDOFF ON ONE SEARCH, its words and its sections (the owner's order 10-29, item 7); null: no such search. */
export async function handoffOfSearch(businessId: number, searchId: number, tz: string): Promise<{ text: string; parts: HandoffParts } | null> {
  const p = await getSearchRecord(businessId, searchId);
  if (!p) return null;
  const { momentSaid } = await import("../../../entities/display");
  const { rowsOf } = await import("../../../entities/store");
  const { TASK } = await import("../../../entities/horizontal/task");
  const { APPOINTMENT } = await import("../../../entities/horizontal/appointment");
  const { DEAL_PARTY_STORE } = await import("./index");
  const { dealRec, roundsOf, said } = await import("./dealWrites");
  const { standing, termSaid } = await import("./dealViews");
  const { readTrack } = await import("../dealStages");
  const { rowOfProjection } = await import("../../../records/doors");
  const { TERMS_ROUND } = await import("./termsRound");
  const { roundWhose } = await import("./vocabularies");
  const { stageSaid } = await import("./dealWrites");
  const day = (v: unknown) => new Date(String(v)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: tz });
  const name = nameOf(p);
  const out: string[] = [`**Handoff on ${name}**, from records only: every line is as recorded; what is not on file is said as not on file; nothing is assumed.`];
  const notOnFile: string[] = [];
  // The client and their people.
  const client = p.facts.clientContactId as number | null;
  const people = new Set<number>(client != null ? [client] : []);
  if (client != null) {
    const { tiesOf } = await import("../../../contactEntities");
    const { getCustomersByBusinessId } = await import("../../../db");
    const contacts = (await getCustomersByBusinessId(businessId)) as Array<{ id: number; name: string }>;
    const ties = (await tiesOf(businessId, [client])).get(client) ?? [];
    for (const t of ties) people.add(t.contactId);
    const nameOfId = (id: number) => contacts.find((c) => c.id === id)?.name ?? "a contact no longer on file";
    out.push(`- Client: ${nameOfId(client)}${ties.length ? `; their people: ${ties.map((t) => `${nameOfId(t.contactId)}${t.role ? ` (${t.role})` : ""}`).join("; ")}` : "; no people tied to it on file"}.`);
  } else notOnFile.push("who the client is (the search names no contact)");
  // The needs now, and each need a later say replaced.
  const r = readingOf(p);
  const rows = requirementRows(r);
  if (rows.length) out.push(`- Needs now: ${rows.map((x) => `${x.label} ${x.value}`.trim()).join("; ")}.`); // an empty section is not printed (screen-rules M1)
  const earlier = Array.isArray(p.facts.criteria) ? readRequirement({ criteria: p.facts.criteria as Requirement["criteria"], needs: (p.facts.needs as Requirement["needs"]) ?? {}, said: String(p.facts.said ?? "") }).earlier ?? [] : [];
  const history = await saysOnFile(businessId, p).catch(notRead(`the says of search #${p.id}`));
  // EVERY SAY IS PRINTED (the owner, 11-04; rule 3): a say not known to be his (madeBy none, 0224) is printed as his, never hidden on a guess.
  const changes = earlier.map((e) => { const nowRow = rows.find((x) => x.label === e.label); return changeLine(e.label, e.value, nowRow ? nowRow.value : "no longer a need", history?.[e.replacedBySay]?.day); });
  if (changes.length) out.push(`- Requirement changes: ${changes.join("; ")}.`); // an empty section is not printed (screen-rules M1)
  // The deals the client is on, and every tour.
  const parties = client != null ? await DEAL_PARTY_STORE.find(businessId, { contactId: [client] }) : [];
  if (!Array.isArray(parties)) throw new Error(parties.refused);
  const dealIds = Array.from(new Set(parties.filter((x) => x.facts.removedAt == null).map((x) => Number(x.facts.dealId))));
  const deals = (await Promise.all(dealIds.map((id) => dealRec(businessId, id)))).filter((d): d is NonNullable<typeof d> => !!d);
  const spaces: string[] = [], attended: string[] = [], scheduled: string[] = [], feedback: string[] = [], outcomes: string[] = [];
  const shownAppointments = new Set<number>();
  for (const d of deals) {
    const where = d.title;
    const t = readTrack(d.stageTrack);
    const held = (t.showings ?? []).filter((s) => s.status === "held");
    const booked = (t.showings ?? []).filter((s) => s.status === "booked");
    for (const s of t.showings ?? []) if (typeof s.appointmentId === "number") shownAppointments.add(s.appointmentId);
    const when = (s: { at?: string | null; day?: string | null }) => s.at ? momentSaid(s.at, tz, { time: true }) : s.day ? day(s.day) : "when not on file";
    spaces.push(`${where}: ${stageSaid(d.kind, d.stage)}${held.length ? `, toured ${held.map(when).join(", ")}` : booked.length ? `, tour booked ${booked.map(when).join(", ")}` : ", no tour on file"}`);
    for (const s of held) {
      attended.push(`${where}, ${when(s)}${s.attendees?.length ? `, with ${s.attendees.map((a) => a.name).join(", ")}` : ""}`);
      if (s.feedback) feedback.push(`${where}: ${s.feedback}`); else notOnFile.push(`feedback from the tour of ${where} on ${when(s)}`);
    }
    for (const s of booked) scheduled.push(`${where}, ${when(s)}`);
    const rounds = await roundsOf(businessId, d.id);
    const st = standing(rounds);
    const latest = st.agreed ?? st.onTable ?? rounds[rounds.length - 1];
    if (latest) {
      const rate = termSaid(rowOfProjection(TERMS_ROUND, latest).fields, "baseRate");
      outcomes.push(`${where}: ${rounds.length} round${rounds.length === 1 ? "" : "s"}; ${st.agreed ? "agreed" : "latest"} ${roundWhose(d.kind, String(latest.facts.authoredBy ?? ""))} round ${String(latest.facts.version)}${rate ? ` at ${rate}` : ""}${d.outcome ? `; ${said(d.outcome)}` : ""}`);
    } else outcomes.push(`${where}: no round of terms on file${d.outcome ? `; ${said(d.outcome)}` : ""}`);
  }
  // Tours booked for the client's people with no deal (or not said as a showing): scheduled until a completion is on file.
  const booked = people.size ? await rowsOf<{ id: number; customerName: string; service: string | null; startsAt: Date | string; status: string; dealId: number | null }>(APPOINTMENT as never, businessId, { contactId: Array.from(people) }) : [];
  for (const a of booked.filter((x) => x.status !== "cancelled" && !shownAppointments.has(x.id) && (x.dealId == null || dealIds.indexOf(x.dealId) < 0))) {
    // rule4-ok: the words of a line when its name is not on file, said as such; not a record's value
    const line = `${a.service ?? "a booking"}, ${momentSaid(new Date(a.startsAt).toISOString(), tz, { time: true })}, with ${a.customerName}`;
    if (a.status === "completed") attended.push(line);
    else if (a.status === "no_show") notOnFile.push(`attendance: ${line} is marked no show`);
    // rule4-ok: the words of a line when its name is not on file, said as such; not a record's value
    else { scheduled.push(line); spaces.push(`${a.service ?? "a booking"}: booked with no deal, ${momentSaid(new Date(a.startsAt).toISOString(), tz, { time: true })}`); notOnFile.push(`whether ${line} took place (scheduled; no attendance on file)`); }
  }
  if (spaces.length) out.push(`- Spaces considered:\n${spaces.map((x) => `  - ${x}.`).join("\n")}`); // an empty section is not printed (screen-rules M1)
  if (attended.length) out.push(`- Tours attended:\n${attended.map((x) => `  - ${x}.`).join("\n")}`); // an empty section is not printed (screen-rules M1)
  if (scheduled.length) out.push(`- Tours scheduled, no attendance on file:\n${scheduled.map((x) => `  - ${x}.`).join("\n")}`); // an empty section is not printed (screen-rules M1)
  if (feedback.length) out.push(`- Feedback, as recorded:\n${feedback.map((x) => `  - ${x}.`).join("\n")}`); // an empty section is not printed (screen-rules M1)
  if (outcomes.length) out.push(`- Where each deal stands:\n${outcomes.map((x) => `  - ${x}.`).join("\n")}`); // an empty section is not printed (screen-rules M1)
  // Open and done, on the deals, the client's people and the search.
  const tasks = new Map<number, { title: string; status: string; dueAt: Date | string | null; completedAt: Date | string | null; removedAt?: unknown; recordKind?: string | null }>();
  for (const filter of [dealIds.length ? { dealId: dealIds } : null, people.size ? { contactId: Array.from(people) } : null, { searchId: [p.id] }]) {
    if (!filter) continue;
    for (const t of await rowsOf<{ id: number; title: string; status: string; dueAt: Date | string | null; completedAt: Date | string | null; removedAt?: unknown; recordKind?: string | null }>(TASK as never, businessId, filter as never)) if (!t.removedAt && !t.recordKind) tasks.set(t.id, t);
  }
  const all = Array.from(tasks.values());
  const open = all.filter((t) => t.status !== "done" && t.status !== "merged" && t.status !== "cancelled").sort((a, b) => (a.dueAt ? new Date(a.dueAt).getTime() : Infinity) - (b.dueAt ? new Date(b.dueAt).getTime() : Infinity));
  const done = all.filter((t) => t.status === "done");
  if (open.length) out.push(`- Open questions and tasks:\n${open.map((t) => `  - "${t.title}"${t.dueAt ? `, due ${day(t.dueAt)}` : ""}.`).join("\n")}`); // an empty section is not printed (screen-rules M1)
  const doneSaid = done.map((t) => `"${t.title}"${t.completedAt ? `, done ${day(t.completedAt)}` : ""}`);
  if (done.length) out.push(`- Done, kept apart:\n${doneSaid.map((t) => `  - ${t}.`).join("\n")}`);
  if (notOnFile.length) out.push(`- Not on file (nothing assumed in their place):\n${notOnFile.map((x) => `  - ${x}.`).join("\n")}`); // an empty section is not printed (screen-rules M1)
  return { text: out.join("\n"), parts: { requirementChanges: changes, attended, scheduled, feedback, done: doneSaid, notOnFile } };
}

async function needs(businessId: number, row: RecordRow | null): Promise<{ text: string }> {
  const p = row ? await getSearchRecord(businessId, row.id) : null;
  if (!p) return { text: "That client search is not on file." };
  const name = nameOf(p);
  const r = readingOf(p);
  const out: string[] = [`Here's what I have for ${name} (#${p.id})${p.facts.status === "archived" ? ", archived" : ""}.`];
  // Each need a later say replaced, from the says on file, read back as the earlier version (#96).
  const earlier = Array.isArray(p.facts.criteria) ? readRequirement({ criteria: p.facts.criteria as Requirement["criteria"], needs: (p.facts.needs as Requirement["needs"]) ?? {}, said: String(p.facts.said ?? "") }).earlier : undefined;
  out.push(!r.criteria.length && !r.asWritten && !r.asks?.length ? `${name} has nothing recorded yet.` : describeRequirement({ ...r, ...(earlier?.length ? { earlier } : {}) }, await (await import("../zone")).zoneOf(businessId)));
  // THE SEARCH'S OWN HISTORY (#104, the owner's live test 10-22: the status read said "nothing on file shows a later instruction"
  // while his words from each time were kept): each instruction as said, in order, with its day; read from its says on file.
  const history = await saysOnFile(businessId, p).catch(notRead(`the says of search #${p.id}`));
  if (history === null) out.push(notDone("What was said each time could not be read just now."));
  else if (history.length > 1) out.push(`What was said, in order:\n${history.map((h, i) => `${i + 1}. ${[h.day, h.chat].filter(Boolean).join(", ")}${h.day || h.chat ? ": " : ""}"${h.words}"`).join("\n")}`);
  const contactId = p.facts.clientContactId as number | null;
  if (contactId != null) {
    const { getCustomersByBusinessId } = await import("../../../db");
    const contacts = (await (getCustomersByBusinessId(businessId) as Promise<Array<{ id: number; name: string; email?: string | null; phone?: string | null }>>).catch(notRead("contacts")));
    const c = contacts?.find((x) => x.id === contactId);
    if (contacts === null) out.push(notDone("Their contact could not be read just now."));
    else if (c) out.push(`Client: ${c.name}${[c.email, c.phone].filter(Boolean).length ? ` (${[c.email, c.phone].filter(Boolean).join(", ")})` : ""}, contact #${c.id}.`);
    const filed = await (await import("../../../notes")).notesOn(businessId, "contact", contactId).catch(notRead(`notes on contact #${contactId}`));
    if (filed === null) out.push(notDone("The notes on their contact could not be read just now."));
    else if (filed.length) out.push(`Also on file about them: ${filed.filter((n) => (n.body ?? "").trim()).map((n) => `"${n.body.trim()}"`).join("; ")}.`);
  }
  const dealId = p.facts.dealId as number | null;
  if (dealId != null) {
    const d = await (await import("./dealWrites")).dealRec(businessId, dealId).catch(notRead(`deal #${dealId}`));
    out.push(d ? `Their needs are **${d.title}**'s (deal #${d.id}).` : notDone(`Deal #${dealId} could not be read just now.`));
  }
  const notes = await notesOnSearch(businessId, p.id);
  out.push(notes === null ? notDone("The notes kept on this search could not be read just now.") : notes.length ? `Notes kept on this search: ${notes.map((n) => `"${n.body.trim()}"`).join("; ")}.` : "");
  const made = await madeFrom(businessId);
  out.push(made ? made(p.id) : notDone("What was made from it could not be read just now."));
  // No ranking kept is undefined, a failed read null: one is never said as the other.
  const kept = await (await import("../rankingKept")).readKept(businessId, p.id).then((k) => k ?? undefined).catch(notRead(`ranking of #${p.id}`));
  if (kept === null) out.push(notDone("Its last ranking could not be read just now."));
  else if (kept) {
    out.push(`Last ranked ${new Date(kept.at).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(await (await import("../../../zone")).shownZoneOfId(businessId)) })} from ${kept.files}: ${kept.fit.length} ${kept.evaluated != null ? `of ${kept.evaluated} listings fit` : "listings fit (how many were read is not on file)"}.`);
    // A SHORTLIST MADE BEFORE THE NEEDS LAST CHANGED IS THE EARLIER VERSION (#111): said so, by the says' own times, never listed as current.
    // rule4-ok: the latest of the says' times: a say with no time is never the latest; not a record's value
    const lastSay = Math.max(0, ...((history ?? []).map((h) => h.at ?? 0)));
    if (lastSay > stamp(kept.at)) out.push(`That shortlist (${kept.rows.map((r) => r.label).join("; ")}) was made before the needs last changed: it is the earlier version, kept as history; rank again for the needs now.`);
  }
  return { text: out.filter(Boolean).join("\n") };
}

/** THE LAST RANKING KEPT FOR A SEARCH, as it was shown: when, from which files, the needs then, the rows in order, every fit. */
async function ranking(businessId: number, row: RecordRow | null): Promise<{ text: string }> {
  const zone = await (await import("../zone")).zoneOf(businessId);
  const p = row ? await getSearchRecord(businessId, row.id) : null;
  if (!p) return { text: "That client search is not on file." };
  const { readKept, reactionsOf, reactionWords } = await import("../rankingKept");
  const kept = await readKept(businessId, p.id);
  if (!kept) return { text: `No ranking is kept for ${nameOf(p)} yet.` };
  const day = new Date(kept.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone });
  // The client's reactions on every shortlist of this search (0185), the newest per listing: beside a row shown, else listed after.
  const reactions = await reactionsOf(businessId, p.id).catch(notRead(`the reactions on search #${p.id}`));
  // A reaction given before this shortlist was made is already in its row's words (keepShortlist); one given since is added.
  const onRow = (id: number | undefined) => (id != null ? reactions?.find((x) => x.listingId === id && Date.parse(x.at) > Date.parse(kept.at)) : undefined);
  const elsewhere = (reactions ?? []).filter((x) => !kept.rows.some((r) => r.listingId != null && r.listingId === x.listingId));
  // THE RANKING IS AS IT WAS SHOWN; EACH OF ITS LISTINGS IS ALSO JUDGED NOW (real-run-1031 item 7): against the needs on file today, by
  // match's path, so a listing that fit then and does not now is said so beside the history.
  const ids = kept.rows.map((r) => r.listingId).filter((n): n is number => n != null);
  const { verdictsNow } = await import("../match");
  const now = ids.length ? await verdictsNow(businessId, p.id, ids).catch(notRead(`the listings of search #${p.id} against its needs now`)) : [];
  return { text: [
    `${nameOf(p)}'s last ranking, ${day}, from ${kept.files}: ${kept.fit.length} ${kept.evaluated != null ? `of ${kept.evaluated} listings fit` : "listings fit (how many were read is not on file)"}.`,
    ...(kept.needs.length ? [`The needs then: ${kept.needs.join("; ")}.`] : []),
    ...(kept.rules?.length ? [`Rules then: ${kept.rules.join("; ")}.`] : []),
    // A row whose space was leased or went after it was shown says so beside it (spaceGone.ts marks the row; 10-23).
    ...kept.rows.map((r, i) => { const x = onRow(r.listingId); return `${i + 1}. ${r.label}${r.listingId != null ? ` (listing #${r.listingId})` : ""}: ${r.facts}${r.goneAs ? ` (${r.goneAs === "leased" ? "leased" : "no longer available"}${r.goneOn ? ` ${daySaid(r.goneOn)}` : ""} since it was shown)` : ""}${x ? `. Client: ${reactionWords(x, zone)}` : ""}`; }),
    ...(kept.fit.length > kept.rows.length ? [`Every one that fit: ${kept.fit.join("; ")}.`] : []),
    ...(reactions === null ? [notDone("The client's reactions could not be read just now.")] : elsewhere.length ? [`On earlier shortlists: ${elsewhere.map((x) => `${x.address}${x.listingId != null ? ` (listing #${x.listingId})` : ""}, ${reactionWords(x, zone)}`).join("; ")}.`] : []),
    ...(now === null ? [notDone("Its listings could not be judged against the needs on file today just now.")] : "refused" in now ? [now.refused] : now.length ? [`Each of its listings against ${nameOf(p)}'s needs on file now (the ranking above is as it was shown then):`, ...now] : []),
  ].join("\n") };
}

export const SEARCH_VIEWS: Record<string, ViewSpec> = {
  book: {
    describe: "every client's search on the book, most recently touched first, with what was made from each and his notes on it, and those archived today",
    one: false, filtered: true,
    form: { archived: z.boolean().optional().describe("true: the archived ones too.") },
    example: { say: "what client searches do I have open" },
    run: (biz, row, args, ctx) => book(biz, row, args, ctx),
  },
  needs: {
    describe: "one client's needs as on file: the requirement, whose it is and its deal, his notes, what was made from it, its last ranking",
    one: true,
    example: { say: "what does Dana need" },
    run: (biz, row) => needs(biz, row),
  },
  ranking: {
    describe: "the last ranking kept for one client's search, as it was shown",
    one: true,
    example: { say: "what did you recommend for Dana last time" },
    run: (biz, row) => ranking(biz, row),
  },
};
