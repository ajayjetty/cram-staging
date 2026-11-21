/**
 * THE OWNER'S KNOWLEDGE FEED. He talks, types or sends a photo ("add this to my
 * knowledge"); it is kept as a dated, typed entry on the notes he already keeps (no second store), tied to his records by id, and
 * only what he approves is ever used for anything that goes out.
 *
 *  - KEEP: Claude reads the entry and passes its typed facts: his words whole, a one-line summary, how it came in, its kind, its
 *    use (private, internal, publishable), its sensitivity flags and the records it is about, each by #id. Code stores them; no
 *    word of his is read by code to decide anything. A flagged entry is never publishable without his own per-entry
 *    override; the database refuses it too (notes_publishable_ck).
 *  - A PHOTO: the one he sent stays as it is, his only; a copy for public use is made with its location and every other camera
 *    detail taken out (photoClean.ts).
 *  - CHANGE: new words, a new summary, kind, flags or ties are a new version (the old one archived, pointing at it); his use of it
 *    (private, internal, publishable) is set on the entry itself, with who said yes and when.
 *  - DELETE: his own delete erases the entry's words and photo for good (its words, summary, extras,
 *    every version, the photo files, the search index, its lines on the record of changes, and every draft that used it); a bare
 *    row "deleted by you on <date>" stays so what pointed at it still does; what already went out that used it is named to him.
 * Shared code: every business has it (horizontal); the records it ties to are the shared schema's tables.
 */
