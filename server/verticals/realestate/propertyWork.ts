/**
 * The buildings, who is in them, and their papers. Plan item 5 and 6 (2026-09-25).
 *
 * The owner: "these are my properties, these are my customers, add a property management
 * tab, and property management can have its own documents", and "build this packet of six
 * documents". A brokerage that also manages buildings works building by building: who is in
 * suite 200, when their lease ends, what the rent is, where the lease and the insurance
 * certificate are. None of that had a place: a building was only ever the address on a
 * deal.
 *
 * A building as it stands and a tenant in a unit are the general tools' kinds (entities/tenancyDoor.ts). Here:
 *   addTenancy        the tenancy write the web's Add a tenant, a signing and the rent-roll import share
 *   merged_packet     several named documents merged into one PDF, filed, ready to email
 *   import_appfolio   AppFolio's own rent roll / tenant directory export, read into
 *                     buildings (managed), tenants and leases; a newer export updates them
 *
 * AppFolio's API needs a plan tier the realtor does not have; its report exports are free,
 * so the import reads the export the owner drops into the conversation.
 */
import { givenFields } from "../../entities/saidFields";
import { splitRow } from "../../../shared/rowCells";
import { and, eq } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { businessDocuments, deals as dealsTable } from "../../../drizzle/schema";
import { ENV } from "../../_core/env";
import { RefusedWrite, rowsOf } from "../../entities/store";
import { UPLOAD } from "../../entities/horizontal/upload";
import { getBusinessDocumentOf, getBusinessDocumentStarts, getBusinessDocumentRows, getDb, getDeliverablesByBusinessId } from "../../db";
import { fileDocument } from "./documentValues";
import { addContact } from "../../contacts";
import { contactsRead, logContactsNotRead } from "../../contactsRead";
import { docxToPdf } from "../../deliverables/docxPdf";
import { sayUnit, unitKey } from "./units";
import { KINDS, kindOf, type Kind } from "./propertyKinds";
import { storageGetBytes, storagePut } from "../../storage";
import type { ListCard } from "../../../shared/cards";
import { agentTypeFor } from "../../../shared/workOwners";
import { absoluteUrl, replyWithCard } from "./cardText";
import { deliverableHeadlines } from "./deliverablesRead";
import { documentSlug } from "./docSlug";
import { dealRowsOf, listDeals, listProperties, propertyKey } from "./deals";
import { dayIn, inPlace, leaseState } from "./leaseDay";
import { isoDay } from "./isoDay";
import { zoneOf } from "./zone";
import { numberArg } from "./typedArgs";
import { forClaude, idOf, passed } from "../../whichOne";
import { resultLine, resultText } from "../../sendResult";
import { ONLY_YOU_PACKET } from "./docWork";
import { landsOnlyWhereItDisagrees } from "./dealBuilding";
import { buildingQuestion } from "./buildingQuestion";
import { namedExactly } from "../../resolver";
import { nullsStated } from "../../entities/stated";
import { dealInBook } from "./entities/deal";

type Biz = { id: number; name: string };
type PropertyRow = Awaited<ReturnType<typeof listProperties>>[number];

/**
 * THE BUILDINGS AN ADDRESS IS (item 2.8, one resolver): its address or its name, whole and exactly as stored (resolver.ts
 * namedExactly). An address written another way finds none, and the buildings are listed with their #ids for Claude to read. Pure.
 */
function buildingsAt<T extends { address: string; name?: string | null; city?: string | null }>(all: T[], said: string | undefined): T[] {
  if (!said) return [];
  const byAddress = namedExactly(all, (p) => p.address, said);
  return byAddress.length ? byAddress : namedExactly(all, (p) => p.name, said);
}

/**
 * HIS BUILDINGS, UNREADABLE, ARE NOT "NO BUILDING MATCHES" (the desk, 10-10; the sweep's reader of the buildings).
 * The list fails loudly by itself; the two finders below softened it, so a failed read answered "No building on
 * file matches ..." with `none` set, and a caller that may put a new building on file went ahead and made one.
 * Every tool that names a building goes through one of the two and already passes on a question from them: this
 * is a third answer, with `none` never set, so no caller is touched and none writes on it.
 */
