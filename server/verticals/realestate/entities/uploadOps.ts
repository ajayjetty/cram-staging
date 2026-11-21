/**
 * HIS UPLOADED FILES, AS OPS OF THE UPLOAD'S DESCRIPTION (the old name_files and file_document's upload part, rebuilt on the
 * descriptions, 10-18). A file he sent is named by what it is (op name: Claude reads the file and names it from the trade's
 * kinds; code only stores the name and runs what the trade does with a file of that kind, once), and filed (op file: his own
 * name for it, the building it is filed under, or a deal, whose building takes it). The file keeps its original name on
 * screen; his name for it is beside it. Every write goes through the upload's store (db.ts writeBusinessDocument).
 * Nothing is sent to anyone, and nothing reads the file's words to decide anything.
 */
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { UPLOAD, UPLOAD_STORE } from "../../../entities/horizontal/upload";
import { getBusinessDocumentOf, writeBusinessDocument } from "../../../db";
import { forClaude } from "../../../whichOne";
import { backgroundWriteFailed } from "../../../notRead";
import { REAL_ESTATE_FILE_KINDS } from "../fileKinds";
import { workedOnDeal } from "../lastList";
import { dealOpen } from "./deal";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

/** The names a brokerage's files go by (fileKinds.ts), typed: the model picks one, code stores it. */
const FILE_KIND_NAMES = Object.keys(REAL_ESTATE_FILE_KINDS) as [string, ...string[]];
/**
 * THE VOCABULARY ITSELF, SAID WHERE CLAUDE CHOOSES (#3873, 10-19): the op's line in change_record named "one of the trade's
 * names for files" without the names, so Claude named a market report "market_report", was refused, and spent a call
 * naming it again. Each name with what it means, from fileKinds.ts, in the op's own line: one call names the file.
 */
const KINDS_SAID = Object.entries(REAL_ESTATE_FILE_KINDS).map(([k, v]) => `${k} = ${v}`).join("; ");

type Doc = { id: number; fileName: string; label?: string | null; kind?: string | null; extractedText?: string | null; propertyId?: number | null };

async function docOf(businessId: number, id: number): Promise<Doc> {
  let doc: Doc | undefined;
  try { doc = (await getBusinessDocumentOf(businessId, id)) as Doc | undefined; }
  catch { return refuse("Your files could not be read just now, so nothing was changed. It may well be on file; ask again in a moment."); }
  if (!doc) refuse(`There is no file #${id} of yours on file. Nothing was changed.`);
  return doc!;
}

async function rowNow(businessId: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const p = await UPLOAD_STORE.get(businessId, id);
  return p ? rowOfProjection(UPLOAD, p) : fallback;
}

// ── Naming a file (the old name_files) ───────────────────────────────────────────

const NAME_FORM = {
  kind: z.enum(FILE_KIND_NAMES).describe(`What the file is, as you read it: ${Object.entries(REAL_ESTATE_FILE_KINDS).map(([k, v]) => `${k} (${v})`).join("; ")}.`),
  facts: z.record(z.string(), z.unknown()).optional().describe("For a brochure: its address, size, rent and price, each exactly as printed. For a rental application: {fields: {...as written}, onForm: [the kinds the form asks a decision may not rest on]}. Said back as passed; kept nowhere."),
};

/**
 * WHAT A FILE IS, AS CLAUDE READ IT (op name): the name stored on the file's row (one of the trade's kinds); then what the trade
 * does with a file of that kind, once (the module's onDocument: a listings export read into his listings, a report read by the
 * reader, a brochure or an application said), the file marked on its building's open listing list when it is one of the
 * items, and what follows from the name for Claude (a rent roll's tenants, a Word file not yet one of his forms). The same
 * name again changes nothing, unless its facts come again (a correction): those are passed on.
 */