import { optionalRead } from "./notRead";
import { and, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { chatMessages, chatThreads, chatTraces, dashboardFeed, draftActions, drafts, jobs, mediaAssets, noteLinks, noteTurns, notes, socialPosts } from "../drizzle/schema";
import {
  KNOWLEDGE_KINDS, KNOWLEDGE_MEDIA, KNOWLEDGE_USAGES, NOTE, NOTE_STORE, SENSITIVITY_FLAGS, SENSITIVITY_KEYS,
  type KnowledgeUsage, type SensitivityFlag,
} from "./entities/horizontal/note";
import { madeRow, RefusedWrite, rowsOf, storeFor } from "./entities/store";
import { addChild, readChildren, type ChildTable } from "./entities/childRows";
import { inOneTransaction } from "./tenant";
import { safeZone, wallClockToUtc, zoneParts } from "./timezone";

import { KNOWLEDGE_LINK_KINDS } from "../shared/knowledge";
export { PRIVACY_PROMISE, MORNING_ASK, KNOWLEDGE_LINK_KINDS } from "../shared/knowledge";

/** What each use is called on his screen. */
export const USAGE_WORDS: Record<KnowledgeUsage, string> = { private: "private", internal: "internal", publishable: "approved for public use" };

/** The records an entry can be tied to, by kind, with the noteLinks column each is kept in and the stores that name it. */
export type KnowledgeLinkKind = typeof KNOWLEDGE_LINK_KINDS[number];
export type KnowledgeLink = { kind: KnowledgeLinkKind; id: number };
const LINK_COLUMN: Record<KnowledgeLinkKind, "propertyId" | "listingId" | "contactId" | "dealId" | "searchId" | "tenancyId"> = {
  property: "propertyId", listing: "listingId", contact: "contactId", deal: "dealId", search: "searchId", tenancy: "tenancyId",
};
const LINK_STORES: Record<KnowledgeLinkKind, string[]> = {
  property: ["property"], listing: ["market_listing"], contact: ["contact"], deal: ["deal", "listing"], search: ["client_search"], tenancy: ["tenancy"],
};
const LINK_WORD: Record<KnowledgeLinkKind, string> = { property: "the building", listing: "the space", contact: "", deal: "the deal", search: "the client search", tenancy: "the tenant" };

const LINK_ROWS: ChildTable = { table: noteLinks, parent: noteLinks.noteId, business: noteLinks.businessId, position: noteLinks.position, removedAt: noteLinks.removedAt };

type NoteRow = typeof notes.$inferSelect;
type LinkRow = typeof noteLinks.$inferSelect;

/** One value he gave that is no column of its own, typed. */
export type KnowledgeExtra = { key: string; value: string | number | boolean | null; unit?: string | null; raw?: string | null };

export type KeepInput = {
  words?: string | null;
  summary: string;
  medium: (typeof KNOWLEDGE_MEDIA)[number];
  kind: string;
  usage: KnowledgeUsage;
  /** Every flag Claude found reading it; an empty list when none. Required: an entry is never kept unread. */
  sensitivity: SensitivityFlag[];
  links?: KnowledgeLink[];
  photo_id?: number | null;
  /** A document of his he says to keep in his knowledge, by its file #id (D8): on the Knowledge shelf while this entry stands. */
  document_id?: number | null;
  extras?: KnowledgeExtra[];
  /** His own explicit word to make a flagged entry public anyway. */
  override?: boolean;
};

async function dbOrThrow() {
  const { getDb } = await import("./db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}

/** The flags as their columns, all ten (a flag not passed is false). Pure. */
export function flagColumns(flags: readonly SensitivityFlag[]): Record<string, boolean> {
  return Object.fromEntries(SENSITIVITY_KEYS.map((k) => [SENSITIVITY_FLAGS[k].column, flags.indexOf(k) >= 0]));
}

/** The flags set on a row. Pure. */
export function flagsOf(row: Record<string, unknown>): SensitivityFlag[] {
  return SENSITIVITY_KEYS.filter((k) => row[SENSITIVITY_FLAGS[k].column] === true);
}

/** Why this use cannot be set, or null: publishable needs the entry read, no flag or his override. Pure. */
export function usageFault(usage: KnowledgeUsage, flags: readonly SensitivityFlag[], override: boolean, read: boolean): string | null {
  if (usage !== "publishable") return null;
  if (!read) return "it has not been read for what is sensitive in it yet: pass sensitivity with every flag that fits (an empty list when none).";
  if (flags.length && !override) return `it is marked ${flags.map((f) => SENSITIVITY_FLAGS[f].words).join(", ")}, so it is never used publicly unless he says, for this entry, to use it anyway (then pass override true).`;
  return null;
}

/** Extras as kept: {key: {value, unit, raw}}, each key once (the last given). Pure. */
export function extrasOf(list: readonly KnowledgeExtra[] | undefined): NoteRow["extras"] {
  if (!list?.length) return null;
  const out: NonNullable<NoteRow["extras"]> = {};
  for (const e of list) {
    const key = String(e.key ?? "").trim();
    if (!key) continue;
    out[key] = { value: e.value ?? null, unit: e.unit ?? null, raw: e.raw ?? null };
  }
  return Object.keys(out).length ? out : null;
}

/** How a record is said ("the space 200D at 659 Broadway", "the building 659 Broadway"), through its own store; null when not on file. */
async function recordName(businessId: number, kind: KnowledgeLinkKind, id: number): Promise<string | null> {
  for (const s of LINK_STORES[kind]) {
    // The kind's store through the registry of every contract, so a trade's kind (a space: market_listing) is found even before its
    // contracts were first loaded (the owner 10-25: "Redwood signed 100A" could be tied to the deal but not to the 100A space).
    const store = storeFor(s) ?? await (async () => { const { allEntities } = await import("./entities/registry"); const c = (await allEntities()).get(s); return c ? (await import("./entities/store")).storeOf(c as never) : null; })();
    const r = await store?.get(businessId, id).catch((e) => optionalRead("get (an empty answer is used in its place)", e) ?? null);
    if (!r) continue;
    const label = String(r.label ?? "").trim();
    // A space by its label, which carries its suite (marketListing.ts spaceName): never the suite again before it.
    if (kind === "listing") return `the space ${label}`;
    return [LINK_WORD[kind], label].filter(Boolean).join(" ") || `${kind} #${id}`;
  }
  return null;
}

/** Each record named, on file, with how it is said; a record not on file is refused (nothing kept). */
async function linksOnFile(businessId: number, links: readonly KnowledgeLink[]): Promise<Array<KnowledgeLink & { name: string }> | { refused: string }> {
  const out: Array<KnowledgeLink & { name: string }> = [];
  for (const l of links) {
    if ((KNOWLEDGE_LINK_KINDS as readonly string[]).indexOf(l.kind) < 0) return { refused: `a tie is to a building, space, contact, deal, client search or tenant; "${l.kind}" is none of them.` };
    if (out.some((o) => o.kind === l.kind && o.id === l.id)) continue;
    const name = await recordName(businessId, l.kind, Number(l.id));
    if (name == null) return { refused: `there is no ${l.kind} #${l.id} on file. Find the record first (its #id is in a tool's result), or leave the tie out.` };
    out.push({ ...l, name });
  }
  return out;
}

/** One photo of his library by its #id, or null. */
async function photoOf(businessId: number, id: number): Promise<typeof mediaAssets.$inferSelect | null> {
  const db = await dbOrThrow();
  const [row] = await db.select().from(mediaAssets).where(and(eq(mediaAssets.businessId, businessId), eq(mediaAssets.id, id), isNull(mediaAssets.removedAt))).limit(1);
  return row ?? null;
}

/**
 * THE PHOTO'S PUBLIC COPY: his photo read, its location and camera details taken out (photoClean.ts), kept as a photo of its own
 * beside the original. Null with why when it cannot be made (a format not cleaned here, a file that could not be read).
 */
async function makePublicCopy(businessId: number, photo: typeof mediaAssets.$inferSelect, bytes: Buffer): Promise<{ id: number } | { why: string }> {
  const { storagePut } = await import("./storage");
  const { publicCopy } = await import("./photoClean");
  const clean = publicCopy(bytes);
  if (!clean) return { why: "its format cannot be cleaned here (a JPEG, PNG or WebP can)" };
  const { ENV } = await import("./_core/env");
  const ext = clean.mime === "image/png" ? "png" : clean.mime === "image/webp" ? "webp" : "jpg";
  let stored: { key: string; url: string };
  try { stored = await storagePut(`knowledge/${businessId}/public-${photo.id}.${ext}`, clean.bytes, clean.mime, { bucket: ENV.supabaseMediaBucket }); } catch { return { why: "the copy could not be stored just now" }; }
  const { insertMediaAsset } = await import("./db");
  try {
    const row = await insertMediaAsset({ businessId, kind: "photo", url: stored.url, storageKey: stored.key, mime: clean.mime, sizeBytes: clean.bytes.length, uploadedVia: "knowledge", status: "ready" } as never);
    return { id: row.id };
  } catch (e) {
    console.error(`[knowledge] biz=${businessId} the public copy of photo #${photo.id} was not kept: ${(e as Error)?.message ?? e}`);
    const { storageRemove } = await import("./storage");
    await storageRemove(stored.key).catch((e) => optionalRead("storageRemove (an empty answer is used in its place)", e) ?? false);
    return { why: "the copy could not be kept just now" };
  }
}

/** How long a link to one of his private photos opens it, in seconds. */
export const PRIVATE_PHOTO_LINK_SECONDS = 600;

/**
 * HIS ORIGINAL, MADE PRIVATE: its file is moved from the
 * media bucket (public addresses) to the private documents bucket, the public object is taken out, and its row says so (privateAt)
 * and keeps no public address. Shown only through a short-lived signed link (privatePhotoLink). Returns why when it could not be.
 */
async function makeOriginalPrivate(businessId: number, photo: typeof mediaAssets.$inferSelect, bytes: Buffer): Promise<{ key: string } | { why: string }> {
  // Stored private already (every photo he sends or adds, from 0178): it is marked as his knowledge's original (keptAt), nothing moved.
  if (photo.privateAt != null && photo.storageKey) {
    if (photo.keptAt == null) await (await dbOrThrow()).update(mediaAssets).set({ keptAt: new Date() } as never).where(and(eq(mediaAssets.businessId, businessId), eq(mediaAssets.id, photo.id)));
    return { key: photo.storageKey };
  }
  const { storagePut, storageRemove } = await import("./storage");
  const { ENV } = await import("./_core/env");
  // rule4-ok: the stored copy's content type when the file kept none, its bytes as they are; never stored as his value
  const mime = photo.mime ?? "image/jpeg";
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/gif" ? "gif" : "jpg";
  let stored: { key: string };
  try { stored = await storagePut(`knowledge/${businessId}/original-${photo.id}.${ext}`, bytes, mime, { bucket: ENV.supabaseDocsBucket }); } catch { return { why: "it could not be moved to private storage just now" }; }
  const db = await dbOrThrow();
  await db.update(mediaAssets).set({ storageKey: stored.key, url: "", privateAt: new Date(), keptAt: new Date() } as never).where(and(eq(mediaAssets.businessId, businessId), eq(mediaAssets.id, photo.id)));
  if (photo.storageKey) await storageRemove(photo.storageKey).catch((e) => console.error(`[knowledge] biz=${businessId} photo #${photo.id}'s public file was not taken out: ${(e as Error)?.message ?? e}`));
  return { key: stored.key };
}

/** An entry's photo copy, after its usage changed: made (publishable, none yet) or moved to private (no longer publishable). */
async function photoCopyFollowsUsage(businessId: number, entryId: number, originalId: number | null, copyId: number | null, usage: KnowledgeUsage): Promise<void> {
  const db = await dbOrThrow();
  if (usage === "publishable" && originalId != null && copyId == null) {
    const original = await photoOf(businessId, originalId);
    if (!original?.storageKey) return;
    const { storageGetBytes } = await import("./storage");
    const bytes = await storageGetBytes(original.storageKey).catch((e) => optionalRead("storageGetBytes (an empty answer is used in its place)", e) ?? null);
    if (!bytes) { console.error(`[knowledge] biz=${businessId} entry #${entryId}: its photo's file could not be read; no public copy made`); return; }
    const copy = await makePublicCopy(businessId, original, bytes);
    if ("id" in copy) await NOTE_STORE.write(businessId, entryId, {}, { said: "its photo's public copy, for public use", columns: { photoPublicId: copy.id } });
    else console.error(`[knowledge] biz=${businessId} entry #${entryId}: no public copy: ${copy.why}`);
    return;
  }
  if (usage !== "publishable" && copyId != null) {
    const copy = await photoOf(businessId, copyId);
    if (!copy || copy.privateAt != null || !copy.storageKey) return;
    const { storageGetBytes, storageRemove } = await import("./storage");
    const bytes = await storageGetBytes(copy.storageKey).catch((e) => optionalRead("storageGetBytes (an empty answer is used in its place)", e) ?? null);
    if (!bytes) { console.error(`[knowledge] biz=${businessId} entry #${entryId}: its public copy could not be read to move it private`); return; }
    const { storePrivate } = await import("./photoPublic");
    const ext = copy.mime === "image/png" ? "png" : copy.mime === "image/webp" ? "webp" : "jpg";
    // rule4-ok: the stored copy's content type when the file kept none, its bytes as they are; never stored as his value
    const kept = await storePrivate(`knowledge/${businessId}/withdrawn-${copy.id}.${ext}`, bytes, copy.mime ?? "image/jpeg");
    await db.update(mediaAssets).set({ storageKey: kept.key, url: "", privateAt: kept.privateAt } as never).where(and(eq(mediaAssets.businessId, businessId), eq(mediaAssets.id, copy.id)));
    await storageRemove(copy.storageKey).catch((e) => console.error(`[knowledge] biz=${businessId} the public file of copy #${copy.id} was not taken out: ${(e as Error)?.message ?? e}`));
  }
}

/** A short-lived signed link to a private photo, or null when it has no file. */
export async function privatePhotoLink(storageKey: string | null | undefined): Promise<string | null> {
  if (!storageKey) return null;
  const { storageGetSignedUrl } = await import("./storage");
  return storageGetSignedUrl(storageKey, PRIVATE_PHOTO_LINK_SECONDS).catch((e) => optionalRead("storageGetSignedUrl (an empty answer is used in its place)", e) ?? null);
}

/**
 * HIS PRIVATE PHOTOS IN THE CONVERSATION (the feed's rows): each picture of his message that is private is shown through a fresh
 * short-lived signed link, never a stored address. One read for all the rows. Rows with none are returned as they are.
 */
export async function signPrivatePhotos<R extends { metadata?: unknown }>(businessId: number, rows: R[]): Promise<R[]> {
  const ids = Array.from(new Set(rows.flatMap((r) => { const p = (r.metadata as { photos?: unknown } | null)?.photos; return Array.isArray(p) ? p.map(Number).filter(Number.isInteger) : []; })));
  if (!ids.length) return rows;
  // His photos through their contract, the private ones kept.
  const { MEDIA } = await import("./entities/horizontal/media");
  const priv = (await rowsOf<typeof mediaAssets.$inferSelect>(MEDIA, businessId, {}, { where: [inArray(mediaAssets.id, ids), isNotNull(mediaAssets.privateAt)] }));
  if (!priv.length) return rows;
  const links = new Map<number, string | null>();
  for (const p of priv) links.set(p.id, await privatePhotoLink(p.storageKey));
  return rows.map((r) => {
    const m = r.metadata as { photos?: unknown; photoUrls?: Array<{ id: number; url: string; kind?: string }> } | null;
    const photos = Array.isArray(m?.photos) ? m!.photos.map(Number) : [];
    if (!photos.some((id) => links.has(id))) return r;
    const kept = (m?.photoUrls ?? []).filter((u) => !links.has(Number(u.id)));
    const signed = photos.filter((id) => links.get(id)).map((id) => ({ id, url: links.get(id)!, kind: "photo" }));
    return { ...r, metadata: { ...m, photoUrls: [...kept, ...signed] } };
  });
}

/** A day in his zone as [start, end) in UTC, from YYYY-MM-DD. Null when it is not a day. Pure. */
export function dayRange(from: string, to: string, tz: string): { start: Date; end: Date } | null {
  // parse-only: an ISO day's machine form, YYYY-MM-DD
  const day = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").map(Number) : null;
  const a = day(from), b = day(to);
  if (!a || !b) return null;
  const start = wallClockToUtc(a[0], a[1], a[2], 0, 0, tz);
  const endDay = new Date(Date.UTC(b[0], b[1] - 1, b[2] + 1));
  const end = wallClockToUtc(endDay.getUTCFullYear(), endDay.getUTCMonth() + 1, endDay.getUTCDate(), 0, 0, tz);
  return end > start ? { start, end } : null;
}

/** Today in his zone, as YYYY-MM-DD. Pure. */
export function todayIn(tz: string, now: Date = new Date()): string {
  const p = zoneParts(now, tz);
  return `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** A date as he reads it: "Oct 22". Pure. */
export const shortDay = (at: Date | string, tz: string): string => new Date(at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });

// ── Keeping an entry ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export type KeptEntry = { id: number; summary: string; usage: KnowledgeUsage; flags: SensitivityFlag[]; links: Array<KnowledgeLink & { name: string }>; photo: { kept: boolean; publicCopy: boolean; why?: string } | null; repeated?: true };

/**
 * KEEP ONE ENTRY: checked (its use against its flags, every tie on file, the photo his), its photo's public copy made, then the
 * entry and its ties written in one transaction, and made findable by search once it is in.
 */
export async function keepEntry(businessId: number, input: KeepInput, ctx: { userId?: number | null; said?: string }): Promise<KeptEntry | { refused: string }> {
  const summary = String(input.summary ?? "").trim();
  const words = String(input.words ?? "").trim();
  if (!summary) return { refused: "Not kept: summary is needed (one line for what he told)." };
  if (!words && input.photo_id == null && input.document_id == null) return { refused: "Not kept: his words are needed (as he said them), or a photo, or a document." };
  if ((KNOWLEDGE_MEDIA as readonly string[]).indexOf(input.medium) < 0) return { refused: `Not kept: medium is ${KNOWLEDGE_MEDIA.join(", ")}.` };
  if ((KNOWLEDGE_USAGES as readonly string[]).indexOf(input.usage) < 0) return { refused: `Not kept: usage is ${KNOWLEDGE_USAGES.join(", ")}.` };
  if (!Array.isArray(input.sensitivity)) return { refused: "Not kept: sensitivity is needed: every flag that fits after reading it, or an empty list when none does." };
  const flags = Array.from(new Set(input.sensitivity)).filter((f) => SENSITIVITY_KEYS.indexOf(f) >= 0);
  const fault = usageFault(input.usage, flags, !!input.override, true);
  if (fault) return { refused: `Not kept as approved for public use: ${fault} Keep it internal unless he said so.` };
  const links = await linksOnFile(businessId, input.links ?? []);
  if ("refused" in links) return { refused: `Not kept: ${links.refused}` };
  const body = words || summary;

  // The same words already kept and standing: not a second entry.
  const db = await dbOrThrow();
  const [same] = await db.select({ id: notes.id, usage: notes.usage, summary: notes.summary }).from(notes)
    .where(and(eq(notes.businessId, businessId), eq(notes.status, "active"), eq(notes.body, body))).limit(1);
  if (same && same.summary) return { id: same.id, summary: same.summary, usage: same.usage as KnowledgeUsage, flags, links, photo: null, repeated: true };

  // His photo, and its public copy (made before the transaction: the file is written to storage first, its row with the entry's).
  let photo: KeptEntry["photo"] = null;
  let photoPublicId: number | null = null;
  if (input.photo_id != null) {
    const original = await photoOf(businessId, Number(input.photo_id));
    if (!original || original.kind !== "photo") return { refused: `Not kept: there is no photo #${input.photo_id} of his on file. The photo's #id is in his message.` };
    if (!original.storageKey) return { refused: "Not kept: the photo's file could not be read." };
    const { storageGetBytes } = await import("./storage");
    let bytes: Buffer;
    try { bytes = await storageGetBytes(original.storageKey); } catch { return { refused: "Not kept: the photo's file could not be read just now." }; }
    // The original first: private, or nothing is kept (a public original is never left as his knowledge's photo).
    const made = await makeOriginalPrivate(businessId, original, bytes);
    if ("why" in made) return { refused: `Not kept: his photo ${made.why}. Say so; nothing was kept.` };
    // ITS PUBLIC COPY ONLY FOR AN ENTRY APPROVED FOR PUBLIC USE: a private or internal entry's photo has its
    // private original only; a copy is made when the entry is made publishable (changeEntry, below).
    const copy = input.usage === "publishable" ? await makePublicCopy(businessId, original, bytes) : null;
    photoPublicId = copy && "id" in copy ? copy.id : null;
    photo = { kept: true, publicCopy: !!copy && "id" in copy, ...(copy && "why" in copy ? { why: copy.why } : {}) };
  }
  // His document, by its file #id: one of his, on file (D8).
  if (input.document_id != null) {
    const { getBusinessDocumentOf } = await import("./db");
    if (!(await getBusinessDocumentOf(businessId, Number(input.document_id)))) return { refused: `Not kept: there is no file #${input.document_id} of his on file. The file's #id is in his message.` };
  }
  const now = new Date();
  const approved = input.usage === "publishable";
  try {
    const row = await inOneTransaction(businessId, async () => {
      const made = madeRow<NoteRow>(NOTE_STORE, await NOTE_STORE.add(businessId, {
        body, summary, medium: input.medium, kind: String(input.kind ?? "").trim() || "personal", usage: input.usage, status: "active",
        subjectType: "business", subjectKey: "", source: "explicit", ...flagColumns(flags),
      }, {
        said: ctx.said ?? "",
        columns: {
          sensitivityReadAt: now, version: 1, createdBy: ctx.userId ?? null,
          ...(input.photo_id != null ? { photoOriginalId: Number(input.photo_id) } : {}),
          ...(photoPublicId != null ? { photoPublicId } : {}),
          ...(input.document_id != null ? { documentId: Number(input.document_id) } : {}),
          ...(extrasOf(input.extras) ? { extras: extrasOf(input.extras) } : {}),
          ...(approved ? { usageApprovedAt: now, usageApprovedBy: ctx.userId ?? null } : {}),
          ...(approved && flags.length ? { publishOverrideAt: now, publishOverrideBy: ctx.userId ?? null } : {}),
        },
      }));
      for (const l of links) await addChild(LINK_ROWS, businessId, made.id, { [LINK_COLUMN[l.kind]]: l.id });
      return made;
    });
    indexEntry(businessId, row.id, summary, body);
    await markTurn(businessId, [row.id]);
    return { id: row.id, summary, usage: input.usage, flags, links, photo };
  } catch (e) {
    if (e instanceof RefusedWrite) return { refused: `Not kept: ${e.words}` };
    throw e;
  }
}

/** Findable by search at once (as every note is: notes.ts addNote). In the background; a failure is logged as every index write's. */
function indexEntry(businessId: number, id: number, summary: string, body: string): void {
  void (async () => {
    const { indexChunks } = await import("./retrieval/index");
    const { backgroundWriteFailed } = await import("./notRead");
    await indexChunks(businessId, [{ sourceType: "note", sourceId: id, ord: 0, label: summary, text: body }]).catch((e) => backgroundWriteFailed("indexing the knowledge entry for search", e));
  })();
}

/** Whether a notes row is one the trade keeps (a client's saved search), not something he told. */
async function tradeKeeps(businessId: number, row: NoteRow): Promise<boolean> {
  const { ownNoteFor } = await import("./verticalModule");
  return (await ownNoteFor(businessId))(row);
}

// ── Reading entries ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export type EntryShown = {
  id: number; createdAt: Date; day: string; summary: string; words: string; kind: string | null; medium: string | null;
  usage: KnowledgeUsage; usageWords: string; approvedAt: Date | null; flags: SensitivityFlag[]; flagWords: string[];
  links: string[]; photoUrl: string | null; publicPhotoUrl: string | null; version: number; deletedAt: Date | null;
  /** The day he deleted it, in his own zone ("Oct 22"). */ deletedDay: string | null;
};

/**
 * The entries made in [start, end), oldest first, earlier versions left out. AN ENTRY HE DELETED LEAVES EVERY LIST (L125, the owner
 * 10-23: the Knowledge screen still showed "Oct 23: Deleted by you on Oct 23"): its bare row stays on file and is read only
 * with `withDeleted: true`.
 */
export async function entriesBetween(businessId: number, start: Date, end: Date, tz: string, opts: { withDeleted?: boolean } = {}): Promise<EntryShown[]> {
  const rows = await rowsOf<NoteRow>(NOTE, businessId, { status: opts.withDeleted === true ? ["active", "deleted"] : ["active"] }, { where: [gte(notes.createdAt, start), lt(notes.createdAt, end)] });
  // What the trade keeps in the same table (a client's saved search) is not something he told: left out, as Memory leaves it out.
  const { ownNoteFor } = await import("./verticalModule");
  const own = await ownNoteFor(businessId);
  const his = rows.filter((r) => r.status === "deleted" || !own(r));
  return shownOf(businessId, his.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()), tz);
}

