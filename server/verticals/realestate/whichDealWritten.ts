/**
 * THE ANSWER TO A WRITE SAYS WHICH DEAL WAS WRITTEN TO (the owner, 10-10, on one deal's information reaching another:
 * "you ask when you say which deal, you confirm. And you make sure, and then you say, hey, I've updated the deal.
 * Can you check?"). So that he can check it, the answer names the deal by its title, its kind and its client.
 *
 * Every tool that writes to a deal says WHAT it changed. Most name the deal by its title. Few name its client, and
 * four answers named no deal at all (terms agreed on a deal with no client, a letter or an offer when no form is
 * on file but the terms were recorded, an addendum, a lead). Rather than twenty tools each saying it their own
 * way, the trade's door adds one line, from the row just written, when the tool's own words lack the title or the
 * client. A FACT ABOUT THE RECORD; nothing here tells him what to say, and no word of his is read.
 */
import { CLIENT_ROLE, getDeal, partiesWithNames } from "./deals";

/** "buyer rep", "listing sale": the deal's stored kind, in words. */
// parse-only: our own key or enum shown as words, or words back to the key
const kindWords = (kind: string) => String(kind).replace(/_/g, " ");

/**
 * The line for the deal a call wrote to: its title, its kind, its client (or that it has none on it). It says which
 * deal the answer is about and nothing of what was done: a tool marks its deal as it begins to write, and what it
 * then did or could not do is the tool's own words, right under this line. Pure.
 */
export function whichDealLine(deal: { title: string; kind: string }, clients: string[]): string {
  return `The deal: **${deal.title}** (${kindWords(deal.kind)}${clients.length ? `, client ${clients.join(" and ")}` : ", no client on it yet"}).`;
}

/**
 * A tool's answer with that line under it, when this call wrote to a deal and its own words lack the title or the
 * client. UNDER the tool's words, never above them: some answers must open with what matters most (a deal that had
 * been marked lost is said first, the owner's rule), and this line is what he checks the rest against.
 */
export async function withWhichDeal(businessId: number, reply: string | null, /** The deal this call wrote on (lastList.ts inCall), or null. */ dealId: number | null): Promise<string | null> {
  if (!reply || dealId == null) return reply;
  let deal: Awaited<ReturnType<typeof getDeal>>;
  let people: Awaited<ReturnType<typeof partiesWithNames>>;
  try { [deal, people] = await Promise.all([getDeal(businessId, dealId), partiesWithNames(businessId, dealId)]); } catch (e) {
    console.error(`[which deal] biz=${businessId} deal #${dealId} could not be read: ${(e as Error)?.message ?? e}`);
    return `${reply}\n\nWhich deal this was written on could not be read just now.`;
  }
  if (!deal) return reply;
  const clients = people.filter((p) => p.role === CLIENT_ROLE[deal.kind] && p.name).map((p) => String(p.name));
  // Its own words already name both: nothing is added.
  // parse-only: display: our own tool's answer already names the deal and client, so the line is not added twice
  if (reply.includes(deal.title) && clients.every((c) => reply.includes(c)) && clients.length) return reply;
  return `${reply}\n\n${whichDealLine(deal, clients)}`;
}
