/**
 * THE CARDS SAY ONLY WHAT HAS MEANING (L110, the owner 10-23; a build guard): every record of every contract, drawn as a card's
 * line through the one display path (server/entities/display.ts displayLine, shared/recordLine.ts), with every fact empty and
 * with every fact filled, and the cards under an answer through the one choice (shared/answerCards.ts). Fails the build when:
 *   1. a card's line lists what a record does not state ("not stated: ...");
 *   2. a card's line carries an internal marker, derived from the contracts' own typed flags, never from a word list:
 *      - the label of a fact the contract marks as never on the screen (display.hide), with or without its value;
 *      - a choice that has its own words for the screen (EnumFact.said) said as its raw value ("whose round: them");
 *      - a fact's key ("baseRatePlain:") on the line;
 *      - a fact that keeps one of our own keys or ids (by its key's name in the schema: listingKey, answerKey, changeKey,
 *        providerRef, textHash) that is not marked never on the screen;
 *   3. a line has an empty label (": x") or the same label twice;
 *   4. a card under an answer has more than two next-step buttons, or a Next card's rows and buttons part;
 *   5. a card of records only read on the way is shown beside the card of the deal they are part of.
 * Pure: no database, no network, no model.
 *   env -u DATABASE_URL npx tsx scripts/check-cards.ts
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
process.env.STRIPE_SECRET_KEY ||= "sk_test_check_cards_never_sent";
if (process.env.DATABASE_URL) throw new Error("run with DATABASE_URL unset: env -u DATABASE_URL npx tsx scripts/check-cards.ts");

const { allEntities } = await import("../server/entities/registry");
const { displayLine, displayOf } = await import("../server/entities/display");
const { NOT_STATED } = await import("../shared/listTable");
const { answerCards, BUTTONS_ON_A_CARD } = await import("../shared/answerCards");
type EntityContract = import("../server/entities/defineEntity").EntityContract;

const fails: string[] = [];
const contracts = Array.from((await allEntities()).values()) as EntityContract[];

/** A value of a fact's own type, for the filled record. */
function sample(f: Record<string, unknown> & { kind: string }): unknown {
  switch (f.kind) {
    case "integer": return 3;
    case "number": return 2.5;
    case "money": {
      const units = (f.units as readonly string[] | undefined) ?? [];
      const bases = (f.bases as readonly string[] | undefined) ?? [];
      return { value: 2.95, unit: units[0] ?? "usd", basis: bases[0] ?? null, words: "$2.95" };
    }
    case "date": return "2026-10-23";
    case "datetime": return "2026-10-23T14:00:00-07:00";
    case "enum": return ((f.vocabulary as readonly string[]) ?? [])[0] ?? null;
    case "boolean": return true;
    case "text": case "words": return "Written";
    case "ref": return 1;
    case "list": return [];
    default: return null;
  }
}

/** The internal markers of a contract, from its typed flags: what may never stand on a card's line. */
function markersOf(c: EntityContract): Array<{ marker: string; why: string }> {
  // Each marker is a whole part of the line: a label ("goal:") or a label and its value ("whose round: them").
  const out: Array<{ marker: string; why: string }> = [];
  const hide = (c.display?.hide ?? {}) as Record<string, string>;
  const shownLabels = new Set(Object.entries(c.facts).filter(([k]) => !hide[k]).map(([, f]) => (f as { label: string }).label));
  for (const [k, f] of Object.entries(c.facts)) {
    const fact = f as { label: string; kind: string; said?: Record<string, string> };
    // A hidden fact's label, unless a fact on the screen is called the same.
    if (hide[k] && !shownLabels.has(fact.label)) out.push({ marker: `${fact.label}:`, why: `${k} is marked never on the screen (display.hide)` });
    if (fact.kind === "enum" && fact.said) for (const v of Object.keys(fact.said)) out.push({ marker: `${fact.label}: ${v}`, why: `${k} has its own words for ${v} (EnumFact.said)` });
    // Its key, our identifier, never a label.
    // parse-only: our own camelCase keys, in a build guard (a key that is a plain word may be a label as well)
    if (k !== fact.label && /[A-Z_]/.test(k)) out.push({ marker: `${k}:`, why: `${k} is the fact's key` });
  }
  return out;
}

