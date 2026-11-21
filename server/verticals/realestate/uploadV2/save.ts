/**
 * PHASE 3 OF THE UPLOAD PIPELINE: STORE (UPLOAD-PLAN, the owner's approval 10-22), mapped onto the existing tables through the
 * existing contracts and their stores, the single place values land:
 *  - contacts (customers, CONTACT_STORE): one per email, else per name and phone, found on file by its email or made;
 *  - properties (PROPERTY_STORE): upserted on account + normalized address (the building's own identity, addressKey), their
 *    facts filled where none is on file, the pipeline's typed values beside them (a domain write);
 *  - suites (listings, the current state) and their observations (listingHistory, every field of this document), through the one
 *    write path of his listings (listingsTable.ts writeFileRows, the batched store of fix 3), each keyed by the existing identity
 *    rule (listingRows.ts identityOf).
 * ONE TRANSACTION PER DOCUMENT: any failure rolls back the whole document, and the job fails saying why. Every value arrives typed
 * from the hand-back; nothing here reads a word to decide what it is (rule 4). Every row is stamped pipeline "upload_v2", the
 * parser's version and the job.
 */
import { and, arrayOverlaps, eq, isNull, or } from "drizzle-orm";
import { customers, properties as propertiesTable } from "../../../../drizzle/schema";
import { inList } from "../../../inList";
import { matchPerson } from "../../../personMatch";
import { holderOf, numbersOf } from "../../../contacts";
import { NOT_STATED, PIPELINE, type Extra, type PropertyLine, type SuiteLine } from "./handback";
import { chargeToSfMonth, dayOf, rentToSfMonth } from "./normalize";
import { townOfZip } from "../../../modules/file-reading/zipTown";
import { kindsOfSpaceUse } from "../spaceUseTable";
import { isOwnBuilding } from "../identity";

export type SaveInput = { businessId: number; doc: { id: number; fileName: string; createdAt?: Date | string | null };
  /** The day the document says it is as of (report.json report_date); none: the upload's own time. */ reportDate?: string | null;
  /** The coverage the export prints (its filters: towns, space uses, size range), as the read kept it (report.json coverage, plan item
   *  a); none: worked out from its rows after the save (freshness.ts). */ coverage?: { towns: string[]; types: string[]; sfMin: number | null; sfMax: number | null } | null;
  suites: SuiteLine[]; fromFallback: boolean[]; properties: PropertyLine[]; parserId: number | null; jobId: number | null };
export type Saved = { suitesGiven: number; suitesStored: number; propertiesStored: number; contactsMade: number; contactsFound: number;
  listingsMade: number; listingsUpdated: number; listingsBack: number;
  /** Each value of his the file disagrees with, named for the run's flags. */ flagsOfDiffers: string[];
  /** Each value the file gives that differs from the one on file: kept as on file, the difference noted (rule 2). */ differs: Array<{ listing: string; label: string; onFile: string; inFile: string }>; notStored: Array<{ listing: string; why: string; where?: string }>; observedAt: Date;
  /** The listing keys the document wrote (and their buildings'), for the client pages' news; and whether it was saved before. */ keys: string[]; seenBefore: boolean;
  /** Each value a column's own type would refuse, stored as none (its raw kept where the column has a raw twin), named. */ flags: string[];
  /** Each suite the file lists more than once, kept as one (L67): where, how many entries, and the fields its entries differ on. */
  sameSuite: Array<{ listingId: number; where: string; entries: number; differ: string[] }>;
  /** Each space with no suite label kept apart because it may be one on file (L67). */ mayBeSame: Array<{ address: string; candidates: number[]; why: string }> };

/**
 * A RECORD'S VALUES CHECKED BY ITS CONTRACT'S OWN TYPES BEFORE THE WRITE (the owner, 10-22: typed columns keep full validation; a
 * value that fails its type is stored as none with its raw and a flag, never refused, never moved to words): each value the
 * contract's fact would refuse is made none and named. The extras are checked by the contract for their entries' shape only. Pure.
 */
export function typedOnly(facts: Record<string, { schema?: { safeParse: (v: unknown) => { success: boolean; error?: { issues: Array<{ message: string }> } } } }>,
  values: Record<string, unknown>, where: string, flags: string[], keep: ReadonlySet<string> = new Set()): Record<string, unknown> {
  const out: Record<string, unknown> = { ...values };
  for (const [k, x] of Object.entries(values)) {
    if (x == null || keep.has(k)) continue;
    const f = facts[k];
    if (!f?.schema) continue;
    const ok = f.schema.safeParse(x);
    if (ok.success) continue;
    out[k] = null;
    flags.push(`${where}: ${k} ${JSON.stringify(x).slice(0, 120)} is not what its column keeps (${(ok.error?.issues ?? []).map((i) => i.message).join("; ")}); stored as none`);
  }
  return out;
}

const v = <T>(x: { value: T | null } | undefined): T | null => (x ? x.value : null);
/** A value's raw as printed, kept whether or not its value could be typed; none when the document does not state it. */
const rawOf = (x: { value: unknown; raw: string } | undefined): string | null => (x && x.raw && x.raw !== NOT_STATED ? x.raw : null);
const whole = (x: number | null): number | null => (x == null ? null : Math.round(x));
const extrasOf = (e: Record<string, Extra>): Record<string, Extra> | null => (Object.keys(e).length ? e : null);
/**
 * THE POWER THE PARSER HANDS, IN ITS TYPED COLUMN (0110, #93): extras.power's figure when its unit is written as amps, for the
 * suite's and the building's powerAmps; none otherwise (the extras entry stays as handed, raw and all). A unit table, by its
 * spellings as a parser writes them; no word of a value is read. Pure.
 */