async function nameFile(businessId: number, row: RecordRow, patch: Patch, _ctx: ApplyCtx): Promise<Applied> {
  if (typeof patch.kind !== "string") refuse(`Nothing was named: what the file is did not come with it.\n\n${forClaude(`op name takes kind, one of: ${FILE_KIND_NAMES.join(", ")}.`)}`);
  const kind = String(patch.kind);
  const facts = patch.facts as Record<string, unknown> | undefined;
  const doc = await docOf(businessId, row.id);
  const lines: string[] = [];
  const after = async () => {
    // What follows from its name, for Claude (Bug 398, the tester's #3656): never said as nothing when it could not be read.
    const note = await afterNamed(businessId, kind, doc).catch((e) => {
      console.error(`[upload name] biz=${businessId} #${doc.id} what follows naming it could not be read:`, (e as Error)?.message);
      return `${doc.fileName}: what follows from its name could not be read just now.`;
    });
    if (note) lines.push(note);
  };
  if (doc.kind === kind && !facts) {
    lines.push(`${doc.fileName}: already named ${kind}.`);
    await after();
    return { before: row, after: row, wrote: false, changed: [], said: lines.join("\n") };
  }
  if (doc.kind !== kind) await writeBusinessDocument(businessId, doc.id, { kind });
  lines.push(doc.kind === kind ? `${doc.fileName}: already named ${kind}; its facts passed on.` : `${doc.fileName}: named ${kind}.`);
  if (kind !== "unknown") {
    // What a brokerage does with a file of that kind, the moment it is named: the same as it did at upload.
    try {
      const { REAL_ESTATE_MODULE } = await import("../index");
      await REAL_ESTATE_MODULE.onDocument?.(kind as never, doc.extractedText ?? "", { businessId, documentId: doc.id, fileName: doc.fileName, ...(facts ? { facts } : {}) } as never);
    } catch (e) { console.error(`[upload name] what follows naming #${doc.id} ${kind}:`, (e as Error)?.message); }
    // ITS IMPORT HAS STARTED, SAID IN THIS RESULT (#3873, 10-19: right after naming a 158-page report, a call went on counting
    // the file's listings, 0, its read not yet begun). A market report or export's listings are read in the background once
    // this name commits (index.ts onDocument), so none are in his listings during this turn.
    if (kind === "market_export") lines.push(`${doc.fileName}: its listings are being read into his listings now, in the background, and are counted when they are saved. ${forClaude("none of this file's listings are in his records yet, so do not look them up or count them this turn: answer him from the file's own text in this turn.")}`);
    // A file already filed under a building with a listing's list open: the item it is, marked once its name is written (Flow 2 bridge).
    const { markNamedDocument } = await import("../listingIntake");
    const marked = await markNamedDocument({ id: businessId, name: "" }, doc.id);
    if (marked) lines.push(marked.trim());
  }
  await after();
  console.log(`[upload name] biz=${businessId} #${doc.id} named ${kind}${doc.kind ? ` (was ${doc.kind})` : ""}`);
  const now = await rowNow(businessId, doc.id, row);
  return { before: row, after: now, wrote: doc.kind !== kind, changed: doc.kind !== kind ? [{ field: "kind", before: String(doc.kind ?? ""), after: kind }] : [], said: lines.join("\n") };
}

/** What the trade tells Claude about a file of a kind, each time it is named: a rent roll's tenants, a Word file not yet a form. */
async function afterNamed(businessId: number, kind: string, doc: Doc): Promise<string> {
  const m = await import("../rentRollTenants");
  if (kind !== m.RENT_ROLL_KIND) return (await import("../docWork")).wordFileNotAFormNote(businessId, doc.id);
  return doc.propertyId ? m.rentRollTenantsNote(businessId, { documentId: doc.id, fileName: doc.fileName, propertyId: doc.propertyId }) : m.rentRollUnfiledNote({ documentId: doc.id, fileName: doc.fileName });
}

// ── Filing a file (the old file_document, an upload) ─────────────────────────────

/** A building on his books by its #id (every building, managed or not); not on file is said with the buildings there are. */
async function buildingOf(businessId: number, id: number): Promise<{ id: number; address: string }> {
  const { listProperties } = await import("../deals");
  let all: Array<{ id: number; address: string }>;
  try { all = (await listProperties(businessId)) as Array<{ id: number; address: string }>; }
  catch { return refuse("Your buildings could not be read just now, so nothing was filed. Ask again in a moment."); }
  const p = all.find((x) => x.id === id);
  if (!p) refuse([`There is no building #${id} on your books. Nothing was filed.`, ...all.map((x) => `- #${x.id} ${x.address}`)].join("\n"));
  return p!;
}

const FILE_FORM = {
  label: z.string().trim().min(1).max(200).optional().describe("His own name for the file, as he says it (its original name stays on screen beside it)."),
  propertyId: z.number().int().positive().optional().describe("The building it is filed under, by #id (any building on his books, managed or not)."),
  address: z.string().trim().min(1).max(300).optional().describe("The building it is filed under by its street address, when he gives no #id: the building on file at that address and town; one only like it is asked about; one not on file is put on file."),
  city: z.string().trim().min(1).max(120).optional().describe("That building's town, with address."),
  newBuilding: z.boolean().optional().describe("true ONLY when he answers that the address is a DIFFERENT building from the one(s) on file he was asked about."),
  dealId: z.number().int().positive().optional().describe("A deal it is for, by #id: filed under that deal's building, where every deal on the building reads it."),
};

