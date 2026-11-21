/**
 * The team and who holds what, read and written (New feature 55; typed rows since G3.15b, 10-18).
 *
 * The people are the account's ONE team list (teamMembers, through server/team.ts and TEAM_MEMBER_STORE): the profile's
 * team and this one are the same rows. Who holds a piece of work is its hand-offs (workHandoffs, WORK_HANDOFF_STORE), one
 * row each, the newest the holder now. Both were one notes row of JSON per business ("team"); the copy moved them
 * (scripts/copy-g3-15b-1018.ts). Nothing is deleted (rule 5): a person taken off is marked, a hand-off is only added.
 *
 * WHO HOLDS A PIECE OF WORK IS READ AND WRITTEN ONLY THROUGH THESE FUNCTIONS.
 */
import { addTeamPerson, changeTeamPerson, removeTeamPerson, teamPeople, type TeamPerson } from "../../team";
import { WORK_HANDOFF_STORE } from "./entities/teamWork";

export const ROLES = ["leasing", "admin", "maintenance", "owner"] as const;
export type Role = (typeof ROLES)[number];
/** `userId`: the person has a login on the account (New feature 83); without it, a name on the team only. */
export type Member = { id: number; name: string; role?: Role | string; phone?: string; email?: string; userId?: number };
/** One entry of a piece of work's history; `rowId`: the hand-off's own row, once written. */
export type HeldEntry = { memberId: number; name: string; at: string; note?: string; rowId?: number };
/** One piece of work and everyone who has held it, oldest first; the last entry is who has it now. */
export type Held = { kind: "task" | "deal"; id: number; history: HeldEntry[] };
export type TeamFile = { members: Member[]; held: Held[] };

const memberOf = (p: TeamPerson): Member => ({ ...p });

/** The team and its hand-offs, as one file for the team tool. A read that fails THROWS (never an empty team). */
export async function readTeam(businessId: number): Promise<TeamFile> {
  const members = (await teamPeople(businessId)).map(memberOf);
  const rows = await WORK_HANDOFF_STORE.find(businessId, {});
  if (!Array.isArray(rows)) throw new Error(rows.refused);
  const held = new Map<string, Held>();
  // Oldest first, by when each was given, then by its row.
  const ordered = rows.slice().sort((a, b) => String(a.facts.givenAt).localeCompare(String(b.facts.givenAt)) || a.id - b.id);
  for (const r of ordered) {
    const kind = r.facts.workKind as Held["kind"];
    const id = Number(r.facts.workId);
    const key = `${kind}:${id}`;
    const h = held.get(key) ?? { kind, id, history: [] };
    h.history.push({ memberId: Number(r.facts.memberId), name: String(r.facts.memberName ?? ""), at: new Date(String(r.facts.givenAt)).toISOString(), ...(r.facts.note ? { note: String(r.facts.note) } : {}), rowId: r.id });
    held.set(key, h);
  }
  return { members, held: Array.from(held.values()) };
}

/** The team's record; `was` is kept for the callers' shape (the rows are written one by one, so none is ever written over). */
export async function readTeamRow(businessId: number): Promise<{ file: TeamFile; was: string | null }> {
  return { file: await readTeam(businessId), was: null };
}

/**
 * The file written back, row by row: a person added since it was read (an id of 0 or below, given by withLogins) is made, one
 * whose facts changed is changed, one no longer on it is taken off (marked), and each hand-off with no row yet is added.
 * True when every write was made; a refusal is thrown in his words.
 */
export async function saveTeam(businessId: number, file: TeamFile, _was?: string | null): Promise<boolean> {
  const onFile = await teamPeople(businessId);
  const madeId = new Map<number, number>();
  for (const m of file.members) {
    if (m.id <= 0) {
      const made = await addTeamPerson(businessId, { name: m.name, ...(m.role ? { role: m.role } : {}), ...(m.phone ? { phone: m.phone } : {}), ...(m.email ? { email: m.email } : {}), ...(m.userId != null ? { userId: m.userId } : {}) });
      madeId.set(m.id, made.id);
      continue;
    }
    const was = onFile.find((p) => p.id === m.id);
    if (!was) continue;
    const patch: Partial<Omit<TeamPerson, "id">> = {};
    for (const k of ["name", "role", "phone", "email"] as const) if ((m[k] ?? "") !== (was[k] ?? "")) patch[k] = m[k] ?? "";
    if ((m.userId ?? null) !== (was.userId ?? null)) patch.userId = m.userId;
    if (Object.keys(patch).length && !(await changeTeamPerson(businessId, m.id, patch))) return false;
  }
  const still = new Set(file.members.map((m) => m.id));
  for (const p of onFile) if (!still.has(p.id) && !(await removeTeamPerson(businessId, p.id))) return false;
  for (const h of file.held) {
    for (const e of h.history) {
      if (e.rowId != null) continue;
      const memberId = madeId.get(e.memberId) ?? e.memberId;
      const w = await WORK_HANDOFF_STORE.create(businessId, { workKind: h.kind, workId: h.id, memberId, memberName: e.name, givenAt: e.at, ...(e.note ? { note: e.note } : {}) });
      if (!w.ok) throw new Error(w.refused);
      e.rowId = w.id;
    }
  }
  return true;
}
