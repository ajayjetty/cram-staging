/**
 * A LISTING'S LIST OF WHAT TO COLLECT FROM THE OWNER, AS ITS DESCRIPTION (New feature 68; the old listing_intake rebuilt on
 * the descriptions, 10-18). The list opens with a listing of his own (dealOps.ts open_listing) and, for a listing opened
 * before, by op open on the deal; then:
 *   op update   items in (have, with the file that answered them, uploadId, and his note), back to missing, added, dropped;
 *               an item named as the list shows it (its whole name, case aside), one not on the list said with the list;
 *               a rent roll marked in says who is on file at the building;
 *   ask_listing_owner (a capability since step 4) one email to the building's owner (else the listing's landlord or
 *               seller) naming exactly the items still missing, HELD for his yes (heldSteps.ts saveHeldStep); nothing is sent;
 *   view items  what is in and what is not, item by item.
 * Every write goes through the list's and its items' stores on the list's version, in one transaction with its task
 * (listingIntake.ts saveIntake). Nothing is sent from here.
 */
import { todayInZone } from "../../../entities/hisDay";
import { z } from "zod";
import type { DoorOverlay } from "../../../records/doors";
import type { Applied, OpSpec, Patch, RecordRow, ViewSpec } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { getBusinessById, getBusinessDocumentOf } from "../../../db";
import { kindOf as fileKindOf } from "../../../fileNames";
import { askOwner, factsOf, intakeLine, intakeOfDeal, intakes, missing, openIntakeForDeal, saveIntake, sayIntake, type IntakeRow } from "../listingIntake";
import { turnActedOnDeal, workedOnDeal } from "../lastList";
import { INTAKE, INTAKE_ITEM } from "./intake";
import { safeZone } from "../../../timezone";
import { inputId } from "../../../records/inputId";
import { optionalRead } from "../../../notRead";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
// parse-only: an item's whole name, its case and outer spaces aside, against the names the list itself shows
const key = (s: string) => s.trim().toLowerCase();
type Biz = { id: number; name: string; timezone?: string | null };

async function bizOf(businessId: number): Promise<Biz> {
  const b = (await getBusinessById(businessId)) as { id: number; name: string; timezone?: string | null } | undefined;
  return { id: businessId, name: b?.name ?? "", timezone: b?.timezone ?? null };
}
/** The list by its record #id, read strictly: unread is said, never "no such list". */
async function listOf(businessId: number, id: number): Promise<IntakeRow> {
  let all: IntakeRow[];
  try { all = await intakes(businessId, {}); } catch { return refuse("I could not read the listings' lists just now, so nothing was changed. Ask again in a moment."); }
  const r = all.find((x) => x.id === id);
  if (!r) refuse(`There is no listing's list #${id}. Nothing was changed.`);
  return r!;
}
async function rowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const { INTAKE_STORE } = await import("./index");
  const p = await INTAKE_STORE.get(businessId, id);
  return p ? rowOfProjection(INTAKE, p) : fallback;
}
const header = (r: IntakeRow) => `The listing at ${r.label}`;

// ── Opening one (a listing opened before the lists) ──────────────────────────────

/** Items marked with the opening (have, missing, add, drop): the old listing_intake opened the list and marked them in one call. */
const marks = (patch: Patch): Patch | null => {
  const m = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== "dealId"));
  return Object.keys(m).length ? m : null;
};

async function open(businessId: number, patch: Patch, said: string): Promise<Applied> {
  if (typeof patch.dealId !== "number") refuse("Which listing? Nothing was opened. Pass dealId, the listing deal's #id.");
  const biz = await bizOf(businessId);
  const dealId = inputId(patch.dealId, "dealId");
  const marked = marks(patch);
  const had = await intakeOfDeal(businessId, dealId).catch(() => refuse("I could not read the listings' lists just now, so nothing was opened. Ask again in a moment."));
  if (had && marked) {
    // Its list is open already: the items said are marked on it, as op update marks them, in this same change.
    const r = await update(businessId, await rowNow(businessId, had.id, { id: had.id, label: had.label, fields: { dealId } }), marked, said);
    return { ...r, said: `${header(had)} already has its list (intake #${had.id}).\n${r.said ?? ""}` };
  }
  if (had) refuse(`${header(had)} already has its list (intake #${had.id}). ${intakeLine(had, await factsOf(biz, had))}`);
  const { getDeal } = await import("../deals");
  if (!(await getDeal(businessId, dealId))) refuse(`There is no deal #${dealId}. Nothing was opened.`);
  const lines = await openIntakeForDeal(biz, dealId, { asked: true });
  const made = await intakeOfDeal(businessId, dealId);
  if (!made) refuse("The list could not be opened just now. Nothing was opened.");
  workedOnDeal(businessId, dealId);
  const after = await rowNow(businessId, made!.id, { id: made!.id, label: made!.label, fields: { dealId } });
  // THE ITEMS SAID WITH IT, MARKED ON THE NEW LIST IN THE SAME CHANGE (op update's own marking): one call opens and marks.
  if (marked) {
    const r = await update(businessId, after, marked, said);
    return { before: { id: after.id, label: after.label, fields: {} }, after: r.after, changed: [], said: `${lines.join("\n")}\n\n${r.said ?? ""}` };
  }
  return { before: { id: after.id, label: after.label, fields: {} }, after, changed: [], said: lines.join("\n") };
}

