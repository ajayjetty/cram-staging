/**
 * The owner's shortlist, businesses they want to keep an eye on.
 *
 * WHY THIS EXISTS
 *
 * Partner and prospect cards lived inside a single chat reply. The only offered action was
 * "approach them now". An owner who thought "not today, but remember that one" had nowhere
 * to put it: the card scrolled away, and asking again later spent another round of billed
 * Google Places calls to surface a different five businesses.
 *
 * So a card can now be saved as a LEAD (someone who might buy) or a PARTNER (someone to
 * team up with), and the shortlist is read back into every chat turn, the crew knows who
 * the owner is watching without being told again.
 *
 * The rows are denormalised copies, deliberately. Re-reading each place from Google to
 * render the list would bill per row per view, which defeats the point of saving.
 */

import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "./db";
import { savedBusinesses, type SavedBusiness } from "../drizzle/schema";
import { SAVED_BUSINESS } from "./entities/horizontal/inbox";
import { rowsOf } from "./entities/store";

export type Relationship = "lead" | "partner";
export type SavedStatus = "saved" | "contacted" | "won" | "dropped";

/** Everything a card knows about a business, as offered for saving. */
export type SaveInput = {
  placeId: string;
  relationship: Relationship;
  name: string;
  address?: string | null;
  category?: string | null;
  /** The map's rating, a figure (0 to 5). */
  rating?: number | null;
  reviewCount?: number | null;
  photoUrl?: string | null;
  mapsUrl?: string | null;
  distanceMiles?: number | null;
  whyFit?: string | null;
  suggestedOffer?: string | null;
  note?: string | null;
};

/**
 * Save, or re-file something already saved.
 *
 * Saving the same business twice must never create a second row: the owner would have to
 * tidy up after us, and the shortlist would start lying about how many prospects they have.
 * A second save with a different relationship RE-FILES it, moving a business from lead to
 * partner is a normal change of mind, not an error.
 */
/** A saved row as the screens and the phone have always read it: its rating and distance said as they were, from the figures. */
export type SavedBusinessShown = Omit<SavedBusiness, "rating" | "distanceMiles"> & { rating: string | null; distanceMiles: string | null };
const shown = (r: SavedBusiness): SavedBusinessShown => ({
  ...r,
  rating: r.ratingValue != null ? String(r.ratingValue) : null,
  distanceMiles: r.distanceMilesValue != null ? String(r.distanceMilesValue) : null,
});

export async function saveBusiness(businessId: number, input: SaveInput): Promise<SavedBusinessShown | null> {
  const db = await getDb();
  if (!db) return null;
  const placeId = input.placeId?.trim();
  const name = input.name?.trim();
  if (!placeId || !name) return null;

  const row = {
    businessId,
    placeId,
    relationship: input.relationship,
    name: name.slice(0, 500),
    address: input.address?.slice(0, 500) ?? null,
    category: input.category?.slice(0, 160) ?? null,
    // The rating and the distance are figures in typed columns (step 6, 10-19; 0056_reading_figures).
    ratingValue: input.rating ?? null,
    reviewCount: input.reviewCount ?? null,
    photoUrl: input.photoUrl?.slice(0, 1000) ?? null,
    mapsUrl: input.mapsUrl?.slice(0, 1000) ?? null,
    distanceMilesValue: input.distanceMiles ?? null,
    whyFit: input.whyFit ?? null,
    suggestedOffer: input.suggestedOffer ?? null,
    note: input.note ?? null,
  };

  const [saved] = await db
    .insert(savedBusinesses)
    .values(row)
    .onConflictDoUpdate({
      target: [savedBusinesses.businessId, savedBusinesses.placeId],
      // `status` is intentionally NOT reset. Re-saving a business already marked "contacted"
      // must not quietly forget that an approach went out, that is how someone gets
      // pitched twice.
      set: {
        relationship: row.relationship,
        name: row.name,
        address: row.address,
        category: row.category,
        ratingValue: row.ratingValue,
        reviewCount: row.reviewCount,
        photoUrl: row.photoUrl,
        mapsUrl: row.mapsUrl,
        distanceMilesValue: row.distanceMilesValue,
        whyFit: row.whyFit,
        suggestedOffer: row.suggestedOffer,
        ...(row.note ? { note: row.note } : {}),
        // Saved again after he took it off: back on the shortlist (rule 5: it was kept, marked).
        removedAt: null,
      },
    })
    .returning();

  return saved ? shown(saved) : null;
}

export async function listSavedBusinesses(
  businessId: number,
  filter?: { relationship?: Relationship; includeDropped?: boolean },
): Promise<SavedBusinessShown[]> {
  // One he took off the shortlist is kept, marked, and read by nothing (rule 5; G3.14c): the contract leaves it out.
  const rows = (await rowsOf<SavedBusiness>(SAVED_BUSINESS, businessId, filter?.relationship ? { relationship: [filter.relationship] } : {}))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return (filter?.includeDropped ? rows : rows.filter((r) => r.status !== "dropped")).map(shown);
}

/**
 * Taken off the shortlist: MARKED, never deleted (rule 5; G3.14c). Out of every read from then on; saving it again puts it
 * back. Distinct from "dropped", which stays on the list as not pursued.
 */
export async function unsaveBusiness(businessId: number, placeId: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const gone = await db
    .update(savedBusinesses)
    .set({ removedAt: new Date() })
    .where(and(eq(savedBusinesses.businessId, businessId), eq(savedBusinesses.placeId, placeId), isNull(savedBusinesses.removedAt)))
    .returning({ id: savedBusinesses.id });
  return gone.length > 0;
}

export async function updateSavedBusiness(
  businessId: number,
  placeId: string,
  patch: { relationship?: Relationship; status?: SavedStatus; note?: string },
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const set: Record<string, unknown> = {};
  if (patch.relationship) set.relationship = patch.relationship;
  if (patch.status) set.status = patch.status;
  if (patch.note !== undefined) set.note = patch.note;
  if (!Object.keys(set).length) return false;

  const done = await db
    .update(savedBusinesses)
    .set(set)
    .where(and(eq(savedBusinesses.businessId, businessId), eq(savedBusinesses.placeId, placeId), isNull(savedBusinesses.removedAt)))
    .returning({ id: savedBusinesses.id });
  return done.length > 0;
}