/** One entry by its #id, as shown, or null. */
export async function entryById(businessId: number, id: number, tz: string): Promise<EntryShown | null> {
  const rows = await rowsOf<NoteRow>(NOTE, businessId, {}, { where: [eq(notes.id, id)] });
  return (await shownOf(businessId, rows, tz))[0] ?? null;
}

/** Rows as shown: each with its ties by name and its photos' addresses. */
async function shownOf(businessId: number, rows: NoteRow[], tz: string): Promise<EntryShown[]> {
  if (!rows.length) return [];
  const ties = await readChildren<LinkRow>(LINK_ROWS, businessId, rows.map((r) => r.id));
  const photoIds = rows.flatMap((r) => [r.photoOriginalId, r.photoPublicId]).filter((x): x is number => x != null);
  // His photos through their contract (one taken off is not read).
  const { MEDIA } = await import("./entities/horizontal/media");
  const photos = photoIds.length ? await rowsOf<typeof mediaAssets.$inferSelect>(MEDIA, businessId, {}, { where: [inArray(mediaAssets.id, photoIds)] }) : [];
  const urlOf = (id: number | null) => { const p = id == null ? null : photos.find((x) => x.id === id); return p && !p.removedAt && p.url ? p.url : null; };
  // His originals are private: a fresh short-lived signed link each time they are shown, never a stored address.
  const signed = new Map<number, string | null>();
  for (const p of photos) if (p.privateAt != null && !p.removedAt) signed.set(p.id, await privatePhotoLink(p.storageKey));
  const originalOf = (id: number | null) => (id != null && signed.has(id) ? signed.get(id) ?? null : urlOf(id));
  const names = new Map<string, string>();
  for (const t of ties) {
    for (const k of KNOWLEDGE_LINK_KINDS) {
      const id = t[LINK_COLUMN[k]];
      if (id == null || names.has(`${k}:${id}`)) continue;
      // A tie whose record is no longer on file is said plainly, never by its number.
      names.set(`${k}:${id}`, (await recordName(businessId, k, Number(id))) ?? "a record no longer on file");
    }
  }
  return rows.map((r) => {
    const flags = flagsOf(r as unknown as Record<string, unknown>);
    const links = ties.filter((t) => t.noteId === r.id).flatMap((t) => KNOWLEDGE_LINK_KINDS.filter((k) => t[LINK_COLUMN[k]] != null).map((k) => names.get(`${k}:${t[LINK_COLUMN[k]]}`) ?? ""))
      .filter(Boolean);
    // Rule 4: `usage` is NOT NULL (it is never empty); a summary not on file is said so, never filled from his words.
    const usage = r.usage as KnowledgeUsage;
    return {
      id: r.id, createdAt: new Date(r.createdAt), day: shortDay(r.createdAt, tz), summary: r.summary ?? "not on file", words: r.body, kind: r.kind, medium: r.medium,
      usage, usageWords: USAGE_WORDS[usage] ?? usage, approvedAt: r.usageApprovedAt ? new Date(r.usageApprovedAt) : null, flags, flagWords: flags.map((f) => SENSITIVITY_FLAGS[f].words),
      links: Array.from(new Set(links)), photoUrl: originalOf(r.photoOriginalId), publicPhotoUrl: urlOf(r.photoPublicId), version: r.version, deletedAt: r.deletedAt ? new Date(r.deletedAt) : null, deletedDay: r.deletedAt ? shortDay(r.deletedAt, tz) : null,
    };
  });
}

