/**
 * THE LISTINGS READ BEFORE 0195, MADE TYPED (build-1030 M1 and M2, for the owner's yes). A report read before the reader knew them kept
 * its largest contiguous size and whether a space is divisible among the extras (extras.building_contiguous_sf, extras.divisible,
 * each a typed {value} Claude passed), and left the town empty where the file names none. The plan lists, per listing, the typed
 * column it would fill and from what; apply writes exactly the plan in one transaction. Only an empty column is filled; a value on
 * file is never changed, and the extras stay as they are (rule 5: nothing is wiped). No model call; no word is read: the extras'
 * values are the typed ones Claude passed, and a town is the US postal table's for the row's ZIP.
 */
import { getSql } from "../../db";
import { townOfZip } from "../../modules/file-reading/zipTown";
import { kindsOfAll, kindsOfSpaceUse } from "./spaceUseTable";

export type TypedRepair = { id: number; address: string; maxContigSf: number | null; divisible: boolean | null; town: string | null };

/** What the repair would write on one account's listings, each an empty column and the value it takes. Read only. */
export async function typedRepairPlan(businessId: number): Promise<TypedRepair[]> {
  const sql = await getSql();
  if (!sql) throw new Error("the database is not available just now");
  const rows = await sql<Array<{ id: number; address: string; zip: string | null; town: string | null; maxContigSf: number | null; divisible: boolean | null; contig: unknown; div: unknown }>>`
    select id, address, zip, town, "maxContigSf", divisible,
           extras->'building_contiguous_sf'->'value' as contig, extras->'divisible'->'value' as div
      from listings where "businessId" = ${businessId} order by id`;
  const out: TypedRepair[] = [];
  for (const r of rows) {
    const maxContigSf = r.maxContigSf == null && typeof r.contig === "number" && r.contig > 0 ? Math.round(r.contig) : null;
    const divisible = r.divisible == null && typeof r.div === "boolean" ? r.div : null;
    const town = r.town == null ? townOfZip(r.zip)?.city ?? null : null;
    if (maxContigSf != null || divisible != null || town != null) out.push({ id: r.id, address: r.address, maxContigSf, divisible, town });
  }
  return out;
}

/** The plan as lines for the owner: one per listing, what it fills. Pure. */
export function typedRepairLines(plan: TypedRepair[]): string[] {
  const n = (k: keyof TypedRepair) => plan.filter((p) => p[k] != null).length;
  return [
    `${plan.length} listings: largest contiguous size ${n("maxContigSf")}, divisible ${n("divisible")}, town from ZIP ${n("town")}.`,
    ...plan.map((p) => [`#${p.id} ${p.address}:`,
      p.maxContigSf != null ? `largest contiguous ${p.maxContigSf.toLocaleString("en-US")} SF` : "",
      p.divisible != null ? `divisible ${p.divisible ? "yes" : "no"}` : "",
      p.town != null ? `town ${p.town} (from ZIP)` : ""].filter(Boolean).join(" ")),
  ];
}

/** Writes exactly the plan, each column only while it is still empty, in one transaction. Returns how many columns it filled. */
export async function applyTypedRepair(businessId: number, plan: TypedRepair[]): Promise<number> {
  const sql = await getSql();
  if (!sql) throw new Error("the database is not available just now");
  let filled = 0;
  await sql.begin(async (tx) => {
    for (const p of plan) {
      if (p.maxContigSf != null) filled += (await tx`update listings set "maxContigSf" = ${p.maxContigSf} where id = ${p.id} and "businessId" = ${businessId} and "maxContigSf" is null`).count;
      if (p.divisible != null) filled += (await tx`update listings set divisible = ${p.divisible} where id = ${p.id} and "businessId" = ${businessId} and divisible is null`).count;
      if (p.town != null) filled += (await tx`update listings set town = ${p.town}, "townSource" = 'zip' where id = ${p.id} and "businessId" = ${businessId} and town is null`).count;
    }
  });
  return filled;
}

/**
 * THE KINDS OF SPACE BY THE REFERENCE TABLE (the owner's ruling, 10-30: spaceUseTable.ts): each listing with no kinds whose space use
 * the table holds, and each client search with no kinds whose use words the table holds. A value the table does not hold is listed
 * as unverified, never filled. Read only.
 */
