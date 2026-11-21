/**
 * NO CHANGE REACHES THE DATABASE WITHOUT ITS RECORD NUMBER (the owner, DECISIONS 1ga; the NaN class, 1ep: clientTalkEntry.record with no dealId
 * reached SQL as NaN, 22P02; listing_check.record with no listingId said "There is no listing #NaN"). A build check, $0, no database, no
 * model: fails with what it found. Red on 7cf0b0bb3, green on nan-door-1105.
 *  1. Every whole number an op's own form declares required, on every kind of a brokerage and of a business with no trade, names its
 *     record (change.ts RECORD_NUMBER_OF), and that record is a kind the business has.
 *  2. Each of them sent absent, null, as a word, as digits in a string, as 0 and as a fraction: the change door (execChangeRecord) answers
 *     "Which <record>? Nothing was changed." with {refused: "missing", field, kind}, before any read or write (no database here: a call
 *     that reached it would answer otherwise). An op its own tool runs (OpSpec.tool) is checked by that tool's form, so it is not called here.
 *   env -u DATABASE_URL npx tsx scripts/check-record-numbers-1105.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
delete process.env.DATABASE_URL;
const change = await import("../server/records/change");
const { kindsFor } = await import("../server/records/registry");
const { moduleById } = await import("../server/verticals/registry");
const fails: string[] = [];
const { RECORD_NUMBER_OF, SELF, numbersNeeded, execChangeRecord } = change as typeof change & {
  RECORD_NUMBER_OF?: Record<string, string>; SELF?: string; numbersNeeded?: (k: unknown, s: unknown) => Array<{ field: string; kind: string }>;
};
if (!RECORD_NUMBER_OF || !numbersNeeded) fails.push("the change door has no list of the record numbers an op needs (change.ts RECORD_NUMBER_OF, numbersNeeded)");
type Spec = { form?: Record<string, { safeParse: (v: unknown) => { success: boolean } }>; tool?: string; internal?: boolean };
type Kind = { kind: string; label: string; ops: Record<string, Spec> };
const BAD: unknown[] = [undefined, null, "abc", "41", 0, 1.5];
let calls = 0, fields = 0;
for (const [label, mod] of [["a brokerage", moduleById("realestate")], ["a business with no trade", null]] as const) {
  const kinds = kindsFor(mod as never) as unknown as Kind[];
  for (const k of kinds) for (const [op, spec] of Object.entries(k.ops)) {
    // The same test numbersNeeded makes, here on its own so a field it leaves out is found.
    const need = Object.entries(spec.form ?? {}).filter(([, s]) => !s.safeParse(undefined).success && s.safeParse(1).success && !s.safeParse(1.5).success && !s.safeParse("1").success).map(([f]) => f);
    // An op its own tool runs is checked by that tool's form, not the door (task.add, add_task's).
    if (spec.tool) continue;
    for (const f of need) {
      fields++;
      const of = RECORD_NUMBER_OF?.[f];
      if (!of) fails.push(`1: ${label}: ${k.kind}.${op}.${f} is a record number that names no record (RECORD_NUMBER_OF)`);
      const kindOf = of === SELF ? k.kind : of;
      const rec = kinds.find((x) => x.kind === kindOf);
      if (of && !rec) { fails.push(`1: ${label}: ${k.kind}.${op}.${f} names ${kindOf}, a kind it does not have`); continue; }
      if (numbersNeeded && !numbersNeeded(k, spec).some((n) => n.field === f && n.kind === kindOf)) fails.push(`1: ${label}: ${k.kind}.${op}.${f} is not among the numbers the door checks`);
      for (const v of BAD) {
        calls++;
        const patch: Record<string, unknown> = v === undefined ? {} : { [f]: v };
        let text = "";
        try { text = (await execChangeRecord(36, { kind: k.kind, op, targetId: 1, patch } as never, "", kinds as never) as { text?: string }).text ?? ""; }
        catch (e) { text = `threw: ${(e as Error)?.message?.split("\n")[0]}`; }
        const line = text.split("\n").pop() ?? "";
        let data: { refused?: string; field?: string; kind?: string } = {};
        try { data = (JSON.parse(line) as { data?: typeof data }).data ?? {}; } catch { data = {}; }
        if (!rec || !text.startsWith(`Which ${rec.label}? Nothing was changed.`) || data.refused !== "missing" || data.field !== f || data.kind !== kindOf)
          fails.push(`2: ${label}: ${k.kind}.${op} with ${f} ${v === undefined ? "absent" : JSON.stringify(v)} was not refused before the database (${text.slice(0, 140)})`);
      }
    }
  }
}
console.log(`check-record-numbers-1105: ${fields} record-number fields, ${calls} calls`);
if (fails.length) { console.error(`check-record-numbers-1105: FAIL (${fails.length})\n${fails.slice(0, 40).map((f) => `  - ${f}`).join("\n")}${fails.length > 40 ? `\n  ... ${fails.length - 40} more` : ""}`); process.exit(1); }
console.log("check-record-numbers-1105: pass (every record number an op needs names its record; none missing reaches the database: refused by the record it names)");
process.exit(0);
