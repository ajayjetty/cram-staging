/**
 * HOW EACH KIND'S RECORDS ARE MADE, DECLARED (2.10 part A; IMPACT-2.10 section 3 A). A build check, $0, no database, no model: every kind
 * of the brokerage with no op of its own that creates declares madeBy on its door (records/types.ts MadeBy), and each declaration holds:
 *  - tool: a tool the brokerage's request offers;
 *  - parent: a kind of the brokerage, with that op;
 *  - op: an op of its own (feature_request's ask and loyalty_card's punch make their record without the creates mark: makers-wave234.tsv);
 *  - none: why, said.
 * Every area is done (waves 1 to 4): no kind with no creating op is left without a declaration.
 * Shown failing first on made-up declarations.
 *   env -u DATABASE_URL npx tsx scripts/check-made-by-2.10.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { kindsFor } = await import("../server/records/registry");
const { moduleById } = await import("../server/verticals/registry");
const { requestTools } = await import("../server/chatRouter");
const mod = moduleById("realestate");
type Kind = { kind: string; ops?: Record<string, { creates?: boolean; internal?: boolean; via?: string }>; madeBy?: { by: string; op?: string; tool?: string; parent?: string; why?: string } };
const kinds = kindsFor(mod as never) as unknown as Kind[];
const tools = new Set((requestTools(mod as never) as Array<{ function: { name: string } }>).map((t) => t.function.name));
const byName = new Map(kinds.map((k) => [k.kind, k]));
/** Kinds whose declaration is written beside it, by their door (2.10 part A, waves 1 to 4): at most 0 are left without one. */
const LEFT_AT_MOST = 0;
const makes = (k: Kind) => Object.values(k.ops ?? {}).some((s) => s.creates && !s.internal && !s.via);
/** What is wrong with one kind's declaration: a sentence, or null. Pure but for the lists above. */
function wrongOf(k: Kind): string | null {
  const m = k.madeBy;
  if (!m) return `${k.kind} declares no madeBy`;
  if (m.by === "tool") return m.tool && tools.has(m.tool) ? null : `${k.kind} is made by tool ${m.tool}, which the brokerage's request does not offer`;
  if (m.by === "parent") {
    const p = m.parent ? byName.get(m.parent) : undefined;
    if (!p) return `${k.kind}'s parent ${m.parent} is no kind of the brokerage`;
    return m.op && p.ops?.[m.op] ? null : `${k.kind}'s parent ${m.parent} has no op ${m.op}`;
  }
  if (m.by === "op") return m.op && k.ops?.[m.op] ? null : `${k.kind} has no op ${m.op}`;
  if (m.by === "none") return (m.why ?? "").trim() ? null : `${k.kind} is made by none, with no why`;
  return `${k.kind}'s madeBy is ${JSON.stringify(m)}`;
}
const fails: string[] = [];
// Red first: each wrong shape is found.
const made: Kind[] = [
  { kind: "x1" }, { kind: "x2", madeBy: { by: "tool", tool: "no_such_tool" } }, { kind: "x3", madeBy: { by: "parent", parent: "closing", op: "no_such_op" } },
  { kind: "x4", madeBy: { by: "parent", parent: "no_such_kind", op: "start" } }, { kind: "x5", madeBy: { by: "none", why: " " } }, { kind: "x6", madeBy: { by: "op", op: "punch" }, ops: { update: {} } },
];
const caught = made.filter((k) => wrongOf(k)).length;
if (caught !== made.length) fails.push(`the check found ${caught} of ${made.length} made-up wrong declarations`);
if (wrongOf({ kind: "y", madeBy: { by: "parent", parent: "closing", op: "start" } })) fails.push("a right parent declaration (closing.start) is said wrong");
// Every kind with no creating op of its own: declared, and the declaration holds. A kind that declares one beside a creating op: it holds too.
const left = kinds.filter((k) => !makes(k) && !k.madeBy).map((k) => k.kind);
for (const k of kinds.filter((x) => x.madeBy)) { const w = wrongOf(k); if (w) fails.push(w); }
const declared = kinds.filter((k) => k.madeBy).length;
if (left.length > LEFT_AT_MOST) fails.push(`${left.length} kinds with no creating op declare no madeBy, more than ${LEFT_AT_MOST}: ${left.join(", ")}`);
if (fails.length) { console.error(`check-made-by-2.10: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-made-by-2.10: pass (${declared} kinds declare how their records are made, each holding; ${left.length} kinds with no creating op left without one)`);
process.exit(0);