/**
 * OUR OWN KEYS AND IDS ARE NEVER ON HIS SCREEN (L110: "listing: 679 lorimer street|", "answer id", "change set"): a fact that keeps
 * one of our identities (a key made from a record's parts, an id of ours or a provider's, a change set, a hash, a marker),
 * by its key's own name in the schema, must be marked never on the screen (display.hide). A link to a record (a ref) is said by
 * the record's name and is no such fact.
 */
// parse-only: our own schema's fact keys, in a build guard
const IDENTITY_KEY = /(Key|Id|Ids|Ref|Hash|Token)$|^(marker|hash|token)$/;
/** Named exceptions, each with why: a value of his own that is called an id in his file, not one of ours. */
const HIS_OWN: Record<string, string> = { "property.sourcePropertyId": "his file's own ID for the building (\"PRT-02026\"), as the file writes it" };

let lines = 0;
for (const c of contracts) {
  const hide = (c.display?.hide ?? {}) as Record<string, string>;
  const empty = Object.fromEntries(Object.keys(c.facts).map((k) => [k, null]));
  const filled = Object.fromEntries(Object.entries(c.facts).map(([k, f]) => [k, sample(f as never)]));
  for (const [what, facts] of [["empty", empty], ["filled", filled]] as const) {
    let line: string;
    try { line = displayLine(displayOf(c, { facts, custom: {}, asWritten: [] } as never)); }
    catch (e) { fails.push(`${c.name} (${what}): its card line could not be drawn: ${(e as Error).message}`); continue; }
    lines++;
    if (line.includes(`${NOT_STATED}:`)) fails.push(`${c.name} (${what}): its card lists what it does not state: ${line.slice(0, 160)}`);
    const parts = line.split(" · ");
    for (const m of markersOf(c)) {
      const hit = m.marker.endsWith(":") ? parts.some((p) => p.startsWith(`${m.marker} `)) : parts.some((p) => p === m.marker);
      if (hit) fails.push(`${c.name} (${what}): "${m.marker}" on its card (${m.why})`);
    }
    const labels = line.split(" · ").map((part) => (part.includes(": ") ? part.slice(0, part.indexOf(": ")) : null)).filter((x): x is string => x != null);
    for (const l of labels) if (!l.trim()) fails.push(`${c.name} (${what}): an empty label on its card: ${line.slice(0, 160)}`);
    // A label said again at the start of its own value ("unit turn: Unit turn: Suite 5"): the value alone says it (RefFact.alone).
    for (const part of parts) {
      const at = part.indexOf(": ");
      if (at > 0 && part.slice(at + 2).toLowerCase().startsWith(`${part.slice(0, at).toLowerCase()}:`)) fails.push(`${c.name} (${what}): a label said twice: "${part.slice(0, 80)}"`);
    }
    const twice = labels.filter((l, i) => labels.indexOf(l) !== i);
    if (twice.length) fails.push(`${c.name} (${what}): the same label twice on its card: ${Array.from(new Set(twice)).join(", ")}`);
  }
  for (const [k, f] of Object.entries(c.facts)) {
    if ((f as { kind: string }).kind !== "ref" && IDENTITY_KEY.test(k) && !hide[k] && !HIS_OWN[`${c.name}.${k}`]) fails.push(`${c.name}.${k}: keeps one of our own keys or ids and is not marked never on the screen (display.hide)`);
  }
  // A hidden fact stays a fact: Claude still reads it (the check only guards the screen).
  for (const k of Object.keys(hide)) if (!c.facts[k]) fails.push(`${c.name}: display.hide names ${k}, which is no fact of it`);
}