export const BUILDINGS_NOT_READ = "Your buildings could not be read just now, so I cannot say which one that is. Nothing was changed; ask again in a moment.";
async function buildingsOrNotRead(businessId: number, where: string): Promise<Awaited<ReturnType<typeof listProperties>> | null> {
  return listProperties(businessId).catch((e: unknown) => {
    console.error(`[${where}] biz=${businessId}: the buildings could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
}

/** The building an address is (buildingsAt): one is that building; several are asked about; none is said. */
export async function findProperty(businessId: number, said: string | undefined): Promise<{ ok: true; p: PropertyRow } | { ok: false; ask: string; none?: boolean; notRead?: boolean }> {
  const all = await buildingsOrNotRead(businessId, "find a building");
  if (!all) return { ok: false, ask: BUILDINGS_NOT_READ, notRead: true };
  if (!(said ?? "").trim()) return { ok: false, ask: "Which building? Give me its address." };
  const hits = buildingsAt(all, said);
  if (hits.length === 1) return { ok: true, p: hits[0] };
  if (hits.length > 1) return { ok: false, ask: `Which one: ${hits.map((p) => p.address).join(", or ")}?` };
  return { ok: false, ask: `No building on file is "${said}" as written.\n${buildingQuestion(all)}`, none: true };
}

/**
 * The building a write goes on, by its #id (Improvement 33, group 5). The words said narrow the
 * buildings SHOWN; one words match is no longer taken. `none` is set when the words match no
 * building at all, so a caller that may put a new one on file can.
 */
export async function propertyForWrite(businessId: number, propertyId: unknown, said: string | undefined): Promise<{ ok: true; p: PropertyRow } | { ok: false; ask: string; none?: boolean; notRead?: boolean }> {
  const all = await buildingsOrNotRead(businessId, "the building for a write");
  if (!all) return { ok: false, ask: BUILDINGS_NOT_READ, notRead: true };
  if (propertyId != null && String(propertyId).trim()) {
    // parse-only: our own "#n" id form
    const want = Number(String(propertyId).trim().replace(/^#/, ""));
    const p = all.find((x) => x.id === want);
    if (p) return { ok: true, p: p as PropertyRow };
    // parse-only: our own "#n" id form, echoed back
    return { ok: false, ask: [`There is no building #${String(propertyId).replace(/^#/, "").trim()}. Nothing was changed.`, ...all.map((x) => `- #${x.id} ${x.address}`)].join("\n") };
  }
  // NO BUILDING IS TAKEN BY ITS ADDRESS (G3.13; ENTITY-CONTRACT-DESIGN.md 2.6): an exact address too only narrows the
  // buildings listed, each with its #id, and the write names it by that id (Bug 129's exact-address pick is retired). The
  // same number and street as one or more on file is asked about; no address said lists them all.
  const hits = (said ?? "").trim() ? buildingsAt(all, said) : all;
  if ((said ?? "").trim() && !hits.length) return { ok: false, ask: `No building on file matches "${said}".`, none: true };
  return { ok: false, ask: buildingQuestion(hits) };
}

const notWrittenNow = (businessId: number, what: string) => notWritten(businessId, what);
/** A read or write that failed where the answer says so: the fault goes to our log, and null is handed back for the line that says it. */
const notWritten = (businessId: number, what: string) => (e: unknown): null => {
  console.error(`[properties] biz=${businessId}: ${what} failed: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  return null;
};

/** A building's tenancies (every one of the business's with none named), read through the tenancy's store, by unit. */
export async function tenanciesOf(businessId: number, propertyId?: number) {
  const { tenancyRows } = await import("./tenancyStore");
  const rows = await tenancyRows(businessId, propertyId ? { propertyId: [propertyId] } : {});
  return rows.sort((a, b) => (/* rule4-ok: a sort key only, never said or stored */ a.unit ?? "\uffff").localeCompare(b.unit ?? "\uffff"));
}

async function documentsOf(businessId: number, propertyId: number) {
  // The files on the building through the upload's contract (none taken off), newest first.
  return (await rowsOf<typeof businessDocuments.$inferSelect>(UPLOAD, businessId, { propertyId: [propertyId] }))
    .map((d) => ({ id: d.id, fileName: d.fileName, label: d.label, createdAt: d.createdAt }));
}

async function dealsOn(businessId: number, propertyId: number) {
  // The deals on the building through the deals' contracts, each with the columns the panels read and its stage list.
  const { TRACK_COLUMNS, withTracks } = await import("./dealTrackStore");
  const keys = Object.keys(TRACK_COLUMNS) as Array<keyof typeof TRACK_COLUMNS>;
  return withTracks(businessId, (await dealRowsOf(businessId, { propertyId: [propertyId] })).map((d) => ({
    id: d.id, title: d.title, kind: d.kind, stage: d.stage, outcome: d.outcome, archivedAt: d.archivedAt ?? null, deletedAt: d.deletedAt ?? null,
    ...(Object.fromEntries(keys.map((k) => [k, d[k]])) as { [K in keyof typeof TRACK_COLUMNS]: typeof dealsTable.$inferSelect[K] }),
  })));
}

/** Everything about one building, for the chat and the web and phone panels. */
export async function propertyDetail(businessId: number, propertyId: number) {
  // A READ THAT FAILS IS NOT "NO SUCH BUILDING" (piece 4 of the sweep; the desk, 10-10; his rule of 10-08). The
  // read of the buildings was caught as none, so a failed read answered "not found" for a building that is there.
  // It throws now; the panel says the building could not be read just now.
  const all = await listProperties(businessId);
  const p = all.find((x) => x.id === propertyId);
  if (!p) return null;
  const [tenants, docs, onDeals] = await Promise.all([tenanciesOf(businessId, p.id), documentsOf(businessId, p.id), dealsOn(businessId, p.id)]);
  // The terms read from each tenant's signed lease, each with the lease's words (New feature 72). A part: with it
  // unreadable the building still comes, and the part is NAMED (`notRead`), never shown as no terms on file.
  const notRead: string[] = [];
  const leaseTerms = await import("./leaseTerms").then((m) => m.termsOfBuilding(businessId, p.id)).catch((e: unknown) => {
    notRead.push("leaseTerms");
    console.error(`[properties] biz=${businessId} building ${p.id}: its lease terms could not be read: ${(e as Error)?.message ?? String(e)}`);
    return [] as Awaited<ReturnType<typeof import("./leaseTerms").termsOfBuilding>>;
  });
  return { property: p, tenants, documents: docs, deals: onDeals.filter((d) => dealInBook(d)), leaseTerms, notRead };
}

/** Every building with its counts, for the Properties and Property Management places. */
export async function propertyOverview(businessId: number) {
  // The buildings themselves are read strictly (piece 4 of the sweep, 10-10): caught as none, a failed read drew
  // "No properties yet" over an account that has them.
  const [all, tens] = await Promise.all([listProperties(businessId), tenanciesOf(businessId)]);
  // The deals and the files through their contracts (no file taken off), counted by building below.
  const dealRows = await dealRowsOf(businessId);
  const docRows = await rowsOf<typeof businessDocuments.$inferSelect>(UPLOAD, businessId);
  // In place is read by date (Bug 175): a lease still to start is not a tenant in the building yet.
  const today = dayIn(await zoneOf(businessId));
  return all.map((p) => {
    const t = tens.filter((x) => x.propertyId === p.id && inPlace(x, today));
    return {
      id: p.id, address: p.address, name: p.name, city: p.city, propertyType: p.propertyType, buildingSf: p.buildingSf,
      // Managed only when marked so (the desk, 10-15): a tenant on a building he lists for its owner does not make it his to manage.
      managed: (p as { managed?: boolean }).managed === true,
      tenants: t.length,
      // The soonest by its day, never by its words ("December" sorted before "June", test lane 10-14).
      // One whose day cannot be read goes after those that can, still shown.
      nextLeaseEnd: t.filter((x) => !!x.leaseEndOn).map((x) => ({ said: x.leaseEndOn as string, day: x.leaseEndOn as string }))
        .sort((a, b) => a.day.localeCompare(b.day))[0]?.said ?? null,
      deals: dealRows.filter((d) => d.propertyId === p.id && dealInBook(d)).length,
      documents: docRows.filter((d) => d.propertyId === p.id).length,
    };
  });
}

export async function setManaged(businessId: number, propertyId: number, managed: boolean) {
  // Whether he manages it is the building's bookkeeping, written through the building's store with nothing logged.
  const { PROPERTY_STORE } = await import("./entities");
  const w = await PROPERTY_STORE.update(businessId, propertyId, {}, { columns: { managed } });
  if (!w.ok) throw new Error(w.refused);
}

/* ── a tenant in a unit ───────────────────────────────────────────────────── */

export { sayUnit, unitKey };

/**
 * A TENANT OF THE NAME GIVEN IS ON FILE AT THE BUILDING, AND NO #ID CAME (G3.15, rule 4): nothing is written; he is asked
 * whether it is them (tenancyId) or someone else of that name (newTenancy), with their ids. A refusal (RefusedWrite), so a
 * change set around it leaves nothing; the web reads `tenancies` to offer the pick.
 */
export class TenancyOnFile extends RefusedWrite {
  constructor(readonly tenant: string, readonly tenancies: Array<{ id: number; tenantName: string; unit: string | null; fellThrough: boolean }>) {
    super(`${tenancies.length === 1 ? `${tenant} is already on file as a tenant at this building` : `${tenancies.length} tenants named ${tenant} are on file at this building`}: ${tenancies.map((x) => `#${x.id}${x.unit?.trim() ? ` (${x.unit.trim()})` : ""}${x.fellThrough ? ", a lease that fell through" : ""}`).join("; ")}. Is this them, or someone else of that name? Nothing was changed.\n\n`
      + forClaude(`call again with tenancyId (the one he means) to write over that tenancy, or with newTenancy true when he says it is another tenant of that name. Do not pick one for him.`));
    this.name = "TenancyOnFile";
  }
}

export async function addTenancy(businessId: number, propertyId: number, t: { tenant: string; unit?: string; source?: string; externalRef?: string;
  /** The typed values (g5-rent): the days as YYYY-MM-DD and the rent in dollars a month. His words above are shown only. */ leaseStartOn?: string; leaseEndOn?: string; rentMonthly?: number;
  /** The contact that is this tenant, by its #id (he was asked, and said). */ contactId?: number;
  /** Someone new: a contact is made for them even when another contact has the same name (Claude's typed word, never read from the name). */ newContact?: boolean;
  /** The tenancy this is, by its #id, when the caller has it (a move-in for a tenant on file): no other row is looked for. */ tenancyId?: number;
  /** Another tenancy of a name already on file at the building (his typed word, never read from the name): made beside it. */ newTenancy?: boolean;
  /** A guarantor and a bed he stated with the tenant, written with the rest (G3.2). */ guarantorName?: string; guarantorContact?: string; bed?: string;
  /** The upload whose import makes this tenancy, by its id (G3.14b): kept on a tenancy made by it, never on one found. */ importedFrom?: number }
    /** Any other fact of the tenancy, by the contract's own name (rule 1): written as given, never dropped. */
    & Record<string, unknown>,
  /** manage false: a tenant put on a building we do not manage (a listing let by a signing, Flow 2, 10-06) leaves the building's managed mark as it was. */
  opts: { manage?: boolean; /** His contacts, when the caller has already read them (and would have refused had the read failed). */ contacts?: Array<{ id: number; name: string }> } = {}) {
  // HIS CONTACTS, UNREADABLE, ARE NOT EMPTY (the desk, 10-10; contactsRead.ts): softened, a tenant already in his
  // contacts was added as a SECOND contact and the tenancy linked to the new one. When they cannot be read the
  // tenancy is written linked to nobody, no contact is made, and the result says so (contactNotRead): a signing or
  // a move-in already under way is not stopped half way for it.
  let contactsOk = true;
  const contacts = opts.contacts ?? await contactsRead<{ id: number; name: string }>(businessId).catch((e: unknown) => { contactsOk = false; logContactsNotRead("add a tenant", businessId, e); return [] as Array<{ id: number; name: string }>; });
  // THE TENANT'S CONTACT BY ITS #ID ONLY (G3.14d; ENTITY-CONTRACT-DESIGN.md 2.6): the one he named by its id; someone new
  // (no contact of that name, or Claude's typed newContact) is made a contact. A contact of the same name is never linked for
  // its name: the tenancy is linked to nobody, nobody is made beside them, and the caller says who is on file with their ids
  // (contactsOnFile), for his word.
  const known = t.contactId != null ? contacts.find((c) => c.id === t.contactId) : undefined;
  const contactsOnFile = t.contactId == null && !t.newContact ? namedExactly(contacts, (c) => c.name, t.tenant) : [];
  const contact = known ?? (!contactsOk || t.contactId != null || contactsOnFile.length || t.source === "appfolio" ? null : await addContact(businessId, { name: t.tenant.trim() }, { source: "manual" }));
  const here = await tenanciesOf(businessId, propertyId);
  // A lease that starts after today is "future": on file, not in place yet (Bug 175). The
  // status records what was true when it was written; every reader goes by the date.
  const today = dayIn(await zoneOf(businessId));
  const stateOf = (leaseStartOn: string | null | undefined): "current" | "future" => leaseState({ status: "current", leaseStartOn }, today) === "future" ? "future" : "current";
  // WHO IS ALREADY IN THAT UNIT (Bug 185): the other tenants in place there, by name. Two tenants
  // in one unit is real (co-tenants, leases by the bed), so it is recorded and never blocked; the
  // caller says who is already there, so a replacement is not left standing as a second tenant.
  // A tenant on file there whose lease has not started is there too (the bridge's Flow 3, 10-08: a partner put in
  // the suite of a tenant starting December 1 was a plain add, and the building then listed two tenants in it).
  const inUnit = (selfId: number, unit: string | null | undefined) =>
    !unitKey(unit) ? [] : here.filter((x) => x.id !== selfId && leaseState(x, today) !== "past" && unitKey(x.unit) === unitKey(unit));
  const sharing = (selfId: number, unit: string | null | undefined): string[] => inUnit(selfId, unit).map((x) => x.tenantName);
  /** Whether any of them is not in place yet: then nobody's rent is said to be in the rent roll. */
  const sharingWaits = (selfId: number, unit: string | null | undefined): boolean => inUnit(selfId, unit).some((x) => !inPlace(x, today));
  // THE TENANCY WRITTEN OVER IS FOUND BY ITS #ID, OR BY THE OTHER SYSTEM'S REFERENCE AN IMPORT CARRIES, NEVER BY THE NAME
  // (G3.15, rule 4). A tenant of the same name on file here (in place, to start, or closed as fallen through, Bug 233) is
  // asked about with their ids (TenancyOnFile): the same tenant is written over by tenancyId, someone else of that name is
  // made beside them with newTenancy. Nothing is written until he says (a second row for the same tenant counted them twice).
  // THE TENANCY IDENTITY RULE (tenancyIdentity.ts; RC1, the owner 10-23): its suite, its tenant and its lease start, asked of every
  // tenant on file here in place, to start, or closed as fallen through. The same contact in the same unit from the same day (exact)
  // is that tenancy; one that may be it (blank) is asked about; another unit or start is another tenancy.
  const { sameTenanciesOf } = await import("./tenancyIdentity");
  const same = sameTenanciesOf(here.filter((x) => x.status !== "past" || !!x.fellThroughOn),
    { propertyId, unit: t.unit ?? null, contactId: contact?.id ?? null, tenantName: t.tenant, leaseStartOn: t.leaseStartOn ?? null });
  const sameNameOnFile = [...same.exact, ...same.blank];
  // THE OTHER SYSTEM'S REFERENCE IS THE UNIT'S, NOT THE TENANT'S (Bug 303): a later roll listing a
  // new tenant in a unit brought the old row back under the old name. A row holding the reference
  // under another name is matched only by name from now on; the reference moves to this tenant.
  const sameRef = here.find((x) => !!t.externalRef && x.externalRef === t.externalRef);
  const refFrom = sameRef && !namedExactly([sameRef], (x) => x.tenantName, t.tenant).length ? sameRef : undefined;
  if (t.tenancyId != null && !here.some((x) => x.id === t.tenancyId)) throw new (await import("../../entities/store")).RefusedWrite(`Tenant #${t.tenancyId} is not at that building.`);
  const imported = !!t.source && t.source !== "chat" && t.source !== "web";
  const onFile = (rows: typeof here) => new TenancyOnFile(t.tenant, rows.map((x) => ({ id: x.id, tenantName: x.tenantName, unit: x.unit ?? null, fellThrough: !!x.fellThroughOn && x.status === "past" })));
  // An import cannot ask: the one tenancy it may be is the one it writes over; several are named, and the row is not written.
  const byRule = (t.tenancyId != null || sameRef) ? undefined : imported && sameNameOnFile.length === 1 ? sameNameOnFile[0] : undefined;
  if (t.tenancyId == null && !sameRef && imported && sameNameOnFile.length > 1) throw onFile(sameNameOnFile);
  const existing = (t.tenancyId != null ? here.find((x) => x.id === t.tenancyId) : undefined) ?? (refFrom ? undefined : sameRef) ?? byRule;
  // The same tenant, unit and lease start is that tenancy: never a second beside it, his newTenancy or not.
  if (!existing && !imported && same.exact.length && t.newTenancy) throw new (await import("../../entities/store")).RefusedWrite(`${t.tenant} is already on file at this building${same.exact[0].unit ? `, ${sayUnit(same.exact[0].unit)}` : ""}, from that day: tenant #${same.exact[0].id}. Nothing was added.`);
  if (!existing && !t.newTenancy && !imported && sameNameOnFile.length) throw onFile(sameNameOnFile);
  // AN IMPORT DOES NOT BRING BACK A LEASE HE CLOSED AS FALLEN THROUGH: the other system still
  // lists it, and the row came back as a tenant with no word (the read, 10-01). His own "add
  // them again" does. The lease facts the import carries are still kept on the record.
  // (The SAME tenant only: a reference the other system has since given to another tenant in that unit is that tenant's, as it is live.)
  const staysClosed = !!existing && existing.status === "past" && !!existing.fellThroughOn && !!t.source && t.source !== "chat"
    && namedExactly([existing], (x) => x.tenantName, t.tenant).length > 0;
  // EVERY WRITE THROUGH THE TENANCY'S STORE (G3.2): checked, scoped, versioned and logged; a refusal leaves nothing (RefusedWrite).
  const { TENANCY_STORE } = await import("./entities");
  // EVERY FACT OF THE TENANCY THE CALLER GAVE, BY THE CONTRACT'S OWN NAME (rule 1: no hand list of the columns an add or an
  // import writes): words trimmed, none given is no value (rule 2). The two the caller names its own way are mapped once:
  // the tenant (tenantName), the contact (tenantContactId, found above). The days and the rent go in their typed fields alone (0084).
  const T = TENANCY_STORE.contract;
  const trimmed = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));
  const givenOf = (form: Record<string, unknown>) => givenFields(trimmed, Object.keys(form).filter((n) => n !== "propertyId" && n !== "tenantName" && n !== "tenantContactId" && n !== "status"));
  const { RefusedWrite } = await import("../../entities/store");
  const op = t.source === "appfolio" ? "import" : "add";
  const sure = <W extends { ok: boolean; refused?: string }>(w: W): W => { if (!w.ok) throw new RefusedWrite(String(w.refused)); return w; };
  // The row that held the reference lets go of it, so the next roll finds this tenant's row (the reference is bookkeeping, no fact).
  const letGo = async () => { if (refFrom) sure(await TENANCY_STORE.write(businessId, refFrom.id, {}, { domain: true, op, columns: { externalRef: null } })); };
  // Who the roll replaced in the unit while still in place here: said by the caller, never moved out silently.
  const before = refFrom && refFrom.status !== "past" && inPlace(refFrom, today) ? { before: refFrom.tenantName } : {};
  if (existing) {
    // A FUTURE START SAID FOR A TENANT WHO IS IN PLACE BY DATE IS NOT WRITTEN OVER HIS START
    // (Bug 175's reader). A renewal's start ("from January 1, 2027") on a tenant whose lease
    // began in 2024 replaced that start, and by the date he was no longer in place: out of the
    // rent roll, late rent and renewals. His start on record stays; the caller says so. A
    // tenant with no start that can be read takes the date said, as before.
    const saidStart = t.leaseStartOn ?? "";
    const keepStart = !!saidStart && !!existing.leaseStartOn && inPlace(existing, today) && stateOf(saidStart) === "future";
    if (keepStart) t = { ...t, leaseStartOn: undefined };
    // ONLY WHAT WAS PASSED IS WRITTEN. This set every lease field, so a tenant put on file again
    // with nothing but a name ("start Sam Lee's move-in") lost the lease end and the rent he
    // already had, and an imported tenant lost where it came from (found by review, 10-01).
    const kept = Object.fromEntries(Object.entries(trimmed).filter(([k]) => !(keepStart && k === "leaseStartOn")));
    const patch = {
      // Every fact of the tenancy given (the contract's domain form: an import is the door for its source), by its own name.
      ...givenFields(kept, Object.keys(T.domainSchema.shape).filter((n) => n !== "propertyId" && n !== "tenantName" && n !== "tenantContactId" && n !== "status" && n !== "fellThroughOn")),
      status: staysClosed ? "past" as const : stateOf((kept.leaseStartOn as string | undefined) ?? existing.leaseStartOn), ...(contact?.id && (!existing.customerId || (t.contactId != null && existing.customerId !== contact.id)) ? { tenantContactId: contact.id } : {}),
      // Added again after the lease had fallen through (Bug 233): the lease is on, and the mark that it fell through comes off.
      ...(!staysClosed && existing.fellThroughOn ? { fellThroughOn: null } : {}),
    };
    await letGo();
    sure(await TENANCY_STORE.update(businessId, existing.id, patch, { domain: true, op, clear: nullsStated(patch), ...(t.externalRef ? { columns: { externalRef: t.externalRef } } : {}) }));
    if (opts.manage !== false) await setManaged(businessId, propertyId, true);
    // The lease that fell through, back on (Bug 303): what it keeps from before that was not said now, for the reply.
    const cameBack = !staysClosed && existing.status === "past" && !!existing.fellThroughOn
      ? { unit: t.unit?.trim() ? null : existing.unit }
      : null;
    return { id: existing.id, updated: true, ...(contactsOnFile.length && !existing.customerId ? { contactsOnFile } : {}), ...(existing.leaseStartOn ? { startOnFile: true } : {}), ...before, ...(cameBack ? { cameBack } : {}), ...(staysClosed ? { keptClosed: true } : {}), ...(contactsOk || existing.customerId ? {} : { contactNotRead: true }), starts: patch.status === "future", sharing: sharing(existing.id, t.unit?.trim() ? t.unit : existing.unit), ...(sharingWaits(existing.id, t.unit?.trim() ? t.unit : existing.unit) ? { sharingWaits: true } : {}), ...(keepStart ? { startKept: existing.leaseStartOn ?? "", startNotWritten: saidStart } : {}) };
  }
  await letGo();
  // Every fact of the create form given, then the ones the add works out; none given is left out.
  const facts = {
    ...givenOf(T.createShape), propertyId, tenantName: String(trimmed.tenant), ...(contact?.id ? { tenantContactId: contact.id } : {}),
    status: stateOf(t.leaseStartOn), source: /* rule4-ok: this write path is the chat itself, so the source is the chat */ t.source ?? "chat",
  };
  const made = sure(await TENANCY_STORE.create(businessId, facts, { op, columns: { externalRef: t.externalRef ?? null, ...(t.importedFrom ? { importedFromDocumentId: t.importedFrom } : {}) } }));
  const row = { id: made.ok ? made.id : 0 };
  if (opts.manage !== false) await setManaged(businessId, propertyId, true);
  return { id: row.id, updated: false, ...(contactsOnFile.length ? { contactsOnFile } : {}), ...before, ...(contactsOk ? {} : { contactNotRead: true }), starts: made.ok && (made as { after: { facts: Record<string, unknown> } }).after.facts.status === "future", sharing: sharing(row.id, t.unit), ...(sharingWaits(row.id, t.unit) ? { sharingWaits: true } : {}) } as { id: number; updated: boolean; starts: boolean; sharing: string[]; startKept?: string; startNotWritten?: string; before?: string; contactsOnFile?: Array<{ id: number; name: string }> };
}

/* ── a packet ─────────────────────────────────────────────────────────────── */

export type BuildPacketArgs = {
  documents?: string[] | string; name?: string; property?: string; propertyId?: number | string;
  /** The pieces in order, each an upload or a made document by its #id (Improvement 33, group 5). */
  pieces?: Array<{ uploadId?: number | string; documentId?: number | string }>;
  /** "lender" or "investor": the packet built from the portfolio's records (New feature 57). */
  kind?: string; for?: string; ownerContactId?: number | string;
};

export async function pdfBytesOf(item: { kind: "upload"; fileKey: string | null; fileName: string; mimeType?: string | null } | { kind: "document"; slug: string }): Promise<Buffer | null> {
  try {
    if (item.kind === "document") {
      const r = await fetch(absoluteUrl(`/d/${item.slug}.pdf`), { redirect: "follow" });
      // parse-only: HTTP content type
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("pdf")) return null;
      return Buffer.from(await r.arrayBuffer());
    }
    if (!item.fileKey) return null;
    const bytes = await storageGetBytes(item.fileKey);
    // parse-only: file extension and MIME type
    if (/\.pdf$/i.test(item.fileName) || (item.mimeType ?? "").includes("pdf")) return bytes;
    // parse-only: file extension
    if (/\.docx$/i.test(item.fileName)) return await docxToPdf(bytes, item.fileName);
    return null;
  } catch {
    return null;
  }
}

