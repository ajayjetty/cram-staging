/**
 * One model layer (Improvement 23; ARCHITECTURE.md).
 *
 * A turn used to make 4 to 9 model calls: a small model rewrote the sentence, up to four
 * checking models and a picker read the answer, Sonnet rewrote a tool turn's answer, and a
 * small model looked for facts after the reply. With this on, the one Claude turn writes the
 * answer itself (after tools, in one more round) and ends it with a short note: which tools its
 * answer reports, what the owner asked for that no tool can do, and facts worth keeping. Code
 * checks the note against what actually ran; no second model gives an opinion (the owner's rule,
 * 2026-09-27: never add a model layer, a judge or a side-model to fix a failure).
 *
 * The only path for every account since Improvement 121: the switch (CHAT_ONE_LAYER), the old
 * path beside it, its judges and the step that rewrote tool output into a reply are gone.
 */
import { STEP_ACTION_NAMES } from "./stepActions";

/** A link line the tools wrote for the phone: "Open it: https://...". */
const LINK_LINE = /^[^\n:]{1,60}:\s*https?:\/\/\S+\s*$/;

/** Every link line in the tools' text, each address once, in order: kept under an answer for the phone. */
function linkLinesOf(texts: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of texts) {
    for (const raw of t.split("\n")) {
      const line = raw.trim();
      if (!LINK_LINE.test(line)) continue; // parse-only: our own link line format, URL syntax
      const url = line.slice(line.indexOf("http")).split("?")[0];
      if (seen.has(url)) continue;
      seen.add(url);
      out.push(line);
    }
  }
  return out;
}

/**
 * What Claude is told, fixed for every sentence (so it sits in the reused part). Both worked
 * examples carry every field: a field the model is only told about is a field it does not
 * produce (CLAUDE.md, prompting rule 1).
 */
/** About how many words fit in one answer (chatRouter.ts ANSWER_CAP, 6,000 tokens): said to Claude so it ends an answer itself, at a clean point. */
const ANSWER_ROOM_WORDS = 4000;
export const CONTINUE_SAY = "Continue the answer from where it stopped. Read the records again for what is left.";
const ANSWER_ROOM = `One answer has room for about ${ANSWER_ROOM_WORDS.toLocaleString("en-US")} words: put what he asked for first, and when it will not all fit, stop at a clean point (the end of a sentence, a row or a section, never inside one), say plainly what is still to come, and make your first next step {"action":"continue"}.`;

