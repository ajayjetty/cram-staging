/**
 * NOTHING THAT REACHES OUTSIDE IS MADE WITHOUT HIS YES (rule 6; the owner's order 10-29, the acceptance's Offer: a new offer went live at once,
 * its create marked internal though the offer door reaches his customers). A build check ($0, no database, no model): every door of every
 * module is built from its declaration, and on each one that reaches outside (DoorOverlay effect "outside": what the public reads or what
 * goes out on its own) every op waits for his yes by the one policy (shared/gatedActions.ts waitsForHisYes): its create, a correction, a
 * removal and each op of its own. The one exception, named: a field he adds to his own records and its value (add_field, set_field), which
 * nothing outside reads. A new door or op that reaches outside and skips the yes fails here.
 * Not covered: capabilities (sends, posts, publishes) are held by their own declaration, checked by check-gated-actions.ts.
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { waitsForHisYes } = await import("../shared/gatedActions");
const { HORIZONTAL_DOORS } = await import("../server/records/horizontal");
const { REAL_ESTATE_DOORS } = await import("../server/verticals/realestate/records");
const { allEntities } = await import("../server/entities/registry");
const { kindOfContracts } = await import("../server/records/doors");
const reg = await allEntities();
/** His own fields on any record (customFieldOps): never read by anything outside. */
const OWN_FIELDS = new Set(["add_field", "set_field"]);
type Door = { entities: string[]; effect?: "internal" | "outside"; kind?: string; create?: string };
const doors = [...HORIZONTAL_DOORS, ...REAL_ESTATE_DOORS] as Door[];
const outside = doors.filter((d) => d.effect === "outside");
let ops = 0;
for (const d of outside) {
  const contracts = d.entities.map((n) => reg.get(n)).filter(Boolean);
  if (contracts.length !== d.entities.length) { fails.push(`the door over ${d.entities.join(", ")} names a contract not in the registry`); continue; }
  const k = kindOfContracts(contracts as never, d as never) as { kind: string; ops: Record<string, { effect?: "internal" | "outside"; valuesFrom?: "file" }> };
  for (const [name, o] of Object.entries(k.ops)) {
    if (OWN_FIELDS.has(name)) continue;
    ops++;
    if (!waitsForHisYes({ effect: o.effect ?? "internal", ...(o.valuesFrom ? { valuesFrom: o.valuesFrom } : {}) })) fails.push(`${k.kind} ${name}: reaches outside and is made without his yes`);
  }
  if (d.create && k.ops.create?.effect !== "outside") fails.push(`${k.kind}: a new one is made at once though it reaches outside`);
}
if (!outside.some((d) => d.entities.includes("offer"))) fails.push("the offer door does not declare that it reaches outside");
if (outside.length < 10 || ops < 15) fails.push(`only ${outside.length} doors and ${ops} ops that reach outside were found to check`);

if (fails.length) { console.error(`check-outside-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-outside-1029: ${ops} ops on ${outside.length} doors that reach outside each wait for his yes, a new offer among them; his own fields are the one exception`);
process.exit(0);
