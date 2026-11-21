/**
 * A TEAM WORKING ONE BOOK (New feature 55; the plan is
 * Next Phase - Planning Phase/PLAN-new-feature-55-a-team-on-one-book.md).
 *
 * Its operations are on the team member's description (entities/teamOps.ts), its read is that description's view; what
 * stays here is the read itself and the rules of work held and handed on. The people and their roles as records; a piece of work (a task row or a
 * deal, by its id) given to a person with the owner's note; a hand-off that carries what the
 * work is, where it stands and who had it before; and the read: each person with their open
 * work, then the open work nobody has. Work that is done drops off by itself.
 *
 * Claude fills typed fields. A person is found by their id, or by their exact full name when
 * one person has it; a part of a name lists the team and changes nothing. A name, a contact or
 * a note is kept only when it is in the owner's words. Nothing is sent from here.
 *
 * SEVERAL PEOPLE ON ONE ACCOUNT (New feature 83). Everyone who signs in to the account is on
 * the team under their own name, kept in step on every call (`withLogins`). A deal given to a
 * person with a login is written on the deal itself, and a client's search on the search
 * (teamHolders.ts): that is what the Team view, the deal page and the deal lines read. The read
 * for such an account comes from the records (teamActivity.ts): each person, the deals and
 * searches they have, and what they did. A person with no login keeps working as before.
 */
import { stageLabel } from "../../../shared/dealStage";
import { getTasksByBusiness } from "../../db";
import { heldRowsOf } from "./heldSendStore";
import { listDeals } from "./deals";
import { byStanding, dealName, dealStanding, GROUP_HEAD } from "./dealStanding";
import { repairLine } from "./repairRules";
import { listRepairRequests, type RepairRecord } from "./tenantOps";
import { saveTeam, type Held, type Member, type Role, type TeamFile } from "./teamStore";
import { type Person } from "../../people";
import { forClaude } from "../../whichOne";
import { namePossessive } from "../../../shared/possessive";
import { shownZoneOfId, type ShownZone } from "../../zone";
import { dealOpen } from "./entities/deal";
// Loaded when used: the records half of the read and the writes on a deal's or a search's
// person (New feature 83). Static, they would load the whole trade's search and listing code
// with this file.
export const records = () => import("./teamHolders");
export const searches = () => import("./scoreWork");

export const TEAM_CHANGED = "The team's record was changed by something else at the same moment, so nothing was recorded. Call again with the same fields.";

export type TaskRow = { id: number; title: string; description: string | null; status: string; instructions: string | null; recordKind?: string | null; dealId?: number | null; dueAt?: Date | null; scheduledActionName?: string | null; assignedTo?: number | null };
/** A checklist's items as its story reads them (moveInStore.ts): a move-in's or a unit turn's. */
type Checklist = { items: Array<{ name: string; done: boolean }> };
type DealRow = { id: number; title: string; kind: string; stage: string; outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null; stageTrack?: unknown; propertyId?: number | null; assignedTo?: number | null; updatedAt?: Date | string | null };

export const sayDay = (iso: string, zone: ShownZone) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", ...zone });
// parse-only: typed role enum / boolean-ish arg / ids / first line
export const spaced = (s: string) => s.replace(/_/g, " ");
/** Open is anything not done: a task whose reminder reached nobody ("escalated") is still someone's work. */
export const isOpenTask = (t: { status: string }) => t.status !== "done";
/** A row that is the system's own, not a piece of work for a person: a message held for his yes, or a job that repeats. */
function isSystemRow(t: TaskRow, book: Pick<Book, "held">): boolean {
  if (t.scheduledActionName) return true;
  if (book.held.has(t.id)) return true;
  return t.recordKind === "repeatJob";
}
export const holderOf = (h: Held) => h.history[h.history.length - 1];
/**
 * THE OWNER'S OWN TASKS (the desk, 10-15, the deal rule taken for tasks: teamHolders.ts): an open task given to nobody
 * on the team and with no assignedTo is the account owner's. One with an assignedTo stays where it was. Pure.
 */
