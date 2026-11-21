/**
 * A LEASE'S TERMS AND FORMS STAY OFF A SALE DEAL, AND A SALE'S OFF A LEASE DEAL (the owner, 10-10, on one deal's
 * information reaching another: "there are enough different templates for lease and for buying. So why would
 * there be lease on something else? I don't understand."). The test lane's run that morning: a tenant client's free
 * rent and a lease proposal letter were written onto another client's purchase deal, and nothing stopped it.
 *
 * The rule, the desk's words: a term that belongs only to a lease is not written on a sale deal, and a term that
 * belongs only to a sale is not written on a lease deal; a lease form is not filled for a sale deal and the
 * reverse. In each case NOTHING is written, and he is told plainly which deal it is and what kind it is, and asked
 * whether he meant another deal. A term or a form whose kind is not known is not turned back.
 *
 * This reverses, on his word, the rule of 10-05 and 10-06 that a stored kind refuses nothing (the terms were
 * recorded and the kind was said to Claude beside the result).
 *
 * WHAT IT KNOWS, and it reads no word of his:
 *  - the deal's kind as stored, compared exactly (shared/dealWords.ts isPurchaseKind for a purchase; a tenant's
 *    lease and a listing for lease for a lease; any other kind is neither, and nothing is turned back on it);
 *  - a term's name, read into the two typed tables of terms the way it is read when it is stored (dealTerms.ts
 *    the field key Claude typed). A name in neither table, or in both, is not turned back;
 *  - a form's kind as it is filed (a lease letter of intent and a lease are a lease's; a purchase offer is a
 *    sale's; every other kind of form is neither).
 */
import { isPurchaseKind } from "../../../shared/dealWords";
import { forClaude } from "../../whichOne";
import { LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS, humanTerm } from "./dealTerms";
import { dealClientName } from "./activeClient";

export type Family = "lease" | "purchase";

/** Lease or purchase, by the deal's stored kind compared exactly; null for any other kind. Pure. */
export function familyOfDeal(kind: string | null | undefined): Family | null {
  if (isPurchaseKind(kind)) return "purchase";
  return kind === "tenant_rep" || kind === "listing_lease" ? "lease" : null;
}

/** Lease or purchase, by the kind a form is filed as; null for every other kind of form. Pure. */
export function familyOfForm(kind: string | null | undefined): Family | null {
  if (kind === "loi_lease" || kind === "lease") return "lease";
  return kind === "loi_purchase" ? "purchase" : null;
}

const TABLE: Record<Family, Record<string, string>> = { lease: LEASE_FIELD_LABELS, purchase: PURCHASE_FIELD_LABELS };
const otherOf = (f: Family): Family => (f === "lease" ? "purchase" : "lease");

/**
 * The two terms the app itself puts on a buyer's deal as it opens one from a listing: the building's size and
 * what the space is for (carried from the listing when a deal opened on it). They sit in the lease's table only, and they are a
 * building's facts on either kind of deal, so neither is turned back.
 */
const ON_EITHER_KIND = new Set<string>(["premises", "use"]);

/**
 * Of the terms passed, the ones that belong only to the OTHER kind of deal, each under the name it has in that
 * kind's table. Empty when the deal is neither kind, and for any name that is this kind's own, in both tables, or
 * in neither. Pure.
 */
export function termsOfOtherKind(dealKind: string | null | undefined, fields: string[]): string[] {
  return Array.from(new Set(otherKindFields(dealKind, fields).map((f) => f.as)));
}

/** The same, keeping each name as it was given beside the name it has in the other kind's table. Pure. */
export function otherKindFields(dealKind: string | null | undefined, fields: string[]): Array<{ given: string; as: string }> {
  const mine = familyOfDeal(dealKind);
  if (!mine) return [];
  const own = TABLE[mine];
  const theirs = TABLE[otherOf(mine)];
  const out: Array<{ given: string; as: string }> = [];
  for (const f of fields) {
    if (f in own) continue;
    const there = f;
    if (there in theirs && !(there in own) && !ON_EITHER_KIND.has(there)) out.push({ given: f, as: there });
  }
  return out;
}

/**
 * WHAT A NEW ROUND CARRIES FORWARD AFTER A DEAL'S KIND HAS CHANGED (the test lane's run of the kind change, 10-10:
 * a buyer's purchase became a tenant rep deal, and its next round read "Free rent: six months ... Unchanged:
 * Purchase price 1.9 million"). A round's terms are whole: each new round carries the last one's forward. The
 * fields that belong only to the OTHER kind than the deal's present one are not carried on; a field in neither
 * table, or in both, is carried as before. The earlier rounds keep everything they held: nothing stored is
 * cleared or rewritten. Returns the terms to carry, and the names left behind. Pure.
 */
