/**
 * Keeping one side's private numbers out of the other side's document.
 *
 * A brokerage holds material it is not free to repeat. a client's operating
 * statement, a a schedule with every customer's rate on it, the offer the other side made
 * last week. All of it is in the same Brain as the property photos and the marketing
 * copy, and the crew composes from what it finds. Nothing until now stopped a net
 * operating income figure, read out of a statement the owner uploaded in confidence,
 * from appearing in a flyer that goes to the open market.
 *
 * That failure is quiet, it is instant, and it is the kind a firm does not forgive. It
 * is also entirely mechanical to catch: the figure in the outward document is character
 * for character the figure in the confidential file.
 *
 * The hard part is not catching it. It is not crying wolf. A gate that flags a building
 * size because the size also appears in a lease gets switched off in a week, and then it
 * is not protecting anything. So this only reacts to figures distinctive enough that a
 * coincidence is implausible, it never blocks on its own judgement, and everything it
 * raises names the file it came from so the owner can clear it in one glance.
 */
import type { FileKind } from "./fileKind";

/**
 * THE KINDS THAT STAY IN HIS ACCOUNT UNLESS HE APPROVES THE SEND (the owner's decision, 10-04 night).
 * Inside his account every file is usable everywhere. Only these three are restricted outbound: never
 * in an external survey, a client page, a public marketing piece or a caller's answer without his
 * yes for that send. Every other file is his to use anywhere.
 */
export const CONFIDENTIAL_KINDS: FileKind[] = [
  "personal_financial_statement",
  "title_report",
  "disclosure",
];

export function isConfidentialKind(kind: FileKind): boolean {
  // parse-only: checks a typed file-kind enum
  return CONFIDENTIAL_KINDS.includes(kind);
}

export type ConfidentialSource = {
  /** What the owner calls the file, so a warning names something they recognise. */
  fileName: string;
  kind: FileKind;
  text: string;
  /** Claude has not named this file yet: what it is is not known, so it is treated as given in confidence. */
  unnamed?: boolean;
};

export type Leak = {
  /** The figure or name that appears in both places. */
  value: string;
  /** The file it also appears in. */
  fileName: string;
  /** Why this is worth the owner's attention, in their words. */
  said: string;
};

/**
 * A figure specific enough that finding it in two documents means something.
 *
 * Money with cents, or a number with a thousands separator, or four or more digits that
 * are not a plausible year. A bare "24" or "2024" is excluded on purpose: ceiling measurements,
 * unit counts and years collide constantly, and every one of those collisions would be a
 * false alarm on a document that is perfectly fine to send.
 */
const FIGURE = /\$\s?[\d,]+(?:\.\d{2})?|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d{4,}(?:\.\d+)?\b/g;

const YEAR = /^(19|20)\d{2}$/;

function distinctiveFigures(text: string): string[] {
  const out = new Set<string>();
  // owner-held: the confidential-figures guard (holds a document repeating a confidential file's figures); the owner decides
  for (const raw of (text ?? "").match(FIGURE) ?? []) {
    // owner-held: the confidential-figures guard (holds a document repeating a confidential file's figures); the owner decides
    const clean = raw.replace(/\s/g, "");
    // owner-held: the confidential-figures guard (holds a document repeating a confidential file's figures); the owner decides
    const bare = clean.replace(/[$,]/g, "");
    // A year on its own is not a secret. With a currency mark or a separator in front of
    // it, it is a sum of money and stays in.
    // owner-held: the confidential-figures guard (holds a document repeating a confidential file's figures); the owner decides
    if (YEAR.test(bare) && !/[$,]/.test(clean)) continue;
    // Round thousands are how people talk about size and asking price. "$1,200,000.00"
    // stays; "12,000" does not, because half the warehouses in the county are 12,000 feet.
    // owner-held: the confidential-figures guard (holds a document repeating a confidential file's figures); the owner decides
    if (!/[.$]/.test(clean) && Number(bare) % 1000 === 0) continue;
    out.add(clean);
  }
  return Array.from(out);
}

/**
 * Names that identify a party. Only matched when they appear in a confidential file, so
 * a tenant roster cannot be reconstructed from a marketing piece.
 */
function partyNames(names: string[] | undefined): string[] {
  return (names ?? [])
    .map(n => n.trim())
    .filter(n => n.length > 3);
}

/**
 * What in this outward-facing text also appears in something private.
 *
 * `outward` is what would be sent or published. Sources are the confidential files
 * behind the account. Nothing here decides anything: it reports, and the gate above it
 * decides what to do with the report.
 */
/**
 * Every figure a public source states, bare ("2.45", "15237"). A survey built from a market
 * export repeats the export's asking rates and sizes, and when the other side's letter on the
 * same building quoted the same asking rate, the survey was held as a leak (Bug 59, decided by
 * the owner 09-27): a figure the document's own export states is public, not a leak. A figure
 * found only in a confidential file still holds the document.
 */
function publicFigures(text: string): Set<string> {
  // A comma is a thousands separator only before exactly three digits: in "15237,2.45" it
  // separates two CSV cells.
  // owner-held: the confidential-figures guard (holds a document repeating a confidential file's figures); the owner decides
  return new Set((text.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:\.\d+)?/g) ?? []).map(f => asAmount(f.replace(/,/g, ""))));
}

