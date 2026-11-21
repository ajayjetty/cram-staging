/**
 * Filling a realtor's OWN .docx template.
 *
 * This matters more than it looks. The template carries their letterhead, their licence
 * number, their fax number, their signature block, and clauses their broker has been
 * using for years. Regenerating any of that ourselves would be both worse and, for an
 * association form, not ours to do. So we open their file, replace only the placeholder
 * text, and hand back a document that is theirs everywhere else.
 *
 * The one genuinely hard part: Word splits text across runs for reasons that have nothing
 * to do with meaning. Type "(Square Footage)" and a spellcheck pass or a stray formatting
 * mark can leave you with
 *
 *   <w:r><w:t>(Square </w:t></w:r><w:r><w:t>Foot</w:t></w:r><w:r><w:t>age)</w:t></w:r>
 *
 * A naive replace over the XML finds nothing, silently, and returns a document with every
 * placeholder still in it. So runs are merged within each paragraph before any matching
 * happens. See mergeRuns.
 */
import PizZip from "pizzip";

const DOC_PART = "word/document.xml";

/** XML text must be escaped, or an ampersand in a company name corrupts the file. */
/**
 * A blank's text as a Word file's XML may hold it: with its &, < and > written as entities (Word writes those
 * three in text), with its quotes written as entities too (as this file writes a run it has joined), and as it
 * reads. Each once, the most escaped first. Pure.
 */
export function xmlForms(token: string): string[] {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const three = token.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return Array.from(new Set([escapeXml(token), three, token]));
}

