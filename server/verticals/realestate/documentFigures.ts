/**
 * THE FIGURES A CLIENT-FACING DOCUMENT HEADS WITH, COMPUTED BY POSTGRES FROM THE DOCUMENT'S OWN STORED ROWS (L43+, the owner's go
 * 10-22: "every aggregate comes from SQL"; client-facing documents first). A client page's count of properties, its SF and
 * asking-rent ranges and its towns are read from its rows as stored (deliverableClientPageRows); a survey's counts, size range,
 * rent ranges (one per unit, one per kind of rent) and each place's SF are read from its places and spaces as stored
 * (deliverableSurveyRows, deliverableSurveySpaces). So the figures on top are the rows below, as kept; nothing is added up in
 * TypeScript. The words around them (the "to", the units, the order of the kinds) are the documents' own (clientPage.ts,
 * availabilitySurvey.ts). A read that fails throws: the document says nothing it did not read.
 */
import { sql } from "drizzle-orm";
import { getDb } from "../../db";

/** One place's checks against the needs, counted: how many, met, missed, and with no value stated. */
export type CheckCounts = { total: number; met: number; missed: number; unstated: number };
/** A client page's figures. `towns`: in the order the page first lists them; `placed`: its places with a map point; `checks`: each
 *  place's checks counted, by its position on the page. */
export type PageFigures = { properties: number; sfMin: number | null; sfMax: number | null; rentMin: number | null; rentMax: number | null; towns: string[]; placed: number; checks: Map<number, CheckCounts> };

const n = (v: unknown): number | null => (v == null ? null : Number.isFinite(Number(v)) ? Number(v) : null);

async function dbOrThrow() {
  const db = await getDb();
  if (!db) throw new Error("the document's figures could not be read: the database is not available");
  return db;
}

/** A client page's figures from its stored rows (the rows not taken off). */
export async function pageFigures(businessId: number, deliverableId: number): Promise<PageFigures> {
  const db = await dbOrThrow();
  const rows = `"deliverableClientPageRows"`;
  const [f] = Array.from((await db.execute(sql.raw(`SELECT count(*)::int AS properties,
      min(least("sfMin", "sfMax")) AS sf_min, max(greatest("sfMin", "sfMax")) AS sf_max,
      min(least("rentMin", "rentMax")) AS rent_min, max(greatest("rentMin", "rentMax")) AS rent_max,
      (count(*) FILTER (WHERE lat IS NOT NULL AND lon IS NOT NULL))::int AS placed
    FROM ${rows} WHERE "businessId" = ${Number(businessId)} AND "deliverableId" = ${Number(deliverableId)} AND "removedAt" IS NULL`))) as unknown as Array<Record<string, unknown>>);
  const towns = Array.from(await db.execute(sql.raw(`SELECT town FROM ${rows}
    WHERE "businessId" = ${Number(businessId)} AND "deliverableId" = ${Number(deliverableId)} AND "removedAt" IS NULL AND town IS NOT NULL AND town <> ''
    GROUP BY town ORDER BY min(position)`)) as unknown as Array<{ town: string }>);
  const checks = Array.from(await db.execute(sql.raw(`SELECT r.position AS position, count(c.id)::int AS total,
      (count(c.id) FILTER (WHERE c.verdict = 'meets'))::int AS met, (count(c.id) FILTER (WHERE c.verdict = 'misses'))::int AS missed,
      (count(c.id) FILTER (WHERE c.value IS NULL OR c.value = ''))::int AS unstated
    FROM ${rows} r JOIN "deliverableClientPageChecks" c ON c."pageRowId" = r.id AND c."removedAt" IS NULL AND c."businessId" = r."businessId"
    WHERE r."businessId" = ${Number(businessId)} AND r."deliverableId" = ${Number(deliverableId)} AND r."removedAt" IS NULL
    GROUP BY r.position`)) as unknown as Array<Record<string, unknown>>);
  return {
    properties: Number(f?.properties ?? 0), sfMin: n(f?.sf_min), sfMax: n(f?.sf_max), rentMin: n(f?.rent_min), rentMax: n(f?.rent_max),
    towns: Array.from(towns).map((t) => t.town), placed: Number(f?.placed ?? 0),
    checks: new Map(checks.map((c) => [Number(c.position), { total: Number(c.total), met: Number(c.met), missed: Number(c.missed), unstated: Number(c.unstated) }] as const)),
  };
}

/** One rent unit's range: its unit as stored (month | year | another), its low and high, and where it first appears. */
export type UnitRange = { unit: string | null; lo: number; hi: number; first: number };
/** One kind of rent: its key and label (the first space's), how many priced spaces ask it, their places in order, and its ranges. */
export type KindFigures = { key: string; label: string | null; spaces: number; addresses: string[]; first: number; units: UnitRange[] };
/** A survey's figures from its stored places and spaces. `spaceSf`: each place's spaces' SF, by its position. */
export type SurveyFigures = {
  propertyCount: number; spaceCount: number; totalSf: number | null; smallest: number | null; largest: number | null;
  units: UnitRange[]; kinds: KindFigures[]; spaceSf: Map<number, number | null>;
};

