/**
 * A TEAM WORKING ONE BOOK, AS OPS OF THE TEAM MEMBER'S DESCRIPTION (New features 55 and 83; rebuilt on the descriptions,
 * 10-18): a person with no login put on the team (op add), their role or how to reach them (op update), taken off when they
 * hold no open work (op remove), work given to them by its #ids (op give), everything one person holds handed to them (op
 * hand_over); and the read of who has what and what each did (view work). Everyone who signs in to the account is on the
 * team under their own name, kept in step on every call. A person is their #id, or named (whose work is handed over):
 * matched among the team by their email or number, else their whole name (personMatch.ts). A new person is put on through
 * the team's horizontal op (records/team.ts addTeamMember: what he said only, never twice). Nobody is sent anything from here.
 */
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow, ViewSpec } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { addTeamMember, TEAM_ADD_FORM, TEAM_MEMBER_OPS } from "../../../records/team";
import { PERSON, askOf, matchPerson, type Person as Named } from "../../../personMatch";
import { TEAM_MEMBER } from "../../../entities/horizontal/teamMember";
import { getBusinessById } from "../../../db";
import { listPeople, type Person } from "../../../people";
import { currentLogin } from "../../../_core/loginScope";
import { namePossessive } from "../../../../shared/possessive";
import { readTeamRow, ROLES, saveTeam, type Member, type TeamFile } from "../teamStore";
import {
  TEAM_CHANGED, dealLine, dealsByStanding, give, holderOf, isOpenTask, lineOf, readBook, records, sayDay, sayMember, sayTeam, searches, spaced, storyOfTask,
  taskLines, teamList, withLogins, workOf, type Book,
} from "../teamRules";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

/** The team as it is, with everyone who signs in kept on it (saved first, so the #ids said back stay the same). */
async function teamNow(businessId: number): Promise<{ file: TeamFile; people: Person[]; several: boolean }> {
  let { file, was } = await readTeamRow(businessId);
  let people: Person[];
  try { people = (await listPeople(businessId)).people; } catch { return refuse("I could not read who is on your account just now, so nothing was changed. Ask again in a moment."); }
  const several = people.length > 1;
  if (several && withLogins(file, people)) {
    if (!(await saveTeam(businessId, file, was))) refuse(TEAM_CHANGED);
    ({ file, was } = await readTeamRow(businessId));
  }
  return { file, people, several };
}
async function bookOf(businessId: number): Promise<Book> {
  try { return await readBook(businessId); }
  catch { return refuse("I could not read the records just now, so nothing was changed. Ask again in a moment."); }
}
async function memberRowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const { TEAM_MEMBER_STORE } = await import("../../../entities/horizontal/teamMember");
  const p = await TEAM_MEMBER_STORE.get(businessId, id);
  return p ? rowOfProjection(TEAM_MEMBER, p) : fallback;
}
const memberOf = (file: TeamFile, row: RecordRow | null): Member => file.members.find((m) => m.id === row?.id) ?? refuse("That person is not on the team. Nothing was changed.");

// ── A person ─────────────────────────────────────────────────────────────────────

const ROLE = z.enum(ROLES).describe("leasing, admin, maintenance or owner.");

/** A new person on the team: everyone who signs in kept on it first (so the #ids said back stay), then the team's own add. */
async function add(businessId: number, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  await teamNow(businessId);
  return addTeamMember(businessId, patch, ctx);
}