export const NOTE_RULES = [
  "HOW TO END EVERY ANSWER. Write your answer to the owner in plain words. Then, on its own last",
  "line, write a note in exactly this form and nothing after it:",
  `<note>{"line":{"kind":"question","text":""},"did":[],"failed":[],"cannot":null,"keep":[],"next":[],"shown":[]}</note>`,
  `- line: when your tools this turn read or worked on his records (no comparison, market read or sum), the card under the answer prints every fact once and this line follows your answer: one sentence, {"kind":"question"} when you need something from him, {"kind":"next_step"} for what you would do next; no list, no fact the card shows, and not asked or offered in your answer too. Your answer still states the answer to what he asked, including that a value is not on file.`,
  `- shown: the ids of the records your answer is about, from this turn's search results, in the order your answer speaks of them; each search's card shows exactly those, the rest one tap away. "all" when your answer is about every record a search listed (a list he asked for); [] when it is about none of them (a search read on the way): then no search card is shown.`,
  `- did: the tools whose work your answer reports, by name. Only tools that ran in this turn. [] when you only answered.`,
  `- failed: every failure your answer reports (something not done, not sent, not saved, refused, not kept), each {"tool":"<the tool of THIS turn whose result says it>","what":"<what did not happen, in a few words>"}. A failure is said only when a tool result of this turn says it: never one you expect, and never a number of tries the results do not show. [] when your answer reports none.`,
  `- cannot: what the owner asked for that none of your tools can do, in their words; null otherwise.`,
  `- keep: facts the owner stated in passing that are worth keeping, in words, each {"fact":"...","about":"<what it is about, in their words, or null>","aboutKind":"<contact|property|deal, or null>","aboutId":<that record's id from a tool's result, or null; never guessed>,"replaces":"<the earlier fact on file this corrects, copied from what they told you before, or null>","email":"<a person's own email in it, exactly as said, or null>","phone":"<their own number in it, or null>"}; with no id it is a note about the business; [] when none. A figure, date, size, rent or price is never kept here: it goes in its own field by the tool that keeps it, and when there is none your answer says plainly there is no place for it yet.`,
  `- ahead: when this turn started work that goes on after your answer (a file still being read, a search still running), what the owner will be able to do with what it brings once it lands, at most three short lines written to him about his own business and records, never about how the work is done, no figure he did not give; [] when nothing goes on after your answer.`,
  // THE BUTTON IS BUILT BY CODE (the owner 10-25): Claude names a typed action of the fixed list and the record; the words are the list's
  // with the record's name as stored (stepActions.ts). Claude writes no label, sentence or reason.
  `- next: the next moves you would make for what this turn worked on, never a want you only remember from another conversation or an earlier turn, at most three, best first, each {"action":"<one of: ${STEP_ACTION_NAMES.join(", ")}>","on":{"type":"<the record's kind: deal, contact, appointment, document, search, property, tenancy...>","id":<its number>}}. The button's words are made from the action and that record's name as stored, so name the record the step acts on ("on" is REQUIRED for every action but continue and add_contact, or it is not shown; for email, follow_up and confirm, "on" is the person it goes to, a contact). Write no label, sentence or reason; [] when there is no next move.`,
  // THE NEXT BUTTONS BELONG TO THE CHAT HE IS IN (the owner's own screen, 10-08 10:44 PM: under "Read these and tell me
  // what each one is" and under "What is due this week?" the buttons offered a default notice he had asked for in
  // another chat the day before; it reached this one through a kept note). The clause is in the line above.
  // HOW MUCH ROOM ONE ANSWER HAS (the owner's yes, 10-09 evening: answers in parts, not a higher limit; a user's
  // seven-part audit stopped inside row 3 of the five actions he asked for). One sentence. The Continue it asks for
  // is Claude's own next step, so no code of ours decides there is more.
  ANSWER_ROOM,
  "In your answer too, a record is named by its marker (the name rule), never by its #id.",
  "",
  `Example, after the letter was drafted: What term and free rent should go in the two blanks? <note>{"line":{"kind":"question","text":"What term and free rent should go in the two blanks?"},"did":["fill_letter"],"cannot":null,"keep":[],"next":[{"action":"email","on":{"type":"contact","id":212}}]}</note>`,
  `Example, after a read of his records: Want me to ask the owner for the rent roll first? <note>{"line":{"kind":"question","text":"Want me to ask the owner for the rent roll first?"},"did":["query_records"],"cannot":null,"keep":[],"next":[],"shown":"all"}</note>`,
  // A filled letter's email is a draft carrying the letter in record_links, then act send, which attaches its PDF (the owner's one-way
  // design 10-22, his B 10-24); email_document is not Claude's.
  `Example, a one-off job: The owner at Marrick Street was a help on this one. <note>{"did":[],"cannot":null,"keep":[],"next":[{"action":"email","on":{"type":"contact","id":318}}]}</note>`,
  `Example, nothing run, a fact said in passing: Got it, I will keep that in mind. <note>{"did":[],"cannot":null,"keep":[{"fact":"prefers a call after four","about":"the contact at 1400 Harrison","aboutKind":"contact","aboutId":212,"replaces":null}]}</note>`,
  `Example, a correction of a fact on file: Got it, days now, not nights. <note>{"did":[],"cannot":null,"keep":[{"fact":"the tenant in 4B works days now","about":"the tenant in 4B","aboutKind":null,"aboutId":null,"replaces":"the tenant in 4B works nights"}]}</note>`,
  `Example, something no tool does: I cannot book a moving truck for you. <note>{"did":[],"cannot":"book a moving truck","keep":[]}</note>`,
  `Example, after an email was drafted and its send held for the owner's yes: Say yes and the email to Dana goes. <note>{"line":{"kind":"question","text":"Say yes and the email to Dana goes."},"did":["draft"],"cannot":null,"keep":[]}</note>`,
].join("\n");