/**
 * A FILE NAMED AND FILED (op file): his name for it, the building it is under (by #id, or the deal's building), through the
 * upload's store. A rent roll filed under its building says who is on file there; a file under a building with a listing's
 * list open is marked on it when it is one of the items; the deals in play at that building are the turn's work.
 */
async function fileUpload(businessId: number, row: RecordRow, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const label = typeof patch.label === "string" ? patch.label.trim() : "";
  if (!label && patch.propertyId == null && patch.address == null && patch.dealId == null) refuse(`Nothing was filed: no name, building or deal was passed.\n\n${forClaude("op file takes label (the name he gives the file), propertyId (or the building's address with city), or dealId. If his words do not say, ask him.")}`);
  const doc = await docOf(businessId, row.id);
  const { getDeal } = await import("../deals");
  const deal = typeof patch.dealId === "number" ? await getDeal(businessId, patch.dealId) : null;
  if (typeof patch.dealId === "number" && !deal) refuse(`There is no deal #${patch.dealId}. Nothing was filed.`);
  let propertyId: number | null = null;
  let where = "";
  if (typeof patch.propertyId === "number") {
    const p = await buildingOf(businessId, patch.propertyId);
    propertyId = p.id;
    where = ` under **${p.address}**`;
  } else if (typeof patch.address === "string") {
    // BY ITS ADDRESS (the building's own address match, propertyOps.ts settleBuilding): the building kept at that address and
    // town; one only like it is asked about, each with its #id, and nothing is filed until he answers (propertyId, or
    // newBuilding true); an address like none on file is put on file, in this same change.
    const { settleBuilding } = await import("./propertyOps");
    const p = await settleBuilding(businessId, { address: patch.address, city: patch.city, newBuilding: patch.newBuilding }, ctx.reason, "Nothing was filed.");
    propertyId = p!.id;
    where = ` under **${p!.address}**${p!.made ? " (put on file as a new building)" : ""}`;
  } else if (deal) {
    // On a deal: under the deal's own building, where the deal's documents read his files.
    if (!deal.propertyId) refuse(`**${deal.title}** has no building on file, so **${doc.fileName}** could not be put on it. Nothing was filed.\n\n${forClaude(`change_record {"kind":"deal","targetId":${deal.id},"op":"update","patch":{"propertyId":<the building's #id>}} puts the deal's building on file; then op file on file #${doc.id} with dealId ${deal.id}.`)}`);
    const p = await buildingOf(businessId, deal.propertyId!);
    propertyId = p.id;
    where = ` on **${deal.title}**, under **${p.address}**`;
  }
  await writeBusinessDocument(businessId, doc.id, { ...(label ? { label } : {}), ...(propertyId ? { propertyId } : {}) });
  const lines: string[] = [];
  const named = label || (doc.label ?? "").trim();
  lines.push(`${label ? `**${doc.fileName}** is now "${label}"${where}.` : `**${doc.fileName}** is now filed${where}.`}${named ? ` Ask for it by that name, or put it in a packet: "build the move-in packet with ${named} and ...".` : ""}`);
  // A rent roll filed under its building: who is on file there and how its other tenants are set up (Bug 398).
  const rr = await import("../rentRollTenants");
  if (propertyId && doc.kind === rr.RENT_ROLL_KIND) {
    lines.push(await rr.rentRollTenantsNote(businessId, { documentId: doc.id, fileName: doc.fileName, propertyId }).catch((e: unknown) => {
      backgroundWriteFailed("who is on file at the rent roll's building", e);
      return "Who is on file at this building, against this rent roll, could not be read just now.";
    }));
  }
  if (propertyId != null) {
    // A FILE FILED ON A BUILDING COUNTS THAT BUILDING'S DEALS IN PLAY AS WORKED ON (Flow 5, 10-15), by typed ids.
    const { listDeals } = await import("../deals");
    for (const d of (await listDeals(businessId).catch((e) => { console.error(`[upload file] biz=${businessId}: the building's deals could not be read to mark them worked on: ${(e as Error)?.message}`); return []; }))) {
      if (d.propertyId === propertyId && dealOpen(d as never)) workedOnDeal(businessId, d.id);
    }
    // Filed under a building with a listing's list open: the item it is, marked (New feature 68).
    const { markFiledDocument } = await import("../listingIntake");
    const marked = await markFiledDocument({ id: businessId, name: "" }, doc.id).catch((e: unknown) => {
      console.error(`[upload file] biz=${businessId} file #${doc.id} could not be marked on the listing's checklist: ${(e as Error)?.message ?? e}`);
      return { line: "\n\nThe listing's checklist could not be ticked for this file just now.", ticked: null };
    });
    if (marked.line) lines.push(marked.line.trim());
  }
  if (deal) workedOnDeal(businessId, deal.id);
  const now = await rowNow(businessId, doc.id, row);
  return {
    before: row, after: now, 
    changed: [...(label ? [{ field: "label", before: String(doc.label ?? ""), after: label }] : []), ...(propertyId ? [{ field: "propertyId", before: String(doc.propertyId ?? ""), after: String(propertyId) }] : [])],
    said: lines.join("\n\n"),
  };
}

// ── Several files named in one call (the old name_files took a list) ─────────────

const NAME_EACH_FORM = {
  files: z.array(z.object({ fileId: z.number().int().positive().describe("The file's #id."), ...NAME_FORM }).strict()).min(1)
    .describe("Every file he sent, each by its #id with what it is (and its facts, as op name takes them)."),
};

/**
 * SEVERAL FILES NAMED IN ONE CALL, ONE CHANGE (op name_each): each file named exactly as op name names one, in order, in the
 * one change set of the call, so one undo puts every name back; a file that is refused refuses the call, and nothing of it
 * is kept. Any number of files.
 */
async function nameEach(businessId: number, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const files = patch.files as Array<{ fileId: number; kind: string; facts?: Record<string, unknown> }>;
  const said: string[] = [];
  const changed: Applied["changed"] = [];
  for (const f of files) {
    const p = await UPLOAD_STORE.get(businessId, f.fileId);
    if (!p) refuse(`There is no file #${f.fileId} of yours on file. Nothing was named.`);
    const r = await nameFile(businessId, rowOfProjection(UPLOAD, p!), { kind: f.kind, ...(f.facts ? { facts: f.facts } : {}) }, ctx);
    if (r.said) said.push(r.said);
    changed.push(...r.changed.map((c) => ({ ...c, field: `#${f.fileId} ${c.field}` })));
  }
  const label = `${files.length} file${files.length === 1 ? "" : "s"}`;
  return { before: { id: 0, label, fields: {} }, after: { id: 0, label, fields: {} }, changed, said: said.join("\n") };
}

export const UPLOAD_OPS: Record<string, OpSpec> = {
  name: {
    effect: "internal", form: NAME_FORM, fields: ["kind", "facts"], notOnCard: ["facts"],
    fieldsSaid: `kind, facts`,
    describe: `what this file is, as you read it (kind, exactly one of these names: ${KINDS_SAID}), with facts for a brochure or an application. The kind is stored on the file, and what the trade does with that kind of file runs once. The facts are said back as passed and kept nowhere, not on the file, its property or a listing: to keep a figure of a brochure, write it typed to its property or listing with change_record`,
    example: { say: "(a rent roll he just sent, file #303)", patch: { kind: "rent_roll" } },
    // The same kind again runs too: what follows from that kind is said again (a rent roll's tenants, a Word file not a form).
    saysAlready: true,
    // A market report named is read in the background (index.ts onDocument): its card follows that read.
    readsFiles: (row, patch) => (patch.kind === "market_export" && row ? [row.id] : []),
    run: (biz, row, patch, ctx) => nameFile(biz, row!, patch, ctx),
  },
  name_each: {
    effect: "internal", noTarget: true, form: NAME_EACH_FORM, notOnCard: ["files"],
    fieldsSaid: `files [{fileId, kind, facts}]`,
    describe: "several files he sent named in one call, as one change (files: each by fileId with its kind, one of op name's names, and facts as op name takes them)",
    example: { say: "(three files he just sent: #301, #302, #303)", patch: { files: [{ fileId: 301, kind: "rent_roll" }, { fileId: 302, kind: "lease" }, { fileId: 303, kind: "brochure" }] } },
    readsFiles: (_row, patch) => ((patch.files ?? []) as Array<{ fileId: number; kind: string }>).filter((f) => f.kind === "market_export").map((f) => f.fileId),
    run: (biz, _row, patch, ctx) => nameEach(biz, patch, ctx),
  },
  file: {
    effect: "internal", form: FILE_FORM, fields: ["label", "propertyId", "address", "city", "newBuilding", "dealId"], notOnCard: ["newBuilding"],
    describe: "file it: his own name for it (label), the building it is filed under (propertyId, or its address with city), or a deal it is for (dealId: filed under that deal's building); its original name stays",
    example: { say: "call that the Harrison lease and file it under 1400 Harrison", patch: { label: "the Harrison lease", propertyId: 12 } },
    run: (biz, row, patch, ctx) => fileUpload(biz, row!, patch, ctx),
  },
};