export type UseRepair = {
  listings: Array<{ id: number; address: string; spaceUse: string; kinds: string[] }>;
  searches: Array<{ id: number; label: string; useWords: string[]; kinds: string[] }>;
  notInTable: Array<{ value: string; rows: number; of: "listing" | "search" }>;
  /** Every distinct space use on file and its kinds by the table (null when it is not in it). */
  values: Array<{ value: string | null; rows: number; kinds: string[] | null }>;
};

export async function useRepairPlan(businessId: number): Promise<UseRepair> {
  const sql = await getSql();
  if (!sql) throw new Error("the database is not available just now");
  const ls = await sql<Array<{ id: number; address: string; spaceUse: string | null; typed: boolean }>>`
    select id, address, "spaceUse", "spaceUseKinds" is not null as typed from listings where "businessId" = ${businessId} and "removedAt" is null order by id`;
  const ss = await sql<Array<{ id: number; label: string; useWords: string[] | null }>>`
    select id, label, "useWords" from searches where "businessId" = ${businessId} and "kindKeys" is null and "useWords" is not null order by id`;
  const out: UseRepair = { listings: [], searches: [], notInTable: [], values: [] };
  const byValue = new Map<string | null, number>();
  for (const l of ls) {
    byValue.set(l.spaceUse, (byValue.get(l.spaceUse) ?? 0) + 1);
    const k = l.typed || !l.spaceUse ? null : kindsOfSpaceUse(l.spaceUse);
    if (k) out.listings.push({ id: l.id, address: l.address, spaceUse: l.spaceUse!, kinds: k });
  }
  for (const [value, rows] of Array.from(byValue.entries())) {
    const kinds = kindsOfSpaceUse(value);
    out.values.push({ value, rows, kinds });
    if (value && !kinds) out.notInTable.push({ value, rows, of: "listing" });
  }
  out.values.sort((a, b) => b.rows - a.rows);
  for (const s of ss) {
    const k = kindsOfAll(s.useWords);
    if (k) out.searches.push({ id: s.id, label: s.label, useWords: s.useWords!, kinds: k });
    else for (const w of s.useWords ?? []) if (!kindsOfSpaceUse(w)) out.notInTable.push({ value: w, rows: 1, of: "search" });
  }
  return out;
}

/** The plan as lines for the owner: every value and its kinds, what is filled, what is not in the table. Pure. */
export function useRepairLines(p: UseRepair): string[] {
  return [
    "Every space use on file, its listings, and its kinds by the table:",
    ...p.values.map((v) => `  ${v.value == null ? "(none stated)" : `"${v.value}"`}: ${v.rows} listing${v.rows === 1 ? "" : "s"}, ${v.kinds ? v.kinds.join(" and ") : v.value == null ? "no use stated, unverified" : "NOT IN THE TABLE, unverified"}`),
    `${p.listings.length} listings get their kinds; ${p.searches.length} client search${p.searches.length === 1 ? "" : "es"}: ${p.searches.map((s) => `#${s.id} ${s.label} (${s.useWords.join(", ")}: ${s.kinds.join(" and ")})`).join("; ") || "none"}.`,
    `Not in the table (unverified, for the owner): ${p.notInTable.map((n) => `"${n.value}" (${n.of}${n.of === "listing" ? `, ${n.rows}` : ""})`).join("; ") || "none"}.`,
  ];
}

/** Writes exactly the plan, each column only while it is still empty, in one transaction. Returns how many rows it filled. */
export async function applyUseRepair(businessId: number, p: UseRepair): Promise<number> {
  const sql = await getSql();
  if (!sql) throw new Error("the database is not available just now");
  let filled = 0;
  await sql.begin(async (tx) => {
    for (const l of p.listings) filled += (await tx`update listings set "spaceUseKinds" = ${l.kinds} where id = ${l.id} and "businessId" = ${businessId} and "spaceUseKinds" is null`).count;
    for (const s of p.searches) filled += (await tx`update searches set "kindKeys" = ${s.kinds} where id = ${s.id} and "businessId" = ${businessId} and "kindKeys" is null`).count;
  });
  return filled;
}
