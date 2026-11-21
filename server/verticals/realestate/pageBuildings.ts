/**
 * THE BUILDINGS EACH PAGE OF AN UPLOAD PRINTS (0216, FIX3 T7, the owner's choice (a) 10-31 and the desk's yes to a link): a page of a
 * report can hold a park's listing with spaces at several addresses and another building's overview, and a read of the page by one
 * address got the whole page with nothing to say whose text is whose. Each page's buildings are the buildings of the listings a reading
 * of the upload read from that page (listingHistory documentId and sourcePage, its listing, the listing's propertyId): typed facts the
 * save already wrote, never the page's words. answers.v_pages names them on the page's row, so the model's SQL reads no listing (M6).
 *
 * One upload at a time, the links made equal to what its readings say now: a link they give that is not on file is added; a link on file
 * they no longer give (a listing moved to its own building) is marked removedAt, never deleted (rule 5). Run by the upload's save, in
 * its transaction, and by the repair for uploads already on file (scripts/repair-1031-page-buildings.ts). Throws when it cannot write.
 */
import { sql } from "drizzle-orm";
import { getDb } from "../../db";

export async function pageBuildingsOf(businessId: number, documentId: number): Promise<{ added: number; closed: number }> {
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  const now = sql`SELECT DISTINCT h."sourcePage" AS page, l."propertyId" AS property
    FROM "listingHistory" h JOIN listings l ON l.id = h."listingId" AND l."businessId" = h."businessId"
    WHERE h."businessId" = ${businessId} AND h."documentId" = ${documentId} AND h."removedAt" IS NULL AND h."sourcePage" IS NOT NULL AND l."propertyId" IS NOT NULL`;
  const closed = (await d.execute(sql`UPDATE "pageBuildings" pb SET "removedAt" = now()
    WHERE pb."businessId" = ${businessId} AND pb."documentId" = ${documentId} AND pb."removedAt" IS NULL
      AND NOT EXISTS (SELECT 1 FROM (${now}) n WHERE n.page = pb."pageNo" AND n.property = pb."propertyId")
    RETURNING pb.id`)) as unknown as Array<{ id: number }>;
  const added = (await d.execute(sql`INSERT INTO "pageBuildings" ("businessId", "documentId", "pageNo", "propertyId")
    SELECT ${businessId}, ${documentId}, n.page, n.property FROM (${now}) n
    WHERE NOT EXISTS (SELECT 1 FROM "pageBuildings" pb WHERE pb."businessId" = ${businessId} AND pb."documentId" = ${documentId}
      AND pb."pageNo" = n.page AND pb."propertyId" = n.property AND pb."removedAt" IS NULL)
    RETURNING id`)) as unknown as Array<{ id: number }>;
  return { added: added.length, closed: closed.length };
}
