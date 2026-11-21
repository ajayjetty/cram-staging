/**
 * A NAME'S POSSESSIVE, SAID ONCE FOR EVERY LINE (the tester's account, 10-13, #3564: "This is Tessaly Foods's deal"; the
 * desk's word: every template through one helper). A name ending in s takes the apostrophe alone ("Tessaly Foods'");
 * every other name takes 's. Spaces around the name are kept as written. Pure.
 */
export function namePossessive(name: unknown): string {
  const n = String(name ?? "");
  const t = n.trimEnd();
  return /s$/i.test(t) ? `${t}'${n.slice(t.length)}` : `${t}'s${n.slice(t.length)}`; // parse-only: possessive grammar
}