/** A survey's figures from its stored places (those with an address) and their spaces (not taken off). */
export async function surveyFigures(businessId: number, deliverableId: number): Promise<SurveyFigures> {
  const db = await dbOrThrow();
  const b = Number(businessId), d = Number(deliverableId);
  // The places and spaces as stored, each space with its order on the survey (its place's position, then its own).
  const base = `WITH r AS (
      SELECT id, position, address FROM "deliverableSurveyRows"
      WHERE "businessId" = ${b} AND "deliverableId" = ${d} AND "removedAt" IS NULL AND trim(address) <> ''),
    s AS (
      SELECT sp.*, r.position AS rpos, r.address AS place, (r.position * 100000 + sp.position) AS ord,
        CASE WHEN sp."rateUnit" IN ('month', 'year') THEN sp."rateUnit" END AS unit_key,
        CASE WHEN nullif(trim(sp.basis), '') IS NOT NULL THEN lower(trim(sp.basis))
             WHEN nullif(regexp_replace(trim(coalesce(sp."serviceType", '')), '\\s+', ' ', 'g'), '') IS NOT NULL THEN lower(regexp_replace(trim(sp."serviceType"), '\\s+', ' ', 'g'))
             ELSE '' END AS kind_key,
        CASE WHEN nullif(trim(sp.basis), '') IS NOT NULL THEN trim(sp.basis)
             ELSE nullif(regexp_replace(trim(coalesce(sp."serviceType", '')), '\\s+', ' ', 'g'), '') END AS kind_label
      FROM "deliverableSurveySpaces" sp JOIN r ON sp."surveyRowId" = r.id
      WHERE sp."businessId" = ${b} AND sp."removedAt" IS NULL),
    v AS (SELECT s.*, x.fig FROM s CROSS JOIN LATERAL (VALUES (s."rateMin"), (s."rateMax")) AS x(fig) WHERE x.fig > 0)`;
  const q = async (body: string) => Array.from((await db.execute(sql.raw(`${base}\n${body}`))) as unknown as Array<Record<string, unknown>>);
  const [head] = await q(`SELECT (SELECT count(*)::int FROM r) AS property_count, (SELECT count(*)::int FROM s) AS space_count,
      (SELECT sum(coalesce("maxContiguousSf", "sfMax", "sfMin")) FROM s WHERE coalesce("maxContiguousSf", "sfMax", "sfMin") <> 0) AS total_sf,
      (SELECT min(coalesce("maxContiguousSf", "sfMin", "sfMax")) FROM s) AS smallest, (SELECT max(coalesce("maxContiguousSf", "sfMax", "sfMin")) FROM s) AS largest`);
  const units = (await q(`SELECT unit_key AS unit, min(fig) AS lo, max(fig) AS hi, min(ord) AS first FROM v GROUP BY unit_key ORDER BY min(ord)`))
    .map((u) => ({ unit: (u.unit as string | null) ?? null, lo: Number(u.lo), hi: Number(u.hi), first: Number(u.first) }));
  const kindUnits = await q(`SELECT kind_key, unit_key AS unit, min(fig) AS lo, max(fig) AS hi, min(ord) AS first FROM v GROUP BY kind_key, unit_key ORDER BY min(ord)`);
  const kindRows = await q(`SELECT kind_key, (array_agg(kind_label ORDER BY ord))[1] AS label, count(DISTINCT id)::int AS spaces, min(ord) AS first,
      (SELECT array_agg(place ORDER BY o) FROM (SELECT place, min(ord) AS o FROM v v2 WHERE v2.kind_key = v.kind_key GROUP BY place) p) AS addresses
    FROM v GROUP BY kind_key ORDER BY min(ord)`);
  const kinds: KindFigures[] = kindRows.map((k) => ({
    key: String(k.kind_key ?? ""), label: (k.label as string | null) ?? null, spaces: Number(k.spaces), first: Number(k.first),
    addresses: ((k.addresses as string[] | null) ?? []).map(String),
    units: kindUnits.filter((u) => String(u.kind_key ?? "") === String(k.kind_key ?? "")).map((u) => ({ unit: (u.unit as string | null) ?? null, lo: Number(u.lo), hi: Number(u.hi), first: Number(u.first) })),
  }));
  const perPlace = await q(`SELECT r.position AS position, sum(coalesce(s."sfMax", s."sfMin", 0)) AS sf FROM r LEFT JOIN s ON s."surveyRowId" = r.id GROUP BY r.position`);
  const spaceSf = new Map(perPlace.map((p) => [Number(p.position), n(p.sf) || null] as const));
  return {
    propertyCount: Number(head?.property_count ?? 0), spaceCount: Number(head?.space_count ?? 0), totalSf: n(head?.total_sf) || null,
    smallest: n(head?.smallest), largest: n(head?.largest), units, kinds, spaceSf,
  };
}