/**
 * A figure as an amount, to the cent (Bug 114, the test lane 09-29). The export writes $1.90
 * as "1.9000000000000001" and $2.50 as "2.5"; compared as written, "1.90" never matched them,
 * so every survey carrying a rent that ends in a zero cent was held as a leak of its own
 * export's figure. Compared as numbers rounded to cents, the same amount is the same figure.
 */
export function asAmount(bare: string): string {
  const n = Number(bare);
  return Number.isFinite(n) ? (Math.round(n * 100) / 100).toFixed(2) : bare;
}

export function findLeaks(
  outward: string,
  sources: ConfidentialSource[],
  parties: string[] = [],
  publicText = ""
): Leak[] {
  const text = outward ?? "";
  if (!text.trim() || !sources.length) return [];

  const leaks: Leak[] = [];
  const seen = new Set<string>();
  // owner-held: the confidential-figures guard (holds a document repeating a confidential file's figures); the owner decides
  const inOutward = new Set(distinctiveFigures(text).map(f => asAmount(f.replace(/[$,]/g, ""))));
  const inPublic = publicText ? publicFigures(publicText) : new Set<string>();

  for (const src of sources) {
    if (!isConfidentialKind(src.kind) && !src.unnamed) continue;

    for (const fig of distinctiveFigures(src.text)) {
      // owner-held: the confidential-figures guard (holds a document repeating a confidential file's figures); the owner decides
      const bare = asAmount(fig.replace(/[$,]/g, ""));
      if (!inOutward.has(bare)) continue;
      if (inPublic.has(bare)) continue;
      const key = `${src.fileName}|${bare}`;
      if (seen.has(key)) continue;
      seen.add(key);
      leaks.push({
        value: fig,
        fileName: src.fileName,
        said: `${fig} also appears in ${src.fileName}, which stays in your account unless you approve this send.`,
      });
    }

    for (const name of partyNames(parties)) {
      // owner-held: the confidential guard's party-name check; the owner decides
      if (!text.includes(name) || !src.text.includes(name)) continue;
      // owner-held: the confidential guard's party-name check; the owner decides
      if (publicText && publicText.includes(name)) continue;
      const key = `${src.fileName}|${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      leaks.push({
        value: name,
        fileName: src.fileName,
        said: `${name} is named here and in ${src.fileName}. Naming a tenant is usually theirs to agree to.`,
      });
    }
  }
  return leaks;
}

export type ConfidentialityCheck = {
  leaks: Leak[];
  /** What the owner reads. Empty when there is nothing to say. */
  said: string;
  /** Whether this needs the owner before it goes out. Never a silent block. */
  needsOwner: boolean;
};

// ── What goes out: three kinds of his files, only with his yes for that send ─────────────────

/**
 * THE OWNER'S RULE (10-04): inside his account every file is usable everywhere. Three kinds go OUT
 * only with his yes for that send: a person's financial statement, a title report, a disclosure.
 * An outside client survey, a client page or a flyer that repeats an exact figure or line from one
 * is held, naming the file, until he says it may go. Nothing else is held for what a file is.
 */
export const OUTBOUND_HELD: FileKind[] = CONFIDENTIAL_KINDS;
const OUTBOUND_WORDS: Partial<Record<FileKind, string>> = {
  personal_financial_statement: "a personal financial statement", title_report: "a title report", disclosure: "a disclosure",
};

/** Whether this outward document repeats something from one of those files. Pure. */
export function checkOutbound(outward: string, sources: ConfidentialSource[], publicText = ""): ConfidentialityCheck {
  // A file Claude has not named yet (no turn has named it yet: one sent with a message before its turn named it, or one
  // added without a message whose import, fileImport.ts, has not named it yet) is
  // held as if it were one of those: what it is is not known, so it goes out only with his yes.
  // parse-only: checks a typed file-kind enum
  const held = sources.filter((s) => OUTBOUND_HELD.includes(s.kind) || s.unnamed).map((s) => ({ ...s, private: true }));
  const leaks = findLeaks(outward, held, [], publicText);
  if (!leaks.length) return { leaks: [], said: "", needsOwner: false };
  const files = Array.from(new Set(leaks.map((l) => l.fileName)));
  const kindOf = (f: string) => { const s = held.find((x) => x.fileName === f); return s?.unnamed ? "a file not named yet" : OUTBOUND_WORDS[s?.kind ?? "unknown"] ?? "one of those files"; };
  return {
    leaks,
    said: [
      `This repeats ${leaks.length === 1 ? "something" : `${leaks.length} things`} from ${files.map((f) => `${f} (${kindOf(f)})`).join(" and ")}, which ${files.length === 1 ? "goes" : "go"} out only with your yes for this send:`,
      ...leaks.map((l) => `  - ${l.said}`),
      // say-ok: a confidentiality hold
      `Read it, and say "release it" to let it go.`,
    ].filter(Boolean).join("\n"),
    needsOwner: true,
  };
}
