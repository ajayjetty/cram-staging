/**
 * HIS TEAM, THE TEAM MEMBER CONTRACT'S DOOR (horizontal: every business has a team; 10-18). query_records lists the people on
 * his team with their #ids; change_record puts a person with no login on it (op add), changes their role, phone or email (op
 * update), and takes one off (op remove, marked, never deleted). Written through server/team.ts, the contract's one door.
 *
 * A person added who is already on the team (their email or number, else their whole name: personMatch.ts) is asked about,
 * never added twice. Only the facts he said are kept (provenance). A trade with work its people hold (a brokerage's deals
 * and client searches) gives its own entry over this one, with these ops beside its own (realestate/entities/teamDoor.ts).
 */
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "./types";
import { rowOfProjection, type DoorOverlay } from "./doors";
import { RefusedWrite } from "../entities/store";
import { provenanceForm, type EntityContract } from "../entities/defineEntity";
import { TEAM_MEMBER, TEAM_MEMBER_STORE } from "../entities/horizontal/teamMember";
import { gateSaid } from "../provenanceGate";
import { askOf, matchPerson } from "../personMatch";
import { forClaude } from "../whichOne";
import { addTeamPerson, changeTeamPerson, removeTeamPerson, teamPeople, type TeamPerson } from "../team";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const CONTRACT = TEAM_MEMBER as unknown as EntityContract;

/** A person as said back: their name, then what they do and how to reach them. Pure. */
const sayPerson = (m: Pick<TeamPerson, "name" | "role" | "phone" | "email">) => {
  const bits = [m.role, m.phone, m.email].filter(Boolean);
  return `${m.name}${bits.length ? ` (${bits.join(", ")})` : ""}`;
};

async function people(businessId: number): Promise<TeamPerson[]> {
  try { return await teamPeople(businessId); } catch { return refuse("I could not read your team just now, so nothing was changed. Ask again in a moment."); }
}
async function rowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const p = await TEAM_MEMBER_STORE.get(businessId, id);
  return p ? rowOfProjection(CONTRACT, p) : fallback;
}

/** What he said of a new person on the team, fact by fact (provenance): one passed and not stated, or guessed, is asked back. */
const TEAM_PROVENANCE = provenanceForm([[CONTRACT, ["name", "role", "phone", "email"]]]);
export const TEAM_ADD_FORM = {
  samePerson: z.boolean().optional().describe("Only on his word: false when he says this is someone new though one of that name is on the team."),
  ...TEAM_PROVENANCE.shape,
};

/**
 * A PERSON WITH NO LOGIN PUT ON THE TEAM (op add): only what he said kept; one already on it by their email or number, or
 * their whole name, is asked about and nothing is added. Their #id is their row's.
 */
