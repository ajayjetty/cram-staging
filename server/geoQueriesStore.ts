/**
 * THE QUESTIONS HIS VISIBILITY SCORE IS MEASURED AGAINST, FROZEN (0045; were one JSON column, businesses.geoQueries): a row of
 * geoQueries each, in order, kept on the first run of the scan and never written again, so two runs are comparable.
 */
import { eq } from "drizzle-orm";
import { businesses, geoQueriesTable } from "../drizzle/schema";
import { getDb } from "./db";
import type { GeoQuery, GeoQueryKind } from "./geoEngines";
import { GEO_QUERY } from "./entities/horizontal/business";
import { rowsOf } from "./entities/store";

/** The frozen questions, in order; [] before the first run. A read that fails throws. */
export async function geoQueriesOf(businessId: number): Promise<GeoQuery[]> {
  const rows = (await rowsOf<typeof geoQueriesTable.$inferSelect>(GEO_QUERY, businessId)).sort((a, b) => a.position - b.position);
  return rows.map((r) => ({ text: r.text, kind: r.kind as GeoQueryKind, ...(r.reviewPhrase ? { reviewPhrase: r.reviewPhrase } : {}) }));
}

/** The first run's questions kept, once, with when (businesses.geoQueriesAt): nothing is written when some are already on file. */
export async function freezeGeoQueries(businessId: number, queries: GeoQuery[]): Promise<void> {
  if (!queries.length || (await geoQueriesOf(businessId)).length) return;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.insert(geoQueriesTable).values(queries.map((q, i) => ({ businessId, position: i, text: q.text, kind: q.kind, reviewPhrase: q.reviewPhrase ?? null })))
    .onConflictDoNothing();
  await db.update(businesses).set({ geoQueriesAt: new Date() }).where(eq(businesses.id, businessId));
}