/** An entry in one line, as he reads it (no #id, no field name): its date, what it is, its use, its flags, its ties. Pure. */
export function entryLine(e: EntryShown): string {
  if (e.deletedAt) return `${e.day}: deleted by you on ${e.deletedDay}`;
  const bits = [e.usageWords, ...(e.flagWords.length ? [`marked ${e.flagWords.join(", ")}`] : []), ...(e.links.length ? [`on ${e.links.join(", ")}`] : []), ...(e.photoUrl ? ["with a photo"] : [])];
  return `${e.day}: ${e.summary} (${bits.join("; ")})`;
}

// ── Changing an entry ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Why a change was not made, typed for the screens' own words. */
export type ChangeFault = "not_on_file" | "not_his" | "flagged" | "unread" | "bad_link" | "refused";

export type ChangeInput = {
  words?: string | null; summary?: string | null; kind?: string | null; sensitivity?: SensitivityFlag[] | null;
  links?: KnowledgeLink[] | null; extras?: KnowledgeExtra[] | null; usage?: KnowledgeUsage | null; override?: boolean | null;
};

/** The newest standing version of an entry (following its corrections), or null. */
async function standing(businessId: number, id: number): Promise<NoteRow | null> {
  const db = await dbOrThrow();
  let cur = id;
  for (let hop = 0; hop < 1000; hop++) {
    const [r] = await db.select().from(notes).where(and(eq(notes.businessId, businessId), eq(notes.id, cur))).limit(1);
    if (!r) return null;
    if (r.status === "active") return r;
    if (r.status === "archived" && r.supersededBy) { cur = r.supersededBy; continue; }
    return null;
  }
  return null;
}

/**
 * CHANGE AN ENTRY: new words, summary, kind, flags, ties or extras are a new version (the old one archived, pointing at it, its
 * ties carried); his use of it is set on the newest version, with his yes recorded when it becomes public. Returns the entry as
 * it now stands, or why nothing changed.
 */
