/**
 * HIS PHOTOS AND VIDEOS, ONE CONTRACT (G3.15, 10-18). Horizontal: every business keeps its own pictures.
 *
 * A photo or a video he sent or uploaded: its caption, its tags, whether it is a photo or a video, where its reading stands
 * (pending, ready, failed, held), how usable the reading found it (1 to 5) and how it came (web, app, import, an edit, code,
 * a visitor). Its tags are a typed list in their own column (step 6, 10-19: "tagList"; they were JSON). Where it is kept
 * (its address, its storage key, its type and size, private, kept and its public copy) are facts its own doors keep, and the vision reading itself
 * (`extraction`) is a document, not a fact: a provider's raw output kept verbatim, whose caption, tags and quality land in
 * their own columns; nothing reads it.
 *
 * Every write goes through MEDIA_STORE (db.ts insertMediaAsset, updateMediaAsset, deleteMediaAsset are its door): made
 * when it lands, read by the extraction worker, captioned on his word. Nothing is deleted (rule 5): one he takes off is
 * marked removed (removedAt) and every read leaves it out.
 */
import { mediaAssets } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";
import { z } from "zod";

export const MEDIA_KINDS = ["photo", "video"] as const;
export const MEDIA_STATUSES = ["pending", "ready", "failed", "held", "rejected"] as const;
/** How it came: his upload on the web or the phone, an import from his site, a picture made by an edit or by code, a visitor's (held for his yes),
 *  the public copy of a photo in his knowledge (its location and camera details taken out, 0130), or sent with one of his chat messages. */
export const MEDIA_CAME_BY = ["web", "app", "import", "edit", "code", "visitor", "knowledge", "chat"] as const;
/** Every way his own pictures come (a visitor's is theirs until he takes it; a knowledge photo's public copy is read with its entry, never twice). */
export const HIS_OWN_MEDIA = MEDIA_CAME_BY.filter((v) => v !== "visitor" && v !== "knowledge");

/**
 * A PICTURE THAT IS ONLY A CHAT'S ATTACHMENT, THE ONE DECISION (the owner, 10-23: "attachments become knowledge only when I say so"):
 * one sent with a chat message (came by chat) that no entry of his knowledge holds. It becomes knowledge only by the knowledge tool's
 * op keep with its photo_id, Claude's typed choice from his words (knowledge.ts keepEntry), which makes it the entry's private
 * original (keptAt). Until then it stays in that conversation (seen there, used for what he names it by its #id), and is not on
 * his Knowledge shelf or said as kept there. Code reads no word of his for it. Pure.
 */
