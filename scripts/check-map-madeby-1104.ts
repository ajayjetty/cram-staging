/**
 * THE MAP'S TRACED ROWS AGREE WITH THE REGISTRY (toolgen, 11-04). A build check, $0, no database, no model. CODE-MAP.md's "other kinds" rows
 * traced on 11-04 say who makes each kind; each must agree with what the kind declares (records/types.ts madeBy):
 *   - "no tool of its own makes it" or "made by its parent's op, no tool of its own": the kind is not made by a tool;
 *   - "its own tools hand-built (<tool>)": the kind is made by that tool.
 *   - "its own tool <tool>: input generated from the registry ... part A": <tool> is one of check-registry-1103's save tools, whose input
 *     part A holds to the registry's generator.
 * A row with none of these is not judged here. Shown failing first on a made-up row.
 *   env -u DATABASE_URL npx tsx scripts/check-map-madeby-1104.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
import { readFileSync } from "node:fs";
const { kindsFor } = await import("../server/records/registry");
const { moduleById } = await import("../server/verticals/registry");

type MadeBy = { by?: string; tool?: string } | null;
/** What a row says about who makes its kind, and whether the registry agrees. Pure. */
export function disagree(kind: string, made: string, madeBy: MadeBy): string | null {
  // parse-only: the map's own cell text, written by this lane
  const noTool = made.includes("no tool of its own");
  // parse-only: the map's own cell text, written by this lane
  const tool = /its own tools hand-built \(([a-z_]+)\)/.exec(made)?.[1];
  if (noTool && madeBy?.by === "tool") return `${kind}: the map says no tool of its own makes it; the registry says ${madeBy.tool} does`;
  if (tool && !(madeBy?.by === "tool" && madeBy.tool === tool)) return `${kind}: the map says ${tool} makes it; the registry says ${JSON.stringify(madeBy)}`;
  return null;
}

const fails: string[] = [];
if (!disagree("x", "generated; no tool of its own makes it", { by: "tool", tool: "act" })) fails.push("a row saying no tool, for a kind a tool makes, passed");
if (!disagree("x", "generated; its own tools hand-built (act)", { by: "parent" })) fails.push("a row naming a tool, for a kind no tool makes, passed");

const kinds = kindsFor(moduleById("realestate") as never) as Array<{ kind: string; entities?: string[]; madeBy?: MadeBy }>;
const madeByOf = new Map<string, MadeBy>();
for (const k of kinds) for (const e of k.entities ?? [k.kind]) madeByOf.set(e, k.madeBy ?? null);
const { SAVE_TOOLS } = await import("./save-tools-1103");
// Red first: a made-up row claiming part A for a tool part A does not hold is caught.
// parse-only: a made-up cell
const madeUpTool = /its own tool ([a-z_]+): input generated from the registry/.exec(" its own tool make_flyer: input generated from the registry ")?.[1];
if (!madeUpTool || madeUpTool in SAVE_TOOLS) fails.push("a row claiming part A for make_flyer passed");
const { KIND_TOOLS, WHOLLY_REGISTRY } = await import("./check-tool-facts-1104-kinds");
let judged = 0;
for (const line of readFileSync("CODE-MAP.md", "utf8").split("\n")) {
  const c = line.split("|");
  // parse-only: the map's own table rows, "traced 11-04" and "toolgen 11-04" mark the rows this check holds
  if (c.length < 9 || !(line.includes("traced 11-04") || line.includes("toolgen 11-04"))) continue;
  const kind = c[1].trim();
  if (!madeByOf.has(kind)) { fails.push(`${kind}: no such kind in the registry`); continue; }
  judged++;
  // parse-only: the map's own cell text, written by this lane
  const partA = /its own tool ([a-z_]+): input generated from the registry/.exec(c[7])?.[1];
  if (partA && !(partA in SAVE_TOOLS)) fails.push(`${kind}: the map says ${partA}'s input is generated (part A), but part A does not hold ${partA}`);
  // parse-only: the map's own cell text, written by this lane
  // parse-only: the map's own cell text, written by this lane
  if (c[7].includes("WHOLLY_REGISTRY") && WHOLLY_REGISTRY.indexOf(kind) < 0) fails.push(`${kind}: the map says its tools are wholly from the registry, but WHOLLY_REGISTRY does not list it`);
  if (c[7].includes("check-tool-facts-1104") && !(kind in KIND_TOOLS)) fails.push(`${kind}: the map says check-tool-facts-1104 holds its tools, but it has no entry there`);
  const d = disagree(kind, c[7], madeByOf.get(kind) ?? null);
  if (d) fails.push(d);
}
if (fails.length) { console.error(`check-map-madeby-1104: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-map-madeby-1104: pass (${judged} traced rows agree with the registry's madeBy)`);
process.exit(0);