export function carriedOfThisKind<T extends Record<string, unknown>>(dealKind: string | null | undefined, terms: T | null): { terms: T | null; left: string[] } {
  if (!terms) return { terms, left: [] };
  const other = otherKindFields(dealKind, Object.keys(terms));
  if (!other.length) return { terms, left: [] };
  const drop = new Set(other.map((f) => f.given));
  return { terms: Object.fromEntries(Object.entries(terms).filter(([k]) => !drop.has(k))) as T, left: other.map((f) => f.as) };
}

// parse-only: our own key or enum shown as words, or words back to the key
const kindWords = (kind: string) => String(kind).replace(/_/g, " ");
const said = (f: Family) => (f === "lease" ? "a lease" : "a purchase");

/** "**Title** is a buyer rep deal for Corvid Partners, a purchase": which deal, and what kind it is. */
async function dealSaid(businessId: number, deal: { id: number; title: string; kind: string }, mine: Family): Promise<string> {
  // Unread, that is said: never left off as if the deal had no client.
  const client = await dealClientName(businessId, deal.id, deal.kind).catch((e: unknown) => {
    console.error(`[kind fits] biz=${businessId} deal #${deal.id}: its client could not be read: ${(e as Error)?.message}`);
    return null;
  });
  return `**${deal.title}** is a ${kindWords(deal.kind)} deal${client === null ? " (its client could not be read just now)" : client ? ` for ${client}` : ""}, ${said(mine)}`;
}

/**
 * What Claude does next: asks and waits. And the desk's one line, 10-10 (the test lane's run: the note named the
 * tool that changes a deal's kind, and one call turned a buyer's purchase into a lease to get the term through):
 * a stored kind is his to change, by his own asking, never Claude's way past this.
 */
const note = (deal: { id: number }, what: string) => forClaude(
  `nothing was written on deal #${deal.id}, or on any other deal. Ask him whether he meant another deal and wait for his answer; `
  + `do not ${what} on another deal before he answers. A deal's kind is changed and a form is refiled only when he asks for it in his own message, never to get a refused call through.`);

/** How a form on file is said to him with the kind it is filed as: by its name, never a number. Pure. */
export function formSaid(tpl: { name: string; kind: string }): { kind: string; name: string; onFile: true } {
  const its = familyOfForm(tpl.kind);
  return { kind: tpl.kind, name: `your form "${tpl.name}" is filed as ${its === "purchase" ? "a purchase offer" : tpl.kind === "lease" ? "a lease" : tpl.kind === "loi" ? "a letter of intent" : "a lease letter of intent"}`, onFile: true };
}

/**
 * THE TRUE WAYS ON WHEN HE DID MEAN THIS DEAL, AS FACTS (the desk, 10-10: the turn-back must not leave him stuck or
 * guessing). What is stored can be wrong: the deal's kind can be changed, and a form can be refiled under another
 * kind; both are done from chat today (the deal's op set_kind; the form's op refile). Said as what can be done,
 * never as what he should say, and never as a conclusion: a term's name can also simply be the wrong name.
 */
const waysOn = (mine: Family, formOnFile: boolean) => (formOnFile
  ? ` If you did mean this one: the form can be refiled as ${said(mine)} form if that is what it is, or the deal's kind can be changed if it is in fact ${said(otherOf(mine))}.`
  : ` If you did mean this one and it is in fact ${said(otherOf(mine))}, the deal's kind can be changed.`);

// A letter's own lines of the other kind no longer turn the draft back (bug 11-02 b: one field never stops a draft); its terms of
// the other kind are turned back where they would be recorded, term by term (dealOps.ts kindFitRefusal).

/**
 * A FORM OF THE OTHER KIND, OR A PAPER OF THE OTHER KIND ASKED FOR, BEFORE ANYTHING IS WRITTEN. `paper` is the kind
 * of form in question (the form's own stored kind, or the kind of letter the call asked for) and `name` how it is
 * said to him. Null when the kinds agree or either is not known.
 */
export async function formKindAsk(businessId: number, deal: { id: number; title: string; kind: string } | null | undefined, paper: { kind: string | null | undefined; name: string; /** A form on file, which can be refiled; unset for the kind of paper a call asked for. */ onFile?: true }, lead: string): Promise<string | null> {
  if (!deal) return null;
  const mine = familyOfDeal(deal.kind);
  const its = familyOfForm(paper.kind);
  if (!mine || !its || mine === its) return null;
  return `${lead}: ${await dealSaid(businessId, deal, mine)}, and ${paper.name}. Nothing was written on it. Did you mean another deal?${waysOn(mine, paper.onFile === true)}\n\n${note(deal, "draft or fill this")}`;
}