async function update(businessId: number, row: RecordRow | null, patch: Patch, _ctx: ApplyCtx): Promise<Applied> {
  const { file } = await teamNow(businessId);
  const m = memberOf(file, row);
  const did: string[] = [];
  if (typeof patch.role === "string" && m.role !== patch.role) { m.role = patch.role; did.push(`${m.name} is now ${patch.role}`); }
  if (typeof patch.phone === "string" && m.phone !== patch.phone) { m.phone = patch.phone; did.push(`${namePossessive(m.name)} phone is ${patch.phone}`); }
  if (typeof patch.email === "string" && m.email !== patch.email) { m.email = patch.email; did.push(`${namePossessive(m.name)} email is ${patch.email}`); }
  if (!did.length) refuse(`${sayMember(m)} is on the team as said. Nothing was changed.`);
  if (!(await saveTeam(businessId, file))) refuse(TEAM_CHANGED);
  // WHAT IS ON FILE NOW (rule 5): the person read back after the save.
  const after = await memberRowNow(businessId, m.id, row!);
  if (after === row) refuse(`${m.name} could not be read back after the save, so nothing is said as changed.`);
  const k = after.fields;
  const onFile = [
    typeof patch.role === "string" ? `role ${String(k.role ?? "not on file")}` : "", typeof patch.phone === "string" ? `phone ${String(k.phone ?? "not on file")}` : "",
    typeof patch.email === "string" ? `email ${String(k.email ?? "not on file")}` : "",
  ].filter(Boolean);
  return { before: row!, after, changed: [], said: `${after.label}, on file now: ${onFile.join("; ")}.` };
}

async function remove(businessId: number, row: RecordRow | null, _patch: Patch, _ctx: ApplyCtx): Promise<Applied> {
  const { file } = await teamNow(businessId);
  const m = memberOf(file, row);
  if (m.userId != null) refuse(`${m.name} signs in to your account. People who sign in are added and removed by the owner in Settings, under People. Nothing was changed.`);
  const book = await bookOf(businessId);
  const still = workOf(file, m, book, Date.now(), false);
  if (still.length) refuse([`${m.name} still holds ${still.length} open piece${still.length === 1 ? "" : "s"} of work, so they are still on the team. Hand it to someone else first (op hand_over on the person who takes it, fromMemberId ${m.id}):`, ...still].join("\n"));
  file.members = file.members.filter((x) => x.id !== m.id);
  if (!(await saveTeam(businessId, file))) refuse(TEAM_CHANGED);
  return { before: row!, after: row!, changed: [], said: `${m.name} is off the team. What they held before stays in each record's history.` };
}

// ── Work given and handed on ─────────────────────────────────────────────────────

const GIVE_FORM = {
  taskIds: z.array(z.number().int().positive()).optional().describe("To-dos, repairs' tasks, move-ins or unit turns, by #id."),
  dealIds: z.array(z.number().int().positive()).optional().describe("Deals, by #id."),
  searchIds: z.array(z.number().int().positive()).optional().describe("Client searches, by #id (to a person who signs in)."),
  note: z.string().trim().min(1).optional().describe("What he wants them to know, in his words."),
};

