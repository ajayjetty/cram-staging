/**
 * AN OP'S FIELD LIST NAMES EVERY FIELD ITS FORM TAKES (BUILD-1031 rule 1B: tool descriptions from the registry). change_record's tool text
 * lists each op's fields; most lists are generated from the op's form, and a few ops say theirs short by hand (OpSpec.fieldsSaid: units,
 * his words VERBATIM, a round's many term fields by pattern). This check reads every op of every kind from the registry and fails when a
 * hand list leaves out a field its form or fields take (the drift found 10-30: client_search open never named representatives, deal_party
 * add never named isPrimary). A field is named by its own name, or by a pattern the list states (<term>Value with the term named).
 * $0, no database, no model.
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { kindsFor } = await import("../server/records/registry");
const { REAL_ESTATE_MODULE } = await import("../server/verticals/realestate/index");
const fails: string[] = [];
let lists = 0;
for (const k of kindsFor(REAL_ESTATE_MODULE as never)) for (const [op, s] of Object.entries(k.ops ?? {})) {
  const said = (s as { fieldsSaid?: string }).fieldsSaid;
  if (!said) continue;
  lists++;
  const names = new Set([...Object.keys((s as { form?: object }).form ?? {}), ...(((s as { fields?: string[] }).fields) ?? [])]);
  // parse-only: the words of our own hand list, to see each field named in it
  const words = new Set(said.match(/[A-Za-z][A-Za-z0-9]*/g) ?? []);
  for (const n of Array.from(names)) {
    if (words.has(n)) continue;
    // parse-only: our own field names, a term and its part
    const m = /^([a-z][A-Za-z]*?)(Value|Unit|Basis|Plain|Count|OnPrecision|On)$/.exec(n);
    if (m && words.has(m[1]) && said.indexOf(`<term>${m[2]}`) >= 0) continue;
    fails.push(`${k.kind}.${op}: its field list does not name ${n}`);
  }
}
if (fails.length) { console.error(`check-op-fields-1031: FAIL\n- ${fails.join("\n- ")}`); process.exit(1); }
console.log(`check-op-fields-1031: ok (${lists} hand field lists, each naming every field its form takes)`);
