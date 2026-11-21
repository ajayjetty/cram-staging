/**
 * TWO SMALL HELPERS OF A DEAL'S CLIENT: a yes Claude sent, and the deal's client by name for a reply's words.
 *
 * THE CONVERSATION'S STORED CLIENT IS DELETED (MASTER 11-03 item 2.8, one resolver + context): the "active client" kept per
 * conversation (conversationState "re.activeClient") was a second carry beside the last list shown. Which client he means is
 * Claude's to read from the conversation and the last list shown, and resolve_entity gives its #id (server/resolver.ts). The
 * conversationState rows already stored are kept as they are and no longer read (rule 5).
 */
import { CLIENT_ROLE, getDeal, partiesWithNames } from "./deals";

/** A yes Claude sent as a word or a boolean. Parse-only: the shape of what was sent. */
export const saidYes = (v: unknown): boolean => v === true || (typeof v === "string" && ["true", "yes"].includes(v.trim().toLowerCase())); // parse-only: coercing a typed yes/no argument

/** The deal's client, by name, for the words of a reply about it ("" when it has none). */
export async function dealClientName(businessId: number, dealId: number, kind?: string | null): Promise<string> {
  const k = kind ?? (await getDeal(businessId, dealId))?.kind ?? "";
  const people = await partiesWithNames(businessId, dealId);
  const role = CLIENT_ROLE[k];
  return people.filter((p) => p.role === role).map((p) => p.name).filter((n): n is string => !!n).join(" and ");
}