/** `replaces`: the earlier fact a correction replaces, in Claude's words; code archives it (keptFact). */
type AnswerNote = {
  did: string[];
  /** Each failure the answer reports, by the tool of this turn whose result says it (the owner, 10-23: a reply about a failure comes only from that turn's tool results). */
  failed: Array<{ tool: string; what: string }>;
  cannot: string | null; keep: Array<{ fact: string; about: string | null; aboutKind?: string | null; aboutId?: number | null; replaces: string | null; email?: string | null; phone?: string | null }>;
  /** A long conversation's running summary, asked for only past 20 messages (Improvement 31). */
  summary?: string | null;
  /** What the summary names, typed (item 2.8): his words for each, and its kind and #id when a tool returned one. */
  summaryMentions?: Array<{ said: string; kind: string | null; id: number | null }>;
  /** The business's whole pinned profile again, when this turn learned something lasting (Improvement 120). */
  profile?: string | null;
  /** The next steps Claude proposes, as written; code checks each before it is shown (Improvement 46, server/nextSteps.ts). */
  next?: unknown[];
  /**
   * The ids of the records the answer is about, in its order (queryTool.ts showAnswered): each search card shows those; [] none, so no
   * search card is shown (the owner 10-24: a question on one tour showed a card of 14 deals); "all" every match. Absent: as "all".
   */
  shown?: number[] | "all";
  /** THE ONE LINE OF A RECORD ANSWER (the owner's yes, 11-05): a question to him or the next step; the card holds the facts. */
  line?: { kind: "question" | "next_step"; text: string };
  /** What he can do with the work this turn started once it lands, in Claude's words (the right panel's WHILE YOU WAIT, server/workspace.ts). */
  ahead?: string[];
};

const textOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The answer without its note, and the note read (null when there is none or it does not parse). */
export function readNote(text: string): { answer: string; note: AnswerNote | null } {
  const at = text.lastIndexOf("<note>");
  if (at < 0) return { answer: text.trim(), note: null };
  const answer = text.slice(0, at).trim();
  const end = text.indexOf("</note>", at);
  const body = text.slice(at + "<note>".length, end < 0 ? undefined : end).trim();
  try {
    const o = JSON.parse(body) as { did?: unknown; failed?: unknown; cannot?: unknown; keep?: unknown; summary?: unknown; summaryMentions?: unknown; profile?: unknown; next?: unknown; shown?: unknown; ahead?: unknown; line?: unknown };
    return {
      answer,
      note: {
        did: Array.isArray(o.did) ? o.did.map(String).filter(Boolean) : [],
        failed: (Array.isArray(o.failed) ? o.failed : []).filter((f): f is { tool?: unknown; what?: unknown } => !!f && typeof f === "object")
          // rule4-ok: a presence test: any of these given; no value is filled
          .map((f) => ({ tool: String(f.tool ?? "").trim(), what: String(f.what ?? "").trim() })).filter((f) => f.tool || f.what),
        cannot: textOrNull(o.cannot),
        keep: (Array.isArray(o.keep) ? o.keep : [])
          .filter((k): k is { fact?: unknown; about?: unknown; aboutKind?: unknown; aboutId?: unknown; replaces?: unknown; email?: unknown; phone?: unknown } => !!k && typeof k === "object")
          .map((k) => ({ fact: String(k.fact ?? "").trim(), about: textOrNull(k.about), replaces: textOrNull(k.replaces), ...(textOrNull(k.aboutKind) ? { aboutKind: textOrNull(k.aboutKind) } : {}), ...(Number.isInteger(k.aboutId) ? { aboutId: k.aboutId as number } : {}), ...(textOrNull(k.email) ? { email: textOrNull(k.email) } : {}), ...(textOrNull(k.phone) ? { phone: textOrNull(k.phone) } : {}) }))
          .filter((k) => k.fact),
        summary: textOrNull(o.summary),
        ...(Array.isArray(o.summaryMentions) ? { summaryMentions: (o.summaryMentions as Array<Record<string, unknown>>).filter((m) => m && typeof m === "object" && textOrNull(m.said))
          .map((m) => ({ said: textOrNull(m.said)!, kind: textOrNull(m.kind), id: Number.isInteger(m.id) ? (m.id as number) : null })) } : {}),
        ...(textOrNull(o.profile) ? { profile: textOrNull(o.profile) } : {}),
        ...(Array.isArray(o.next) && o.next.length ? { next: o.next } : {}),
        ...(o.shown === "all" ? { shown: "all" as const } : Array.isArray(o.shown) ? { shown: o.shown.filter((x): x is number => Number.isInteger(x)) } : {}),
        ...((): { line?: { kind: "question" | "next_step"; text: string } } => {
          const l = o.line as { kind?: unknown; text?: unknown } | null | undefined;
          const text = l && typeof l === "object" ? textOrNull(l.text) : null;
          return text && (l!.kind === "question" || l!.kind === "next_step") ? { line: { kind: l!.kind, text } } : {};
        })(),
        ...(Array.isArray(o.ahead) && o.ahead.some((x) => textOrNull(x)) ? { ahead: o.ahead.map(textOrNull).filter((x): x is string => !!x) } : {}),
      },
    };
  } catch {
    return { answer, note: null };
  }
}

