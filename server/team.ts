/**
 * HIS TEAM, ONE LIST, ONE DOOR (G3.15b, 10-18).
 *
 * There were two: the profile's team (businesses.team, a JSON list: Settings, Team and the old profile tool) and the
 * brokerage's team page (a notes row of JSON, the team tool). Both read and write these rows now (teamMembers, through
 * TEAM_MEMBER_STORE): the profile, the account card, Settings and the trade's team tool see the same people with the same
 * ids. A person is changed and taken off by their id, never by their name. Nothing is deleted (rule 5): one taken off is
 * marked removed.
 */
import { TEAM_MEMBER_STORE } from "./entities/horizontal/teamMember";
import type { StoreCtx } from "./entities/store";
import { nullsStated } from "./entities/stated";

/** One person on his team, by their own #id (the row's). */
export type TeamPerson = { id: number; name: string; role?: string; phone?: string; email?: string; userId?: number };

/** The person as the store keeps them, as the readers name them. Pure. */
function personOf(p: { id: number; facts: Record<string, unknown> }): TeamPerson {
  const f = p.facts;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  return {
    id: p.id, name: String(f.name ?? "").trim(),
    ...(str(f.role) ? { role: str(f.role) } : {}),
    ...(str(f.phone) ? { phone: str(f.phone) } : {}),
    ...(str(f.email) ? { email: str(f.email) } : {}),
    ...(typeof f.userId === "number" ? { userId: f.userId } : {}),
  };
}

/** Everyone on his team, oldest first. A read that fails THROWS: it is never "just you". */
export async function teamPeople(businessId: number): Promise<TeamPerson[]> {
  const found = await TEAM_MEMBER_STORE.find(businessId, {});
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found.map(personOf).sort((a, b) => a.id - b.id);
}

/** A fact given as none (no text) is left out of a new person. Pure. */
const given = (m: Partial<Omit<TeamPerson, "id">>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined && v !== null && !(typeof v === "string" && !v.trim())).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));

/** A person added to the team; their new #id. A refusal is thrown in his words. */
export async function addTeamPerson(businessId: number, m: Omit<TeamPerson, "id">, ctx: StoreCtx = {}): Promise<TeamPerson> {
  const w = await TEAM_MEMBER_STORE.create(businessId, given(m), ctx);
  if (!w.ok) throw new Error(w.refused);
  return personOf(w.after);
}

/**
 * What was said of a person on the team, by their #id: each fact given changes (null or "" takes one off). False when this
 * business has no such person; a refusal is thrown in his words.
 */
export async function changeTeamPerson(businessId: number, id: number, patch: Partial<Omit<TeamPerson, "id">>, ctx: StoreCtx = {}): Promise<TeamPerson | false> {
  const facts = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined).map(([k, v]) => [k, typeof v === "string" ? (v.trim() || null) : v]));
  if (facts.name === null) delete facts.name;
  if (!Object.keys(facts).length) {
    const p = await TEAM_MEMBER_STORE.get(businessId, id);
    return p ? personOf(p) : false;
  }
  const w = await TEAM_MEMBER_STORE.update(businessId, id, facts, { ...ctx, clear: nullsStated(facts) });
  if (!w.ok && w.missing) return false;
  if (!w.ok) throw new Error(w.refused);
  return personOf(w.after);
}

/** A person taken off the team by their #id: marked, never deleted. False when this business has no such person on it. */
export async function removeTeamPerson(businessId: number, id: number, ctx: StoreCtx = {}): Promise<boolean> {
  const w = await TEAM_MEMBER_STORE.remove(businessId, id, ctx);
  if (!w.ok && w.missing) return false;
  if (!w.ok) throw new Error(w.refused);
  return true;
}

/**
 * THE PROFILE'S TEAM AS SETTINGS SAVES IT (Settings, Team): each person on the form by their #id is changed to what the form
 * says, one with no id is added, and one on file the form no longer has is taken off (marked). A person who signs in to the
 * account is not taken off here (they are added and removed under People). Returns the team as it stands.
 */
export async function saveProfileTeam(businessId: number, form: Array<{ id?: number; name: string; role?: string; phone?: string; email?: string }>): Promise<TeamPerson[]> {
  const onFile = await teamPeople(businessId);
  const kept = new Set<number>();
  for (const m of form) {
    const facts = { name: m.name, role: m.role ?? "", phone: m.phone ?? "", email: m.email ?? "" };
    const was = m.id != null ? onFile.find((p) => p.id === m.id) : undefined;
    if (was) {
      kept.add(was.id);
      const changed = (["name", "role", "phone", "email"] as const).filter((k) => (was[k] ?? "") !== (facts[k] ?? "").trim());
      if (changed.length) await changeTeamPerson(businessId, was.id, Object.fromEntries(changed.map((k) => [k, facts[k]])), { op: "settings" });
    } else {
      await addTeamPerson(businessId, facts, { op: "settings" });
    }
  }
  for (const p of onFile) if (!kept.has(p.id) && p.userId == null) await removeTeamPerson(businessId, p.id, { op: "settings" });
  return teamPeople(businessId);
}