export async function changeEntry(businessId: number, id: number, input: ChangeInput, ctx: { userId?: number | null; said?: string; tz: string; /** The words came from his screen, not Claude: the new version is not read for what is sensitive. */ unread?: boolean }): Promise<{ entry: EntryShown; newVersion: boolean } | { refused: string; why: ChangeFault }> {
  const cur = await standing(businessId, id);
  if (!cur) return { refused: `Nothing changed: there is no entry #${id} standing (deleted, or never kept).`, why: "not_on_file" };
  if (await tradeKeeps(businessId, cur)) return { refused: `Nothing changed: #${id} is not something he told (it is a record his trade keeps, such as a client's search); change it where it is kept.`, why: "not_his" };
  const content = input.words != null || input.summary != null || input.kind != null || input.sensitivity != null || input.links != null || input.extras != null;
  const flags = input.sensitivity != null ? Array.from(new Set(input.sensitivity)).filter((f) => SENSITIVITY_KEYS.indexOf(f) >= 0) : ctx.unread && input.words != null ? [] : flagsOf(cur as unknown as Record<string, unknown>);
  const read = !(ctx.unread && input.words != null && input.sensitivity == null) && cur.sensitivityReadAt != null;
  // A new version's words not read by Claude are never public until read: its use is at most internal.
  const asked = (input.usage ?? null) as KnowledgeUsage | null;
  const was = cur.usage as KnowledgeUsage; // Rule 4: the column is NOT NULL
  const usage: KnowledgeUsage = asked ?? (content && !read && was === "publishable" ? "internal" : was);
  const fault = usageFault(usage, flags, !!input.override || (usage === was && cur.publishOverrideAt != null && input.sensitivity == null), read);
  if (fault) return { refused: `Not made public: ${fault}`, why: flags.length && read ? "flagged" : "unread" };
  const now = new Date();
  const goesPublic = usage === "publishable" && (was !== "publishable" || content);
  const useColumns = usage === "publishable"
    ? (goesPublic ? { usageApprovedAt: now, usageApprovedBy: ctx.userId ?? null, ...(flags.length ? { publishOverrideAt: now, publishOverrideBy: ctx.userId ?? null } : {}) } : {})
    : { usageApprovedAt: null, usageApprovedBy: null, publishOverrideAt: null, publishOverrideBy: null };
  let links: Array<KnowledgeLink & { name: string }> | null = null;
  if (input.links != null) {
    const got = await linksOnFile(businessId, input.links);
    if ("refused" in got) return { refused: `Nothing changed: ${got.refused}`, why: "bad_link" };
    links = got;
  }
  try {
    const nextId = await inOneTransaction(businessId, async () => {
      if (!content) {
        const w = await NOTE_STORE.write(businessId, cur.id, { usage }, { said: ctx.said ?? "", columns: useColumns });
        if (!w.ok) throw new RefusedWrite(w.refused ?? "the entry could not be changed");
        return cur.id;
      }
      const body = String(input.words ?? "").trim() || cur.body;
      const made = madeRow<NoteRow>(NOTE_STORE, await NOTE_STORE.add(businessId, {
        body, summary: String(input.summary ?? "").trim() || cur.summary || body, medium: cur.medium, kind: String(input.kind ?? "").trim() || cur.kind || "personal",
        usage, status: "active", subjectType: cur.subjectType, subjectKey: cur.subjectKey, subjectLabel: cur.subjectLabel, source: cur.source, ...flagColumns(flags),
      }, {
        said: ctx.said ?? "",
        columns: {
          version: cur.version + 1, createdBy: cur.createdBy, subjectId: cur.subjectId,
          sensitivityReadAt: read ? (input.sensitivity != null ? now : cur.sensitivityReadAt) : null,
          photoOriginalId: cur.photoOriginalId, photoPublicId: cur.photoPublicId,
          extras: input.extras != null ? extrasOf(input.extras) : cur.extras,
          ...(usage === "publishable" && !goesPublic ? { usageApprovedAt: cur.usageApprovedAt, usageApprovedBy: cur.usageApprovedBy, publishOverrideAt: cur.publishOverrideAt, publishOverrideBy: cur.publishOverrideBy } : useColumns),
        },
      }));
      const w = await NOTE_STORE.write(businessId, cur.id, { status: "archived" }, { said: ctx.said ?? "", op: "new_version", columns: { supersededBy: made.id } });
      if (!w.ok) throw new RefusedWrite(w.refused ?? "the earlier version could not be put aside");
      const ties = links ?? (await readChildren<LinkRow>(LINK_ROWS, businessId, [cur.id])).flatMap((t) => KNOWLEDGE_LINK_KINDS.filter((k) => t[LINK_COLUMN[k]] != null).map((k) => ({ kind: k, id: Number(t[LINK_COLUMN[k]]) })));
      for (const l of ties) await addChild(LINK_ROWS, businessId, made.id, { [LINK_COLUMN[l.kind]]: l.id });
      return made.id;
    });
    if (content) {
      const { removeSource } = await import("./retrieval/index");
      void removeSource(businessId, "note", cur.id).catch(() => {});
      const fresh = await entryById(businessId, nextId, ctx.tz);
      if (fresh) indexEntry(businessId, nextId, fresh.summary, fresh.words);
    }
    // ITS PHOTO'S PUBLIC COPY FOLLOWS ITS USAGE: made when the entry becomes publishable; moved to private
    // when it stops being so (the copy's row kept, nothing deleted).
    if (usage !== was) await photoCopyFollowsUsage(businessId, nextId, cur.photoOriginalId ?? null, cur.photoPublicId ?? null, usage);
    const entry = await entryById(businessId, nextId, ctx.tz);
    await markTurn(businessId, Array.from(new Set([cur.id, nextId])));
    return { entry: entry!, newVersion: content };
  } catch (e) {
    if (e instanceof RefusedWrite) return { refused: `Nothing changed: ${e.words}`, why: "refused" };
    throw e;
  }
}

// ── The turns that held an entry ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * THIS TURN HELD THESE ENTRIES (0131): kept, changed, listed or used them, by ids only, so his delete can erase exactly the turns
 * that carry their words. Outside a turn (a screen's button) nothing is written. A failed write is logged, never stops the work.
 */
export async function markTurn(businessId: number, noteIds: number[]): Promise<void> {
  const { currentTurnId } = await import("./_core/turnScope");
  const turnId = currentTurnId();
  if (!turnId || !noteIds.length) return;
  const { threadColumn } = await import("./_core/threadScope");
  try {
    const db = await dbOrThrow();
    await db.insert(noteTurns).values(noteIds.map((noteId) => ({ businessId, noteId, turnId: turnId.slice(0, 96), threadId: threadColumn() }))).onConflictDoNothing();
  } catch (e) {
    const { backgroundWriteFailed } = await import("./notRead");
    backgroundWriteFailed("noting which turn held the knowledge entry", e);
  }
}

/** Our own turn ids as a Postgres text array literal, each quoted. Pure. */
function textArray(xs: string[]): string {
  // parse-only: escaping our own ids for an array literal (a quote or a backslash in an id)
  return `{${xs.map((x) => `"${x.replace(/["\\]/g, (c) => `\\${c}`)}"`).join(",")}}`;
}

/**
 * THE ENTRY'S OWN WORDS TAKEN OUT OF A TEXT (L124, the owner 10-23: deleting one note blanked six whole turns). Each of its texts (every
 * version's words and summary, as stored) is replaced where it stands, word for word, by `mark`; the rest of the text is kept. The
 * texts are our own stored values, the longest first, so one inside another goes whole; nothing is read for its meaning.
 * Null when none of them is in it. Pure.
 */
export function withoutEntryWords(text: string, texts: string[], mark: string): string | null {
  let out = text, hit = false;
  for (const t of texts) {
    if (!t || out.indexOf(t) < 0) continue;
    out = out.split(t).join(mark);
    hit = true;
  }
  return hit ? out : null;
}
/** The same in a stored JSON value (a card's words): each text as JSON writes it inside a string. Pure. */
export function jsonWithoutEntryWords(v: unknown, texts: string[], mark: string): unknown | null {
  if (v == null) return null;
  const inJson = (t: string) => JSON.stringify(t).slice(1, -1);
  const done = withoutEntryWords(JSON.stringify(v), texts.map(inJson), inJson(mark));
  return done == null ? null : JSON.parse(done);
}
/** An entry's texts to take out: every version's words and summary, trimmed, longest first, each at least a few words long. Pure. */
export function entryTexts(versions: Array<{ body?: string | null; summary?: string | null }>): string[] {
  const all = versions.flatMap((v) => [v.body, v.summary]).map((t) => String(t ?? "").trim()).filter((t) => t.length >= 12);
  return Array.from(new Set(all)).sort((a, b) => b.length - a.length);
}