/** Word by word, `CHAT_STREAM`: on, off (the default), or account ids. */
export function streamOn(businessId: number): boolean {
  const v = (process.env.CHAT_STREAM ?? "").trim().toLowerCase();
  if (!v || v === "off" || v === "0") return false;
  if (v === "on" || v === "1") return true;
  return v.split(",").map((s) => Number(s.trim())).includes(businessId); // parse-only: env flag of account ids
}

type Step = { tool: string; text?: string; async?: boolean; held?: boolean; onCard?: boolean; read?: boolean; refused?: boolean };

/**
 * THE ANSWER THAT REACHES THE OWNER AFTER TOOLS RAN IS CLAUDE'S, ALWAYS (Improvement 34; the
 * owner's rule, audit category C, 10-06: code adds nothing to, replaces nothing in and cuts nothing
 * from Claude's reply).
 *
 * Claude's answer goes out as written. Beside it, as the product's own UI and never in place of it,
 * code carries only two things, both typed by a tool and never read from words:
 *   - a change waiting for his yes (`held`): the outbound protection, shown word for word so he
 *     sees exactly what his yes runs;
 *   - the tools' link lines, the phone's form of a card's Open and PDF buttons (the phone reads
 *     the reply's text only, cardText.ts).
 * A sent or deleted thing (band 3, run), a tool's marked line and a refusal are Claude's to say:
 * none is written under the answer (the mark that kept a line there is deleted). Work still running is said in
 * Claude's words only. An answer with no words is not swapped for the tools' text: the caller
 * says the answer was not written (`noAnswer`).
 *
 * `under` is what goes beside the answer; the caller cleans our own markers out of it, never out
 * of Claude's answer.
 */
/**
 * WHAT HE READS ABOVE A CARD. The model's answer, which has passed the reply check, with any list lines taken out because the card
 * prints them. The note's one line is added only when the answer does not already say it, and never after the check cut a sentence,
 * since the note was written before that cut. The line used to replace the answer, so "Wrenfield Coffee has no fax on file. Want me to
 * add it?" reached him as only the offer (the paid eval of 2026-11-22). Pure.
 */
export function wordsAboveCard(answer: string, line: string, sentencesCut: number): string {
  const isItem = (l: string) => /^\s*(?:[-*\u2022]|\d+[.)])\s/.test(l); // parse-only: a list line's own marker
  const lines = answer.split("\n");
  // A lead-in that ends in a colon ("Wrenfield Coffee needs:") with its list taken away says nothing: then the list is the answer.
  const leadIn = lines.some((l, i) => /:\s*$/.test(l) && lines.slice(i + 1).find((x) => x.trim()) !== undefined && isItem(lines.slice(i + 1).find((x) => x.trim())!)); // parse-only: a line's last character
  const prose = (leadIn ? lines : lines.filter((l) => !isItem(l))).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const next = sentencesCut ? "" : line.trim();
  if (!prose) return next;
  return next && !prose.includes(next) ? `${prose}\n\n${next}` : prose; // exact-value: the model's own line, already in its answer word for word
}

