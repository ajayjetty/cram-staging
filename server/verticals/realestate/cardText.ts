/**
 * A result card is an extra, never the answer. This is how the answer stays in the TEXT.
 *
 * WHY THIS FILE EXISTS
 *
 * The rich result cards (shared/cards.ts) are drawn by the WEB client. The phone app reads
 * a reply's text and nothing else, "cards" appears nowhere in its API layer, so the day
 * cards landed, every handler that had been saying
 *
 *     Open it: http://…/d/<slug>
 *
 * was shortened to a sentence, on the reasoning that "the card carries the links". On the
 * owner's phone that is a dead end: "**Availability survey ready**, the top 2." and no way
 * to reach the document that was just built. It is the same break that was fixed the day
 * before by putting the link in the text, undone by a change that only ever ran on a
 * desktop.
 *
 * So the link lines are no longer written by hand at each call site, they are DERIVED from
 * the card that is being handed over. A card cannot carry a button whose address the text
 * omits, because the same object produces both. Shortening the prose can no longer drop a
 * link; there is no prose holding the links.
 *
 * What the call site still owns is the words: what happened and the facts worth saying out
 * loud. The card stays exactly as it was for the web, this is additive.
 */
import { ENV } from "../../_core/env";
import { addTurnCard } from "../../_core/turnPayload";
import type { TurnCard } from "../../../shared/cards";

/** The link shape the card kinds share (diff and shortlist both carry one). */
export type CardLink = {
  label: string;
  /** A document address. Absolute, or rooted at our own host. */
  url?: string;
  /** An in-app route ("/deals/12"). Not an address, and not phone-reachable. */
  link?: string;
  primary?: boolean;
};

/** The links a card carries, whatever kind it is. */
export function cardLinks(card: TurnCard): CardLink[] {
  const links = (card as { links?: unknown }).links;
  return Array.isArray(links) ? (links as CardLink[]) : [];
}

/**
 * The phone-reachable form of a card link.
 *
 * Several cards store a rooted path ("/api/review-file/91") because the web client is
 * already on the right origin. Text is read somewhere else, so it gets the whole address.
 */
export function absoluteUrl(url: string): string {
  // parse-only: URL syntax
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  // parse-only: URL syntax
  return `${ENV.appUrl.replace(/\/+$/, "")}${url.startsWith("/") ? "" : "/"}${url}`;
}

/**
 * The distinct DOCUMENTS a card's links point at, each url with its query removed.
 *
 * "…/d/<slug>.pdf" and "…/d/<slug>.pdf?download=1" are one document asked for two ways
 * (the second only adds a content-disposition), so the text names it once. Two addresses
 * that differ before the "?" are two different things and both must be said.
 */
export function cardLinkTargets(card: TurnCard): string[] {
  const seen = new Set<string>();
  for (const l of cardLinks(card)) {
    if (!l.url) continue;
    seen.add(absoluteUrl(l.url).split("?")[0]);
  }
  return Array.from(seen);
}

/**
 * How a link's button label reads as a sentence. Anything unmapped is used verbatim, so a
 * new button is never silently unlabelled, it just reads as its own words.
 */
const LINK_WORDS: Record<string, string> = {
  "Open": "Open it",
  "Open PDF": "Open the PDF",
  "Download PDF": "PDF",
  "Download": "Download",
};

/**
 * One line per document the card links to, in the card's own order.
 *
 * The first link to a given document wins its label, so "Open the PDF" is what the owner
 * reads rather than the download variant of the same file.
 */
export function linkLines(card: TurnCard): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const l of cardLinks(card)) {
    if (!l.url) continue; // an in-app route is not an address; the words name the place
    const absolute = absoluteUrl(l.url);
    const target = absolute.split("?")[0];
    if (seen.has(target)) continue;
    seen.add(target);
    lines.push(`${LINK_WORDS[l.label] ?? l.label}: ${absolute}`);
  }
  return lines;
}

/**
 * Hand a card to the turn and get the reply text that stands on its own beside it.
 *
 * Returns null when there is no turn to hold a card (a background run, a scheduler job,
 * an eval), the caller then writes its own full text, exactly as before.
 *
 * `lines` is what happened and the facts worth stating, in the handler's own voice. The
 * link lines are appended here, from the card. Empty strings are dropped so a call site
 * can write conditional lines inline.
 */
export function replyWithCard(card: TurnCard, lines: Array<string | false | null | undefined>): string | null {
  if (!addTurnCard(card)) return null;
  /**
   * A BLANK LINE IS A PARAGRAPH BREAK, AND IT STAYS.
   *
   * Blank lines were filtered out with the falsy ones, so a reply built as a bullet, a
   * blank line, then "Unchanged: ..." and "The letter is out of date" arrived with no
   * break, and markdown folded both paragraphs into the bullet: one run-on line. Only
   * `false`/`null`/`undefined` are dropped; runs of blank lines collapse to one.
   */
  const said = lines
    .filter((l): l is string => typeof l === "string")
    .join("\n")
    // parse-only: whitespace and character cleanup for display
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const links = linkLines(card);
  if (!links.length) return said;
  /**
   * THE WEB RENDERS THIS AS MARKDOWN, AND MARKDOWN EATS SINGLE NEWLINES.
   *
   * Every line here used to be joined with a bare "\n", which is invisible in the phone's
   * plain text and catastrophic in the browser. Two separate rules bit at once:
   *
   *   1. A plain line directly under a "- " bullet is a LAZY CONTINUATION of that bullet.
   *      So the first link line was swallowed into the last document in the list.
   *   2. Consecutive plain lines are ONE PARAGRAPH. So the rest ran together end to end.
   *
   * What the owner saw was "…Bayfront Quince · Sep 23 · ready Open letter of intent:
   * https://… Open letter of intent: https://…", one unreadable bullet carrying three
   * addresses. The card was fine; the plain text beside it was mangled.
   *
   * A blank line closes the list. Two trailing spaces are markdown's hard line break, and
   * they are invisible in plain text, so the phone is unchanged.
   */
  return [said, links.join("  \n")].filter(Boolean).join("\n\n");
}

/**
 * Hand over a card for an answer that IS its words, a ranked shortlist, a requirement
 * read-back. There is no document to open, so there is nothing for the text to link to,
 * and the caller writes the whole answer as prose either way.
 *
 * REFUSES a card that carries addresses. The moment one of these grows an "Open" button,
 * that address has to reach the phone too, and the only way to guarantee that is
 * replyWithCard, which builds the link lines from the card. Loud in development and in
 * tests, where someone can fix it; in production it degrades to a warning and still shows
 * the owner the card, because a half-answered turn is worse than a missing link line.
 */
export function handOffCard(card: TurnCard, /** The same answer given again in this turn takes the earlier card's place (addTurnCard `same`). */ same?: string): void {
  const targets = cardLinkTargets(card);
  if (targets.length) {
    const complaint =
      `A "${card.kind}" card was handed over with handOffCard but carries ${targets.length} ` +
      `address(es) the reply text will not mention: ${targets.join(", ")}. The phone app renders ` +
      `text and drops cards, so use replyWithCard(card, lines) instead. It writes the link lines.`;
    if (process.env.NODE_ENV === "production") console.warn(`[cardText] ${complaint}`);
    else throw new Error(complaint);
  }
  addTurnCard(card, same);
}