/** These pieces of work to this person (op give): a task, a deal, a client search; work someone else had is a hand-off, said with who had it. */
async function giveWork(businessId: number, row: RecordRow | null, patch: Patch, _ctx: ApplyCtx): Promise<Applied> {
  const { file, several } = await teamNow(businessId);
  const member = memberOf(file, row);
  const book = await bookOf(businessId);
  const nowMs = Date.now();
  const at = new Date(nowMs).toISOString();
  const note = typeof patch.note === "string" ? patch.note : undefined;
  const unknown: string[] = [];
  const given: string[] = [];
  let changed = false;
  for (const id of (patch.taskIds as number[] | undefined) ?? []) {
    const t = book.tasks.find((x) => x.id === id);
    if (!t || !isOpenTask(t)) { unknown.push(t ? `#${id} (${t.title}) is already ${spaced(t.status)}` : `there is no task #${id}`); continue; }
    const { before } = give(file, "task", id, member, at, note);
    changed = true;
    given.push(`- #${t.id} ${storyOfTask(t, book.repairs.get(t.id), nowMs, book.moves.get(t.id), book.zone)}.${before && before.memberId !== member.id ? ` ${before.name} had it since ${sayDay(before.at, book.zone)}${before.note ? ` ("${before.note}")` : ""}.` : ""}`);
  }
  const { assignDeal, assignSearch, dealHolders } = await records();
  const dealIds = (patch.dealIds as number[] | undefined) ?? [];
  const hadDeal = dealIds.length && several ? await dealHolders(businessId, book.deals) : new Map();
  for (const id of dealIds) {
    const d = book.deals.find((x) => x.id === id);
    if (!d) { unknown.push(`there is no deal #${id}`); continue; }
    const had = hadDeal.get(id) as { userId: number | null; who: string } | undefined;
    if (!(await assignDeal(businessId, id, member.userId ?? null))) { unknown.push(`deal #${id} could not be given just now`); continue; }
    const { before } = give(file, "deal", id, member, at, note);
    changed = true;
    const prior = before && before.memberId !== member.id ? ` ${before.name} had it since ${sayDay(before.at, book.zone)}${before.note ? ` ("${before.note}")` : ""}.`
      : several && had && had.userId != null && had.userId !== member.userId ? ` ${had.who} had it.` : "";
    given.push(`- ${dealLine(d, book)}.${prior}`);
  }
  const searchIds = (patch.searchIds as number[] | undefined) ?? [];
  if (searchIds.length) {
    const { listSearches } = await searches();
    const { nameOfSearch } = await import("../clientSearch");
    const open = await listSearches(businessId).catch(() => refuse("I could not read the client searches just now, so nothing was changed. Ask again in a moment."));
    for (const id of searchIds) {
      const sr = open.find((x) => x.id === id);
      if (!sr) { unknown.push(`there is no open client search #${id}`); continue; }
      if (member.userId == null) { unknown.push(`the client search ${nameOfSearch(sr)}: ${member.name} does not sign in to the account, and a client search goes to someone who does`); continue; }
      if (!(await assignSearch(businessId, id, member.userId))) { unknown.push(`client search #${id} could not be given just now`); continue; }
      changed = true;
      given.push(`- client search #${sr.id} ${nameOfSearch(sr)}.`);
    }
  }
  if (changed && !(await saveTeam(businessId, file))) refuse(TEAM_CHANGED);
  if (!given.length) refuse(`Nothing was given.${unknown.length ? ` ${unknown.join("; ")}.` : ""}`);
  return {
    before: row!, after: row!, changed: [],
    said: [`${given.length} piece${given.length === 1 ? "" : "s"} of work given to ${member.name}${note ? ` with your note ("${note}")` : ""}.`, ...given,
      ...(unknown.length ? [`Not given: ${unknown.join("; ")}.`] : []),
      member.userId != null ? `${member.name} sees it in their own Team view. Nobody was sent anything.` : `Nobody was told: ${member.name} does not sign in to the account, so pass this on to them yourself.`].join("\n"),
  };
}

