/**
 * TERMS THAT ARE THE LISTING'S OWN FACTS ARE NOT A ROUND ON A LISTING (entity contracts, 10-17; design 2.4).
 *
 * On a listing deal, a term whose key is one of the listing's typed facts (the premises, the use, rent commencement, the
 * listing agreement's days, the listing's asking: LISTING.termKeys) would keep the same fact twice, once typed on the
 * listing and once as words in the negotiation. It is refused, by its key, with the typed field named; nothing is
 * written. The negotiation's own terms (the rate offered, the term, free rent...) stay terms. Every door that records
 * Claude's terms on a deal asks this before it writes: a round proposed or settled.
 * The letter reads these facts from the listing (generate.ts). Pure.
 */
import { termsBoundTo } from "../../../entities/defineEntity";
import { forClaude } from "../../../whichOne";
import { LISTING } from "./listing";

const ASKING_FIELDS = new Set(["asking", "askingValue", "askingUnit", "askingBasis"]);

/** Why these terms are not written on this deal, or null when the deal is no listing or none of them is a listing fact. */
export function listingTermsRefused(deal: { id: number; title: string; kind: string } | null | undefined, terms: Record<string, unknown> | string[] | null | undefined, lead: string): string | null {
  if (!deal || (deal.kind !== "listing_lease" && deal.kind !== "listing_sale") || !terms) return null;
  const given = Array.isArray(terms) ? Object.fromEntries(terms.map((k) => [k, "given"])) : terms;
  const bound = termsBoundTo(LISTING, given);
  if (!bound) return null;
  const keys = bound.map((b) => b.term);
  const fields = Array.from(new Set(bound.flatMap((b) => b.fields)));
  const labels = Array.from(new Set(fields.map((f) => LISTING.fieldLabel(f))));
  const asking = fields.filter((f) => ASKING_FIELDS.has(f));
  const others = fields.filter((f) => !ASKING_FIELDS.has(f));
  const ways = [
    others.length ? `change_record {"kind":"deal","targetId":${deal.id},"op":"update"} with ${others.join(", ")} in its patch sets ${others.length === 1 ? "it" : "them"}` : "",
    asking.length ? `change_record {"kind":"deal","targetId":${deal.id},"op":"update"} with asking, askingValue, askingUnit${deal.kind === "listing_lease" ? " and askingBasis" : ""} in its patch changes the listing's asking` : "",
  ].filter(Boolean).join("; ");
  return `${lead}: on **${deal.title}** ${keys.length === 1 ? "that is" : "those are"} the listing's own ${labels.join(", ")}, kept on the listing itself, not in a round. Nothing was written.\n\n`
    + forClaude(`${keys.join(", ")} ${keys.length === 1 ? "is" : "are"} not a term on a listing. ${ways}. Call again without ${keys.length === 1 ? "it" : "them"} for the negotiation's own terms (baseRate, term, freeRent...).`);
}