function openTasksSplit(file: TeamFile, book: Book): { owners: TaskRow[]; nobody: TaskRow[] } {
  const on = new Set(file.members.map((m) => m.id));
  const taken = new Set(file.held.filter((h) => h.kind === "task" && on.has(/* rule4-ok: an id that matches no record when none is kept, never said */ holderOf(h)?.memberId ?? -1)).map((h) => h.id));
  // A task kept on a deal someone on the team holds goes with that deal (dealTasksOf), not under the owner.
  for (const ts of Array.from(dealTasksOf(file, book).values())) for (const t of ts) taken.add(t.id);
  // The system's own rows (a scheduled send, a message held for his yes, a job that repeats) are not anyone's to pick up.
  const free = book.tasks.filter((t) => isOpenTask(t) && !taken.has(t.id) && !isSystemRow(t, book));
  return { owners: free.filter((t) => t.assignedTo == null), nobody: free.filter((t) => t.assignedTo != null) };
}
/** The deal a task is kept on: the task's typed dealId (G3.5; the tasks copy script fills it for old rows); null with none. Pure. */
function dealOfTask(t: TaskRow & { dealId?: number | null }): number | null {
  return t.dealId ?? null;
}
/**
 * THE TASKS ON A DEAL GO WITH THE DEAL (the test lane, 10-15: the Tallow Lane listing was given to a teammate, and its
 * listing intake was still read under You). Each open task kept on a deal held by someone on the team, not itself
 * given to anyone, by that person's member id. By the typed dealId on the task's record and the deal's holder. Pure.
 */
function dealTasksOf(file: TeamFile, book: Book): Map<number, TaskRow[]> {
  const on = new Set(file.members.map((m) => m.id));
  const dealHolder = new Map<number, number>();
  for (const h of file.held) { const m = holderOf(h)?.memberId; if (h.kind === "deal" && m != null && on.has(m)) dealHolder.set(h.id, m); }
  const givenTask = new Set(file.held.filter((h) => h.kind === "task" && on.has(/* rule4-ok: an id that matches no record when none is kept, never said */ holderOf(h)?.memberId ?? -1)).map((h) => h.id));
  const out = new Map<number, TaskRow[]>();
  for (const t of book.tasks) {
    if (!isOpenTask(t) || givenTask.has(t.id) || t.assignedTo != null || isSystemRow(t, book)) continue;
    const deal = dealOfTask(t);
    const m = deal != null ? dealHolder.get(deal) : undefined;
    if (m != null) out.set(m, [...(out.get(m) ?? []), t]);
  }
  return out;
}
const taskStories = (rows: TaskRow[], book: Book, nowMs: number) =>
  rows.map((t) => `- #${t.id} ${storyOfTask(t, book.repairs.get(t.id), nowMs, book.moves.get(t.id), book.zone)}.`);

/** A person as the owner reads them: "Maria Lopez (maintenance, 415 555 0111)". Pure. */
export function sayMember(m: Member): string {
  const bits = [m.role, m.phone, m.email].filter(Boolean);
  return `${m.name}${bits.length ? ` (${bits.join(", ")})` : ""}`;
}

/**
 * Everyone who signs in to the account, on the team under their own name (New feature 83), tied by their login's id
 * (teamMembers.userId), NEVER by a name (G3.15b, rule 4: a person on the team with no login and the same name is not taken
 * to be that login; the copy lists such pairs for the owner). A login with no member of its id is added; a login no longer on
 * the account leaves the list, and what it held stays in each record's history. A person new to the list has an id of 0 or
 * below until the file is saved (saveTeam makes their row). Pure; true when the file changed.
 */
export function withLogins(file: TeamFile, people: Array<Pick<Person, "userId" | "name" | "holder">>): boolean {
  let changed = false;
  let fresh = 0;
  const on = new Set(people.map((p) => p.userId));
  const before = file.members.length;
  file.members = file.members.filter((m) => m.userId == null || on.has(m.userId));
  if (file.members.length !== before) changed = true;
  for (const p of people) {
    if (file.members.some((m) => m.userId === p.userId)) continue;
    file.members.push({ id: fresh--, name: p.name.slice(0, 120), userId: p.userId, ...(p.holder ? { role: "owner" as Role } : {}) });
    changed = true;
  }
  return changed;
}

export const teamList = (file: TeamFile): string[] => file.members.map((m) => `- member id ${m.id}: ${sayMember(m)}`);

/** Work given to a person, with the note; given again, it is a hand-off and the history grows. Pure. */
export function give(file: TeamFile, kind: Held["kind"], id: number, to: Member, at: string, note?: string): { before: Held["history"][number] | null } {
  let h = file.held.find((x) => x.kind === kind && x.id === id);
  if (!h) { h = { kind, id, history: [] }; file.held.push(h); }
  const before = h.history.length ? holderOf(h) : null;
  if (before?.memberId === to.id && !note) return { before };
  h.history.push({ memberId: to.id, name: to.name, at, ...(note ? { note } : {}) });
  return { before };
}