// The cards under an answer.
const next = { kind: "list", title: "Next", oneTap: true, next: true, rows: [{ name: "a" }, { name: "b" }, { name: "c" }], actions: [{ label: "a", prompt: "a", action: "show" }, { label: "b", prompt: "b", action: "show" }, { label: "c", prompt: "c", action: "show" }] };
const deals = { kind: "list", title: "3 deals", about: { read: true, records: [1, 2, 3].map((id) => ({ kind: "deal", id, deal: id, isDeal: true })) } };
const round = { kind: "list", title: "1 round of terms", about: { read: true, records: [{ kind: "termsRound", id: 9, deal: 1 }] } };
const party = { kind: "list", title: "1 person on a deal", about: { read: true, records: [{ kind: "deal_party", id: 7, deal: 3 }] } };
const view = { kind: "diff", title: "Deal 2", changes: [], about: { read: true, records: [{ kind: "deal", id: 2, deal: 2, isDeal: true }] } };
const change = { kind: "diff", title: "Round 1: stage changed", opens: { deal: 2 }, changes: [{ field: "stage", after: "negotiating" }], actions: [{ label: "Undo", prompt: "undo" }] };
const contact = { kind: "list", title: "1 contact", about: { read: true, records: [{ kind: "contact", id: 5 }] } };
const shown = answerCards([deals, round, party, view, contact, change, next] as Array<Record<string, unknown>>);
const titles = shown.map((c) => String(c.title));
for (const t of ["1 round of terms", "1 person on a deal", "Deal 2"]) if (titles.includes(t)) fails.push(`answer cards: "${t}" is shown beside the deal it is part of`);
for (const t of ["3 deals", "1 contact", "Round 1: stage changed", "Next"]) if (!titles.includes(t)) fails.push(`answer cards: "${t}" is not shown`);
for (const c of shown) {
  const a = Array.isArray(c.actions) ? c.actions.length : 0;
  if (a > BUTTONS_ON_A_CARD) fails.push(`answer cards: "${String(c.title)}" has ${a} buttons`);
  if (c.oneTap === true && Array.isArray(c.rows) && c.rows.length !== a) fails.push(`answer cards: the Next card's rows (${c.rows.length}) and buttons (${a}) part`);
}
// A card made before the typed records (no about) is never left out.
if (answerCards([{ kind: "list", title: "old" }]).length !== 1) fails.push("answer cards: a card with no typed records was left out");
// ONE RECORD, ONE CHANGE CARD (L122): a deal opened and then changed in one answer is one card with both changes; a held change stays its own.
{
  const made = (deal: number, field: string, before: string | undefined, after: string, label = "Done") =>
    ({ kind: "diff", title: `deal ${deal}`, opens: { deal }, status: { label }, changes: [{ field, ...(before !== undefined ? { before } : {}), after }], actions: [{ label: "Undo", prompt: `undo ${field}` }] });
  const joined = answerCards([made(1, "stage", undefined, "prospect"), made(2, "stage", undefined, "prospect"), made(1, "listing", "none", "610B"), made(1, "listing", "610B", "610C")] as Array<Record<string, unknown>>);
  if (joined.length !== 2) fails.push(`answer cards: a deal opened and changed in one answer shows ${joined.length} cards for 2 deals`);
  const one = joined[0] as { changes?: Array<{ field: string; before?: string; after: string }> };
  const listing = one.changes?.find((c) => c.field === "listing");
  if (one.changes?.length !== 2 || listing?.before !== "none" || listing?.after !== "610C") fails.push("answer cards: a joined change card does not say each field once, from its first value to its last");
  if (answerCards([made(1, "stage", undefined, "prospect"), made(1, "rent", "$3", "$4", "Waiting for your yes")] as Array<Record<string, unknown>>).length !== 2) fails.push("answer cards: a change waiting for his yes was joined to one made");
  // L134: a record with nothing it opens (a contact added, then tied) is one card by its own typed record.
  const person = (field: string) => ({ kind: "diff", title: "Daniel Rowe", record: { kind: "contact", id: 9 }, status: { label: "Done" }, changes: [{ field, after: "x" }], actions: [] });
  if (answerCards([person("name"), person("tied")] as Array<Record<string, unknown>>).length !== 1) fails.push("answer cards: a contact added and tied in one answer shows two cards");
}

