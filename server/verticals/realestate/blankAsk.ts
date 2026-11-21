/**
 * WHEN A BLANK CANNOT BE FILLED (the owner, 10-05): one plain question to him that names what is
 * missing, never an error, never "no blanks placed", never "try again". The fill paths (letters, the
 * purchase offer, the packet, the lead agreement, his tenancy forms) tell Claude in a paragraph for
 * Claude alone (the loop keeps it from his reply), and Claude asks him. Its imports are the result line (sendResult.ts) and the mark of a
 * line for Claude (whichOne.ts).
 */
import { resultLine, resultText } from "../../sendResult";
import { forClaude } from "../../whichOne";

/**
 * HOW A BLANK OF HIS FORM IS NAMED, AS A TYPED FORM THE MODEL FILLS (2.10; desk 1dw): each shape a blank's entry takes in the map,
 * by what the blank is. Read by the writer in mapping.ts (blankEntry) and docx.ts (BlankNaming). It replaces the two sentences that
 * said it in words (the realtor's purchase form 10-09, the test lane's Flow 5 10-14).
 *  - plain: a blank named once in plain words, what it is for him, with its field;
 *  - noField: a blank nothing on file fills, its name only;
 *  - inLine: a blank that is ordinary words inside a line, or stands in several places for different things, named by words of its
 *    own line (enough to stand in one place only) and the part the value replaces;
 *  - everyPlace: a text that stands in several places and is the same thing in each;
 *  - optional: words that read as a note of the form and are no blank, left as written.
 */
/**
 * TWO PLACES THAT READ ALIKE (L170, the owner's rule; DECISIONS 1en): kept as one counted line tagged 2.1, 1dw's own fallback, since the
 * typed naming form has no place for it and its case is in neither letter key. Rides with the naming form where a map is named (formCheck.ts).
 */
export const LOOK_ALIKE_PLACES = forClaude(`Two places that read alike (two "Date:" lines) whose own lines and his words do not say which is which: ask him ONE short question naming both lines as the form prints them, then go on with his answer; never ask him to change, rename or upload the form again (L170)`);
/** A result that hands Claude the naming form, with the look-alike places rule after it (L170). Pure. */
export const withLookAlikeRule = (line: string): string => `${line}\n${LOOK_ALIKE_PLACES}`;

export const BLANK_NAMING = {
  plain: { "<blank as written>": { field: "<field>", name: "<what it is>" } },
  noField: { "<blank as written>": { name: "<what it is>" } },
  inLine: { "<words of its line, exactly as written>": { field: "<field>", blank: "<the part of those words the value replaces>" } },
  everyPlace: { "<blank as written>": { field: "<field>", everyPlace: true } },
  optional: { "<words of the form>": { field: "optional" } },
} as const;

/**
 * A FORM'S BLANK MAP HE HAS NOT CONFIRMED (the owner, 10-23, D4): its first fill (or a fill after its links changed) stops before
 * anything is drafted and the map is shown to him, each place and what fills it; his yes is link_form_blanks confirmed true (plan
 * 11-03, item 2.5, 1aa: the one link path for every form), and later fills reuse it. `ask` is the result: the map printed by code, as data.
 */
export class MapNotConfirmed extends Error {
  constructor(readonly ask: string) { super("his form's blank map is not confirmed yet"); }
}

/** One place of a form's map, as it prints on this letter. */
export type MapPlace = { /** Its place in the form's map, as link_form_blanks takes it (0 is the first); none for a place no blank covers yet. */ at?: number; place: string; fills: string | null; everyPlace?: boolean | null; toPlace?: string;
  /** What it is linked to now, typed: the field, the fill and whether every place it stands is the same. */ linkedNow?: { field: string | null; fill: string | null; everyPlace: boolean | null }; prints?: string; headerNotFilled?: string; notOnFile?: boolean;
  /** A line of the form that prints its own figure, as written (generate.ts linesWithOwnFigures). */ asWritten?: boolean; /** How it is filled, typed (L174). */ fillKind?: "deal" | "by_hand" | "signing" };

/**
 * A FORM'S BLANK MAP SHOWN TO HIM TO CONFIRM (D4), AS DATA (plan 11-03, items 2.5 and S5; DECISIONS 1ar): the answer is the map printed by
 * code, each place as the form writes it and what fills it, with its line as it prints; the data is the typed map, and the next step his
 * yes (link_form_blanks on the form, confirmed). A place with no field yet is linked first (link_form_blanks on the form). Pure.
 */
