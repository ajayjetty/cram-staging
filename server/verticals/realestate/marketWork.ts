/**
 * WHAT AN EXPORT IS, THE MOMENT IT LANDS (the upload's own note, index.ts onDocument): its kind, its listings and its
 * fields, whether it was already on file, and how many of its properties are also in the other exports. Browsing his
 * market is query_records kind market_listing (its typed filters, the files it is in, view files); ranking listings
 * against one client stays the client search's ranking.
 */
import { marketExports, marketExportsFrom, parsedOf } from "./scoreWork";
import { inventoryOf } from "./exportInventory";
import { exportHeads, marketReadings } from "./marketStore";
import { columnMapsOf } from "./columnMaps";

const n = (x: number) => x.toLocaleString("en-US");
type Export = Awaited<ReturnType<typeof marketExports>>[number];

/** How the note of an export no listings could be read out of begins (index.ts, onDocument). */
export const NO_LISTINGS_READ = "I could not read listings out of";

/**
 * WHAT AN EXPORT IS, THE MOMENT IT LANDS (New feature 37, the owner 09-29: "check it against
 * what we have and tell them I have this file"). Its kind, its listings and its fields, from
 * its own cells; whether it was already on file; how many of its properties are also in the
 * other exports; and what he can ask of it. Read from the record, no model asked.
 */
export async function describeNewExport(businessId: number, documentId: number, again = false): Promise<string | null> {
  // THIS FILE FIRST, FROM ITS OWN READINGS ONLY (fix 2, the owner's go 10-21: naming a new report read every reading of the account,
  // 58 s on a test account from the laptop, to say it has no listings yet). A file's own line of the inventory is made from its own
  // readings alone (exportInventory.ts inventoryOf), so this is the same answer; a file with listings is said against every
  // export below, which reads them all, as it must: its kind beside theirs, the listings in all, the properties they share.
  // Each reading's typed facts, here and below: what it is, its listings, fields and shared properties read no cell (fix 4).
  const [heads, ownRows, maps] = await Promise.all([exportHeads(businessId), marketReadings(businessId, [documentId], { cells: false }), columnMapsOf(businessId)]);
  const own = marketExportsFrom(heads, ownRows, maps).find((e) => e.id === documentId);
  if (!own) return null;
  const zone = await (await import("../../zone")).shownZoneOfId(businessId);
  const first = inventoryOf([own], parsedOf, zone).files[0];
  if (!first?.listings) return first?.problem ? `${NO_LISTINGS_READ} ${own.fileName}: ${first.problem}.` : null;
  const exports: Export[] = await marketExports(businessId, { cells: false });
  const self = exports.find((e) => e.id === documentId);
  if (!self) return null;
  const parse = (e: Export) => parsedOf(e);
  const inv = inventoryOf(exports, parse, zone);
  const mine = inv.files[exports.indexOf(self)];
  if (!mine?.listings) return mine?.problem ? `${NO_LISTINGS_READ} ${self.fileName}: ${mine.problem}.` : null;
  const lines = [
    // parse-only: "a" or "an" before a stored kind
    `${again ? "It is" : "It reads as"} ${mine.kind ? `${/^[aeiou]/i.test(mine.kind) ? "an" : "a"} ${mine.kind.toLowerCase()} export` : "a market export"}: ${n(mine.listings)} listings, with ${mine.fields.join(", ")}.`,
  ];
  // How much of the file was read, in rows, so a short reading is never silent (Bug 130).
  const p = parse(self);
  const buildings = p.options.length;
  // The file's own row count, as kept typed on its document (G3.14c: counted as it landed and as it was imported).
  const inFile = (await (await import("./listingsTable")).rowsInFileOf(businessId, documentId)) ?? 0;
  const read = p.rows ?? buildings;
  const further = p.options.reduce((k, o) => k + (o.otherListings?.length ?? 0), 0);
  const repeated = read - buildings - further;
  if (inFile > 0) {
    const parts = [
      further ? `${n(buildings)} buildings` : "",
      further ? `${n(further)} further listing${further === 1 ? "" : "s"} in buildings already counted, each kept with its own size, rent and broker` : "",
      repeated > 0 ? `${n(repeated)} row${repeated === 1 ? "" : "s"} that repeat${repeated === 1 ? "s" : ""} another exactly` : "",
    ].filter(Boolean);
    lines.push(`${read === inFile ? `I read all ${n(inFile)} rows of the file` : `I read ${n(read)} of the ${n(inFile)} rows in the file; the other ${n(inFile - read)} carry no address`}${parts.length ? `: ${parts.join("; ")}` : ""}.`);
  }
  // Its overlap with every other export on file, by address, suite and ZIP.
  const overlaps = new Map<string, number>();
  for (const s of inv.shared) {
    // parse-only: a file name in a typed list of file names
    if (!s.files.includes(self.fileName)) continue;
    for (const f of s.files) if (f !== self.fileName) overlaps.set(f, (overlaps.get(f) ?? 0) + 1);
  }
  // parse-only: a file name in a typed list of file names
  const sharedWithOthers = inv.shared.filter((s) => s.files.includes(self.fileName)).length;
  if (exports.length > 1) {
    lines.push(sharedWithOthers
      ? `${n(sharedWithOthers)} of its properties ${sharedWithOthers === 1 ? "is" : "are"} also in your other exports (${Array.from(overlaps.entries()).sort((a, b) => b[1] - a[1]).map(([f, k]) => `${k} in ${f}`).join("; ")}); a search across them shows each once.`
      : `None of its properties are in your other exports.`);
    const sameKind = inv.files.filter((f) => f.fileName !== self.fileName && f.kind && f.kind === mine.kind);
    if (sameKind.length) lines.push(`You also have ${sameKind.map((f) => `${f.fileName} (${n(f.listings)} listings, uploaded ${f.uploadedAt})`).join(" and ")} of the same kind; name the one you mean, or search them together.`);
    lines.push(`${n(exports.length)} exports on file, ${n(inv.total)} listings in all. Ask about this one, rank it for a client, or search all of them together.`);
  } else {
    lines.push(`Ask me about it, or rank it for a client.`);
  }
  return lines.join("\n");
}
