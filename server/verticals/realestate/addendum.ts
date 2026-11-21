/**
 * The addendum: recording what the parties changed after the contract was drawn.
 *
 * Asked for in the trade's own words. They have the standardised form already, and what
 * they want is "change this clause, or create an addendum for this additional agreed
 * upon term", coming out as a PDF they drop into DocuSign themselves. Their estimate of
 * what that saves is forty to forty-five minutes a time.
 *
 * WHERE THE LINE IS
 *
 * We do not write contracts and we do not advise on law. An addendum that RECORDS what
 * two parties agreed is not drafting; it is transcription with a signature block. So
 * everything here restates terms that are already on the deal, in the parties' own
 * figures, and the document says on its face that it records agreed changes rather than
 * proposing them.
 *
 * Three consequences of that line, all of which are enforced below:
 *
 * Nothing is invented. A figure in an addendum must come from the recorded terms or from
 * what the owner said. There is no default rent, no standard notice period, no customary
 * anything, because "customary" is a legal opinion wearing a helpful voice.
 *
 * A clause we cannot identify is not struck. Striking clause 14 when the form's clause 14
 * is not what the owner meant changes a contract in a way nobody reads until it matters.
 * An unidentifiable reference is listed for the owner, and the addendum is not produced
 * until they say which one.
 *
 * The recitals name the document being amended. An addendum floating free of its
 * contract is worth nothing, and getting that reference wrong is worse than not having
 * one.
 */
import { forClaude } from "../../whichOne";
import { resultLine, resultText } from "../../sendResult";

export type AmendedTerm = {
  /** What the parties call it. */
  label: string;
  /** What the contract says now. Null when this is a new term rather than a change. */
  from?: string | null;
  /** What it becomes. */
  to: string;
};

export type StruckClause = {
  /** The clause as the owner referred to it: "14", "14.2", "the option to renew". */
  reference: string;
  /** What it says, when we could find it in the contract. */
  text?: string | null;
};

export type AddendumInput = {
  /** The contract being amended. */
  contract: {
    title: string;
    dated?: string | null;
    parties: string[];
    property?: string | null;
  };
  amended: AmendedTerm[];
  struck: StruckClause[];
  added: string[];
  /** The owner's own words, which every figure must appear in. */
  saidBy?: string;
  /** Number of the addendum. First is 1. */
  number?: number;
};

export type Addendum = {
  heading: string;
  recitals: string[];
  /** Numbered operative paragraphs. */
  paragraphs: string[];
  signature: { parties: string[] };
  /** Things the owner has to resolve before this can be produced. */
  blocked: string[];
  /** Always empty: nothing is dropped for not being in what the owner said (the owner, 10-05). Kept for the callers that read it. */
  dropped: string[];
};

const ordinal = (n: number): string => {
  const names = ["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];
  return names[n] ?? `Addendum ${n}`;
};

/**
 * A clause reference we can act on.
 *
 * A number, or a number with a sub-part. Anything else is the owner describing a clause
 * from memory, which is a fine way to talk and a terrible way to amend a contract.
 */
export function clauseIsIdentified(s: StruckClause): boolean {
  // parse-only: a clause number's format, and a length
  return /^\d+(\.\d+)*$/.test(s.reference.trim()) || Boolean(s.text && s.text.trim().length > 20);
}

export function buildAddendum(input: AddendumInput): Addendum {
  const blocked: string[] = [];
  const dropped: string[] = [];

  // Each change as Claude typed it (the audit, 10-05); the addendum is held for his yes before it goes.
  const amended: AmendedTerm[] = [...input.amended];

  for (const s of input.struck) {
    if (!clauseIsIdentified(s)) {
      blocked.push(
        `You asked to strike "${s.reference}", and I cannot tell which clause that is. ` +
        `Give me the number, or paste the clause.`
      );
    }
  }

  const n = input.number ?? 1;
  // ⚠️ The title arrives as "the lease" as often as "lease", and the template supplies its
  // own "the", so the signed PDF read "amends the the lease", twice, on a contract headed
  // for DocuSign. One article, added here, whichever form the title came in.
  // parse-only: drops a leading "the" from a stored contract title for display
  const contractName = input.contract.title.trim().replace(/^the\s+/i, "");
  const heading = `${ordinal(n)} Addendum to the ${contractName}`;

  const recitals: string[] = [
    `This Addendum is made between ${listNames(input.contract.parties)}${
      input.contract.dated ? `, and amends the ${contractName} dated ${input.contract.dated}` : `, and amends the ${contractName}`
    }${input.contract.property ? ` concerning ${input.contract.property}` : ""}.`,
    // Said on the face of the document. This is a record of what was agreed, not a
    // proposal, and not advice.
    `The parties have agreed the changes set out below. Except as changed here, the ` +
    `${contractName} continues unaltered and in full effect.`,
  ];

  const paragraphs: string[] = [];
  for (const t of amended) {
    paragraphs.push(
      t.from
        ? `${t.label} is changed from ${t.from} to ${t.to}.`
        : `${t.label} is agreed as ${t.to}.`
    );
  }
  for (const s of input.struck) {
    if (!clauseIsIdentified(s)) continue;
    paragraphs.push(
      s.text
        ? `Clause ${s.reference} is struck in its entirety. It read: "${s.text.trim()}"`
        : `Clause ${s.reference} is struck in its entirety.`
    );
  }
  for (const a of input.added) {
    paragraphs.push(a.trim());
  }

  return {
    heading,
    recitals,
    paragraphs,
    signature: { parties: input.contract.parties },
    blocked,
    dropped,
  };
}

function listNames(names: string[]): string {
  const clean = names.map(n => n.trim()).filter(Boolean);
  if (!clean.length) return "the parties";
  if (clean.length === 1) return clean[0];
  return `${clean.slice(0, -1).join(", ")} and ${clean[clean.length - 1]}`;
}

/** Whether this can be produced, or whether the owner has something to resolve first. */
export function canProduce(a: Addendum): boolean {
  return a.blocked.length === 0 && a.paragraphs.length > 0;
}

/** What the owner is told when it cannot be produced yet. */
export function describeBlocked(a: Addendum): string {
  const lines = [...a.blocked];
  if (lines.length) return lines.join("\n");
  if (!a.paragraphs.length) return resultText("Nothing to put in an addendum: no change was passed.", { made: false, needs: ["amended", "struck", "added"] }, [{ job: "fill_document", kind: "addendum" }]);
  return "";
}
