/**
 * EACH KIND'S OWN TOOLS TAKE ITS FACTS FROM THE REGISTRY (toolgen, 11-04; CODE-MAP's "other kinds" rows, column 7). A build check, $0, no
 * database, no model. For every kind and tool below, each input field named as a fact of the kind is generated from the registry:
 *   - made by factSlot (server/entities/factSlot.ts: the fact's type by its kind in the contract);
 *   - or the contract's own schema object (its facts', create form's or update form's), as create_campaign and draft take theirs;
 *   - or a ref (its kind from the registry, define.ts ref);
 * or it is listed in TOOL_OWN with how the tool's form differs from the contract's (the owner decides those on his test). A field neither
 * generated nor listed fails, by name; a listed field now generated fails too, so the list only shrinks. Shown failing first.
 *   env -u DATABASE_URL npx tsx scripts/check-tool-facts-1104.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { capabilitiesFor } = await import("../server/capabilities/registry");
const { moduleById } = await import("../server/verticals/registry");
const { everyContract } = await import("../server/entities/registry");
const { refKindOf } = await import("../server/capabilities/define");
const { MADE_FROM } = await import("../server/entities/factSlot");
const { REGISTRY_MADE } = await import("../server/entities/defineEntity");

import { KIND_TOOLS, TOOL_OWN, WHOLLY_REGISTRY } from "./check-tool-facts-1104-kinds";
export { KIND_TOOLS, TOOL_OWN, WHOLLY_REGISTRY };

type Def = { type?: string; innerType?: unknown };
const defOf = (s: unknown): Def | undefined => (s as { _zod?: { def?: Def } } | null)?._zod?.def;
/** The field under optional and nullable. Pure. */
const bare = (s: unknown): unknown => { const d = defOf(s); return d && (d.type === "optional" || d.type === "nullable") ? bare(d.innerType) : s; };

/** Whether a field is generated from the registry for a contract's fact. Pure. */
export function generated(field: unknown, contract: { facts: Record<string, unknown>; createShape?: Record<string, unknown>; updateShape?: Record<string, unknown> }, fact: string): boolean {
  if (MADE_FROM.has(defOf(field) as object)) return true;
  if (refKindOf(field) || refKindOf(bare(field))) return true;
  const own = [(contract.facts[fact] as { schema?: unknown } | undefined)?.schema, contract.createShape?.[fact], contract.updateShape?.[fact]].filter(Boolean).map(bare);
  return own.includes(bare(field));
}

type Walk = { type?: string; innerType?: unknown; element?: unknown; shape?: Record<string, unknown>; in?: unknown };
/** Every input field of a form, at any depth, that is not from the registry: not a factSlot field, a ref, or a contract's own schema
 *  (any registered contract's fact, create or update form). Pure. */
export function handLeaves(s: unknown, own: Set<unknown>, path = "", out: string[] = []): string[] {
  const d = defOf(s) as Walk | undefined;
  if (!d) return out;
  if (MADE_FROM.has(d as object) || REGISTRY_MADE.has(d as object) || refKindOf(s) || own.has(s)) return out;
  switch (d.type) {
    case "optional": case "nullable": case "default": case "readonly": return handLeaves(d.innerType, own, path, out);
    case "pipe": return handLeaves(d.in, own, path, out);
    case "array": return handLeaves(d.element, own, `${path}[]`, out);
    case "object": for (const [k, v] of Object.entries(d.shape ?? {})) handLeaves(v, own, path ? `${path}.${k}` : k, out); return out;
  }
  out.push(`${path || "the form"} (${d.type})`);
  return out;
}

const fails: string[] = [];
// Red first: a hand-typed field is not generated; the contract's own schema is.
{
  const { z } = await import("zod");
  const own = z.string();
  const c = { facts: { title: { schema: own } } };
  if (generated(z.string(), c, "title")) fails.push("a hand-typed field read as generated");
  if (!generated(own.optional(), c, "title")) fails.push("the contract's own schema read as hand-typed");
}

