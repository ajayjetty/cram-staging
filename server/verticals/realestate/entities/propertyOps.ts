/**
 * WHAT MAY BE DONE TO A BUILDING HE MANAGES, DECLARED ON ITS DESCRIPTION (tenancies rebuilt on the descriptions, 10-18): who
 * owns it, with that owner's approval limit, his management fee and their private page; and what kind of building it is,
 * with its number of units. Run by change_record on the building found by its #id; every write through the building's store
 * and the owner's terms' store (ownerStore.ts), one change set per call. A correction of its other facts is the building's
 * generated op update. Nothing here sends anything.
 */
import { namedExactly } from "../../../resolver";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import type { EntityContract, Projection } from "../../../entities/defineEntity";
import { addContact } from "../../../contacts";
import { contactsRead } from "../../../contactsRead";
import { ENV } from "../../../_core/env";
import { forClaude } from "../../../whichOne";
import { documentSlug } from "../docSlug";
import { propertyKey } from "../deals";
import { buildingQuestion } from "../buildingQuestion";
import { keptFor, kindOf } from "../propertyKinds";
import { readOwnerFile, saveOwnerFile } from "../ownerStore";
import { PROPERTY_STORE } from "./index";
import { PROPERTY } from "./property";
import { refuse, usd } from "./tenancyShared";
import { formBut, givenFields } from "../../../entities/saidFields";
import { writtenSaid } from "../../../entities/writtenSaid";

const P = PROPERTY as unknown as EntityContract;
/** An owner's private page, by its slug. */
// parse-only: our own address without its trailing slash
export const ownerPageUrl = (slug: string) => `${(ENV.appUrl || "").replace(/\/$/, "")}/o/${slug}`;

async function buildingRow(businessId: number, row: RecordRow | null) {
  const p = row ? await PROPERTY_STORE.get(businessId, row.id) : null;
  return p ?? refuse("That building is not on file. Nothing was changed.");
}

/** How a building not on file yet is given, beside its #id: the address, the town, and his typed answer to the question. */
export const BUILDING_BY_ADDRESS = {
  address: z.string().trim().min(1).max(300).optional().describe("The building's street address, when it has no #id: found by its address and town, asked about when it is only like one on file, or put on file."),
  city: z.string().trim().min(1).max(120).optional().describe("The building's town, with address."),
  newBuilding: z.boolean().optional().describe("true ONLY when he answers that the address is a DIFFERENT building from the one(s) on file he was asked about."),
};

/**
 * THE BUILDING A WRITE GOES ON (the old tenant add's building rule, rebuilt on the building's store, 10-18; the owner's number
 * one, 10-10). By its #id; or by the address he gave:
 *   - the building kept under that address and town (the store's own key, propertyKey) is that building;
 *   - an address only LIKE one on file (the same number and street, another town or none said) is asked about, each building
 *     with its #id, and nothing is written until he answers, typed by the model: that building's #id (propertyId), or
 *     newBuilding true for a different one;
 *   - a different one is put on file when its town tells it apart; with no town said it cannot be, and that is said plainly;
 *   - an address like none on file is put on file.
 * Code reads no words to decide: the keys are the ones every building is kept by, and the answer is his, typed. Null when
 * neither an #id nor an address was given. `nothing`: the caller's words for what was not done.
 */
