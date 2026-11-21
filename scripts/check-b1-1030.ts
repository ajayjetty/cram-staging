/**
 * A DOCUMENT'S STATUS COUNTS ITS BLANKS (B1, the owner's build-1030; inv-1029 (j): letter 1488, 12 blanks, said "ready" on its card and on
 * the next step's line). A build check ($0, no database, no model): fails with what it found.
 *  - a ready document with blanks still empty is said "<n> still blank" through the one display path (display.ts, EntitySpec.display.saidWith);
 *  - with none left, or no count kept, it is said "ready"; a held document keeps its own words;
 *  - its stored status is not changed (a ready letter's link opens); the count is written with its paper's blanks (documentValues.ts);
 *  - 0191 adds the count, filled only from each paper's own typed list.
 * Not covered: a document whose blanks are filled by hand in Word after it was made (not on file).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { DOCUMENT } = await import("../server/entities/horizontal/document");
const { displayOf, displayLine } = await import("../server/entities/display");
const line = (facts: Record<string, unknown>) => displayLine(displayOf(DOCUMENT as never, { facts: { title: "Letter of intent: Northwind Dental", kind: "loi", ...facts } } as never));
const twelve = line({ status: "ready", blanksLeft: 12 });
if (!twelve.includes("12 still blank") || /\bready\b/.test(twelve)) fails.push(`a ready letter with 12 blanks reads: "${twelve}"`);
for (const [facts, want] of [[{ status: "ready", blanksLeft: 0 }, "ready"], [{ status: "ready" }, "ready"], [{ status: "needs_owner", blanksLeft: 12 }, "waiting for your look"]] as const) {
  const l = line(facts as never);
  if (!l.includes(want) || l.includes("still blank")) fails.push(`${JSON.stringify(facts)} reads: "${l}", expected "${want}"`);
}
if (/blanks ?left|blanksLeft/i.test(twelve)) fails.push("the count's own name is on the line");
const dv = readFileSync("server/verticals/realestate/documentValues.ts", "utf8");
if (dv.indexOf("if (p.blanks !== undefined) await updateDeliverable(businessId, deliverableId, { blanksLeft: p.blanks?.length ?? 0 }") < 0) fails.push("the count is not written with the paper's blanks");
const mig = readFileSync("drizzle/migrations/0191_document_blanks_left.sql", "utf8");
if (!mig.includes('ADD COLUMN IF NOT EXISTS "blanksLeft" integer') || !mig.includes('array_length(p."blanks", 1)') || !mig.includes('d."blanksLeft" IS NULL')) fails.push("0191 does not add the count and fill it from each paper's own list only");
if (fails.length) { console.error(`check-b1-1030: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-b1-1030: a ready document with blanks still empty is said by its count ("${twelve}"); its status and link stay`);
process.exit(0);
