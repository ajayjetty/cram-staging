/**
 * A REPORT'S BUILDING VALUES, WRITTEN ON EVERY SUITE BEFORE N1, MOVED ONTO THEIR BUILDING (the owner's yes, 10-21, pass 2: #447's
 * parking ratio, frontage, power and ceiling were on all 551 suites and none on the 184 buildings; #1531's year built was empty).
 * The read keeps them on the building since N1 (reportSpaces.ts); this moves the ones already on file.
 *
 * For an upload, each building of its live listings: a field the caller names (the desk names them; no field's name is matched by
 * code) that every one of that upload's suites in the building holds with the same value is the building's: the building takes it
 * (made on the building when it has no such field; where the building holds another value, nothing moves and it is named), and
 * the suites' values are taken off through the store's clear (rows kept, not current), so each suite reads it from its building.
 * Values that differ between the suites are the suites' own and stay. The year built the suites agree on fills the building's.
 * movePlan reads and decides, writing nothing; applyMove writes the plan it is given. Run by scripts/move-building-fields.ts.
 */
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { entityAttributeDefs, entityAttributeValues, listingHistory, listings, properties } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { periodForm } from "../../entities/datePrecision";

type Def = { id: number; key: string; label: string; type: string; unit: string | null; choices: unknown };
export type MovePlan = {
  uploadId: number;
  moves: Array<{ propertyId: number; address: string; key: string; value: unknown; unit: string | null; listingIds: number[] }>;
  years: Array<{ propertyId: number; address: string; yearBuilt: number }>;
  left: Array<{ propertyId: number; address: string; key: string; why: string }>;
  defs: Def[];
  /** His fields the buildings have already, by key: nothing to make for these. */ onBuilding: string[];
};

const valueOf = (r: Record<string, unknown>, type: string) =>
  type === "integer" || type === "number" || type === "money" ? (r.valueNumber == null ? null : Number(r.valueNumber))
    : type === "date" ? (r.valueDate == null ? null : periodForm(String(r.valueDate), r.valueDatePrecision as string | null)) : type === "boolean" ? r.valueBool : type === "enum" ? r.valueEnum : r.valueText;

/** The plan for an upload's buildings. Read only. */
export async function movePlan(businessId: number, uploadId: number, keys: readonly string[]): Promise<MovePlan> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const plan: MovePlan = { uploadId, moves: [], years: [], left: [], defs: [], onBuilding: [] };
  const ls = await db.selectDistinct({ id: listings.id, propertyId: listings.propertyId, yearBuilt: listings.yearBuilt }).from(listings)
    .innerJoin(listingHistory, eq(listingHistory.listingId, listings.id))
    .where(and(eq(listings.businessId, businessId), eq(listingHistory.documentId, uploadId), isNull(listingHistory.removedAt), isNull(listings.removedAt), isNull(listings.sameAsId)));
  const byProperty = new Map<number, Array<{ id: number; yearBuilt: number | null }>>();
  for (const l of ls) if (l.propertyId != null) byProperty.set(l.propertyId, [...(byProperty.get(l.propertyId) ?? []), { id: l.id, yearBuilt: l.yearBuilt }]);
  if (!byProperty.size) return plan;
  const props = new Map((await db.select({ id: properties.id, address: properties.address, yearBuilt: properties.yearBuilt }).from(properties)
    .where(and(eq(properties.businessId, businessId), inList(properties.id, Array.from(byProperty.keys()))))).map((p) => [p.id, p] as const));
  const defs = keys.length ? await db.select().from(entityAttributeDefs).where(and(eq(entityAttributeDefs.businessId, businessId), inList(entityAttributeDefs.key, [...keys]), isNull(entityAttributeDefs.retiredAt))) : [];
  const listingDef = new Map(defs.filter((d) => d.entity === "market_listing").map((d) => [d.key, d] as const));
  const propertyDef = new Map(defs.filter((d) => d.entity === "property").map((d) => [d.key, d] as const));
  plan.onBuilding = Array.from(propertyDef.keys());
  plan.defs = Array.from(listingDef.values()).map((d) => ({ id: d.id, key: d.key, label: d.label, type: d.type, unit: d.unit, choices: d.enumValues }));
  const ids = ls.map((l) => l.id);
  const vals = listingDef.size ? await db.select().from(entityAttributeValues).where(and(eq(entityAttributeValues.businessId, businessId), eq(entityAttributeValues.entity, "market_listing"),
    eq(entityAttributeValues.current, true), inList(entityAttributeValues.recordId, ids), inList(entityAttributeValues.defId, Array.from(listingDef.values()).map((d) => d.id)))) : [];
  const pvals = propertyDef.size ? await db.select().from(entityAttributeValues).where(and(eq(entityAttributeValues.businessId, businessId), eq(entityAttributeValues.entity, "property"),
    eq(entityAttributeValues.current, true), inList(entityAttributeValues.recordId, Array.from(byProperty.keys())), inList(entityAttributeValues.defId, Array.from(propertyDef.values()).map((d) => d.id)))) : [];
  for (const [pid, suites] of Array.from(byProperty)) {
    const address = props.get(pid)?.address ?? `#${pid}`;
    for (const key of keys) {
      const d = listingDef.get(key);
      if (!d) continue;
      const mine = suites.map((s) => vals.find((v) => v.recordId === s.id && v.defId === d.id));
      if (mine.some((v) => !v)) { if (mine.some(Boolean)) plan.left.push({ propertyId: pid, address, key, why: "not every suite holds it" }); continue; }
      const values = mine.map((v) => JSON.stringify([valueOf(v as never, d.type), v!.valueUnit ?? null]));
      if (new Set(values).size !== 1) { plan.left.push({ propertyId: pid, address, key, why: "its suites hold different values: each suite's own" }); continue; }
      const value = valueOf(mine[0] as never, d.type);
      const pd = propertyDef.get(key);
      const held = pd ? pvals.find((v) => v.recordId === pid && v.defId === pd.id) : undefined;
      if (held && JSON.stringify(valueOf(held as never, pd!.type)) !== JSON.stringify(value)) { plan.left.push({ propertyId: pid, address, key, why: `the building holds ${String(valueOf(held as never, pd!.type))}` }); continue; }
      plan.moves.push({ propertyId: pid, address, key, value, unit: mine[0]!.valueUnit ?? d.unit, listingIds: suites.map((s) => s.id) });
    }
    const years = Array.from(new Set(suites.map((s) => s.yearBuilt).filter((y): y is number => y != null)));
    if (years.length === 1 && props.get(pid)?.yearBuilt == null) plan.years.push({ propertyId: pid, address, yearBuilt: years[0] });
  }
  return plan;
}