const AMP_UNITS: readonly string[] = ["a", "amp", "amps", "ampere", "amperes"];
const ampsOf = (e: Extra | undefined): number | null =>
  // resolver-ok: a unit in our own vocabulary, not a record
  e && typeof e.value === "number" && Number.isFinite(e.value) && AMP_UNITS.indexOf(String(e.unit ?? "").trim().toLowerCase()) >= 0 ? e.value : null;
const stamp = (a: SaveInput) => ({ pipeline: PIPELINE, ...(a.parserId != null ? { parserVersion: a.parserId } : {}), ...(a.jobId != null ? { pipelineJobId: a.jobId } : {}) });

/** A contact's key in one document, by the one contact rule (personMatch.ts): its email, else its number; none without either. Pure. */
const contactKey = (c: { email: string | null; phone: string | null }): string | null =>
  c.email ? `e:${c.email}` : c.phone ? `p:${c.phone}` : null;

/** A contact with no name of its own is made under its company's name, as printed, else its email. Pure. */
const nameFor = (c: { name: string | null; company: string | null; email: string | null }) => c.name ?? c.company ?? c.email ?? "";

/** The typed fields two entries of one suite in one file are compared on (L67). */
const COMPARED = ["sfMin", "sfMax", "rentMin", "rentMax", "rentMonthMin", "rentMonthMax", "leaseBasis", "leaseType", "availableBy", "floor"] as const;

/**
 * ONE SUITE, LISTED SEVERAL TIMES IN ONE FILE, IS ONE SUITE (the owner's live test 10-22, L67: 05_MultiSource_Duplicate_Conflicts.pdf
 * stored 950 El Paseo Real suites 200A and 210B three times each). The file's rows grouped by their identity (listingRows.ts identityOf:
 * the building, the suite, the floor, typed), only rows with a suite label: the first row's listing is the suite; each other row's
 * listing is marked the same space as it (sameAsId, 0083: in no list or count), and that row's reading of this file is put on the
 * suite, so the suite carries every entry as its own reading. Where the entries differ on a compared field, the suite names those
 * fields (sourcesDiffer, 0128) and the file. Through the stores; nothing deleted. Returns each such suite.
 */
async function oneSuiteEach(businessId: number, docId: number, rows: Array<{ key: string; fields: Record<string, unknown>; where?: string }>, said: string): Promise<Array<{ listingId: number; where: string; entries: number; differ: string[] }>> {
  const identityOf = (await import("../listingRows")).identityOf;
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const id = identityOf(r.fields);
    // A space with no suite label (its identity the same with no suite): never grouped here (the save's matcher decides it, L67).
    if (id === identityOf({ ...r.fields, space: null })) continue;
    groups.set(id, [...(groups.get(id) ?? []), r]);
  }
  const several = Array.from(groups.values()).filter((g) => g.length > 1);
  if (!several.length) return [];
  const { MARKET_LISTING_STORE, LISTING_SNAPSHOT_STORE } = await import("../entities");
  const { listings: listingsTable } = await import("../../../../drizzle/schema");
  const keys = Array.from(new Set(several.flat().map((r) => r.key)));
  const found = await MARKET_LISTING_STORE.find(businessId, {}, { where: [inList(listingsTable.propertyKey, keys)], withRemoved: true });
  if (!Array.isArray(found)) throw new Error(found.refused);
  const idOf = new Map(found.map((p) => [String(p.facts.propertyKey), p] as const));
  const out: Array<{ listingId: number; where: string; entries: number; differ: string[] }> = [];
  for (const g of several) {
    const kept = idOf.get(g[0].key);
    if (!kept) continue;
    for (const r of g.slice(1)) {
      const other = idOf.get(r.key);
      if (!other || other.id === kept.id) continue;
      if (other.facts.sameAsId !== kept.id) {
        const w = await MARKET_LISTING_STORE.update(businessId, other.id, { sameAsId: kept.id, sameAsAt: new Date().toISOString() }, { domain: true, op: "same_as", said: `${said}: the same suite as listing #${kept.id}` });
        if (!w.ok) throw new Error(w.refused);
      }
      const readings = await LISTING_SNAPSHOT_STORE.find(businessId, { documentId: [docId], listingId: [other.id] });
      if (!Array.isArray(readings)) throw new Error(readings.refused);
      for (const h of readings) {
        const m = await LISTING_SNAPSHOT_STORE.update(businessId, h.id, { listingId: kept.id }, { domain: true, op: "same_as", said });
        if (!m.ok) throw new Error(m.refused);
      }
    }
    const differ = COMPARED.filter((f) => new Set(g.map((r) => JSON.stringify(r.fields[f] ?? null)).filter((x) => x !== "null")).size > 1);
    const w = await MARKET_LISTING_STORE.update(businessId, kept.id, differ.length ? { sourcesDiffer: differ, sourcesDifferDocId: docId } : { sourcesDiffer: null, sourcesDifferDocId: null }, { domain: true, op: "same_as", said, ...(differ.length ? {} : { clear: ["sourcesDiffer", "sourcesDifferDocId"] }) });
    if (!w.ok) throw new Error(w.refused);
    out.push({ listingId: kept.id, where: `${String(g[0].fields.address ?? "")}, suite ${String(g[0].fields.space ?? "")}`, entries: g.length, differ });
  }
  return out;
}

/**
 * One document saved in one transaction. NO CHECK REFUSES THE FILE (the owner, 10-22): a contact, a building or a suite that cannot
 * be stored (no address of its own or its building's, a store's refusal) is left out and flagged; the rest is stored. Only a fault
 * of the database itself rolls the whole document back.
 * A BUILDING IN TWO DOCUMENTS IS ONE BUILDING, ITS CURRENT STATE FROM THE NEWER DOCUMENT (the owner, 10-22: 841 Lorimer Street in
 * two reports carried the older report's property ID because that save ended last): newer by the document's own date, else its
 * upload time, then its upload id; never by which save ends last. Its readings stay with each upload (listingHistory, uploadReadings).
 */
