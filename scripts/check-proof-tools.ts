/**
 * A PROOF USES ONLY WHAT THE LIVE CHAT CAN REACH (the owner 10-24, permanent: "every proof runs with the same tool list and setup the
 * live chat has ... A proof that calls a tool live can't reach doesn't count"; and "any proof of model-facing behavior lets the model
 * choose the tool, as on live; never call the tool directly in the proof"). A build check ($0, no database, no model): fails naming
 * the script and the line.
 *  1. the tools the live chat never offers Claude: each capability marked offered: false, and the function its run calls;
 *  2. every script in scripts/ (a proof, a probe, a golden run) that calls one of them, its run's function called directly or its name
 *     sent as a tool call ({ name, input }), fails. A check that names one to assert it stays cut off calls nothing and passes.
 * Not covered: proofs kept outside the repo (a lane's scratch scripts); those follow the rule by hand and are listed in each report.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { allModules } = await import("../server/verticals/registry");
const { capabilitiesFor } = await import("../server/capabilities/registry");

const fails: string[] = [];
const cut = new Set<string>();
for (const m of allModules()) for (const c of capabilitiesFor(m as never)) if ((c as { offered?: boolean }).offered === false) cut.add(c.name);
// The function each cut-off capability's run calls, read from its own declaration (our own source): "execEmailDocument".
const execOf = new Map<string, string[]>();
const walk = (d: string, out: string[]) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|mts|mjs|js)$/.test(n)) out.push(p); } return out; }; // parse-only: source file extensions
for (const f of walk("server", [])) {
  const src = readFileSync(f, "utf8");
  for (const name of cut) {
    const at = src.indexOf(`name: "${name}"`);
    if (at < 0) continue;
    const block = src.slice(at, src.indexOf("defineCapability(", at + 1) > 0 ? src.indexOf("defineCapability(", at + 1) : at + 4000);
    // parse-only: our own capability source, for the functions its run calls
    const calls = Array.from(block.matchAll(/\)\)\.(exec\w+)\(/g)).map((m) => m[1]);
    if (calls.length) execOf.set(name, Array.from(new Set([...(execOf.get(name) ?? []), ...calls])));
  }
}
for (const f of walk("scripts", [])) {
  if (f.endsWith("check-proof-tools.ts")) continue;
  readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return; // parse-only: a comment line of our own source
    for (const name of cut) {
      // A call by name: the name sent as a tool call ({ name, input }), as a stand-in model's tool use would send it.
      if (new RegExp(`["']?name["']?\\s*:\\s*["']${name}["']\\s*,\\s*["']?(input|arguments)["']?\\s*:`).test(line)) fails.push(`${f}:${i + 1} sends ${name} as a tool call, which the live chat never offers`); // parse-only: our own script source
      for (const fn of execOf.get(name) ?? []) if (line.indexOf(`${fn}(`) >= 0) fails.push(`${f}:${i + 1} calls ${fn} (${name}'s run), which the live chat cannot reach`);
    }
  });
}
if (!cut.size) fails.push("no capability is marked offered: false: the list of tools the live chat cannot reach was not read");
if (fails.length) { console.error(`check-proof-tools: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-proof-tools: no script calls a tool the live chat cannot reach (${cut.size} cut off: ${Array.from(cut).join(", ")})`);
