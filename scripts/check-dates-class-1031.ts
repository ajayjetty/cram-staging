/**
 * EVERY DATE THE MODEL CAN PASS TAKES A MONTH, AS A CLASS (FIX3, the owner 10-31: "Every date the model can pass accepts month precision
 * ('through February 2029', 'next June', 'by March 2027')"; core check T1: "through at least February 2029" was refused as no day). A build
 * check ($0, no database, no model): every schema the model is sent, read as the model reads it (z.toJSONSchema): each chat tool's
 * parameters (toolSpecsFor, every module) and each record kind's op forms (opFormOf, every kind of every module). A day input is a string
 * of ten characters, a YYYY-MM-DD pattern or a field said to take one; it passes when it also takes the typed period (datePrecision.ts
 * PERIOD_INPUT: {year, precision, month, ...}) or a month as YYYY-MM. Each one is listed with whose it is: a record's fact (the registry,
 * with or without its precision column) or a form's own field.
 *   env -u DATABASE_URL npx tsx scripts/check-dates-class-1031.ts [--list]
 * Not covered: a date and time (a moment: a showing at 3 PM) takes a moment, not a month.
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { z } = await import("zod");
const { allModules } = await import("../server/verticals/registry");
const { toolSpecsFor } = await import("../server/chatRouter");
const { kindsFor, contractsFor } = await import("../server/records/registry");
const { opFormOf } = await import("../server/records/doors");

type J = Record<string, any>;
type Found = { where: string; takes: "day" | "period"; whose: string };
const found = new Map<string, Found>();
const moments = new Set<string>();
// parse-only: the JSON schema of our own forms, read by this build check only
/**
 * A typed period: {year, precision, ...} (datePrecision.ts PERIOD_INPUT), or THE STRICT TOOLS' PAIR (the plan 11-02, ORDER.md row 11): an item
 * whose day (YYYY-MM-DD, the period's first day) and precision are both required, the precision a choice that takes a month. Pure.
 */
const pairTakesMonth = (j: J) => j?.type === "object" && !!j.properties?.day && !!j.properties?.precision
  && Array.isArray(j.required) && j.required.includes("day") && j.required.includes("precision") && Array.isArray(j.properties.precision.enum) && j.properties.precision.enum.includes("month");
const isPeriod = (j: J) => (j?.type === "object" && !!j.properties?.year && !!j.properties?.precision) || pairTakesMonth(j);
const takesMonth = (j: J) => isPeriod(j) || (j?.type === "string" && /YYYY-MM(?!-)/.test(String(j.description ?? "")) && !(j.minLength === 10 && j.maxLength === 10));
// A date and time (a moment: "YYYY-MM-DDTHH:MM") is a moment, not a day; it is printed, never counted as a day.
const isMoment = (j: J) => j?.type === "string" && (/T\\d\{2\}|T\\d\{2\}:/.test(String(j.pattern ?? "")) || /YYYY-MM-DDTHH/.test(String(j.description ?? "")) || j.format === "date-time");
const isDay = (j: J) => j?.type === "string" && !isMoment(j) && ((j.minLength === 10 && j.maxLength === 10) || /\\d\{4\}-\\d\{2\}-\\d\{2\}/.test(String(j.pattern ?? "")) || j.format === "date" || /YYYY-MM-DD(?!T)/.test(String(j.description ?? "")));
const saysDay = (j: J) => /YYYY-MM-DD(?!T)/.test(String(j?.description ?? ""));
function walk(where: string, whose: string, j: J, path: string) {
  if (!j || typeof j !== "object") return;
  const at = `${where} ${path}`.trim();
  if (isPeriod(j)) { found.set(at, { where: at, takes: "period", whose }); return; }
  const alts: J[] | undefined = j.anyOf ?? j.oneOf;
  if (alts) {
    if (alts.some(isPeriod) || alts.some(isDay) || saysDay(j)) { found.set(at, { where: at, takes: alts.some(takesMonth) || /YYYY-MM(?!-)/.test(String(j.description ?? "")) ? "period" : "day", whose }); return; }
    alts.forEach((a) => walk(where, whose, a, path));
    return;
  }
  if (isMoment(j)) { moments.add(at); return; }
  if (isDay(j)) { found.set(at, { where: at, takes: takesMonth(j) ? "period" : "day", whose }); return; }
  for (const [k, v] of Object.entries(j.properties ?? {})) walk(where, whose, v as J, path ? `${path}.${k}` : k);
  if (j.items) walk(where, whose, j.items, `${path}[]`);
  if (j.additionalProperties && typeof j.additionalProperties === "object") walk(where, whose, j.additionalProperties, `${path}{}`);
}
const json = (s: unknown) => z.toJSONSchema(s as never, { io: "input", unrepresentable: "any" }) as J;
for (const mod of allModules()) {
  for (const t of toolSpecsFor(mod as never)) walk(`tool ${t.function.name}`, "the tool's own parameter", ((t.function as J).parameters ?? {}) as J, "");
  const contracts = contractsFor(mod as never);
  for (const k of kindsFor(mod as never)) {
    const c = contracts.get(k.entities[0]);
    for (const [op, spec] of Object.entries(k.ops)) {
      const own = new Set(Object.keys((spec as J).form ?? {}));
      const form = c ? opFormOf(c, spec as never) : z.object((spec as J).form ?? {});
      for (const [n, v] of Object.entries((json(form).properties ?? {}) as Record<string, J>)) {
        const fields = (c?.fields ?? {}) as Record<string, unknown>;
        // The fact's own declared precision (facts.ts fact.date precision, 0218), by its declaration, never by its name.
        const declared = (c?.facts as Record<string, { kind?: string; precision?: unknown }> | undefined)?.[n];
        const whose = own.has(n) ? "the op's own field" : fields[n] ? (declared?.precision ? "a fact with its precision" : "a fact with no precision column") : "the op's form";
        walk(`change_record ${k.kind} op ${op}`, whose, v, n);
      }
    }
  }
}
const all = Array.from(found.values()).sort((a, b) => a.where.localeCompare(b.where));
const day = all.filter((f) => f.takes === "day");
if (process.argv.includes("--list")) for (const f of all) console.log(`${f.takes === "day" ? "DAY ONLY" : "MONTH OK"}  ${f.where}  (${f.whose})`);
const by = (fs: Found[]) => Object.entries(fs.reduce<Record<string, number>>((m, f) => ({ ...m, [f.whose]: (m[f.whose] ?? 0) + 1 }), {})).map(([w, n]) => `${n} ${w}`).join(", ");
if (day.length) {
  console.error(`check-dates-class-1031: FAIL. ${day.length} of ${all.length} dates the model can pass take a day only (${by(day)}):\n  ${day.map((f) => `${f.where} (${f.whose})`).join("\n  ")}`);
  process.exit(1);
}
console.log(`check-dates-class-1031: PASS. All ${all.length} dates the model can pass take a month (${by(all)}). Moments (a date and time), not counted: ${Array.from(moments).sort().join("; ") || "none"}.`);
process.exit(0);