/** What one task is and where it stands, from its own record: a repair's, or a move-in's or turn's checklist (their stores). Pure. */
export function storyOfTask(t: TaskRow, repair: RepairRecord | undefined, nowMs: number, m: Checklist | undefined, zone: ShownZone): string {
  if (repair) return `${t.title}: ${repairLine(repair, repair.facts, nowMs)}`;
  if (m) {
    const left = m.items.filter((i) => !i.done);
    return `${t.title}: ${left.length} of ${m.items.length} left${left.length ? ` (${left.map((i) => i.name).join("; ")})` : ""}`;
  }
  // Its own full stop is left off: every line that says it ends with one (the test lane's Flow 3: "...or the lead is lost..").
  // parse-only: typed role enum / boolean-ish arg / ids / first line
  const about = ((t.description ?? "").split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "").replace(/\.+$/, "");
  const due = t.dueAt ? `, due ${sayDay(new Date(t.dueAt).toISOString(), zone)}` : "";
  return `${t.title} (${t.status === "in_progress" ? "in progress" : "to do"}${due})${about && about !== t.title ? `: ${about}` : ""}`;
}

/** Who had it before and what they were told, oldest first. Pure. */
function historyOf(h: Held, zone: ShownZone): string {
  if (h.history.length < 2) {
    const one = h.history[0];
    return one?.note ? ` Given ${sayDay(one.at, zone)}: "${one.note}".` : one ? ` Given ${sayDay(one.at, zone)}.` : "";
  }
  return ` Passed along: ${h.history.map((e) => `${e.name}, ${sayDay(e.at, zone)}${e.note ? ` ("${e.note}")` : ""}`).join("; then ")}.`;
}

/** `names`: each deal as the owner reads it (dealStanding.dealName), by id. */
export type Book = { tasks: TaskRow[]; deals: DealRow[]; repairs: Map<number, RepairRecord>; /** Each move-in's and turn's checklist, by its task (moveInStore.ts). */ moves: Map<number, Checklist>; names: Map<number, string>; /** Tasks with a message still held for his yes (heldSendStore.ts). */ held: Set<number>; /** The zone its days are shown in (zone.ts shownZoneOfId). */ zone: ShownZone };

/**
 * A read that fails is THROWN, not turned into an empty book: with an empty book everyone has
 * "nothing open", and a person holding open work could be taken off the team (review, 10-01).
 */
export async function readBook(businessId: number): Promise<Book> {
  const tasks = (await getTasksByBusiness(businessId)) as unknown as TaskRow[];
  const deals = (await listDeals(businessId)) as unknown as DealRow[];
  const repairs = await listRepairRequests(businessId);
  const moves = new Map((await (await import("./moveInStore")).moveInsOf(businessId)).map((m) => [m.taskId, { items: m.items }] as const));
  const names = await (await records()).dealNamesOn(businessId, deals);
  const held = new Set((await heldRowsOf(businessId, { status: ["held"] })).map((r) => r.taskId));
  const zone = await shownZoneOfId(businessId);
  return { tasks, deals, repairs: new Map(repairs.map((r) => [r.taskId, r])), moves, names, held, zone };
}

/** One held piece of work as its story line; null when it is done, closed or gone. */
export function lineOf(h: Held, book: Book, nowMs: number): string | null {
  if (h.kind === "task") {
    const t = book.tasks.find((x) => x.id === h.id);
    return t && isOpenTask(t) ? `- #${t.id} ${storyOfTask(t, book.repairs.get(t.id), nowMs, book.moves.get(t.id), book.zone)}.${historyOf(h, book.zone)}` : null;
  }
  const d = book.deals.find((x) => x.id === h.id);
  return d && dealOpen(d) ? `- ${dealLine(d, book)}.${historyOf(h, book.zone)}` : null;
}

/** "deal #12 12 Main St (Made Up Robotics) (listing lease, under negotiation)": its name, its kind and where it stands. Pure. */
export const dealLine = (d: DealRow, book: Pick<Book, "names">): string =>
  `deal #${d.id} ${book.names.get(d.id) ?? dealName(d.title, { id: d.id })} (${spaced(d.kind)}, ${stageLabel(d.kind, d.stage).toLowerCase()})`;

/**
 * THE DEALS TOUCHED IN THE WINDOW, GROUPED BY WHERE THEY STAND (a tester's live case, 10-07: "who
 * has the <street> listing" got "three open deals" when two were closed and one lost; the read
 * named them with no stage). Each deal with its standing as a fact, and who has it when the
 * account has several people. Open, then closed, then lost; every one in each.
 */
