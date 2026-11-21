/**
 * Which field each blank of a template is: CLAUDE'S READING, STORED ON THE TEMPLATE.
 *
 * A form says "(Base Rent)". The record holds `baseRate`. This used to be guessed from the
 * blank's own words against a trade's word list. The owner, 10-05: Claude does all the
 * understanding; no word list reads a file's text to decide what it means. So no blank is
 * placed by its words here. The first time a template is used to draft, Claude reads it and
 * passes the blank → field map (a drafting tool's `blanks`); the map is stored on the
 * template, and code fills by the stored map from then on.
 *
 * An unplaced blank stays visible on the page, where the owner sees it, which is the safe
 * failure: a wrongly placed one would print the security deposit on the rent line.
 */

export type MappedPlaceholder = {
  token: string;
  label: string;
  /** The field it fills from, as Claude placed it; null when not placed. "optional" is left as written and not reported as blank. */
  field: string | null;
  /** What the template prints straight after the blank, so a value need not repeat it. */
  trailingWord?: string;
  /** What the template prints straight before it ("commence upon"), for the same reason. */
  leadingWord?: string;
  /** A sign straight against the blank on its left ("$"), and the words after it to the end of their phrase (docx.ts aroundBlank). */
  leadingMark?: string;
  trailingWords?: string;
  /** The words to the left of the blank on its own row, so the owner's check reads "Base Rent" and not "()". */
  rowLabel?: string;
  /** The token is words of the blank's own line, and only this part of them is replaced (docx.ts BlankNaming). */
  part?: string;
  /**
   * Claude said every place this text stands is the same thing (docx.ts BlankNaming): true, it is filled in each, the form's header
   * and footer too; false, said for a text that also stands in the header or footer (docx.ts placesToName), only its own place is
   * filled and the letterhead stays as written. Absent: not said.
   */
  everyPlace?: boolean;
  /**
   * HOW A FIGURE GOES IN, AS CLAUDE READ THE FORM'S LINE ONCE (the desk, 10-13: "Term: five years months", "$1.90 NNN
   * per rentable square foot per month, NNN"): "number" when the form prints the unit or basis itself, so the typed
   * figure's number alone goes in, in the figure's own unit; "asTyped" when the value goes in as the deal has it.
   * Kept on the form, so every later letter fills the same way. Absent: not read yet.
   */
  as?: "number" | "asTyped";
  /**
   * THE UNIT THE FORM PRINTS AROUND A "number" BLANK OF TIME, as Claude read the line (the desk, 10-13, #19: a term typed in
   * months on a form printing "years"). The figure is put into it when that comes out whole. Absent: the figure's own unit.
   */
  unit?: "months" | "years";
  /**
   * WHAT THE BLANK IS, IN PLAIN WORDS, AS CLAUDE NAMED IT ONCE READING THE FORM (the test lane's Flow 5, 10-14: a blank the
   * form writes "<<cty>>" was named "<<cty>>" to him and printed so in the Word file). Its name on the panel and in every
   * still-blank line, and, left unfilled, what the Word file shows in its place: "[City]". Absent (a form mapped before
   * names were kept): the blank as the form writes it, as before.
   */
  name?: string;
  /**
   * HOW THIS PLACE IS FILLED, TYPED (L174, the owner's LOI retest 10-26: the acceptance block's Signature, Name and "Dated" lines were counted
   * as blanks to fill, so the letter could never go): "deal" from the deal or his records, "by_hand" by him before it is sent, "signing" left
   * empty for whoever signs, never a blank that holds a send. Absent (a map from before 0180): "deal" when a field is placed, "by_hand" else.
   */
  fillKind?: FillKind;
  /**
   * WHAT A DATE BLANK NEEDS, TYPED (0182, the owner 10-28): "day" when the form's line takes a full day (a commencement date, a date an offer
   * lapses), "month" when it takes a month and year alone ("Commencement: ______ 2027"), as Claude read the line once. A day term said as a
   * period fills a "month" blank when it is a month or a day; a "day" blank only from a day, else it is asked for, pointing at the date on
   * file. Absent (a map from before): filled as typed, as before.
   */
  dateNeeds?: DateNeeds;
};

/** What a date blank needs (0182). */
export const DATE_NEEDS = ["day", "month"] as const;
export type DateNeeds = (typeof DATE_NEEDS)[number];

