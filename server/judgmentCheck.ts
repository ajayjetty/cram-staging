/**
 * A JUDGMENT IN A REPLY IS ONE A TOOL RESULT OF THE TURN GAVE.
 *
 * What a reply claims is meaning, so the model reads it and answers in typed fields (readReplyClaims). Code then compares
 * those typed claims with the turn's typed labels (rejectionsFromClaims); no word list is involved. A rejected reply is
 * written again once from the results. A reply that could not be read is said to be unchecked, never passed as checked.
 */
import type { Judgment, JudgmentLabel } from "./_core/judgmentLabels";
import { invokeLLM } from "./_core/llm";
import { modelFor } from "./_core/models";
import { hasModelScript, modelMode } from "./_core/standInModel";

/** One thing a reply says, as the model read it. */
export type ReplyClaim = {
  judgment: Judgment;
  /** stated: it says this is so. denied: it says this is not so. */
  stance: "stated" | "denied";
  sentence: string;
  /** For a none: the reply says the amount is zero. A positive count or a value not on file is false. */
  saysZero?: boolean;
  /** For a sent: something reached a person or the public. A record added or saved in the CRM is false. */
  wentOut?: boolean;
  /** For a none: a blank field of one named record (its fax), or no records of a kind (no deals). */
  absent?: "field" | "records";
  /** The records it is about, named as in the reply; empty when it speaks of a whole kind. */
  records: string[];
};

/** A judgment the reply states that no label gives; `denied`: the reply says there is none of it, where a label of the turn gives it. */
type JudgmentRejection = { judgment: Judgment; words: string; denied?: true; /** A space of this group the reply does not name. */ leftOut?: true };
type ReplyCheck = { checked: boolean; rejected: JudgmentRejection[] };

const CLAIMED: Judgment[] = ["fit", "near_miss", "cheapest", "meets_all", "ready", "held", "sent", "out_of_date", "confirmed", "none"];
/** Other labels that give a judgment: an email ready to send once he says yes is one held for his yes. */
const ALSO_GIVEN_BY: Partial<Record<Judgment, Judgment[]>> = { ready: ["held"] };
/** The groups a reply names every space of, when match judged them this turn. */
const NAMED_EVERY: Judgment[] = ["fit", "near_miss"];
/** A denial of one judgment that a label of another also contradicts: a space that fits has every core requirement met. */
const DENIAL_CONTRADICTED_BY: Partial<Record<Judgment, Judgment[]>> = { meets_all: ["meets_all", "fit"], fit: ["fit", "meets_all"] };

const CLAIMS_SCHEMA = { name: "reply_claims", strict: true, schema: {
  type: "object", additionalProperties: false, required: ["checked", "claims"],
  properties: {
    checked: { type: "boolean", description: "true once you have read the whole reply" },
    claims: { type: "array", items: {
      type: "object", additionalProperties: false, required: ["judgment", "stance", "sentence", "saysZero", "wentOut", "absent", "records"],
      properties: {
        judgment: { type: "string", enum: CLAIMED },
        stance: { type: "string", enum: ["stated", "denied"] },
        sentence: { type: "string", description: "The sentence, word for word" },
        saysZero: { type: "boolean", description: "true only when the sentence says there are zero of something. 'You have 9 contacts' is false. 'No email is on file' is false." },
        wentOut: { type: "boolean", description: "true only when the sentence says something reached a person or the public. 'Added Ilse Brandt to your contacts' is false." },
        absent: { type: "string", enum: ["field", "records"], description: "For a none: field when one named record lacks a value (its fax, its email); records when there are no records of a kind (no deals). Otherwise records." },
        records: { type: "array", items: { type: "string" }, description: "Each record it is about, as named in the reply. Empty when it speaks of a whole kind." },
      },
    } },
  },
} };

const CLAIMS_RULES = `You read a CRM assistant's finished reply and list what it claims as done or true. Judgments:
fit (a good match or pick); near_miss; cheapest; meets_all (meets every requirement); ready; held (waiting for the owner's yes); sent (a message or post went out to someone: sent, posted, published or live. Adding or saving a record in the CRM is not sent); out_of_date; confirmed; none (says there are none of something).
List only what the reply asserts now. Leave out questions, offers, conditions and what is still to come. A count above zero ("You have 9 contacts") is not a none. A value said to be "not on file", "not recorded", "not stated" or unknown is not a none. A limit such as "no more than $2" is not a none.
stance is "denied" when the sentence says the judgment does not hold (for example "this space is not a fit"). For none, use stance "stated".`;