export async function saveDocument(a: SaveInput): Promise<Saved> {
  const { inOneTransaction } = await import("../../../tenant");
  const { inImportLine, writeFileRows, FileNotSaved, handEditedFields } = await import("../listingsTable");
  const { exportAsOf } = await import("../scoreWork");
  const { identityOf } = await import("../listingRows");
  const { propertyKey } = await import("../deals");
  const { READER } = await import("../listingsTable");
  const { PROPERTY_STORE } = await import("../entities");
  const { CONTACT_STORE } = await import("../../../entities/horizontal");
  const { changeKeyFor, RefusedWrite } = await import("../../../entities/store");
  const { getDb } = await import("../../../db");
  const { MARKET_LISTING, PROPERTY } = await import("../entities");
  const { CONTACT } = await import("../../../entities/horizontal/contact");
  const flags: string[] = [];
  const businessId = a.businessId;
  // THE DOCUMENT'S OWN DAY, else its upload's time: what its readings say was true then, and how it is ordered against another.
  const observedAt = a.reportDate ? new Date(`${a.reportDate}T00:00:00Z`) : exportAsOf(a.doc);
  const documentDay = a.reportDate ?? observedAt.toISOString().slice(0, 10);
  const said = `import of ${a.doc.fileName}`.slice(0, 2000);
  const refusedWords = (w: { ok: boolean; refused?: string }) => String(w.refused ?? "").split("\n")[0];

  const { readingsByFile } = await import("../marketStore");
  const { buildingKeyOf } = await import("../listingsTable");
  return inImportLine(businessId, () => inOneTransaction(businessId, async () => {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const seenBefore = (await readingsByFile(businessId, [a.doc.id])).has(a.doc.id);

    // 1. CONTACTS: every contact the document names (properties' and suites'), each once by its key, by the one contact rule
    // (personMatch.ts matchPerson, RC1; the owner 10-23): the same email is one contact, and every other number printed for it is
    // added to it, said, never dropped; with no email the same number is one contact; a name alone is never matched to one on
    // file: it is kept as a contact of its own, and the one of that name on file is named for his check.
    type C = { name: string | null; email: string | null; phone: string | null; company: string | null; nameRaw: string | null; page: number | null };
    // Each line's contact by its email and its number (two numbers printed for one email are two lines of one contact, or of two he
    // kept apart: the number decides which).
    const contacts = new Map<string, C>();
    /** ONE EMAIL, SEVERAL NAMES (the owner 10-23, D5): every person name printed with each email, each once (its whole name, case and
     *  spacing aside, as the contact rule compares names), as first printed. Recorded on the email's contact for Claude to read and ask. */
    const namesOfEmail = new Map<string, Map<string, string>>();
    const contactOfLine = (l: { contact_name: SuiteLine["contact_name"]; contact_email: SuiteLine["contact_email"]; contact_phone: SuiteLine["contact_phone"]; contact_company: SuiteLine["contact_company"]; page: number | null }): string | null => {
      // rule4-ok: the words of a line when its name is not on file, said as such; not a record's value
      const t = typedOnly(CONTACT.facts as never, { name: v(l.contact_name), email: v(l.contact_email), phone: v(l.contact_phone), company: v(l.contact_company) }, `the contact on page ${l.page ?? "unknown"}`, flags);
      const c: C = { name: t.name as string | null, email: t.email as string | null, phone: t.phone as string | null, company: t.company as string | null, nameRaw: rawOf(l.contact_name), page: l.page };
      const k = contactKey(c);
      if (!k) return null;
      if (c.email && c.name) {
        const ns = namesOfEmail.get(c.email) ?? namesOfEmail.set(c.email, new Map()).get(c.email)!;
        if (!ns.has(c.name)) ns.set(c.name, c.name); // names kept whole, exactly as stored (item 2.8)
      }
      const lineKey = `${k}\u0000${c.phone ?? ""}`;
      if (!contacts.has(lineKey)) contacts.set(lineKey, c);
      return lineKey;
    };
    const propertyContact = a.properties.map(contactOfLine);
    const suiteContact = a.suites.map(contactOfLine);
    const contactId = new Map<string, number>();
    let contactsFound = 0, contactsMade = 0;
    // On file already, read once: every contact holding one of the emails or numbers (its own or another of its numbers), and every
    // one of a name the document prints (only to name it for his check; a name never matches).
    const all = Array.from(contacts.values());
    const emails = all.flatMap((c) => (c.email ? [c.email] : []));
    const phones = all.flatMap((c) => (c.phone ? [c.phone] : []));
    const names = all.flatMap((c) => (c.name ? [c.name] : []));
    const on = emails.length || phones.length || names.length ? await db.select({ id: customers.id, name: customers.name, email: customers.email, phone: customers.phone, otherPhones: customers.otherPhones, company: customers.company, keptApartFrom: customers.keptApartFrom, namesPrinted: customers.namesPrinted }).from(customers)
      .where(and(eq(customers.businessId, businessId), isNull(customers.deletedAt), isNull(customers.mergedIntoId), or(emails.length ? inList(customers.email, emails) : undefined, phones.length ? inList(customers.phone, phones) : undefined,
        phones.length ? arrayOverlaps(customers.otherPhones, phones) : undefined, names.length ? inList(customers.name, names) : undefined))) : [];
    /** Numbers to add to a contact found on file: by its id. */
    const addTo = new Map<number, { c: (typeof on)[number]; numbers: string[] }>();
    /** The contacts on file the rule could not tell a new contact from (its question), by the new contact's key (Flow 11, 0149). */
    const maybeOf = new Map<string, number[]>();
    /** The lines whose contact is new, by the contact they make (its email, else its number): one contact with every number printed. */
    const freshOf = new Map<string, { c: C; phones: string[]; lines: string[] }>();
    for (const [lineKey, c] of Array.from(contacts)) {
      const m = matchPerson(on, { name: c.name ?? "", ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}), ...(c.company ? { company: c.company } : {}) });
      if ("one" in m) {
        contactId.set(lineKey, m.one.id); contactsFound++;
        if (m.newNumber) addTo.set(m.one.id, { c: m.one, numbers: [...(addTo.get(m.one.id)?.numbers ?? []), m.newNumber] });
        continue;
      }
      if ("differs" in m || "several" in m) {
        const like = "differs" in m ? [m.differs] : m.several;
        // THE RULE'S QUESTION, TYPED (Flow 11, 0149): the contacts on file it could not tell this one from, kept on the one made.
        const kq = contactKey(c)!;
        maybeOf.set(kq, Array.from(new Set([...(maybeOf.get(kq) ?? []), ...like.map((x) => x.id)])));
        flags.push(`the contact ${nameFor(c)}: ${like.map((x) => `${x.name} (#${x.id}${x.email ? `, ${x.email}` : ""}${x.phone ? `, ${x.phone}` : ""})`).join("; ")} on file has that name or number with other details, so it is kept as a contact of its own for your check`);
      }
      const k = contactKey(c)!;
      const g = freshOf.get(k) ?? freshOf.set(k, { c, phones: [], lines: [] }).get(k)!;
      if (c.phone && g.phones.indexOf(c.phone) < 0) g.phones.push(c.phone);
      g.lines.push(lineKey);
    }
    // A number another contact holds (on file, or one made before it in this document) is kept on the listing as printed, not
    // on this contact: one number is one contact's on his list. Named.
    const taken = new Set<string>(on.flatMap((r) => numbersOf(r)));
    const keep = (who: string, n: string): boolean => {
      if (taken.has(n)) { flags.push(`the contact ${who}: the number ${n} is another contact's on file; kept on the listing, not on this contact`); return false; }
      taken.add(n);
      return true;
    };
    const fresh = Array.from(freshOf.values());
    const freshKept = fresh.map((g) => ({ ...g, phones: g.phones.filter((n) => keep(nameFor(g.c), n)) }));
    // A contact with no name of its own is made under its company's name, as printed, else its email.
    // A report's leasing contacts are brokers (0114, L30): each one made here is typed so. Its first number is its number; every other
    // number printed for it in this document is another of its numbers (0129).
    const made = await CONTACT_STORE.createMany(businessId, freshKept.map(({ c, phones: ns }) => ({ input: { name: nameFor(c), ...(c.email ? { email: c.email } : {}), ...(ns[0] ? { phone: ns[0] } : {}), ...(ns.length > 1 ? { otherPhones: ns.slice(1) } : {}), contactType: "broker" }, said, key: changeKeyFor(null), columns: { source: "report_import" } })), { op: "import", matchBy: ["name", "email", "phone"] });
    made.forEach((w, i) => { if (!w.ok) { flags.push(`the contact ${nameFor(freshKept[i].c)} could not be made (${refusedWords(w)}); kept on its listings as printed`); return; } for (const l of freshKept[i].lines) contactId.set(l, w.id); contactsMade++; });
    for (const g of freshKept) if (g.phones.length > 1) flags.push(`the contact ${nameFor(g.c)} is printed with ${g.phones.length} numbers (${g.phones.join(", ")}); all kept on it, each listing showing the one it prints`);
    // Every other number printed for a contact found on file by its email is added to it, said (never dropped).
    const adding = Array.from(addTo.values()).map((x) => ({ ...x, numbers: Array.from(new Set(x.numbers)).filter((n) => keep(x.c.name, n)) })).filter((x) => x.numbers.length);
    if (adding.length) {
      const w = await CONTACT_STORE.updateMany(businessId, adding.map((x) => ({ id: x.c.id, patch: (x.c.phone ?? "").trim() ? { otherPhones: [...(x.c.otherPhones ?? []), ...x.numbers] } : { phone: x.numbers[0], ...(x.numbers.length > 1 ? { otherPhones: [...(x.c.otherPhones ?? []), ...x.numbers.slice(1)] } : {}) }, said, key: changeKeyFor(null) })), { op: "number" });
      w.forEach((r, i) => flags.push(r.ok ? `${adding[i].c.name} (#${adding[i].c.id}) has ${adding[i].numbers.length === 1 ? "another number" : "other numbers"} now: ${adding[i].numbers.join(", ")}, as this report prints for the same email; each listing shows the one it prints`
        : `${adding[i].c.name} (#${adding[i].c.id}): the number ${adding[i].numbers.join(", ")} printed for the same email was not added (${refusedWords(r)}); kept on its listings as printed`));
    }
    const madeNow = freshKept.filter((g) => contactId.has(g.lines[0])).map((g) => [g.lines[0], g.c] as const);
    // THE SAME QUESTION AMONG THE CONTACTS THIS DOCUMENT MADE (Flow 11, 0149): one name printed with two numbers and no email to decide
    // it is two contacts by the rule; each one made names the others of its name the rule could not tell it from (matchPerson's own
    // differs or several), typed, for Claude to ask him once (personMatch.ts samePersonAsk).
    const madeRows = freshKept.filter((g) => contactId.has(g.lines[0])).map((g) => ({ id: contactId.get(g.lines[0])!, key: contactKey(g.c)!, name: nameFor(g.c), email: g.c.email, phone: g.phones[0] ?? null, otherPhones: g.phones.slice(1), company: g.c.company }));
    const maybeIds = new Map<number, number[]>();
    for (const r of madeRows) {
      const m = matchPerson(madeRows.filter((x) => x.id !== r.id), { name: r.name, ...(r.email ? { email: r.email } : {}), ...(r.phone ? { phone: r.phone } : {}), ...(r.company ? { company: r.company } : {}) });
      const among = "differs" in m ? [m.differs.id] : "several" in m ? m.several.map((x) => x.id) : [];
      const all = Array.from(new Set([...(maybeOf.get(r.key) ?? []), ...among]));
      if (all.length) maybeIds.set(r.id, all);
    }
    if (madeNow.length) {
      const w = await CONTACT_STORE.updateMany(businessId, madeNow.map(([k, c]) => ({ id: contactId.get(k)!, patch: { sourceDocumentId: a.doc.id, ...(c.page ? { sourcePage: c.page } : {}), ...(c.company ? { company: c.company } : {}), ...(c.nameRaw ? { nameRaw: c.nameRaw } : {}), ...(maybeIds.has(contactId.get(k)!) ? { mayBeSameAs: maybeIds.get(contactId.get(k)!) } : {}), ...stamp(a) }, said, key: changeKeyFor(null) })), { domain: true, op: "import" });
      w.forEach((x, i) => { if (!x.ok) flags.push(`the contact ${nameFor(madeNow[i][1])}: where it was read from was not kept (${refusedWords(x)})`); });
    }
    // ONE EMAIL, SEVERAL NAMES (D5): an email printed with more than one person name, its one contact (an email he split by his word,
    // keptApartFrom, has two and is left as he said) keeps every name printed with it, its own first; Claude reads them and asks him once
    // (personMatch.ts samePersonAsk). Typed: the names as printed; nothing here reads a name for its meaning.
    const printed: Array<{ id: number; names: string[] }> = [];
    for (const [email, ns] of Array.from(namesOfEmail)) {
      const ids = Array.from(new Set(Array.from(contactId).filter(([k]) => k.startsWith(`e:${email}\u0000`)).map(([, id]) => id)));
      if (ids.length !== 1) continue;
      const row = on.find((r) => r.id === ids[0]);
      const had = row?.namesPrinted ?? [];
      const all = new Map<string, string>();
      for (const n of [...(row?.name ? [row.name] : []), ...had, ...Array.from(ns.values())]) if (!all.has(n)) all.set(n, n);
      if (all.size > 1 && all.size !== new Set(had).size) printed.push({ id: ids[0], names: Array.from(all.values()) });
    }
    if (printed.length) {
      const w = await CONTACT_STORE.updateMany(businessId, printed.map((x) => ({ id: x.id, patch: { namesPrinted: x.names }, said, key: changeKeyFor(null) })), { domain: true, op: "import" });
      w.forEach((x, i) => flags.push(x.ok ? `the contact #${printed[i].id}: its email is printed with ${printed[i].names.length} names (${printed[i].names.join(", ")}); kept as one contact, to ask you once whether it is a shared inbox`
        : `the contact #${printed[i].id}: the names printed with its email were not kept (${refusedWords(x)})`));
    }

    // 2. PROPERTIES: one per account + normalized address; a second line of one building in this document adds to it.
    const keyOfProperty = (p: { address: SuiteLine["address"]; city: SuiteLine["city"] }) => propertyKey(String(v(p.address) ?? ""), v(p.city));
    // rule4-ok: the words of a line when its name is not on file, said as such; not a record's value
    const where = (p: PropertyLine) => `page ${p.page ?? "unknown"}, property ${v(p.property_id) ?? v(p.address) ?? ""}`;
    const byKey = new Map<string, { line: PropertyLine; extras: Record<string, Extra>; contact: string | null }>();
    a.properties.forEach((p, i) => {
      const k = keyOfProperty(p);
      if (!k) { flags.push(`${where(p)} has no address; not put on file, its suites tied to no building`); return; }
      const had = byKey.get(k);
      if (had) { had.extras = { ...p.extras, ...had.extras }; had.contact ??= propertyContact[i]; }
      else byKey.set(k, { line: p, extras: { ...p.extras }, contact: propertyContact[i] });
    });
    // Each building on file at these addresses, with the document its current state is from: this document is newer (by its own
    // day, else its upload time, then its upload id) or older.
    const allKeys = Array.from(byKey.keys());
    const onFileRows = allKeys.length ? await db.select({ id: propertiesTable.id, addressKey: propertiesTable.addressKey, sourceAsOf: propertiesTable.sourceAsOf, sourceDocumentId: propertiesTable.sourceDocumentId,
      extras: propertiesTable.extras, leasingContactId: propertiesTable.leasingContactId }).from(propertiesTable)
      .where(and(eq(propertiesTable.businessId, businessId), inList(propertiesTable.addressKey, allKeys), isNull(propertiesTable.removedAt))) : [];
    const before = new Map(onFileRows.map((r) => [r.addressKey, r] as const));
    const newer = (k: string) => {
      const b = before.get(k);
      if (!b || b.sourceAsOf == null) return true;
      const at = observedAt.getTime(), was = new Date(b.sourceAsOf).getTime();
      return at > was || (at === was && (b.sourceDocumentId == null || a.doc.id >= Number(b.sourceDocumentId)));
    };
    // HIS VALUES ON EACH BUILDING (the owner, 10-22): every fact he changed himself (the record of changes: no file's import, no
    // noted difference) always stays; a newer document that disagrees is noted, never written over it.
    const hisOn = await handEditedFields(businessId, PROPERTY.changeKind, onFileRows.map((r) => r.id));
    const hisOf = (k: string) => hisOn.get(before.get(k)?.id ?? -1) ?? new Set<string>();
    const identity = (p: PropertyLine, k: string) => {
      const t = typedOnly(PROPERTY.facts as never, { name: v(p.name), address: v(p.address), city: v(p.city), state: v(p.state), postalCode: v(p.zip) }, where(p), flags);
      // An older document finds the building by its address only: its name, state and ZIP are not written over the newer one's;
      // a newer one never over his.
      const his = hisOf(k);
      return Object.fromEntries(Object.entries(newer(k) ? t : { address: t.address, city: t.city }).filter(([f, x]) => x != null && (f === "address" || f === "city" || !his.has(f))));
    };
    const up = await PROPERTY_STORE.upsertMany(businessId, allKeys.map((k) => ({ input: identity(byKey.get(k)!.line, k), said, key: changeKeyFor(null) })), { op: "import" });
    const propertyIdOf = new Map<string, number>();
    up.forEach((w, i) => { if (!w.ok) { flags.push(`${where(byKey.get(allKeys[i])!.line)}, at ${v(byKey.get(allKeys[i])!.line.address)}, could not be put on file (${refusedWords(w)}); its suites tied to no building`); return; } propertyIdOf.set(allKeys[i], w.id); });
    const keys = allKeys.filter((k) => propertyIdOf.has(k));
    const lines = keys.map((k) => byKey.get(k)!);
    const ids = keys.map((k) => propertyIdOf.get(k)!);
    const facts = lines.map((l) => Object.fromEntries(Object.entries(typedOnly(PROPERTY.facts as never, { buildingSf: v(l.line.building_sf) != null ? Math.round(v(l.line.building_sf)!) : null, yearBuilt: v(l.line.year_built), propertyType: v(l.line.property_type), powerAmps: ampsOf(l.extras.power) }, where(l.line), flags)).filter(([, x]) => x != null)));
    // THE BUILDING'S OWN FACTS (the owner's decision, 10-22): a newer document's are written over the building's, but never over
    // his; an older one's only where the building has none. His, and an older document's that differ, are filled (so the store
    // notes each difference on the record of changes) and named.
    const overwrite = lines.map((_, i) => (newer(keys[i]) ? Object.fromEntries(Object.entries(facts[i]).filter(([f]) => !hisOf(keys[i]).has(f))) : {}));
    const fillOnly = lines.map((_, i) => Object.fromEntries(Object.entries(facts[i]).filter(([f]) => !(f in overwrite[i]))));
    const filled = await PROPERTY_STORE.fillMany(businessId, lines.map((_, i) => ({ id: ids[i], input: fillOnly[i], said, key: changeKeyFor(null) })), { op: "import", noteDifferences: true });
    filled.forEach((w, i) => {
      if (!w.ok) { flags.push(`${where(lines[i].line)}: its facts were not written (${refusedWords(w)})`); return; }
      for (const d of w.notWrittenOver ?? []) if (hisOf(keys[i]).has(d.field)) flags.push(`${where(lines[i].line)}: its ${d.label} stays as he gave it (${JSON.stringify(d.stored)}); the report says ${JSON.stringify(d.given)}`);
    });
    const over = await PROPERTY_STORE.updateMany(businessId, lines.map((_, i) => ({ id: ids[i], patch: overwrite[i], said, key: changeKeyFor(null) })).filter((x) => Object.keys(x.patch).length), { domain: true, op: "import" });
    over.forEach((w) => { if (!w.ok) flags.push(`a building's facts from this newer report were not written (${refusedWords(w)})`); });
    const own = await PROPERTY_STORE.updateMany(businessId, lines.map((l, i) => {
      const p = l.line, b = before.get(keys[i]);
      const onFile = (b?.extras ?? {}) as Record<string, Extra>;
      const contact = l.contact ? contactId.get(l.contact) ?? null : null;
      // The newer document's values are the building's current state; an older one only adds what the building has none of.
      const patch = newer(keys[i])
        ? { sourcePropertyId: v(p.property_id), addressRaw: rawOf(p.address), buildingSfRaw: rawOf(p.building_sf), yearBuiltRaw: rawOf(p.year_built), sourcePage: p.page, sourceDocumentId: a.doc.id,
            sourceAsOf: observedAt.toISOString(), leasingContactId: contact ?? b?.leasingContactId ?? null, extras: extrasOf({ ...onFile, ...l.extras }), ...stamp(a) }
        : { extras: extrasOf({ ...l.extras, ...onFile }), ...(b?.leasingContactId == null && contact != null ? { leasingContactId: contact } : {}), pipeline: PIPELINE };
      return { id: ids[i], said, key: changeKeyFor(null), patch: Object.fromEntries(Object.entries(typedOnly(PROPERTY.facts as never, patch, where(p), flags)).filter(([, x]) => x != null)) };
    }), { domain: true, op: "import" });
    own.forEach((w, i) => { if (!w.ok) flags.push(`${where(lines[i].line)}: where it was read from was not kept (${refusedWords(w)})`); });
    // Each suite's property: the building at its own address; the one the document's printed property ID names only when that building
    // is at the suite's own address (build-1031 Rule 1C: one printed ID over spaces at several addresses, a park, put one building's
    // facts on all of them). A suite that prints no address of its own is at its property's.
    const byId = new Map<string, number>();
    lines.forEach((l, i) => { const pid = v(l.line.property_id); if (pid && !byId.has(pid)) byId.set(pid, ids[i]); });
    const keyOfId = new Map(ids.map((id, i) => [id, keys[i]] as const));
    // A SUITE LISTED UNDER A BUILDING AT ANOTHER ADDRESS GETS THE BUILDING AT ITS OWN ADDRESS (the owner's rule of 10-21, D5, one
    // building per address; build-1031 Rule 1C): found on file by its key, else put on file from the suite's own address, town and
    // ZIP. Only what the suite itself states: no other building's facts.
    const placeOf = (s: SuiteLine) => {
      const pid = v(s.property_id);
      const prop = pid ? a.properties.find((p) => v(p.property_id) === pid) : undefined;
      return { pid, prop, address: v(s.address) ?? (prop ? v(prop.address) : null), city: v(s.city) ?? (prop ? v(prop.city) : null), zip: v(s.zip) ?? (prop ? v(prop.zip) : null) };
    };
    const ownToMake = new Map<string, Record<string, unknown>>();
    for (const s of a.suites) {
      const { pid, address, city, zip } = placeOf(s);
      const named = pid ? byId.get(pid) : undefined;
      const k = propertyKey(String(address ?? ""), city);
      if (named == null || !k || propertyIdOf.has(k) || isOwnBuilding(String(address ?? ""), keyOfId.get(named)!, { space: zip, building: v(byKey.get(keyOfId.get(named)!)!.line.zip) }) || ownToMake.has(k)) continue;
      ownToMake.set(k, Object.fromEntries(Object.entries({ address, city, postalCode: zip }).filter(([, x]) => x != null)));
    }
    if (ownToMake.size) {
      const madeKeys = Array.from(ownToMake.keys());
      const made = await PROPERTY_STORE.upsertMany(businessId, madeKeys.map((k) => ({ input: ownToMake.get(k)!, said, key: changeKeyFor(null) })), { op: "import" });
      made.forEach((w, i) => { if (w.ok) propertyIdOf.set(madeKeys[i], w.id); else flags.push(`the building at ${String(ownToMake.get(madeKeys[i])!.address)} could not be put on file (${refusedWords(w)}); its suites tied to no building`); });
    }

    // 3. SUITES AND THEIR OBSERVATIONS, through the one write path of his listings.
    const nth = new Map<string, number>();
    const rows = a.suites.map((s, i) => {
      // A suite that prints no address of its own is at its property's.
      const { pid, address, city, zip } = placeOf(s);
      const sfMin = v(s.sf_min) ?? v(s.sf_max), sfMax = v(s.sf_max) ?? v(s.sf_min);
      const rentLo = s.rent_min.value != null ? s.rent_min : s.rent_max, rentHi = s.rent_max.value != null ? s.rent_max : s.rent_min;
      const unit = rentLo.unit ?? rentHi.unit;
      const basis = rentLo.basis ?? rentHi.basis;
      const free = dayOf(s.availability.value, s.availability.precision, documentDay);
      const zipTown = city ? null : townOfZip(zip);
      const ck = suiteContact[i];
      const fields = {
        // build-1030 M2: a file that names no town takes its ZIP's, by the US postal table, marked as such (townSource).
        address: address ?? "", town: city ?? zipTown?.city ?? null, townSource: city ? "file" : zipTown ? "zip" : null, zip, spaceUse: v(s.space_use), spaceUseKinds: kindsOfSpaceUse(v(s.space_use)) ?? (s.space_use_kinds?.value?.length ? s.space_use_kinds.value : null), sfMin: sfMin != null ? Math.round(sfMin) : null, sfMax: sfMax != null ? Math.round(sfMax) : null,
        rentMin: rentLo.value, rentMax: rentHi.value, leaseStructure: basis, leasingCompany: v(s.contact_company), leaseBasis: basis, leaseType: v(s.lease_type),
        leaseTerm: v(s.lease_term), availability: rawOf(s.availability), availableBy: free?.day ?? null, clearHeightFt: v(s.clear_height), dockDoors: whole(v(s.dock_doors)), gradeDoors: v(s.grade_doors), gradeDoorCount: whole(v(s.grade_door_count)), yearBuilt: v(s.year_built),
        maxContigSf: whole(v(s.largest_contiguous_sf)), maxContigSfOf: v(s.largest_contiguous_of), divisible: v(s.divisible), leaseKind: v(s.lease_kind), subleaseEndsOn: v(s.sublease_ends),
        parkingSpaces: whole(v(s.parking_spaces)), buildingSf: whole(v(s.building_sf)), floor: v(s.floor), contact: v(s.contact_name), contactPhone: v(s.contact_phone), contactEmail: v(s.contact_email),
        timeOnMarket: v(s.time_on_market), space: v(s.suite), opexMonth: chargeToSfMonth(s.opex.value, s.opex.unit), salePrice: v(s.sale_price), powerAmps: ampsOf(s.extras.power),
        rentMonthMin: rentToSfMonth(rentLo.value, rentLo.unit, sfMin), rentMonthMax: rentToSfMonth(rentHi.value, rentHi.unit, sfMax ?? sfMin),
        rentUnit: unit === "usd_per_sf_per_month" ? "month" : unit === "usd_per_sf_per_year" ? "year" : null,
        rentQuoteUnit: unit, sfRaw: rawOf(s.sf_min) ?? rawOf(s.sf_max), rentRaw: rawOf(s.rent_min) ?? rawOf(s.rent_max), availablePrecision: free?.precision ?? null,
        sourcePage: s.page, extras: extrasOf(s.extras), contactId: ck ? contactId.get(ck) ?? null : null, reader: READER,
        report: { page: s.page != null ? String(s.page) : null, listing: pid, place: null }, fromFallback: a.fromFallback[i] === true, ...stamp(a),
      };
      const at = [pid ? `listing ${pid}` : "", v(s.suite) ? `suite ${v(s.suite)}` : "", s.page != null ? `page ${s.page}` : ""].filter(Boolean).join(", ");
      Object.assign(fields, typedOnly(MARKET_LISTING.facts as never, fields, at, flags, new Set(["report"])));
      const base = identityOf(fields);
      const n = (nth.get(base) ?? 0) + 1;
      nth.set(base, n);
      const named = pid ? byId.get(pid) : undefined;
      const namedOwn = named != null && isOwnBuilding(String(address ?? ""), keyOfId.get(named)!, { space: zip, building: v(byKey.get(keyOfId.get(named)!)!.line.zip) }) ? named : undefined;
      const propertyId = propertyIdOf.get(propertyKey(String(address ?? ""), city)) ?? namedOwn ?? null;
      if (named != null && propertyId !== named) flags.push(`${at || "a suite"}, at ${address}: the report lists it under the building at ${v(byKey.get(keyOfId.get(named)!)!.line.address)}; ${propertyId == null ? "it is on no building" : "it is on the building at its own address"}, and that building's facts are not put on it`);
      return { key: n === 1 ? base : `${base}|${n}`, fields: fields as never, propertyId, source: `${s.page != null ? `page ${s.page}; ` : ""}${PIPELINE}`, where: at };
    });
    // A suite with no address of its own or its building's cannot be a listing: left out, named; the rest is stored.
    const noAddress = rows.filter((r) => !(r.fields as { address: string }).address);
    for (const r of noAddress) flags.push(`${r.where || "a suite"} has no address of its own or its building's; not stored`);
    const storable = rows.filter((r) => (r.fields as { address: string }).address);
    let written;
    // WHAT KIND OF FILE IT IS (plan item c): from what Claude named it (businessDocuments.kind), never read from its words here.
    const { sourceKindOf, sameDayDiffers } = await import("../sourceTrust");
    const sourceKind = await sourceKindOf(businessId, a.doc.id);
    try { written = await writeFileRows(businessId, { id: a.doc.id, fileName: a.doc.fileName, newerWins: true, sourceKind }, observedAt, storable); }
    catch (e) { if (e instanceof FileNotSaved) throw new RefusedWrite(e.message); throw e; }
    const sameSuite = await oneSuiteEach(businessId, a.doc.id, storable.map((r) => ({ key: written.keyOf.get(r.key) ?? r.key, fields: r.fields as unknown as Record<string, unknown>, where: r.where })), said);
    // A SPACE WITH NO SUITE LABEL THAT MAY BE ONE ON FILE (L67): kept as its own, the ones it may be on it, flagged for his check.
    if (written.mayBeSame.length) {
      const { MARKET_LISTING_STORE } = await import("../entities");
      const { listings: lt } = await import("../../../../drizzle/schema");
      const found = await MARKET_LISTING_STORE.find(businessId, {}, { where: [inList(lt.propertyKey, written.mayBeSame.map((m) => m.key))] });
      if (!Array.isArray(found)) throw new Error(found.refused);
      for (const m of written.mayBeSame) {
        const l = found.find((p) => p.facts.propertyKey === m.key);
        if (!l) continue;
        const w = await MARKET_LISTING_STORE.update(businessId, l.id, { mayBeSameAs: m.candidates }, { domain: true, op: "may_be_same", said });
        if (!w.ok) throw new Error(w.refused);
        flags.push(`${m.address}: a space with no suite label, kept as its own listing #${l.id}; it may be the same space as ${m.candidates.map((c) => `#${c}`).join(", ")} (${m.why}): for your check`);
      }
    }
    // THE SAME SPACE, MERGED IN CODE ON UPLOAD (build-1031 Rule 8, the owner 10-30 with the desk's ruling): at this file's addresses, listings
    // that agree on building, address, suite, size, floor and lease type are one space: the older kept, the other marked the same as it,
    // its history kept, in this save's transaction. Those that differ only by floor or lease type are named for his check, never merged.
    {
      const { sameSpaceOf, markTwins } = await import("../listingTwins");
      const { marketListings } = await import("../marketStore");
      const { listings: lt } = await import("../../../../drizzle/schema");
      const addresses = Array.from(new Set(storable.map((r) => String((r.fields as { address: string }).address))));
      const plan = sameSpaceOf(addresses.length ? await marketListings(businessId, { where: [inList(lt.address, addresses)] }) : []);
      if (plan.pairs.length) {
        await markTwins(businessId, plan, observedAt);
        for (const p of plan.pairs) flags.push(`${p.kept.address}: listing #${p.marked.id} is the same space as #${p.kept.id} (same building, suite, size, floor and lease type): kept as one, #${p.kept.id}, every reading kept`);
      }
      for (const l of plan.listed) flags.push(`${l.address}: listings #${l.ids.join(", #")} are the same but for their ${l.differs}; kept apart for your check`);
    }
    for (const g of sameSuite) flags.push(`${g.where}: listed ${g.entries} times in this file, kept as one suite with ${g.entries} readings${g.differ.length ? `; the entries differ on ${g.differ.join(", ")}` : ""}`);
    // TWO FILES OF THE SAME DAY THAT DISAGREE (plan item c): named on the suite, both readings kept, which shows by his ranking.
    for (const s of await sameDayDiffers(businessId, a.doc.id, observedAt.toISOString().slice(0, 10), said)) flags.push(s);
    // FRESHNESS (plan item a): this report's coverage typed on its upload; the listings it covers and does not list marked not in latest
    // (never leased), the ones it lists unmarked (freshness.ts). A broker's flyer is of its own building, no market report: not compared.
    const newest = sourceKind === "broker_flyer" ? { marked: 0 } : await (await import("../freshness")).afterReportSaved(businessId, a.doc.id, observedAt.toISOString().slice(0, 10), a.coverage ?? null, said);
    if (newest.marked) flags.push(`${newest.marked} ${newest.marked === 1 ? "listing" : "listings"} this report covers and does not list: marked not in the latest report, unconfirmed (never leased)`);
    // THE BUILDINGS EACH PAGE PRINTS (0216, FIX3 T7): from the readings this save wrote, so a page read names whose text is whose.
    await (await import("../pageBuildings")).pageBuildingsOf(businessId, a.doc.id);
    return { suitesGiven: a.suites.length, suitesStored: written.written, propertiesStored: ids.length, contactsMade, contactsFound,
      listingsMade: written.listingsMade, listingsUpdated: written.listingsUpdated, listingsBack: written.listingsBack,
      differs: written.differs.map((d) => ({ listing: d.listing, label: d.label, onFile: d.onFile, inFile: d.inFile })),
      flagsOfDiffers: written.differs.map((d) => `${d.listing}: its ${d.label} stays as he gave it (${d.onFile}); the report says ${d.inFile}`),
      notStored: written.rowsNotWritten.map((r) => ({ listing: r.listing, why: r.why, ...(r.where ? { where: r.where } : {}) })), observedAt, flags, sameSuite, mayBeSame: written.mayBeSame.map((m) => ({ address: m.address, candidates: m.candidates, why: m.why })),
      keys: Array.from(new Set(storable.flatMap((r) => { const k = written.keyOf.get(r.key) ?? r.key; return [k, buildingKeyOf(k)]; }))), seenBefore };
  }));
}
