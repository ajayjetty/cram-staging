/**
 * HIS PHOTOS OF A SPACE, ON THE DOCUMENTS ABOUT IT (tracker 21-25 T1, TRACE item 9: four photos sent for two spaces, none on the page or
 * the survey). A photo is kept on the space it shows (mediaAssets.listingId) or on its building (mediaAssets.propertyId), by #id, as he
 * named it (0230). Nothing here reads a caption or a tag.
 *
 *   photosForPlaces  when a page or a survey is made: his photos of its places, in the places' order (a photo of the space itself
 *                    before one of its building), kept on the document as its photos (deliverablePhotos), so a document he sent
 *                    shows what it showed then.
 *   keepPhotos       right after it is filed: those photos written as its own photo rows, in that order, through the document photo's
 *                    store (one line each on the record of changes).
 *   placedPhotos     when it is drawn (the web view and its PDF): the document's own photos, each under the place it shows, by its
 *                    public copy (photoPublic.ts publicUrlFor; a private photo gets one the first time it is used on something public).
 */
import { inArray } from "drizzle-orm";
import { deliverablePhotos, listings, mediaAssets } from "../../../drizzle/schema";
import { rowsOf, storeOf } from "../../entities/store";
import { HIS_OWN_MEDIA, MEDIA } from "../../entities/horizontal/media";
import { MARKET_LISTING } from "./entities/marketListing";
import { DOCUMENT_PHOTO } from "./entities/documentParts";

type Media = typeof mediaAssets.$inferSelect;
type Place = { listingId: number; propertyId: number | null };

/** Each listing's building, by its #id, in the order given; a listing not on file is left out. A failed read throws. */
async function placesOf(businessId: number, listingIds: number[]): Promise<Place[]> {
  if (!listingIds.length) return [];
  const rows = await rowsOf<typeof listings.$inferSelect>(MARKET_LISTING, businessId, {}, { where: [inArray(listings.id, listingIds)] });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return listingIds.flatMap((id) => (byId.has(id) ? [{ listingId: id, propertyId: byId.get(id)!.propertyId ?? null }] : []));
}

/** His ready photos (his own, not a visitor's, not his knowledge's original), with the space or building each shows. */
async function placedMedia(businessId: number): Promise<Media[]> {
  const rows = await rowsOf<Media>(MEDIA, businessId, { status: ["ready"], uploadedVia: [...HIS_OWN_MEDIA], kind: ["photo"] });
  return rows.filter((m) => m.keptAt == null && (m.listingId != null || m.propertyId != null));
}

/** The place a photo shows among these: its space, else the first place on its building; null when it shows none of them. Pure. */
function placeOf(m: Pick<Media, "listingId" | "propertyId">, places: Place[]): number | null {
  if (m.listingId != null && places.some((p) => p.listingId === m.listingId)) return m.listingId;
  if (m.listingId == null && m.propertyId != null) return places.find((p) => p.propertyId === m.propertyId)?.listingId ?? null;
  return null;
}

/** His photos of these places, by #id: each place's in its order, a photo of the space itself before one of its building. */
export async function photosForPlaces(businessId: number, listingIds: number[]): Promise<number[]> {
  const places = await placesOf(businessId, listingIds);
  if (!places.length) return [];
  const media = await placedMedia(businessId);
  const out: number[] = [];
  for (const p of places) {
    const own = media.filter((m) => m.listingId === p.listingId);
    const building = media.filter((m) => m.listingId == null && m.propertyId != null && m.propertyId === p.propertyId);
    for (const m of [...own, ...building]) if (out.indexOf(m.id) < 0) out.push(m.id);
  }
  return out;
}

/** The photos a page or survey shows, kept on it as its own rows (deliverablePhotos), in order. A refused write throws. */
export async function keepPhotos(businessId: number, deliverableId: number, mediaIds: number[]): Promise<void> {
  // Its contract's store, made on first use (R1 fix 2b: storeFor finds only a store already made, so a brochure with photos stopped).
  const store = storeOf(DOCUMENT_PHOTO);
  for (let position = 0; position < mediaIds.length; position++) {
    const w = await store.create(businessId, { deliverableId, position, mediaAssetId: mediaIds[position] });
    if (!w.ok) throw new Error(w.refused);
  }
}

/** The document's own photos, each under the place it shows, by its public copy: listing #id → addresses, in the document's order. */
export async function placedPhotos(businessId: number, deliverableId: number, listingIds: number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  const kept = (await rowsOf<typeof deliverablePhotos.$inferSelect>(DOCUMENT_PHOTO, businessId, { deliverableId: [deliverableId] }))
    .filter((r) => r.removedAt == null).sort((a, b) => a.position - b.position);
  if (!kept.length) return out;
  const places = await placesOf(businessId, listingIds);
  const media = new Map((await rowsOf<Media>(MEDIA, businessId, {}, { where: [inArray(mediaAssets.id, kept.map((k) => k.mediaAssetId))] })).map((m) => [m.id, m]));
  const { publicUrlFor } = await import("../../photoPublic");
  for (const k of kept) {
    const m = media.get(k.mediaAssetId);
    if (!m || m.removedAt != null) continue;
    const at = placeOf(m, places);
    if (at == null) continue;
    const pub = await publicUrlFor(businessId, m as never);
    if (!("url" in pub)) continue;
    out.set(at, [...(out.get(at) ?? []), pub.url]);
  }
  return out;
}