/** The model's typed reading of a reply. With no model there is nothing to read: the stand-in only repeats tool results. */
async function readReplyClaims(reply: string, noneKinds: string[] = []): Promise<{ checked: boolean; claims: ReplyClaim[] }> {
  if (!reply.trim() || (modelMode() === "stand-in" && !hasModelScript())) return { checked: true, claims: [] };
  try {
    const res = await invokeLLM({ factsOnly: true, model: modelFor.general(), outputSchema: CLAIMS_SCHEMA,
      messages: [{ role: "system", content: `${CLAIMS_RULES}${noneKinds.length ? `\nThis turn's reads found none of these kinds. For a none about one of them, put that name in records exactly as written here: ${JSON.stringify(noneKinds)}.` : ""}` }, { role: "user", content: reply }] } as never);
    const said = JSON.parse(String((res as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0]?.message?.content ?? "")) as { checked?: unknown; claims?: unknown }; // parse-only: the typed answer
    if (said.checked !== true || !Array.isArray(said.claims)) return { checked: false, claims: [] };
    return { checked: true, claims: said.claims as ReplyClaim[] };
  } catch (e) {
    console.warn(`[reply check] the reply could not be read: ${(e as Error)?.message}`);
    return { checked: false, claims: [] };
  }
}

/**
 * A RECORD'S OWN LABELS, BY HOW A REPLY NAMES IT (the owner's PLAN 11-02 step 5: "a claim is checked against that listing's own label"):
 * each labeled record's name as stored, its place by its street number and street ("1030 N Rangeford" for "1030 N Rangeford Ave, space
 * 100"), with every judgment its labels give it. Pure.
 */
type Named = { key: string; place: string; judgments: Set<Judgment> };
function namedRecords(labels: JudgmentLabel[]): Named[] {
  const by = new Map<string, Named>();
  for (const l of labels) for (const n of l.names ?? []) {
    const name = n.trim().toLowerCase();
    if (!name) continue;
    // parse-only: a stored name's place, the part before its first comma, and its street number and first street word
    const place = name.split(",")[0].trim();
    const words = place.split(" ").filter(Boolean);
    const street = words.findIndex((w, i) => i > 0 && w.length >= 3 && w.toUpperCase() !== w.toLowerCase());
    const key = words.length && words[0].charAt(0) >= "0" && words[0].charAt(0) <= "9" && street > 0 ? words.slice(0, street + 1).join(" ") : place;
    (by.get(name) ?? by.set(name, { key, place, judgments: new Set() }).get(name)!).judgments.add(l.label);
  }
  return Array.from(by.values());
}
/** Whether a clause names a record: its key as whole words of the clause. Pure. */
// parse-only: a stored name's key in the finished reply's clause, whole words only ("100 Main" is not in "1100 Main")
function names(clause: string, key: string): boolean {
  const hay = clause.toLowerCase();
  const word = (c: string) => !!c && c.toUpperCase() !== c.toLowerCase() || (c >= "0" && c <= "9");
  for (let at = hay.indexOf(key); at >= 0; at = hay.indexOf(key, at + 1)) if (!word(hay.charAt(at - 1)) && !word(hay.charAt(at + key.length))) return true;
  return false;
}

/** The claims no label of the turn gives, and each fit or near miss the reply leaves out. Compares typed values only. Pure. */
export function rejectionsFromClaims(reply: string, claims: ReplyClaim[], labels: JudgmentLabel[], reads: string[] = []): JudgmentRejection[] {
  const readText = reads.join("\n").toLowerCase();
  const given = new Set(labels.map((l) => l.label));
  const records = namedRecords(labels);
  const out: JudgmentRejection[] = [];
  const said = new Set<Judgment>();
  // resolver-ok: a judgment label's names in our own vocabulary, not a record
  const noneNames = labels.filter((l) => l.label === "none").map((l) => (l.names ?? []).map((n) => n.toLowerCase()).filter(Boolean));
  for (const c of claims) {
    if (said.has(c.judgment)) continue;
    const words = String(c.sentence ?? "").trim().slice(0, 160);
    const named = (c.records ?? []).map((r) => String(r).toLowerCase());
    if (c.judgment === "none") {
      // The model's own typed second answer: it did not read the sentence as saying zero, so there is no claim of none.
      if (c.saysZero !== true) continue;
      // A blank field of a record this turn read: the read showed that record whole, so the blank is backed.
      // exact-value: the record's name in this turn's own read results
      if (c.absent === "field" && (named.length > 0 ? named.every((r) => readText.includes(r)) : readText.trim().length > 0)) continue;
      // exact-value: the kind a read found none of, against the kind the claim names
      if (noneNames.some((n) => !n.length || n.some((x) => named.some((r) => r === x)))) continue;
      said.add("none"); out.push({ judgment: "none", words });
      continue;
    }
    // The model's own typed second answer: nothing left the CRM, so there is no claim of sent.
    if (c.judgment === "sent" && c.wentOut === false) continue;
    const at = new Map<string, Set<Judgment>>();
    for (const r of records) if (named.some((x) => names(x, r.key))) { const j = at.get(r.place) ?? at.set(r.place, new Set()).get(r.place)!; r.judgments.forEach((v) => j.add(v)); }
    const places = Array.from(at.values());
    if (c.stance === "denied") {
      const against = DENIAL_CONTRADICTED_BY[c.judgment] ?? [c.judgment];
      // A denial that names no record ("the other seven miss one") is of the rest when the reply itself names every record the judgment holds for.
      const holders = records.filter((r) => against.some((j) => r.judgments.has(j)));
      const ofTheRest = holders.length > 0 && holders.every((r) => names(reply, r.key));
      const contradicted = places.length ? places.some((has) => against.some((j) => has.has(j))) : !ofTheRest && against.some((j) => given.has(j));
      if (contradicted) { said.add(c.judgment); out.push({ judgment: c.judgment, words, denied: true }); }
      continue;
    }
    const gives = (has: Set<Judgment>) => has.has(c.judgment) || (ALSO_GIVEN_BY[c.judgment] ?? []).some((j) => has.has(j));
    if (places.length ? places.every(gives) : gives(given)) continue;
    said.add(c.judgment); out.push({ judgment: c.judgment, words });
  }
  // EVERY FIT AND EVERY NEAR MISS IS NAMED: each listing match judged so this turn that the reply does not name is one rejection.
  const listings = namedRecords(labels.filter((l) => l.kind === "market_listing"));
  for (const j of NAMED_EVERY) {
    const places = Array.from(new Set(listings.filter((r) => r.judgments.has(j)).map((r) => r.place)));
    // exact-value: each labeled listing's stored place in the finished reply
    for (const place of places) if (!listings.some((r) => r.place === place && names(reply, r.key))) out.push({ judgment: j, words: place, leftOut: true });
  }
  return out;
}

/** The whole check: the model reads the reply, code compares what it read with the labels. */
export async function checkReply(reply: string, labels: JudgmentLabel[], reads: string[] = []): Promise<ReplyCheck> {
  const read = await readReplyClaims(reply, labels.filter((l) => l.label === "none").flatMap((l) => l.names ?? []));
  return { checked: read.checked, rejected: read.checked ? rejectionsFromClaims(reply, read.claims, labels, reads) : [] };
}

/** Said in place of a none when the turn read none of the records it speaks of. */
export const NOT_LOOKED_UP_LINE = "I did not look that up in your records, so I cannot say whether there is any. Please ask again.";

/** Said under a reply the check could not read. */
export const NOT_CHECKED_LINE = "I could not double-check this answer against your records, so read it with care.";

/** Each judgment as he reads it in a reply built from the records. */
const HEAD: Record<Judgment, string> = {
  fit: "Fit", meets_all: "Every requirement met", near_miss: "Near miss", cheapest: "Cheapest with every cost on file",
  ready: "Ready", held: "Held for your yes", sent: "Sent", out_of_date: "Out of date", confirmed: "Confirmed", none: "None on file",
  not_fit: "Not a fit", not_on_file: "Not on file",
};
/** The answer's order. Not a fit and not on file are each record's own verdict, for the check only: match's lines count them, never list them. */
const ORDER: Judgment[] = ["fit", "meets_all", "near_miss", "cheapest", "held", "sent", "ready", "out_of_date", "confirmed", "none"];

/** The answer from the labels alone, figures and names as code kept them, one line per judgment; "" when the turn gave none. A near miss
 *  is said with its gap as match wrote it, in match's order (the owner's ruling 11-02: a near miss is shown with its gap, closest first). Pure. */
export function answerFromLabels(labels: JudgmentLabel[]): string {
  const lines: string[] = [];
  for (const j of ORDER) {
    const names = Array.from(new Set(labels.filter((l) => l.label === j).flatMap((l) => (l.names ?? []).map((n, i) => (l.gaps?.[i] ? `${n} (${l.gaps[i]})` : n)))));
    if (labels.some((l) => l.label === j)) lines.push(names.length ? `${HEAD[j]}: ${names.join("; ")}.` : `${HEAD[j]}.`);
  }
  return lines.join("\n");
}


/** What Claude is told when its answer stated a judgment no result gave: each one, and the judgments the results did give. */
export function rewriteAsk(rejected: JudgmentRejection[], labels: JudgmentLabel[], readAny = true): string {
  // Nothing was read, so there are no results to write from: the records are read first.
  if (!readAny && rejected.some((r) => r.judgment === "none")) {
    return `[For you, not the owner: your answer says there is none of something ("${rejected.find((r) => r.judgment === "none")!.words}") and no tool read his records this turn. Read them with your tools now, then answer from what they return. End with your note as before.]`;
  }
  const gave = answerFromLabels(labels);
  return `[For you, not the owner: your answer states ${rejected.length === 1 ? "a judgment" : "judgments"} no tool result of this turn gave: `
    + `${rejected.map((r) => (r.leftOut ? `a ${r.judgment.split("_").join(" ")} left out, ${r.words}: name every fit and every near miss` : `${r.denied ? `no ${r.judgment.split("_").join(" ")}, where the results give one` : r.judgment.split("_").join(" ")} ("${r.words}")`)).join("; ")}. `
    + `${gave ? `The judgments the results gave, with their records: ${gave.split("\n").join(" ")} ` : "The results of this turn gave no judgment. "}`
    + `${rejected.some((r) => r.judgment === "none") ? "A field with nothing in it is not on file: say it is not on file, never no or none. " : ""}`
    + `Write your answer again from the tool results only: state a judgment only where a result gives it, and say what is not on file as not on file. End with your note as before.]`;
}
