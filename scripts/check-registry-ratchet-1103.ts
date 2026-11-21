/**
 * THE RATCHETS (MASTER 11-03, Phase 0; IMPACT-0, passed; desk rulings 1d to 1f). A build check, $0, no database, no model. Two lists
 * that only shrink:
 *
 *  1. scripts/registry-known-1103.txt: every finding check-registry-1103 prints today, each tagged with the item that removes it
 *     (item<TAB>finding). The build fails when
 *       a. the check finds something not on the list (a new hand-built path, an old path, a description naming a gone op);
 *       b. a known finding's old-path count went up;
 *       c. a known finding is no longer found, or its count went down, and the list was not written down to match in the same change
 *          (its item merged: its line goes, or its lower count is written, in that merge).
 *  2. scripts/instructions-known-1103.txt: the handwritten instruction strings, counted as CODE-MAP counts them (its section
 *     "Handwritten instruction strings"): in results, per file, every line of server/ holding `forClaude(`, `claudeNote(` or the words
 *     "For you, not the owner" (forClaude's own definition, whichOne.ts, not counted); in descriptions, per tool sent (a brokerage's request
 *     as built), the tool's description and every field's. The build fails when a count goes up, a file or tool not on the list has one,
 *     or a count went down and was not written down. The count is a floor: plain text written without those markers is not counted.
 *  3. Against main, a list that gained a line or raised a count: scripts/check-ratchet-shrinks-1103.ts, which needs git, so it is run by
 *     scripts/release.sh and by the GitHub checks, never on the build line (the live build has no git: check-no-git-in-build).
 *
 * Each rule is first run on made-up lists, so it is shown to fail where it should.
 *   env -u DATABASE_URL npx tsx scripts/check-registry-ratchet-1103.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const REGISTRY_KNOWN = "scripts/registry-known-1103.txt";
const INSTRUCTIONS_KNOWN = "scripts/instructions-known-1103.txt";

/** A finding's key and count: the number in "N old path(s) still present" is the count; every other finding counts 1. Pure. */
export function keyOf(finding: string): { key: string; count: number } {
  // parse-only: the registry check's own output format
  const m = /^(.*?)(\d+)( old paths? still present.*)$/.exec(finding);
  return m ? { key: `${m[1]}#${m[3].replace(/^ old paths?/, " old paths")}`, count: Number(m[2]) } : { key: finding, count: 1 };
}

/** The lines of a list file: item<TAB>finding, or kind<TAB>where<TAB>count; # lines and blanks skipped. Pure. */
function rowsOf(text: string): string[][] {
  return text.split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.split("\t"));
}

/** Counts by key. */
type Counts = Map<string, number>;

/** What a measured set says against its known list, each said. Pure. */
export function against(known: Counts, found: Counts, what: string): string[] {
  const out: string[] = [];
  for (const [k, n] of found) {
    const was = known.get(k);
    if (was == null) out.push(`${what}: new, not on the list: ${k} (${n})`);
    else if (n > was) out.push(`${what}: went up from ${was} to ${n}: ${k}`);
    else if (n < was) out.push(`${what}: went down from ${was} to ${n}, write ${n} on the list in this change: ${k}`);
  }
  for (const [k, was] of known) if (!found.has(k)) out.push(`${what}: no longer found, take its line off the list in this change: ${k} (was ${was})`);
  return out;
}

/** A list against main's list: a line added or a count raised, each said. Pure; used by check-ratchet-shrinks-1103.ts. */
export function grew(main: Counts, branch: Counts, what: string): string[] {
  const out: string[] = [];
  for (const [k, n] of branch) {
    const was = main.get(k);
    if (was == null) out.push(`${what}: the list gained a line main does not have: ${k}`);
    else if (n > was) out.push(`${what}: the list raised a count main has at ${was} to ${n}: ${k}`);
  }
  return out;
}

export const registryCounts = (text: string): Counts => {
  const m: Counts = new Map();
  for (const r of rowsOf(text)) { const { key, count } = keyOf(r.slice(1).join("\t")); m.set(key, (m.get(key) ?? 0) + count); }
  return m;
};
export const instructionCounts = (text: string): Counts => {
  const m: Counts = new Map();
  for (const r of rowsOf(text)) m.set(`${r[0]}\t${r[1]}`, Number(r[2]));
  return m;
};

/** The registry check's findings on this tree. */
function registryFound(): Counts {
  const r = spawnSync("npx", ["tsx", "scripts/check-registry-1103.ts"], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "" }, maxBuffer: 64 << 20 });
  const lines = `${r.stdout}\n${r.stderr}`.split("\n").filter((l) => l.startsWith("  - ")).map((l) => l.slice(4));
  if (r.status !== 0 && !lines.length) throw new Error(`check-registry-1103 did not run: ${r.stderr.slice(0, 500)}`);
  const m: Counts = new Map();
  for (const l of lines) { const { key, count } = keyOf(l); m.set(key, (m.get(key) ?? 0) + count); }
  return m;
}

/** Every file under a folder. */
function filesUnder(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) filesUnder(p, out);
    else if (/\.(ts|tsx|mts|mjs)$/.test(n)) out.push(p);
  }
  return out;
}