export function checkWorkedAnswer(input: {
  answer: string; steps: Step[];
}): { answer: string; under: string[]; noAnswer?: true } {
  // THE HELD CHANGE IS SAID ONCE (the desk on screen-pass #7 and the tester's #3586, 10-13: the answer explained it, then
  // its own paragraph repeated it word for word before "Go ahead?"). When the change is on this turn's card, the card
  // carries it as it was held (what his yes runs, on the web and the phone alike) and its words are not put under the
  // answer. A held change with no card (outside a turn) still is.
  const held = input.steps
    .filter((s) => !s.async && !s.refused && s.held && !s.onCard)
    .map((s) => (s.text ?? "").trim()).filter(Boolean);
  const shown = [input.answer, ...held].join("\n");
  // THE LINKS ARE THE WORK'S (Bug 353): when he asked for work, the links under the answer are
  // the work's, never a lookup's on the way. "Build a packet" made nothing and showed "Open
  // packet" from the document list it read. A turn of reads only keeps the link of a read that found ONE record, for the phone: a read
  // of many (a whole shelf) carries none, so no other client's papers sit under the answer (BUILD-1031 W3; a user's test 10-29
  // turn 15 showed another client's two letters under the survey).
  const worked = input.steps.filter((s) => !s.read);
  const linkTexts = worked.length
    ? worked.map((s) => (s.text ?? "").trim()).filter(Boolean)
    : input.steps.map((s) => (s.text ?? "").trim()).filter((t) => t && linkLinesOf([t]).length === 1);
  const links = linkLinesOf(linkTexts).filter((l) => !shown.includes(l.slice(l.indexOf("http")).split("?")[0])); // parse-only: URL already shown
  return {
    answer: input.answer,
    under: [...held.filter((e) => !input.answer.includes(e)), ...links], // parse-only: exact copy of our own held text already in the answer
    ...(input.answer.trim() ? {} : { noAnswer: true as const }),
  };
}

/**
 * A CORRECTION NAMES WHAT IT REPLACES ("Dana, no, Deena"). With one layer on, `remember` takes
 * `replaces`: the earlier fact this corrects, which Claude copies from the memory it was shown.
 * Code archives that note (server/memorySupersede.ts, namedNotes); no model judges it.
 */
export const REMEMBER_REPLACES_LINE =
  " `replaces` is the earlier fact on file this corrects, copied from what they told you "
  + "before (\"no, the tenant in 4B works days now\": replaces \"the tenant in 4B works nights\"); "
  + "null when nothing on file is being corrected.";



/**
 * A FAILURE IS SAID ONLY FROM THIS TURN'S TOOL RESULTS (the owner, 10-23: a reply said "I tried several times and those two changes
 * didn't stick" when no tool refused anything). Each failure the note declares must name a tool of this turn whose step did not do
 * its work, by the steps' typed marks: refused, marked as having left a part undone (notDone: a part not read, a fact not kept, a
 * refusal in its own answer, a throw; _core/notDone.ts, bug lane A3 10-28: all six asks-again of a user's 10-27 and 10-28 turns
 * were such parts, said truly), or neither a read, nor held, nor a write that landed. The declared failures that no such step
 * supports; [] when all are. By typed marks only: no word of the answer is read (rule 4). Pure.
 */
export function failuresNotInResults(note: Pick<AnswerNote, "failed"> | null, steps: Array<{ tool: string; refused?: boolean; read?: boolean; held?: boolean; wrote?: boolean; notDone?: boolean }>): Array<{ tool: string; what: string }> {
  if (!note?.failed?.length) return [];
  const failedTools = new Set(steps.filter((s) => s.refused || s.notDone || (!s.read && !s.held && s.wrote === false)).map((s) => s.tool));
  return note.failed.filter((f) => !failedTools.has(f.tool));
}
/** The round that asks for the answer again, from the tool results only (said to Claude, never to him). */
export const FAILURE_FROM_RESULTS = (unsupported: Array<{ tool: string; what: string }>) =>
  // rule4-ok: words said in a sentence when it is not on file; no value is kept
  `[For you, not the owner: your answer reports ${unsupported.map((f) => `"${f.what}" (${f.tool || "no tool named"})`).join("; ")}, and no tool result of this turn says so: those tools did their work or did not run. Write your answer again from this turn's tool results only: say a failure only where a result says it, never a number of tries the results do not show, and list in "failed" only those.]`;
