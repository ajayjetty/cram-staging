/**
 * THE CLIENT BRIEF IDENTITY RULE, THE ONE FUNCTION (identity.ts; RC1, the owner 10-23): a client's brief (their search) is the client,
 * by their contact's #id. One brief is current (active); earlier ones are kept (archived), and every say of a brief is its own kept
 * version (searchSays). A client on file with a brief is updated, never given a second; a new brief he asks for on his word (newSearch)
 * is the current one, and the one it follows is kept as archived. A brief with no client is told apart by nothing: none is the same.
 * Asked by the one path that opens a brief (searchOps.ts openSearch). Pure: no database here; the caller passes the briefs it read.
 */

type Brief = { id: number; facts: Record<string, unknown> };

/** A client's briefs by the rule: the current ones (more than one is from before the rule, and asked about), and the kept ones. Pure. */
export function briefsOfClient<T extends Brief>(theirs: T[]): { current: T[]; kept: T[] } {
  return { current: theirs.filter((s) => s.facts.status === "active"), kept: theirs.filter((s) => s.facts.status !== "active") };
}