export async function addTeamMember(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const { patch, asked } = gateSaid(TEAM_PROVENANCE, rawPatch, ["name"], "change_record op update on the person with that fact, and the fact named in stated, keeps it.");
  const name = String(patch.name);
  const str = (k: string) => (typeof patch[k] === "string" && String(patch[k]).trim() ? String(patch[k]).trim() : undefined);
  if (rawPatch.samePerson !== false) {
    const on = (await people(businessId)).map((p) => ({ id: p.id, name: p.name, email: p.email ?? null, phone: p.phone ?? null }));
    const m = matchPerson(on, { name, ...(str("email") ? { email: str("email")! } : {}), ...(str("phone") ? { phone: str("phone")! } : {}), ...(rawPatch.samePerson === true ? { samePerson: true } : {}) });
    if ("one" in m) refuse(`${m.one.name} is on the team already (#${m.one.id}). Nothing was added.\n\n${forClaude(`op update on #${m.one.id} changes their role, phone or email; if he says this is someone else, op add again with samePerson false.`)}`);
    if ("several" in m || "differs" in m) refuse(askOf(m, "people on the team", "op update", "targetId"));
  }
  let made: TeamPerson;
  try { made = await addTeamPerson(businessId, { name, ...(str("role") ? { role: str("role") } : {}), ...(str("phone") ? { phone: str("phone") } : {}), ...(str("email") ? { email: str("email") } : {}) }, { op: "add", said: ctx.reason }); }
  catch (e) { return refuse(`${name} could not be put on the team just now: ${(e as Error)?.message ?? e}. Nothing was changed.`); }
  const after = await rowNow(businessId, made.id, { id: made.id, label: made.name, fields: {} });
  return { before: { id: 0, label: made.name, fields: {} }, after, changed: [{ field: "name", after: made.name }], said: `${sayPerson(made)} is on the team (#${made.id}).${asked ? `\n\n${asked}` : ""}` };
}

async function update(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const was = (await people(businessId)).find((p) => p.id === row?.id) ?? refuse("That person is not on the team. Nothing was changed.");
  const facts: Partial<Omit<TeamPerson, "id">> = {};
  for (const k of ["name", "role", "phone", "email"] as const) if (typeof patch[k] === "string" && patch[k] !== (was[k] ?? "")) facts[k] = String(patch[k]);
  if (!Object.keys(facts).length) refuse(`${sayPerson(was)} is on the team as said. Nothing was changed.`);
  const now = await changeTeamPerson(businessId, was.id, facts, { op: "update", said: ctx.reason });
  if (!now) refuse("That person is not on the team. Nothing was changed.");
  return { before: row!, after: await rowNow(businessId, was.id, row!), changed: Object.keys(facts).map((k) => ({ field: k, before: String(was[k as keyof TeamPerson] ?? ""), after: String(facts[k as keyof typeof facts] ?? "") })), said: `${sayPerson(now as TeamPerson)} now.` };
}

async function remove(businessId: number, row: RecordRow | null, _patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const was = (await people(businessId)).find((p) => p.id === row?.id) ?? refuse("That person is not on the team. Nothing was changed.");
  if (was.userId != null) refuse(`${was.name} signs in to your account. People who sign in are added and removed by the owner in Settings, under People. Nothing was changed.`);
  if (!(await removeTeamPerson(businessId, was.id, { op: "remove", said: ctx.reason }))) refuse("That person is not on the team. Nothing was changed.");
  return { before: row!, after: row!, changed: [], said: `${was.name} is off the team.` };
}

/** What may be done to a person on the team, for every business. */
export const TEAM_MEMBER_OPS: Record<string, OpSpec> = {
  add: {
    effect: "internal", creates: true, fields: ["name", "role", "phone", "email"], form: TEAM_ADD_FORM, notOnCard: ["stated", "inferred", "samePerson"],
    describe: "put a NEW person with no login on the team: their name, role, phone and email as said (people who sign in are on it already); stated names each fact he said; one already on the team by email, number or whole name is asked about, never added twice",
    example: { say: "Maria Lopez helps at the front desk, 415 555 0111", patch: { name: "Maria Lopez", role: "front desk", phone: "415 555 0111", stated: ["name", "role", "phone"] } },
    run: (biz, _row, patch, ctx) => addTeamMember(biz, patch, ctx),
  },
  update: {
    effect: "internal", fields: ["name", "role", "phone", "email"],
    describe: "a person's name, role, phone or email on the team",
    example: { say: "Dana's email is dana@example.com now", patch: { email: "dana@example.com" } },
    run: update,
  },
  remove: {
    effect: "internal", soft: true,
    describe: "take a person with no login off the team (marked, kept in each record's history)",
    example: { say: "take Jose off the team" },
    run: remove,
  },
};

/** THE TEAM'S DOOR FOR EVERY BUSINESS: its people listed by query_records, put on, changed and taken off by its ops. */
export const teamMemberDoor: DoorOverlay = {
  entities: [TEAM_MEMBER.name],
  synonyms: ["team", "staff", "employee", "who works here"],
  display: ["name"],
  ops: TEAM_MEMBER_OPS,
};
