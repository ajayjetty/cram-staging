/**
 * WHAT MAY BE DONE TO A TENANCY, DECLARED ON ITS DESCRIPTION (tenancies rebuilt on the descriptions, 10-18). Each operation
 * is an OpSpec with its own behaviour (`run`), run by change_record: the tenancy found by its #id (none for one that makes
 * a tenancy), the patch checked by the op's typed form, then made now or held for his yes by its declared effect (shared/gatedActions.ts). Every write goes
 * through the tenancy's store and its lists' stores (tenancyFacts.ts saveTenancy composes them under the tenancy's version,
 * the g11 guard), the building's store and the move-in's store; all of one call is one change set, so "undo" puts it back
 * together. A refusal is said in his words and nothing is kept.
 *
 * Written fresh on the contracts (tenancy.ts, moveIn.ts, property.ts). Nothing here sends anything.
 */
import { periodOnPatch } from "../../../entities/datePrecision";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { provenanceForm, type EntityContract, type Projection } from "../../../entities/defineEntity";
import { formBut, givenFields, neededFields, saidFields } from "../../../entities/saidFields";
import { gateSaid } from "../../../provenanceGate";
import { heldSaid } from "../../../entities/store";
import { addContact, changeContact } from "../../../contacts";
import { contactsRead } from "../../../contactsRead";
import { completeTask, writeTask } from "../../../taskStore";
import { forClaude } from "../../../whichOne";
import { namePossessive } from "../../../../shared/possessive";
import { leaseDaySaid } from "../../../../shared/leaseDaySaid";
import { dayIn, inPlace, leaseState } from "../leaseDay";
import { zoneOf } from "../zone";
import { kindOf } from "../propertyKinds";
import { rentMonthlyShown } from "../rentWords";
import { sayUnit, unitKey } from "../units";
import { factsOfTenancy, saveTenancy, type ChargeLine, type TenancyFacts } from "../tenancyFacts";
import { standingTenancies, tenancyById, tenancyRows, type Tenancy } from "../tenancyStore";
import { readVacancies } from "../leasingStore";
import { createMoveIn, saveMoveIn, type KeptMoveIn, type MoveIn } from "../moveInStore";
import { PROPERTY_STORE, TENANCY_STORE } from "./index";
import { TENANCY } from "./tenancy";
import { CHARGE_KINDS, RENEWAL_STATUSES } from "./vocabularies";
import { copyOfMove, moveIns, owedLine, unreadLeaseFiles } from "./tenancyReads";
import { MOVE_IN_ASKED, oneAtATime, openMoveInFor, type MoveInAsked } from "./moveInOps";
import { BUILDING_BY_ADDRESS, settleBuilding } from "./propertyOps";
import { KEYS_BACK, LISTED, chargeSaid, checklistFor, itemOf, leavingLine, linesSaid, promiseState, refuse, sayChecklist, sayDay, turnSummary, usd } from "./tenancyShared";

// ── Shared ───────────────────────────────────────────────────────────────────────

const T = TENANCY as unknown as EntityContract;
const DAY = TENANCY.schemaOf("leaseStartOn");
const MONEY = z.number().min(0);
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });
const today = async (businessId: number) => dayIn(await zoneOf(businessId));
const same = (a: string | null | undefined, b: string | null | undefined) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/** The tenancy the row is, as kept; refused when it is gone. */
async function tenancyOf(businessId: number, row: RecordRow | null): Promise<Tenancy> {
  const t = row ? await tenancyById(businessId, row.id) : null;
  return t ?? refuse("That tenant is not on file. Nothing was changed.");
}
/** The tenancy as the doors hand it out, read now. */
async function rowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const p = await TENANCY_STORE.get(businessId, id);
  return p ? rowOfProjection(T, p) : fallback;
}
/** The building a tenancy or a write is on, by its #id, through its store. */
async function buildingOf(businessId: number, id: number): Promise<{ id: number; address: string; propertyType: string | null; managed: boolean } | null> {
  const p = await PROPERTY_STORE.get(businessId, id);
  if (!p) return null;
  return { id: p.id, address: String(p.facts.address ?? ""), propertyType: (p.untyped.propertyType as string | undefined) ?? (p.facts.propertyType as string | null) ?? null, managed: p.bookkeeping.managed === true };
}
const whereOf = (t: Pick<Tenancy, "unit">, address: string) => `${address}${t.unit ? `, ${sayUnit(t.unit)}` : ""}`;
/** What an op did, as the doors hand it back: the tenancy before and after, the fields that moved, and its words. */
async function appliedOn(businessId: number, before: RecordRow, fields: string[], note: string[], said?: string): Promise<Applied> {
  const after = await rowNow(businessId, before.id, before);
  return {
    before, after, 
    changed: fields.map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") })),
    ...(note.length ? { note: note.join(" ") } : {}), ...(said ? { said } : {}),
  };
}
/** The tenancy's facts written back under the version read; another write since refuses the whole call. */
async function saveOrRefuse(t: Tenancy, facts: TenancyFacts | null, patch: Parameters<typeof saveTenancy>[2], ctx: ApplyCtx, op: string): Promise<void> {
  if (!(await saveTenancy(t, facts, patch, { said: ctx.reason, op }))) refuse(`${namePossessive(t.tenantName)} record was changed by something else at the same moment, so nothing was recorded. Say it again.`);
}

// ── A new tenant ─────────────────────────────────────────────────────────────────

/**
 * THE FACTS A NEW TENANT TAKES: the tenancy's create form (its contract, rule 1), but the two the add works out itself. A fact
 * the contract gives an op of its own (what is owed, a notice, a signing) is forbidden there, with why.
 */
const SET_BY_ADD = {
  status: "a new tenancy is current or future by its start day, worked out here",
  source: "a tenant put on file in chat came from his word",
};
const ADD_FIELDS = formBut(T.createShape, SET_BY_ADD);
/**
 * WHAT HE SAID AND WHAT WAS GUESSED, BY FACT (provenance, entity program phase 1): every fact of the add but its links and
 * ADD_UNGATED (saidFields, from the contract); a fact passed and not named in `stated`, or given as `inferred`, is taken out
 * before anything is written and asked back.
 */
/** What the add's gate does not hold (the owner's call, 10-20: the gate covers what it always covered). */
const ADD_UNGATED = {
  tenantName: "the tenant's name names the tenancy; never asked back",
  certifiedOn: "taken by the add since 10-20; not held by its gate", recertifyBy: "taken by the add since 10-20; not held by its gate",
};
const ADD_SAID = saidFields(T, ADD_FIELDS, ADD_UNGATED);
const ADD_PROVENANCE = provenanceForm([[T, ADD_SAID]]);
const ADD_FORM = {
  propertyId: z.number().int().positive().optional().describe("The building's #id. A building not on file yet: its address instead."),
  ...BUILDING_BY_ADDRESS,
  moveIn: z.object(MOVE_IN_ASKED).strict().optional().describe("When he says they are moving in too: their move-in opened in the same call, with the checklist for the building."),
  ...ADD_PROVENANCE.shape,
  newContact: z.boolean().optional().describe("true when he says the tenant is someone new, not a contact of the same name on file."),
  newTenancy: z.boolean().optional().describe("true when he says this is another tenancy beside one on file that may be it (the same tenant at the building, a unit or a lease start not given on one of them)."),
  managed: z.boolean().optional().describe("false ONLY when he says he does not manage the building (a listing let for its owner)."),
  phone: z.string().trim().min(1).max(40).optional().describe("Their number, as he says it: kept on their contact."),
  email: z.string().trim().min(1).max(200).optional().describe("Their email, as he says it: kept on their contact."),
};

