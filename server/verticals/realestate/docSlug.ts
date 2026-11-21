/**
 * The last part of a document's URL, written so a person can read it.
 *
 * Every deliverable was keyed by 22 random hex characters, so the link a broker sends a
 * client read `/d/279d5d9ef7ab4b7f966135.pdf`. Nothing in it says what the document is or
 * who it is for. In a message to a tenant it looks like something you would not click,
 * which is the opposite of what a letter of intent on the firm's letterhead is for.
 *
 * Now: `/d/loi-1443-bayport-ave-7c1d9f4a2b6e.pdf`
 *
 * ## The randomness is load-bearing, do not shorten it
 *
 * `/d/:slug` is PUBLIC. That is deliberate, it is how a client opens the document without
 * an account, and it means the only thing standing between a stranger and the contents is
 * that the URL cannot be guessed. The readable half leaks nothing new (the recipient is
 * meant to see the address and the document type) but it is also not a secret, so the
 * random half has to carry the whole weight on its own: 12 hex characters, 48 bits, from
 * `randomUUID`. At that width guessing one live link is not a thing anyone can do.
 *
 * ## Old links keep working
 *
 * The slug is STORED, not computed, so every document already on file keeps the URL it
 * was shared with. This only changes what new ones get.
 */
import { randomUUID } from "node:crypto";
import { urlWordFor } from "./documentKinds";

/**
 * What a slug in a `/d/:slug` URL may look like, for the route guards. Both shapes: the
 * old 22 hex characters, and the readable `loi-1443-bayport-ave-7c1d9f4a2b6e`, words and
 * digits joined by single hyphens, never a leading or trailing one, never two in a row.
 *
 * The routes used to check `^[a-z0-9]{8,64}$`, which the readable shape fails on its
 * first hyphen: every link made after this file shipped answered "This document isn't
 * available" on the Testing deploy, the PDF, the Word file and the review page alike,
 * before any lookup ran. One pattern here, used by all of them.
 */
export const DOC_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
export const DOC_SLUG_MAX = 96;
/** The width of deliverables.slug (drizzle/schema.ts): a document's link is never longer. */
export const SLUG_COLUMN = 64;

/** True when a URL slug has a shape a document could have been given. */
export function isDocSlug(slug: string): boolean {
  // parse-only: our own slug format
  return slug.length >= 8 && slug.length <= DOC_SLUG_MAX && DOC_SLUG_RE.test(slug);
}


/**
 * Strip a phrase to what belongs in a URL. Also the guard against a slug that says more
 * than the link is meant to: capped at 40 characters, so a long deal title cannot run a
 * client's whole name and street into the address bar of a forwarded email.
 */
const urlWords = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFKD")
    // parse-only: case and punctuation folded for an exact comparison or a slug; no word read for meaning
    .replace(/[^a-z0-9]+/g, "-")
    // parse-only: slug syntax
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    // parse-only: slug syntax
    .replace(/-+$/g, "");

/**
 * @param kind   the stored deliverable kind, e.g. "loi"
 * @param about  what it is about, in the owner's own words: a deal title or an address
 */
export function documentSlug(kind?: string | null, about?: string | null): string {
  // parse-only: our own key or enum shown as words, or words back to the key
  const random = randomUUID().replace(/-/g, "").slice(0, 12);
  const word = kind ? urlWordFor(String(kind)) : "";
  const subject = urlWords(String(about ?? ""));
  // Do not say it twice. A survey's own title is "Availability Survey", which made the
  // link read `survey-availability-survey-…`.
  // THE LINK FITS ITS COLUMN (Bug 340): deliverables.slug holds 64. "negotiation-history-" with a
  // long deal name and the 12 random characters made 73, and the page was not saved, on live too.
  // parse-only: display: not printed twice; nothing is decided
  const head = word && subject.includes(word) ? "" : word;
  const room = SLUG_COLUMN - random.length - 1 - (head ? head.length + 1 : 0);
  // parse-only: slug syntax
  const fitted = subject.slice(0, Math.max(0, room)).replace(/-+$/g, "");
  const parts = (head ? [head, fitted] : [fitted]).filter(Boolean);
  // No readable part at all (a kind we do not have a word for, and nothing to say what it
  // is about) falls back to the old shape rather than shipping a bare 12-character link.
  // parse-only: our own key or enum shown as words, or words back to the key
  return parts.length ? `${parts.join("-")}-${random}` : randomUUID().replace(/-/g, "").slice(0, 22);
}