// 7. NO CODE OF OURS IN A TEXT FACT ON A CARD (the owner 10-24: "kind of document: loi"): a plain text fact whose own description lists
//    coded values (words joined by "_", our own vocabulary) is a typed choice with its own words, or kept off cards (display.hide).
for (const c of contracts) {
  const disp = (c as unknown as { display?: { hide?: Record<string, string>; said?: Record<string, unknown> } }).display;
  const hide = { ...(disp?.hide ?? {}), ...(disp?.said ?? {}) } as Record<string, unknown>;
  for (const [k, f] of Object.entries(c.facts as Record<string, { kind?: string; describe?: string }>)) {
    // parse-only: our own contract's description, read for the coded values it lists
    if (f.kind === "text" && !hide[k] && /\b[a-z]+_[a-z_]+\b/.test(f.describe ?? "")) fails.push(`${c.name}.${k} keeps our codes as text and is shown on cards: a choice with its own words, display.said, or display.hide`);
  }
}
// 7b. A LISTING NAMED BY A LINK CARRIES ITS SUITE (the owner 10-24: "space: 915 Lorimer Street"): the listing contract makes its label
//     with its space.
{
  const ml = contracts.find((c) => c.name === "market_listing") as unknown as { labelWith?: (s: string, f: Record<string, unknown>) => string } | undefined;
  if (!ml?.labelWith || ml.labelWith("915 Lorimer Street", { space: "Suite 100A" }) !== "915 Lorimer Street, Suite 100A") fails.push("a listing named by a link leaves out its suite");
}

// 6. ONE QUESTION, ITS CARDS ONLY (the owner 10-24, live: a question on one tour showed a card of 14 deals). The note's shown is typed
//    three ways ("all", [] none, ids); a search card the answer named none of is not shown; its records stay on the stored card.
{
  const { readNote } = await import("../server/oneLayer");
  const shownOf = (j: string) => readNote(`answer\n<note>${j}</note>`).note?.shown;
  if (JSON.stringify(shownOf('{"did":[],"shown":[]}')) !== "[]") fails.push(`a note's shown [] is not read as "none" (${JSON.stringify(shownOf('{"did":[],"shown":[]}'))})`);
  if (shownOf('{"did":[],"shown":"all"}') !== "all") fails.push('a note\'s shown "all" is not read as every match');
  if (JSON.stringify(shownOf('{"did":[],"shown":[3,1]}')) !== "[3,1]") fails.push("a note's shown ids are not kept in order");
  const deals = { kind: "list", title: "0 deals", total: 0, rows: [], rest: { rows: [{ id: 1, name: "a" }] }, about: { read: true, records: [] } };
  const tour = { kind: "list", title: "1 appointment", total: 1, rows: [{ id: 9, name: "Tour" }], about: { read: true, records: [{ kind: "appointment", id: 9 }] } };
  const shown = answerCards([deals, tour] as never[]) as Array<{ title?: string }>;
  if (shown.length !== 1 || shown[0].title !== "1 appointment") fails.push(`a search card the answer named none of is still shown: ${shown.map((c) => c.title).join(", ")}`);
  const q = readFileSync("server/records/queryTool.ts", "utf8");
  if (q.indexOf("targetId reads one record only with a view") < 0) fails.push("query_records reads every record when one is asked for by targetId with no view");
}

if (fails.length) {
  console.error(`check-cards: ${fails.length} problem${fails.length === 1 ? "" : "s"}:\n${fails.map((f) => `  - ${f}`).join("\n")}`);
  process.exit(1);
}
console.log(`check-cards: ${contracts.length} contracts, ${lines} card lines and the answer's cards say only what has meaning`);