/** Everything one person holds, handed to this one (op hand_over): what they hold on the team's file, and what a person who signs in has on the records. */
async function handOver(businessId: number, row: RecordRow | null, patch: Patch, _ctx: ApplyCtx): Promise<Applied> {
  const { file } = await teamNow(businessId);
  const member = memberOf(file, row);
  // Whose work: by #id, or the person named, matched among the team (their email or number, else their whole name).
  let fromId = typeof patch.fromMemberId === "number" ? patch.fromMemberId : null;
  if (fromId == null && patch.from && typeof patch.from === "object") {
    const m = matchPerson(file.members.map((x) => ({ id: x.id, name: x.name, email: x.email ?? null, phone: x.phone ?? null })), patch.from as Named);
    if ("several" in m || "differs" in m) refuse(askOf(m, "people on the team", "op hand_over again", "fromMemberId"));
    if ("none" in m) refuse([`Nobody on the team is ${(patch.from as Named).name}. Nothing was changed.`, ...teamList(file)].join("\n"));
    fromId = (m as { one: { id: number } }).one.id;
  }
  if (fromId == null) refuse([`Whose work is being handed over? Nothing was changed.`, ...teamList(file)].join("\n"));
  const from = file.members.find((m) => m.id === fromId) ?? refuse([`Whose work is being handed over? Nobody on the team is #${fromId}. Nothing was changed.`, ...teamList(file)].join("\n"));
  if (from.id === member.id) refuse(`${from.name} already holds that work. Nothing was changed.`);
  const book = await bookOf(businessId);
  const nowMs = Date.now();
  const at = new Date(nowMs).toISOString();
  const note = typeof patch.note === "string" ? patch.note : undefined;
  const handed: string[] = [];
  const notMoved: string[] = [];
  const { assignDeal, assignSearch, heldWork } = await records();
  for (const h of file.held) {
    if (holderOf(h)?.memberId !== from.id || !lineOf(h, book, nowMs)) continue;
    if (h.kind === "deal" && from.userId != null) continue;
    give(file, h.kind, h.id, member, at, note);
    if (h.kind === "deal") await assignDeal(businessId, h.id, member.userId ?? null);
    handed.push(lineOf(h, book, nowMs)!);
  }
  if (from.userId != null) {
    const theirs = (await heldWork(businessId).catch(() => refuse("I could not read the records just now, so nothing was handed over. Ask again in a moment."))).filter((w) => w.userId === from.userId);
    for (const w of theirs) {
      if (w.kind === "search" && member.userId == null) { notMoved.push(`the client search ${w.label} stays with ${from.name}: a client search goes to someone who signs in`); continue; }
      if (w.kind === "deal") { give(file, "deal", w.id, member, at, note); await assignDeal(businessId, w.id, member.userId ?? null); }
      else await assignSearch(businessId, w.id, member.userId!);
      handed.push(`- ${w.kindLabel.toLowerCase()} #${w.id} ${w.label}${w.stage ? ` (${w.stage})` : ""}.`);
    }
  }
  if (handed.length && !(await saveTeam(businessId, file))) refuse(TEAM_CHANGED);
  return {
    before: row!, after: row!, wrote: handed.length > 0, changed: [],
    said: [handed.length ? `${namePossessive(from.name)} open work (${handed.length}) is now ${namePossessive(member.name)}${note ? `, with your note ("${note}")` : ""}.` : `${from.name} holds no open work, so nothing moved.`, ...handed,
      ...(notMoved.length ? [`Not moved: ${notMoved.join("; ")}.`] : []),
      ...(handed.length ? [member.userId != null ? `${member.name} sees it in their own Team view. Nobody was sent anything.` : `Nobody was told: ${member.name} does not sign in to the account, so pass this on to them yourself.`] : [])].join("\n"),
  };
}

export const TEAM_OPS: Record<string, OpSpec> = {
  add: {
    ...TEAM_MEMBER_OPS.add, fields: ["name", "phone", "email"], form: { role: ROLE.optional(), ...TEAM_ADD_FORM },
    example: { say: "Maria Lopez does maintenance, 415 555 0111", patch: { name: "Maria Lopez", role: "maintenance", phone: "415 555 0111", stated: ["name", "role", "phone"] } },
    run: (biz, _row, patch, ctx) => add(biz, patch, ctx),
  },
  update: {
    effect: "internal", form: { role: ROLE.optional(), phone: z.string().trim().min(1).max(32).optional(), email: z.string().trim().min(3).max(320).optional() },
    describe: "a person's role, phone or email on the team",
    example: { say: "Dana does leasing now", patch: { role: "leasing" } },
    run: update,
  },
  remove: {
    effect: "internal", soft: true,
    describe: "take a person with no login off the team, when they hold no open work (kept in each record's history)",
    example: { say: "take Jose off the team" },
    run: remove,
  },
  give: {
    effect: "internal", form: GIVE_FORM,
    describe: "give work to this person by its #ids (taskIds, dealIds, searchIds) with his note; work someone else had is a hand-off and says who had it; nobody is sent anything",
    example: { say: "give the Pruitt deal to Dana", patch: { dealIds: [41] } },
    run: giveWork,
  },
  hand_over: {
    effect: "internal", form: { fromMemberId: z.number().int().positive().optional().describe("The person whose open work ALL moves to this one, by #id."), from: PERSON.optional().describe("Or that person named: matched among the team by email or number, else by the whole name."), note: z.string().trim().min(1).optional().describe("What he wants them to know, in his words.") },
    describe: "everything one person holds (fromMemberId, or from: the person named) handed to this person",
    example: { say: "Dana is out this week, give her work to Jose", patch: { fromMemberId: 3 } },
    run: handOver,
  },
};