export async function settleBuilding(businessId: number, given: { propertyId?: unknown; address?: unknown; city?: unknown; newBuilding?: unknown }, said: string, nothing: string): Promise<{ id: number; address: string; made: boolean } | null> {
  if (typeof given.propertyId === "number") {
    const p = await PROPERTY_STORE.get(businessId, given.propertyId);
    if (!p) refuse(`There is no building #${given.propertyId} on file. ${nothing}`);
    return { id: p!.id, address: String(p!.facts.address ?? ""), made: false };
  }
  if (typeof given.address !== "string" || !given.address.trim()) return null;
  const address = given.address.trim();
  const city = typeof given.city === "string" && given.city.trim() ? given.city.trim() : null;
  const found = await PROPERTY_STORE.find(businessId);
  if (!Array.isArray(found)) throw new Error(found.refused);
  const all = found.map((p) => ({ id: p.id, address: String(p.facts.address ?? ""), city: (p.facts.city as string | null) ?? null }));
  const key = propertyKey(address, city);
  const same = key ? all.filter((b) => propertyKey(b.address, b.city) === key) : [];
  if (same.length === 1) return { id: same[0].id, address: same[0].address, made: false };
  const street = propertyKey(address, null);
  const like = street ? all.filter((b) => propertyKey(b.address, null) === street) : [];
  if (same.length > 1 || (like.length && given.newBuilding !== true)) refuse(buildingQuestion(same.length > 1 ? same : like, true));
  if (like.length && !city) {
    const named = like.slice(0, 4).map((x) => `${x.address}${x.city ? `, ${x.city}` : ""}`);
    refuse(`${address} cannot be kept apart from ${named.join(" or ")}, which ${like.length === 1 ? "is" : "are"} on file: a building is kept by its number and street name in a town, and no town was said that tells them apart. ${nothing}`
      + `\n\n${forClaude("tell him that plainly. Do not ask whether it is the same building again, and do not promise it will be added. If he says it is in a different town from the one on file, newBuilding: true with city puts it on file; if he means the building on file, its number is the answer.")}`);
  }
  const w = await PROPERTY_STORE.upsert(businessId, { address, ...(city ? { city } : {}) }, { said, op: "add" });
  if (!w.ok) refuse(w.refused);
  return { id: (w as { id: number }).id, address, made: (w as { created?: boolean }).created === true };
}

const OWNER_FORM = {
  propertyIds: z.array(z.number().int().positive()).min(1).optional().describe("The other buildings the same owner owns, by their #ids, set in the same call."),
  ...BUILDING_BY_ADDRESS,
  contactId: z.number().int().positive().optional().describe("The owner's contact #id, when they are in his contacts."),
  owner: z.string().trim().min(1).max(200).optional().describe("A NEW owner's name EXACTLY as said, when nobody in his contacts is them."),
  approvalOver: z.number().min(0).optional().describe("A repair quote over this many dollars waits for the owner's yes, a number."),
  feePercent: z.number().positive().max(100).optional().describe("His management fee for this owner, a percent of rent collected, a number."),
  feeFlat: z.number().positive().optional().describe("Or his management fee as a flat dollar amount a month, a number."),
  page: z.boolean().optional().describe("true to make the owner's private page and return its link."),
  managed: z.boolean().optional().describe("false ONLY when he says he does not manage the building (an owner of record on one he lists or sells)."),
  replaceConfirmed: z.boolean().optional().describe("true only on his yes to replacing a building's owner on file with this one: the earlier owner is kept as its past owner, never overwritten."),
};

/**
 * A BUILDING'S OWNER IS NEVER REPLACED UNASKED (roles-1027, the owner's order 10-27): a building he names that has another owner on file
 * is asked about once, by the typed owner ids alone; nothing is written. On his yes (replaceConfirmed) the same call sets the new owner and
 * keeps the earlier one as its past owner (ownersHistory).
 */
