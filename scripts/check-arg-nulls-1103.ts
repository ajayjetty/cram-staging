/**
 * A NULL WHERE THE FORM TAKES ONE RUNS, ONE PARSE (DECISIONS 1cz; the release lane's keys). A build check, $0, no database, no model: the
 * chat loop's door (chatRouter.ts validateArgs, checkArgs) on the loop's own forms and on made-up forms of the two old cases.
 *  1. read_file {name:"Lease", fileId:null, part:null, templateId:null} is taken on the first call, its nulls kept.
 *  2. remember, recall and hand_to_operator with null fields are taken.
 *  3. 09-23: an optional field sent null is taken as missing, and the rest of the form kept.
 *  4. Bug 273: a need item {"must":null,"figure":null} is taken, its other fields kept.
 *  5. A wrong type is still refused, with its field named.
 *  6. 1el: a field left out where the form takes null is null, as Claude's strict form (unNullable) says it: read_file {fileId:"456"}
 *     (refused 6 of 6 on 052072358), remember, recall, hand_to_operator, and a nested item; a required field that takes no null, left out,
 *     is still refused by name.
 *   env -u DATABASE_URL npx tsx scripts/check-arg-nulls-1103.ts
 */
import { z } from "zod";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { validateArgs, checkArgs } = await import("../server/chatRouter");
const { moduleById } = await import("../server/verticals/registry");
const mod = moduleById("realestate");
const fails: string[] = [];
const runs = (tool: string, sent: Record<string, unknown>, want: Record<string, unknown>) => {
  const out = validateArgs(mod as never, tool, sent);
  if (!out.ok) { fails.push(`${tool} ${JSON.stringify(sent)} was refused: ${out.why ?? "?"}`); return; }
  for (const [k, v] of Object.entries(want)) if (JSON.stringify(out.args[k]) !== JSON.stringify(v)) fails.push(`${tool}: ${k} is ${JSON.stringify(out.args[k])}, not ${JSON.stringify(v)}`);
};
// 1 and 2: the loop's own forms, nullable fields sent null.
runs("read_file", { name: "Lease", fileId: null, part: null, templateId: null }, { name: "Lease", fileId: null, part: null, templateId: null });
runs("remember", { fact: "prefers a call", about: null, aboutKind: null, aboutId: null, email: null, phone: null, replaces: null }, { fact: "prefers a call", aboutId: null });
runs("recall", { about: null }, { about: null });
runs("hand_to_operator", { what: "photograph the dock", why: "no tool takes a photograph", about: null, aboutKind: null, aboutId: null }, { what: "photograph the dock", aboutId: null });
// 3: an optional field sent null, the rest kept (09-23).
const LISTING = z.object({ address: z.string(), asking: z.string().optional() }).strict();
const a = checkArgs(LISTING as never, { address: "2100 Broadway Suite 210", asking: null }, { refuseUnknown: true });
if (!a.ok || a.args.address !== "2100 Broadway Suite 210" || "asking" in a.args) fails.push(`09-23: an optional field sent null threw the form away (${a.why ?? JSON.stringify(a.args)})`);
// 4: a nested need item with nulls, its other fields kept (Bug 273).
const NEEDS = z.object({ needs: z.array(z.object({ need: z.string(), class: z.string(), must: z.boolean().optional(), figure: z.number().optional() })) });
const b = checkArgs(NEEDS as never, { needs: [{ need: "parking", class: "unknown", must: null, figure: null }] }, { refuseUnknown: true });
const item = (b.args.needs as Array<Record<string, unknown>> | undefined)?.[0];
if (!b.ok || item?.need !== "parking" || "must" in (item ?? {}) || "figure" in (item ?? {})) fails.push(`Bug 273: a need item with nulls was not taken (${b.why ?? JSON.stringify(b.args)})`);
// 5: a wrong type is refused, named.
const c = validateArgs(mod as never, "read_file", { name: 7, fileId: null, part: null, templateId: null });
if (c.ok || !(c.why ?? "").includes("name")) fails.push(`a wrong type was not refused with its field named (${c.why ?? "taken"})`);
// And a null where a required field takes none is still refused (nothing is made up for it).
const d = validateArgs(mod as never, "remember", { fact: null, about: null, aboutKind: null, aboutId: null, email: null, phone: null, replaces: null });
if (d.ok) fails.push("remember with fact null was taken: a required field has no value");
// 6 (1el): left out where the form takes null: null, as unNullable sent it.
runs("read_file", { fileId: "456" }, { fileId: "456", name: null, part: null, templateId: null });
runs("read_file", {}, { fileId: null, name: null, part: null, templateId: null });
runs("remember", { fact: "prefers a call" }, { fact: "prefers a call", about: null, aboutId: null });
runs("recall", {}, { about: null });
runs("hand_to_operator", { what: "photograph the dock", why: "no tool takes a photograph" }, { what: "photograph the dock", about: null, aboutKind: null, aboutId: null });
const NESTED = z.object({ items: z.array(z.object({ need: z.string(), figure: z.number().nullable() }).strict()) }).strict();
const e = checkArgs(NESTED as never, { items: [{ need: "parking" }] }, { refuseUnknown: true });
if (!e.ok || JSON.stringify(e.args.items) !== JSON.stringify([{ need: "parking", figure: null }])) fails.push(`1el: a nested field left out where it takes null was not null (${e.why ?? JSON.stringify(e.args)})`);
const f = validateArgs(mod as never, "hand_to_operator", { why: "no tool takes a photograph" });
if (f.ok || !(f.why ?? "").includes("what")) fails.push(`1el: a required field that takes no null, left out, was not refused by name (${f.why ?? "taken"})`);
const OPT = z.object({ a: z.string(), b: z.string().optional() }).strict();
const g = checkArgs(OPT as never, { a: "x" }, { refuseUnknown: true });
if (!g.ok || "b" in g.args) fails.push(`1el: an optional field left out was given a null (${JSON.stringify(g.args)})`);
if (fails.length) { console.error(`check-arg-nulls-1103: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log("check-arg-nulls-1103: pass (a null where the form takes one runs; one refused there is left out; a field left out where it takes null is null; one parse; a wrong type and a missing required field named)");
process.exit(0);