async function addTenant(businessId: number, _row: RecordRow | null, given: Patch, ctx: ApplyCtx): Promise<Applied> {
  // ONLY WHAT HE SAID IS KEPT (provenance): a lease fact passed and not stated, or guessed, is handed back to be asked.
  // A fact the tenant cannot be put on file without (their name), held so, adds nothing and is asked back.
  const { patch } = gateSaid(ADD_PROVENANCE, given, neededFields(T, ADD_SAID), "change_record op add again with that fact named in stated keeps it.");
  const out = await addTenantGated(businessId, patch, ctx);
  const heldTail = heldSaid(ADD_PROVENANCE.gate(given).held, [], `change_record op update on tenant #${out.after.id} with that fact, and the fact named in stated, keeps it.`);
  // The Done line names what was kept, never a fact held back (AUDIT-1).
  return heldTail ? { ...out, kept: patch, note: [out.note, heldTail].filter(Boolean).join("\n\n") } : out;
}

async function addTenantGated(businessId: number, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const tenant = String(patch.tenantName ?? "").trim();
  if (!tenant) refuse("No tenant was named. Nothing was added.");
  // The building: by its #id; or the address he gave, its building on file, asked about when it is only LIKE one on file
  // (his typed answer: propertyId, or newBuilding), or put on file (propertyOps.ts settleBuilding).
  const at = await settleBuilding(businessId, patch, ctx.reason, "Nothing was added.")
    ?? refuse("Which building is the tenant in? Nothing was added; pass its #id, or its address for one not on file.");
  const madeBuilding = at.made;
  const building = (await buildingOf(businessId, at.id))!;
  // His contacts, read strictly: unreadable is never "nobody of that name".
  let contacts: Array<{ id: number; name: string; email?: string | null; phone?: string | null; deletedAt?: unknown; mergedIntoId?: number | null }>;
  try { contacts = await contactsRead(businessId); } catch { return refuse("Your contacts could not be read just now, so nothing was added."); }
  contacts = contacts.filter((c) => !c.deletedAt && c.mergedIntoId == null);
  let contactId = typeof patch.tenantContactId === "number" ? patch.tenantContactId : null;
  if (contactId != null && !contacts.some((c) => c.id === contactId)) refuse(`There is no contact #${contactId} in your contacts. Nothing was added.`);
  const here = await tenancyRows(businessId, { propertyId: [building.id] });
  const namedSame = contacts.filter((c) => same(c.name, tenant));
  // NOBODY ON FILE IS LINKED FOR THEIR NAME: a contact of that name is asked about, with the ids, unless a tenant here is already linked to one.
  if (contactId == null && patch.newContact !== true && namedSame.length) {
    const linked = here.find((x) => x.status !== "past" && same(x.tenantName, tenant) && x.customerId != null && namedSame.some((c) => c.id === x.customerId));
    if (linked) contactId = linked.customerId;
    else {
      const told = (c: { email?: string | null; phone?: string | null }) => [c.phone?.trim(), c.email?.trim()].filter(Boolean).join(", ") || "no number or email on it";
      refuse([
        `Nothing was added yet: ${namedSame.length === 1 ? `${tenant} is in your contacts. Is this tenant them, or someone new?` : `${namedSame.length} contacts are named ${tenant}. Which one is this tenant, or someone new?`}`,
        ...namedSame.map((c) => `- ${tenant}: ${told(c)}`), "",
        forClaude(`their contact ids, in that order: ${namedSame.map((c) => `#${c.id}`).join(", ")}. When he says which, the same call with tenantContactId; when he says someone new, with newContact true. Do not pick one for him.`),
      ].join("\n"));
    }
  }
  // THE TENANCY IDENTITY RULE (tenancyIdentity.ts; RC1, the owner 10-23): its suite, its tenant and its lease start. The same tenant
  // in the same unit from the same day is that tenancy, never a second; one that may be it (a unit or a start blank on a side) is
  // asked about, with its id (a second row for the same tenant counts them twice). A tenancy of another unit or start is another.
  const { sameTenanciesOf } = await import("../tenancyIdentity");
  const live = here.filter((x) => x.status !== "past" || !!x.fellThroughOn);
  const key = { propertyId: building.id, unit: typeof patch.unit === "string" ? patch.unit : null, contactId, tenantName: tenant, leaseStartOn: typeof patch.leaseStartOn === "string" ? patch.leaseStartOn : null };
  const { exact, blank: sameName } = sameTenanciesOf(live, key);
  if (exact.length) {
    refuse(`${tenant} is already on file as a tenant at ${building.address}, ${sayUnit(String(exact[0].unit ?? "").trim())}, from ${leaseDaySaid(String(exact[0].leaseStartOn))}: ${exact.map((x) => `#${x.id}`).join(", ")}. Nothing was added.\n\n`
      + forClaude("the same tenant, unit and lease start is that tenancy; change_record on it (op update) changes its lease."));
  }
  if (sameName.length && patch.newTenancy !== true) {
    refuse(`${sameName.length === 1 ? `${tenant} is already on file as a tenant at ${building.address}` : `${sameName.length} tenancies of ${tenant} are on file at ${building.address}`}: ${sameName.map((x) => `#${x.id}${x.unit?.trim() ? ` (${x.unit.trim()})` : ""}${x.leaseStartOn ? ` from ${leaseDaySaid(String(x.leaseStartOn))}` : ""}${x.fellThroughOn && x.status === "past" ? ", a lease that fell through" : ""}`).join("; ")}. Is this that tenancy, or another one? Nothing was changed.\n\n`
      + forClaude("change_record on that tenancy (op update) changes its lease; a lease that fell through comes back by op lease_on; the same call with newTenancy true adds another tenancy beside it. Do not pick one for him."));
  }
  const phone = typeof patch.phone === "string" ? patch.phone : undefined;
  const email = typeof patch.email === "string" ? patch.email.toLowerCase() : undefined;
  let contactLine = "";
  if (contactId == null) {
    const made = await addContact(businessId, { name: tenant, ...(phone ? { phone } : {}), ...(email ? { email } : {}) }, { source: "manual", said: ctx.reason });
    contactId = made.id;
    // THE CONTACT MADE IS SAID (D14, the owner's yes 10-21: Wexford Optics was made a contact here and nothing said so, so the reply
    // told him they were not in his contacts).
    contactLine = ` ${tenant} is in your contacts now (contact #${made.id}).`;
    if (phone || email) contactLine += ` Their ${[email ? "email" : "", phone ? "number" : ""].filter(Boolean).join(" and ")} ${email && phone ? "are" : "is"} on their contact.`;
  } else if (phone || email) {
    // An empty detail is filled; one on file is never written over, and is said.
    const c = contacts.find((x) => x.id === contactId)!;
    const fill: Record<string, string> = {};
    const kept: string[] = [];
    if (email) { if (!c.email) fill.email = email; else if (!same(c.email, email)) kept.push(`their email on file stays ${c.email}`); }
    if (phone) { if (!c.phone) fill.phone = phone; else if (c.phone.trim() !== phone.trim()) kept.push(`their number on file stays ${c.phone}`); }
    if (Object.keys(fill).length) {
      await changeContact(businessId, contactId, fill, { said: ctx.reason } as never);
      contactLine += ` Their ${Object.keys(fill).map((k) => (k === "email" ? "email" : "number")).join(" and ")} ${Object.keys(fill).length === 1 ? "is" : "are"} on their contact now.`;
    }
    if (kept.length) contactLine += ` ${kept.join("; ")} (a different one came with this).`;
  }
  const day = await today(businessId);
  const startOn = typeof patch.leaseStartOn === "string" ? patch.leaseStartOn : null;
  const status = startOn && startOn > day ? "future" : "current";
  const facts: Record<string, unknown> = {
    // Every fact of the add he gave (the contract's create form), then what the add works out.
    ...givenFields(patch, ADD_FIELDS),
    // The days and the rent in their typed fields alone (the owner, 10-21: no text copy; a day said vaguely is not taken by the
    // form and is asked back).
    propertyId: building.id, tenantName: tenant, tenantContactId: contactId, status, source: "chat",
  };
  const w = await TENANCY_STORE.create(businessId, facts, { said: ctx.reason, op: "add" });
  if (!w.ok) refuse(w.refused);
  const made = (w as { after: Projection }).after;
  // The building is one he manages, unless he said he does not.
  if (patch.managed !== false && !building.managed) {
    const m = await PROPERTY_STORE.update(businessId, building.id, {}, { columns: { managed: true }, said: ctx.reason });
    if (!m.ok) refuse(m.refused);
  }
  // Who is already in that unit is said (two tenants in one unit is real: recorded, never blocked).
  const inUnit = unitKey(patch.unit as string | undefined) ? here.filter((x) => x.status !== "past" && unitKey(x.unit) === unitKey(patch.unit as string)) : [];
  const after = rowOfProjection(T, made);
  // THEIR MOVE-IN, IN THIS SAME CHANGE SET (moveInOps.ts openMoveInFor), one call: when he says they are moving in, and when the
  // lease recorded starts after today (D16, the owner's yes 10-21: the move-in was opened only three steps after the lease was).
  const movingIn = patch.moveIn || status === "future" ? await openMoveInFor(businessId, after.id, (patch.moveIn ?? {}) as MoveInAsked, ctx) : null;
  // A LEASE FILE ON FILE AND NOT READ INTO ANY TENANCY (Bug 402): said for Claude, so the lease is never told as missing.
  const unread = await unreadLeaseFiles(businessId);
  // WHAT IS ON FILE, FROM THE TENANCY AS ITS STORE WROTE IT (rule 5: never the input): its unit, days and rent.
  const kept = made.facts as Record<string, unknown>;
  const str = (k: string) => (typeof kept[k] === "string" && (kept[k] as string).trim() ? (kept[k] as string) : null);
  const bits = [str("unit") ? sayUnit(str("unit")!) : "", str("leaseStartOn") ? `from ${leaseDaySaid(str("leaseStartOn")!)}` : "", str("leaseEndOn") ? `lease to ${leaseDaySaid(str("leaseEndOn")!)}` : "", typeof kept.rentMonthly === "number" ? `rent ${usd(kept.rentMonthly)} a month` : "",
    // The deposit as kept (F2/03): its figure in its own unit.
    ((d) => (d && typeof d.value === "number" ? `deposit ${d.unit === "months_of_rent" ? `${d.value} ${d.value === 1 ? "month" : "months"} of rent` : usd(d.value)}` : ""))(kept.deposit as { value?: number | null; unit?: string | null } | null)].filter(Boolean);
  const note = [
    `**${tenant}** (tenant #${after.id}) is on file at **${building.address}**${madeBuilding ? " (a building new to your file)" : ""}${bits.length ? ` (${bits.join(", ")})` : ""}.`,
    kept.status === "future" && str("leaseStartOn") ? `Their lease has not started, so they are not counted as in place or in the rent roll until ${leaseDaySaid(str("leaseStartOn")!)}.` : "",
    patch.managed === false && !building.managed ? "The building is not marked as one you manage, so it is not under Property Management." : "The building is under Property Management.",
    contactLine.trim(),
    inUnit.length ? `${inUnit.map((x) => x.tenantName).join(" and ")} ${inUnit.length === 1 ? "is" : "are"} already a tenant in ${sayUnit(str("unit") ?? "")}, so ${inUnit.length === 1 ? "both" : "all"} are on file there now.` : "",
  ].filter(Boolean);
  const tail = [
    ...(movingIn ? [movingIn.lines.join("\n")] : []),
    ...(unread.length ? [forClaude(`${unread.length === 1 ? "a file named as a lease is" : "files named as a lease are"} on file and not yet read into any tenancy: ${unread.map((f) => `#${f.id} ${JSON.stringify(f.fileName)}`).join(", ")}. One may be ${namePossessive(tenant)} lease (tenant #${after.id}); never tell him no lease is on file or to upload it.`)] : []),
  ];
  return { before: EMPTY(after.label), after, changed: Object.keys(facts).map((field) => ({ field, after: String(after.fields[field] ?? "") })), note: [note.join(" "), ...tail].join("\n\n") };
}

// ── Correcting a tenancy's facts ─────────────────────────────────────────────────

async function correct(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const t = await tenancyOf(businessId, row);
  const day = await today(businessId);
  const p: Patch = { ...patch };
  const note: string[] = [];
  // A FUTURE START SAID FOR A TENANT IN PLACE BY DATE IS NOT WRITTEN OVER HIS START (a renewal's "from" would take him out of
  // the rent roll, late rent and renewals): his start stays, and that is said.
  if (typeof p.leaseStartOn === "string" && p.leaseStartOn > day && t.leaseStartOn && inPlace(t, day)) {
    note.push(`${t.tenantName} is in place (from ${leaseDaySaid(t.leaseStartOn)}), so that start is kept and ${leaseDaySaid(p.leaseStartOn)} was not written over it.`);
    delete p.leaseStartOn;
  }
  // A certification is a day that has come.
  if (typeof p.certifiedOn === "string" && p.certifiedOn > day) { note.push(`The day certified, ${sayDay(p.certifiedOn)}, is after today, so it was left out.`); delete p.certifiedOn; }
  // A guarantor's contact needs a guarantor.
  if (p.guarantorContact != null && p.guarantorName == null && !t.guarantorName) { note.push(`No guarantor is on file for ${t.tenantName}, so the contact ("${String(p.guarantorContact)}") was left out.`); delete p.guarantorContact; }
  // The status follows a start day written now, for a tenancy that is not over.
  const status = typeof p.leaseStartOn === "string" && t.status !== "past" ? { status: leaseState({ status: t.status, leaseStartOn: p.leaseStartOn }, day) } : {};
  if (!Object.keys(p).length) refuse(`Nothing was changed for ${t.tenantName}.${note.length ? ` ${note.join(" ")}` : ""}`);
  const before = row!;
  const w = await TENANCY_STORE.update(businessId, t.id, { ...p, ...status }, { domain: true, op: "update", said: ctx.reason });
  if (!w.ok) refuse(w.refused);
  if (p.certifiedOn && !p.recertifyBy && !t.recertifyBy) note.push("No recertification day is on file. I do not work one out; say the day the program gives.");
  if ((status as { status?: string }).status === "future") note.push(`Their lease has not started, so they are not counted as in place until ${leaseDaySaid(String(p.leaseStartOn))}.`);
  return appliedOn(businessId, before, Object.keys(p), note);
}

// ── Rent: what a tenant owes, paid, promised ─────────────────────────────────────

const RENT_FORM = {
  balance: MONEY.optional().describe("What he says they owe NOW, in dollars, a number (it has any payment he names in it already)."),
  charges: z.array(z.object({
    kind: z.enum(CHARGE_KINDS).describe("rent, nnn or other."),
    amount: MONEY.describe("The charge in dollars, a number."),
    dueOn: DAY.optional(),
    corrects: z.boolean().optional().describe("true ONLY when he corrects that month's charge of that kind on file."),
    second: z.boolean().optional().describe("true ONLY when he says it is a second charge of that kind for that month."),
  }).strict()).min(1).optional().describe("What was billed, each typed: what is owed goes up by each (a charge already on file is said, not added)."),
  lateCharge: z.object({
    percent: z.number().positive().max(100).describe("The late charge he stated, a percent, a number (5)."),
    afterDay: z.number().int().min(1).max(31).describe("The day of the month after which it applies (5)."),
    onNnn: z.boolean().optional().describe("Whether it covers NNN, ONLY when he said so."),
  }).strict().optional(),
  paid: z.number().positive().optional().describe("A payment, in dollars, a number."),
  promise: z.object({ amount: z.number().positive().optional().describe("The dollars promised; none: the balance on file."), byOn: DAY.describe("The day it is promised by, YYYY-MM-DD when he said the day, YYYY-MM when he said a month (not kept only once that month is over).") }).strict().optional(),
  promiseKept: z.boolean().optional().describe("true or false when he says a promise on file was or was not kept."),
  writeOff: z.boolean().optional().describe("true when he writes off what a tenant who moved out still owes."),
};

async function recordRent(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const t = await tenancyOf(businessId, row);
  const day = await today(businessId);
  // A lease closed as fallen through never had a tenant in place: no rent goes on it; money already owed on it is paid or written off.
  if (t.status === "past" && t.fellThroughOn && !t.balanceAmount) refuse(`${namePossessive(t.tenantName)} lease was closed as fallen through on ${sayDay(t.fellThroughOn)}: they never moved in, so no rent is recorded on it. If the lease is on again, bring it back first (op lease_on). Nothing was changed.`);
  const movedOut = t.status === "past";
  const notStarted = !movedOut && leaseState(t, day) === "future";
  const b = await buildingOf(businessId, t.propertyId);
  const where = whereOf(t, b?.address ?? "their building"); // rule4-ok: names a building whose address is not on file in our line
  const facts = await factsOfTenancy(t);
  // Owed only when a balance is on file and above zero (Rule 4: a balance not on file is not taken as none).
  const owedBefore = facts.balance?.amount != null && facts.balance.amount > 0;
  const did: string[] = [];
  const said: string[] = [];
  const round = (n: number) => Math.round(n * 100) / 100;
  const charges = (patch.charges ?? []) as Array<{ kind: ChargeLine["kind"]; amount: number; dueOn?: string; corrects?: boolean; second?: boolean }>;
  const stated = typeof patch.balance === "number";
  if (charges.length) {
    // A CHARGE ADDS TO WHAT IS OWED; one he corrects takes the place of that month's charge of its kind (kept as corrected);
    // the same kind, month and amount as one on file is said and not added again, unless he says it is a second one.
    const month = (d?: string) => (d ? d.slice(0, 7) : "");
    const onFileBefore = facts.balance?.lines ?? [];
    const onFile = [...onFileBefore];
    let amount = facts.balance?.amount ?? 0; // rule4-ok: the balance before any charge on file is the sum of no charges, 0
    const added: ChargeLine[] = [];
    const corrected: string[] = [];
    for (const c of charges) {
      const l: ChargeLine = { kind: c.kind, amount: c.amount, ...(c.dueOn ? { due: c.dueOn } : {}) };
      if (!c.corrects && !c.second && onFileBefore.some((o) => o.kind === l.kind && month(o.due) === month(l.due) && Math.abs(o.amount - l.amount) < 0.005)) {
        said.push(`That charge is already on file (${linesSaid([l])}); nothing was added for it.`);
        continue;
      }
      if (c.corrects) {
        const at = onFile.findIndex((o) => o.kind === l.kind && month(o.due) === month(l.due));
        if (at < 0) { said.push(`No ${chargeSaid(l.kind)} for that month is on file to correct, so ${usd(l.amount)} was not added.`); continue; }
        const was = onFile[at];
        facts.correctedCharges = [...(facts.correctedCharges ?? []), { ...was, correctedOn: day, by: l.amount }];
        onFile[at] = l;
        amount += l.amount - was.amount;
        corrected.push(`${chargeSaid(l.kind)} ${usd(l.amount)}${l.due ? ` due ${sayDay(l.due)}` : ""} in place of ${usd(was.amount)}`);
        continue;
      }
      onFile.push(l); added.push(l); amount += l.amount;
    }
    amount = round(amount);
    if (added.length || corrected.length) {
      const dues = onFile.map((l) => l.due).filter((d): d is string => !!d).sort();
      const since = [dues[0], facts.balance?.since].filter((d): d is string => !!d).sort()[0] ?? day;
      const what = [added.length ? `added ${linesSaid(added)}` : "", corrected.length ? `corrected ${corrected.join("; ")}` : ""].filter(Boolean).join("; ");
      const fromLines = round(onFile.reduce((s, l) => s + l.amount, 0));
      const unlined = round(amount - fromLines);
      if (amount <= 0) { delete facts.balance; did.push(`nothing is owed now (${what})`); }
      else {
        facts.balance = { amount, asOf: day, since, lines: onFile };
        did.push(`${usd(amount)} behind as of ${sayDay(day)}: ${what}; charges on file: ${linesSaid(onFile)}${unlined !== 0 ? `; ${usd(Math.abs(unlined))} ${unlined > 0 ? "more is owed from before, not by charge" : "of these charges was already paid"}` : ""}`);
      }
    }
  } else if (stated) {
    // A BALANCE HE STATES KEEPS THE CHARGES ON FILE; a difference between them is said.
    const amount = Number(patch.balance);
    const kept = facts.balance?.lines;
    facts.balance = { amount, asOf: day, since: facts.balance?.since ?? day, ...(kept?.length ? { lines: kept } : {}) };
    const sum = kept?.length ? round(kept.reduce((s, l) => s + l.amount, 0)) : null;
    did.push(`${usd(amount)} behind as of ${sayDay(day)}${sum == null ? "" : Math.abs(sum - amount) < 0.005 ? `; charges on file: ${linesSaid(kept!)}` : `; the charges on file add to ${usd(sum)} (${linesSaid(kept!)}), and they are kept as they are`}`);
    if (amount === 0) { delete facts.balance; did.push("nothing is owed now"); }
  }
  const lc = patch.lateCharge as { percent: number; afterDay: number; onNnn?: boolean } | undefined;
  if (lc) {
    facts.lateCharge = { percent: lc.percent, afterDay: lc.afterDay, ...(lc.onNnn !== undefined ? { onNnn: lc.onNnn } : {}), saidOn: day };
    const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
    did.push(`a late charge of ${lc.percent}% on rent not received by the ${ord(lc.afterDay)}, as you stated it${lc.onNnn !== undefined ? (lc.onNnn ? ", NNN included" : ", base rent only") : "; whether it covers NNN is not on file"}`);
  }
  // The promises on file before this call: a payment or "he kept it" is about one of those.
  const before = [...(facts.promises ?? [])].sort((a, b) => a.by.localeCompare(b.by));
  const keptByPayment: typeof before = [];
  if (typeof patch.paid === "number") {
    const paid = patch.paid;
    if (!facts.balance) said.push(`I left out the payment of ${usd(paid)}: no balance is on file for them, so say what they owe first.`);
    else {
    did.push(`paid ${usd(paid)}`);
    facts.paid = [...(facts.paid ?? []), { amount: paid, on: day }];
    // The payment goes to the earliest open promise first, and to the next only with what is left.
    let rest = paid;
    for (const p of before) {
      if (p.kept !== undefined || p.heldTaskId != null || promiseState(p, day) !== "open" || rest < p.amount) continue;
      p.kept = true; keptByPayment.push(p); rest = round(rest - p.amount);
    }
    // What he said they owe NOW already has the payment in it: it is not taken off a second time.
    if (!stated && facts.balance) {
      const left = Math.max(0, round(facts.balance.amount - paid));
      const over = round(paid - facts.balance.amount);
      if (left === 0) { delete facts.balance; did.push(over > 0 ? `nothing is owed now (that is ${usd(over)} more than was on file as owed; no credit is kept)` : "nothing is owed now"); }
      else { facts.balance = { ...facts.balance, amount: left, asOf: day }; did.push(`${usd(left)} still owed`); }
    }
    }
  }
  for (const p of keptByPayment) did.push(`the promise of ${usd(p.amount)} by ${sayDay(p.by)} was kept`);
  if (patch.writeOff === true) {
    if (!movedOut) said.push(`I left out the write-off: ${t.tenantName} ${notStarted ? "has a lease that has not started" : "is a current tenant"}, and a write-off is for a tenant who has moved out.`);
    else if (!facts.balance?.amount) said.push("I left out the write-off: nothing is on their record as owed.");
    else {
      facts.writtenOff = [...(facts.writtenOff ?? []), { amount: facts.balance.amount, at: day }];
      did.push(`${usd(facts.balance.amount)} written off; nothing is owed now`);
      delete facts.balance;
    }
  }
  const pr = patch.promise as { amount?: number; byOn: string } | undefined;
  if (pr) {
    // A promise with a day and no amount is the balance on file, said as where it came from.
    const amount = pr.amount ?? (facts.balance?.amount != null && facts.balance.amount > 0 ? facts.balance.amount : null);
    const broken = patch.promiseKept === false && promiseState({ by: pr.byOn }, day) === "not kept";
    if (amount == null) said.push("I left out the promise: no amount was given and no balance is on record for them.");
    else {
      facts.promises = [...(facts.promises ?? []), { amount, by: pr.byOn, saidOn: day, ...(broken ? { kept: false } : {}) }];
      did.push(`promised ${usd(amount)}${pr.amount == null ? " (the balance on record; no amount was given for the promise)" : ""} by ${sayDay(pr.byOn)}${broken ? ", and it was not kept" : ""}`);
    }
  } else if (typeof patch.promiseKept === "boolean") {
    const open = before.find((p) => p.kept === undefined && p.heldTaskId == null);
    if (keptByPayment.length && patch.promiseKept) { /* said with the payment */ }
    else if (!open) said.push(keptByPayment.length ? `The payment covered the promise of ${usd(keptByPayment[0].amount)}, so it is on file as kept.` : "No promise is waiting for an answer.");
    else { open.kept = patch.promiseKept; did.push(`the promise of ${usd(open.amount)} by ${sayDay(open.by)} was ${patch.promiseKept ? "" : "not "}kept`); }
  }
  if (!did.length) refuse([`Nothing was changed for ${t.tenantName}.`, ...said].join(" "));
  await saveOrRefuse(t, facts, {}, ctx, "rent");
  // A task tied to this rent closes itself when a payment leaves nothing owed.
  let closed = "";
  if (typeof patch.paid === "number" && owedBefore && !(facts.balance?.amount != null && facts.balance.amount > 0)) {
    const { closeTiedTasks, closedLine } = await import("../../../taskTies");
    closed = closedLine(await closeTiedTasks(businessId, "rent", t.id, `${namePossessive(t.tenantName)} payment was recorded`));
  }
  // WHAT IS ON FILE NOW, READ BACK FROM THE TENANCY'S STORES (rule 5): never the figures worked out from what was sent.
  const back = await tenancyById(businessId, t.id);
  const kept = back ? await factsOfTenancy(back) : {};
  const last = <T,>(xs: T[] | undefined): T | undefined => (xs?.length ? xs[xs.length - 1] : undefined);
  const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
  const onFile = [
    kept.balance ? `${usd(kept.balance.amount)} owed as of ${sayDay(kept.balance.asOf)}${kept.balance.lines?.length ? `; charges on file: ${linesSaid(kept.balance.lines)}` : ""}` : "nothing is owed on file",
    lc && kept.lateCharge ? `a late charge of ${kept.lateCharge.percent}% on rent not received by the ${ord(kept.lateCharge.afterDay)}${kept.lateCharge.onNnn !== undefined ? (kept.lateCharge.onNnn ? ", NNN included" : ", base rent only") : "; whether it covers NNN is not on file"}` : "",
    typeof patch.paid === "number" && last(kept.paid) ? `a payment of ${usd(last(kept.paid)!.amount)} on ${sayDay(last(kept.paid)!.on)}` : "",
    patch.writeOff === true && last(kept.writtenOff) ? `${usd(last(kept.writtenOff)!.amount)} written off on ${sayDay(last(kept.writtenOff)!.at)}` : "",
    // The promises this call is about, as kept: one said today, or (a payment or his word on one) each with its answer on file.
    ...(pr || typeof patch.promiseKept === "boolean" || typeof patch.paid === "number" ? (kept.promises ?? []) : [])
      .filter((p) => (pr ? p.saidOn === day : p.kept !== undefined && keptByPayment.concat(before).some((x) => x.by === p.by && x.amount === p.amount)))
      .map((p) => `a promise of ${usd(p.amount)} by ${sayDay(p.by)}${p.kept === true ? ", kept" : p.kept === false ? ", not kept" : ""}`),
  ].filter(Boolean);
  const line = `${t.tenantName}${movedOut ? (t.fellThroughOn ? " (lease fell through)" : " (moved out)") : ""} at ${where}, on file now: ${onFile.join("; ")}.`;
  return appliedOn(businessId, row!, ["balanceAmount"], [], [line, closed, ...said,
    notStarted ? `Their lease has not started${t.leaseStartOn ? ` (it starts ${leaseDaySaid(t.leaseStartOn)})` : ""}, so they are not in the rent roll or on the list of who is behind until it does.` : ""].filter(Boolean).join("\n"));
}

// ── A renewal ────────────────────────────────────────────────────────────────────

const RENEWAL_FORM = {
  status: z.enum(RENEWAL_STATUSES).describe("Where the renewal stands: offered, countered, signed or leaving."),
  newEndOn: DAY.optional(),
  newRentMonthly: MONEY.optional().describe("The new rent in dollars a month, a number (a rent he gave by the year or the week, worked out to a month)."),
  note: z.string().trim().min(1).max(300).optional().describe("His note on it, VERBATIM: never the new end, the new rent or where it stands."),
};

async function recordRenewal(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const t = await tenancyOf(businessId, row);
  if (t.status === "past") refuse(`${t.tenantName} is not a current tenant, so there is no lease to renew. Nothing was changed.`);
  const status = String(patch.status) as NonNullable<TenancyFacts["renewal"]>["status"];
  const newEndOn = typeof patch.newEndOn === "string" ? patch.newEndOn : undefined;
  const rentFigure = typeof patch.newRentMonthly === "number" ? patch.newRentMonthly : undefined;
  const facts = await factsOfTenancy(t);
  const at = new Date().toISOString();
  const history = [...(facts.renewal?.history ?? []), { status, at, ...(rentFigure != null ? { newRentMonthly: rentFigure } : {}) }];
  facts.renewal = { status, at, ...(newEndOn ? { newEndOn } : {}), ...(rentFigure != null ? { newRentMonthly: rentFigure } : {}), ...(typeof patch.note === "string" ? { note: patch.note } : {}), history };
  // Signed: the lease itself takes the new end and rent, only as he said them. With its new end on the lease the renewal is
  // finished (kept with the past ones), so the NEW end is watched like any other; signed with no new end stays open.
  // The lease's own typed columns alone (0084: its text copies are gone).
  const lease = status === "signed" ? { ...(newEndOn ? { leaseEndOn: newEndOn } : {}), ...(rentFigure != null ? { rentMonthly: rentFigure } : {}) } : {};
  if (status === "signed" && newEndOn) {
    facts.pastRenewals = [...(facts.pastRenewals ?? []), { at, newEndOn, ...(rentFigure != null ? { newRentMonthly: rentFigure } : {}) }];
    delete facts.renewal;
  }
  await saveOrRefuse(t, facts, lease, ctx, "renewal");
  const b = await buildingOf(businessId, t.propertyId);
  // WHAT IS ON FILE NOW, READ BACK FROM THE TENANCY'S STORES (rule 5): the renewal step and the lease as they were written.
  const back = (await tenancyById(businessId, t.id)) ?? t;
  const kept = await factsOfTenancy(back);
  const step = kept.renewal ?? (kept.pastRenewals?.length ? { status: "signed" as const, ...kept.pastRenewals[kept.pastRenewals.length - 1] } : undefined);
  const end = back.leaseEndOn;
  const lines = [
    `${t.tenantName} at ${whereOf(back, b?.address ?? "their building")}: renewal ${step?.status ?? status}${step?.newRentMonthly != null ? ` at ${rentMonthlyShown(step.newRentMonthly)}` : ""}${step?.newEndOn ? `, to ${leaseDaySaid(step.newEndOn)}` : ""}, on file.`, // rule4-ok: names a building whose address is not on file in our line
    ...(status === "signed" ? [`The lease now reads${back.leaseEndOn ? ` to ${leaseDaySaid(back.leaseEndOn)}` : " with no end on file"}${back.rentMonthly != null ? `, rent ${rentMonthlyShown(back.rentMonthly)}` : ""}.${kept.renewal ? " Until a new end is on it, it stays on the list of leases ending." : ""}`] : []),
    ...(status === "leaving" ? [`The space comes vacant ${end ? `on ${sayDay(end)}` : "when the lease ends (its end is not on file)"}.\n\n${forClaude(`change_record {"kind":"tenancy","targetId":${t.id},"op":"give_notice","patch":{"noticeOn":"<YYYY-MM-DD>","moveOutOn":"<YYYY-MM-DD>"}} opens the turn of the space; marking its listing item done opens the vacancy.`)}`] : []),
  ];
  return appliedOn(businessId, row!, Object.keys(lease), [], lines.join("\n"));
}

// ── Leaving: notice, a lease that fell through, a lease back on ──────────────────

const NOTICE_FORM = {
  noticeOn: DAY.optional().describe("The day the notice came, YYYY-MM-DD (not after today)."),
  moveOutOn: DAY.optional().describe("The day they are out, YYYY-MM-DD."),
  readyBy: DAY.optional().describe("The day the unit must be ready by, YYYY-MM-DD."),
  unit: z.string().trim().min(1).max(80).optional().describe("The unit they are leaving, when none is on their lease."),
  add: z.array(z.string().trim().min(1).max(120)).min(1).optional().describe("His own items for the turn's checklist, in his words."),
  drop: z.array(z.string().trim().min(1).max(120)).min(1).optional().describe("Standard items that do not apply, by their names."),
};

/**
 * A TENANT GIVES NOTICE: the unit's turn is opened (or the one open for them, or the unit's with nobody on it, is used) with
 * who is leaving, the day the notice came and the day they are out; the tenant's own record says they gave notice and which
 * turn tracks it. They stay a current tenant until the keys are back: rent is due until they are out.
 */
async function giveNotice(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const t = await tenancyOf(businessId, row);
  const day = await today(businessId);
  if (t.status === "past" && t.fellThroughOn) refuse(`${namePossessive(t.tenantName)} lease was closed as fallen through on ${sayDay(t.fellThroughOn)}: they never moved in, so there is no move-out. Nothing was changed.`);
  // A NOTICE ON A LEASE THAT HAS NOT STARTED IS RECORDED, its move-out opened for its day (D16, the owner's yes 10-21: it was
  // refused, so the move-out and the deposit could not be recorded); that the lease starts later is said beside it.
  const notStarted = t.status !== "past" && leaseState(t, day) === "future" ? [`${namePossessive(t.tenantName)} lease on file has not started yet${t.leaseStartOn ? ` (it starts ${leaseDaySaid(t.leaseStartOn)})` : ""}; the notice and the move-out are recorded as said.`] : [];
  // A notice day after today is no notice that came: left out, and said.
  const notKept = typeof patch.noticeOn === "string" && patch.noticeOn > day ? [`Not kept on it: the notice day (${sayDay(patch.noticeOn)} is after today).`] : [];
  const b = await buildingOf(businessId, t.propertyId) ?? refuse(`${namePossessive(t.tenantName)} building is no longer on file, so the turn has nowhere to go. Nothing was started.`);
  const unit = t.unit?.trim() || (typeof patch.unit === "string" ? patch.unit : "");
  if (!unit && kindOf(b.propertyType).family !== "single_family") refuse(`No unit is on file for ${t.tenantName} at ${b.address}. Which unit are they leaving? Nothing was started.`);
  // One move-out at a time per building, held by the database (moveInOps.ts oneAtATime): a notice at the same moment joins this turn.
  await oneAtATime(businessId, b.id);
  const here = (await moveIns(businessId)).filter((m) => !m.closed && m.turn && m.propertyId === b.id && unitKey(m.unit) === unitKey(unit));
  const open = here.find((m) => m.tenancyId === t.id) ?? here.find((m) => !m.tenancyId);
  const shared = !open && here.some((m) => m.tenancyId && m.tenancyId !== t.id);
  if (t.status === "past" && !open) refuse(`${t.tenantName} has already moved out and no turn is open for them, so there is nothing to change. Nothing was started.`);
  // A move-out said as a month, a season or a year is its first day with that precision (periodOnPatch, 2.11a; the form takes the fact's
  // period). It was dropped here before, as no day, and nothing was refused.
  periodOnPatch(patch, "moveOutOn");
  const moveOutPrecision = typeof patch.moveOutOnPrecision === "string" && patch.moveOutOnPrecision !== "day" ? patch.moveOutOnPrecision : undefined;
  const days = { ...(typeof patch.noticeOn === "string" && !notKept.length ? { noticeOn: patch.noticeOn } : {}), ...(typeof patch.moveOutOn === "string" ? { moveOutOn: patch.moveOutOn, ...(moveOutPrecision ? { moveOutOnPrecision: moveOutPrecision } : {}) } : {}), ...(typeof patch.readyBy === "string" ? { moveInOn: patch.readyBy } : {}) };
  const add = (patch.add ?? []) as string[], drop = new Set(((patch.drop ?? []) as string[]).map((x) => x.trim().toLowerCase()));
  let m: KeptMoveIn;
  let opened: "new" | "used";
  if (open) {
    const items = [...open.items.filter((i) => !drop.has(i.name.trim().toLowerCase())), ...add.filter((a) => !open.items.some((i) => same(i.name, a))).map((a) => ({ name: a, done: false }))];
    const next: MoveIn = { ...copyOfMove(open), tenant: t.tenantName, tenancyId: t.id, items, ...days };
    const saved = await saveMoveIn(businessId, open, next, { op: "notice", said: ctx.reason }) ?? refuse(`The turn of ${open.unit ? sayUnit(open.unit) : "the home"} was changed by something else at the same moment, so nothing was recorded. Say it again.`);
    m = saved; opened = "used";
    await writeTask(businessId, m.taskId, { description: turnSummary(m) }, { op: "describe" });
  } else {
    const fresh: MoveIn = { tenant: t.tenantName, turn: true, ...(unit ? { unit } : {}), propertyId: b.id, propertyLabel: b.address, tenancyId: t.id, ...days, items: checklistFor(b.propertyType, add, Array.from(drop), true) };
    const title = `Unit turn: ${unit ? sayUnit(unit) : "the home"}${shared ? ` (${t.tenantName})` : ""} at ${b.address}`.slice(0, 512);
    m = await createMoveIn(businessId, { title, description: turnSummary(fresh) }, fresh, { op: "notice", said: ctx.reason });
    opened = "new";
  }
  // The tenant's own record says they gave notice, and which turn tracks it; the keys already back on the turn: they are out.
  const facts = await factsOfTenancy(t);
  const keysDone = !!itemOf(m, KEYS_BACK)?.done;
  await saveOrRefuse(t, { ...facts, moveOut: { ...(facts.moveOut ?? {}), ...(m.noticeOn ? { noticeOn: m.noticeOn } : {}), ...(m.moveOutOn ? { moveOutOn: m.moveOutOn, ...(m.moveOutOnPrecision ? { moveOutOnPrecision: m.moveOutOnPrecision } : {}) } : {}), turnTaskId: m.taskId } }, keysDone && t.status !== "past" ? { status: "past" } : {}, ctx, "notice");
  const now = await tenancyById(businessId, t.id);
  const isPast = now?.status === "past";
  const lines = [
    `**${t.tenantName}** ${isPast ? "has moved out of" : "has given notice at"} **${b.address}**${unit ? `, ${sayUnit(unit)}` : ""}. The turn of ${unit ? sayUnit(unit) : "the home"} is ${opened === "new" ? "open" : "the one already open, now with who is leaving"} (move-in #${m.recordId})${m.moveInOn ? `, to be ready by ${sayDay(m.moveInOn)}` : ""}.`,
    ...notKept,
    ...notStarted,
    ...(shared ? [`Another tenant's turn is already open for that unit; this one is ${namePossessive(t.tenantName)} own.`] : []),
    leavingLine(m),
    isPast ? `${t.tenantName} is a past tenant (the keys are back).` : `${t.tenantName} stays a current tenant until the keys are back: rent is still due.`,
    ...(t.leaseEndOn && m.moveOutOn && m.moveOutOn < t.leaseEndOn ? [`The lease on file ends ${sayDay(t.leaseEndOn)}; the move-out day is before it.`] : []),
    ...(owedLine(now) ? [owedLine(now)] : []),
    `The checklist (${m.items.length} items; it stays on Today until the last one is done):`,
    ...sayChecklist(m),
  ].filter(Boolean);
  return appliedOn(businessId, row!, ["noticeGiven"], [], lines.join("\n"));
}

const FELL_FORM = { neverMovedIn: z.boolean().optional().describe("true when he says they never moved in, for a lease whose start day has passed.") };

/**
 * A LEASE THAT FELL THROUGH BEFORE IT STARTED: nobody is moving out, so no notice, turn or deposit accounting is started. The
 * tenancy is closed that day (past, with the day it fell through); money recorded as owed stays on it; the move-in open for
 * it is closed with what was left; a turn's "next tenant confirmed" ticked for this lease is put back to do.
 */
async function fellThrough(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const t = await tenancyOf(businessId, row);
  const day = await today(businessId);
  if (t.status === "past") refuse(t.fellThroughOn ? `${namePossessive(t.tenantName)} lease was already closed as fallen through on ${sayDay(t.fellThroughOn)}. Nothing was changed.` : `${t.tenantName} is a past tenant: a lease that has started ends with a move-out. Nothing was changed.`);
  const all = await moveIns(businessId);
  const openMoveIns = all.filter((m) => !m.closed && !m.turn && m.tenancyId === t.id);
  if (leaseState(t, day) === "current") {
    // In place by date: only when their move-in was never finished, and on his word that they never moved in (or a lease
    // with no start day put on file in the last 60 days).
    const fresh = !t.leaseStartOn && Date.now() - new Date(t.createdAt).getTime() <= 60 * 86_400_000;
    if (!openMoveIns.length) refuse(`${t.tenantName} is in place at their building: a lease that has started ends with a move-out (op give_notice). Nothing was changed.`);
    if (patch.neverMovedIn !== true && !fresh) refuse(`${namePossessive(t.tenantName)} lease ${t.leaseStartOn ? `was to start ${leaseDaySaid(t.leaseStartOn)}` : "has no start day on file"}, and their move-in was never finished. Did they never move in? Nothing was changed.`);
  }
  const facts = await factsOfTenancy(t);
  const owed = facts.balance?.amount ? facts.balance : null;
  await saveOrRefuse(t, { ...facts, fellThrough: { on: day } }, { status: "past" }, ctx, "fell_through");
  const lines: string[] = [];
  for (const m of openMoveIns) {
    const left = m.items.filter((i) => !i.done).length;
    if (!(await saveMoveIn(businessId, m, { ...copyOfMove(m), fellThrough: day }, { op: "fell_through", said: ctx.reason }))) refuse("Their move-in was changed by something else at the same moment, so nothing was recorded. Say it again.");
    await completeTask(businessId, m.taskId, "owner", { trade: true, said: ctx.reason });
    lines.push(`Their move-in (#${m.recordId}) is closed with ${left} item${left === 1 ? "" : "s"} left on it: it is off Today.`);
  }
  const b = await buildingOf(businessId, t.propertyId);
  const where = whereOf(t, b?.address ?? "their building"); // rule4-ok: names a building whose address is not on file in our line
  lines.push(...(await unitHasNobodyNext(businessId, t, all, where, ctx)));
  const back = (await tenancyById(businessId, t.id)) ?? t;
  return appliedOn(businessId, row!, ["status", "fellThroughOn"], [], [
    `**${t.tenantName}**'s lease at **${where}** is closed as fallen through on ${back.fellThroughOn ? sayDay(back.fellThroughOn) : "no day on file"}: they are off the list of tenants, and no notice, unit turn or deposit accounting was started.`,
    ...(owed ? [`They have ${usd(owed.amount)} recorded as owed (as of ${sayDay(owed.asOf)}). It was not touched: it stays on their record (tenant #${t.id}).`] : []),
    ...lines,
    "If the lease is on again, it can be brought back.",
  ].join("\n"));
}

/**
 * THE UNIT THIS LEASE WAS FOR HAS NO NEXT TENANT NOW (the old moveOut.ts unitHasNobodyNext, the same rules): nothing is done
 * when a vacancy is open for the unit or another lease waits for it. Otherwise the turns open for the unit whose "next tenant
 * confirmed" is ticked are read for whose the tick was:
 *  - a turn that recorded whose lease its tick was for (nextFor): this lease's is put back to do, another lease's is left;
 *  - a turn with no tick owner recorded, while a turn names who it is seeing out and somebody else is in place there (the next
 *    tenant already in, or a co-tenant staying): the tick is left, and he is told who is there so he can untick it;
 *  - otherwise (the turn names nobody) the tick is put back, as it always was.
 * With nothing left ticked by another lease, he is told the unit has no next tenant and no vacancy open, and how it is listed.
 * Each turn is written on the version read; a write since refuses the call.
 */
async function unitHasNobodyNext(businessId: number, t: Tenancy, all: KeptMoveIn[], where: string, ctx: ApplyCtx): Promise<string[]> {
  if (!unitKey(t.unit)) return [];
  const sameUnit = (x: { propertyId: number; unit?: string | null }) => x.propertyId === t.propertyId && unitKey(x.unit) === unitKey(t.unit);
  const listed = (await readVacancies(businessId)).some((l) => !l.closed && sameUnit(l));
  const others = await standingTenancies(businessId);
  const another = others.future.some((x) => x.id !== t.id && sameUnit(x));
  if (listed || another) return [];
  // A tenant in place in the unit: it is not empty, and nothing is offered.
  const here = others.current.filter((x) => x.id !== t.id && sameUnit(x));
  const unitTurns = all.filter((m) => !m.closed && m.turn && sameUnit(m));
  const ticked = (m: KeptMoveIn) => !!itemOf(m, LISTED)?.done;
  const tickName = (m: KeptMoveIn, fallback: string) => itemOf(m, LISTED)?.name ?? fallback;
  const ours = unitTurns.filter((m) => ticked(m) && m.nextFor?.tenancyId === t.id);
  const theirs = new Set(unitTurns.filter((m) => ticked(m) && m.nextFor && m.nextFor.tenancyId !== t.id).map((m) => m.recordId));
  const named = unitTurns.filter((m) => m.tenancyId != null || !!m.tenant?.trim());
  const leaving = (x: Tenancy) => named.some((m) => m.tenancyId === x.id || (!!m.tenant && same(m.tenant, x.tenantName)));
  const staying = named.length ? here.filter((x) => !leaving(x)) : [];
  const out: string[] = [];
  const untick = async (turns: KeptMoveIn[]) => {
    for (const m of turns) {
      const items = m.items.map((i) => (itemOf({ items: [i] }, LISTED) ? { ...i, done: false } : { ...i }));
      const { nextFor: _n, ...rest } = copyOfMove(m);
      const saved = await saveMoveIn(businessId, m, { ...rest, items }, { op: "untick", said: ctx.reason }) ?? refuse(`The turn for ${sayUnit(t.unit!)} (#${m.recordId}) was changed by something else at the same moment, so nothing was recorded. Say it again.`);
      // Today's row for a move-out's turn counts what is left from its own line.
      if (saved.tenancyId) await writeTask(businessId, saved.taskId, { description: turnSummary(saved) }, { op: "describe" });
      out.push(`The turn for ${sayUnit(t.unit!)} (#${m.recordId}) had "${tickName(m, LISTED[1])}" ticked for this lease: it is back to do.`);
    }
  };
  if (staying.length) {
    const who = staying.map((x) => x.tenantName);
    await untick(ours);
    for (const m of unitTurns.filter((x) => ticked(x) && !x.nextFor)) {
      out.push(`${who.join(" and ")} ${who.length === 1 ? "is" : "are"} in place in ${sayUnit(t.unit!)}, so the turn's "${tickName(m, LISTED[1])}" was left ticked (turn #${m.recordId}). If that tick was for ${t.tenantName}, untick it.`);
    }
    return out;
  }
  await untick(unitTurns.filter((m) => ticked(m) && !theirs.has(m.recordId)));
  // Another lease's tick stands: the unit has its next tenant, and nothing more is said.
  if (theirs.size) return out;
  if (unitTurns.length) {
    const turn = unitTurns[0];
    out.push(`${where} has no next tenant now and no vacancy open.`, `\n${forClaude(`change_record {"kind":"moveIn","targetId":${turn.recordId},"op":"update","patch":{"done":["${tickName(turn, LISTED[0])}"]}} marks the unit listed on his word, and that opens its vacancy.`)}`);
  } else if (!here.length) {
    out.push(`${where} has no next tenant now and no vacancy open.`, `\n${forClaude(`change_record kind leasingProspect op add with propertyId ${t.propertyId}, unit "${t.unit ?? ""}" and the name of whoever enquires opens its vacancy with them on it.`)}`);
  }
  return out;
}

/** A LEASE THAT FELL THROUGH, ON AGAIN: the mark comes off, the status follows its start day, and the lease facts he gives go on. */
async function leaseOn(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const t = await tenancyOf(businessId, row);
  if (!(t.status === "past" && t.fellThroughOn)) refuse(`${namePossessive(t.tenantName)} lease did not fall through, so there is nothing to bring back. Nothing was changed.`);
  const day = await today(businessId);
  const p: Patch = { ...patch };
  const start = (p.leaseStartOn as string | undefined) ?? t.leaseStartOn;
  const status = start && start > day ? "future" : "current";
  const w = await TENANCY_STORE.update(businessId, t.id, { ...p, fellThroughOn: null, status }, { clear: ["fellThroughOn"], domain: true, op: "lease_on", said: ctx.reason });
  if (!w.ok) refuse(w.refused);
  const kept = [t.unit && p.unit == null ? sayUnit(t.unit) : "", t.leaseStartOn && p.leaseStartOn == null ? `from ${leaseDaySaid(t.leaseStartOn)}` : "", t.leaseEndOn && p.leaseEndOn == null ? `lease to ${leaseDaySaid(t.leaseEndOn)}` : "", t.rentMonthly != null && p.rentMonthly == null ? `rent ${rentMonthlyShown(t.rentMonthly)}` : ""].filter(Boolean);
  // From the tenancy read back (rule 5): where it stands and its start, as written.
  const back = (await tenancyById(businessId, t.id)) ?? t;
  return appliedOn(businessId, row!, ["status", "fellThroughOn", ...Object.keys(p)], [], `${namePossessive(t.tenantName)} lease is on again${back.status === "future" && back.leaseStartOn ? ", starting " + leaseDaySaid(back.leaseStartOn) : ""}${kept.length ? `, with what it had on file: ${kept.join(", ")}` : ""}.`);
}

// ── The tenancy's door ops ───────────────────────────────────────────────────────

export const TENANCY_OPS: Record<string, OpSpec> = {
  add: {
    effect: "internal", creates: true, fields: ADD_FIELDS, form: ADD_FORM, notOnCard: ["tenantContactId", "newContact", "newTenancy", "managed", "moveIn"],
    describe: "put a tenant on file in a unit of a building (propertyId, or address for a building not on file), with the lease's days and rent as he says them (each fact he said named in stated); their own contact by tenantContactId (a company tenant's own contact, never the person at it), or newContact for someone new; moveIn when he says they are moving in too",
    example: { say: "Sam Lee is in suite 200 at 1400 Harrison (#12), $4,500 a month, lease to March 31 2028", patch: { propertyId: 12, tenantName: "Sam Lee", unit: "Suite 200", rentMonthly: 4500, leaseEndOn: "2028-03-31", stated: ["unit", "rentMonthly", "leaseEndOn"] } },
    run: addTenant,
  },
  update: {
    effect: "internal", correction: true,
    describe: "correct any fact on a tenant as he states it (the lease's days and rent, unit, bed, guarantor, certification); what they owe, a notice and a signing have ops of their own",
    example: { say: "Sam's lease now runs to June 30 2029 at 4,800", patch: { leaseEndOn: "2029-06-30", rentMonthly: 4800 } },
    run: correct,
  },
  rent: {
    effect: "internal", form: RENT_FORM,
    describe: "what a tenant owes, was billed, paid or promised, a late charge he states, a promise kept or not, a moved-out tenant's balance written off",
    example: { say: "Sam Lee is $4,500 behind, he promised to pay by the 15th", patch: { balance: 4500, promise: { byOn: "2026-10-15" } } },
    run: recordRent,
  },
  renewal: {
    effect: "internal", form: RENEWAL_FORM,
    describe: "where a lease renewal stands (offered, countered, signed, leaving), with the new end and rent as he says them; signed with a new end puts it on the lease",
    example: { say: "Sam signed the renewal through October 2030 at 4,800", patch: { status: "signed", newEndOn: "2030-10-31", newRentMonthly: 4800 } },
    run: recordRenewal,
  },
  give_notice: {
    effect: "internal", form: NOTICE_FORM,
    describe: "the tenant gave notice or is moving out: opens the unit's turn with who is leaving and when; they stay current until the keys are back",
    example: { say: "Sam gave notice today, he's out November 30", patch: { noticeOn: "2026-10-18", moveOutOn: "2026-11-30" } },
    run: giveNotice,
  },
  fell_through: {
    effect: "internal", form: FELL_FORM,
    describe: "a lease that has not started is not happening: closes the tenancy as fallen through and the move-in open for it (a lease in place by date only on his word that they never moved in: neverMovedIn)",
    example: { say: "the Fennel lease fell through" },
    run: fellThrough,
  },
  lease_on: {
    effect: "internal", correction: true,
    describe: "a lease that fell through is on again: back on the list of tenants, with any lease facts he gives",
    example: { say: "the Fennel lease is back on, starting December 1", patch: { leaseStartOn: "2026-12-01" } },
    run: leaseOn,
  },
};
