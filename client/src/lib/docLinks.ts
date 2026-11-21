/**
 * Open a document on the server you are looking at, whatever address was stamped into it.
 *
 * A document link is minted with the address of whichever server drafted the card, and
 * every server, production, Testing, a teammate's laptop, writes cards into the one
 * shared feed. A card drafted on a laptop came out as `http://172.30.232.79:3000/d/…`,
 * and opened from Testing it timed out: that address only exists on that laptop's
 * network. The document itself was fine, in the same database every server reads.
 *
 * So the web opens `/d/…` and `/api/review-file/…` on its own origin. Only those two
 * paths: they are ours on every server. Any other address is left exactly as written.
 */
const OURS = /^https?:\/\/[^/\s]+((?:\/d\/|\/api\/review-file\/)[^\s)"'<>]*)$/i;
const OURS_IN_TEXT = /https?:\/\/[^/\s]+((?:\/d\/|\/api\/review-file\/)[^\s)"'<>\]]*)/gi;

const here = (): string => (typeof window !== "undefined" ? window.location.origin : "");

/** One link, for an href. */
export function onThisHost(url: string): string {
  const m = OURS.exec(url ?? "");
  const origin = here();
  return m && origin ? `${origin}${m[1]}` : url;
}

/** Every such link inside a reply's text. */
export function docLinksOnThisHost(text: string): string {
  const origin = here();
  if (!text || !origin) return text;
  return text.replace(OURS_IN_TEXT, (_all, path: string) => `${origin}${path}`);
}