/** The plan, as lines. Pure. */
export function movePlanLines(p: MovePlan): string[] {
  const by = (xs: Array<{ key: string }>) => Array.from(new Set(xs.map((x) => x.key))).map((k) => `${k} ${xs.filter((x) => x.key === k).length}`).join(", ") || "none";
  return [
    `upload #${p.uploadId}: ${p.moves.length} building values to move (${by(p.moves)}), from ${p.moves.reduce((n, m) => n + m.listingIds.length, 0)} suite values; ${p.years.length} buildings take their year built`,
    ...p.moves.slice(0, 20).map((m) => `  building #${m.propertyId} ${m.address}: ${m.key} = ${String(m.value)}${m.unit ? ` ${m.unit}` : ""} (off ${m.listingIds.length} suites)`),
    ...(p.moves.length > 20 ? [`  ... and ${p.moves.length - 20} more`] : []),
    `${p.left.length} left as they are (${by(p.left)}):`, ...p.left.map((l) => `  building #${l.propertyId} ${l.address}: ${l.key}: ${l.why}`),
  ];
}

/** The plan, written in one transaction: each field made on the building when it has none, its value, the suites' taken off. */
export async function applyMove(businessId: number, p: MovePlan): Promise<{ values: number; years: number }> {
  const { PROPERTY, PROPERTY_STORE, MARKET_LISTING_STORE } = await import("./entities");
  const { RefusedWrite, defineCustomField } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  const said = `the building's own value, kept once on the building (upload #${p.uploadId}'s suites read it from there)`;
  return inOneTransaction(businessId, async () => {
    // Each field the buildings have none of yet, made on them as it is on the listings (same key, label, type, unit).
    for (const key of Array.from(new Set(p.moves.map((m) => m.key))).filter((k) => p.onBuilding.indexOf(k) < 0)) {
      const d = p.defs.find((x) => x.key === key)!;
      const made = await defineCustomField(businessId, PROPERTY, { key: d.key, label: d.label, type: d.type, ...(d.unit ? { unit: d.unit } : {}), ...(Array.isArray(d.choices) ? { choices: d.choices } : {}),
        differentFrom: `the building's own copy of the listings' field ${d.key}, the value every suite of the building holds, moved onto the building` } as never, { said });
      if (!made.ok) throw new RefusedWrite(`the building's field ${key} was not made: ${made.refused}`);
    }
    for (const m of p.moves) {
      const d = p.defs.find((x) => x.key === m.key)!;
      const value = d.type === "money" ? { value: m.value } : m.value;
      const f = await PROPERTY_STORE.fill(businessId, m.propertyId, { custom: { [m.key]: value } }, { said, op: "building_value" });
      if (!f.ok) throw new RefusedWrite(`building #${m.propertyId}'s ${m.key} was not written: ${f.refused}`);
      for (const id of m.listingIds) {
        const c = await MARKET_LISTING_STORE.update(businessId, id, {}, { domain: true, op: "building_value", said, clear: [m.key] });
        if (!c.ok) throw new RefusedWrite(`listing #${id}'s ${m.key} was not taken off: ${c.refused}`);
      }
    }
    for (const y of p.years) {
      const f = await PROPERTY_STORE.fill(businessId, y.propertyId, { yearBuilt: y.yearBuilt }, { said, op: "building_value" });
      if (!f.ok) throw new RefusedWrite(`building #${y.propertyId}'s year built was not written: ${f.refused}`);
    }
    return { values: p.moves.length, years: p.years.length };
  });
}
