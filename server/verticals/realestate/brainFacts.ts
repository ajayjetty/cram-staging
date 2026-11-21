/**
 * WHAT THE BROKERAGE ADDS TO WHAT CLAUDE KNOWS EACH TURN, AND ITS OWN RECORD NAMES (G3.15b: moved here from chatRouter.ts and
 * readFile.ts, which imported this trade; the module's hooks brainFacts, recordName and headingRowFor now).
 */

/** Open repair requests: the tasks the tenant-texting line files, not yet done. */
export async function openRepairCount(businessId: number): Promise<number> {
  // A repair is a task with its own row in repairs (repairStore.ts), never found by its title.
  const { repairTaskRows } = await import("./repairStore");
  // parse-only: typed task status
  return (await repairTaskRows(businessId)).filter(({ task }) => !["done", "completed", "cancelled"].includes(task.status ?? "")).length;
}

/** A tenancy's name by its id, with its unit and building (a handoff about a tenant); null: not this business's. Undefined: not a kind of this trade's. */
export async function tradeRecordName(businessId: number, kind: string, id: number): Promise<string | null | undefined> {
  if (kind !== "tenancy") return undefined;
  // The tenancy and its building, each through its store (G3.2).
  const { PROPERTY_STORE, TENANCY_STORE } = await import("./entities");
  const t = await TENANCY_STORE.get(businessId, id);
  if (!t) return null;
  const b = typeof t.facts.propertyId === "number" ? await PROPERTY_STORE.get(businessId, t.facts.propertyId) : null;
  const address = (b?.facts.address as string | null) ?? null;
  return `${t.label.trim() || `tenant #${id}`}${t.facts.unit ? `, ${String(t.facts.unit)}` : ""}${address ? ` at ${address}` : ""}`;
}

/** The heading row Claude named for this file (the upload op name, columns.headerRow), as a finder over its rows; undefined when none. */
export async function headingRowOf(businessId: number, documentId: number): Promise<((rows: string[][]) => number) | undefined> {
  const m = await import("./columnMaps");
  const columns = (await m.columnMapsOf(businessId)).get(documentId) ?? null;
  return columns ? (rows: string[][]) => m.headingRowIn(rows, columns) : undefined;
}
