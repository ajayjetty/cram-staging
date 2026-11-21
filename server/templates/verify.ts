/**
 * The check the owner does before a document leaves the building.
 *
 * Filling a contract is not the hard part. Being able to hand it over is. A realtor who
 * cannot see where each figure came from has to read the whole thing against their notes
 * every time, and once they have done that twice they may as well have filled it in
 * themselves. So the document arrives with its working shown: every blank, what went into
 * it, and which sentence of the owner's it came from.
 *
 * The ordering is what makes it useful. Anything wrong or missing goes first, because a
 * list that opens with twelve correct fields trains the eye to skim, and the thirteenth
 * is the one that matters. A filled document with nothing flagged should be readable in
 * about ten seconds; one with a problem should be impossible to sign without seeing it.
 *
 * A value we cannot trace is treated as a problem, not a detail. There are only two ways
 * a figure gets into a contract: the owner said it, or it was already on the file. A
 * third source does not exist, and a value claiming one is the exact failure that makes
 * a firm stop trusting the tool.
 */

export type FilledField = {
  /** The placeholder token in the template, e.g. "(Base Rent)". */
  token: string;
  /** What the template calls it, taken from the row rather than the token. */
  label: string;
  /** What went in, or null when the blank was left standing. */
  value: string | null;
  /** Where it came from. */
  from: "said" | "file" | "unknown";
  /** The owner's words the value came from, when it came from them. */
  quote?: string;
  /** The record field behind the blank ("baseRate", "$recipientName"), so a blank can say how to fill it. */
  field?: string | null;
  /** A value was on file and how the blank is named kept it out of the file: Claude's to name again, not his to answer. */
  naming?: boolean;
};

export type CheckRow = {
  label: string;
  value: string | null;
  /** ok: traceable and filled. missing: still a blank. untraced: filled from nowhere. */
  state: "ok" | "missing" | "untraced";
  said: string;
  field?: string | null;
  /** Still blank only for how it is named (FilledField.naming): he is not asked for it. */
  naming?: boolean;
  /** A blank still standing: its token as the form writes it, so its own line can be found on the page. */
  token?: string;
};

export type Check = {
  rows: CheckRow[];
  /** How many rows need the owner before this goes anywhere. */
  problems: number;
  /** The one line at the top. */
  headline: string;
  /** True when the document can be handed over without a further look. */
  readyToSend: boolean;
};

export function checkFilled(fields: FilledField[]): Check {
  const rows: CheckRow[] = fields.map(f => {
    if (f.value == null || f.value.trim() === "") {
      return {
        label: f.label,
        field: f.field ?? null,
        value: null,
        state: "missing",
        // The template leaves the blank visible, so name what is still standing there.
        said: "Still blank. The template still shows the placeholder.",
        ...(f.naming ? { naming: true } : {}),
        token: f.token,
      };
    }
    // WHICH FIELD A BLANK IS STAYS ON ITS ROW WHEN IT IS FILLED (Bug 250). It was kept only on a
    // blank still standing, so the letter's reply could never find "the base rate that went on
    // the page" and never said it, nor who the letter speaks for and goes to.
    if (f.from === "unknown") {
      return {
        label: f.label,
        field: f.field ?? null,
        value: f.value,
        state: "untraced",
        said: "I cannot show where this came from. Check it before this goes out.",
      };
    }
    return {
      label: f.label,
      field: f.field ?? null,
      value: f.value,
      state: "ok",
      said: f.from === "said"
        ? f.quote
          ? `From what you said: "${f.quote}"`
          : "From what you said"
        : "Already on the file",
    };
  });

  const rank = { untraced: 0, missing: 1, ok: 2 } as const;
  rows.sort((a, b) => rank[a.state] - rank[b.state]);

  const problems = rows.filter(r => r.state !== "ok").length;
  return { rows, problems, headline: headlineFor(rows), readyToSend: problems === 0 };
}

/**
 * WHAT IS SAID WHEN EVERY BLANK FOUND ON A FORM IS FILLED: ONLY WHAT IS KNOWN (the desk, 10-10, from a look at three
 * filled forms: "Nothing is blank. It is ready to read and send." stood over a commission line of underscores nobody
 * had named). The app knows the blanks that were found when the form was read and no others; a blank written
 * another way was never found, so nothing here says the form has none, or that it is ready to send. Pure.
 */
export const READ_BEFORE_IT_GOES = "A blank written another way would not have been found, so read the draft before it goes.";
export function allFoundFilled(n: number, of = "this form"): string {
  return n > 0 ? `All ${n} blank${n === 1 ? "" : "s"} found on ${of} ${n === 1 ? "is" : "are"} filled.` : `Every blank found on ${of} is filled.`;
}

/** The same, for a card's chip: a draft, and how many found blanks are filled. Never that it is ready (the desk, 10-10). Pure. */
export function foundFilledChip(n: number): string {
  return n > 0 ? `Draft: ${n} found blank${n === 1 ? "" : "s"} filled` : "Draft: found blanks filled";
}

function headlineFor(rows: CheckRow[]): string {
  const untraced = rows.filter(r => r.state === "untraced").length;
  const missing = rows.filter(r => r.state === "missing").length;
  const ok = rows.filter(r => r.state === "ok").length;

  if (!rows.length) return "Nothing to fill in this document.";
  if (!untraced && !missing) {
    return `${allFoundFilled(ok).slice(0, -1)}, and I can show you where each one came from. ${READ_BEFORE_IT_GOES}`;
  }

  const parts: string[] = [];
  // The untraceable one is named first and never merged into a total, because "2 need
  // your attention" reads as two of the same thing when they are not.
  if (untraced) parts.push(`${untraced} I cannot account for`);
  if (missing) parts.push(`${missing} still blank`);
  return `Filled ${ok} field${ok === 1 ? "" : "s"}. ${capitalise(parts.join(", "))}. Not ready to send.`;
}

const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