/** The three ways a place on a form is filled (L174). */
export const FILL_KINDS = ["deal", "by_hand", "signing"] as const;
export type FillKind = (typeof FILL_KINDS)[number];
/** How a place is filled, its typed kind or, for a map from before 0180, read from its field as before (rule 18). Pure. */
export const fillKindOf = (p: { field: string | null; fillKind?: FillKind }): FillKind =>
  p.fillKind ?? (p.field && p.field !== OPTIONAL_BLANK ? "deal" : "by_hand");
/** A place left empty for signing: never filled, never a blank that holds a send (L174). Pure. */
export const forSigning = (p: { field: string | null; fillKind?: FillKind }): boolean => fillKindOf(p) === "signing";

/** A blank Claude said to leave exactly as written: never filled, never reported as still blank. */
export const OPTIONAL_BLANK = "optional";
/**
 * A FIELD FILLED FROM HIS TYPED RECORDS, NAMED WITH "$" ($today, $agentName, $otherBroker: the date of the fill, a party, his
 * Settings), not a term of the deal. The same value wherever the form prints it, so a header or footer place of its text is filled
 * too unless Claude said everyPlace false (the owner 10-24: the page-2 "Date", the name line). Our own field names; no words read.
 */
export const fromRecords = (field: string | null | undefined): boolean => !!field && field.startsWith("$");

type Found = { token: string; label: string; rowLabel?: string; trailingWord?: string; leadingWord?: string };

/**
 * One entry of Claude's blank map, read: the field alone ("$clientName"), or the field with how the blank is
 * named ({"field":"$clientName","blank":"Client"}: the key is words of its line and "Client" the part the value
 * replaces; {"field":"...","everyPlace":true}: every place the key stands is the same thing). Null for anything
 * else. Parse-only. Pure.
 */
export function blankEntry(v: unknown): { field: string; part?: string; everyPlace?: boolean; as?: "number" | "asTyped"; unit?: "months" | "years"; name?: string; fill?: FillKind; dateNeeds?: DateNeeds } | null {
  if (typeof v === "string") return v.trim() ? { field: v.trim() } : null;
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const field = typeof o.field === "string" ? o.field.trim() : "";
  // The blank's plain name, as Claude gave it; with no field, a blank nothing on file fills, named only (field "").
  const name = typeof o.name === "string" && o.name.trim() ? o.name.trim() : undefined;
  // HOW IT IS FILLED, AS CLAUDE TYPED IT (L174): one of three values, never read from words.
  const fill = (FILL_KINDS as readonly unknown[]).includes(o.fill) ? o.fill as FillKind : undefined; // parse-only: membership in a typed list of our own kinds
  const part = typeof o.blank === "string" && o.blank.trim() ? o.blank.trim() : undefined;
  // Named by its line with no field (by hand, for signing), the part it stands in is kept with it, as with a field.
  if (!field) return name || fill ? { field: "", ...(part ? { part } : {}), ...(name ? { name } : {}), ...(fill ? { fill } : {}) } : null;
  const as = o.as === "number" || o.as === "asTyped" ? o.as : undefined;
  const unit = o.unit === "months" || o.unit === "years" ? o.unit : undefined;
  const dateNeeds = o.dateNeeds === "day" || o.dateNeeds === "month" ? o.dateNeeds : undefined;
  return { field, ...(part ? { part } : {}), ...(o.everyPlace === true || o.everyPlace === "true" ? { everyPlace: true } : o.everyPlace === false || o.everyPlace === "false" ? { everyPlace: false } : {}), ...(as ? { as } : {}), ...(unit ? { unit } : {}), ...(name ? { name } : {}), ...(fill ? { fill } : {}), ...(dateNeeds ? { dateNeeds } : {}) };
}

/** The blanks a file has, none placed yet. Placing them is Claude's (applyBlankMap). Pure. */
export function mapPlaceholders(found: Found[]): MappedPlaceholder[] {
  return found.map((p) => ({ ...p, field: null }));
}

// parse-only: blank tokens and field keys, case and marks aside; aliases of the typed "leave as written" value
const key = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9$]+/g, " ").trim();

/** The field words that leave a blank as the form writes it (applyBlankMap). */
const LEFT_AS_WRITTEN = ["optional", "leave", "skip", "none", "leave as written"];
/** Whether a field word Claude gave for a blank leaves it as the form writes it, read as applyBlankMap reads it. Pure. */
// parse-only: blank tokens and field keys, case and marks aside; aliases of the typed "leave as written" value
export const leavesAsWritten = (rawField: string): boolean => LEFT_AS_WRITTEN.includes(key(rawField));

