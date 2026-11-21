/**
 * HIS OWN PHOTOS AND VIDEOS, THE CONTRACT'S DOOR (New feature 23; G3.15: the media contract's kind, entities/horizontal/
 * media.ts). query_records lists them with their #id, caption, tags and kind, so Claude names the one a post, a page change,
 * a design or an edit uses; query_records counts them; change_record corrects a caption or the tags through the media's
 * store (applied, logged there once, with undo). Only ready ones of his own: a photo still being read, one that failed and
 * a visitor's are not offered (one SQL condition on the store's own typed filters).
 */
import type { DoorOverlay } from "./doors";
import type { Fact, RecordRow } from "./types";
import { HIS_OWN_MEDIA, MEDIA, MEDIA_STORE } from "../entities/horizontal/media";

type MediaRow = { id: number; kind: string; url: string; caption: string | null; tags: unknown; status: string; uploadedVia: string | null; quality?: number | null; createdAt: Date | string; privateAt?: Date | string | null };

const tagsOf = (t: unknown): string[] => (Array.isArray(t) ? (t as unknown[]).map(String).filter(Boolean) : []);

/** His ready photos and videos, newest first, through the store; a failed read throws (never "There is no photo #N"). */
async function readyMedia(businessId: number, status: Array<"ready" | "pending"> = ["ready"]): Promise<MediaRow[]> {
  // His knowledge's original (keptAt, 0131/0178) is never handed to a page, a post or his website: its entry's public copy is, when
  // the entry is publishable. Any other private photo (every one he sends or adds, 0178) goes on something public by its public copy
  // (photoPublic.ts publicUrlFor), made by the caller that puts it there.
  return ((await MEDIA_STORE.rows(businessId, { status, uploadedVia: [...HIS_OWN_MEDIA] })) as unknown as MediaRow[]).filter((m) => (m as { keptAt?: unknown }).keptAt == null);
}

export function mediaLabel(m: Pick<MediaRow, "id" | "kind" | "caption">): string {
  const cap = (m.caption ?? "").replace(/\s+/g, " ").trim(); // parse-only: whitespace tidy
  // With no caption, its kind alone: a label on his screen never shows a record's number (FIX4 D, rule 9).
  return cap ? cap.slice(0, 80) : m.kind === "video" ? "video" : "photo";
}

// His own view of a photo (a card in his chat, Claude's read): a private one by a fresh short-lived signed link (photoPublic.ts), never
// a public address; something public takes its public copy (publicUrlFor) instead.
const shown = async (m: MediaRow): Promise<string> => (await (await import("../photoPublic")).shownUrl(m as never)) ?? "";
const row = async (m: MediaRow): Promise<RecordRow> => ({
  id: m.id, label: mediaLabel(m),
  fields: { caption: m.caption, tags: tagsOf(m.tags), kind: m.kind, url: await shown(m) },
});

/** The media contract's door entry. */
export const mediaDoor: DoorOverlay = {
  entities: [MEDIA.name], madeBy: { by: "tool", tool: "edit_photo" },
  synonyms: ["photo", "picture", "image", "video", "footage"],
  display: ["caption", "tags"],
  ops: {
    update: {
      effect: "internal", describe: "change a photo's caption or tags", fields: ["caption", "tags", "propertyId", "listingId"],
      example: { say: "caption photo 12 as the storefront", patch: { caption: "The storefront" } },
    },
  },
  withhold: { remove: "a photo or a video is taken off on the Library screen, where he sees it first" },
  // A photo still being read is his photo too: a change to it (its caption, its tags, the space it shows) is kept now, and the
  // reading fills only what is still empty when it lands (assetLibrary.ts). What is offered to use (query.facts) stays ready only.
  // parse-only: membership in a typed list of ids
  read: async (biz, ids) => Promise.all((await readyMedia(biz, ["ready", "pending"])).filter((m) => !ids || ids.includes(m.id)).map(row)),
  query: {
    facts: async (biz) => Promise.all((await readyMedia(biz)).map(async (m): Promise<Fact> => ({
      id: m.id, label: `#${m.id} ${mediaLabel(m)}${tagsOf(m.tags).length ? ` (${tagsOf(m.tags).join(", ")})` : ""}`,
      kind: m.kind, createdAt: new Date(m.createdAt as string), url: await shown(m),
    }))),
    // The photo itself, on the card and in the panel (find.ts): its own address, https only.
    picture: (f) => (typeof f.url === "string" && f.url.startsWith("https://") ? { url: f.url, kind: f.kind === "video" ? "video" : "image" } : null),
    dimensions: { kind: { describe: "photo or video", field: "kind", says: "before" } },
    time: { uploaded: { describe: "date uploaded", field: "createdAt" } },
  },
};

/** One of his ready photos or videos by the #id Claude named, or null. */
export async function ownMediaById(businessId: number, id: unknown): Promise<MediaRow | null> {
  const n = Number(String(id ?? "").trim().replace(/^#/, "")); // parse-only: the # in front of an id
  if (!Number.isInteger(n) || n <= 0) return null;
  return (await readyMedia(businessId)).find((m) => m.id === n) ?? null;
}

/**
 * A few of his newest good photos, by #id, for a reply that drew a picture instead: he can say
 * "use #12 instead". Newest and best rated, in the store's own typed filters; nothing here reads what the post is about.
 */
export async function ownPhotosLine(businessId: number, max = 4): Promise<string> {
  const photos = (await MEDIA_STORE.rows(businessId, { status: ["ready"], uploadedVia: [...HIS_OWN_MEDIA], kind: ["photo"] }) as unknown as MediaRow[])
    // his knowledge's originals are not offered; Rule 4: a rating not on file is never counted as good
    .filter((m) => (m as { keptAt?: unknown }).keptAt == null && m.quality != null && m.quality >= 3)
    .sort((a, b) => new Date(b.createdAt as string).getTime() - new Date(a.createdAt as string).getTime())
    .slice(0, max);
  return photos.length ? `Your own photos, if one should go on it instead: ${photos.map((m) => `#${m.id} ${mediaLabel(m)}`).join("; ")}.` : "";
}