// ── Who has what, and what each did ──────────────────────────────────────────────

async function workView(businessId: number, _row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number }) {
  let team: Awaited<ReturnType<typeof teamNow>>;
  try { team = await teamNow(businessId); } catch (e) { if (e instanceof RefusedWrite) return { text: e.words }; throw e; }
  const { file, people, several } = team;
  let book: Book;
  try { book = await readBook(businessId); } catch { return { text: "I could not read the records just now, so I have no list to give. Ask again in a moment." }; }
  const { windowFrom } = await import("../../../entities/horizontal/businessViews");
  const { days, label } = windowFrom(args.days);
  const sinceMs = ctx.nowMs - days * 86_400_000;
  const member = typeof args.memberId === "number" ? file.members.find((m) => m.id === args.memberId) ?? null : null;
  if (typeof args.memberId === "number" && !member) return { text: [`Nobody on the team is #${args.memberId}.`, ...teamList(file)].join("\n") };
  const tz = ((await getBusinessById(businessId)) as { timezone?: string | null } | undefined)?.timezone ?? ctx.tz;
  if (several && (!member || member.userId != null)) {
    const { sayTeamView, teamView } = await import("../../../teamActivity");
    const viewer = currentLogin()?.userId ?? null;
    let view;
    try { view = await teamView(businessId, viewer, days, label); } catch { return { text: "I could not read the records just now, so I have no list to give. Ask again in a moment." }; }
    const holder = people.find((p) => p.holder);
    const owner = holder?.userId != null ? { name: holder.name, userId: holder.userId, you: holder.userId === viewer } : null;
    if (member) return { text: [sayTeamView(view, member.userId, tz), ...taskLines(file, book, ctx.nowMs, owner, member)].join("\n") };
    let holders: Awaited<ReturnType<Awaited<ReturnType<typeof records>>["dealHolders"]>> | null = null;
    let unread = false;
    try { holders = await (await records()).dealHolders(businessId, book.deals); } catch { unread = true; }
    return { text: [sayTeamView(view, undefined, tz), ...taskLines(file, book, ctx.nowMs, owner), ...dealsByStanding(book, sinceMs, label, holders), ...(unread ? ["Who has each deal could not be read just now, so it is not shown."] : [])].join("\n") };
  }
  if (member) return { text: sayTeam(file, book, ctx.nowMs, member) };
  return { text: [sayTeam(file, book, ctx.nowMs), ...dealsByStanding(book, sinceMs, label, null)].join("\n") };
}

export const TEAM_VIEWS: Record<string, ViewSpec> = {
  work: {
    one: false,
    form: { memberId: z.number().int().positive().optional().describe("One person, by #id."), days: z.number().int().min(1).max(366).optional().describe("The window asked about, days back: 1 today, 7 this week, 30 this month.") },
    describe: "the people on his account and team: each with the deals, client searches and tasks they have and where each stands, what each did in the window, his own open work, and the open work given to nobody",
    example: { say: "what is Dana working on?", args: { memberId: 3 } },
    run: workView,
  },
};