/**
 * Claude's blank map onto the blanks, forgiving: a blank is named by its token as the template
 * writes it ("(Base Rent)"), or by its label or row label ("Base Rent"), case and brackets aside;
 * a field by its name with or without "$", case aside, or "optional" (also "leave", "skip",
 * "none") to leave it as written. A blank Claude did not name keeps what it had. Returns the
 * blanks and what could not be placed, so the reply can say it. Pure.
 */
export function applyBlankMap(
  blanks: MappedPlaceholder[],
  map: unknown,
  fields: readonly string[],
): { placeholders: MappedPlaceholder[]; placed: number; unknownBlanks: string[]; unknownFields: string[] } {
  const entries = map && typeof map === "object" && !Array.isArray(map)
    ? Object.entries(map as Record<string, unknown>).flatMap(([k, v]) => { const e = blankEntry(v); return e ? [[k, e.field, e] as const] : []; })
    : [];
  const byField = new Map<string, string>();
  // parse-only: blank tokens and field keys, case and marks aside; aliases of the typed "leave as written" value
  for (const f of fields) { byField.set(key(f), f); byField.set(key(f.replace(/^\$/, "")), f); }
  for (const w of LEFT_AS_WRITTEN) byField.set(w, OPTIONAL_BLANK);
  const unknownBlanks: string[] = [];
  const unknownFields: string[] = [];
  const out = blanks.map((p) => ({ ...p }));
  let placed = 0;
  // A NAME GIVEN AS THE FORM WRITES IT IS PLACED FIRST, AND A LOOSER NAME OF THE SAME CALL DOES NOT TAKE THAT BLANK
  // (the realtor's purchase offer, 10-09, found by the bug lane: one call named "#days" with its field and "# days"
  // with another; brackets and marks aside both read "days", so the second took the first one's blank and the field
  // the call had just given it was gone). Whatever order Claude wrote them in, the exact name stands.
  const asWritten = (blank: string, how: { part?: string }) => !!how.part || out.some((p) => p.token === blank.trim());
  const ordered = [...entries.filter(([b, , h]) => asWritten(b, h)), ...entries.filter(([b, , h]) => !asWritten(b, h))];
  const namedAsWritten = new Set<MappedPlaceholder>();
  for (const [blank, rawField, how] of ordered) {
    // An empty pair of brackets "()" is named by the exact token or by its row label.
    const want = key(blank);
    // A blank named exactly as written is that blank alone: "(Date)" on his delivery line also read as
    // the "Date" heading his letter (same words, brackets aside), and both took the delivery field.
    const exact = out.filter((p) => p.token === blank.trim());
    // Named with the words of its line, it is those words as written and nothing looser.
    // A LOOSE NAME NEVER REACHES A BLANK NAMED WITH ITS LINE (the test lane, 10-09: "#days":"optional" was read as the
    // short name "days" of two by-line blanks and switched them off, so two lines kept "#days" and the letter was said
    // complete). A by-line blank is named by its own words exactly, and by nothing looser.
    const hit = exact.length || how.part ? exact : out.filter((p) => !p.part && !namedAsWritten.has(p) && !!want && (key(p.token) === want || key(p.label) === want || key(p.rowLabel ?? "") === want));
    if (!hit.length) { unknownBlanks.push(blank); continue; }
    // ITS PLAIN NAME IS KEPT WHETHER OR NOT A FIELD IS (the test lane's Flow 5, 10-14); a name alone places no field.
    const name = (how as { name?: string }).name;
    if (name) for (const p of hit) p.name = name;
    // How it is filled, typed (L174): a place for signing keeps no field; a kind given with a field is kept with it.
    const fill = (how as { fill?: FillKind }).fill;
    // A place left for signing is the same thing in every place it stands (the tenant's and the landlord's acceptance lines): never refused
    // for standing twice, since nothing is written into it.
    // The part it stands in is kept with its kind (loi-1027's free proof: a place named by hand with its line and part kept no part, so its
    // mark was counted as a place no line names and every check was refused).
    if (fill) for (const p of hit) { p.fillKind = fill; if (how.part) p.part = how.part; if (fill === "signing") { p.field = null; p.everyPlace = true; } }
    if (!rawField || fill === "signing") { if (name || fill) placed += hit.length; continue; }
    // parse-only: blank tokens and field keys, case and marks aside; aliases of the typed "leave as written" value
    const field = byField.get(key(rawField)) ?? byField.get(key(rawField.replace(/^\$/, "")));
    if (!field) { unknownFields.push(rawField); continue; }
    for (const p of hit) {
      if (exact.length) namedAsWritten.add(p);
      p.field = field;
      if (how.part) p.part = how.part;
      if (how.everyPlace !== undefined) p.everyPlace = how.everyPlace;
      if ((how as { as?: "number" | "asTyped" }).as) p.as = (how as { as?: "number" | "asTyped" }).as;
      if ((how as { unit?: "months" | "years" }).unit) p.unit = (how as { unit?: "months" | "years" }).unit;
      if ((how as { dateNeeds?: DateNeeds }).dateNeeds) p.dateNeeds = (how as { dateNeeds?: DateNeeds }).dateNeeds;
      placed++;
    }
  }
  return { placeholders: out, placed, unknownBlanks, unknownFields };
}