// ── Items in, back, added, dropped ───────────────────────────────────────────────

const NAMES = z.array(z.string().trim().min(1).max(200));
const UPDATE_FORM = {
  have: NAMES.optional().describe("Items now in, each named as the list shows it."),
  missing: NAMES.optional().describe("Items marked in by mistake, back to missing, as the list names them."),
  add: NAMES.optional().describe("Items to add to the list, in his words."),
  drop: NAMES.optional().describe("Items to take off the list, as the list names them."),
  uploadId: z.number().int().positive().optional().describe("The file that answered the items in have, by its upload #id."),
  note: z.string().trim().min(1).optional().describe("His note on the items in have, VERBATIM."),
};

async function update(businessId: number, row: RecordRow, patch: Patch, said: string): Promise<Applied> {
  const biz = await bizOf(businessId);
  const r = await listOf(businessId, row.id);
  workedOnDeal(businessId, r.dealId);
  const today = todayInZone(safeZone(biz.timezone));
  const find = (name: string) => r.items.find((x) => key(x.name) === key(name));
  const did: string[] = [];
  const unknown: string[] = [];
  const note = typeof patch.note === "string" ? patch.note : "";
  let file: { id: number; fileName: string; kind?: string | null } | null = null;
  if (typeof patch.uploadId === "number") {
    const d = (await getBusinessDocumentOf(businessId, patch.uploadId)) as { id: number; fileName: string; kind?: string | null } | undefined;
    if (!d) refuse(`There is no upload #${patch.uploadId}. Nothing was changed.`);
    file = d!;
  }
  let rentRollOf: { documentId: number; fileName: string; propertyId: number } | null = null;
  const rr = await import("../rentRollTenants");
  for (const name of (patch.have as string[] | undefined) ?? []) {
    const item = find(name);
    if (!item) { unknown.push(name); continue; }
    if (item.have && (!file || item.docId === file.id)) continue;
    item.have = true; item.on = today;
    if (file) { item.docId = file.id; item.fileName = file.fileName; }
    if (note) item.note = note;
    did.push(`in: ${item.name}${file ? ` (${file.fileName})` : ""}`);
    // The file Claude marked as this listing's rent roll: its tenants go on the listing's building (Bug 398).
    if (file && r.propertyId && (fileKindOf(file) === rr.RENT_ROLL_KIND || key(item.name) === "rent roll")) rentRollOf = { documentId: file.id, fileName: file.fileName, propertyId: r.propertyId };
  }
  for (const name of (patch.missing as string[] | undefined) ?? []) {
    const item = find(name);
    if (!item) { unknown.push(name); continue; }
    if (!item.have) continue;
    item.have = false; delete item.on; delete item.docId; delete item.fileName;
    did.push(`back to missing: ${item.name}`);
  }
  for (const name of (patch.add as string[] | undefined) ?? []) {
    if (find(name)) continue;
    r.items.push({ name: name.trim(), have: false });
    did.push(`added: ${name}`);
  }
  for (const name of (patch.drop as string[] | undefined) ?? []) {
    const item = find(name);
    if (!item) { unknown.push(name); continue; }
    r.items = r.items.filter((x) => x !== item);
    did.push(`dropped: ${item.name}`);
  }
  const facts = await factsOf(biz, r);
  const lines: string[] = [];
  if (did.length) {
    if (!(await saveIntake(biz, r, said))) refuse(`${header(r)} was changed by something else at the same moment, so nothing was recorded. Say it again.`);
    lines.push(`${header(r)}: ${did.join("; ")}.`);
  }
  if (unknown.length) lines.push(`Not on its list, so not changed: ${unknown.join("; ")}. The items, by name:`, ...sayIntake(r));
  if (!did.length && !unknown.length) lines.push(`${header(r)}: nothing new. ${r.items.length - missing(r).length} of ${r.items.length} in from the owner.`, ...sayIntake(r, facts));
  else lines.push(intakeLine(r, facts));
  // The rent roll's tenants: unread, that is said, never left off.
  if (rentRollOf && did.length) {
    lines.push("", await rr.rentRollTenantsNote(businessId, rentRollOf).catch((e: unknown) => {
      console.error(`[intake] biz=${businessId}: the rent roll's tenants could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return "The tenants in the rent roll could not be read just now.";
    }));
  }
  return { before: row, after: await rowNow(businessId, r.id, row), wrote: did.length > 0, changed: [], said: lines.join("\n") };
}

// ── The request to the owner, held for his yes ───────────────────────────────────

/**
 * THE REQUEST TO THE OWNER (ask_listing_owner, its own capability since step 4): one email to the building's owner (else the
 * listing's landlord or seller) naming exactly the items still missing on this list, HELD for his yes. Nothing is sent.
 */
export async function askListingOwner(businessId: number, intakeId: number, message: string, said: string, toContactId?: unknown): Promise<string> {
  try {
    const biz = await bizOf(businessId);
    const r = await listOf(businessId, intakeId);
    workedOnDeal(businessId, r.dealId);
    return await askOwner(biz, r, message, said, toContactId);
  } catch (e) { if (e instanceof RefusedWrite) return e.words; throw e; }
}

const INTAKE_OPS: Record<string, OpSpec> = {
  open: {
    effect: "internal", creates: true, fields: [], form: { dealId: z.number().int().positive().describe("The listing deal's #id."), ...UPDATE_FORM },
    notOnCard: Object.keys(UPDATE_FORM),
    describe: "open the list of what to collect from the owner for a listing opened before the lists (dealId); one list a listing. Items said with it (have with uploadId and note, missing, add, drop, as op update takes them) are marked on it in the same call",
    example: { say: "the owner of the Harrison listing sent the rent roll (no list yet)", patch: { dealId: 41, have: ["rent roll"], uploadId: 303 } },
    run: (biz, _row, patch, ctx) => open(biz, patch, ctx.reason),
  },
  update: {
    effect: "internal", fields: Object.keys(UPDATE_FORM), form: UPDATE_FORM, notOnCard: Object.keys(UPDATE_FORM),
    describe: "items in (have, with uploadId for the file that answered them and his note), back to missing, added (add) or dropped (drop), each named as the list shows it",
    example: { say: "the owner sent the rent roll", patch: { have: ["rent roll"], uploadId: 303 } },
    run: (biz, row, patch, ctx) => update(biz, row!, patch, ctx.reason),
  },
};

const INTAKE_VIEWS: Record<string, ViewSpec> = {
  items: {
    one: true,
    describe: "what is in from the owner and what is still missing, item by item (with the building's facts on file)",
    example: { say: "what's still missing for the Harrison listing?" },
    run: async (biz, row) => {
      let r: IntakeRow;
      try { r = await listOf(biz, row!.id); } catch (e) { return { text: (e as Error).message }; }
      workedOnDeal(biz, r.dealId);
      const facts = await factsOf(await bizOf(biz), r).catch((e) => optionalRead("the building's facts on file", e));
      const left = missing(r).length;
      return { text: [`${header(r)}: ${r.items.length - left} of ${r.items.length} in from the owner.`, ...sayIntake(r, facts)].join("\n") };
    },
  },
};

export const INTAKE_DOOR: DoorOverlay = {
  entities: [INTAKE.name],
  plural: "listings' lists of what to collect",
  synonyms: ["intake", "listing checklist", "what we need from the owner"],
  display: ["label"],
  ops: INTAKE_OPS,
  views: INTAKE_VIEWS,
  // A list a signing closed is listed only when asked (includeClosed, or a filter on how it closed).
  hiddenUnlessAsked: { hide: [{ fact: "closedOn", set: true }], unless: ["closedOn", "closedByDealId", "closedHow"], said: "closed by a signing" },
  // A change to a listing's list is the turn's work on its listing (lastList.ts turnActedOnDeal).
  worked: (businessId, row, how) => turnActedOnDeal(businessId, Number(row.fields.dealId), how === "changed"),
};

/** An item on a listing's list is marked in, back, added or dropped by its list's op update, which keeps the list's task with it. */
export const INTAKE_ITEM_DOOR: DoorOverlay = {
  entities: [INTAKE_ITEM.name], madeBy: { by: "parent", parent: "deal", op: "open_listing" },
  display: ["name"],
  withhold: { update: "an item is marked in, back to missing, added or dropped by its list's op update (kind intake)" },
  ops: {},
  // An item dropped from its list is kept, marked, and listed only when asked.
  hiddenUnlessAsked: { hide: [{ fact: "removedAt", set: true }], unless: [], said: "dropped from their list" },
};
