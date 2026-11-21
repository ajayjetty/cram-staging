/**
 * A JUDGMENT IN A REPLY IS ONE A TOOL RESULT OF THE TURN GAVE (the owner's general rule, 10-31: "any judgment in a reply ... must be the
 * label code returned in a tool result this turn ... rejected replies are rewritten from the tool result"; the desk's yes on the mechanism,
 * 10-31). The reply's judgment words, one table (the release lane's check-judgments words, negations left out: "not a fit" and "up to date"
 * judge nothing the owner listed), against the turn's typed labels (judgmentLabels.ts, kept on each step). The chat (chatRouter.ts) asks
 * Claude once to rewrite from the results; a second rejection is answered by the template below, from the labels alone.
 */
// parse-only: finished reply words are read against the turn's typed labels; a rejection only asks for the answer again from the results
import type { Judgment, JudgmentLabel } from "./_core/judgmentLabels";

/**
 * EACH JUDGMENT'S PHRASE CLASSES IN A REPLY (FIX4 item A, the owner 11-01: "a reply that states sent/held/confirmed/meets/no/none
 * differently from the tool result's labels is rejected and rewritten from the labels"). Each class is a way the judgment is said; the
 * recheck's misses are in it: "I sent it to <the contact>" (sent, while the turn's label was held), "two meet every requirement" (meets_all,
 * while the door is to check with the broker), "No door details." (none, while the door fields are empty: not on file).
 */