/**
 * THE CONVERSATION'S COPIES OF HIS WORDS, ERASED: every turn that held the entry, by its id: his
 * message and the answer (the conversation's rows and the feed's), the thread's title when one of those messages named it, the
 * turn's trace and its job's result, and the thread's running summary (made again from what is left). Each says "Deleted by you on
 * <date>". The turn of the delete itself is not one of them. Returns how many rows changed, by place.
 */
async function eraseTurns(businessId: number, turnIds: string[], line: string, texts: string[], noteIds: number[], at: Date): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (!turnIds.length) return out;
  const ids = textArray(turnIds);
  const db = await dbOrThrow();
  const traces = await db.select({ id: chatTraces.id }).from(chatTraces).where(and(eq(chatTraces.businessId, businessId), inArray(chatTraces.turnId, turnIds)));
  const traceIds = `{${traces.map((t) => t.id).join(",")}}`;
  // HIS MESSAGE KEEPS EVERYTHING BUT THE ENTRY'S WORDS; CLAUDE'S REPLY IS TAKEN OUT WHOLE (L124, the owner 10-23: only the note's words
  // go from his message; L124b, the owner's A 10-25: "Replies tied to a deleted note are replaced whole and kept marked; my message
  // keeps everything but the note's words"). His words: the entry's texts replaced by "(deleted by you on <date>)". A reply of the turn
  // (its words, cards and everything they carry) becomes ERASED_REPLY, its row kept and marked with when and which entry; so a
  // paraphrase of the entry goes too, and no word is compared for it. Which turns: those the record ties to the entry (noteTurns).
  const mark = `(${line.charAt(0).toLowerCase()}${line.slice(1)})`;
  const erasedMark = (meta: unknown) => {
    const m = (meta ?? {}) as Record<string, unknown>;
    // Kept: the ids that tie the row to its turn. Taken: every word the reply carried (cards, steps, what was ahead).
    return { ...(m.turnId != null ? { turnId: m.turnId } : {}), ...(m.traceId != null ? { traceId: m.traceId } : {}), ...(m.runId != null ? { runId: m.runId } : {}), erased: { at: at.toISOString(), notes: noteIds } };
  };
  await inOneTransaction(businessId, async () => {
    const tx = await dbOrThrow();
    const msgRows = await tx.select({ id: chatMessages.id, threadId: chatMessages.threadId, role: chatMessages.role, content: chatMessages.content, metadata: chatMessages.metadata }).from(chatMessages)
      .where(and(eq(chatMessages.businessId, businessId), sql`(${chatMessages.metadata}->>'turnId' = any(${ids}::text[]) or (${chatMessages.metadata}->>'traceId')::int = any(${traceIds}::int[]))`));
    const msgs: Array<{ id: number; threadId: number | null }> = [];
    for (const m of msgRows) {
      if (m.role !== "user") {
        if ((m.metadata as { erased?: unknown } | null)?.erased) continue;
        await tx.update(chatMessages).set({ content: ERASED_REPLY, metadata: erasedMark(m.metadata) } as never).where(and(eq(chatMessages.businessId, businessId), eq(chatMessages.id, m.id)));
        msgs.push({ id: m.id, threadId: m.threadId });
        continue;
      }
      const content = withoutEntryWords(String(m.content ?? ""), texts, mark), metadata = jsonWithoutEntryWords(m.metadata, texts, mark);
      if (content == null && metadata == null) continue;
      await tx.update(chatMessages).set({ ...(content != null ? { content } : {}), ...(metadata != null ? { metadata } : {}) } as never).where(and(eq(chatMessages.businessId, businessId), eq(chatMessages.id, m.id)));
      msgs.push({ id: m.id, threadId: m.threadId });
    }
    out.messages = msgs.length;
    const feedRows = await tx.select({ id: dashboardFeed.id, feedType: dashboardFeed.feedType, content: dashboardFeed.content, metadata: dashboardFeed.metadata }).from(dashboardFeed)
      .where(and(eq(dashboardFeed.businessId, businessId), sql`(${dashboardFeed.metadata}->>'turnId' = any(${ids}::text[]) or ${dashboardFeed.metadata}->>'runId' = any(${ids}::text[]) or (${dashboardFeed.metadata}->>'traceId')::int = any(${traceIds}::int[]))`));
    let feed = 0;
    for (const f of feedRows) {
      // The feed's copy of a reply (or of any row the turn wrote besides his message) is taken out whole, as the reply is.
      if (f.feedType !== "user_message") {
        if ((f.metadata as { erased?: unknown } | null)?.erased) continue;
        await tx.update(dashboardFeed).set({ content: ERASED_REPLY, metadata: erasedMark(f.metadata) } as never).where(and(eq(dashboardFeed.businessId, businessId), eq(dashboardFeed.id, f.id)));
        feed++;
        continue;
      }
      const content = withoutEntryWords(String(f.content ?? ""), texts, mark), metadata = jsonWithoutEntryWords(f.metadata, texts, mark);
      if (content == null && metadata == null) continue;
      await tx.update(dashboardFeed).set({ ...(content != null ? { content } : {}), ...(metadata != null ? { metadata } : {}) } as never).where(and(eq(dashboardFeed.businessId, businessId), eq(dashboardFeed.id, f.id)));
      feed++;
    }
    out.feed = feed;
    // A thread's title is its first message's words: the entry's words taken out of it the same way.
    const threads = Array.from(new Set(msgRows.map((m) => m.threadId).filter((t): t is number => t != null)));
    let titles = 0;
    for (const t of threads) {
      const [th] = await tx.select({ title: chatThreads.title }).from(chatThreads).where(and(eq(chatThreads.businessId, businessId), eq(chatThreads.id, t))).limit(1);
      const title = th?.title ? withoutEntryWords(th.title, texts, mark) : null;
      if (title != null) titles += (await tx.update(chatThreads).set({ title } as never).where(and(eq(chatThreads.businessId, businessId), eq(chatThreads.id, t))).returning({ id: chatThreads.id })).length;
    }
    out.titles = titles;
    out.traces = (await tx.update(chatTraces).set({ message: line, steps: sql`'[]'::jsonb`, reason: null, rewrite: null, shortlist: null, resolved: null, diff: null, verdicts: null, flagNote: null } as never)
      .where(and(eq(chatTraces.businessId, businessId), inArray(chatTraces.turnId, turnIds))).returning({ id: chatTraces.id })).length;
    out.jobs = (await tx.update(jobs).set({ result: sql`jsonb_build_object('erased', true, 'runId', ${jobs.result}->>'runId')`, error: null } as never)
      .where(and(eq(jobs.businessId, businessId), sql`${jobs.result}->>'runId' = any(${ids}::text[])`)).returning({ id: jobs.id })).length;
    // The running summary of each thread it was said in: made again from the thread as it now stands.
    const { summaryKey } = await import("./conversationSummary");
    let summaries = 0;
    for (const t of threads) summaries += (await tx.update(notes).set({ body: "" } as never).where(and(eq(notes.businessId, businessId), eq(notes.status, "summary"), eq(notes.subjectKey, summaryKey(t)))).returning({ id: notes.id })).length;
    out.summaries = summaries;
  });
  return out;
}

// ── Deleting an entry ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a reply of Claude's says once it was taken out whole with an entry he deleted (L124b, the owner's A, 10-25). */
export const ERASED_REPLY = "This reply used something you deleted, so it was taken out.";
/** What a draft says once its words were erased with an entry he deleted. */
export const ERASED_DRAFT = "This draft used something you told us and then deleted, so its words were erased.";
/** A line of the record of changes once erased. */

export type Erased = { id: number; day: string; kind: string | null; drafts: number; sent: Array<{ what: string; when: string }>; photos: number; /** The conversation's rows erased, by place. */ conversation: Record<string, number> };

