/**
 * THE 22 HELD PLACES (1fz, 2.10 part B; R3 11-05). A build check, $0, no database, no model. Each place the 1fz work held is named here
 * by its file and the hand-built code it holds; the check counts how many are still in the tree. The count only goes down: more than
 * LEFT_AT_MOST fails, and fewer fails until LEFT_AT_MOST is written down to match in the same change. The end is 0.
 * Groups (bug-lane-1fz-waiting-1104.md): the update-or-insert places (now the store's put), the erase door, the listings reads and the
 * batch cell insert. The 3 thread reads declared in crossAccountReads.ts are declared reads, not hand-built, and are not counted.
 * Shown failing first on made-up sources.
 *   env -u DATABASE_URL npx tsx scripts/check-held-places-r3.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
import { readFileSync } from "node:fs";

/** A held place: its file, what it is, and the text of its hand-built code (parse-only: our own source). */
type Place = { file: string; what: string; code: string };
export const PLACES: Place[] = [
  { file: "server/marketFeed.ts", what: "market finds reopened", code: "await db.update(opportunities)\n    .set({ state: \"available\"" },
  { file: "server/marketFeed.ts", what: "a market find kept on its source", code: "db.insert(opportunities).values(row as any).onConflictDoUpdate(" },
  { file: "server/marketFeed.ts", what: "a market card dismissed", code: ".set({ state: \"dismissed\", resolvedAt: new Date() })" },
  { file: "server/db.ts", what: "derived opportunities kept on their source", code: "    .insert(opportunities)\n    .values(rows.map(" },
  { file: "server/db.ts", what: "an opportunity changed", code: "    .update(opportunities)\n    .set(data)" },
  { file: "server/db.ts", what: "an opportunity's rank", code: ".set({ score: s.score, reason: s.reason ?? null, scoredAt: now })" },
  { file: "server/db.ts", what: "unseen opportunities closed", code: "    .update(opportunities)\n    .set({\n      state: \"done\"," },
  { file: "server/outreach.ts", what: "an outreach's people", code: ".onConflictDoUpdate({ target: [outreachPeople.taskId, outreachPeople.position]" },
  { file: "server/sandboxFiles.ts", what: "the sandbox's last place", code: "max(sandboxFiles.position)" },
  { file: "server/sandboxFiles.ts", what: "a file kept in the sandbox", code: ".onConflictDoUpdate({ target: [sandboxFiles.taskId, sandboxFiles.fileKind, sandboxFiles.fileRef]" },
  { file: "server/verticals/realestate/heldDocuments.ts", what: "a held email's document", code: "db.insert(taskDocuments)" },
  { file: "server/verticals/realestate/documentValues.ts", what: "a document's links", code: ".onConflictDoUpdate({ target: [deliverableLinks.deliverableId, deliverableLinks.role, deliverableLinks.position]" },
  { file: "server/verticals/realestate/listingCellStore.ts", what: "new cells in one insert", code: "d.insert(listingCells).values(fresh" },
  { file: "server/knowledge.ts", what: "erase: what did not go out", code: "tx.update(draftActions).set({ wentOut: null }" },
  { file: "server/knowledge.ts", what: "erase: change lines blanked", code: "tx.update(recordChanges).set({ patch: ERASED" },
  { file: "server/verticals/realestate/listingCellStore.ts", what: "cells read for many readings", code: "d.select().from(listingCells).where(and(eq(listingCells.businessId, businessId), inList(col" },
  { file: "server/verticals/realestate/uploadAgainstReading.ts", what: "a reading's typed cells", code: "db.select({ key: listingCells.fieldKey }).from(listingCells)" },
  { file: "server/verticals/realestate/uploadV2/fromText.ts", what: "a kept reading (repair)", code: "db.select().from(uploadReadings)" },
  { file: "server/verticals/realestate/uploadV2/keep.ts", what: "a kept reading (resave)", code: "db.select().from(uploadReadings)" },
];
/** Places still hand-built in this tree (1fz left 19 of the 22 counted here; the 3 declared thread reads stay declared). */
const LEFT_AT_MOST = 0;

/** The places found in the sources given. Pure. */
export function found(read: (file: string) => string, places = PLACES): Place[] {
  return places.filter((p) => read(p.file).includes(p.code));
}

const fails: string[] = [];
// Red first: a made-up tree holding two places is found to hold two, and one holding none, none.
const made: Record<string, string> = { "a.ts": "x; db.insert(taskDocuments).values(y)", "b.ts": "nothing here" };
const two = [{ file: "a.ts", what: "w", code: "db.insert(taskDocuments)" }, { file: "a.ts", what: "w", code: "x;" }, { file: "b.ts", what: "w", code: "insert(" }];
if (found((f) => made[f] ?? "", two).length !== 2) fails.push("the check did not find the 2 places in its made-up tree");
if (found(() => "", two).length !== 0) fails.push("the check found places in an empty tree");

const here = found((f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } });
if (here.length > LEFT_AT_MOST) fails.push(`${here.length} held places are hand-built, more than ${LEFT_AT_MOST}: ${here.map((p) => `${p.file} (${p.what})`).join("; ")}`);
if (here.length < LEFT_AT_MOST) fails.push(`${here.length} held places are left, fewer than ${LEFT_AT_MOST}: write ${here.length} as LEFT_AT_MOST in this change`);
if (fails.length) { console.error(`check-held-places-r3: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-held-places-r3: pass (${here.length} of ${PLACES.length} held places still hand-built${here.length ? `: ${here.map((p) => p.what).join("; ")}` : ""})`);
process.exit(0);