const mod = moduleById("realestate");
const caps = new Map(capabilitiesFor(mod as never).map((c) => [c.name, c] as const));
const contracts = new Map(everyContract([mod as never]).map((c) => [c.name, c] as const));
let fields = 0, own = 0;
const listedSeen = new Set<string>();
for (const [kind, tools] of Object.entries(KIND_TOOLS)) {
  const contract = contracts.get(kind) as unknown as Parameters<typeof generated>[1] | undefined;
  if (!contract) { fails.push(`${kind}: no such contract`); continue; }
  for (const t of tools) {
    const cap = caps.get(t);
    if (!cap) { fails.push(`${kind}: ${t} is not offered to a brokerage`); continue; }
    const shape = (cap.form as unknown as { shape: Record<string, unknown> }).shape;
    for (const f of Object.keys(shape)) {
      if (!(f in contract.facts)) continue;
      fields++;
      const at = `${t}.${f}`;
      if (generated(shape[f], contract, f)) { if (at in TOOL_OWN) fails.push(`${at} is generated now: take it off TOOL_OWN`); continue; }
      if (at in TOOL_OWN) { own++; listedSeen.add(at); continue; }
      fails.push(`${at}: a fact of ${kind} typed by hand (use factSlot, the contract's own schema, or list how it differs in TOOL_OWN)`);
    }
  }
}
// WHOLLY FROM THE REGISTRY: every field of every tool of the kind (red first: a made-up hand field is found).
{
  const { z } = await import("zod");
  if (!handLeaves(z.object({ a: z.string() }), new Set()).length) fails.push("a hand-typed field was not found by handLeaves");
}
const ownSchemas = new Set<unknown>();
for (const c of contracts.values()) {
  const cc = c as unknown as { facts: Record<string, { schema?: unknown }>; createShape?: Record<string, unknown>; updateShape?: Record<string, unknown>; domainSchema?: { shape?: Record<string, unknown> } };
  for (const f of Object.values(cc.facts)) if (f?.schema) ownSchemas.add(bare(f.schema));
  for (const v of Object.values(cc.domainSchema?.shape ?? {})) ownSchemas.add(bare(v));
  for (const v of [...Object.values(cc.createShape ?? {}), ...Object.values(cc.updateShape ?? {})]) ownSchemas.add(bare(v));
}
// --leaves a,b: print each named tool's fields typed by hand, and stop (a working aid; the check itself is unchanged).
const leavesArg = process.argv.indexOf("--leaves");
if (leavesArg >= 0) {
  for (const t of (process.argv[leavesArg + 1] ?? "").split(",")) { const cap = caps.get(t); console.log(`${t}: ${cap ? handLeaves(cap.form, ownSchemas).join(", ") || "none" : "not offered"}`); }
  process.exit(0);
}
for (const kind of WHOLLY_REGISTRY) if (!(KIND_TOOLS[kind] ?? []).length) fails.push(`${kind} is listed wholly from the registry but names no tools in KIND_TOOLS`);
for (const kind of WHOLLY_REGISTRY) for (const t of KIND_TOOLS[kind] ?? []) {
  const cap = caps.get(t);
  if (!cap) { fails.push(`${kind}: ${t} is not offered`); continue; }
  const left = handLeaves(cap.form, ownSchemas);
  if (left.length) fails.push(`${kind} is listed wholly from the registry, but ${t} has fields typed by hand: ${left.join(", ")}`);
}
for (const at of Object.keys(TOOL_OWN)) if (!listedSeen.has(at)) fails.push(`${at} is listed in TOOL_OWN but is no fact field of its tool now: take it off`);
if (fails.length) { console.error(`check-tool-facts-1104: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-tool-facts-1104: pass (${fields} fact fields of ${Object.keys(KIND_TOOLS).length} kinds' own tools: ${fields - own} from the registry, ${own} the tool's own form, listed; ${WHOLLY_REGISTRY.length} kinds wholly from the registry: ${WHOLLY_REGISTRY.join(", ")})`);
process.exit(0);
