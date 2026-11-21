/**
 * WHAT HIS OWN EXPORTS ASK FOR THAT KIND OF SPACE IN THAT TOWN (the renewals list and the renewal offer, 10-19): how many
 * listings state an asking rent, the average, the range, the files. Found through the market listing's own description
 * (entities/marketListing.ts MARKET_LISTING) by its typed filters, town and kinds of space, in its store; the figures are
 * its typed facts (rentMonthMin, per SF per month whatever the file's unit). Nothing reads a file's words here.
 * A read that fails throws: the caller says the asking rents could not be read, never "no listings".
 */
import { USE_KINDS } from "./entities/vocabularies";

type UseKind = (typeof USE_KINDS)[number];

export async function askingRentsLine(businessId: number, town: string | null | undefined, kind: string | null | undefined): Promise<string> {
  // Which one is missing, said as that (B12, 10-06).
  if (!town || !kind) return `No market line: the building has no ${!town && !kind ? "town or kind" : !town ? "town" : "kind"} on file.`;
  const { MARKET_LISTING_STORE } = await import("./entities");
  const find = async (filter: Record<string, unknown>) => {
    const found = await MARKET_LISTING_STORE.find(businessId, filter);
    if (!Array.isArray(found)) throw new Error(found.refused);
    return found;
  };
  // parse-only: membership in a typed list, our own keys
  const typedKind = (USE_KINDS as readonly string[]).includes(kind) ? (kind as UseKind) : null;
  const rows = typedKind ? await find({ town: [town], spaceUseKinds: [typedKind] }) : [];
  if (!rows.length) {
    const inTown = await find({ town: [town] });
    if (inTown.length && inTown.every((p) => !(p.facts.spaceUseKinds as unknown[] | null)?.length)) return `No market line: your exports' space use in ${town} is not read as a kind of space yet.`;
  }
  const rents = rows.map((p) => p.facts.rentMonthMin).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
  if (!rents.length) return `Your exports list no ${kind.toLowerCase()} space with an asking rent in ${town}.`;
  const avg = rents.reduce((s, x) => s + x, 0) / rents.length;
  const fileOf = (p: (typeof rows)[number]): string[] => {
    const inFiles = p.facts.inFiles as string[] | null;
    return inFiles?.length ? inFiles : typeof p.facts.lastFileName === "string" ? [p.facts.lastFileName] : [];
  };
  const files = Array.from(new Set(rows.flatMap(fileOf)));
  return `Your exports: ${rents.length} ${kind.toLowerCase()} listing${rents.length === 1 ? "" : "s"} in ${town} state an asking rent, average $${avg.toFixed(2)}/SF/mo (from $${rents[0].toFixed(2)} to $${rents[rents.length - 1].toFixed(2)})${files.length ? `; from ${files.join(", ")}` : ""}.`;
}