/**
 * One PDF of several: a cover page listing them in order, then each one's pages. A document
 * with no PDF, or one that will not open, is listed on the cover and named as skipped.
 * Shared by fill_document merged_packet and packet (packetWork.ts).
 */
export async function mergePacket(name: string, bizName: string, items: Array<{ title: string; bytes: Buffer | null }>): Promise<{ bytes: Buffer; skipped: string[] }> {
  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const bold = await out.embedFont(StandardFonts.HelveticaBold);
  const cover = out.addPage([612, 792]);
  // parse-only: characters the PDF font cannot draw
  cover.drawText(name.replace(/[^\x20-\x7E]/g, "-"), { x: 60, y: 700, size: 20, font: bold, color: rgb(0.07, 0.07, 0.07) });
  // parse-only: characters the PDF font cannot draw
  cover.drawText(`${bizName}`.replace(/[^\x20-\x7E]/g, "-"), { x: 60, y: 676, size: 11, font, color: rgb(0.4, 0.4, 0.4) });
  let y = 630;
  const skipped: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const c = items[i];
    // parse-only: characters the PDF font cannot draw
    cover.drawText(`${i + 1}. ${c.title}`.replace(/[^\x20-\x7E]/g, "-").slice(0, 90), { x: 60, y, size: 12, font });
    y -= 20;
    if (!c.bytes) { skipped.push(c.title); continue; }
    try {
      const src = await PDFDocument.load(c.bytes, { ignoreEncryption: true });
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((pg) => out.addPage(pg));
    } catch {
      skipped.push(c.title);
    }
  }
  return { bytes: Buffer.from(await out.save()), skipped };
}

