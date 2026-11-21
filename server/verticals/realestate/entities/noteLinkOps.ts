/**
 * HIS NOTES ON A BROKERAGE: THE NOTE'S DOOR, WITH ITS TIES TO THE TRADE'S RECORDS (rebuilt on the descriptions, 10-18; the
 * realtor's #3555 and #3762). A note he keeps (remember) is filed under one person or one building; op link ties it as well
 * to a deal, a client search, a tenant or a building, by their record ids, never by a name, and op unlink unties it. A tied
 * note shows wherever that record is read (the deal's status, the client's needs, the tenant's lease). The note's own words
 * are never changed here; its ties are rows of their own (noteLinks, step 6; noteLinks.ts writes them). Nothing is sent.
 *
 * The horizontal note door (records/horizontal.ts) with this trade's two ops over it: a trade's entry takes the horizontal
 * entry's place (records/registry.ts).
 */
import { z } from "zod";
import { notes, properties } from "../../../../drizzle/schema";
import { NOTE } from "../../../entities/horizontal/note";
import { PROPERTY } from "./property";
import { dealRec } from "./dealWrites";
import type { Applied, OpSpec, Patch, RecordRow } from "../../../records/types";
import type { DoorOverlay } from "../../../records/doors";
import { noteDoor } from "../../../records/noteDoor";
import { RefusedWrite, rowOf } from "../../../entities/store";
import { NOTE_ON_ANY_CONTACT } from "../../../whichOne";
import { addNoteLinks, linksOfNote, removeNoteLinks, sameLink, type NoteLink } from "../noteLinks";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const ID = z.number().int().positive();
const TIES = {
  dealId: ID.optional().describe("A deal's #id."),
  searchId: ID.optional().describe("A client search's #id."),
  tenancyId: ID.optional().describe("A tenant's #id."),
  propertyId: ID.optional().describe("A building's #id."),
};

/** Each record named, on file, as a tie and how it is said; refused when one is not on file (nothing tied). */
async function tiesOf(businessId: number, patch: Patch): Promise<{ add: NoteLink[]; said: string[] }> {
  const add: NoteLink[] = [], said: string[] = [];
  if (typeof patch.dealId === "number") {
    // A deal of any kind, through the contract that covers it.
    const d = await dealRec(businessId, patch.dealId);
    if (!d) refuse(`There is no deal #${patch.dealId}. Nothing was tied.`);
    add.push({ dealId: patch.dealId }); said.push(`the deal **${d!.title}**`);
  }
  if (typeof patch.searchId === "number") {
    const { SEARCH_STORE } = await import("./index");
    const s = await SEARCH_STORE.get(businessId, patch.searchId);
    if (!s) refuse(`There is no client search #${patch.searchId}. Nothing was tied.`);
    add.push({ searchId: patch.searchId }); said.push(`the client search ${String(s!.facts.label ?? s!.label)}`);
  }
  if (typeof patch.tenancyId === "number") {
    const t = await (await import("../tenancyStore")).tenancyById(businessId, patch.tenancyId);
    if (!t) refuse(`There is no tenant #${patch.tenancyId}. Nothing was tied.`);
    add.push({ tenancyId: patch.tenancyId }); said.push(`the tenant ${t!.tenantName}`);
  }
  if (typeof patch.propertyId === "number") {
    const b = await rowOf<typeof properties.$inferSelect>(PROPERTY, businessId, patch.propertyId);
    if (!b) refuse(`There is no building #${patch.propertyId}. Nothing was tied.`);
    add.push({ propertyId: patch.propertyId }); said.push(`the building ${b!.address}`);
  }
  if (!add.length) refuse("Nothing was tied: no deal, client search, tenant or building was given, by #id.");
  return { add, said };
}

async function tie(businessId: number, row: RecordRow | null, patch: Patch, untie: boolean): Promise<Applied> {
  // The note through its contract (a note he keeps: active or archived; never a page).
  const note = row ? await rowOf<typeof notes.$inferSelect>(NOTE, businessId, row.id) : null;
  if (!note || note.status !== "active") refuse("That note is not on file. Nothing was tied.");
  const { add, said } = await tiesOf(businessId, patch);
  const had = (await linksOfNote(businessId, note!.id)).map((x) => x.link);
  const next = untie ? had.filter((l) => !add.some((a) => sameLink(a, l))) : [...had, ...add.filter((a) => !had.some((l) => sameLink(a, l)))];
  const { inOneTransaction } = await import("../../../tenant");
  await inOneTransaction(businessId, () => (untie ? removeNoteLinks(businessId, note!.id, add) : addNoteLinks(businessId, note!.id, add)));
  const before = row!;
  return {
    before, after: before, changed: [{ field: "ties", before: String(had.length), after: String(next.length) }],
    said: untie
      ? `"${note!.body}" is no longer on ${said.join(" and ")}. The note itself stays.`
      : `"${note!.body}" is on ${said.join(" and ")} now, and shows whenever ${said.length === 1 ? "it is" : "either is"} opened. Nothing was sent.\n\n${NOTE_ON_ANY_CONTACT}`,
  };
}

export const NOTE_LINK_OPS: Record<string, OpSpec> = {
  link: {
    effect: "internal", form: TIES,
    describe: "tie a note he keeps to a deal, a client search, a tenant or a building (each by #id): it shows wherever that record is read",
    example: { say: "keep that note on the Bayfront deal and on Dana's search too", patch: { dealId: 41, searchId: 1400 } },
    run: (biz, row, patch) => tie(biz, row, patch, false),
  },
  unlink: {
    effect: "internal", form: TIES,
    describe: "untie a note from a deal, a client search, a tenant or a building (the note stays)",
    example: { say: "take that note off the Bayfront deal", patch: { dealId: 41 } },
    run: (biz, row, patch) => tie(biz, row, patch, true),
  },
};

/** The note's door on a brokerage: the horizontal one with its ties. */
export const NOTE_DOOR: DoorOverlay = { ...noteDoor, ops: { ...(noteDoor.ops ?? {}), ...NOTE_LINK_OPS } };
