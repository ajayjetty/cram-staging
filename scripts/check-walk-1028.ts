/**
 * EVERY RECORD ONCE, WALKED BY nextOffset (the desk 10-28, P1: on a copy of live, 36's deals with includeClosed came back as 21 rows on page 1
 * and none at offset 21, total 22; with every field selected 18 of 22, won deals #404, #405, #406 and #408 never read). A kind over two
 * contracts on one table (the deal door: deals and listings) read each contract's page at the offset and put the pages together. A build
 * check ($0, no database): the merged page (queryRecords.ts mergedPage) on fixture lists of two and three contracts, interleaved, with ties
 * and empty order values, sorted up and down, walked by every page size from 1 to 9 and by pages cut shorter (as a long answer is cut to fit):
 * every id comes back once and the count equals the total. And the read gives each contract offset + limit rows from its first and cuts once.
 * Not covered: the database's own order of a part is not run here; scripts/reads/walk-all.mts walks every kind of an account on a copy.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { mergedPage } = (await import("../server/records/queryRecords")) as { mergedPage?: <T extends { id: number; _keys?: unknown[] }>(parts: T[][], dirs: number[], start: number, pageSize: number) => T[] };
if (typeof mergedPage !== "function") fails.push("a kind over several contracts has no one merged page: each contract's page is read at the offset and put together");

type R = { id: number; _keys: unknown[] };
// Three contracts' rows of one kind, each in the kind's order as its own read returns them (a day, then the newest #id).
const day = (d: number | null) => (d == null ? null : Date.UTC(2026, 9, d));
const all: R[][] = [
  [[404, 1], [405, 1], [406, 3], [408, null], [410, 9], [412, 12], [414, 12], [420, 20]],
  [[401, 1], [403, 3], [407, 7], [409, null], [411, 11], [413, 12], [419, 19], [421, 21], [425, 25]],
  [[402, 2], [415, 15], [416, null], [417, 12]],
].map((part) => part.map(([id, d]) => ({ id: id as number, _keys: [day(d as number | null)] })));
const cmp = (a: unknown, b: unknown, dir: number) => (a == null || b == null ? (a == null && b == null ? 0 : a == null ? 1 : -1) : (a! < b! ? -1 : a! > b! ? 1 : 0) * dir);
if (typeof mergedPage === "function") for (const parts of [all.slice(0, 2), all]) for (const dir of [-1, 1]) {
  const ordered = (part: R[]) => part.slice().sort((a, b) => cmp(a._keys[0], b._keys[0], dir) || b.id - a.id);
  const sorted = parts.map(ordered);
  const total = sorted.reduce((n, p) => n + p.length, 0);
  for (let pageSize = 1; pageSize <= 9; pageSize++) for (const cut of [0, 1, 2]) {
    const seen: number[] = [];
    let offset = 0;
    for (let call = 0; call < 100 && offset < total; call++) {
      // Each contract's own read: its first offset + limit rows (queryRecords.ts readOne with the merged page's window).
      const page = mergedPage(sorted.map((p) => p.slice(0, offset + pageSize)), [dir], offset, pageSize);
      // An answer too long to give whole is cut to its first rows that fit (queryTool.ts); the next offset is where it was cut.
      const given = cut && page.length > 1 ? page.slice(0, Math.max(1, page.length - cut)) : page;
      seen.push(...given.map((r) => r.id));
      offset += given.length;
      if (!given.length) break;
    }
    const want = parts.flat().slice().sort((a, b) => cmp(a._keys[0], b._keys[0], dir) || b.id - a.id).map((r) => r.id);
    if (seen.length !== total || new Set(seen).size !== total || seen.join() !== want.join()) {
      fails.push(`${parts.length} contracts, ${dir < 0 ? "newest" : "oldest"} first, ${pageSize} a page, cut by ${cut}: read ${seen.length} (${new Set(seen).size} distinct) of ${total}, in order: ${seen.join() === want.join()}`);
      break;
    }
  }
}

// The read: each contract reads offset + limit rows from its first, the rows together cut once at the offset, the total and hasMore of that list.
const qr = readFileSync("server/records/queryRecords.ts", "utf8");
if (qr.indexOf("const partArgs = contracts.length > 1 ? { ...args, window: start + pageSize } : args;") < 0
  || qr.indexOf("readOne(ctx, c, kind, partArgs, own,") < 0
  || qr.indexOf("const rows = mergedPage(outs.map((o) => (\"rows\" in o ? o.rows : [])), dirs, start, pageSize)") < 0
  || qr.indexOf("hasMore: start + rows.length < total,") < 0
  || qr.indexOf("args = { ...args, window: undefined };") < 0) fails.push("a kind over several contracts reads each contract's page at the offset, not one list cut once");

if (fails.length) { console.error(`check-walk-1028: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-walk-1028: a kind over several contracts, walked by nextOffset at every page size and cut, gives every record once, in one order, as many as the total");
process.exit(0);