function askBeforeReplacing(buildings: Projection[], next: { id: number; name: string }, patch: Patch, contacts: Array<{ id: number; name: string }>): void {
  if (patch.replaceConfirmed === true) return;
  const taken = buildings.filter((x) => x.facts.ownerContactId != null && x.facts.ownerContactId !== next.id);
  if (!taken.length) return;
  const lines = taken.map((x) => { const was = Number(x.facts.ownerContactId); return `- ${String(x.facts.address ?? "")}: ${contacts.find((c) => c.id === was)?.name ?? "an owner"} owns it now`; });
  refuse([`Set ${next.name} as the owner in their place? Nothing was changed.`, ...lines].join("\n")
    + `\n\n${forClaude(`ask him once whether ${next.name} replaces that owner; on his yes, the same call again with replaceConfirmed: true (the earlier owner is kept as the building's past owner, ended today); on a no, nothing is changed.`)}`);
}

/**
 * THE OWNERS' HISTORY OF ONE BUILDING (propertyOwners, 0181): the open row of the owner it had is ended now (one is kept, ended, when
 * none was open), and the new owner's row opened. Through its store; nothing overwritten or deleted.
 */
async function ownersHistory(businessId: number, propertyId: number, was: number | null, next: number, said: string): Promise<void> {
  const { PROPERTY_OWNER_STORE } = await import("./propertyOwner");
  const rows = await PROPERTY_OWNER_STORE.find(businessId, { propertyId: [propertyId] });
  if (!Array.isArray(rows)) refuse(rows.refused);
  const open = (rows as Projection[]).filter((r) => r.facts.endedAt == null);
  const now = new Date().toISOString();
  for (const r of open) {
    const w = await PROPERTY_OWNER_STORE.update(businessId, r.id, { endedAt: now }, { op: "owner_ended", said });
    if (!w.ok) refuse(w.refused);
  }
  if (was != null && !open.some((r) => r.facts.contactId === was)) {
    const w = await PROPERTY_OWNER_STORE.create(businessId, { propertyId, contactId: was, startedAt: null, endedAt: now }, { op: "owner_ended", said });
    if (!w.ok) refuse(w.refused);
  }
  const w = await PROPERTY_OWNER_STORE.create(businessId, { propertyId, contactId: next, startedAt: now }, { op: "owner", said });
  if (!w.ok) refuse(w.refused);
}

/**
 * Who owns this building, and any others he names with it (propertyIds by #id, one by its address): their limit and his fee
 * for them, and (asked for) their page. Every building is settled before anything is written; one call, one change set.
 */
async function setOwner(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const b = await buildingRow(businessId, row);
  const others = await otherBuildings(businessId, b.id, patch, ctx.reason);
  return ownerOn(businessId, [b, ...others], patch, ctx, row!);
}

/** The other buildings an owner op names, each by its #id or the one by its address, settled; refused when one is not on file. */
async function otherBuildings(businessId: number, firstId: number, patch: Patch, said: string): Promise<Projection[]> {
  const ids = ((patch.propertyIds ?? []) as number[]).filter((id) => id !== firstId);
  const out: Projection[] = [];
  for (const id of Array.from(new Set(ids))) out.push((await PROPERTY_STORE.get(businessId, id)) ?? refuse(`There is no building #${id} on file. Nothing was changed.`));
  const byAddress = await settleBuilding(businessId, { address: patch.address, city: patch.city, newBuilding: patch.newBuilding }, said, "Nothing was changed.");
  if (byAddress && byAddress.id !== firstId && !out.some((x) => x.id === byAddress.id)) out.push((await PROPERTY_STORE.get(businessId, byAddress.id))!);
  return out;
}

async function ownerOn(businessId: number, buildings: Projection[], patch: Patch, ctx: ApplyCtx, row: RecordRow): Promise<Applied> {
  const b = buildings[0];
  const address = buildings.map((x) => String(x.facts.address ?? "")).join(" and ");
  let contacts: Array<{ id: number; name: string }>;
  try { contacts = await contactsRead(businessId); } catch { return refuse("Your contacts could not be read just now, so nobody was set as an owner. Nothing was changed."); }
  let owner: { id: number; name: string } | null = null;
  let added = false;
  if (typeof patch.contactId === "number") {
    owner = contacts.find((c) => c.id === patch.contactId) ?? refuse(`Contact #${patch.contactId} is not in your contacts, so nobody was set as an owner. Nothing was changed.`);
    askBeforeReplacing(buildings, owner, patch, contacts);
  } else if (typeof patch.owner === "string") {
    // NO OWNER IS TAKEN BY A NAME: a contact of that name on file is shown with its id and nothing is written.
    const named = namedExactly(contacts, (c) => c.name, String(patch.owner));
    if (named.length) refuse([`${named.length === 1 ? `${named[0].name} is in your contacts.` : `${named.length} contacts are named ${String(patch.owner)}.`} Nothing was changed.`, ...named.map((c) => `- #${c.id} ${c.name}`)].join("\n")
      + `\n\n${forClaude("the same call with contactId (the one he means, from this list) sets them as the owner; if he means someone new of that name, ask him.")}`);
    // Asked before anyone new is added, so a no leaves his contacts as they were.
    askBeforeReplacing(buildings, { id: 0, name: String(patch.owner) }, patch, contacts);
    const made = await addContact(businessId, { name: String(patch.owner) }, { source: "manual", said: ctx.reason });
    owner = { id: made.id, name: String(patch.owner) };
    added = true;
  } else {
    const on = b.facts.ownerContactId as number | null;
    owner = on != null ? contacts.find((c) => c.id === on) ?? null : null;
    if (!owner) refuse(`Who owns ${address}? Say their name, or pass their contact #id. Nothing was changed.`);
  }
  const o = owner!;
  const did: string[] = [];
  const nowTheirs: string[] = [];
  const marked: string[] = [];
  const pastOwners: string[] = [];
  for (const x of buildings) {
    if (x.facts.ownerContactId !== o.id) {
      const was = (x.facts.ownerContactId as number | null) ?? null;
      await ownersHistory(businessId, x.id, was, o.id, ctx.reason);
      const w = await PROPERTY_STORE.update(businessId, x.id, { ownerContactId: o.id }, { op: "owner", said: ctx.reason, domain: true });
      if (!w.ok) refuse(w.refused);
      nowTheirs.push(String(x.facts.address ?? ""));
      if (was != null) pastOwners.push(`${contacts.find((c) => c.id === was)?.name ?? "the earlier owner"} (${String(x.facts.address ?? "")})`);
    }
    // A building with an owner is one he manages, unless he says he does not (an owner of record on a building he lists).
    if (patch.managed !== false && x.bookkeeping.managed !== true) {
      const w = await PROPERTY_STORE.update(businessId, x.id, {}, { columns: { managed: true }, said: ctx.reason });
      if (!w.ok) refuse(w.refused);
      marked.push(String(x.facts.address ?? ""));
    }
  }
  if (nowTheirs.length) did.push(`owns ${nowTheirs.join(" and ")}`);
  if (marked.length) did.push(marked.length === buildings.length && nowTheirs.length === buildings.length ? "which you manage" : `${marked.join(" and ")} marked as managed by you`);
  const file = await readOwnerFile(businessId, o.id);
  if (typeof patch.approvalOver === "number") { file.approvalOver = patch.approvalOver; did.push(`anything over ${usd(patch.approvalOver)} needs their approval`); }
  if (typeof patch.feePercent === "number") { file.feePercent = patch.feePercent; delete file.feeFlat; did.push(`your management fee for them is ${patch.feePercent}% of rent collected`); }
  else if (typeof patch.feeFlat === "number") { file.feeFlat = patch.feeFlat; delete file.feePercent; did.push(`your management fee for them is ${usd(patch.feeFlat)} a month`); }
  const wantsPage = patch.page === true;
  if (wantsPage && !file.slug) file.slug = documentSlug("owner", "");
  if (!did.length && !wantsPage) refuse(`${o.name} already owns ${address}; nothing new was given. Nothing was changed.`);
  await saveOwnerFile(businessId, file);
  const after = rowOfProjection(P, (await PROPERTY_STORE.get(businessId, b.id)) ?? b);
  // WHAT IS ON FILE NOW (rule 5): the owner's terms and page read back from their stores, the buildings from theirs.
  const kept = await readOwnerFile(businessId, o.id);
  const owns = (await PROPERTY_STORE.find(businessId, { ownerContactId: [o.id] }));
  const theirs = Array.isArray(owns) ? owns.filter((x) => buildings.some((y) => y.id === x.id)).map((x) => String(x.facts.address ?? "")) : [];
  const onFile = [
    theirs.length ? `owns ${theirs.join(" and ")}` : "",
    marked.length ? (marked.length === buildings.length && nowTheirs.length === buildings.length ? "which you manage" : `${marked.join(" and ")} marked as managed by you`) : "",
    kept.approvalOver != null ? `anything over ${usd(kept.approvalOver)} needs their approval` : "",
    kept.feePercent != null ? `your management fee for them is ${kept.feePercent}% of rent collected` : kept.feeFlat != null ? `your management fee for them is ${usd(kept.feeFlat)} a month` : "",
  ].filter(Boolean);
  const lines = [
    `${o.name}${added ? " (new to your contacts)" : ""}${onFile.length ? `, on file now: ${onFile.join("; ")}.` : "."}`,
    ...(pastOwners.length ? [`Kept as the earlier owner: ${pastOwners.join("; ")}.`] : []),
    ...(wantsPage && kept.slug ? [`Their page: ${ownerPageUrl(kept.slug)}`, `It shows what they own, what came in and went out, what is owed, and what needs their approval, with no login. Anyone holding the link can open it, so send it only to ${o.name}. Nothing was sent.`] : []),
  ];
  return { before: row, after, changed: [{ field: "ownerContactId", before: String(row.fields.ownerContactId ?? ""), after: String(o.id) }], said: lines.join("\n") };
}

/**
 * A BUILDING PUT ON FILE BY ITS ADDRESS (the old owner setting's "we manage 410 Larch for Linnet Row Holdings", Bug 344: a building not on
 * file yet had no door but a tenant's or a deal's): found by its address and town, asked about when it is only like one on
 * file, or put on file (settleBuilding); with an owner named, that owner is set on it in the same call (and on any other
 * buildings by #id), as op owner does.
 */
async function addBuilding(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const at = await settleBuilding(businessId, { address: patch.address, city: patch.city, newBuilding: patch.newBuilding }, ctx.reason, "Nothing was changed.")
    ?? refuse("Which building? Give its address. Nothing was changed.");
  // EVERY FACT OF THE BUILDING HE GAVE WITH IT (its create form, rule 1: a year built or a size said with the address is the
  // building's own, never a new field and never dropped), written through its store once the building is found or made.
  const facts = givenFields(patch, ADD_FIELDS.filter((n) => n !== "address" && n !== "city"));
  // A note on a building already on file is added to his notes, never put in their place.
  if (typeof facts.notes === "string" && !at.made) {
    const had = (await PROPERTY_STORE.get(businessId, at.id))?.facts.notes;
    if (typeof had === "string" && had.trim()) facts.notes = `${had.trim()}\n${facts.notes.trim()}`;
  }
  let keptSaid: string[] = [];
  if (Object.keys(facts).length) {
    const w = await PROPERTY_STORE.update(businessId, at.id, facts, { op: "add", said: ctx.reason });
    if (!w.ok) refuse(w.refused);
    // What the store changed, with the values on file now (rule 5).
    keptSaid = w.ok ? writtenSaid(P, w) : [];
  }
  const b = (await PROPERTY_STORE.get(businessId, at.id))!;
  const row = rowOfProjection(P, b);
  const head = `**${at.address}** (#${at.id}) ${at.made ? "is on file now" : "was already on file"}${keptSaid.length ? `, with ${keptSaid.join(", ")}` : ""}.`;
  const ownerGiven = typeof patch.contactId === "number" || typeof patch.owner === "string" || patch.approvalOver != null || patch.feePercent != null || patch.feeFlat != null || patch.page === true;
  if (!ownerGiven) {
    if (patch.managed === true && b.bookkeeping.managed !== true) {
      const w = await PROPERTY_STORE.update(businessId, b.id, {}, { columns: { managed: true }, said: ctx.reason });
      if (!w.ok) refuse(w.refused);
    }
    const after = rowOfProjection(P, (await PROPERTY_STORE.get(businessId, b.id)) ?? b);
    return { before: { id: 0, label: row.label, fields: {} }, after, wrote: at.made || patch.managed === true, changed: [{ field: "address", after: at.address }], said: `${head}${patch.managed === true ? " It is under Property Management." : ""}` };
  }
  const others: Projection[] = [];
  for (const id of Array.from(new Set(((patch.propertyIds ?? []) as number[]).filter((x) => x !== b.id)))) others.push((await PROPERTY_STORE.get(businessId, id)) ?? refuse(`There is no building #${id} on file. Nothing was changed.`));
  const out = await ownerOn(businessId, [b, ...others], patch, ctx, { id: b.id, label: row.label, fields: at.made ? {} : row.fields });
  return { ...out, said: `${head}\n${out.said ?? ""}` };
}

/** What kind a building is, and how many units it has; what that kind keeps is said. */
async function setKind(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const b = await buildingRow(businessId, row);
  const before = kindOf((b.untyped.propertyType as string | undefined) ?? (b.facts.propertyType as string | null));
  // The kind and every other fact of the building he gave with it (its update form, rule 1).
  const given = givenFields(patch, Object.keys(P.updateShape));
  if (!Object.keys(given).length) refuse(`What kind of building is ${String(b.facts.address ?? "")}? Nothing was changed.`);
  const w = await PROPERTY_STORE.update(businessId, b.id, given, { op: "set_kind", said: ctx.reason });
  if (!w.ok) refuse(w.refused);
  // WHAT IS ON FILE NOW (rule 5): the building as the store wrote it, its kind read from it.
  const written = w as Extract<typeof w, { ok: true }>;
  const k = written.after.facts as Record<string, unknown>;
  const now = kindOf(String((written.after.untyped as Record<string, unknown> | undefined)?.propertyType ?? k.propertyType ?? ""));
  const after = rowOfProjection(P, written.after);
  const others = writtenSaid(P, { after: written.after, changed: written.changed.filter((f) => f !== "propertyType" && f !== "unitCount") });
  const bits = [
    patch.propertyType != null ? (before.kind === now.kind ? `is already ${now.label}` : `is now ${now.label}${before.label ? ` (it was ${before.label})` : ""}`) : "",
    patch.unitCount != null && typeof k.unitCount === "number" ? `has ${k.unitCount.toLocaleString("en-US")} unit${k.unitCount === 1 ? "" : "s"} on file${b.facts.unitCount && b.facts.unitCount !== k.unitCount ? ` (it was ${Number(b.facts.unitCount).toLocaleString("en-US")})` : ""}` : "",
    others.length ? `has on file ${others.join(", ")}` : "",
  ].filter(Boolean);
  return {
    before: row!, after, changed: Object.keys(patch).map((f) => ({ field: f, before: String(row!.fields[f] ?? ""), after: String(after.fields[f] ?? "") })),
    said: [`**${String(b.facts.address ?? "")}** (#${b.id}) ${bits.join(" and ")}.`, ...(patch.propertyType != null ? [`Kept for ${now.label}: ${keptFor(now.family)}. New move-ins and unit turns there start from its checklist; ones already open keep theirs.`] : [])].join("\n"),
  };
}

const { propertyIds: _ids, address: _a, city: _c, newBuilding: _n, ...OWNER_TERMS } = OWNER_FORM;
/** The facts a building put on file takes: its create form (its contract), but its owner, named as op owner names one. */
const ADD_FIELDS = formBut(P.createShape, { ownerContactId: "the owner is named by contactId, or owner for someone new, as op owner does" });
const ADD_FORM = {
  address: z.string().trim().min(1).max(300).describe("The building's street address, as he said it."),
  city: BUILDING_BY_ADDRESS.city, newBuilding: BUILDING_BY_ADDRESS.newBuilding,
  propertyIds: OWNER_FORM.propertyIds,
  ...OWNER_TERMS,
  managed: z.boolean().optional().describe("true when he says he manages it; with an owner it is one he manages unless he says false."),
};

export const PROPERTY_OPS: Record<string, OpSpec> = {
  add: {
    effect: "internal", creates: true, fields: ADD_FIELDS, form: ADD_FORM,
    describe: "put a building on file by its address (asked about when it is only like one on file), with any fact of it he gives, and its owner and their terms when he names them (as op owner)",
    example: { say: "we manage 410 Larch Street for Linnet Row Holdings (#88), anything over 1,500 needs their ok", patch: { address: "410 Larch Street", contactId: 88, approvalOver: 1500 } },
    run: addBuilding,
  },
  owner: {
    effect: "internal", form: OWNER_FORM,
    describe: "who owns this building and any others he names with it (propertyIds, or address for one not on file) (contactId, or owner for someone new), with that owner's approval limit, his management fee for them (feePercent or feeFlat) and their private page; a building with another owner on file is asked about first, and on his yes (replaceConfirmed) the earlier owner is kept as its past owner",
    example: { say: "Linnet Row Holdings (#88) owns 410 Larch, anything over 1,500 needs their ok, I charge them 8%", patch: { contactId: 88, approvalOver: 1500, feePercent: 8 } },
    run: setOwner,
  },
  set_kind: {
    effect: "internal", correction: true,
    describe: "what kind of building it is (office, industrial, flex, retail, medical, land, apartments, single_family, student, affordable), with how many units and any other fact of it he gives",
    example: { say: "1400 Harrison is student housing, 48 units", patch: { propertyType: "student", unitCount: 48 } },
    run: setKind,
  },
};
