/**
 * EVERY TOOL THE MODEL CAN BE GIVEN, WITH ITS RISK, MADE FROM THE CODE'S OWN DECLARATIONS.
 *
 *   pnpm run tools:risk            print the table
 *   tsx scripts/tool-risks.ts      the build check: fails if a tool that reaches outside does not wait for a yes
 *
 * read: changes nothing. record: changes the account's own records. draft: writes something for the owner to read.
 * leaves: reaches someone outside, and runs only on the owner's yes.
 */
import { allModules } from "../server/verticals/registry";
import { bandOfSpec, capabilityEffect } from "../server/capabilities/define";
import { capabilitiesFor } from "../server/capabilities/registry";
import { CORE_TOOLS } from "../server/router/jobs";

type Spec = Parameters<typeof bandOfSpec>[0] & { name: string };
const specs = allModules().flatMap((m) => capabilitiesFor(m as never).map((c) => ({ module: String((c as { module?: string }).module ?? m.id), spec: c as unknown as Spec })));
const declared = new Set(specs.map((s) => s.spec.name));
const rows = specs.map(({ module, spec }) => {
  const band = bandOfSpec(spec);
  const outside = capabilityEffect(spec) === "outside" || spec.tier === "outbound";
  const risk = outside ? "leaves" : spec.tier === "record" ? "record" : spec.tier === "draft" ? "draft" : "read";
  return { name: spec.name, module, risk, band: band.band, waits: band.band === 3 || spec.approval === "prepares" || spec.approval === "releases" };
}).sort((a, b) => a.name.localeCompare(b.name));

// The core tools are built in the chat's own code, not declared as capabilities, so their risk is written here. A new one fails until it is.
const CORE_RISK: Record<string, "read" | "record"> = { query_records: "read", resolve_entity: "read", recall: "read", read_file: "read", open_files: "read", change_record: "record", remember: "record", answer_changes: "record", hand_to_operator: "record" };
const unrated = CORE_TOOLS.filter((t) => !declared.has(t) && !CORE_RISK[t]);
if (unrated.length) { console.error(`tool-risks: FAIL: no risk written for: ${unrated.join(", ")}`); process.exit(1); }
for (const t of CORE_TOOLS) if (!declared.has(t)) rows.push({ name: t, module: "core", risk: CORE_RISK[t], band: 1, waits: false });
rows.sort((a, b) => a.name.localeCompare(b.name));

const bad = rows.filter((r) => r.risk === "leaves" && !r.waits);
if (bad.length) { console.error(`tool-risks: FAIL: reaches outside with no yes: ${bad.map((r) => r.name).join(", ")}`); process.exit(1); }
if (process.argv.includes("--print")) {
  console.log("| Tool | Module | Risk | Waits for a yes |\n|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.name} | ${r.module} | ${r.risk} | ${r.risk === "leaves" ? (r.waits ? "yes" : "NO") : "not needed"} |`);
}
const by = (k: string) => rows.filter((r) => r.risk === k).length;
console.error(`tool-risks: ${rows.length} tools: ${by("read")} read, ${by("record")} record, ${by("draft")} draft, ${by("leaves")} leave the building, every one on a yes: ${bad.length === 0}`);
process.exit(0);
