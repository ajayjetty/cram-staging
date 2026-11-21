/**
 * ONE "OPEN DEAL", OWNED BY THE DEAL RECORD; ONE writeDeal (item 2.8 section 10; owner, MASTER "11-03 night, 7"; IMPACT-2.8 v10,
 * checker PASS VERDICT-2.8-14). A build check, $0, no database:
 *   a. the names it deleted count 0 in server, shared and client (offBook, ended, isArchived, notArchived, OPEN_STAGES, isOpenWork,
 *      listingDeals' inPlay);
 *   b. no SQL filters a deal's stage, outcome, archive or delete mark outside entities/deal.ts;
 *   c. no stage compare for openness (`!isEndedStage(`, `isEndedStage(...) ||`) outside entities/deal.ts;
 *      a line that is no openness question says why with `deal-open-ok: <why>` on it or within the two lines above;
 *   d. one exported writeDeal (entities/dealWrites.ts); the track writers and a deal store's update are called only there, and
 *      at the undo's own replay marked `deal-write-ok:`; every writeDeal call states its undo;
 *   e. the deal record's open and its SQL twin agree on every (kind, stored word) pair, read as stageNow reads them;
 *   f. each rule fails where it should (self-tests).
 *   npx tsx scripts/check-one-deal-1103.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DEAL_KIND_LIST, LEGACY_STAGE_WORDS, STAGE_WORDS } from "../shared/dealStage";

const ROOT = join(import.meta.dirname, "..");
const OWNER = "server/verticals/realestate/entities/deal.ts";
const WRITER = "server/verticals/realestate/entities/dealWrites.ts";

type Src = { path: string; text: string };
const walk = (dir: string, out: Src[] = []): Src[] => {
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (/node_modules|__tests__|\.test\.|fixtures/.test(rel)) continue; // parse-only: our own paths
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push({ path: rel, text: readFileSync(join(ROOT, rel), "utf8") }); // parse-only: a file's extension
  }
  return out;
};

/** A line is marked when it, or one of the two lines above it, says `<mark> <why>`. Pure. */
const marked = (lines: string[], i: number, mark: string): boolean =>
  [i, i - 1, i - 2].some((j) => j >= 0 && new RegExp(`${mark} \\S`).test(lines[j])); // parse-only: our own marker

