/**
 * A CHANGE IS SAID IN HIS WORDS (L123 with L100 and L101, the owner 10-23: change cards said "status, detail, status, finished...",
 * "client's cap on yearly increases unit", unit code words and ISO times). A build check ($0, no database): every field of every
 * contract, changed from nothing to a value of its own kind, through the one renderer of change lines and undo lines
 * (display.ts changeLines, backLines). It fails on a line that names a part of a fact (a unit, a basis, "as said"), a value said as an
 * ISO time, a fact said twice, a figure's unit said as its stored code word, or a link by #id said. Fails with what it found.
 */
const { allEntities } = await import("../server/entities/registry");
const { changeLines, backLines } = await import("../server/entities/display");
type EntityContract = import("../server/entities/defineEntity").EntityContract;

const contracts = Array.from((await allEntities()).values()) as EntityContract[];
const fails: string[] = [];
const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/; // parse-only: the check's own read of what our renderer wrote
const PART = / (unit|basis|as said)$/; // parse-only: the check's own read of our labels
let lines = 0;
for (const c of contracts) {
  const after: Record<string, unknown> = {};
  const units: string[] = [];
  for (const [name, d] of Object.entries(c.fields)) {
    const f = c.facts[d.fact] as { kind: string; vocabulary?: readonly string[]; units?: readonly string[]; bases?: readonly string[] };
    if (d.part === "value") after[name] = 3;
    else if (d.part === "unit") { after[name] = f.units?.[0] ?? null; if (f.units?.[0]) units.push(f.units[0]); }
    else if (d.part === "basis") after[name] = f.bases?.[0] ?? null;
    else if (d.part === "words") after[name] = null;
    else if (f.kind === "datetime") after[name] = "2026-10-23T19:44:06.765Z";
    else if (f.kind === "date") after[name] = "2026-10-23";
    else if (f.kind === "enum") after[name] = f.vocabulary?.[0] ?? null;
    else if (f.kind === "integer" || f.kind === "number") after[name] = 3;
    else if (f.kind === "boolean") after[name] = true;
    else if (f.kind === "ref") after[name] = 7;
    else if (f.kind === "text" || f.kind === "words") after[name] = "words";
  }
  const fields = Object.keys(c.fields);
  const got = changeLines(c, fields, {}, after, "America/Los_Angeles");
  const back = backLines(c, fields, after, "America/Los_Angeles");
  lines += got.length + back.length;
  const seen = new Set<string>();
  for (const l of got) {
    const ownLabel = (label: string) => Object.values(c.facts).some((f) => f.label === label);
    if (PART.test(l.field) && !ownLabel(l.field)) fails.push(`${c.name}: a change line names a part of a fact: "${l.field}"`);
    if (seen.has(l.field)) fails.push(`${c.name}: "${l.field}" is said twice in one change`);
    seen.add(l.field);
    if (ISO.test(l.after)) fails.push(`${c.name}: "${l.field}" is said as an ISO time: ${l.after}`);
    for (const u of units) if (u.indexOf("_") >= 0 && l.after.indexOf(u) >= 0) fails.push(`${c.name}: "${l.field}" says the unit as its stored code word: ${l.after}`);
    if (/^#?\d+$/.test(l.after) && Object.values(c.fields).some((d) => c.facts[d.fact].label === l.field && c.facts[d.fact].kind === "ref")) fails.push(`${c.name}: a link by #id is said: "${l.field}"`); // parse-only: our own output
  }
  for (const b of back) {
    if (ISO.test(b)) fails.push(`${c.name}: an undo line says an ISO time: ${b}`);
    if (PART.test(b.split(" back to ")[0]) && !Object.values(c.facts).some((f) => f.label === b.split(" back to ")[0])) fails.push(`${c.name}: an undo line names a part of a fact: "${b}"`);
  }
}
if (fails.length) { console.error(`check-change-lines: FAIL (${fails.length})\n  ${fails.slice(0, 40).join("\n  ")}`); process.exit(1); }
console.log(`check-change-lines: ${contracts.length} contracts, ${lines} change and undo lines, each in his words`);
