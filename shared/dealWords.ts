/**
 * How the deal screens name things, the same on every screen.
 */

/**
 * A party's role, named from the side of the deal (Bug 75). The other side's broker is stored
 * as `co_broker`; on a tenant or buyer rep deal that broker is the LISTING broker, and the
 * panel called him "Co broker" while the reply said "listing broker".
 */
export function partyRoleLabel(role: string, dealKind?: string | null): string {
  if (role === "co_broker") {
    if (dealKind === "tenant_rep" || dealKind === "buyer_rep") return "Listing broker";
    if (dealKind === "listing_lease") return "Tenant's broker";
    if (dealKind === "listing_sale") return "Buyer's broker";
    return "Other broker";
  }
  const words = (role ?? "").replace(/_/g, " ").trim(); // parse-only: underscores of our own status or role codes
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Other";
}

/**
 * A deal on the purchase side: its stored kind compared exactly (a sale listing or a buyer rep),
 * never a pattern on the kind. Every other kind (a lease listing, a tenant rep, a managed
 * building) carries lease terms. Pure.
 */
export const isPurchaseKind = (kind: string | null | undefined): boolean => kind === "listing_sale" || kind === "buyer_rep";

/**
 * THE DEAL'S OWN PAPER ON THE DEAL SCREENS, BY ITS STORED KIND (the owner's own test, 10-09: on a buyer's purchase
 * the panel's buttons read "Draft the LOI with these terms?" and sent "Draft the LOI for <deal>"). The same names
 * the chat's side uses (server loiWork.ts paperOf): a purchase offer on a buyer's purchase and on a listing for
 * sale; a lease's is the LOI, as these buttons always called it. The deal's kind decides (isPurchaseKind); no word
 * is read. `name` goes in a button and in the sentence it sends; `tag` is the small word beside the paper's row. Pure.
 */
export function dealPaper(kind: string | null | undefined): { name: string; tag: string } {
  return isPurchaseKind(kind) ? { name: "purchase offer", tag: "offer" } : { name: "LOI", tag: "letter" };
}

/**
 * Whether the terms on the table are enough to draft a letter from (Bug 76): a rate, a size,
 * a term or a price. "Draft the LOI with these terms?" was offered when the only term was the
 * use (flex), carried from the listing.
 */
const LETTER_FIELDS = ["baseRate", "premises", "term", "purchasePrice"];
export function hasLetterTerms(terms: Record<string, unknown> | null | undefined): boolean {
  return LETTER_FIELDS.some((k) => String(terms?.[k] ?? "").trim() !== "");
}

/**
 * A DEAL'S KIND IN HIS WORDS, THE ONE LIST (plan 11-03, reg-display; rule 21): by the stored kind, mid-sentence ("tenant rep", "lease
 * listing"). Every screen, card and line that names a deal's kind reads it here: the server through vocabularies.ts, the web screens
 * directly, the phone through the row's `kindSaid`.
 */
export const DEAL_KIND_SAID = {
  listing_lease: "lease listing", listing_sale: "sale listing", tenant_rep: "tenant rep", buyer_rep: "buyer rep", management: "management",
} as const satisfies Record<string, string>;

/** A deal's kind as a phrase in a sentence, declared per kind ("a tenant rep deal", "a management engagement"): the one table, never a rule. */
export const DEAL_KIND_PHRASE = {
  listing_lease: "a lease listing", listing_sale: "a sale listing", tenant_rep: "a tenant rep deal", buyer_rep: "a buyer rep deal", management: "a management engagement",
} as const satisfies Record<keyof typeof DEAL_KIND_SAID, string>;

/** Every deal kind once, in the order the stored kinds are declared (vocabularies.ts DEAL_KINDS): the screens' pickers list them so. */
export const DEAL_KIND_KEYS = Object.keys(DEAL_KIND_SAID) as Array<keyof typeof DEAL_KIND_SAID>;

/** A deal's kind in his words with its first letter raised, as a line or a cell starts ("Lease listing"); null for a kind not on the list. Pure. */
export function dealKindSaid(kind: string | null | undefined): string | null {
  const w = kind ? (DEAL_KIND_SAID as Record<string, string>)[kind] : undefined;
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : null;
}

/** A deal's kind as a phrase, by its stored kind; null for a kind not on the list. Pure. */
export function dealKindPhrase(kind: string | null | undefined): string | null {
  return kind ? (DEAL_KIND_PHRASE as Record<string, string>)[kind] ?? null : null;
}
