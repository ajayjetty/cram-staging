/**
 * WHICH DEAL A WRITE GOES ON IS CLAUDE'S CHOICE, BY ITS ID (Improvement 33, the owner 09-29).
 *
 * Bug 121: a second client's deal matched the first client's live deal by its address, and the
 * offer, the tenant and the letter went on the wrong client's deal. A tool that picks a record by
 * matching words (an address, a name, "the deal") or by recency (the last deal written, the only
 * one in negotiation) can put one client's work on another's. So a write takes the deal's id in a
 * typed field (dealId) and acts on exactly that deal; without one it changes nothing and lists the
 * deals with their ids and clients, and Claude passes the id. Reads may still find a deal by the
 * words said; their answers carry the id too, so the write that follows can name it.
 */

import { isPurchaseKind } from "../../../shared/dealWords";
import { CLIENT_ROLE, listArchivedDeals, listDeals, partiesByDeal } from "./deals";
import { LISTING_ROLES } from "./listingDeals";
import { forClaude } from "../../whichOne";
import { dealOpen } from "./entities/deal";

/** "#304", "304" or 304 → 304; anything else → null. */
export function readDealId(v: unknown): number | null {
  if (v == null) return null;
  const t = String(v).trim().replace(/^#/, ""); // parse-only: our own #id
  return /^\d+$/.test(t) ? Number(t) : null; // parse-only: our own #id digits
}

/** Whether Claude passed an id at all (a bad one is still an id, and is refused, never ignored). */
export const saidDealId = (v: unknown): boolean => v != null && String(v).trim() !== "";

type DealRow = Awaited<ReturnType<typeof listDeals>>[number];

/** One line per deal: its #id, title, kind, stage and client. */
async function dealLines(businessId: number, rows: DealRow[]): Promise<string[]> {
  const people = await partiesByDeal(businessId, rows.map((d) => d.id));
  // Who has each deal, when more than one person signs in to the account (New feature 83).
  const team = await import("./teamHolders");
  const holders = (await team.severalPeople(businessId))
    ? await team.dealHolders(businessId, rows)
    : new Map<number, { who: string }>();
  return rows.map((d) => {
    const role = CLIENT_ROLE[d.kind];
    const client = role ? (people.get(d.id) ?? []).filter((p: { role: string; name: string | null }) => p.role === role && p.name).map((p: { name: string | null }) => p.name) : [];
    const who = client.length ? `, client ${client.join(" and ")}` : role ? ", no client on it yet" : "";
    // A listing has a deal for each company that wants the space: each says which it is with (Bug 177).
    const otherRole = LISTING_ROLES[d.kind]?.other;
    const other = otherRole ? (people.get(d.id) ?? []).filter((p: { role: string; name: string | null }) => p.role === otherRole && p.name).map((p: { name: string | null }) => p.name) : [];
    const withWhom = other.length ? `, with ${other.join(" and ")}` : "";
    const has = holders.get(d.id);
    return `- #${d.id} ${d.title} (${d.kind.replace(/_/g, " ")}, ${d.stage.replace(/_/g, " ")})${who}${withWhom}${has ? `, ${has.who} has it` : ""}`; // parse-only: our own enum key shown as words
  });
}

/**
 * The deals to choose from, and nothing changed. `ids` narrows the list to the deals the words
 * matched (shown, never picked); with none, the open deals most recently touched first.
 */
export async function dealChoices(businessId: number, ids: number[] = [], opts: {
  archived?: boolean; lead?: string; /** The deal kinds the tool works on: no other kind is offered. */ kinds?: string[];
  /** The term fields the call changes: the open deals whose recorded terms carry one come first (the desk's word, 10-12). */
  fields?: string[];
} = {}): Promise<string> {
  // ONLY DEALS IT COULD BE (the test lane's night questions on stable-38, 10-12, #38: "Which deal is it?" for a purchase
  // offer offered the lease deals and the lost and closed ones). With no deal named, the open deals only; with the
  // tool's kinds given, those kinds only. One that fits is asked about by name, never taken.
  const every = opts.archived ? await listArchivedDeals(businessId) : await listDeals(businessId);
  const all = every.filter((d) => (opts.archived || ids.length || dealOpen(d)) && (!opts.kinds || opts.kinds.includes(d.kind))); // parse-only: membership in a typed list, our own keys or ids
  let matched = ids.length ? ids.map((id) => all.find((d) => d.id === id)).filter((d): d is DealRow => !!d) : [];
  // THE DEALS THAT CARRY THE TERM, FIRST (the desk's word, 10-12 night, from the test lane's T2 Q21: "the close is 60
  // days, not 45" with no deal named listed four open deals, one of which has a close). Read from each deal's recorded
  // terms, typed; never his words. One that carries it is asked about by name, always with "or another deal", and the
  // others are counted, never dropped silently. None carries it: every open deal, as before.
  let others = 0;
  if (!ids.length && opts.fields?.length) {
    const { versionsByDeal, foldRounds } = await import("./dealTerms");
    const rounds = await versionsByDeal(businessId);
    const carriers = all.filter((d) => {
      const folded = foldRounds(((rounds.get(d.id) ?? []) as never[]), d.kind);
      const latest = folded[folded.length - 1] as { fullTerms?: Record<string, unknown> } | undefined;
      return !!latest && opts.fields!.some((f) => latest.fullTerms?.[f] != null);
    });
    if (carriers.length) { matched = carriers; others = all.length - carriers.length; }
  }
  const shown = matched.length ? matched : all;
  if (!shown.length && !opts.archived) {
    // NONE OPEN IS NOT NONE ON FILE (the test lane's Flow 2, 10-14: "There are no deals on file yet." with three on file,
    // every one closed or lost). What is on file is said, with the ids a read takes.
    const onFile = every.filter((d) => !opts.kinds || opts.kinds.includes(d.kind)); // parse-only: membership in a typed list, our own keys or ids
    if (onFile.length) {
      return [`No deal is open. ${onFile.length === 1 ? "1 deal is" : `${onFile.length} deals are`} on file, closed or lost; I have not changed anything:`, ...await dealLines(businessId, onFile),
        "",
        forClaude(`a read of one of these (its history, its status) takes its dealId; if his message names one, call again with it, and if it names none, ask him which.`)].join("\n");
    }
  }
  if (!shown.length) return opts.archived ? "There are no archived deals to bring back." : `There are no deals on file yet.\n\n${forClaude('open_deal {"clientId":<the client\'s contact #id>,"kind":"<tenant_rep, buyer_rep or management>","listingIds":[]} opens one (new_client adds a client first); a listing of his own is change_record op open_listing with patch.address and patch.city.')}`;
  const orAnother = others ? ", or another deal" : "";
  const lead = opts.lead ?? (matched.length === 1 || (!matched.length && shown.length === 1)
    ? `Is it this deal${orAnother}? I have not changed anything; pass its id.`
    : `Which deal is it${orAnother}? I have not changed anything; pass its id.`);
  // The field and the value to send, by name (Bug 129): "pass its id" alone got the name again.
  // ONE ORDER, NOT TWO (the test lane, 10-10: this said "call again with ... the right one's id from this list" above a
  // note that said "do not pick one for him"). The id is for the deal HIS MESSAGE NAMES; when it names none of
  // them he is asked, and no deal is picked for him (the owner, 10-10: "you ask when you say which deal").
  const how = shown.length === 1
    ? `if his message names this deal, call again with dealId: ${shown[0].id}; if it does not, ask him`
    : "if his message names one of these, call again with dealId set to that one's id; if it names none of them, ask him which and wait for his answer, never pick one";
  return [lead.replace("pass its id", how), ...await dealLines(businessId, shown),
    ...(others ? [`(${others} other open deal${others === 1 ? "" : "s"} carr${others === 1 ? "ies" : "y"} no such term yet; he may mean one of them.)`] : [])].join("\n");
}

/** An open deal by its id, or null. Archived and deleted deals are not written to. */
export async function openDealById(businessId: number, id: number): Promise<DealRow | null> {
  return (await listDeals(businessId)).find((d) => d.id === id) ?? null;
}

/**
 * A DOCUMENT A WRITE ACTS ON IS CLAUDE'S CHOICE, BY ITS ID too (Improvement 33, group 3):
 * withdrawn, brought back, released (which publishes it) or emailed. The candidates are shown
 * with their #id, kind, deal and client, and nothing is changed.
 */
export async function documentChoices(
  businessId: number,
  docs: Array<{ id: number; title: string; kind: unknown; dealId?: unknown; status?: unknown; supersededBy?: unknown }>,
  lead = docs.length === 1
    ? "Is it this document? I have not changed anything; pass its id."
    : "Which document is it? I have not changed anything; pass its id.",
): Promise<string> {
  if (!docs.length) return "There are no documents on file for that.";
  const shown = docs;
  const dealIds = Array.from(new Set(shown.map((d) => Number(d.dealId)).filter((n) => Number.isFinite(n) && n > 0)));
  const [open, archived, people] = await Promise.all([
    listDeals(businessId),
    listArchivedDeals(businessId),
    partiesByDeal(businessId, dealIds),
  ]);
  const deals = new Map([...open, ...archived].map((d) => [d.id, d] as const));
  const lines = shown.map((d) => {
    const deal = deals.get(Number(d.dealId));
    const role = deal ? CLIENT_ROLE[deal.kind] : undefined;
    const client = role ? (people.get(deal!.id) ?? []).filter((p: { role: string; name: string | null }) => p.role === role && p.name).map((p: { name: string | null }) => p.name).join(" and ") : "";
    const on = deal ? `, deal #${deal.id} ${deal.title}${client ? `, client ${client}` : ""}` : "";
    // An activity report is filed as listing_report and called an activity report everywhere he reads it.
    // A deal's paper is named by the deal's own kind (the test lane's night #34, 10-12: a purchase offer, filed with the
    // letters, was listed as "(letter of intent)"): a sale's is the purchase offer.
    const paper = String(d.kind) === "loi" || String(d.kind) === "letter of intent";
    const kindWord = String(d.kind) === "listing_report" ? "activity report"
      : paper && deal ? (isPurchaseKind(deal.kind) ? "purchase offer" : "letter of intent")
      : String(d.kind).replace(/_/g, " "); // parse-only: our own enum key shown as words
    // A replaced document is said as replaced, by the newer one's #id (the realtor's #3539).
    const state = String(d.status) === "superseded" ? `replaced by #${String(d.supersededBy ?? "").trim() || "?"}` : d.status ? String(d.status) : "";
    return `- #${d.id} ${d.title} (${kindWord}${state ? `, ${state}` : ""})${on}`;
  });
  return [lead, ...lines].join("\n");
}
