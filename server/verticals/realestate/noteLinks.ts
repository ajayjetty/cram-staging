/**
 * A NOTE ON A DEAL AND ON A CLIENT SEARCH (the realtor's ask, 10-12 9:00 PM, #3555: a finding kept on a listing's deal and
 * on a buyer's search, both). A note he keeps (remember) is filed under one person or one building; the note's op link
 * (entities/noteLinkOps.ts) ties it as well to a deal, a client search, a tenant or a building, by their record ids, never
 * by a name: each tie a row of its own (step 6, 10-19: noteLinks, a real foreign key to the record; it was a JSON list on
 * the note's row). An untie is marked removed, never deleted. A linked note shows wherever the record is read: the deal's
 * panel and its status, the client's panel on Clients. Nothing is sent.
 */
import { eq, type SQL } from "drizzle-orm";
import { inList } from "../../inList";
import { noteLinks, notes } from "../../../drizzle/schema";
import { addChild, markChildren, readChildren, type ChildTable } from "../../entities/childRows";
import { rowsOf } from "../../entities/store";

/** A tenancy and a building too, by id (the realtor's #3762, 10-15). */
/** A contact and a space too (the knowledge feed, 0130). */
export type NoteLink = { dealId: number } | { searchId: number } | { tenancyId: number } | { propertyId: number } | { contactId: number } | { listingId: number };

const LINK_ROWS: ChildTable = { table: noteLinks, parent: noteLinks.noteId, business: noteLinks.businessId, position: noteLinks.position, removedAt: noteLinks.removedAt };
type LinkRow = typeof noteLinks.$inferSelect;

/** A tie row as a link. Pure. */
function linkOf(r: LinkRow): NoteLink {
  if (r.dealId != null) return { dealId: r.dealId };
  if (r.searchId != null) return { searchId: r.searchId };
  if (r.tenancyId != null) return { tenancyId: r.tenancyId };
  if (r.contactId != null) return { contactId: r.contactId };
  if (r.listingId != null) return { listingId: r.listingId };
  return { propertyId: r.propertyId! };
}

export const sameLink = (a: NoteLink, b: NoteLink) => ("dealId" in a && "dealId" in b && a.dealId === b.dealId) || ("searchId" in a && "searchId" in b && a.searchId === b.searchId)
  || ("tenancyId" in a && "tenancyId" in b && a.tenancyId === b.tenancyId) || ("propertyId" in a && "propertyId" in b && a.propertyId === b.propertyId)
  || ("contactId" in a && "contactId" in b && a.contactId === b.contactId) || ("listingId" in a && "listingId" in b && a.listingId === b.listingId);

/** The ties of one note, in their order, each with its row's id. */
export async function linksOfNote(businessId: number, noteId: number): Promise<Array<{ id: number; link: NoteLink }>> {
  return (await readChildren<LinkRow>(LINK_ROWS, businessId, [noteId])).map((r) => ({ id: r.id, link: linkOf(r) }));
}

/** These ties put on a note (each one it does not have yet). */
export async function addNoteLinks(businessId: number, noteId: number, add: NoteLink[]): Promise<void> {
  const had = (await linksOfNote(businessId, noteId)).map((x) => x.link);
  for (const l of add) if (!had.some((h) => sameLink(h, l))) await addChild(LINK_ROWS, businessId, noteId, l);
}

/** These ties taken off a note: marked removed, never deleted. */
export async function removeNoteLinks(businessId: number, noteId: number, off: NoteLink[]): Promise<void> {
  await markChildren(LINK_ROWS, businessId, (await linksOfNote(businessId, noteId)).filter((x) => off.some((o) => sameLink(o, x.link))).map((x) => x.id));
}

/** The active notes of this business linked to a deal or to a client search, oldest first. A failed read throws: it is never none (G8, 10-17). */
export async function linkedNotes(businessId: number, to: NoteLink): Promise<Array<{ id: number; body: string }>> {
  // The ties through the tie's contract (none taken off), by the record's typed id; the notes through the note's contract.
  const { NOTE, NOTE_LINK } = await import("../../entities/horizontal/note");
  const by = "dealId" in to ? { dealId: [to.dealId] } : "searchId" in to ? { searchId: [to.searchId] } : "tenancyId" in to ? { tenancyId: [to.tenancyId] }
    : "contactId" in to ? { contactId: [to.contactId] } : "listingId" in to ? { listingId: [to.listingId] } : { propertyId: [to.propertyId] };
  const tied = Array.from(new Set((await rowsOf<typeof noteLinks.$inferSelect>(NOTE_LINK, businessId, by)).map((l) => l.noteId)));
  if (!tied.length) return [];
  return (await rowsOf<typeof notes.$inferSelect>(NOTE, businessId, { status: ["active"] }, { where: [inList(notes.id, tied)] }))
    .sort((a, b) => a.id - b.id).map((n) => ({ id: n.id, body: n.body }));
}
