/**
 * AN OPEN DEAL IS ONE IN PLAY (L121, the owner 10-23: right after Juniper won, "is 610B still available?" listed Juniper among the open
 * deals). deals.ts listDeals is every deal on his book, won and lost ones too. A build check over the source ($0): every list it feeds
 * that is named open (a variable open..., or a part read as "his open deals") leaves the won and lost out (the deal record's dealOpen, item 2.8 section 10) in the same
 * function, or is named here with why. Fails with what it found.
 */
import { codeGrep } from "./codeGrep.mjs";
import { readFileSync } from "node:fs";

/** Lists named open that are the whole book on purpose: its own why. */
const KNOWN: Record<string, string> = {
  "server/verticals/realestate/docWork.ts": "every deal's title and kind by id, open and archived, so a document names its deal whatever became of it",
  "server/verticals/realestate/focus.ts const openDeals = await pr.part": "the deals a pointer may name: the last turn's deal stays its pointer once won; the open-deals line filters (openDealsLine)",
};
const fails: string[] = [];
const hits = codeGrep('(const|let) open[A-Za-z]* = .*listDeals\\(|"his open deals", listDeals\\(', { E: true, dirs: ["server"] }).split("\n").filter(Boolean);
for (const h of hits) {
  const [file, line] = h.split(":");
  if (KNOWN[file] || Object.keys(KNOWN).some((k) => k.startsWith(`${file} `) && h.indexOf(k.slice(file.length + 1)) >= 0)) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  const near = lines.slice(Number(line) - 1, Number(line) + 6).join("\n");
  // Item 2.8 section 10: an open deal is the deal record's one definition (entities/deal.ts dealOpen), the won and lost left out there.
  if (near.indexOf("dealOpen(") < 0) fails.push(`${file}:${line} a list named open is every deal on the book: leave the won and lost out (the deal record's dealOpen), or name it in this check with why`);
}
if (fails.length) { console.error(`check-open-deals: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-open-deals: ${hits.length} list(s) named open read from the book, each leaves the won and lost out or is named with why`);