export function escapeXml(s: string): string {
  return String(s ?? "")
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/**
 * Merge adjacent text runs inside each paragraph so a placeholder split across runs
 * becomes findable. The first run keeps its formatting and takes the combined text, which
 * is what makes the filled value look the way the template intended.
 */
/**
 * Editor metadata that sits BETWEEN runs and has no content of its own.
 *
 * Word writes `<w:proofErr w:type="spellStart"/>` around anything its dictionary dislikes,
 * which on a real template means around "Misc." and "etc." and every abbreviation a broker
 * uses. Those elements sit between two runs and stop them being adjacent, so the merge
 * below silently does nothing and the longest placeholder in the file never gets replaced.
 *
 * That is exactly what happened on the first real run: every short blank filled and
 * "(Example: 3 year, 5 year etc.)" came out untouched, with no error anywhere.
 */
const NOISE = /<w:(?:proofErr|bookmarkStart|bookmarkEnd|lastRenderedPageBreak|noBreakHyphen)\b[^>]*\/?>(?:<\/w:(?:bookmarkStart|bookmarkEnd)>)?/g;

/** A paragraph with content; never a self-closed empty one (`<w:p/>`), which is a paragraph of its own. */
const PARAGRAPH = /<w:p\b(?:[^>]*[^/>])?>[\s\S]*?<\/w:p>/g;
/** One run, never reaching into the next. */
const RUN = /<w:r\b(?:(?!<w:r\b)[\s\S])*?<\/w:r>/g;

/** A run's parts: its open tag, its formatting, and what it holds. Null for a run not of that shape. */
function runParts(run: string): { open: string; rPr: string; body: string } | null {
  const m = /^(<w:r\b[^>]*>)((?:<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>|<w:rPr\/>)?)([\s\S]*)<\/w:r>$/.exec(run);
  return m ? { open: m[1], rPr: m[2], body: m[3] } : null;
}
const LAYOUT_MARK = /^<w:(?:tab|br|cr)\b[^>]*\/>/;
const TEXT_PART = /^<w:t(?:\s[^>]*)?>(?:(?!<\/w:t>)[\s\S])*<\/w:t>/;

/**
 * A RUN WITH TEXT AND A TAB (OR A BREAK) IN IT IS SPLIT AT THE TAB, IN ORDER, EACH PART WITH THE RUN'S
 * OWN FORMATTING (the test lane 10-04, and a tester's signature block 10-07). Word writes
 * "<w:r><w:t>Accepted:</w:t><w:tab/><w:tab/><w:t>Agreed:</w:t></w:r>" and "<w:r><w:t>By:</w:t><w:tab/></w:r>";
 * joining such a run's text to the next run's text put the next text BEFORE the tabs, so the
 * acceptance and signature lines came out misaligned. Split, a tab has a run of its own and no text
 * is ever joined across it. Rendered the same. A run holding anything else (a drawing, a field) is
 * left exactly as it is.
 */
function splitAtLayoutMarks(run: string): string {
  const parts = runParts(run);
  if (!parts) return run;
  const pieces: Array<{ mark: boolean; xml: string }> = [];
  let rest = parts.body;
  while (rest.length) {
    const mark = LAYOUT_MARK.exec(rest);
    const text = mark ? null : TEXT_PART.exec(rest);
    const hit = mark ?? text;
    if (!hit) return run;
    const last = pieces[pieces.length - 1];
    if (last && last.mark === !!mark && !!mark) last.xml += hit[0];
    else pieces.push({ mark: !!mark, xml: hit[0] });
    rest = rest.slice(hit[0].length);
  }
  if (pieces.length < 2) return run;
  return pieces.map((p) => `${parts.open}${parts.rPr}${p.xml}</w:r>`).join("");
}

/** A run that holds one text and nothing else: its formatting and its text, or null. */
function textRun(run: string): { open: string; rPr: string; text: string } | null {
  const parts = runParts(run);
  const t = parts ? /^<w:t(?:\s[^>]*)?>((?:(?!<\/w:t>)[\s\S])*)<\/w:t>$/.exec(parts.body) : null;
  return parts && t ? { open: parts.open, rPr: parts.rPr, text: t[1] } : null;
}

/**
 * Join neighbouring text runs of one paragraph. `all` false: only runs of the same formatting, so a
 * paragraph reads as the template wrote it; `all` true: every neighbour, the first one's formatting
 * kept (a blank Word split across runs of different formatting).
 */
function joinRuns(para: string, all: boolean): string {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const runs = para.match(RUN);
  if (!runs || runs.length < 2) return para;
  // pieces[0] is before the first run, pieces[i + 1] between run i and the next (after the last).
  const pieces = para.split(RUN);
  const out: string[] = [pieces[0]];
  let held: { open: string; rPr: string; text: string; raw: string; joined: boolean } | null = null;
  let pending = "";
  const flush = () => {
    if (held) out.push(held.joined ? `${held.open}${held.rPr}<w:t xml:space="preserve">${held.text}</w:t></w:r>` : held.raw);
    held = null;
  };
  runs.forEach((run, i) => {
    const t = textRun(run);
    if (held && t && (all || t.rPr === held.rPr)) {
      held.text += t.text;
      held.joined = true;
      pending = "";
    } else {
      flush();
      out.push(pending);
      pending = "";
      if (t) held = { ...t, raw: run, joined: false };
      else out.push(run);
    }
    // Anything but white space between two runs (a hyperlink's edge, a field) ends the join.
    const between = pieces[i + 1] ?? "";
    if (between.trim() || i === runs.length - 1) { flush(); out.push(between); }
    else if (held) pending = between;
    else out.push(between);
  });
  flush();
  return out.join("");
}

/** A paragraph made ready: its noise out, its runs split at their tabs, its text runs joined. */
function joinParagraph(para: string, all: boolean): string {
  return joinRuns(para.replace(NOISE, "").replace(RUN, splitAtLayoutMarks), all);
}

/** Every <w:t>'s text in a paragraph, read as text. */
// parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
const textsOf = (para: string): string[] => Array.from(para.matchAll(/<w:t(?:\s[^>]*)?>((?:(?!<\/w:t>)[\s\S])*)<\/w:t>/g)).map((m) => xmlToText(m[1]));
/** A token the paragraph's text holds, but no single text of it does: split across runs. */
const splitToken = (para: string, tokens: string[]): boolean => {
  const texts = textsOf(para);
  const whole = texts.join("");
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  return tokens.some((t) => whole.includes(t) && !texts.some((x) => x.includes(t)));
};

/** One text of a paragraph (a <w:t>), or a tab or a break, where it reads in the paragraph's text. */
type TextPart = { at: number; open: string; innerAt: number; raw: string; units: Array<{ raw: string; ch: string }>; from: number };
const ENTITY: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
const unitsOf = (raw: string): Array<{ raw: string; ch: string }> =>
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  (raw.match(/&(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);|[\s\S]/g) ?? []).map((u) => {
    if (u.length === 1) return { raw: u, ch: u };
    const n = /^&#x([0-9a-fA-F]+);$/.exec(u)?.[1];
    const d = /^&#(\d+);$/.exec(u)?.[1];
    return { raw: u, ch: ENTITY[u] ?? (n ? String.fromCodePoint(parseInt(n, 16)) : d ? String.fromCodePoint(Number(d)) : u) };
  });

/**
 * A PARAGRAPH AS IT READS, WITH WHERE EACH LETTER SITS IN THE FILE. Its texts in order, a tab as "\t" and a
 * break as "\n" between them (so nothing is ever found across a tab), the tab STOPS of its properties left
 * out. Parse-only. Pure.
 */
function readParagraph(para: string): { text: string; parts: TextPart[] } {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const stops: Array<[number, number]> = Array.from(para.matchAll(/<w:tabs>[\s\S]*?<\/w:tabs>/g)).map((m) => [m.index!, m.index! + m[0].length]);
  const parts: TextPart[] = [];
  let text = "";
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  for (const m of Array.from(para.matchAll(/(<w:t(?:\s[^>]*)?>)((?:(?!<\/w:t>)[\s\S])*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g))) {
    if (stops.some(([a, b]) => m.index! >= a && m.index! < b)) continue;
    if (m[3]) { text += m[3] === "tab" ? "\t" : "\n"; continue; }
    const units = unitsOf(m[2]);
    parts.push({ at: m.index!, open: m[1], innerAt: m.index! + m[1].length, raw: m[2], units, from: text.length });
    text += units.map((u) => u.ch).join("");
  }
  return { text, parts };
}

/**
 * THE LETTERS FROM `start` TO `end` OF A PARAGRAPH'S TEXT BECOME `value`, AND NOTHING ELSE MOVES (the
 * realtor, 10-09: "it changed the formatting of the info that was filled"). The value goes into the one
 * text that holds most of those letters (the first, on a tie), so it reads in that run's own formatting;
 * every other text they reached keeps what it holds outside them, in its own run and its own formatting.
 * No run is joined, moved or restyled. Pure.
 */
export function putInRange(para: string, start: number, end: number, value: string): string {
  const { parts } = readParagraph(para);
  const reach = parts.map((p) => {
    // Each unit's place in the paragraph's text, so a cut never lands inside an entity.
    let at = p.from;
    const inside = p.units.map((u) => { const here = at >= start && at < end; at += u.ch.length; return here; });
    return { p, inside, n: inside.filter(Boolean).length };
  }).filter((r) => r.n > 0);
  if (!reach.length) return para;
  const most = reach.reduce((best, r) => (r.n > best.n ? r : best), reach[0]);
  let out = para;
  for (const r of [...reach].reverse()) {
    const first = r.inside.indexOf(true), last = r.inside.lastIndexOf(true);
    const raw = `${r.p.units.slice(0, first).map((u) => u.raw).join("")}${r === most ? escapeXml(value) : ""}${r.p.units.slice(last + 1).map((u) => u.raw).join("")}`;
    out = `${out.slice(0, r.p.at)}<w:t xml:space="preserve">${raw}${out.slice(r.p.innerAt + r.p.raw.length)}`;
  }
  return out;
}

/**
 * A BLANK WORD SPLIT ACROSS RUNS OF DIFFERENT FORMATTING IS MADE ONE TEXT, IN THE BLANK'S OWN FORMATTING
 * (the realtor, 10-09). Only the blank's letters are brought together, into the run that holds most of them;
 * the label before it, the words after it and every other run of the paragraph stay as the form wrote them.
 * Before, every run of that stretch of the line was joined into the FIRST run's formatting: on his lease form
 * "(" stood bold and "Base Rent)" regular, so the rent and the operating expenses printed bold where every
 * other value is regular. Each place a blank is split, once. Pure.
 */
function joinSplitBlanks(para: string, tokens: string[]): string {
  let out = para;
  for (const token of tokens) {
    if (!token) continue;
    for (let from = 0, guard = 0; guard < 200; guard++) {
      const { text, parts } = readParagraph(out);
      const at = text.indexOf(token, from);
      if (at < 0) break;
      from = at + token.length;
      const whole = parts.some((p) => at >= p.from && at + token.length <= p.from + p.units.reduce((n, u) => n + u.ch.length, 0));
      if (!whole) out = putInRange(out, at, at + token.length, token);
    }
  }
  return out;
}

export function mergeRuns(xml: string, tokens?: string[]): string {
  /**
   * ONLY A PARAGRAPH THAT NEEDS IT IS TOUCHED (a tester's run, 10-07: the acceptance and
   * signature lines of the drafted letter came out misaligned). Every paragraph of the file used to be
   * rebuilt: its runs joined whatever their formatting (an underlined blank and the plain label beside
   * it became one run), and a run's tabs moved behind the next run's text. With `tokens` (the blanks
   * being filled), a paragraph is changed only when one of them is split across its runs, and then its
   * runs of the same formatting are joined first. A blank still split then (its runs differ in formatting)
   * has its own letters alone brought together, in the blank's formatting (joinSplitBlanks); every run is
   * joined only if that did not bring it together. A clause marker ("[[clause:...]]") is a token too. Every
   * other paragraph is left byte for byte.
   */
  return xml.replace(PARAGRAPH, (para) => {
    if (tokens) {
      const wanted = [...tokens, "[[", "]]"];
      if (!splitToken(para, wanted)) return para;
      const same = joinParagraph(para, false);
      if (!splitToken(same, wanted)) return same;
      const own = joinSplitBlanks(same, wanted);
      return splitToken(own, wanted) ? joinParagraph(para, true) : own;
    }
    return joinParagraph(para, true);
  });
}

export type Placeholder = {
  token: string;
  label: string;
  count: number;
  /**
   * The first word to the RIGHT of the token on its line, if any.
   *
   * His term row reads "Term:\t() Years". The stored value is "5 years", so filling it
   * naively produces "5 years Years". Knowing what the template already prints lets the
   * value drop a unit it would otherwise repeat.
   */
  trailingWord: string;
  /** The word printed immediately before the blank ("upon"), so a value need not repeat it. */
  leadingWord?: string;
  /**
   * WHAT STANDS STRAIGHT AGAINST THE BLANK ON ITS LEFT WHEN IT IS A SIGN, AS WRITTEN ("$" in "$(Base Rate)"), and
   * THE WORDS STRAIGHT AFTER THE BLANK UP TO THE END OF THEIR PHRASE ("per month" in "(Base Rate) per month.").
   * A rent line came out "$$1.20 per SF per month gross per month" (the test lane's run, 10-10): the one word kept
   * each side saw neither the sign nor the second word. Parse-only: where they stand, never what they mean.
   */
  leadingMark?: string;
  trailingWords?: string;
  /**
   * The text to the LEFT of the token on its own line, with any trailing colon removed.
   *
   * This carries more meaning than the token usually does, and on a real template it is
   * often the only thing that does. His option period row reads
   *
   *     Option Period:\t(Example: 3 year, 5 year etc.)
   *
   * where the token says nothing about options and the row label says everything. A
   * mapper reading only the token gets that one wrong, every time.
   */
  rowLabel: string;
};

/**
 * THE BLANKS CLAUDE NAMED, as the template writes each ("(Base Rent)", "()", "Dear ---"), found in
 * its text: how often each stands and the words around its first place, for the line it sits on.
 * No pattern decides what a blank is (the audit, 10-05): Claude reads the template and names them.
 * A token not in the text is not a blank of it. Pure.
 */
/**
 * Claude's names for blanks, as the template writes each: a key that is a blank's label ("Tenant")
 * is that blank in its own brackets or marks ("(Tenant)", "*Tenant*", "#Tenant") when the text has
 * it, else the key as given. A format of how blanks are written, never a reading of words. Pure.
 */
export function blankTokensOf(text: string, keys: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const named = new Set(keys.map((k) => String(k ?? "").trim()));
  // A line of the form that is the key alone ("Date" at the head of his letter) is that line's blank,
  // and a marked form Claude named as well ("(Date)" on Delivery) is that other blank: "Date" was read
  // as "(Date)", and the letter's date went onto the delivery line. Parse-only: whole lines compared.
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const wholeLines = new Set((text ?? "").split("\n").map((l) => l.trim().replace(/:$/, "")));
  for (const raw of keys) {
    const k = String(raw ?? "").trim();
    if (!k) continue;
    const marked = wholeLines.has(k) ? undefined
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      : [`(${k})`, `*${k}*`, `#${k}`, `$${k}`].find((t) => !named.has(t) && (text ?? "").includes(t));
    const asGiven = marked ?? k;
    const inBrackets = bracketedBlank(asGiven);
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    out.set(raw, (text ?? "").includes(inBrackets) ? inBrackets : asGiven);
  }
  return out;
}

/**
 * A named blank that carries the form's own words beside its brackets ("() Years") is the bracketed
 * part alone ("()"). Named whole, the fill replaced the form's "Years" with the value, so "Term: () Years"
 * printed "7" and no unit (the test lane 10-05, his own LOI form). Narrowed, "Years" stays printed and is
 * read as the word after the blank, so a value that repeats it is caught (doubled). One bracketed part,
 * else the name as given. Parse-only: the format a blank is written in, never a reading of its words. Pure.
 */
export function bracketedBlank(token: string): string {
  const t = String(token ?? "").trim();
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const groups = t.match(/\([^()]*\)/g);
  return groups && groups.length === 1 && groups[0] !== t ? groups[0] : t;
}

/** What makes a run of characters more than a sign: a letter, a digit, an opening bracket or quote, a colon. */
// parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
const NOT_A_SIGN = new RegExp("[\\p{L}\\p{N}(\\[{\"'“‘:]", "u");

/** The sign that stands straight against a blank on its left, and the words after it up to the end of their phrase. Parse-only. Pure. */
export function aroundBlank(before: string, after: string): { leadingMark?: string; trailingWords?: string } {
  // Straight against it: no space between. Only a sign (no letter, no digit, no bracket or quote that opens the blank).
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const run = before.match(/(\S+)$/)?.[1] ?? "";
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const mark = run && !NOT_A_SIGN.test(run) ? run : "";
  // Up to the first stop of the sentence, eight words at most. A comma is no stop (the test lane's Flow 5, 10-14: "per
  // square foot per month, NNN" was read as "per square foot per month", so a value ending "NNN" was not seen to say it twice).
  const phrase = after.split(/[.;:()\[\]]/)[0].trim().split(/\s+/).filter(Boolean).slice(0, 8).join(" ");
  return { ...(mark ? { leadingMark: mark } : {}), ...(phrase ? { trailingWords: phrase } : {}) };
}

/**
 * A PRINTED BLANK RUN (the owner's FIX3, 10-31, F1 and its class: "blank detection recognizes every common style: runs of underscores,
 * [ ] brackets, < > and { } placeholders, empty table cells, \"________ (name)\""). How the form writes a blank, never a word of it:
 *   - three or more underscores ("________");
 *   - square brackets holding only spaces or underscores ("[ ]", "[                    ]");
 *   - parentheses holding only spaces or underscores, three or more ("(   )");
 *   - a name in angle brackets or braces, single or double ("<date>", "<<city>>", "{tenant}", "{{rent}}");
 *   - an empty table cell after a label cell, which formBytes writes as a run of underscores before any read.
 * Parse-only.
 */
// parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
const PRINTED_BLANK = /<<[^<>\n]{1,60}>>|<[^<>\s][^<>\n]{0,59}>|\{\{[^{}\n]{1,60}\}\}|\{[^{}\n]{1,60}\}|\[[ _\u00a0]+\]|\([ _\u00a0]{3,}\)|_{3,}/g;

/** What an empty value cell is written as before a form is read (formBytes): a line to fill in by hand, as an unfilled blank prints. */
export const EMPTY_CELL_LINE = "____________";

/**
 * THE FORM AS ITS BLANKS ARE READ AND FILLED (the class of FIX3 item 3): an empty table cell that follows a cell with text in its row (a
 * value cell beside its label) holds EMPTY_CELL_LINE, so it is a printed blank like any other, found and filled by its place. The upload's
 * read and every fill take the form through here, so both see the same blanks. A cell with text, a row's first cell, or a row with no
 * text before the cell is left as it is. Every other byte is the form's own. Pure.
 */
export function formBytes(buffer: Buffer): Buffer {
  const zip = new PizZip(buffer);
  const part = zip.file(DOC_PART);
  if (!part) return buffer;
  const xml = part.asText();
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const cellText = (cell: string) => Array.from(cell.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g) as Iterable<RegExpMatchArray>).map((m) => m[1]).join("").trim();
  let changed = false;
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const out = xml.replace(/<w:tr\b[\s\S]*?<\/w:tr>/g, (row) => {
    let seenText = false;
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    return row.replace(/<w:tc\b[\s\S]*?<\/w:tc>/g, (cell) => {
      if (cellText(cell)) { seenText = true; return cell; }
      // parse-only: DOCX XML structure (a cell holding a table of its own is no value cell)
      if (!seenText || cell.includes("<w:tbl")) return cell;
      changed = true;
      const run = `<w:r><w:t xml:space="preserve">${EMPTY_CELL_LINE}</w:t></w:r>`;
      // Into its first paragraph, after the paragraph's own properties; a paragraph written closed (<w:p/>) is opened for it.
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      if (/<w:p\b[^>]*\/>/.test(cell) && !/<w:p\b[^>]*[^/]>/.test(cell)) return cell.replace(/<w:p\b([^>]*)\/>/, `<w:p$1>${run}</w:p>`);
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      return cell.replace(/<\/w:p>/, `${run}</w:p>`);
    });
  });
  if (!changed) return buffer;
  zip.file(DOC_PART, out);
  return zip.generate({ type: "nodebuffer" }) as Buffer;
}

/** Where a token stands in the form's whole text, its lines joined by "\n" (a token of two lines stands across them). Pure. */
export function placesInText(text: string, token: string): number[] {
  return placesIn(text ?? "", token);
}

/**
 * EVERY PRINTED BLANK OF A FORM, EACH ONE PLACE (F1, the owner's FIX3 10-31: his Proposal to Lease prints each blank as "[" + twenty
 * spaces + "]", sixteen times, and the upload kept none). Each run is a blank of its own: its part is the run as printed, and its token
 * is words of the form that stand once in the whole text and hold it, the first of:
 *   - the words before it on its line, from the blank before it or the line's start ("Date: [   ]", "on behalf of [   ]", ", [   ]");
 *   - the run and the words after it on its line, to the next blank or the line's end ("[   ] square feet");
 *   - the line before it and its own line up to it ("Tenant\n[   ]"): a blank alone in a table cell under its label.
 * Its row label is the words before it on its line, else the line above it. A run no such words make one place is still listed,
 * with its own line's words, so it is said and never left out. Pure.
 */
export function printedBlanks(text: string): Array<{ token: string; part: string; rowLabel: string }> {
  const lines = (text ?? "").split("\n");
  const once = (t: string) => placesInText(text, t).length === 1;
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const hasWords = (t: string) => NOT_A_SIGN.test(t.replace(PRINTED_BLANK, ""));
  const out: Array<{ token: string; part: string; rowLabel: string }> = [];
  lines.forEach((line, n) => {
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const runs = Array.from(line.matchAll(PRINTED_BLANK) as Iterable<RegExpMatchArray>).map((m) => ({ at: m.index!, run: m[0] }));
    // The line above, the nearest one with text on it.
    const above = lines.slice(0, n).reverse().find((l) => l.trim()) ?? "";
    runs.forEach((r, k) => {
      const from = k ? runs[k - 1].at + runs[k - 1].run.length : 0;
      const to = k + 1 < runs.length ? runs[k + 1].at : line.length;
      const before = line.slice(from, r.at), after = line.slice(r.at + r.run.length, to);
      const candidates = [
        ...(before.trim() ? [`${before.trimStart()}${r.run}`] : []),
        ...(after.trim() ? [`${r.run}${after.trimEnd()}`] : []),
        ...(above ? [`${above}\n${line.slice(0, r.at + r.run.length)}`] : []),
      ];
      const token = candidates.find((c) => once(c) && !out.some((o) => o.token === c)) ?? candidates[0] ?? r.run;
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      const onLine = line.slice(0, r.at).trim().replace(/[:\-\u2013\u2014\s]+$/, "").trim();
      // A caption printed after it in parentheses ("________ (name)") is its label when no words stand before it on its line.
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      const caption = after.trim().match(/^\(([^()]+)\)/)?.[1]?.trim() ?? "";
      out.push({ token, part: r.run, rowLabel: (hasWords(onLine) ? onLine : caption || above.trim()).slice(-80) });
    });
  });
  return out;
}

export function blanksIn(text: string, tokens: string[], parts?: Record<string, string | undefined>): Placeholder[] {
  const lines = (text ?? "").split("\n");
  const out: Placeholder[] = [];
  for (const token of Array.from(new Set(tokens.map((t) => String(t ?? "").trim()).filter(Boolean)))) {
    let count = 0;
    let first: { line: string; at: number } | null = null;
    // A TOKEN OF TWO LINES (printedBlanks: the line above and its own line up to the blank) stands across them: counted in the whole
    // text, and read on its last line, where its blank is.
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const lead = token.includes("\n") ? token.slice(0, token.lastIndexOf("\n") + 1) : "";
    if (lead) {
      const at = placesInText(text, token);
      count = at.length;
      if (at.length) {
        const start = at[0] + lead.length;
        const lineStart = (text ?? "").lastIndexOf("\n", start - 1) + 1;
        const lineEnd = (text ?? "").indexOf("\n", start);
        first = { line: (text ?? "").slice(lineStart, lineEnd < 0 ? undefined : lineEnd), at: start - lineStart };
      }
    } else {
      for (const line of lines) {
        for (let i = line.indexOf(token); i >= 0; i = line.indexOf(token, i + token.length)) {
          count++;
          first ??= { line, at: i };
        }
      }
    }
    if (!first) continue;
    // A blank named with the words of its line (BlankNaming.part): the words around it are read around the
    // part the value replaces, and it is called by that part.
    const part = parts?.[token];
    const partAt = part ? token.slice(lead.length).indexOf(part) : -1;
    const blank = part && partAt >= 0 ? part : token.slice(lead.length);
    const at = first.at + Math.max(0, partAt);
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const before = first.line.slice(0, at).trim().replace(/[:\-–—\s]+$/, "").trim();
    const after = first.line.slice(at + blank.length).trim();
    out.push({
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      token, label: blank.replace(/^[(*#$]+|[)*:]+$/g, "").trim() || "blank", count,
      rowLabel: before.slice(-80),
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      trailingWord: after.match(/^([A-Za-z]+)/)?.[1] ?? "",
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      leadingWord: before.match(/([A-Za-z]+)$/)?.[1] ?? "",
      ...aroundBlank(first.line.slice(0, at), after),
    });
  }
  return out;
}

/**
 * A token that is a bare word ("Date") or a bare label ("Use:") is filled only where a
 * paragraph is exactly that text; a global replace would rewrite "Dated:" and "(Date)".
 */
const BARE_WORD = /^[A-Za-z][A-Za-z ]*:?$/;
/** A name that is ordinary words and nothing else ("Client", "Date", "Use:"): no bracket, mark or symbol in it. Parse-only. */
// parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
export const isBareWord = (token: string): boolean => BARE_WORD.test(token);

/**
 * Replace every paragraph whose whole text is `token` with `value`, keeping the
 * paragraph's own formatting. A bare word ("Date") becomes the value. A bare LABEL
 * ("Use:") keeps the label and takes the value after a tab, which is how every other row
 * on the letter is laid out.
 */
/** A line that is the bare word alone, with or without the colon of a label. Parse-only. */
const aloneOnLine = (token: string): RegExp =>
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  new RegExp(`^${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${token.endsWith(":") ? "" : ":?"}$`);

/** Whether a line of the form's text is this bare word alone (the only place a bare word is ever filled). Pure. */
export function standsAlone(text: string, token: string): boolean {
  const want = aloneOnLine(token);
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  return (text ?? "").split("\n").some((l) => want.test(l.trim()));
}

/**
 * WHAT STILL STANDS ON THE PAGE (the test lane, 10-09: a redraft said "Filled all 5 fields" while two lines still
 * read "#days"). The page's own text is read after filling: each line that still holds one of the form's marks,
 * outside the words of a blank that is named with its line and was left as it is (`within`). Counted from the
 * page, never from what was named. Pure.
 */
export function standingMarks(pageText: string, marks: string[], within: string[]): Array<{ mark: string; line: string }> {
  const out: Array<{ mark: string; line: string }> = [];
  // A named blank left as it is keeps its mark inside its own words: that place is that blank's, not a stray mark. Each is found in the
  // page as written, never in text an earlier one already covered: two blanks that share a word ("Landlord: ____ of" and "of ____.",
  // the real run's T9, 10-30) both hold their places. Found in the whole page, so a blank named by the line above it and its own line
  // (printedBlanks, "Tenant\n[   ]") holds its place too.
  const page = pageText ?? "";
  const held = new Array<boolean>(page.length).fill(false);
  for (const w of within) for (let at = w ? page.indexOf(w) : -1; at >= 0; at = page.indexOf(w, at + 1)) held.fill(true, at, at + w.length);
  let from = 0;
  for (const raw of page.split("\n")) {
    const line = raw.split("").map((ch, i) => (held[from + i] ? "\u0000" : ch)).join("");
    for (const mark of marks) for (const at of placesIn(line, mark)) out.push({ mark, line: lineAround(raw, at, mark.length) });
    from += raw.length + 1;
  }
  return out;
}

/**
 * A LINE THAT STILL SHOWS A MARK, SHORT ENOUGH TO BE A LABEL (Bug 487: in his list and in the boxes that fill a
 * letter, such a line was shown whole, up to a hundred and twenty letters). The mark with the three words before
 * it and the three after, as the line writes them, and "…" where words were left off. The whole line still goes
 * to Claude, who names the blank by it (generate.ts namingSays). The line as it is when the mark is not in it.
 * Parse-only: words counted, none read. Pure.
 */
export function aroundMark(line: string, mark: string): string {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const text = String(line ?? "").replace(/\s+/g, " ").trim();
  const at = mark ? text.indexOf(mark) : -1;
  if (at < 0) return text;
  const before = text.slice(0, at).trim().split(" ").filter(Boolean);
  const after = text.slice(at + mark.length).trim().split(" ").filter(Boolean);
  const kept = [...before.slice(-3), mark, ...after.slice(0, 3)].join(" ");
  return `${before.length > 3 ? "… " : ""}${kept}${after.length > 3 ? " …" : ""}`;
}

export function fillWholeParagraphs(xml: string, token: string, value: string): string {
  const want = aloneOnLine(token);
  return xml.replace(PARAGRAPH, (para) => {
    const text = xmlToText(para).trim();
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    if (!want.test(text)) return para;
    // A row the form writes as a LABEL ("Use:") keeps its label however the blank was named ("Use"
    // or "Use:"): named without the colon, the value took the label's place and the row lost "Use:".
    // Parse-only: the colon is the format of a label.
    const labelled = text.endsWith(":");
    if (!labelled) return replaceParagraphText(para, value);
    // THE ROW KEEPS ITS LAYOUT (a tester's run, 10-07). The label's own run stays exactly as the
    // template wrote it (bold, its font), and so do the tabs after it: they carry the row to its tab
    // stop, and taking them out moved the value off the column every other row lines up on. The
    // value goes after them, in the formatting of the last run of the row (the blank's own); a row
    // with no tab after its label takes one, as every other row of the form is laid out.
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const runs = para.match(RUN) ?? [];
    const lastRun = runs[runs.length - 1] ?? "";
    const rPr = runParts(lastRun)?.rPr ?? "";
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const endsOnTab = xmlToText(para).replace(/\n+$/, "").endsWith("\t");
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    return para.replace(/<\/w:p>$/, `<w:r>${rPr}${endsOnTab ? "" : "<w:tab/>"}<w:t xml:space="preserve">${escapeXml(value)}</w:t></w:r></w:p>`);
  });
}

/**
 * A LINE PRINTED FIRST ON THE PAGE, IN BOLD ("Internal draft"): a letter's draft label, typed on the call (the realtor's
 * #3750, 10-15: a label passed as a line of the letter had no blank to go in). Said once, above the form's own first
 * line; nothing of the form is changed. Pure.
 */
export function withTopLine(buffer: Buffer, text: string): Buffer {
  const t = String(text ?? "").trim();
  if (!t) return buffer;
  const zip = new PizZip(buffer);
  const xml = zip.file(DOC_PART)?.asText();
  if (!xml) return buffer;
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const at = xml.search(/<w:body[^>]*>/);
  if (at < 0) return buffer;
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const open = xml.slice(at).match(/<w:body[^>]*>/)![0];
  const line = `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(t)}</w:t></w:r></w:p>`;
  zip.file(DOC_PART, xml.slice(0, at + open.length) + line + xml.slice(at + open.length));
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}

/**
 * THE ONE WORD READER (G3.14b, 10-17): a Word file's text, read from its own markup, in one of two typed modes.
 *   form    every run of the body as the file holds it, paragraph by paragraph: what the forms, templates, letters and
 *           redlines find their blanks and their places in (fillDocx writes into the same markup).
 *   stored  the document's final text, as an upload keeps it: what a tracked change struck (w:del, w:moveFrom) is left
 *           out and what it added is in; one paragraph after another with a blank line between. Its tracked changes
 *           are kept after it, under their own heading, by the upload (documents.ts extractWordText, redline.ts).
 * There is no other reader of a Word file's words. Pure.
 */
export type WordTextMode = "form" | "stored";
export function wordText(buffer: Buffer, mode: WordTextMode): string {
  const zip = new PizZip(buffer);
  const xml = zip.file(DOC_PART)?.asText() ?? "";
  if (mode === "form") return xmlToText(xml);
  const final = xml
    // parse-only: DOCX XML structure (an empty change mark carries no words)
    .replace(/<w:(del|moveFrom)\b[^>]*\/>/g, "")
    // parse-only: DOCX XML structure (what a tracked change struck)
    .replace(/<w:(del|moveFrom)\b[^>]*>[\s\S]*?<\/w:\1>/g, "");
  return xmlToText(final).split("\n").map((l) => l.trimEnd()).join("\n\n")
    // parse-only: collapses blank lines
    .replace(/\n{3,}/g, "\n\n").trim();
}

/** Plain text of a .docx, for finding placeholders and for reading one back: the one reader, in its form mode. */
export function textOf(buffer: Buffer): string {
  return wordText(buffer, "form");
}

/** The header and footer parts of a Word file, by their names in it. */
const LETTERHEAD_PART = /^word\/(header|footer)\d*\.xml$/;

/**
 * WRITTEN AS A BLANK: the token carries one of the marks this file already knows a blank by (blankTokensOf: in
 * brackets, between stars, behind a # or a $). In a form's header or footer only such a blank is ever filled
 * (the desk, 10-10, narrowing Bug 513's rule): plain words named as a blank there, a firm's name, an address, a
 * person, are his letterhead and are never written into. How a blank is written, never a reading of its words. Pure.
 */
export function writtenAsBlank(token: string): boolean {
  const t = String(token ?? "").trim();
  if (t.length < 2) return false;
  return (t.startsWith("(") && t.endsWith(")")) || (t.length > 2 && t.startsWith("*") && t.endsWith("*")) || t.startsWith("#") || t.startsWith("$");
}

/** A blank written as a blank, wherever it stands in a line: the four marks of writtenAsBlank. Parse-only. */
const WRITTEN_AS_BLANK = /\([^()\n]*\)|\*[^*\n]+\*|[#$][A-Za-z][A-Za-z0-9]*/g;

/**
 * THE BLANKS WRITTEN AS BLANKS IN A LINE, OUTSIDE SOME WORDS OF IT (the tester's #3645, 10-14: "Client appoints Bayline
 * Commercial as its exclusive broker to find (Property Type) space in (Area)." kept its lead-in words as a blank, and
 * the line's own blanks were never named back). Each mark once, in the line's order; the marks inside `outside` are
 * not counted. How a blank is written, never a reading of its words. Parse-only.
 */
export function marksInLine(line: string, outside = ""): string[] {
  const bare = outside ? String(line ?? "").split(outside).join(" ") : String(line ?? "");
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  return Array.from(new Set(bare.match(WRITTEN_AS_BLANK) ?? []));
}

/**
 * THE TEXT A FORM'S BLANKS ARE LOOKED FOR IN: its body, then the blanks written as blanks in its header and footer,
 * one a line. A blank that stands only in a header or footer ("Re: (Property Address)" on every page) is a blank of
 * the form: found when the form is read, counted like any other, and looked for again on the filled file. The
 * OTHER words of a header or footer are not here at all, so a firm's name or an address typed in a letterhead is
 * never found as a blank of the form (Bug 513, as it was). `textOf` stays the body alone, for every other reader. Pure.
 */
export function formTextOf(buffer: Buffer): string {
  const body = textOf(buffer);
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const marked = letterheadText(buffer).split("\n").flatMap((line) => line.match(WRITTEN_AS_BLANK) ?? []);
  return marked.length ? `${body}\n${marked.join("\n")}` : body;
}

/**
 * THE FORM'S LETTERHEAD AS TEXT: what its header and footer parts hold (Bug 513: a form sent with another firm's
 * letterhead; asked twice to put his own name and firm in place of the names typed in it, the reply said twice
 * that it had, and the whole letterhead was still on the letter). A draft writes into these parts only where a
 * blank written as a blank stands (writtenAsBlank, fillDocx); every other word here stays on every letter. One
 * line a paragraph; "" with none. Pure.
 */
export function letterheadText(buffer: Buffer): string {
  const zip = new PizZip(buffer);
  return zip.file(LETTERHEAD_PART)
    .map((f) => xmlToText(f.asText())).join("\n")
    .split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
}

/** Whether the form's header or footer holds a picture (a logo): by the Word file's own drawing marks, never a word. Pure. */
export function letterheadHasPicture(buffer: Buffer): boolean {
  // parse-only: DOCX XML structure (a drawing or picture element in a header or footer part)
  return new PizZip(buffer).file(LETTERHEAD_PART).some((f) => /<w:drawing[\s>]|<w:pict[\s>]/.test(f.asText()));
}

/** Which part of the letterhead holds a text: "header" or "footer" (by the part's own name in the file), or null. Pure. */
export function letterheadPartOf(buffer: Buffer, text: string): "header" | "footer" | null {
  const zip = new PizZip(buffer);
  for (const f of zip.file(LETTERHEAD_PART)) {
    // parse-only: DOCX XML structure (the part's name says header or footer)
    if (xmlToText(f.asText()).indexOf(text) >= 0) return f.name.indexOf("footer") >= 0 ? "footer" : "header";
  }
  return null;
}

export function xmlToText(xml: string): string {
  return xml
    // A paragraph's tab STOPS (<w:tabs><w:tab w:pos=.../></w:tabs>) are where tabs land, not tabs:
    // read as text they put five tabs before every row of his form ("\t\t\t\t\tUse:\t").
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/<w:tabs>[\s\S]*?<\/w:tabs>/g, "")
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/<w:p\b[^>]*\/>/g, "\n")
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/<\/w:p>/g, "\n")
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/<w:br\b[^>]*\/>/g, "\n")
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/<[^>]+>/g, "")
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    .replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

export type FillResult = {
  buffer: Buffer;
  /** Which tokens were replaced, and which were left because nothing was supplied. */
  filled: string[];
  unfilled: string[];
  /** Optional blocks taken out because no rule put them in. */
  removedClauses: string[];
  /** Whether the line asked for (addAfter) was written. */
  added?: boolean;
  /** Blanks given a value that the form's own naming kept out of the file, each with why (only with `naming`). */
  notTaken?: NotTaken[];
};

/**
 * HOW CLAUDE NAMED A BLANK, beyond its text (the realtor's purchase form, 10-09). `part`: the blank's text is
 * words of its own line, and only this part of them is replaced by the value ("On behalf of Client" with part
 * "Client"). `everyPlace`: Claude said every place this text stands is the same thing, so each takes the value.
 */
export type BlankNaming = { part?: string; everyPlace?: boolean;
  /** Its field is filled from his typed records (mapping.ts fromRecords): its header and footer places are filled too unless everyPlace is false. */
  ofRecord?: boolean };
/**
 * Why a value did not go in: `inside` an ordinary word that no line is alone; `places` the text stands in more
 * than one place and was not said to be the same thing in each; `part` the part is not once in its words;
 * `absent` the form does not hold it. `lines` are the form's own lines it stands on, for Claude to name it by.
 */
export type NotTaken = { token: string; why: "inside" | "places" | "part" | "absent"; lines: string[];
  /** Of ordinary words inside a line: the blanks written as blanks on the lines it stands on (marksInLine), the line's real blanks. */
  marks?: string[] };

/**
 * Every place a text stands in another, one after the other. A BLANK'S LINE OF MARKS IS WHOLE (the desk 11-03, the letter demo's top
 * "Date: ____________" left blank: its twelve marks also stood inside the signature lines' "Date: ______________", so it stood in three
 * places and was never filled): a place whose underscores run on past the text, before or after it, is part of a longer blank, not
 * this one. The form's marks only, never its words.
 */
function placesIn(text: string, token: string): number[] {
  const out: number[] = [];
  // parse-only: a form blank's underscore marks, template structure, never its words
  const runsOn = (i: number) => (token.endsWith("_") && text[i + token.length] === "_") || (token.startsWith("_") && text[i - 1] === "_");
  if (token) for (let i = text.indexOf(token); i >= 0; i = text.indexOf(token, i + 1)) if (!runsOn(i)) { out.push(i); i += token.length - 1; }
  return out;
}
/** The words of a line around one place, for Claude to read: at most sixty letters each side. */
function lineAround(text: string, at: number, length: number): string {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  return `${at > 60 ? "…" : ""}${text.slice(Math.max(0, at - 60), at + length + 60)}${at + length + 60 < text.length ? "…" : ""}`.replace(/\s+/g, " ").trim();
}

/**
 * EVERY PLACE THE FORM LEAVES FOR A VALUE IS NAMED (L109, the owner's go 10-23: on the realtor's LOI the "Use:" line stood empty on
 * page 1 while the use went under Additional terms, the Commissions line's "– of –" for his own brokerage stayed as dashes, and the
 * "Date" in the page-2 header was never filled; none of the three was among the blanks named, so no check said them). The places a
 * form leaves for a value that no named blank covers, found by how the form writes them, never by reading its words:
 *   - a label of one to three words alone on its line, with nothing after it ("Use:"), and a word alone on its line that the header or footer prints
 *     again ("Date");
 *   - a run of dashes standing as its own word ("---"), or single dashes (not an em dash) standing as words twice or more in one line ("– of –");
 *   - in the header or footer, the text of a blank named on a field that also stands there as a whole word ("Date"), when Claude
 *     has not said whether that place is the same thing (everyPlace true: filled there too; false: the letterhead stays as written).
 * A named blank's own text (any field, optional too) covers its places. Read from a filled file, what is returned still stands on
 * the page. One place for the form check (formCheck.ts namesOnForm) and for every letter (generate.ts generateLetter): each is
 * said to Claude to name, and counted as still blank. Lines of underscores are hand-filled lines and are not among them. Pure.
 */
export function placesToName(buffer: Buffer, named: ReadonlyArray<{ token: string; field?: string | null; everyPlace?: boolean }>, optional: string,
  /** The values written from his records (the owner 10-24: his name, written in the signature and the header, read back as a place to fill). */
  written: readonly string[] = []): Array<{ mark: string; line: string; where?: "letterhead" }> {
  const tokens = [...named.map((p) => p.token), ...written].filter(Boolean).sort((a, b) => b.length - a.length);
  const masked = (line: string) => tokens.reduce((t, w) => t.split(w).join("\u0000".repeat(w.length)), line);
  const out: Array<{ mark: string; line: string; where?: "letterhead" }> = [];
  const letterhead = letterheadText(buffer).split("\n");
  for (const raw of textOf(buffer).split("\n")) {
    const line = masked(raw).trim();
    if (!line) continue;
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    if (BARE_WORD.test(line) && line.endsWith(":") && line.split(" ").length <= 3) { out.push({ mark: line, line }); continue; }
    // A word alone on its line that the header or footer prints again ("Date" heading the letter and on every later page). ONE word only
    // (L173, the owner's LOI retest 10-26: his own form's name line under his signature, which his footer prints too, was
    // offered as a place, placed on his firm, and printed as his Settings name; "text printed in the form stays as written unless it is a
    // blank"). Several words standing alone are the form's own text; Claude may still place one when he asks for it to change.
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    if (BARE_WORD.test(line) && !line.includes(" ") && letterhead.some((l) => wholeWordAt(l, line).length)) { if (!out.some((o) => o.mark === line)) out.push({ mark: line, line }); continue; }
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const dashes = line.split(/[\s\u0000]+/).filter((w) => /^[-\u2013\u2014]+$/.test(w));
    // A single dash counts as a mark when another stands in its line ("– of –"); an em dash only as a run (prose sets one alone).
    const single = dashes.filter((d) => d.length === 1 && d !== "\u2014");
    const marks = [...dashes.filter((d) => d.length >= 2), ...(single.length >= 2 ? single : [])];
    if (marks.length) out.push({ mark: marks[0], line: lineAround(raw, Math.max(0, raw.indexOf(marks[0])), marks[0].length) });
  }
  for (const p of named) {
    // A field of his records ("$", mapping.ts fromRecords) is filled in the header and footer too (fillDocx): no place left to name.
    if (!p.field || p.field === optional || p.everyPlace !== undefined || (p.field.startsWith("$") && !(p as { part?: string }).part) || writtenAsBlank(p.token)) continue;
    const at = letterhead.find((l) => wholeWordAt(l, p.token).length);
    // parse-only: whitespace of a letterhead line, said to Claude as written
    if (at) out.push({ mark: p.token, line: at.replace(/\s+/g, " ").trim(), where: "letterhead" });
  }
  return out;
}

/** Where a text stands in a line as whole words (no letter or digit against it on either side). Parse-only: positions, nothing read. */
export function wholeWordAt(text: string, token: string): number[] {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const wordChar = (c: string | undefined) => !!c && /[A-Za-z0-9]/.test(c);
  return placesIn(text, token).filter((at) => !wordChar(text[at - 1]) && !wordChar(text[at + token.length]));
}

/** A text replaced where it stands as whole words in the text runs of a part's XML (the runs joined first, mergeRuns). Pure. */
function replaceWholeWords(xml: string, token: string, value: string): string {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  return xml.replace(/(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g, (_m, open: string, text: string, close: string) => {
    const at = wholeWordAt(text, escapeXml(token));
    if (!at.length) return `${open}${text}${close}`;
    let t = text;
    for (const i of at.reverse()) t = `${t.slice(0, i)}${escapeXml(value)}${t.slice(i + escapeXml(token).length)}`;
    return `${open}${t}${close}`;
  });
}

/**
 * Replace placeholders with values and return a new .docx.
 *
 * A token with no value is LEFT IN PLACE, deliberately. Silently blanking it produces a
 * an offer letter with an empty rent line that looks finished and is not, and the whole
 * point of this document is that the realtor reads it before it reaches a client. An
 * obvious "(Base Rent)" still sitting on the page is the correct failure mode.
 */
export function fillDocx(
  buffer: Buffer,
  values: Record<string, string>,
  includeClauses?: string[],
  /** Every blank of the template Claude named; the ones that took no value are said as standing. */
  blanks?: string[],
  /** A line added on his yes after the paragraph holding blank `after`, laid out as that paragraph (addLineAfter). */
  addAfter?: { after: string; label: string; text: string },
  /**
   * How Claude named each blank (BlankNaming). GIVEN, A TEXT STANDING IN MORE THAN ONE PLACE IS NEVER FILLED BY ITS
   * BARE TEXT (the realtor's purchase form, 10-09: "#days" stood on the inspection, the exclusivity and one more
   * line, was placed on the inspection days, and every one of them took that figure): it is filled where Claude
   * named it with the words of its own line (`part`), or said every place is the same thing (`everyPlace`).
   */
  naming?: Record<string, BlankNaming | undefined>,
): FillResult {
  const zip = new PizZip(buffer);
  const original = zip.file(DOC_PART)?.asText();
  if (!original) throw new Error("That file does not look like a Word document.");

  // Only the paragraphs whose blanks Word split across runs are joined (mergeRuns): the rest of
  // the file, its signature block among it, is left exactly as the template laid it out.
  // A blank named with the words of its line is written where it stands (putInRange): its line is never joined.
  // A TEXT CLAUDE SAID IS THE BLANK WHOLE AND THE SAME THING IN EVERY PLACE (`part` all of its words, with
  // `everyPlace`) is replaced wherever it stands (Bug 513: a firm's name typed in the form's signature and again
  // under it was replaced once, and with the rule that came after, a name of several words standing in two
  // places could not be named at all: by its line it stood in two places, and bare it was asked to be named by
  // its line). Claude's two statements together are what is asked for; it is written like any marked blank.
  // A NAME FROM HIS RECORDS IS THE SAME NAME IN EVERY PLACE (the owner 10-24: his LOI's printed name stood on its "delivered to" line
  // after the signature took his own): a blank of more than one word on a field of his records, named with no part, is written
  // wherever it stands, unless Claude said everyPlace false. A single word ("Date") is not: a form prints it as a label too.
  // parse-only: how many words the blank is, never what they say
  const recordName = (t: string): boolean => !!naming?.[t]?.ofRecord && naming[t]!.everyPlace !== false && !naming[t]!.part && t.trim().includes(" ");
  const everywhere = (t: string): boolean => (!!naming?.[t]?.everyPlace && naming[t]!.part === t) || recordName(t);
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  let xml = mergeRuns(original, Object.keys(values).filter((t) => everywhere(t) || (!BARE_WORD.test(t) && !naming?.[t]?.part)));
  let added = false;
  if (addAfter) {
    const next = addLineAfter(xml, addAfter.after, addAfter.label, addAfter.text);
    added = next !== xml;
    xml = next;
  }

  // Blocks first, then blanks. Filling a blank inside a clause that is about to be
  // removed is wasted work, and worse, it would report that blank as filled.
  let removedClauses: string[] = [];
  if (includeClauses) {
    const applied = applyClauseBlocks(xml, includeClauses);
    xml = applied.xml;
    removedClauses = applied.removed;
  }
  const filled: string[] = [];
  const notTaken: NotTaken[] = [];
  /** Decided here, from the form as it stands before any value goes in: not for the loop below. */
  const decided = new Set<string>();
  if (naming) {
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const paras = Array.from(xml.matchAll(PARAGRAPH)).map((m) => ({ at: m.index!, xml: m[0], text: readParagraph(m[0]).text }));
    // A TOKEN OF TWO OR MORE LINES (printedBlanks: "Tenant\n[   ]", the line above and its own line up to the blank) stands where its first
    // line ends a paragraph, any whole lines between are paragraphs, and its last line starts the next paragraph with text: its place
    // is in that last paragraph, `at` counted from where the token starts, so the part's offset in the token lands on the paragraph.
    const textParas = paras.map((p, i) => ({ p, i })).filter((x) => x.p.text.trim());
    const standsAcross = (token: string) => {
      const ls = token.split("\n");
      const out: Array<{ i: number; at: number; line: string }> = [];
      for (let k = ls.length - 1; k < textParas.length; k++) {
        const run = textParas.slice(k - ls.length + 1, k + 1);
        const ok = run.every((x, j) => (j === 0 ? x.p.text.endsWith(ls[0]) : j === ls.length - 1 ? x.p.text.startsWith(ls[j]) : x.p.text === ls[j]));
        if (ok) out.push({ i: run[run.length - 1].i, at: -(token.length - ls[ls.length - 1].length), line: lineAround(run[run.length - 1].p.text, 0, ls[ls.length - 1].length) });
      }
      return out;
    };
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const stands = (token: string) => token.includes("\n") ? standsAcross(token)
      : paras.flatMap((p, i) => placesIn(p.text, token).map((at) => ({ i, at, line: lineAround(p.text, at, token.length) })));
    const puts: Array<{ i: number; start: number; end: number; value: string; token: string }> = [];
    // EVERY NAMED BLANK IS JUDGED, WITH A VALUE OR NOT (the test lane, 10-09): how a blank is named is wrong or right
    // whatever is on file for it, so Claude is told before he is asked for a value that could not go in anyway.
    for (const token of Array.from(new Set([...Object.keys(naming).filter((t) => naming[t]), ...Object.keys(values)]))) {
      const v = (values[token] ?? "").trim();
      const how = naming[token] ?? {};
      const places = stands(token);
      const lines = Array.from(new Set(places.map((x) => x.line))).slice(0, 6);
      const not = (why: NotTaken["why"]) => { decided.add(token); notTaken.push({ token, why, lines }); };
      if (everywhere(token)) { if (!places.length) not("absent"); continue; }
      if (how.part) {
        // Its words in one place, and the part once in them: anything else is not a place Claude named.
        const inWords = placesIn(token, how.part);
        if (!places.length) not("absent");
        else if (places.length > 1) not("places");
        else if (inWords.length !== 1 || places[0].at + inWords[0] < 0) not("part");
        else { decided.add(token); if (v) puts.push({ i: places[0].i, start: places[0].at + inWords[0], end: places[0].at + inWords[0] + how.part.length, value: v, token }); }
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      } else if (BARE_WORD.test(token)) {
        // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
        const alone = paras.filter((p) => aloneOnLine(token).test(p.text.trim())).length;
        if (!alone && places.length) {
          not("inside");
          const marks = Array.from(new Set(places.flatMap((x) => marksInLine(paras[x.i].text, token))));
          if (marks.length) notTaken[notTaken.length - 1].marks = marks;
        } else if (!alone) not("absent");
        else if (alone > 1 && !how.everyPlace) not("places");
      } else if (places.length > 1 && !how.everyPlace) not("places");
    }
    // Written from the end of the file back, and from the end of a line back, so no place moves before it is written.
    puts.sort((a, b) => b.i - a.i || b.start - a.start);
    let lastStart = Infinity, lastPara = -1;
    for (const put of puts) {
      const p = paras[put.i];
      if (put.i === lastPara && put.end > lastStart) { notTaken.push({ token: put.token, why: "part", lines: [] }); continue; }
      const next = putInRange(p.xml, put.start, put.end, put.value);
      xml = `${xml.slice(0, p.at)}${next}${xml.slice(p.at + p.xml.length)}`;
      p.xml = next;
      lastPara = put.i; lastStart = put.start;
      filled.push(put.token);
    }
  }

  for (const [token, value] of Object.entries(values)) {
    const v = (value ?? "").trim();
    if (!v || decided.has(token)) continue;
    const before = xml;
    // THE BLANK AS THE FILE HOLDS IT (the bridge, 10-08: a form whose blanks read "<date>", "<rate>" came out
    // with every blank standing, and he was told it was drafted: the file's XML holds "&lt;date&gt;", and the
    // blank was looked for as it reads). Looked for as the XML writes it, then as it reads.
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const held = xmlForms(token).find((t) => xml.includes(t));
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    xml = BARE_WORD.test(token) && !everywhere(token) ? fillWholeParagraphs(xml, token, v) : held ? xml.split(held).join(escapeXml(v)) : xml;
    if (xml !== before) filled.push(token);
  }

  // A BLANK IN THE FORM'S HEADER OR FOOTER IS FILLED LIKE ONE IN THE BODY, ON EVERY PAGE IT SHOWS (the desk, 10-10,
  // from a look at three filled forms: a footer still read "(Property Address)" and he was told nothing was
  // blank). Only a blank written as a blank (writtenAsBlank): plain words there are his letterhead and stay byte
  // for byte, as Bug 513 left them. One named by the words of a body line, or refused in the body for standing in
  // several places, is not written here either. A part nothing was written into is not touched.
  const refused = new Set(notTaken.filter((n) => n.why !== "absent").map((n) => n.token));
  // A TEXT CLAUDE SAID IS THE SAME THING IN EVERY PLACE, NAMED WITH NO PART (L109: "Date" heading his letter and again in its page-2
  // header), is written in the header and footer too, where it stands as whole words: Claude's typed everyPlace, never its words.
  // A blank on a field of his records is the same value in each place (mapping.ts fromRecords, the owner 10-24): filled there unless
  // Claude said everyPlace false.
  const sameEverywhere = (t: string): boolean => !!naming?.[t] && !naming[t]!.part && (naming[t]!.everyPlace === true || (naming[t]!.ofRecord === true && naming[t]!.everyPlace !== false));
  const forLetterhead = Object.entries(values).filter(([t, v]) => (v ?? "").trim() && (writtenAsBlank(t) || sameEverywhere(t)) && !refused.has(t) && (!naming?.[t]?.part || everywhere(t)));
  if (forLetterhead.length) {
    for (const part of zip.file(LETTERHEAD_PART)) {
      const before = part.asText();
      let px = mergeRuns(before, forLetterhead.map(([t]) => t));
      let wrote = false;
      for (const [t, v] of forLetterhead) {
        if (!writtenAsBlank(t)) {
          const next = replaceWholeWords(px, t, v.trim());
          if (next === px) continue;
          px = next;
          wrote = true;
          // parse-only: a list of form blank tokens
          if (!filled.includes(t)) filled.push(t);
          continue;
        }
        // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
        const held = xmlForms(t).find((f) => px.includes(f));
        if (!held) continue;
        px = px.split(held).join(escapeXml(v.trim()));
        wrote = true;
        // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
        if (!filled.includes(t)) filled.push(t);
      }
      if (wrote) zip.file(part.name, px);
    }
    // One the body does not hold, written here, is not absent from the form.
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    for (let i = notTaken.length - 1; i >= 0; i--) if (notTaken[i].why === "absent" && filled.includes(notTaken[i].token)) notTaken.splice(i, 1);
  }

  // The blanks named that took no value: still standing on the page.
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const unfilled = (blanks ?? Object.keys(values)).filter((t) => !filled.includes(t));

  zip.file(DOC_PART, xml);
  return {
    buffer: zip.generate({ type: "nodebuffer", compression: "DEFLATE" }),
    filled, unfilled, removedClauses, added,
    ...(naming ? { notTaken } : {}),
  };
}

/**
 * A LINE OF THE FORM'S OWN LAYOUT, ADDED AFTER A ROW (a tester's run, 10-07: terms the form has
 * no line for, added on his yes). The new paragraph copies the row's paragraph properties (its tab
 * stops, indent, spacing, numbering), its label takes the formatting of the row's first run and its
 * value the formatting of the run that holds the blank, behind one tab: "Label:<tab>value", as the
 * row itself is laid out. Placed after the last paragraph that holds `token`; nothing else in the file
 * changes. The file unchanged when no paragraph holds it.
 */
export function addLineAfter(xml: string, token: string, label: string, text: string): string {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const paras = Array.from(xml.matchAll(PARAGRAPH)).filter((m) => textsOf(m[0]).some((t) => t.includes(token)));
  const hit = paras[paras.length - 1];
  if (!hit || hit.index == null) return xml;
  const para = hit[0];
  const pPr = /^<w:p\b[^>]*>(<w:pPr>(?:(?!<\/w:pPr>)[\s\S])*<\/w:pPr>)?/.exec(para)?.[1] ?? "";
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const runs = para.match(RUN) ?? [];
  const firstRPr = runParts(runs.find((r) => textRun(r)) ?? "")?.rPr ?? "";
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const blankRPr = runParts(runs.find((r) => textsOf(r).some((t) => t.includes(token))) ?? "")?.rPr ?? "";
  const line = `<w:p>${pPr}<w:r>${firstRPr}<w:t xml:space="preserve">${escapeXml(label)} </w:t></w:r><w:r>${blankRPr}<w:tab/><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  const at = hit.index + para.length;
  return `${xml.slice(0, at)}${line}${xml.slice(at)}`;
}

// ── Optional blocks ─────────────────────────────────────────────────────────────

/**
 * How a trade marks an optional block in its own document.
 *
 * There is no way around requiring a marker: nothing in a Word file says "this paragraph
 * is the guarantor rider". The owner adds these once, the same way they add a blank to a
 * row that has none, and from then on the decision is automatic.
 *
 *   [[clause:guarantor_rider]]
 *   Guarantor. The obligations of Lessee hereunder shall be guaranteed by …
 *   [[/clause]]
 */
const CLAUSE_OPEN = /\[\[clause:([a-z0-9_-]+)\]\]/i;
const CLAUSE_CLOSE = /\[\[\/clause\]\]/i;

/** Which optional blocks a template declares, so the trade can see what it can control. */
export function findClauseBlocks(buffer: Buffer): string[] {
  const text = textOf(buffer);
  const out: string[] = [];
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const re = new RegExp(CLAUSE_OPEN.source, "gi");
  let m: RegExpExecArray | null;
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  while ((m = re.exec(text)) !== null) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** A paragraph with its text replaced, keeping the paragraph and first run's properties. */
function replaceParagraphText(para: string, text: string): string {
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const pPr = para.match(/<w:pPr\b[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const rPr = para.match(/<w:rPr\b[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const open = para.match(/^<w:p\b[^>]*>/)?.[0] ?? "<w:p>";
  return `${open}${pPr}<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

/**
 * Remove the blocks that were not chosen, and the markers themselves either way.
 *
 * Works at PARAGRAPH level, not on text: a clause is several paragraphs and deleting the
 * words while leaving the paragraphs would leave a run of blank lines where a rider used
 * to be, which looks like a document that went wrong rather than one that was tailored.
 *
 * An unclosed block drops everything after it, which would silently truncate somebody's
 * contract, so an unterminated marker is an error rather than a guess.
 */
export function applyClauseBlocks(xml: string, include: string[]): { xml: string; removed: string[] } {
  const chosen = new Set(include.map((c) => c.toLowerCase()));
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const paragraphs = xml.match(PARAGRAPH) ?? [];
  if (!paragraphs.length) return { xml, removed: [] };

  const removed: string[] = [];
  let out = xml;
  let inside: string | null = null;
  let keeping = true;

  // Markers are found anywhere in a paragraph, not only on a line of their own. A broker
  // writes "[[clause:option]]Tenant shall have one option to renew.[[/clause]]" on ONE
  // line as often as on three, and the old reading treated that line as a bare marker:
  // it deleted the clause text with the marker and then reported the block as unclosed.
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const MARKER = new RegExp(`${CLAUSE_OPEN.source}|${CLAUSE_CLOSE.source}`, "gi");
  // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
  const stripMarkers = (para: string) => para.replace(new RegExp(`${CLAUSE_OPEN.source}|${CLAUSE_CLOSE.source}`, "gi"), "");

  for (const para of paragraphs) {
    const plain = xmlToText(para);
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    const markers = Array.from(plain.matchAll(MARKER));
    if (!markers.length) {
      if (inside !== null && !keeping) out = out.replace(para, "");
      continue;
    }

    // Walk the markers in order, deciding for each stretch of text between them whether
    // it stays. The paragraph stays if any real text in it does.
    let cursor = 0;
    let keptText = "";
    const take = (upTo: number) => {
      const piece = plain.slice(cursor, upTo);
      if (inside === null || keeping) keptText += piece;
    };
    for (const m of markers) {
      take(m.index ?? 0);
      cursor = (m.index ?? 0) + m[0].length;
      // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
      const open = new RegExp(CLAUSE_OPEN.source, "i").exec(m[0]);
      if (open) {
        inside = open[1].toLowerCase();
        keeping = chosen.has(inside);
        // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
        if (!keeping && !removed.includes(inside)) removed.push(inside);
      } else {
        if (inside === null) throw new Error("This template closes an optional block that was never opened.");
        inside = null;
        keeping = true;
      }
    }
    take(plain.length);

    if (!keptText.trim()) {
      // Nothing but markers, or only text belonging to a block that is out.
      out = out.replace(para, "");
    // parse-only: DOCX XML structure, or how the form writes a blank Claude named (its marks, never its words)
    } else if (keptText.replace(/\s+/g, "") === plain.replace(MARKER, "").replace(/\s+/g, "")) {
      // Everything in the paragraph stays: take the markers out and keep its formatting.
      out = out.replace(para, stripMarkers(para));
    } else {
      // Part of the paragraph belongs to a block that is out. Rare enough that keeping the
      // run formatting is not worth a guess: the kept text goes into the first run.
      out = out.replace(para, replaceParagraphText(para, keptText));
    }
  }

  if (inside !== null) {
    throw new Error(`This template opens the optional block "${inside}" and never closes it.`);
  }
  return { xml: out, removed };
}