/** Every version of an entry: the ones it corrected and the ones that corrected it. */
async function versionsOf(businessId: number, id: number): Promise<NoteRow[]> {
  const db = await dbOrThrow();
  const seen = new Map<number, NoteRow>();
  let frontier = [id];
  while (frontier.length) {
    const rows = await db.select().from(notes).where(and(eq(notes.businessId, businessId), or(inArray(notes.id, frontier), inArray(notes.supersededBy, frontier))!));
    frontier = [];
    for (const r of rows) {
      if (seen.has(r.id)) continue;
      seen.set(r.id, r);
      frontier.push(r.id);
      if (r.supersededBy != null && !seen.has(r.supersededBy)) frontier.push(r.supersededBy);
    }
  }
  return Array.from(seen.values()).filter((r) => r.status === "active" || r.status === "archived" || r.status === "deleted");
}

/**
 * HIS OWN DELETE: every version's words, summary and extras erased, the photo files taken out of
 * storage and their rows emptied, the entry taken out of search, its lines on the record of changes erased, and every draft that
 * used it erased too; a bare row stays, "deleted by you on <date>". What already went out that used it is named back.
 */
export async function eraseEntry(businessId: number, id: number, ctx: { userId?: number | null; tz: string }): Promise<Erased | { refused: string }> {
  const versions = await versionsOf(businessId, id);
  const live = versions.find((v) => v.status !== "deleted");
  if (!versions.length) return { refused: `Nothing deleted: there is no entry #${id}.` };
  if (!live) return { refused: "Nothing deleted: that entry was deleted already." };
  if (await tradeKeeps(businessId, live)) return { refused: `Nothing deleted: #${id} is not something he told (it is a record his trade keeps, such as a client's search); change it where it is kept.` };
  // A kept page of the crew's lives in the same table and is never deleted here.
  const ids = versions.map((v) => v.id);
  const first = versions.reduce((a, b) => (new Date(a.createdAt) <= new Date(b.createdAt) ? a : b));
  const day = shortDay(first.createdAt, ctx.tz);
  const kind = (versions.find((v) => v.status === "active") ?? live).kind;
  const db = await dbOrThrow();
  const photoIds = Array.from(new Set(versions.flatMap((v) => [v.photoOriginalId, v.photoPublicId]).filter((x): x is number => x != null)));
  const photos = photoIds.length ? await db.select({ id: mediaAssets.id, storageKey: mediaAssets.storageKey }).from(mediaAssets).where(and(eq(mediaAssets.businessId, businessId), inArray(mediaAssets.id, photoIds))) : [];
  // The drafts that used it and what of theirs went out, through the link's and the action's own stores (2.10 B, email).
  const { draftLinksBy } = await import("./drafts");
  const { DRAFT_ACTION } = await import("./entities/horizontal/draft");
  const draftIds = Array.from(new Set((await draftLinksBy(businessId, { noteId: ids })).map((r) => r.draftId)));
  const draftRows = draftIds.length ? await db.select({ id: drafts.id, kind: drafts.kind, title: drafts.title, platform: drafts.platform }).from(drafts).where(and(eq(drafts.businessId, businessId), inArray(drafts.id, draftIds))) : [];
  const went = draftIds.length ? (await rowsOf<{ id: number; draftId: number; action: string; outcome: string; createdAt: Date }>(DRAFT_ACTION, businessId, { draftId: draftIds }))
    .filter((a) => a.outcome === "done").sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id)
    .map((a) => ({ draftId: a.draftId, action: a.action, at: a.createdAt })) : [];
  const ACTION_DONE: Record<string, string> = { send: "sent", post: "posted", publish: "published", schedule: "scheduled" };
  const sent = went.map((w) => {
    const d = draftRows.find((x) => x.id === w.draftId);
    const what = d?.kind === "email" ? `the email "${d.title ?? ""}"` : d?.kind === "post" ? `the ${d.platform ?? ""} post`.split("  ").join(" ") : `the ${d?.kind ?? "draft"} "${d?.title ?? ""}"`;
    return { what: `${what}, ${ACTION_DONE[w.action] ?? w.action}`, when: shortDay(w.at, ctx.tz) };
  });
  const now = new Date();
  // ITS OWN WORDS, READ BEFORE THEY ARE ERASED (L124): what is taken out of the turns and drafts that held it, and nothing else.
  const texts = entryTexts(versions);
  const markOut = `(deleted by you on ${shortDay(now, ctx.tz)})`;
  const draftNow = draftIds.length ? await db.select({ id: drafts.id, content: drafts.content, title: drafts.title }).from(drafts).where(and(eq(drafts.businessId, businessId), inArray(drafts.id, draftIds))) : [];
  const { DRAFT } = await import("./entities/horizontal/draft");
  const { MEDIA } = await import("./entities/horizontal/media");
  await inOneTransaction(businessId, async () => {
    const tx = await dbOrThrow();
    // The entry: every version a bare row (its words gone), the newest marked deleted by him.
    await tx.update(notes).set({ body: "", summary: null, extras: null, subjectLabel: null, subjectKey: "" } as never).where(and(eq(notes.businessId, businessId), inArray(notes.id, ids)));
    await tx.update(notes).set({ status: "deleted", deletedAt: now, deletedBy: ctx.userId ?? null, usage: "private", usageApprovedAt: null, usageApprovedBy: null, publishOverrideAt: null, publishOverrideBy: null } as never)
      .where(and(eq(notes.businessId, businessId), inArray(notes.id, ids), or(eq(notes.status, "active"), eq(notes.status, "deleted"))!));
    // Its photos: the rows emptied and taken off (the files go from storage after the commit).
    if (photoIds.length) await tx.update(mediaAssets).set({ url: "", storageKey: null, caption: null, extraction: null, tags: null, removedAt: now } as never).where(and(eq(mediaAssets.businessId, businessId), inArray(mediaAssets.id, photoIds)));
    // The drafts that used it: their words erased, and every copy made of them that did not go out: what an action that did not
    // go tried to send (its log line keeps what happened, not the words), the post made from it for posting, and the held item
    // that showed it to him. What went out stays on its log as the record of what was sent, and is named to him.
    if (draftIds.length) {
      // ONLY ITS PART OF EACH DRAFT (L124): the entry's words taken out where they stand, the rest kept. A draft that holds none of its
      // words word for word used it in words of its own, which code does not read: that draft is erased whole, as before.
      for (const d of draftNow) {
        const content = withoutEntryWords(String(d.content ?? ""), texts, markOut), title = d.title ? withoutEntryWords(d.title, texts, markOut) : null;
        if (content != null) await tx.update(drafts).set({ content, ...(title != null ? { title } : {}) } as never).where(and(eq(drafts.businessId, businessId), eq(drafts.id, d.id)));
        else await tx.update(drafts).set({ content: ERASED_DRAFT, title: null, imageUrl: null, status: "erased" } as never).where(and(eq(drafts.businessId, businessId), eq(drafts.id, d.id)));
      }
      const notOut = await tx.select({ id: draftActions.id }).from(draftActions).where(and(eq(draftActions.businessId, businessId), inArray(draftActions.draftId, draftIds), ne(draftActions.outcome, "done")));
      if (notOut.length) {
        // Through the action's store's erase door (R3): what it tried to send taken out, and its lines' words with it.
        const { storeOf, eraseChangeLines } = await import("./entities/store");
        const { DRAFT_ACTION } = await import("./entities/horizontal/draft");
        await storeOf(DRAFT_ACTION).erase(businessId, notOut.map((r) => r.id), { wentOut: null });
        await eraseChangeLines(businessId, DRAFT_ACTION.changeKind, notOut.map((r) => r.id));
      }
      // The post made from a draft for posting names the draft in our own form ("draft #12", draftAct.ts): one not posted is erased.
      const madeFrom = draftIds.map((d) => `draft #${d}`);
      const posts = await tx.select({ id: socialPosts.id }).from(socialPosts).where(and(eq(socialPosts.businessId, businessId), inArray(socialPosts.requestedBy, madeFrom), ne(socialPosts.status, "posted")));
      if (posts.length) {
        await tx.update(socialPosts).set({ content: ERASED_DRAFT, imageUrl: null } as never).where(and(eq(socialPosts.businessId, businessId), inArray(socialPosts.id, posts.map((r) => r.id))));
        const { eraseChangeLines } = await import("./entities/store");
        await eraseChangeLines(businessId, "social_post", posts.map((r) => r.id));
      }
      // The held item that showed it to him ("Post this ... "): its shown words erased; one still waiting cannot run (the draft is erased).
      await tx.execute(sql`update "aiTasks" set "description" = null, "payload" = jsonb_set("payload", '{heldStep,shown}', to_jsonb(${ERASED_DRAFT}::text))
        where "businessId" = ${businessId} and "payload"->'heldStep'->>'tool' = 'act' and ("payload"->'heldStep'->'args'->>'draft_id')::int = any(${`{${draftIds.join(",")}}`}::int[])`);
    }
    // The record of changes: the entry's own lines, its photos' and those drafts', their words erased (the lines stay, saying what happened when).
    const { eraseChangeLines } = await import("./entities/store");
    await eraseChangeLines(businessId, NOTE.changeKind, ids);
    await eraseChangeLines(businessId, MEDIA.changeKind, photoIds);
    await eraseChangeLines(businessId, DRAFT.changeKind, draftIds);
  });
  // The search index's copies of its words (derived rows, made again from the entry; none is made from a bare row).
  const { removeSource } = await import("./retrieval/index");
  for (const v of ids) await removeSource(businessId, "note", v);
  // The conversation's copies: every turn that held it, but the one deleting it.
  const { currentTurnId } = await import("./_core/turnScope");
  const now0 = currentTurnId();
  const heldAll = (await db.select({ turnId: noteTurns.turnId }).from(noteTurns).where(and(eq(noteTurns.businessId, businessId), inArray(noteTurns.noteId, ids)))).map((r) => r.turnId);
  const held = heldAll.filter((t) => t !== now0);
  // This very turn held it too (it listed it first): its trace and job are written after this, so they are scrubbed when written.
  if (now0 && heldAll.indexOf(now0) >= 0) (await import("./turnErase")).scrubLogsWhenTurnEnds(businessId, now0);
  const conversation = await eraseTurns(businessId, Array.from(new Set(held)), `Deleted by you on ${shortDay(now, ctx.tz)}`, texts, ids, now);
  // The photo files, out of storage for good.
  const { storageRemove } = await import("./storage");
  for (const p of photos) if (p.storageKey) await storageRemove(p.storageKey).catch((e) => console.error(`[knowledge] biz=${businessId} photo #${p.id}'s file was not taken out of storage: ${(e as Error)?.message ?? e}`));
  console.log(`[knowledge] biz=${businessId} deleted entry #${id} (${ids.length} version${ids.length === 1 ? "" : "s"}, ${photos.length} photo file${photos.length === 1 ? "" : "s"}, ${draftIds.length} draft${draftIds.length === 1 ? "" : "s"} erased, ${sent.length} already out)`);
  return { id, day, kind, drafts: draftIds.length, sent, photos: photos.length, conversation };
}