const DELETED: Array<[string, RegExp]> = [
  ["offBook", /\boffBook\b/], ["isArchived", /\bisArchived\b/], ["notArchived", /\bnotArchived\b/], ["OPEN_STAGES", /\bOPEN_STAGES\b/],
  ["isOpenWork", /\bisOpenWork\b/],
  // listingDeals' inPlay (the research scorer's own `inPlay` is another thing): its definition, or an import of it.
  ["inPlay", /export const inPlay\b|\binPlay\b[^;]*from "(\.\.?\/)*listingDeals"|import\("(\.\.?\/)*listingDeals"\)[^;]*\binPlay\b|\{ inPlay[ ,}][^;]*listingDeals/],
  // dealWrites' ended: its definition, or an import of it.
  ["ended", /export const ended\b|\bended\b[^;]*from "(\.\.?\/)*(entities\/)?dealWrites"/],
];
const SQL_FILTERS = /notInArray\(\w+\.stage\b|isNull\((deals|own)\.(archivedAt|deletedAt|outcome)\)|n?e\((deals|own)\.outcome\b|\bENDED_STAGE_WORDS\b/;
const OPEN_COMPARE = /!isEndedStage\(|isEndedStage\([^)]*\)\s*\|\|/;
const TRACK_WRITERS = /\bdeal(Update|Write)WithTrack\(|\b(DEAL_STORE|LISTING_STORE)\.update\(|storeOfKind\([^)]*\)\.update\(/;

export function breaks(files: Src[]): string[] {
  const out: string[] = [];
  let writers = 0;
  for (const f of files) {
    const lines = f.text.split("\n");
    lines.forEach((line, i) => {
      const at = `${f.path}:${i + 1}`;
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // parse-only: a comment line
      for (const [name, re] of DELETED) if (re.test(line) && !f.path.endsWith("check-one-deal-1103.ts")) out.push(`a: ${at} names ${name}, deleted (the deal record's dealOpen or dealInBook)`);
      if (f.path !== OWNER && f.path !== "shared/dealStage.ts" && SQL_FILTERS.test(line) && !marked(lines, i, "deal-open-ok:")) out.push(`b: ${at} filters a deal's stage or marks in SQL outside ${OWNER}`);
      if (f.path !== OWNER && f.path !== "shared/dealStage.ts" && OPEN_COMPARE.test(line) && !marked(lines, i, "deal-open-ok:")) out.push(`c: ${at} compares a stage for openness outside ${OWNER}`);
      if (/export (async )?function writeDeal\b|export const writeDeal\b/.test(line)) { writers++; if (f.path !== WRITER) out.push(`d: ${at} exports a second writeDeal`); }
      if (f.path !== WRITER && !f.path.endsWith("dealTrackStore.ts") && TRACK_WRITERS.test(line) && !marked(lines, i, "deal-write-ok:")) out.push(`d: ${at} writes a deal past the one writeDeal`);
      if (/\bwriteDeal\(businessId,/.test(line) && !/function writeDeal/.test(line) && !/\bundo: "(his|none)"/.test(lines.slice(i, i + 3).join(" "))) out.push(`d: ${at} calls writeDeal without its undo stated`);
    });
  }
  if (writers !== 1 && files.some((f) => f.path === WRITER)) out.push(`d: ${writers} exported writeDeal, not 1`);
  return out;
}

/** Part e: the SQL twin's reading of a pair, as dealOpenSql writes it (a kind it does not know, or none, is a tenant rep). Pure. */
function endedBySql(pairs: ReadonlyArray<readonly [string, string]>, kind: string | null, stage: string | null): boolean {
  return pairs.some(([k, w]) => (k === "tenant_rep" ? kind == null || !(DEAL_KIND_LIST as readonly string[]).includes(kind) || kind === k : kind === k) && stage === w);
}

async function twinAgrees(): Promise<string[]> {
  const m = await import("../server/verticals/realestate/entities/deal") as { dealOpen?: (d: unknown) => boolean; ENDED_PAIRS?: ReadonlyArray<readonly [string, string]> };
  if (!m.dealOpen || !m.ENDED_PAIRS) return ["e: the deal record has no dealOpen and its pairs (entities/deal.ts)"];
  const { dealOpen, ENDED_PAIRS } = m as Required<typeof m>;
  const out: string[] = [];
  for (const kind of [...DEAL_KIND_LIST, null, "a_kind_not_known"]) {
    for (const stage of [...STAGE_WORDS, ...LEGACY_STAGE_WORDS, null, "a_word_not_known"]) {
      const mem = dealOpen({ kind, stage, outcome: null, archivedAt: null, deletedAt: null });
      const twin = !endedBySql(ENDED_PAIRS, kind, stage);
      if (mem !== twin) out.push(`e: (${kind}, ${stage}): open ${mem} in code, ${twin} in SQL`);
    }
  }
  // The pre-0119 case (VERDICT-2.8-13 item 1): a management deal stored "closed" is open; a tenant rep stored "closed" is not.
  if (!dealOpen({ kind: "management", stage: "closed", outcome: null, archivedAt: null, deletedAt: null })) out.push("e: a management deal stored \"closed\" reads closed");
  if (dealOpen({ kind: "tenant_rep", stage: "closed", outcome: null, archivedAt: null, deletedAt: null })) out.push("e: a tenant rep stored \"closed\" reads open");
  if (dealOpen({ kind: "tenant_rep", stage: "offer", outcome: "withdrawn", archivedAt: null, deletedAt: null })) out.push("e: a withdrawn (pre-0119 archived) deal reads open");
  if (dealOpen({ kind: "tenant_rep", stage: "offer", outcome: null, archivedAt: new Date(), deletedAt: null })) out.push("e: an archived deal reads open");
  return out;
}

const fails: string[] = [];
const selfTest = (name: string, ok: boolean) => { if (!ok) fails.push(`self-test failed: ${name}`); };
const one = (path: string, text: string) => breaks([{ path, text }]);
selfTest("a: offBook kept", one("server/x.ts", "if (offBook(d)) return;").some((b) => b.startsWith("a:")));
selfTest("a: OPEN_STAGES kept", one("server/x.ts", "const open = OPEN_STAGES.has(d.stage);").some((b) => b.startsWith("a:")));
selfTest("a: listingDeals' inPlay imported", one("server/x.ts", 'const { inPlay } = await import("./listingDeals");').some((b) => b.startsWith("a:")));
selfTest("a: the scorer's own inPlay is not it", !one("server/research/scoring.ts", "const inPlay = options.filter(playing);").length);
selfTest("b: an inline SQL filter", one("server/x.ts", "  .where(and(eq(deals.businessId, b), isNull(deals.archivedAt)));").some((b) => b.startsWith("b:")));
selfTest("b: marked with why", !one("server/x.ts", "  // deal-open-ok: the website's rule\n  isNull(deals.archivedAt),").length);
selfTest("b: the record itself may", !one(OWNER, "isNull(deals.archivedAt)").length);
selfTest("c: an open compare", one("server/x.ts", "const open = rows.filter((d) => !isEndedStage(d.stage));").some((b) => b.startsWith("c:")));
selfTest("c: a label is not one", !one("server/x.ts", "const w = isEndedStage(d.stage) ? \"ended\" : \"open\";").length);
selfTest("d: a second writeDeal", one("server/x.ts", "export async function writeDeal(a: number) {}").some((b) => b.startsWith("d:")));
selfTest("d: a write past it", one("server/x.ts", "await DEAL_STORE.update(b, id, patch, {});").some((b) => b.startsWith("d:")));
selfTest("d: the undo's replay marked", !one("server/x.ts", "// deal-write-ok: the undo's replay\nawait dealUpdateWithTrack(s, b, id, f, {});").length);
selfTest("d: undo not stated", one("server/x.ts", "await writeDeal(businessId, d, {}, \"touch\", { domain: false });").some((b) => b.startsWith("d:")));
selfTest("d: undo stated", !one("server/x.ts", "await writeDeal(businessId, d, {}, \"touch\", { undo: \"none\", domain: false });").length);
selfTest("e: a twin that misreads a pair", endedBySql([["tenant_rep", "won"]], "management", "won") === false);

const files = [...walk("server"), ...walk("shared"), ...walk("client/src")];
const found = breaks(files);
const twin = await twinAgrees();
const all = [...fails, ...found, ...twin];
if (all.length) {
  console.error(`check-one-deal-1103: FAIL (${all.length})\n  ${all.join("\n  ")}`);
  process.exit(1);
}
console.log(`check-one-deal-1103: pass (open and on his books are the deal record's alone; one writeDeal, its undo stated at every call; the SQL twin agrees with stageNow on ${(DEAL_KIND_LIST.length + 2) * (STAGE_WORDS.length + LEGACY_STAGE_WORDS.length + 2)} pairs)`);
process.exit(0);