export function mapToConfirmAsk(form: string, map: MapPlace[], opts: { formId: number }): string {
  // Each place with its line as it prints on this letter, and a header copy left as the form prints it (the owner 10-24).
  const lines = map.map((m) => m.asWritten ? `"${m.place}": prints as his form writes it, its own figure, not from this deal`
    : m.fillKind === "signing" ? `"${m.place}": left empty for signing` : `"${m.place}": ${m.fills ? `${m.fills}${m.everyPlace ? " (every place it stands, the header too)" : ""}` : m.toPlace ? `not linked yet (its text: "${m.toPlace}")` : "filled by hand"}`
    + `${m.notOnFile ? ", not on file for this letter: it prints as a line to fill in by hand" : m.prints ? `, printing: "${m.prints}"` : ""}${m.headerNotFilled ? `; ${m.headerNotFilled} is NOT filled` : ""}`);
  // A PLACE WITH NO FIELD YET IS LINKED BEFORE HE SEES THE MAP (the owner 10-24: "place my name line from Settings on the form"):
  // a line printing his own name is $agentName (his name from Settings), his firm $brokerName, the date $today; anything no record
  // holds he fills by hand. Claude's typed link, kept on the form once he confirms; no word of the form is read by code.
  const toPlace = map.filter((m) => !m.fills && m.toPlace);
  const ids = { templateId: opts.formId };
  if (toPlace.length) return resultText(`Nothing was drafted yet on ${form}: ${toPlace.length === 1 ? "one place on it has" : `${toPlace.length} places on it have`} nothing linked yet.`,
    // Each by its place (`at`, as link_form_blanks's `place` takes it) and what it is linked to now; what places it: a field, or a fill (DECISIONS 1dn).
    { made: false, ask: "link_blanks", formId: opts.formId, toPlace: toPlace.map((m) => ({ ...(m.at != null ? { place: m.at } : {}), text: m.toPlace!, line: m.place, ...(m.linkedNow ? { linkedNow: m.linkedNow } : {}) })), placeable: [...OWN_PLACES], fillTakes: ["by_hand", "signing"] }, [{ job: "link_form_blanks", ids }]);
  return resultText(`Nothing was drafted yet on ${form}. This is the first letter on it (or its blanks changed). Its blank map, as this letter prints it:\n${lines.map((l) => `- ${l}`).join("\n")}\nDoes this map read right?`,
    { made: false, ask: "blank_map", formId: opts.formId, map }, [{ job: "link_form_blanks", ids, args: { confirmed: true } }]);
}

/** The fields a place with no field yet can take from his own records: his name (Settings), his firm, the date; optional for one he fills by hand. */
export const OWN_PLACES = ["$agentName", "$brokerName", "$today", "optional"] as const;

/** A template none of whose blanks is placed yet: Claude reads it once and names them (blanks). */
export class NoBlanksPlaced extends Error {
  constructor() { super("no blank of this template is placed yet"); }
}

/**
 * WHAT CLAUDE IS TOLD WHEN A BLANK CANNOT BE FILLED (the owner, 10-05): the blanks by their names, and
 * that it asks him for them in one plain question. Never an error, never "try again", never shown to
 * him as it is: a paragraph for Claude alone (the loop keeps it from his reply).
 */
export const askForBlanks = (names: string[], lines?: Array<string | null | undefined>): string => {
  if (!names.length) return "";
  // WITH THE FORM'S OWN LINE, WHERE IT IS FOUND (the tester's #3771, 10-16: a packet's one blank was asked as "what should
  // Bayline Commercial find as the client's exclusive broker?", a question made from its name): each blank by its name and, where
  // found, the form's line it stands in, whole, as data (plan 11-03, item 2.5; DECISIONS 1ar).
  return `\n\n${resultLine({ ask: "blanks", blanks: names.map((name, i) => ({ name, ...(lines?.[i] ? { line: lines[i] } : {}) })) })}`;
};

/**
 * A FORM WHOSE BLANKS ARE NOT PLACED YET, AS DATA (plan 11-03, item 2.5; DECISIONS 1ar; his live LOI, 10-05: "read it" named a template
 * no tool could open): nothing was drafted; what it is, the fields a blank can take and its own text as written, so the call is made
 * again with its blanks. WITH THE SAME ARGUMENTS (Bug 513, 10-07): what he gave stays in the call. Used by the tenant notices until
 * their blanks are linked as every other form's are (commit 4). Pure.
 */
export const placeBlanksFirst = (what: string, fields?: string[], text?: string): string => {
  // ONE RESULT (Flow 2, 10-05): the form's text kept whole in the data, its empty lines dropped.
  const form = (text ?? "").split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim()).join("\n");
  return resultText(`Nothing was drafted yet: no blank of ${what} is placed yet.`, { made: false, ask: "place_blanks", ...(fields?.length ? { fields } : {}), ...(form ? { formText: form } : {}), sameArguments: true });
};