// ── Entries a draft uses ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type QuotedEntry = { id: number; summary: string; words: string; usage: KnowledgeUsage; extras: NoteRow["extras"] };

/**
 * THE ENTRIES A DRAFT USES, CHECKED (drafts.ts saveDraft, draftAct.ts at the hold and the run): each on file, standing, and never
 * private or flagged-without-his-override. An internal one may be used and becomes approved for public use only on his yes to the
 * draft. Returns them, or why the draft cannot use one.
 */
export async function quotedEntries(businessId: number, ids: number[]): Promise<{ entries: QuotedEntry[] } | { refused: string }> {
  if (!ids.length) return { entries: [] };
  const db = await dbOrThrow();
  const rows = await db.select().from(notes).where(and(eq(notes.businessId, businessId), inArray(notes.id, ids)));
  const out: QuotedEntry[] = [];
  await markTurn(businessId, ids);
  for (const id of ids) {
    const r = rows.find((x) => x.id === id);
    const fault = entryFault(id, r);
    if (fault) return { refused: fault };
    // Rule 4: a summary not on file is said so, never filled from his words; `usage` is NOT NULL.
    out.push({ id: r!.id, summary: r!.summary ?? "not on file", words: r!.body, usage: r!.usage as KnowledgeUsage, extras: r!.extras });
  }
  return { entries: out };
}

/** Why a draft cannot use this entry, from its typed columns (status, use, read, flags, his override); null when it may. Pure. */
function entryFault(id: number, r: NoteRow | undefined): string | null {
  if (!r || (r.status !== "active" && r.status !== "archived")) return `entry #${id} of his knowledge is not on file (deleted, or never kept): leave it out.`;
  if (r.status === "archived") return `entry #${id} was changed since: use its newest version (#${r.supersededBy}).`;
  const usage = r.usage as KnowledgeUsage; // Rule 4: the column is NOT NULL
  if (usage === "private") return `entry #${id} is private (he told it to you only): it is never used in anything that goes out. Write it without it.`;
  const flags = flagsOf(r as unknown as Record<string, unknown>);
  if (r.sensitivityReadAt == null && usage !== "publishable") return `entry #${id} was never read for what is sensitive in it: read it and set its flags (knowledge, op change, sensitivity) before using it.`;
  if (flags.length && r.publishOverrideAt == null) return `entry #${id} is marked ${flags.map((f) => SENSITIVITY_FLAGS[f].words).join(", ")}: it is never used in anything that goes out unless he says, for that entry, to use it anyway. Write it without it.`;
  return null;
}

/**
 * THE ENTRIES THIS TURN HELD (Flow 10 step 4, 10-23): kept, changed, listed, recalled or used in it, by id, as noteTurns keeps them
 * (markTurn). A draft made in the turn is kept with the one of them it may use. None outside a chat turn.
 */
export async function entriesHeldThisTurn(businessId: number): Promise<number[]> {
  const { currentTurnId } = await import("./_core/turnScope");
  const turnId = currentTurnId();
  if (!turnId) return [];
  const db = await dbOrThrow();
  const rows = await db.select({ noteId: noteTurns.noteId }).from(noteTurns).where(and(eq(noteTurns.businessId, businessId), eq(noteTurns.turnId, turnId.slice(0, 96)))).orderBy(noteTurns.id);
  return Array.from(new Set(rows.map((r) => r.noteId)));
}

/** Of these entries, the ones a draft may use (entryFault finds nothing), in the order given; nothing is marked or written. */
export async function usableEntries(businessId: number, ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  const db = await dbOrThrow();
  const rows = await db.select().from(notes).where(and(eq(notes.businessId, businessId), inArray(notes.id, ids)));
  return ids.filter((id) => entryFault(id, rows.find((x) => x.id === id)) == null);
}

/** The entries a draft lists, by its links. */
export async function entriesOfDraft(businessId: number, draftId: number): Promise<number[]> {
  const { draftLinksBy } = await import("./drafts");
  return (await draftLinksBy(businessId, { draftId: [draftId] })).map((r) => r.noteId).filter((x): x is number => x != null);
}

/**
 * HIS YES TO A DRAFT IS HIS YES TO THE ENTRIES IT QUOTES (the owner's spec: "publishable only on owner approval of the entry or of a
 * draft quoting it"): each internal one it used becomes approved for public use, with who and when. Run after the action went.
 */
export async function approveQuoted(businessId: number, draftId: number, approvedBy: number | null): Promise<number> {
  const ids = await entriesOfDraft(businessId, draftId);
  if (!ids.length) return 0;
  const db = await dbOrThrow();
  const rows = await db.select().from(notes).where(and(eq(notes.businessId, businessId), inArray(notes.id, ids), eq(notes.status, "active"), eq(notes.usage, "internal")));
  const now = new Date();
  let n = 0;
  for (const r of rows) {
    if (flagsOf(r as unknown as Record<string, unknown>).length && r.publishOverrideAt == null) continue;
    if (r.sensitivityReadAt == null) continue;
    const w = await NOTE_STORE.write(businessId, r.id, { usage: "publishable" }, { op: "approved_with_draft", columns: { usageApprovedAt: now, usageApprovedBy: approvedBy } });
    if (w.ok) n++;
  }
  return n;
}

/** The kinds as a list for a form's line. */
export const KIND_LIST = KNOWLEDGE_KINDS.join(", ");
