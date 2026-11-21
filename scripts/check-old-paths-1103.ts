/**
 * THE OLD PATHS ARE GONE FROM WHAT THE AI IS SENT (rule 21; DECISIONS 1cw; the testing lane's p3-request key as a build check). A build
 * check, $0, no key, no network: in every request the router sends (scripts/router-requests.ts), each old path's option or text counts 0 in the tool that carried it.
 * Old path 1: fill_document's letter documents and a packet's lines from the AI (fill_letter is the one path). Old path 2: the listing
 * search invitation (includeUnknown as an instruction). Old path 3: the second handoff, client_search's view (client_handoff is the one
 * path). Old path 5: change_record naming the refused search and round ops. Shown failing first on a made-up request that carries each.
 *   env -u DATABASE_URL npx tsx scripts/check-old-paths-1103.ts
 */
import type { Sent } from "./router-requests";
process.env.DOTENV_CONFIG_PATH = "/dev/null";

/** One old path, in the tool that carried it (as the p3-request key scopes it). */
type Banned = { name: string; tool: string; where: "enum" | "property" | "text"; value: string };
// parse-only: each line is a fixed string counted in the requests as sent, for the build; nothing here decides what the app does
export const BANNED: Banned[] = [
  { tool: "fill_document", name: "old path 1: a document loi offered", where: "enum", value: "loi" },
  { tool: "fill_document", name: "old path 1: a document purchase_offer offered", where: "enum", value: "purchase_offer" },
  { tool: "fill_document", name: "old path 1: a loi part kept", where: "property", value: "loi" },
  { tool: "fill_document", name: "old path 1: a purchase_offer part kept", where: "property", value: "purchase_offer" },
  { tool: "fill_document", name: "old path 1: a packet takes a letter's lines from the AI", where: "property", value: "lines" },
  { tool: "query_records", name: "old path 2: the listing search invitation (includeUnknown)", where: "text", value: "query with includeUnknown true and list those listings as unknown" },
  { tool: "query_records", name: "old path 3: the second handoff (client_search view handoff)", where: "text", value: "needs, handoff" },
  { tool: "change_record", name: "old path 5: the refused search op (op add)", where: "text", value: "a need that now matters more is op add" },
  { tool: "change_record", name: "old path 5: the refused round op (op propose)", where: "text", value: "a new number from them is op propose" },
];

/** How many times one old path is in one request as sent. Pure. */
export function countIn(all: Sent[], b: Banned): number {
  const sent = all.filter((t) => t.name === b.tool);
  let n = 0;
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== "object") return;
    const r = o as Record<string, unknown>;
    if (b.where === "enum" && Array.isArray(r.enum) && r.enum.includes(b.value)) n++;
    if (b.where === "property" && r.properties && typeof r.properties === "object" && b.value in (r.properties as object)) n++;
    Object.values(r).forEach(walk);
  };
  if (b.where === "text") return sent.reduce((m, t) => m + JSON.stringify(t).split(b.value).length - 1, 0);
  sent.forEach((t) => walk(t.input_schema));
  return n;
}

const fails: string[] = [];
// Red first: a made-up request carrying every old path is found, line by line.
const made: Sent[] = ["fill_document", "query_records", "change_record"].map((name) => ({ name, description: BANNED.filter((b) => b.where === "text").map((b) => b.value).join(" "),
  input_schema: { type: "object", properties: { document: { type: "string", enum: ["loi", "purchase_offer"] }, loi: {}, purchase_offer: {}, lines: {} } } }));
for (const b of BANNED) if (!countIn(made, b)) fails.push(`the check missed a made-up ${b.name}`);
if (BANNED.some((b) => countIn([{ name: b.tool, input_schema: { type: "object", properties: { kind: { type: "string", enum: ["deal"] } } } }], b))) fails.push("the check found an old path in a clean request");

const { moduleById } = await import("../server/verticals/registry");
const { routerRequests } = await import("./router-requests");
let requests = 0;
for (const [label, mod] of [["a brokerage", moduleById("realestate")], ["a business with no trade", null]] as const) {
  for (const r of await routerRequests(mod)) {
    requests++;
    for (const b of BANNED) { const n = countIn(r.sent, b); if (n) fails.push(`${label}, ${r.what}: ${b.name} (${n})`); }
  }
}
// STRUCTURAL, NOT TEXT (the checker, VERDICT-batchA-4): a text ban matches its exact words only, so each old path is also held absent
// where it is typed. The registry's views (a kind's typed `views`), and the op enum each kind's change_record request sends.
const { kindsFor } = await import("../server/records/registry");
const OLD_VIEWS: Array<[string, string]> = [["client_search", "handoff"]];
const OLD_OPS: Array<[string, string]> = [["client_search", "add"], ["termsRound", "propose"]];
type Kinds = Array<{ kind: string; views?: Record<string, unknown>; ops: Record<string, { internal?: boolean }> }>;
/** Each old view and op still present, in the registry's kinds or in the op enum of a kind's change_record request. Pure. */
function structural(label: string, kinds: Kinds, reqs: Array<{ what: string; sent: Sent[] }>): string[] {
  const out: string[] = [];
  for (const [k, v] of OLD_VIEWS) { const kind = kinds.find((x) => x.kind === k); if (kind && v in (kind.views ?? {})) out.push(`${label}: ${k} still has the view ${v} (structural)`); }
  for (const [k, op] of OLD_OPS) {
    const kind = kinds.find((x) => x.kind === k);
    if (kind?.ops[op] && !kind.ops[op].internal) out.push(`${label}: ${k} still offers op ${op} (structural, the registry)`);
    for (const r of reqs) if (r.what.endsWith(`change_record kind ${k}`) && countIn(r.sent, { tool: "change_record", name: "", where: "enum", value: op })) out.push(`${label}, ${r.what}: op ${op} in its enum (structural, as sent)`);
  }
  return out;
}
// Red first (VERDICT-batchA-6): a made-up registry and requests carrying the old view and both old ops, each line found. The real op lines
// pass on f2b1423fe too (the ops were gone before batch A), so this is what shows they can fail.
const madeKinds: Kinds = [{ kind: "client_search", views: { needs: {}, handoff: {} }, ops: { add: {} } }, { kind: "termsRound", ops: { propose: {} } }];
const opEnum = (k: string, op: string) => ({ what: `made: change_record kind ${k}`, sent: [{ name: "change_record", input_schema: { type: "object", properties: { op: { type: "string", enum: [op, "undo"] } } } }] as Sent[] });
const madeFound = structural("made", madeKinds, [opEnum("client_search", "add"), opEnum("termsRound", "propose")]);
if (madeFound.length !== OLD_VIEWS.length + 2 * OLD_OPS.length) fails.push(`the structural check found ${madeFound.length} of ${OLD_VIEWS.length + 2 * OLD_OPS.length} made-up old views and ops`);
if (structural("clean", [{ kind: "client_search", views: { needs: {} }, ops: { add: { internal: true } } }], [opEnum("client_search", "rename")]).length) fails.push("the structural check found an old op in a clean registry");
for (const [label, mod] of [["a brokerage", moduleById("realestate")], ["a business with no trade", null]] as const) {
  fails.push(...structural(label, kindsFor(mod as never) as Kinds, await routerRequests(mod)));
}
if (fails.length) { console.error(`check-old-paths-1103: FAIL (${fails.length})\n${fails.slice(0, 40).map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-old-paths-1103: pass (${requests} requests the router sends; each of the ${BANNED.length} old paths' options and texts counts 0; the old view and ops absent from the registry and the sent enums)`);
process.exit(0);