/**
 * A FORM'S BLANK MARK, ONE RUN OF IT: a line of underscores or of dashes ("---", a dash "–" standing for the blank), or a name the form writes in its own brackets ("(Tenant Name)",
 * "[[PREM-ADDR]]", "<<cty>>", "{{date}}", "[Area]"). The marks only; no word inside is read. Parse-only.
 */
// parse-only: how a form writes a blank (its marks, never its words)
const BLANK_RUN = /_{3,}|-{2,}|[\u2013\u2014]|\[\[[^\]\n]*\]\]|<<[^>\n]*>>|\{\{[^}\n]*\}\}|\([^()\n]*\)|\[[^\]\n]*\]/g;
/** Every run of a blank mark in a text, as written. Pure. */
export const blankRunsIn = (text: string): string[] => Array.from(String(text ?? "").matchAll(BLANK_RUN), (m) => m[0]); // parse-only: the form's own blank marks

/**
 * WHAT IS WRONG WITH A BLANK MAP, BEFORE IT IS SHOWN, KEPT OR CONFIRMED (the owner's order BUILD-1030, F1: on his form 52 the Re line's
 * suite blank was left as written, "Base Rent: $____ per square foot per month, ____" and "Landlord: ____ of ____" were each one place
 * filled with one value over the form's own words, and his firm's printed name was a place, filled with the account's
 * name). Three rules, by the form's marks only:
 *  - a place's part is one run of the blank mark and nothing else: no printed word, figure or sign of the form inside it;
 *  - one place per blank: a part stands once in its words, and its words once in the form (a place filled every place it stands aside);
 *  - a printed name is never a place: words with no blank mark in them are the form's own text.
 * A place left as written (optional) is judged too: a printed name left as written is still not a place. Each problem said in plain
 * words with the form's line, for Claude to place again. Empty: the map may be kept. Pure.
 */
export function blankMapProblems(placeholders: MappedPlaceholder[], formText: string): string[] {
  const lines = String(formText ?? "").split("\n");
  const count = (t: string) => lines.reduce((n, l) => { let at = l.indexOf(t), k = 0; while (at >= 0) { k++; at = l.indexOf(t, at + t.length); } return n + k; }, 0); // parse-only: places of the form's own text
  const out: string[] = [];
  for (const p of placeholders) {
    const said = `"${p.token}"`;
    const runsInToken = blankRunsIn(p.token);
    if (!runsInToken.length) { out.push(`${said} is the form's printed text, not a blank: it is never a place`); continue; }
    const part = p.part ?? (runsInToken.length === 1 && runsInToken[0] === p.token.trim() ? p.token.trim() : null);
    if (!part) { out.push(`${said} holds the form's own words around its blank and no part names the blank alone`); continue; }
    const runs = blankRunsIn(part);
    if (runs.length !== 1 || runs[0] !== part.trim()) {
      out.push(runs.length > 1 ? `${said}: its part "${part}" holds ${runs.length} blanks; each blank is its own place` : `${said}: its part "${part}" holds the form's printed words; the part is the blank alone`);
      continue;
    }
    if (p.token.indexOf(part) !== p.token.lastIndexOf(part)) out.push(`${said}: its blank stands twice in its words; the words name one blank`);
    if (!p.everyPlace && count(p.token) > 1) out.push(`${said} stands ${count(p.token)} times on the form; each place is its own`);
  }
  return out;
}
