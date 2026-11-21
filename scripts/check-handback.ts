/**
 * A BARE VALUE IN THE HAND-BACK IS THAT VALUE (uploads lane, 10-23; a build guard): report 05's parser wrote "suite" and
 * "property_id" as plain text, the checker kept each as none, and its repeated suites were stored as separate spaces. This feeds a
 * suite line and a property line with EVERY field given bare (plain text for words, a number for a figure, yes or no, nothing)
 * through the checker (uploadV2/handback.ts checkHandBack) and fails the build when:
 *   1. a field of words or a figure given bare is not stored as that value with that text as its raw;
 *   2. a bare value its type cannot hold alone (a rent with no unit, a day with no precision) is not kept as none with its raw;
 *   3. a field given as nothing (null) is not stored as none, "Not stated";
 *   4. an extra given bare is not kept with its value, or anything given bare is flagged as not of its type;
 *   5. the same line given in the {value, raw, ...} shape is not stored exactly as before.
 * Pure: no database, no network, no model.
 *   env -u DATABASE_URL npx tsx scripts/check-handback.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
if (process.env.DATABASE_URL) throw new Error("run with DATABASE_URL unset: env -u DATABASE_URL npx tsx scripts/check-handback.ts");
const { checkHandBack, SUITE_FIELDS, PROPERTY_FIELDS, NOT_STATED } = await import("../server/verticals/realestate/uploadV2/handback");

const fails: string[] = [];
/** A bare value for a field by its own type: a number for a figure, plain text for words, one of its choices or a day for a typed key (0211). */
const FIGURES = new Set(["sf_min", "sf_max", "clear_height", "dock_doors", "grade_door_count", "parking_spaces", "sale_price", "building_sf", "year_built", "largest_contiguous_sf"]);
// The kinds of a suite's use are a list of the one list's kinds (Stable 1.0 item 2): words given bare are kept as its raw, with no value.
const TAKES_NO_BARE = new Set(["rent_min", "rent_max", "opex", "availability", "contact_email", "property_type", "space_use_kinds"]);
const bareOf = (k: string): unknown => (FIGURES.has(k) ? (k === "year_built" ? 1987 : 12) : k === "contact_email" ? "x@y.example" : k === "divisible" ? false : k === "property_type" ? "industrial" : k === "availability" ? "2027-03-01" : k === "lease_kind" ? "sublease" : k === "largest_contiguous_of" ? "building" : k === "sublease_ends" ? "2028-12-01" : k.startsWith("rent_") || k === "opex" ? 2.1 : `${k} as printed`);

for (const [file, fields] of [["listings", SUITE_FIELDS], ["properties", PROPERTY_FIELDS]] as const) {
  const line: Record<string, unknown> = { page: 4, extras: { power: 800, revision: "A", sprinklered: true } };
  for (const k of Object.keys(fields)) line[k] = bareOf(k);
  line.zip = null;
  const back = checkHandBack({ listings: file === "listings" ? JSON.stringify(line) : "", properties: file === "properties" ? JSON.stringify(line) : "", report: null });
  const got = (file === "listings" ? back.suites[0] : back.properties[0]) as unknown as Record<string, { value: unknown; raw: string; page: number | null }> & { extras: Record<string, { value: unknown; raw: string }> };
  if (!got) { fails.push(`${file}: the line was not read`); continue; }
  for (const k of Object.keys(fields)) {
    const v = got[k], given = line[k];
    if (given === null) { if (v.value !== null || v.raw !== NOT_STATED) fails.push(`${file} ${k}: given as nothing, stored ${JSON.stringify(v)}`); continue; }
    const raw = String(given);
    if (TAKES_NO_BARE.has(k)) {
      // A type that is more than its value alone: a value its type holds is taken (an email, a kind), else none with its raw.
      const held = k === "contact_email" || k === "property_type";
      if (held ? v.value !== given : v.value !== null || v.raw !== raw) fails.push(`${file} ${k}: given bare ${JSON.stringify(given)}, stored ${JSON.stringify(v)}`);
      continue;
    }
    if (v.value !== given || v.raw !== raw || v.page !== 4) fails.push(`${file} ${k}: given bare ${JSON.stringify(given)}, stored ${JSON.stringify(v)}`);
    if (got.extras[k]) fails.push(`${file} ${k}: given bare, its text was put among the extras too`);
  }
  for (const [k, e] of Object.entries(line.extras as Record<string, unknown>)) if (got.extras[k]?.value !== e || got.extras[k]?.raw !== String(e)) fails.push(`${file} extra ${k}: given bare ${JSON.stringify(e)}, kept ${JSON.stringify(got.extras[k])}`);
  for (const f of back.flags) if (f.includes("expected object")) fails.push(`${file}: a bare value was flagged: ${f}`);
  // The object shape is stored exactly as the bare line's taken values say.
  const shaped: Record<string, unknown> = { page: 4, extras: got.extras };
  for (const k of Object.keys(fields)) shaped[k] = got[k];
  const again = checkHandBack({ listings: file === "listings" ? JSON.stringify(shaped) : "", properties: file === "properties" ? JSON.stringify(shaped) : "", report: null });
  const two = (file === "listings" ? again.suites[0] : again.properties[0]) as unknown;
  if (JSON.stringify(two) !== JSON.stringify(got)) fails.push(`${file}: the {value, raw} shape of the same line is not stored as the same line`);
}

if (fails.length) { console.error(`check-handback: ${fails.length} failures\n${fails.map((f) => `  ${f}`).join("\n")}`); process.exit(1); }
console.log("check-handback: every field given bare is stored as its value, typed by its own type; nothing dropped");