/** The handwritten instruction strings on this tree, counted as CODE-MAP counts them. */
export async function instructionsFound(): Promise<Counts> {
  const m: Counts = new Map();
  // parse-only: counting markers in source text for the ratchet; nothing here decides what the app does
  const marker = /forClaude\(|claudeNote\(|For you, not the owner/;
  const definition = /^export const forClaude = \(|^export const FOR_CLAUDE_MARK = "/; // whichOne.ts: the wrapper itself, and the mark's one definition (DECISIONS 1bx)
  for (const f of filesUnder("server").sort()) {
    const n = readFileSync(f, "utf8").split("\n").filter((l) => marker.test(l) && !definition.test(l)).length;
    if (n) m.set(`results\t${f}`, n);
  }
  const { requestTools } = await import("../server/chatRouter");
  const { moduleById } = await import("../server/verticals/registry");
  const { toClaudeRequest } = await import("../server/_core/claudeClient");
  const tools = requestTools(moduleById("realestate") as never);
  const params = { messages: [{ role: "system", content: "." }, { role: "user", content: "." }], tools, toolChoice: "auto", maxTokens: 300, reuseTtl: "1h", codeExecution: true };
  const sent = (toClaudeRequest(params as never, "claude-opus-5-5").tools ?? []) as Array<{ name?: string; type?: string; description?: unknown; input_schema?: unknown }>;
  const all = (o: unknown): string[] => {
    if (Array.isArray(o)) return o.flatMap(all);
    if (!o || typeof o !== "object") return [];
    return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (k === "description" && typeof v === "string" ? [v] : all(v)));
  };
  // GENERATED IS NOT HANDWRITTEN (item 2.11): a description equal to one the registry generates for that tool (chatRouter's
  // capabilitySpecsFor, router/describe.ts), as the same request sends it (a typed limit said in words there), is not counted; every
  // other description sent is, one each.
  const { capabilitySpecsFor } = await import("../server/chatRouter");
  const generated = new Map<string, string[]>();
  for (const t of (toClaudeRequest({ ...params, tools: capabilitySpecsFor(moduleById("realestate")) } as never, "claude-opus-5-5").tools ?? []) as typeof sent)
    generated.set(t.name ?? "", [...(typeof t.description === "string" ? [t.description] : []), ...all(t.input_schema ?? {})]);
  for (const t of sent) {
    const left = [...(generated.get(t.name ?? "") ?? [])];
    const n = [...(typeof t.description === "string" ? [t.description] : []), ...all(t.input_schema ?? {})].filter((d) => {
      const i = left.indexOf(d);
      if (i < 0) return true;
      left.splice(i, 1);
      return false;
    }).length;
    if (n) m.set(`descriptions\t${t.name ?? t.type}`, n);
  }
  return m;
}

async function main() {
  const fails: string[] = [];

  // ── 1. Each rule fails on made-up lists ─────────────────────────────────────────────────────────────────────
  const K = (o: Record<string, number>): Counts => new Map(Object.entries(o));
  const cases: Array<{ what: string; out: string[] }> = [
    { what: "a new finding", out: against(K({ a: 1 }), K({ a: 1, b: 1 }), "t") },
    { what: "a count that went up", out: against(K({ a: 2 }), K({ a: 3 }), "t") },
    { what: "a count that went down, not written", out: against(K({ a: 3 }), K({ a: 2 }), "t") },
    { what: "a finding gone, its line still listed", out: against(K({ a: 1, b: 1 }), K({ a: 1 }), "t") },
    { what: "a line added against main", out: grew(K({ a: 1 }), K({ a: 1, b: 1 }), "t") },
    { what: "a count raised against main", out: grew(K({ a: 1 }), K({ a: 2 }), "t") },
  ];
  for (const c of cases) if (!c.out.length) fails.push(`self-test: ${c.what} was not caught`);
  if (against(K({ a: 2 }), K({ a: 2 }), "t").length || grew(K({ a: 2 }), K({ a: 1 }), "t").length) fails.push("self-test: a list that matches, or only shrank, was failed");
  const k5 = keyOf("C CODE-MAP.md [document] understand, column 5: 5 old paths still present"), k4 = keyOf("C CODE-MAP.md [document] understand, column 5: 4 old paths still present"), k1 = keyOf("C CODE-MAP.md [document] understand, column 5: 1 old path still present");
  if (k5.key !== k4.key || k4.key !== k1.key || k5.count !== 5 || k1.count !== 1) fails.push("self-test: an old-path count is not read as the same finding with a count");

  // ── 2. This tree against its lists ──────────────────────────────────────────────────────────────────────────
  const regKnown = registryCounts(readFileSync(REGISTRY_KNOWN, "utf8"));
  const regFound = registryFound();
  fails.push(...against(regKnown, regFound, "registry"));
  const insKnown = instructionCounts(readFileSync(INSTRUCTIONS_KNOWN, "utf8"));
  const insFound = await instructionsFound();
  fails.push(...against(insKnown, insFound, "instruction strings"));
  const sum = (m: Counts, p = "") => Array.from(m).filter(([k]) => k.startsWith(p)).reduce((n, [, v]) => n + v, 0);
  console.log(`registry: ${sum(regFound)} found, ${sum(regKnown)} known; instruction strings: ${sum(insFound, "results")} in results, ${sum(insFound, "descriptions")} in descriptions (${sum(insKnown, "results")} and ${sum(insKnown, "descriptions")} known)`);

  if (fails.length) {
    console.error(`check-registry-ratchet-1103: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`);
    process.exit(1);
  }
  console.log("check-registry-ratchet-1103: pass (nothing new, nothing up; both lists match this tree)");
  process.exit(0);
}

if (process.argv[1]?.endsWith("check-registry-ratchet-1103.ts")) await main();