export const PHRASE_CLASSES: Array<{ judgment: Judgment; class: string; said: RegExp; /** Other labels that give it: an email "ready to send once you say yes" is one held for his yes. */ alsoGivenBy?: Judgment[] }> = [
  { judgment: "fit", class: "called a fit or a pick", said: /\b(a (good |strong |true |clear )?fit|is a fit|are (the )?fits|fits? (him|her|them|the client|their|his) (needs|search)|worth considering|top pick|best pick|my pick|best option|best bet|strongest (option|candidate|one)|I(?:'d| would) (go with|pick|recommend))\b/i },
  { judgment: "near_miss", class: "called a near miss", said: /\bnear[- ]miss(es)?\b/i },
  { judgment: "cheapest", class: "called the cheapest", said: /\b(cheapest|least expensive|lowest[- ](cost|total|priced|all-in|monthly))\b/i },
  { judgment: "meets_all", class: "meets every requirement", said: /\b((meets?|meeting|satisf(y|ies)|fits?) (all|every)( one)?( of)?( the| its| their| his| her)? (requirements?|needs?|musts?|must-haves?|criteria)|all (of )?(the |its |their |his )?(requirements?|needs?|musts?|criteria) (are |is )?(met|covered|satisfied)|every (requirement|need|must|criterion)( is)? (met|covered|satisfied)|checks? (all|every) (the )?box(es)?|nothing (is )?missing)\b/i },
  { judgment: "ready", class: "called ready", said: /\b((is|it's|are|they're|it is|they are) (now )?ready(?! (to|for) (send|go)\b)|ready (to|for) (sign|review))\b/i },
  { judgment: "ready", class: "ready to send (held for his yes)", said: /\bready (to|for) (send|go)\b/i, alsoGivenBy: ["held"] },
  { judgment: "held", class: "held for his yes", said: /\b(held for your|is held|are held|(is|are|was) (drafted and )?held|won't (go|be sent)( out)? until|wait(s|ing)? (on|for) your (yes|approval|ok)|until you (say yes|approve))\b/i },
  // POSTED, PUBLISHED, LIVE (the owner's PLAN 11-02 step 5): what is said to be public is given by "sent", the label a post, a page, a
  // Live Page block or the website carries when it is out (drafts.ts, contentWork.ts, siteWork.ts, routers.ts execPublishToSite).
  { judgment: "sent", class: "said posted, published or live", said: /\b((is|was|were|are|has been|have been|got) (now )?(posted|published|live|public)|went (out )?live|gone live|I(?:'ve| have)? (posted|published)|(it's|they're) (now )?(posted|published|live|public))\b/i },
  { judgment: "sent", class: "said sent", said: /\b((is|was|were|has been|have been|got) sent|I(?:'ve| have)? sent|(we|I)(?:'ve| have)? emailed|sent (it|them|the \w+|your \w+|this) (to|over)|emailed (it|them|the \w+|this) to|has gone out|have gone out|went out|was emailed|was delivered|is on its way)\b/i },
  { judgment: "out_of_date", class: "called out of date", said: /\b(out of date|outdated|no longer (current|matches))\b/i },
  { judgment: "confirmed", class: "said confirmed", said: /\b((is|are|was|were|has been|have been|been) confirmed|I(?:'ve| have)? confirmed|confirmed (by|with|it|that|the)|the (broker|landlord|tenant|owner) confirmed)\b/i },
  // A thing said to be absent: given only by a label code typed for a read that found none; a field with nothing in it is not on file,
  // said as not on file, never "no" (the owner's rule 1).
  { judgment: "none", class: "said none or no", said: /(^\W*(no|zero)\s+[a-z]|\bthere(?: is|'s| are| was| were) no\b|\b(has|have|had) no\b|\bnone (of|is|are|was|were|has|have)\b|^\W*none\b|\b(does|do|did)(?: not|n't) have any\b)/i },
];

/** A judgment the reply states that no label gives; `denied`: the reply says there is none of it, where a label of the turn gives it. */
export type JudgmentRejection = { judgment: Judgment; words: string; denied?: true; /** A space of this group the reply does not name. */ leftOut?: true };
/** The groups a reply names every space of, when match judged them this turn (the owner's PLAN 11-02 step 5: "match() near misses are
 *  always named in the reply"; key K9.4: every fit and every near miss, by name). */
const NAMED_EVERY: Judgment[] = ["fit", "near_miss"];

/** Words that put a judgment aside when they come BEFORE it in its own clause ("doesn't add a clear fit", "none meets every requirement",
 *  "when it's ready", "who confirmed it"): that clause states no judgment done, so it passes. A negation elsewhere in the sentence never does ("two meet every requirement, and two have no rent" states meets_all). */
const DENIED = /\b(not|no|none|nothing|never|neither|nor|without|until|unless|when|once|if|whether|before|who|what|which)\b|n't\b|\bcannot\b/i;
/** A denial of the whole kind ("None of the spaces fit every requirement", "no space is a near miss"): it states that the turn has none of
 *  the judgment, so it is checked against the labels (the owner's PLAN 11-02 step 5: "None" no longer switches the check off). */
const DENIED_ALL = /\b(none|nothing|neither|no|zero)\b/i;
/** A denial of one judgment that a label of another also contradicts: a space that fits has every core requirement met. */
const DENIAL_CONTRADICTED_BY: Partial<Record<Judgment, Judgment[]>> = { meets_all: ["meets_all", "fit"], fit: ["fit", "meets_all"] };
/** Words that make the whole rest of a sentence an offer, a question or what is still to come ("want a message drafted and held for your
 *  yes", "will be drafted then, but it won't go out until you say yes"): no judgment after them in the sentence is stated as done. */
const AHEAD = /\b(want|would|could|can|shall|should|may|might|will|if|whether|once|when|after)\b|'ll\b/i;
/** A none said as not on file is the unknown said as unknown (rule 1), and a figure's bound ("no more than $2.00") says no none: both pass. */
const NONE_AS_UNKNOWN = /\b(on file|saved|recorded|kept|listed|in (your|his|her|their|the) records|stated|given|known|yet|says?|mentions?|describes?|ties?|shows?|states|gives|lists)\b|\bno (more|less|higher|lower|later|earlier|longer|shorter|sooner|fewer|greater|bigger|smaller)\b/i;
// parse-only: a reply's clause, the words of one claim, split at our punctuation and its joining words
const CLAUSES = /[,;:–—]|\s-\s|\b(?:and|but|while|whereas|though|although|because|so)\b/i;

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

/** The judgments the reply states that no label of the turn gives, each with the sentence it is in. Pure. */
export function judgmentsNotLabeled(reply: string, labels: JudgmentLabel[]): JudgmentRejection[] {
  const given = new Set(labels.map((l) => l.label));
  const records = namedRecords(labels);
  // The records a clause names, by place: each place's records and the judgments any of them carries.
  const placesIn = (clause: string): Array<Set<Judgment>> => {
    const at = new Map<string, Set<Judgment>>();
    for (const r of records) if (names(clause, r.key)) { const j = at.get(r.place) ?? at.set(r.place, new Set()).get(r.place)!; r.judgments.forEach((x) => j.add(x)); }
    return Array.from(at.values());
  };
  // parse-only: the finished reply split into sentences, its links and its asides in brackets left out; a question states nothing
  const sentences = reply.replace(/https?:\/\/\S+/g, " ").replace(/\([^()]*\)/g, " ").replace(/"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, " ")
    .split(/(?<=[.!?])\s+|\n+/).filter((x) => !/\?\W*$/.test(x)); // parse-only: sentences of the finished reply, its questions left out
  const out: JudgmentRejection[] = [];
  const said = new Set<Judgment>();
  const none = PHRASE_CLASSES.find((k) => k.judgment === "none")!;
  // A none is given for the kind of record a read found none of, by that kind's own names as the registry keeps them ("tours", "broker
  // answers"); a none label with no names gives any none. A thing no read found none of ("No door details.") is not given.
  // resolver-ok: a judgment label's names in our own vocabulary, not a record
  const noneNames = labels.filter((l) => l.label === "none").map((l) => (l.names ?? []).map((n) => n.toLowerCase()).filter(Boolean));
  // parse-only: a kind's own names in the finished reply's clause, against the typed none labels
  const noneGiven = (clause: string) => noneNames.some((names) => !names.length || names.some((n) => clause.toLowerCase().includes(n)));
  for (const sentence of sentences) {
    // parse-only: the sentence says its none as not on file, the unknown said as unknown
    const unknown = NONE_AS_UNKNOWN.test(sentence);
    let before = "";
    for (const clause of sentence.split(CLAUSES).filter((c) => c && c.trim())) {
      // parse-only: an offer or what is still to come earlier in the finished reply's sentence
      const ahead = AHEAD.test(before);
      before += ` ${clause}`;
      // parse-only: each phrase class in one clause of the finished reply, against the typed labels; it never decides what runs
      const hits = PHRASE_CLASSES.filter((k) => k.judgment !== "none" && k.said.test(clause));
      for (const k of hits) {
        // parse-only: the words before the judgment's own words in its clause
        const lead = clause.slice(0, clause.search(k.said));
        const gives = (has: Set<Judgment>) => has.has(k.judgment) || (k.alsoGivenBy ?? []).some((j) => has.has(j));
        const places = placesIn(clause);
        // parse-only: an offer, or what is still to come, before the judgment's words in the finished reply; it never decides what runs
        if (ahead || AHEAD.test(lead)) continue;
        // parse-only: a denial before the judgment's words in the finished reply's clause; it never decides what runs
        if (DENIED.test(lead)) {
          // A denial of a named record ("1174 Castor St is not a fit") is checked against that record's own labels; a denial of the whole
          // kind ("None of the spaces fit every requirement") against every label of the turn. Any other denial states nothing done.
          const against = DENIAL_CONTRADICTED_BY[k.judgment] ?? [k.judgment];
          // parse-only: a denial of the whole kind in the finished reply's clause, against the typed labels; it only asks for the answer again
          const contradicted = places.length ? places.some((has) => against.some((j) => has.has(j))) : DENIED_ALL.test(lead) && against.some((j) => given.has(j));
          if (contradicted && !said.has(k.judgment)) { said.add(k.judgment); out.push({ judgment: k.judgment, words: sentence.trim().slice(0, 160), denied: true }); }
          continue;
        }
        // A claim about named records holds only for a record whose own label gives it; a claim naming none, by any label of the turn.
        if (places.length ? places.every(gives) : gives(given)) continue;
        if (said.has(k.judgment)) continue;
        said.add(k.judgment); out.push({ judgment: k.judgment, words: sentence.trim().slice(0, 160) });
      }
      // A clause saying none of a thing is judged as none, unless it denies another judgment ("no email has been sent") or says the
      // thing is not on file.
      // parse-only: a none said in the finished reply, against the typed none labels; it never decides what runs, only asks again
      if (!hits.length && none.said.test(clause) && !unknown && !noneGiven(clause) && !said.has("none")) {
        said.add("none"); out.push({ judgment: "none", words: sentence.trim().slice(0, 160) });
      }
    }
  }
  // EVERY FIT AND EVERY NEAR MISS IS NAMED (key K9.4; the recorded matching reply named one near miss of two): each listing match judged
  // fit or a near miss this turn that the reply does not name, by its street number and street, is one rejection.
  const listings = namedRecords(labels.filter((l) => l.kind === "market_listing"));
  for (const j of NAMED_EVERY) {
    const places = Array.from(new Set(listings.filter((r) => r.judgments.has(j)).map((r) => r.place)));
    // parse-only: each labeled listing's place in the finished reply, for the reply check; it only asks for the answer again
    for (const place of places) if (!listings.some((r) => r.place === place && names(reply, r.key))) out.push({ judgment: j, words: place, leftOut: true });
  }
  return out;
}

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
export function rewriteAsk(rejected: JudgmentRejection[], labels: JudgmentLabel[]): string {
  const gave = answerFromLabels(labels);
  return `[For you, not the owner: your answer states ${rejected.length === 1 ? "a judgment" : "judgments"} no tool result of this turn gave: `
    + `${rejected.map((r) => (r.leftOut ? `a ${r.judgment.split("_").join(" ")} left out, ${r.words}: name every fit and every near miss` : `${r.denied ? `no ${r.judgment.split("_").join(" ")}, where the results give one` : r.judgment.split("_").join(" ")} ("${r.words}")`)).join("; ")}. `
    + `${gave ? `The judgments the results gave, with their records: ${gave.split("\n").join(" ")} ` : "The results of this turn gave no judgment. "}`
    + `${rejected.some((r) => r.judgment === "none") ? "A field with nothing in it is not on file: say it is not on file, never no or none. " : ""}`
    + `Write your answer again from the tool results only: state a judgment only where a result gives it, and say what is not on file as not on file. End with your note as before.]`;
}