export function onlyAChatAttachment(m: { uploadedVia?: string | null; keptAt?: Date | string | null }): boolean {
  // Kept as knowledge is keptAt (0178); privateAt says only where its file is (every chat photo's is private from 0178).
  return m.uploadedVia === "chat" && m.keptAt == null;
}
/** Where its file is kept and what happened to it: written by its own doors, never by Claude. */
const MEDIA_FILE = { url: 1, storageKey: 1, mime: 1, sizeBytes: 1, privateAt: 1, keptAt: 1, publicUrl: 1, publicKey: 1, publicAt: 1 } as const;
/** Its machinery: kept by the record and read by its own work, never said on his screen (rule 9). */
const MEDIA_MACHINERY = {
  url: "where its file is served from, ours", storageKey: "its storage key, ours", mime: "the file's type, ours", sizeBytes: "its size in bytes, ours",
  publicUrl: "its public copy's address, ours", publicKey: "its public copy's storage key, ours",
} as const;
/** No length is put on his caption (rule 1); the column is text. */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const MEDIA = defineEntity({
  name: "media",
  label: "photo or video",
  plural: "photos and videos",
  owner: "horizontal",
  table: mediaAssets,
  idColumn: mediaAssets.id,
  tenantColumn: mediaAssets.businessId,
  changeKind: "media_facts",
  labelField: "caption", identity: [],
  // Kept on file and read by nothing (BUILD-1031 rule 1B): the old JSON tags (column "tags", now tagList), and the vision reading
  // as it came back, whose caption, tags and quality land in their own columns.
  unread: [mediaAssets.oldTags, mediaAssets.extraction],
  facts: {
    caption: fact.words({ label: "caption", column: mediaAssets.caption, maxLength: WHOLE, notFor: ["tags"], describe: "What the picture shows, in his words, e.g. The storefront at dusk." }),
    tags: fact.list({ label: "tags", column: mediaAssets.tags, item: z.string().trim().min(1).max(60), describe: "Short tags for finding it, each a word or two, e.g. [\"storefront\", \"summer\"]." }),
    kind: fact.enum({ label: "photo or video", column: mediaAssets.kind, vocabulary: MEDIA_KINDS, describe: "photo or video." }),
    status: fact.enum({ label: "reading", column: mediaAssets.status, vocabulary: MEDIA_STATUSES, describe: "pending, ready, failed, held (a visitor's, waiting for his yes) or rejected (a visitor's he said no to): where it stands." }),
    uploadedVia: { ...fact.enum({ label: "came by", column: mediaAssets.uploadedVia, vocabulary: MEDIA_CAME_BY, describe: "web, app, import, edit, code, visitor, knowledge (a knowledge photo's public copy) or chat (sent with one of his chat messages): how it came." }), ownOf: "how this photo or video came in (its own upload path), not an upload's" },
    quality: fact.integer({ label: "usable", column: mediaAssets.quality, unit: "count", min: 1, max: 5, describe: "How usable the reading found it, 1 to 5." }),
    // WHERE IT IS KEPT AND WHAT HAPPENED TO ITS FILE (db.ts insertMediaAsset, updateMediaAsset; knowledge.ts; photoClean.ts): kept by its own doors.
    url: { ...fact.text({ label: "address", column: mediaAssets.url, maxLength: WHOLE, describe: "Where the file is served from. Kept by the record." }), ownOf: "the address this photo or video is served from, not a rent link's" },
    storageKey: fact.text({ label: "stored at", column: mediaAssets.storageKey, maxLength: WHOLE, describe: "Its storage key (bucket/path). Kept by the record." }),
    mime: fact.text({ label: "file type", column: mediaAssets.mime, maxLength: 64, describe: "The file's type as it came (image/jpeg...). Kept by the record." }),
    sizeBytes: fact.integer({ label: "size in bytes", column: mediaAssets.sizeBytes, unit: "count", min: 0, describe: "The file's size, in bytes." }),
    privateAt: fact.datetime({ label: "made private", column: mediaAssets.privateAt, describe: "When its file went to the private bucket; none: a file in a public bucket, as before 0178." }),
    keptAt: fact.datetime({ label: "kept as knowledge", column: mediaAssets.keptAt, describe: "When it became the original of an entry of his knowledge; none: not on his Knowledge shelf." }),
    publicUrl: fact.text({ label: "public copy", column: mediaAssets.publicUrl, maxLength: WHOLE, describe: "Its public copy's address, made the first time it went on something public. Kept by the record." }),
    publicKey: fact.text({ label: "public copy stored at", column: mediaAssets.publicKey, maxLength: WHOLE, describe: "Its public copy's storage key (bucket/path). Kept by the record." }),
    publicAt: fact.datetime({ label: "public copy made", column: mediaAssets.publicAt, describe: "When its public copy was made; none: never used on anything public." }),
    propertyId: fact.ref({ label: "building", column: mediaAssets.propertyId, to: "property", describe: "The building the picture shows, by its #id, as he named it; none: tied to no building." }),
    listingId: fact.ref({ label: "space", column: mediaAssets.listingId, to: "market_listing", describe: "The space on the market the picture shows, by its #id, when he named one; none: tied to no space." }),
  },
  keptByDoors: Object.fromEntries(Object.keys(MEDIA_FILE).map((k) => [k, "kept by the picture's own doors (db.ts, knowledge.ts, photoClean.ts), never passed"])),
  display: { hide: MEDIA_MACHINERY },
  create: { required: ["kind"] },
  update: {
    forbidden: {
      kind: "a photo stays a photo and a video a video",
      status: "where its reading stands is the reading's own",
      quality: "how usable it is is the reading's own",
      uploadedVia: "how it came stays as it came",
    },
  },
  search: { exclude: { quality: "a picture is found by its kind, its tags and its caption; how usable it is is said on it" } },
  removable: { column: mediaAssets.removedAt, why: "a picture he takes off leaves every list and every page made after; nothing is deleted (rule 5)" },
});

export const MEDIA_STORE = entityStore(MEDIA);