export async function execBuildPacket(biz: Biz, args: BuildPacketArgs = {}, _said = ""): Promise<string> {
  // A LENDER OR INVESTOR PACKET is built from the portfolio's records, with a cover and a page a
  // building (New feature 57; portfolioPacket.ts, loaded only when asked for).
  if (args.kind === "lender" || args.kind === "investor") return (await import("./portfolioPacket")).execPortfolioPacket(biz, args, _said);
  // parse-only: a list passed as one string is split at its commas
  const asked = (Array.isArray(args.documents) ? args.documents : String(args.documents ?? "").split(",")).map((s) => String(s).trim()).filter(Boolean);
  const pieces = Array.isArray(args.pieces) ? args.pieces : [];
  if (!asked.length && !pieces.length) return resultText("Nothing was built: no documents were passed.", { made: false, needs: ["documents"] }, [{ job: "fill_document", kind: "merged_packet" }]);
  let property: PropertyRow | null = null;
  if (args.property?.trim() || args.propertyId != null) {
    const found = await propertyForWrite(biz.id, args.propertyId, args.property);
    if (!found.ok) return found.ask;
    property = found.p;
  }
  const uploads = (await getBusinessDocumentRows(biz.id)) as Array<{ id: number; fileName: string; label?: string | null; fileKey: string | null; mimeType: string | null; propertyId?: number | null }>;
  const made = await deliverableHeadlines(biz.id);
  // Who each document was made for: its deal's title and its client search's name, by the ids it carries (night #35).
  const forWhom = new Map<number, string>();
  {
    const all = await getDeliverablesByBusinessId(biz.id);
    const dealTitles = new Map(((await listDeals(biz.id)) as Array<{ id: number; title: string }>).map((d) => [d.id, d.title] as const));
    const { listSearches } = await import("./scoreWork");
    const { nameOfSearch } = await import("./clientSearch");
    const searchNames = new Map((await listSearches(biz.id)).map((x) => [x.id, nameOfSearch(x)] as const));
    for (const d of all) {
      // By the records it carries (its dealId and searchId columns), and the client named on a paper made for no search
      // (its clientName column; a survey's is its cover's name, said through its search).
      const names = [d.dealId != null ? dealTitles.get(d.dealId) : undefined, d.searchId != null ? searchNames.get(d.searchId) : undefined,
        d.kind !== "availability_survey" && d.clientName ? d.clientName : undefined].filter(Boolean);
      if (names.length) forWhom.set(d.id, names.join(" "));
    }
  }
  // parse-only: our own "#n" id form
  const num = (v: unknown) => (v != null && String(v).trim() ? Number(String(v).trim().replace(/^#/, "")) : null);
  // A document he made goes in whether it is finished or still a draft (Bug 353, the test lane
  // 10-04): only "ready" was looked at, so the survey and the letter the documents shelf had just shown
  // him, both drafts, were "nothing on file matches". A packet sends nothing. One that failed is out.
  const usable = (d: { status?: unknown; kind?: unknown }) => String(d.status ?? "") !== "failed" && String(d.kind) !== "listing_report";
  /**
   * THE PIECES CLAUDE NAMES BY ID, in order (Improvement 33, group 5). Without ids, nothing is built: his uploads
   * and the documents he made are listed with their ids, each document with the deal and client it was made for
   * (by the ids it carries). The words of each piece he asked for never choose or narrow them (rule 14, 10-16).
   */
  if (!pieces.length) {
    return [
      `Which pieces go in (${asked.join("; ")})? Nothing is built yet; pass each one's id, in order. On file:`,
      ...uploads.map((u) => `- upload #${u.id} ${u.label ?? u.fileName}`),
      ...made.filter((d) => usable(d)).map((d) => `- document #${d.id} ${d.title}${forWhom.get(d.id) ? ` (for ${forWhom.get(d.id)})` : ""}`),
    ].join("\n");
  }
  const chosen: Array<{ title: string; bytes: Buffer | null }> = [];
  const missing: string[] = [];
  for (const piece of pieces) {
    const u = num(piece?.uploadId) != null ? uploads.find((x) => x.id === num(piece.uploadId)) : undefined;
    // An activity report holds every company's terms on a listing and goes to the landlord or seller only: it is never put in a packet, which has no such guard.
    const d = !u && num(piece?.documentId) != null ? made.find((x) => x.id === num(piece.documentId) && usable(x)) : undefined;
    if (u) chosen.push({ title: u.label ?? u.fileName, bytes: await pdfBytesOf({ kind: "upload", fileKey: u.fileKey, fileName: u.fileName, mimeType: u.mimeType }) });
    else if (d) chosen.push({ title: d.title, bytes: await pdfBytesOf({ kind: "document", slug: d.slug }) });
    else missing.push(piece?.uploadId != null ? `upload #${piece.uploadId}` : `document #${piece?.documentId}`);
  }
  if (!chosen.length) return `None of those is on file: ${missing.join(", ")}. Nothing was built.`;

  const name = (args.name ?? "").trim() || `Packet${property ? `: ${property.address}` : ""}`;
  const { bytes, skipped } = await mergePacket(name, biz.name, chosen);
  const { key } = await storagePut(`packets/${biz.id}/${Date.now()}.pdf`, bytes, "application/pdf", { bucket: ENV.supabaseDocsBucket });
  if (!key) return "I could not store the packet just now; nothing was sent.";
  const slug = documentSlug("packet", name);
  await fileDocument({
    businessId: biz.id, kind: "packet", title: name, status: "ready", slug, propertyId: property?.id ?? null,
    // parse-only: safe file name
    fileKey: key, fileName: `${name.replace(/[^\w.-]+/g, "-")}.pdf`,
    // His alone until his approved email to it goes or he shares its link (the desk, 10-15; docWork.letterHeldUntilSent).
    heldUntilShared: true,
  }, { paper: { contents: chosen.map((c) => c.title) } });
  const url = absoluteUrl(`/d/${slug}.pdf`);
  const card: ListCard = {
    kind: "list",
    title: name,
    subtitle: `${chosen.length - skipped.length} document${chosen.length - skipped.length === 1 ? "" : "s"} in one PDF`,
    // parse-only: exact title in our own list of skipped pieces
    rows: chosen.map((c, i) => ({ name: `${i + 1}. ${c.title}`, right: skipped.includes(c.title) ? "listed, not merged" : "in the PDF", tone: skipped.includes(c.title) ? "gap" as const : undefined })),
    total: chosen.length,
    links: [{ label: "Open the packet", url, primary: true, icon: "file" }],
    note: [
      skipped.length ? `${skipped.join(", ")} could not be turned into PDF pages (not a PDF or Word file), so ${skipped.length === 1 ? "it is" : "they are"} named on the cover only.` : "",
      missing.length ? `Not found: ${missing.join(", ")}.` : "",
      "Nothing has been sent.",
    ].filter(Boolean).join(" "),
    agent: agentTypeFor("availability_report"),
  };
  const lines = [
    `**${name}** is ready: ${chosen.length - skipped.length} of ${chosen.length} documents merged into one PDF. ${ONLY_YOU_PACKET}`,
    // parse-only: exact title in our own list of skipped pieces
    ...chosen.map((c, i) => `${i + 1}. ${c.title}${skipped.includes(c.title) ? " (named on the cover, not merged)" : ""}`),
    "",
    card.note!,
    "",
    resultLine({ made: true, sent: false }),
  ];
  return replyWithCard(card, lines) ?? [...lines, `Open it: ${url}`].join("\n");
}

/* ── AppFolio, from its own export ────────────────────────────────────────── */

export type RentRollRow = { property: string; unit?: string; tenant: string; rent?: string; leaseFrom?: string; leaseTo?: string; status?: string };

/**
 * A DATE CELL OF THE EXPORT, AS A DAY (g5-rent): AppFolio writes its lease dates in one fixed shape, MM/DD/YYYY (an export
 * saved again may hold YYYY-MM-DD). Only those two shapes are read, the day checked real; any other cell is kept as
 * written and gives no day (parse-only: the export's own cell format, never words). Pure.
 */
export function exportCellDay(cell: string | undefined): string | undefined {
  const v = (cell ?? "").trim();
  const us = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  return isoDay(us ? `${us[3]}-${us[1]}-${us[2]}` : v) ?? undefined;
}

/**
 * AppFolio's own unit statuses, exactly as its rent roll writes them, and what each is (the realtor's
 * run, 10-06: "Notice-Unrented" was not read as notice given). Data: a fixed map of the system's own
 * codes, never word reading. A value not in it is kept as written and changes nothing.
 */
export const APPFOLIO_UNIT_STATUS: Readonly<Record<string, "current" | "notice" | "vacant" | "evict">> = {
  "Current": "current",
  "Notice-Unrented": "notice",
  "Notice-Rented": "notice",
  "Vacant-Unrented": "vacant",
  "Vacant-Rented": "vacant",
  "Evict": "evict",
};
/** What an AppFolio status cell is, by the map; null when it is not one of AppFolio's own. Pure. */
export function appfolioStatusOf(cell: string | undefined): (typeof APPFOLIO_UNIT_STATUS)[string] | null {
  const v = (cell ?? "").trim();
  return Object.prototype.hasOwnProperty.call(APPFOLIO_UNIT_STATUS, v) ? APPFOLIO_UNIT_STATUS[v] : null;
}

/** What each column of a rent roll can be. Claude names the export's own heading for each. */
export const ROLL_FIELDS = ["property", "unit", "tenant", "rent", "leaseFrom", "leaseTo", "status"] as const;
export type RollField = typeof ROLL_FIELDS[number];
/**
 * Claude's reading of a rent roll (the owner, 10-05): the export's own heading for each field, the
 * rows that are not tenants (totals, subtotals: skipRows) and the rows that are vacant units
 * (vacantRows), each by its row number in the file, 1 being the file's first line (in a workbook,
 * each sheet's first row). Nothing in the file's words decides which row is which.
 */
export type RollMap = {
  columns: Partial<Record<RollField, string>>; skipRows: number[]; vacantRows: number[];
  /** Rows that name the building for the rows under them, by row number (Claude's reading). */
  groupRows: number[];
  /** Each building as Claude read it: the cell or group row exactly as written, and its parts. */
  /** `propertyId`: his answer when the import was not sure of a building: the number of the building on file it is. */
  buildings: Array<{ as: string; name?: string; address: string; city?: string; zip?: string; kind?: string; propertyId?: string }>;
};

// parse-only: case and punctuation folded to match a heading Claude passed to the export's own heading
const normHeading = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Row numbers as Claude passed them, forgiving: [4, "7", "row 9"] are 4, 7 and 9. Pure. */
function rowNumbers(v: unknown): number[] {
  const list = Array.isArray(v) ? v : v == null || v === "" ? [] : [v];
  // parse-only: digits of ids in a list
  return list.map((x) => Number(String(x).replace(/[^0-9]/g, ""))).filter((n) => Number.isInteger(n) && n > 0);
}

/** Claude's map as passed to import_appfolio, forgiving: extra keys ignored, empty headings dropped. Pure. */
export function rollMapOf(args: Record<string, unknown>): RollMap {
  const o = (args.columns && typeof args.columns === "object" && !Array.isArray(args.columns) ? args.columns : {}) as Record<string, unknown>;
  const columns: Partial<Record<RollField, string>> = {};
  for (const f of ROLL_FIELDS) if (typeof o[f] === "string" && String(o[f]).trim()) columns[f] = String(o[f]).trim();
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const buildings = (Array.isArray(args.buildings) ? args.buildings : [])
    .filter((b): b is Record<string, unknown> => !!b && typeof b === "object")
    .map((b) => ({ as: str(b.as) ?? "", name: str(b.name), address: str(b.address) ?? "", city: str(b.city), zip: str(b.zip), kind: str(b.kind),
      ...(passed(b.propertyId) ? { propertyId: String(b.propertyId).trim() } : {}) }))
    .filter((b) => b.as && b.address);
  return { columns, skipRows: rowNumbers(args.skipRows), vacantRows: rowNumbers(args.vacantRows), groupRows: rowNumbers(args.groupRows), buildings };
}

/**
 * Reads a rent roll or tenant directory export by Claude's map. The heading row is the first row
 * holding every heading Claude named; each column is the one under the heading named for it. A row
 * Claude named in groupRows names the building for the rows under it, as written.
 * A row Claude named in skipRows is left out; one in vacantRows, or with no tenant in it, is a vacant
 * unit. Null when no row holds the headings named. Pure.
 */
export function parseAppfolioExport(text: string, map: RollMap): { rows: RentRollRow[]; vacant: number; vacantUnits: Array<{ property: string; unit?: string }> } | null {
  // Each line with its row number: 1 is the file's first line, and in a workbook each sheet's first row.
  // A workbook keeps its blank rows as empty lines (documents.ts), so these are the sheet's own row numbers (B12, 10-06).
  const numbered: Array<{ no: number; line: string }> = [];
  let no = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("# Sheet:")) { no = 0; continue; }
    no += 1;
    if (line.trim()) numbered.push({ no, line });
  }
  const named = ROLL_FIELDS.filter((f) => map.columns[f]);
  if (!map.columns.unit || !map.columns.tenant) return null;
  // parse-only: a tab separator in a pasted table
  const tabbed = (l: string) => l.includes("\t");
  const headerAt = numbered.findIndex(({ line }) => {
    const hs = splitRow(line, tabbed(line) ? "\t" : ",").map(normHeading);
    // parse-only: headings Claude passed, matched to the export's own headings
    return named.every((f) => hs.includes(normHeading(map.columns[f]!)));
  });
  if (headerAt === -1) return null;
  const tab = tabbed(numbered[headerAt].line);
  const head = splitRow(numbered[headerAt].line, tab ? "\t" : ",").map(normHeading);
  const col = (f: RollField) => (map.columns[f] ? head.indexOf(normHeading(map.columns[f]!)) : -1);
  const cProp = col("property"), cUnit = col("unit"), cTen = col("tenant"), cRent = col("rent"),
    cFrom = col("leaseFrom"), cTo = col("leaseTo"), cStatus = col("status");
  const skip = new Set(map.skipRows), vacantNo = new Set(map.vacantRows), groupNo = new Set(map.groupRows);
  const rows: RentRollRow[] = [];
  let group = "";
  let vacant = 0;
  // Each vacant unit, kept (B12, 10-06: they were skipped, so occupancy could never be read).
  const vacantUnits: Array<{ property: string; unit?: string }> = [];
  for (const { no: rowNo, line } of numbered.slice(headerAt + 1)) {
    if (skip.has(rowNo)) continue;
    const c = splitRow(line, tab ? "\t" : ",");
    const nonEmpty = c.filter(Boolean);
    // A group row Claude named ("-> Harlan Plaza - 1400 Harlan St, Oakland, CA 94612") names the building for the rows under it.
    if (groupNo.has(rowNo)) { group = nonEmpty.join(" ").trim(); continue; }
    const property = (cProp >= 0 && c[cProp]) ? c[cProp] : group;
    const tenant = c[cTen] ?? "";
    if (!property || !(c[cUnit] || tenant)) continue;
    if (!tenant || vacantNo.has(rowNo)) { vacant += 1; vacantUnits.push({ property, ...(c[cUnit] ? { unit: c[cUnit] } : {}) }); continue; }
    rows.push({
      property, unit: c[cUnit] || undefined, tenant,
      rent: cRent >= 0 ? c[cRent] || undefined : undefined,
      leaseFrom: cFrom >= 0 ? c[cFrom] || undefined : undefined,
      leaseTo: cTo >= 0 ? c[cTo] || undefined : undefined,
      status: cStatus >= 0 ? c[cStatus] || undefined : undefined,
    });
  }
  return { rows, vacant, vacantUnits };
}

/**
 * A building's parts as Claude read them, matched to the property cell or group row exactly as
 * written; one Claude did not pass is kept as written, whole (the audit, 10-05: no pattern splits it). Pure.
 */
export function buildingOf(raw: string, buildings: RollMap["buildings"]): { name?: string; address: string; city?: string; postalCode?: string; propertyType?: Kind; propertyId?: string; kindNotKept?: string } {
  // parse-only: a building cell Claude read, matched to the same cell as written
  const same = (a: string) => a.replace(/\s+/g, " ").trim().toLowerCase();
  const b = buildings.find((x) => same(x.as) === same(raw));
  // The kind Claude passed, when it is one of the kinds the building contract keeps (propertyKinds.ts reads a kind's own
  // name or a stored spelling of one; no word of his is read). Any other is not kept and is said in the import's result.
  const kind = b?.kind ? kindOf(b.kind).kind : null;
  return b ? { name: b.name, address: b.address, city: b.city, postalCode: b.zip, ...(kind ? { propertyType: kind } : {}), ...(b.kind && !kind ? { kindNotKept: String(b.kind) } : {}), ...(b.propertyId ? { propertyId: b.propertyId } : {}) } : { address: raw.trim() };
}

/**
 * WHAT ONE FILE'S IMPORT MADE, READ FROM THE RECORDS THEMSELVES (G3.14b, 10-17): each building and tenancy an import makes
 * keeps that upload's id in its own column (importedFromDocumentId), so the same file imported again finds what it made
 * by id, not from a JSON record on a task row. A building taken off since, or a tenancy already past, is not its any more.
 */
async function madeByImportOf(businessId: number, fileId: number): Promise<{ properties: number[]; tenancies: number[] }> {
  const { PROPERTY_STORE } = await import("./entities");
  const { tenancyRows } = await import("./tenancyStore");
  // Through the stores' typed views: a building taken off is in no read of its store; a past tenancy is not asked for.
  const [ps, ts] = await Promise.all([PROPERTY_STORE.find(businessId, {}), tenancyRows(businessId, { status: ["current", "future"] })]);
  if (!Array.isArray(ps)) throw new Error(ps.refused);
  return {
    properties: ps.filter((p) => p.bookkeeping.importedFromDocumentId === fileId).map((p) => p.id),
    tenancies: ts.filter((t) => t.importedFromDocumentId === fileId).map((t) => t.id),
  };
}

/** The notice an AppFolio status stands for, on the tenancy's facts. Nothing is written when nothing changes. */
async function noticeFromStatus(businessId: number, tenancyId: number, status: ReturnType<typeof appfolioStatusOf>): Promise<void> {
  if (status !== "notice" && status !== "current") return;
  const { TENANCY_STORE } = await import("./entities");
  const on = await TENANCY_STORE.get(businessId, tenancyId);
  if (!on) return;
  const t = on.facts as { noticeGiven: boolean | null; noticeFrom: string | null; moveOutTurnTaskId: number | null };
  let set: Record<string, unknown> | null = null;
  if (status === "notice" && !t.noticeGiven) set = { noticeGiven: true, noticeFrom: "appfolio" };
  // The AppFolio notice taken back: marked as no notice; the turn, when one was opened for it, keeps it.
  if (status === "current" && t.noticeGiven && t.noticeFrom === "appfolio" && t.moveOutTurnTaskId == null) set = { noticeGiven: false, noticeFrom: null, noticeOn: null, moveOutOn: null };
  if (!set) return;
  const w = await TENANCY_STORE.write(businessId, tenancyId, set, { domain: true, op: "import", clear: nullsStated(set) });
  if (!w.ok) throw new Error(w.refused);
}

export async function execImportAppfolio(biz: Biz, args: Record<string, unknown> = {}): Promise<string> {
  // The export is the one Claude names by its #id; which column is which, and which rows are totals or vacant, is Claude's reading of it.
  const docs = await getBusinessDocumentStarts(biz.id, 1);
  const fileId = Number(String(args.fileId ?? "").replace(/^\D+/, "")); // parse-only: our own "#12" / "file 12" id form
  // By its id only: the words of a file name never choose the export (rule 14, 10-16).
  const pool = Number.isInteger(fileId) && fileId > 0 ? docs.filter((d) => d.id === fileId) : [];
  if (pool.length !== 1) {
    const shown = docs;
    return [`Which file is the rent roll? Pass its fileId.${fileId > 0 ? ` There is no upload #${fileId}.` : ""} Nothing was imported. On file:`, ...shown.map((d) => `- #${d.id} ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ d.fileName ?? "a file"}`)].join("\n");
  }
  const d = pool[0];
  const map = rollMapOf(args);
  const whole = (await getBusinessDocumentOf(biz.id, d.id))?.extractedText ?? "";
  if (!map.columns.unit || !map.columns.tenant) {
    return `Which headings in ${/* rule4-ok: the words said in place of a name not on file, never stored as a value */ d.fileName ?? "the export"} hold the unit and the tenant? Read it and call import_appfolio again with columns naming the export's own heading for each (unit, tenant, and property, rent, leaseFrom, leaseTo, status where it has them). Nothing was imported.`;
  }
  const parsed = parseAppfolioExport(whole, map);
  const file = { id: d.id, fileName: /* rule4-ok: the words said in place of a name not on file, never stored as a value */ d.fileName ?? "the export" };
  if (!parsed || !parsed.rows.length) {
    const named = ROLL_FIELDS.filter((f) => map.columns[f]).map((f) => `"${map.columns[f]}"`).join(", ");
    return parsed
      ? `No tenant row could be read from ${file.fileName} under the headings named. Nothing was imported.`
      : `No row of ${file.fileName} holds every heading named (${named}). Check the headings as the export writes them. Nothing was imported.`;
  }
  // What is on file before this import, to tell what it made from what it found (B12, 10-06).
  const db = await getDb();
  // A failed read of the buildings is said, and nothing is imported: read as "none on file", every building of the
  // roll would be taken for new and the check below could not be made.
  type OnFile = { id: number; address: string; city: string | null; name: string | null; postalCode: string | null; propertyType: string | null; unitCount: number | null; managed: boolean };
  const onFileNow = async (): Promise<OnFile[]> => (await listProperties(biz.id)).map((p) => ({ id: p.id, address: p.address, city: p.city ?? null, name: p.name ?? null, postalCode: p.postalCode ?? null, propertyType: p.propertyType ?? null, unitCount: p.unitCount ?? null, managed: (p as { managed?: boolean | null }).managed === true }));
  let before: OnFile[];
  try { before = await onFileNow(); } catch { return `Your buildings could not be read just now, so ${file.fileName} could not be checked against them. Nothing was imported.`; }
  const beforeById = new Map(before.map((p) => [p.id, p]));
  const propsBefore = new Set(before.map((p) => p.id));
  // A BUILDING OF THE ROLL THAT LANDS ONLY ON A BUILDING WRITTEN WITH A DIFFERENT KIND OF STREET IS NOT WRITTEN (the
  // owner's number one; the desk, 10-10, his to reverse): "12 Marsh Avenue" on the roll went onto 12 Marsh Street's
  // record, its name, town, zip and kind written over and the roll's tenants added to it, and the summary named it
  // as the roll writes it. No tenant of it is written and the building on file is not touched; it is named in the
  // summary with what is on file, and his answer is carried on its entry (propertyId).
  const notSure = new Map<string, { address: string; onFile: Array<{ id: number; address: string; city: string | null }>; tenants: number; vacant: number; noSuch?: string }>();
  // What an earlier import of this same file made, by the upload's id on each record (G3.14b). Unread, nothing is imported:
  // read as "none", nothing it made could ever be taken off again.
  let earlier: { properties: number[]; tenancies: number[] };
  try { earlier = await madeByImportOf(biz.id, file.id); } catch (e) { notWrittenNow(biz.id, "what an earlier import of this file made")(e); return `What an earlier import of ${file.fileName} put on file could not be read just now, so it could not be checked against it. Nothing was imported.`; }
  /** Values of the roll that are no typed value (a rent that is no amount, a day that is no date, a status that is not
   *  AppFolio's own): not written, and listed for him by tenant (G3.14b; rule 14: never kept as text). */
  const notTyped: string[] = [];
  const tenanciesWritten = new Set<number>();
  const byBuilding = new Map<string, { id: number; address: string; count: number; units: Set<string>; vacant: string[] }>();
  const keyOf = (raw: string) => buildingOf(raw, map.buildings).address.toLowerCase();
  /** A kind the roll gives a building that is none the building contract keeps: not kept, and said. */
  const kindsNotKept: Array<{ address: string; kind: string }> = [];
  /** A fact the roll gives a building on file that differs from what it keeps: not written over, and said. */
  const notOver: import("../../entities/store").NotWrittenOver[] = [];
  /** The buildings on the roll whose own write failed, with how many tenants the roll has on each. */
  const buildingFailed = new Map<string, { address: string; tenants: number }>();
  /** The building of a property cell or group row, made or found once per import. */
  const buildingFor = async (raw: string) => {
    const where = buildingOf(raw, map.buildings);
    const key = where.address.toLowerCase();
    if (notSure.has(key) || buildingFailed.has(key)) return null;
    let b = byBuilding.get(key);
    if (!b && where.propertyId) {
      // His answer: it is that building on file. Its tenants go on it; nothing of the building itself is written over.
      const p = beforeById.get(idOf(where.propertyId) ?? 0);
      if (!p) { notSure.set(key, { address: where.address, onFile: [], tenants: 0, vacant: 0, noSuch: where.propertyId.replace("#", "").trim() }); return null; }
      b = { id: p.id, address: where.address, count: 0, units: new Set<string>(), vacant: [] };
      byBuilding.set(key, b);
    }
    if (!b) {
      const differ = landsOnlyWhereItDisagrees(before, where.address, where.city);
      if (differ.length) { notSure.set(key, { address: where.address, onFile: differ, tenants: 0, vacant: 0 }); return null; }
      // THROUGH THE BUILDING'S STORE (retire-legacy, 10-17): found by its address and town or made, checked against its
      // contract and logged. A fact the roll gives that differs from one on file is not written over; it is said below.
      if (where.kindNotKept) kindsNotKept.push({ address: where.address, kind: where.kindNotKept });
      const facts = Object.fromEntries(Object.entries({ address: where.address, name: where.name, city: where.city, postalCode: where.postalCode, propertyType: where.propertyType })
        .filter(([, v]) => v !== undefined && v !== null && !(typeof v === "string" && !v.trim())));
      const { PROPERTY_STORE } = await import("./entities");
      const { collectNotWrittenOver } = await import("../../entities/store");
      const put = await collectNotWrittenOver(() => PROPERTY_STORE.upsert(biz.id, facts, { said: `import of ${file.fileName}`, columns: { externalRef: `appfolio:${raw}`.slice(0, 120) } }))
        .catch((e: unknown) => { notWrittenNow(biz.id, "a building on the roll")(e); return null; });
      notOver.push(...(put?.notWrittenOver ?? []));
      if (put && !put.out.ok) notWrittenNow(biz.id, "a building on the roll")(new Error(put.out.refused));
      // A building this import MADE keeps the upload's id (G3.14b), so the same file imported again knows it as its own; one
      // found on file is not marked (what was on file before an import is never taken off by it).
      if (put?.out.ok && put.out.created) {
        const own = await PROPERTY_STORE.update(biz.id, put.out.id, {}, { columns: { importedFromDocumentId: file.id }, op: "import", said: `import of ${file.fileName}` });
        if (!own.ok) throw new Error(own.refused);
      }
      const p = put?.out.ok ? { id: put.out.id } : null;
      // The building's own write failed: it and its tenants are named as not written (below), never skipped in silence.
      if (!p) { buildingFailed.set(key, { address: where.address, tenants: 0 }); return null; }
      b = { id: (p as { id: number }).id, address: where.address, count: 0, units: new Set<string>(), vacant: [] };
      byBuilding.set(key, b);
    }
    return b;
  };
  let added = 0, updated = 0;
  // A lease on the roll that he closed here as fallen through stays closed (Bug 233): it is not counted as a tenant, and it is said.
  const keptClosed: string[] = [];
  // A new tenant on the roll in a unit where another is still in place here (Bug 303): both stay on file, and it is said.
  const replaced: Array<{ tenant: string; before: string; where: string }> = [];
  // A TENANT WHOSE WRITE FAILED IS NAMED, AND AN IMPORT THAT DID NOT LAND WHOLE TAKES NOTHING OFF (the desk, 10-10;
  // his rule of 10-08: new rows replace old only once landed whole). The failure was swallowed, so the tenant was
  // "not written again", and the take-off below then DELETED them, with everything kept on their row, as if the
  // roll no longer had them.
  const notWritten: string[] = [];
  // Written, but with his contacts unreadable: linked to nobody (the desk, 10-10). Said, never passed as fine.
  const notLinked: string[] = [];
  // Tenants of the roll whose name a contact of his also has: never linked for the name (G3.14d), listed with the ids for his word.
  const contactNamed: Array<{ tenant: string; tenancyId: number; onFile: Array<{ id: number; name: string }> }> = [];
  // Written in part (a notice, a unit count, the record of this import): each said, never passed as whole.
  const partly: string[] = [];
  // EACH ROW OF THE ROLL IS ONE CHANGE (G3.2): its building (when the row is the first to name it), its tenancy and its notice
  // status in one transaction under one key, all or nothing; a row that fails anywhere leaves nothing of itself, and is
  // named with the database's own reason. A building made by a row that did not land is not kept for the rows after it.
  const { changeKeyFor, inChangeSet } = await import("../../entities/store");
  for (const r of parsed.rows) {
    const key = keyOf(r.property);
    const typed = { startOn: exportCellDay(r.leaseFrom), endOn: exportCellDay(r.leaseTo), rent: r.rent ? numberArg(r.rent) : null };
    const untyped = [
      r.rent && typed.rent == null ? `rent "${r.rent}"` : "", r.leaseFrom && !typed.startOn ? `lease start "${r.leaseFrom}"` : "",
      r.leaseTo && !typed.endOn ? `lease end "${r.leaseTo}"` : "", r.status && appfolioStatusOf(r.status) == null ? `status "${r.status}"` : "",
    ].filter(Boolean);
    const known = byBuilding.has(key);
    let landed: { b: NonNullable<Awaited<ReturnType<typeof buildingFor>>>; res: Awaited<ReturnType<typeof addTenancy>> } | null = null;
    let why = "";
    try {
      landed = await inChangeSet(biz.id, changeKeyFor(null), async () => {
        const b = await buildingFor(r.property);
        if (!b) return null;
        const res = await addTenancy(biz.id, b.id, {
          // Only a cell that types is written (G3.14b), as its typed value alone (0084); one that does not is listed below.
          tenant: r.tenant, unit: r.unit, source: "appfolio",
          // The typed values from the export's own cell formats (g5-rent): a number cell for the rent, MM/DD/YYYY for the days.
          leaseStartOn: typed.startOn, leaseEndOn: typed.endOn, ...(typed.rent != null ? { rentMonthly: typed.rent } : {}),
          // rule4-ok: an import's identity key, spelled as every stored one was; changing it would make stored tenancies new (rule 18)
          externalRef: `appfolio:${b.id}:${(r.unit ?? r.tenant).toLowerCase()}`, importedFrom: file.id,
        });
        // AppFolio's unit status (APPFOLIO_UNIT_STATUS): a Notice-* unit is a tenant who gave notice, stored as notice given;
        // a later import saying Current takes off only a notice this import put there. Not on a lease kept closed.
        if (!(res as { keptClosed?: boolean }).keptClosed) await noticeFromStatus(biz.id, res.id, appfolioStatusOf(r.status));
        return { b, res };
      });
    } catch (e: unknown) {
      // The database's own reason, never the statement it refused (rule 9).
      why = (await import("./typedArgs")).failedWords(e).split("\n")[0];
      console.error(`[import_appfolio] biz=${biz.id}: a row of the roll could not be written: ${why}`);
      // A building this row made went with it: the next row that names it makes it again.
      if (!known) byBuilding.delete(key);
    }
    if (!landed) {
      const unsure = notSure.get(key); if (unsure) { unsure.tenants += 1; continue; }
      const failed = buildingFailed.get(key); if (failed && !why) { failed.tenants += 1; continue; }
      notWritten.push(`${r.tenant}${r.unit ? `, ${sayUnit(r.unit)}` : ""} at ${byBuilding.get(key)?.address ?? r.property}${why ? ` (${why.slice(0, 160)})` : ""}`);
      continue;
    }
    const { b, res } = landed;
    if (untyped.length) notTyped.push(`${r.tenant}${r.unit ? `, ${sayUnit(r.unit)}` : ""}: ${untyped.join(", ")}`);
    b.units.add(unitKey(r.unit) || `tenant:${r.tenant.toLowerCase()}`);
    if ((res as { contactNotRead?: boolean }).contactNotRead) notLinked.push(r.tenant);
    if (res.contactsOnFile?.length) contactNamed.push({ tenant: r.tenant, tenancyId: res.id, onFile: res.contactsOnFile });
    tenanciesWritten.add(res.id);
    if ((res as { keptClosed?: boolean }).keptClosed) { keptClosed.push(`${r.tenant}${r.unit ? `, ${r.unit}` : ""}, at ${b.address}`); continue; }
    const before = (res as { before?: string }).before;
    if (before) replaced.push({ tenant: r.tenant, before, where: `${r.unit ? `${sayUnit(r.unit)} at ` : ""}${b.address}` });
    b.count += 1; if (res.updated) updated += 1; else added += 1;
  }
  // THE VACANT UNITS ARE KEPT (B12, 10-06): each building's unit count is the units on the roll, let and vacant,
  // so occupancy reads from the book. A building with only vacant units on the roll is on file too.
  for (const v of parsed.vacantUnits) {
    const b = await buildingFor(v.property);
    if (!b) { const unsure = notSure.get(keyOf(v.property)); if (unsure) unsure.vacant += 1; continue; }
    if (unitKey(v.unit)) b.units.add(unitKey(v.unit));
    b.vacant.push(v.unit ? sayUnit(v.unit) : "a unit with no number");
  }
  {
    const { PROPERTY_STORE } = await import("./entities");
    for (const b of Array.from(byBuilding.values())) {
      // EVERY BUILDING ON THE ROLL IS ONE HE MANAGES, as the import's finish says (D14, the owner's yes 10-21: 88 Kestrel Way, on a roll
      // with no unit counted, stayed unmanaged while the finish said it was under Property Management); its unit count when known.
      await PROPERTY_STORE.update(biz.id, b.id, b.units.size ? { unitCount: b.units.size } : {}, { columns: { managed: true }, op: "import", said: `import of ${file.fileName}` }).then((w) => { if (!w.ok) throw new Error(w.refused); }).catch((e: unknown) => { notWrittenNow(biz.id, "a building's unit count")(e); partly.push(b.units.size ? `the unit count of ${b.address}, and that you manage it` : `that you manage ${b.address}`); });
    }
  }
  // THE SAME FILE IMPORTED AGAIN REPLACES ITS EARLIER IMPORT (B12, 10-06: a first import read with the
  // wrong rows left a junk building and tenant on file, and renewals listed a building twice). What the
  // earlier import of this file made and this one did not write again is taken off: its tenants, and its
  // buildings when nothing else is on them. What was on file before either import is never touched.
  const touched = new Set(Array.from(byBuilding.values()).map((b) => b.id));
  const gone = { tenants: [] as string[], buildings: [] as string[] };
  // Whole: every row of the roll was written: no tenant's write failed, no building's write failed, and no building
  // was left for him to say which it is (its tenants were not written either). Only then is anything taken off.
  const landedWhole = notWritten.length === 0 && buildingFailed.size === 0 && notSure.size === 0;
  if (db && landedWhole) {
    for (const id of earlier.tenancies.filter((x) => !tenanciesWritten.has(x))) {
      const t = await (await import("./tenancyStore")).tenancyById(biz.id, id);
      if (!t || t.source !== "appfolio") continue;
      // NEVER WIPED (his rule 5; G8, 10-17): taken off by marking it past, its row and all kept on it stay. Said as taken
      // off only when the mark landed.
      const { TENANCY_STORE } = await import("./entities");
      const off = await TENANCY_STORE.write(biz.id, id, { status: "past" }, { domain: true, op: "import", said: `import of ${file.fileName}` })
        .then((w) => { if (!w.ok) throw new Error(w.refused); return true; })
        .catch((e: unknown) => notWrittenNow(biz.id, "taking off a tenant the roll no longer has")(e) ?? false);
      if (off) gone.tenants.push(t.tenantName);
      else partly.push(`taking off ${t.tenantName}, whom the roll no longer has`);
    }
    for (const id of earlier.properties.filter((x) => !touched.has(x))) {
      const [left, onDeal, p] = await Promise.all([
        // A read that fails keeps the building: it fails closed, as something on it (logged).
        // Only a tenancy still on (not past) keeps it: one marked past is history, kept on its row whichever building is taken
        // off (since tenants are marked past, never deleted, a past one kept every building the roll had dropped on file).
        tenanciesOf(biz.id, id).then((ts) => ts.filter((t) => t.status !== "past")).catch((e: unknown) => { notWrittenNow(biz.id, "whether a building still has tenants")(e); return [{ id: 0 }]; }),
        db.select({ id: dealsTable.id }).from(dealsTable).where(and(eq(dealsTable.businessId, biz.id), eq(dealsTable.propertyId, id))).limit(1).catch((e: unknown) => { notWrittenNow(biz.id, "whether a building has a deal")(e); return [{ id: 0 }]; }),
        import("./entities").then((m) => m.PROPERTY_STORE.get(biz.id, id)),
      ]);
      if (left.length || onDeal.length || !p) continue;
      // NEVER WIPED (rule 5; G3.14b): taken off through the building's store, MARKED with the moment (removedAt) and its line
      // on the record of changes; the row and everything on it stay, and undo puts it back.
      const { PROPERTY_STORE } = await import("./entities");
      const off = await PROPERTY_STORE.remove(biz.id, id, { op: "import", said: `import of ${file.fileName}` })
        .then((w) => { if (!w.ok) throw new Error(w.refused); return true; })
        .catch((e: unknown) => notWrittenNow(biz.id, "taking off a building the roll no longer has")(e) ?? false);
      if (off) gone.buildings.push(p.label);
      else partly.push(`taking off ${p.label}, which the roll no longer has`);
    }
  }
  const imported = earlier.properties.length + earlier.tenancies.length > 0;
  const replacedLine2 = gone.tenants.length || gone.buildings.length
    ? `${file.fileName} was imported before: what that import put on file and this one did not is taken off (${[gone.tenants.length ? `${gone.tenants.length === 1 ? "tenant" : "tenants"} ${gone.tenants.join(", ")}` : "", gone.buildings.length ? `${gone.buildings.length === 1 ? "building" : "buildings"} ${gone.buildings.join("; ")}` : ""].filter(Boolean).join("; ")}).`
    : "";
  const buildings = Array.from(byBuilding.values());
  // THE VACANT UNITS COUNTED ARE THE ONES WRITTEN (the test lane's run, 10-10): the head line counted every vacant unit
  // on the roll, a building that was not imported included.
  const keptVacant = buildings.reduce((n, b) => n + b.vacant.length, 0);
  const card: ListCard = {
    kind: "list",
    title: `Imported from ${file.fileName}`,
    subtitle: `${buildings.length} building${buildings.length === 1 ? "" : "s"} · ${added} tenant${added === 1 ? "" : "s"} added · ${updated} updated${keptVacant ? ` · ${keptVacant} vacant unit${keptVacant === 1 ? "" : "s"}` : ""}`,
    rows: buildings.map((b) => ({ name: b.address, right: `${b.count} tenant${b.count === 1 ? "" : "s"}${b.vacant.length ? `, ${b.vacant.length} vacant` : ""}` })),
    total: buildings.length,
    rightLabel: "tenants",
    links: [{ label: "Property Management", link: "/app/management", primary: true, icon: "open" }],
    note: "A newer export of the same report updates these tenants instead of adding them again.",
    agent: agentTypeFor("deal_opened"),
  };
  // A lease left closed is said with its building, on the card too (Bug 303).
  const closedLine = keptClosed.length ? `${keptClosed.length === 1 ? "One lease on the roll was" : `${keptClosed.length} leases on the roll were`} closed here as fallen through and left closed, not counted above: ${keptClosed.join("; ")}. If one is on again, add them as a tenant again.` : "";
  const replacedLine = replaced.length ? `On the roll in a unit where another tenant is still in place here, so both are on file now: ${replaced.map((x) => `${x.tenant} in ${x.where}, where ${x.before} is`).join("; ")}.` : "";
  const replacedNote = replaced.length ? resultLine({ replaced: replaced.map((r) => ({ tenant: r.tenant, before: r.before })), onHisWord: true }, [{ job: "change_a_record", kind: "tenancy", args: { op: "give_notice" } }]) : "";
  if (closedLine) card.note = `${closedLine} ${card.note}`;
  if (replacedLine) card.note = `${replacedLine} ${card.note}`;
  // WHERE EACH BUILDING OF THE ROLL WENT IS SAID (the desk, 10-10: the summary named every building as the roll writes
  // it, so he never read that its tenants went onto a building already on file). One that was on file before this
  // import says so, by that building's own address when the roll writes it another way, and says what of the
  // building this import wrote over. Facts from the rows as they were and as they are now; nothing more.
  // Unread is said in each building's line ("could not be read back just now").
  const after = await onFileNow().catch(notWrittenNow(biz.id, "the buildings after the import"));
  const wentOnto = (b: { id: number; address: string }): string => {
    const was = beforeById.get(b.id);
    if (!was) return "";
    // resolver-ok: an address tied record to record (a listing, a building, a reading), not his words; the listing area's item 2.L (1aj), desk 1cf
    const sameWriting = was.address.trim().toLowerCase() === b.address.trim().toLowerCase();
    const now = after?.find((p) => p.id === b.id);
    const shown = (v: string | number | null) => (v == null || v === "" ? "none" : String(v));
    const changed = now ? ([["name", was.name, now.name], ["town", was.city, now.city], ["zip", was.postalCode, now.postalCode], ["kind", was.propertyType, now.propertyType], ["unit count", was.unitCount, now.unitCount]] as const)
      .filter(([, a, z]) => shown(a) !== shown(z)).map(([what, a, z]) => `${what} ${shown(z)} (was ${shown(a)})`) : [];
    // EVERYTHING THE IMPORT WROTE ON THE BUILDING IS SAID (the test lane's run, 10-10): it marks a building as one he
    // manages, and that was written and not said.
    if (now && now.managed && !was.managed) changed.push("marked as a building you manage (it was not)");
    return `, added to ${sameWriting ? "the building already on file" : `${was.address}${was.city ? `, ${was.city}` : ""}, which was on file`}${changed.length ? `. Changed on it: ${changed.join("; ")}` : after ? "" : ". What changed on it could not be read back just now"}`;
  };
  // The first ten, and beyond them every one that went onto a building already on file.
  const listed = buildings.filter((b, i) => i < 10 || propsBefore.has(b.id));
  const unsure = Array.from(notSure.values());
  const onRoll = (u: { tenants: number; vacant: number }) => `${u.tenants} tenant${u.tenants === 1 ? "" : "s"}${u.vacant ? ` and ${u.vacant} vacant unit${u.vacant === 1 ? "" : "s"}` : ""} on the roll`;
  const unsureLines = unsure.length ? [
    "",
    `**Not imported, because I was not sure of the building${unsure.length === 1 ? "" : "s"}:**`,
    ...unsure.map((u) => u.noSuch
      ? `- ${u.address} (${onRoll(u)}): there is no building #${u.noSuch} on file.`
      : `- ${u.address} (${onRoll(u)}): ${u.onFile.map((p) => `${p.address}${p.city ? `, ${p.city}` : ""}`).join(" and ")} ${u.onFile.length === 1 ? "is" : "are"} on file. Is it that building, or a different one?`),
    "Nothing of these was written, and the building on file was not changed.",
    forClaude(`ask him and wait; his answer decides, never you. The buildings on file: ${unsure.flatMap((u) => u.onFile).map((p) => `#${p.id} ${p.address}${p.city ? `, ${p.city}` : ""}`).join("; ") || "none"}. If he says it IS the building on file, import_appfolio again with the same arguments and, on that building's entry in buildings, propertyId set to the building's number. If he says it is a DIFFERENT building, tell him plainly that the record cannot keep the two apart (a building is kept by its number and street name in a town), and do not promise it will be imported.`),
  ] : [];
  if (unsure.length) card.note = `Not imported, because I was not sure of the building: ${unsure.map((u) => u.address).join(", ")}. ${card.note}`;
  const failedSaid = [
    ...Array.from(buildingFailed.values()).map((f) => `the building ${f.address}${f.tenants ? ` and its ${f.tenants} tenant${f.tenants === 1 ? "" : "s"} on the roll` : ""}`),
    ...notWritten,
    ...partly,
  ];
  const notWrittenLines = [
    ...(failedSaid.length ? ["", `**Could not be written just now (${failedSaid.length}):** ${failedSaid.join("; ")}.`] : []),
    ...(imported && !landedWhole ? [`${failedSaid.length ? "" : "\n"}${file.fileName} was imported before. Because this import did not land whole, nothing the earlier import put on file was taken off.`] : []),
    // Its own paragraph, so it is Claude's alone and nothing after it is taken for part of it.
    ...(failedSaid.length ? ["", forClaude("what is named as not written is NOT on file from this import. Tell him plainly which; never say the import is whole. import_appfolio again with the same file writes it."), ""] : []),
  ];
  if (failedSaid.length) card.note = `Could not be written just now: ${failedSaid.join("; ")}. ${card.note}`;
  const lines = [
    `**Imported ${file.fileName}:** ${buildings.length} building${buildings.length === 1 ? "" : "s"}, ${added} tenant${added === 1 ? "" : "s"} added, ${updated} updated${keptVacant ? `, ${keptVacant} vacant unit${keptVacant === 1 ? "" : "s"} kept as vacant` : ""}. They are under Property Management.`,
    ...listed.map((b) => `- ${b.address}: ${b.count} tenant${b.count === 1 ? "" : "s"}${b.units.size ? `, ${b.units.size} unit${b.units.size === 1 ? "" : "s"} on the roll` : ""}${b.vacant.length ? ` (vacant: ${b.vacant.join(", ")})` : ""}${wentOnto(b)}`),
    ...unsureLines,
    ...notWrittenLines,
    ...(notLinked.length ? [`${notLinked.length === 1 ? `${notLinked[0]} is` : `${notLinked.length} tenants are`} on file from this import but not linked to a contact: your contacts could not be read just now, so none was looked for. Importing the file again once they can be read links them.`] : []),
    ...(contactNamed.length ? [`${contactNamed.length === 1 ? `${contactNamed[0].tenant} has` : `${contactNamed.length} tenants have`} the name of a contact of yours, so ${contactNamed.length === 1 ? "is" : "are"} not linked to one yet: ${contactNamed.map((c) => c.tenant).join(", ")}. Say which contact each is, and I will link them.\n\n${resultLine({ notLinked: contactNamed.map((c) => ({ tenancyId: c.tenancyId, tenant: c.tenant, contactIds: c.onFile.map((o) => o.id) })), onHisWord: true }, [{ job: "change_a_record", kind: "tenancy", args: { op: "update", field: "tenantContactId" } }])}`] : []),
    ...(notTyped.length ? [`Not written from the roll, because ${notTyped.length === 1 ? "it is" : "they are"} not a value I can keep (an amount, a date, or one of AppFolio's own statuses): ${notTyped.join("; ")}. Tell me what each should be and I will put it on file.`] : []),
    ...(kindsNotKept.length ? [`Not kept from the roll: ${kindsNotKept.map((k) => `the kind "${k.kind}" for ${k.address}`).join("; ")} (not a kind of building I keep: ${KINDS.join(", ")}). The building${kindsNotKept.length === 1 ? " is" : "s are"} on file without a kind.`] : []),
    ...notOver.map((n) => `Not changed on **${n.recordLabel}**: its ${n.label} on file is ${String(n.stored ?? "none")}; ${String(n.given ?? "none")} on the roll was not written over it.`),
    ...(replacedLine2 ? [replacedLine2] : []),
    ...(closedLine ? [closedLine] : []),
    ...(replacedLine ? [replacedLine, "", replacedNote] : []),
  ];
  return replyWithCard(card, lines) ?? lines.join("\n");
}