export function dealsByStanding(book: Book, sinceMs: number, label: string, holders: Map<number, { who: string }> | null): string[] {
  const touched = book.deals.filter((d) => (d.updatedAt ? new Date(d.updatedAt).getTime() : 0) >= sinceMs);
  if (!touched.length) return [`No deal was touched in ${label}.`];
  const out = [`Deals touched in ${label}, by where each stands (only the open ones are open work):`];
  for (const g of byStanding(touched)) {
    out.push(`${GROUP_HEAD[g.group]} (${g.rows.length}):`);
    for (const d of g.rows) {
      const who = holders?.get(d.id)?.who;
      out.push(`- ${dealLine(d, book)}${who ? `; ${who} has it` : ""}.`);
    }
  }
  return out;
}

/** The open work one person holds, each as its story line. Done work is left out. */
export function workOf(file: TeamFile, m: Member, book: Book, nowMs: number, withDealTasks = true): string[] {
  const held = file.held.filter((h) => holderOf(h)?.memberId === m.id).map((h) => lineOf(h, book, nowMs)).filter((l): l is string => !!l);
  if (!withDealTasks) return held;
  return [...held, ...(dealTasksOf(file, book).get(m.id) ?? []).map((t) => `- #${t.id} ${storyOfTask(t, book.repairs.get(t.id), nowMs, book.moves.get(t.id), book.zone)}, on a deal ${m.name} has.`)];
}

export function sayTeam(file: TeamFile, book: Book, nowMs: number, only?: Member): string {
  if (!file.members.length) return `Nobody is on the team yet.\n\n${forClaude("change_record kind team_member op add, with the person he names, role, phone and email as he gives them, keeps them.")}`;
  const out: string[] = [];
  const people = only ? [only] : file.members;
  if (!only) out.push(`Your team (${file.members.length}): ${file.members.map(sayMember).join("; ")}.`);
  for (const m of people) {
    const work = workOf(file, m, book, nowMs);
    out.push(`${sayMember(m)}, member id ${m.id}: ${work.length ? `${work.length} open` : "nothing open"}${work.length ? ":" : "."}`, ...work);
  }
  if (!only) {
    // THE OWNER IS A PERSON TOO (the test lane's Flow 3, 10-14: a deal given to him was read as nobody's). An open deal
    // not given to someone on the team is his (teamHolders: whoever started it, else the owner), so it is listed as his.
    const onTeam = new Set(file.members.map((m) => m.id));
    const given = new Set(file.held.filter((h) => h.kind === "deal" && onTeam.has(/* rule4-ok: an id that matches no record when none is kept, never said */ holderOf(h)?.memberId ?? -1)).map((h) => h.id));
    const yours = book.deals.filter((d) => dealOpen(d) && !given.has(d.id));
    if (yours.length) out.push(`You: ${yours.length} open deal${yours.length === 1 ? "" : "s"}:`, ...yours.map((d) => `- ${dealLine(d, book)}.`));
    // Held by someone STILL ON THE TEAM. Work whose holder has since left is nobody's again,
    // and shows here; it used to be under no person and not under "given to nobody" either.
    const { owners, nobody } = openTasksSplit(file, book);
    if (owners.length) out.push(`You: ${owners.length} open task${owners.length === 1 ? "" : "s"}:`, ...taskStories(owners, book, nowMs));
    if (nobody.length) out.push(`Open and given to nobody (${nobody.length}):`, ...taskStories(nobody, book, nowMs));
    if (!owners.length && !nobody.length) out.push("No open task is waiting for a person.");
  }
  return out.join("\n");
}

/**
 * The tasks each person holds, then the owner's own and the open tasks given to nobody: the part of the read the records
 * view does not carry. `owner`: the account's owner, and whether he is the one reading (teamActivity.ts "you").
 */
export function taskLines(file: TeamFile, book: Book, nowMs: number, owner: { name: string; userId: number; you: boolean } | null, only?: Member): string[] {
  const out: string[] = [];
  for (const m of only ? [only] : file.members) {
    const mine = [...file.held.filter((h) => h.kind === "task" && holderOf(h)?.memberId === m.id).map((h) => lineOf(h, book, nowMs)).filter((l): l is string => !!l),
      ...(dealTasksOf(file, book).get(m.id) ?? []).map((t) => `- #${t.id} ${storyOfTask(t, book.repairs.get(t.id), nowMs, book.moves.get(t.id), book.zone)}, on a deal ${m.name} has.`)];
    if (mine.length) out.push(`Tasks ${m.name} has (${mine.length}):`, ...mine);
  }
  const { owners, nobody } = openTasksSplit(file, book);
  if (owner && owners.length && (!only || only.userId === owner.userId)) {
    out.push(`${owner.you ? "Your own" : `${namePossessive(owner.name)}`} open tasks (${owners.length}):`, ...taskStories(owners, book, nowMs));
  }
  if (!only && nobody.length) out.push(`Open tasks given to nobody (${nobody.length}):`, ...taskStories(nobody, book, nowMs));
  return out;
}
