/**
 * WHAT A DOCUMENT IS CALLED. One place, because there were five.
 *
 * `documentsList` had KIND_WORDS and PLURALS. `docSlug` had its own KIND_WORD. `dealList`
 * had DOC_KINDS and PAPER_WORD. Every one of them was a hand-written list answering the
 * same question, and they had already drifted: the deal list said "a letter of intent"
 * where the documents list said "Letter of intent", and asked about "contracts" it
 * reported "a letter of intent" while actually counting three different kinds.
 *
 * Five copies of one fact is how a product ends up telling somebody two different things
 * about the same document on two screens.
 *
 * ## What is legitimately in here, and what is not
 *
 * NOT here: any list of the ways a person might SAY something. "Letters of intent", "the
 * LOI", "that intent letter" are language, the model handles language, and enumerating
 * phrasings is a game lost one word at a time. The tool description names the canonical
 * ids below and the model picks one.
 *
 * Here: the fact that OUR OWN STORAGE uses several keys for one document. A flyer is
 * filed as both `flyer` and `property_flyer`; an owner statement as `property_report`
 * and `monthly_landlord_report`; an opinion of value as `bov` and `opinion_of_value`.
 * That is not language, it is schema drift we have not migrated, and code has to know
 * about it or a filter silently misses half the rows. This list shrinks when the data is
 * cleaned up, and it never grows with the number of questions anyone asks.
 */

import { isPurchaseKind } from "../../../shared/dealWords";
import type { DocLook } from "../../../shared/looks";

export type DocumentKind = {
  /** Every key this is stored under. More than one means schema drift, not synonyms. */
  keys: string[];
  /** Singular, capitalised, as it appears in a list: "Letter of intent". */
  one: string;
  /** Plural, in the owner's words: "letters of intent", never "letter of intents". */
  many: string;
  /** Lowercase and hyphenated, for the readable half of a share link. */
  url: string;
  /**
   * The deal kinds this document belongs to, when it belongs to some only (the test lane's questions on stable-38,
   * 10-12: "6 deals with no letter of intent yet" listed a listing for sale, a managed building and a purchase). A deal
   * of another kind is never "missing" it. Absent: every kind.
   */
  dealKinds?: string[];
  /**
   * A paper that comes from a prospective tenant on a deal (the desk's word, 10-12 night: a lease listing on its own is
   * not missing a letter of intent). Missing only on a deal with a tenant side that has reached terms; a listing's own
   * deal is left off, its tenants' deals are named instead.
   */
  fromTenantOnTerms?: boolean;
  /** ITS COLOUR AND ICON ON EVERY SCREEN (shared/looks.ts, the colour map, L110): what kind of document it is, typed. */
  look: DocLook;
};

/**
 * Keyed by the CANONICAL ID the model is shown. These ids are the vocabulary of the
 * `has`, `missing` and `kind` arguments, so adding one here and naming it in a tool
 * description is the whole job of supporting a new document type.
 */
export const DOCUMENT_KINDS: Record<string, DocumentKind> = {
  loi: { look: "letter", keys: ["loi"], one: "Letter of intent", many: "letters of intent", url: "loi", dealKinds: ["tenant_rep", "listing_lease"], fromTenantOnTerms: true },
  addendum: { look: "letter", keys: ["addendum"], one: "Addendum", many: "addenda", url: "addendum" },
  survey: { look: "survey",
    keys: ["availability_survey"],
    one: "Availability survey", many: "availability surveys", url: "survey",
  },
  flyer: { look: "marketing",
    keys: ["flyer", "property_flyer"],
    one: "Property flyer", many: "property flyers", url: "flyer",
  },
  owner_statement: { look: "report",
    keys: ["property_report", "monthly_landlord_report"],
    one: "Owner statement", many: "owner statements", url: "owner-statement",
  },
  memorandum: { look: "marketing",
    keys: ["offering_memorandum"],
    one: "Offering memorandum", many: "offering memoranda", url: "memorandum",
  },
  opinion_of_value: { look: "report",
    keys: ["bov", "opinion_of_value"],
    one: "Opinion of value", many: "opinions of value", url: "opinion-of-value",
  },
  purchase_offer: { look: "letter",
    keys: ["purchase_offer"], one: "Purchase offer", many: "purchase offers", url: "offer", dealKinds: ["buyer_rep", "listing_sale"],
  },
  memorandum_review: { look: "report",
    keys: ["om_critique"], one: "Memorandum critique", many: "memorandum critiques", url: "memorandum-review",
  },
  comparison: { look: "report",
    keys: ["om_comparison"], one: "Building comparison", many: "building comparisons", url: "comparison",
  },
  client_page: { look: "marketing", keys: ["client_page"], one: "Client page", many: "client pages", url: "properties" },
  market_snapshot: { look: "report", keys: ["market_snapshot"], one: "Market snapshot", many: "market snapshots", url: "market-snapshot" },
  // One listing's activity over a period, for the owner of the building (listingReport.ts, New feature 71).
  // Asked for by the name he and the product use ("activity report"); filed under listing_report.
  // A listing's marketing package, each fact with its source (listingPackage.ts, #3754).
  listing_package: { look: "marketing", keys: ["listing_package"], one: "Marketing package", many: "marketing packages", url: "package", dealKinds: ["listing_lease", "listing_sale"] },
  activity_report: { look: "report", keys: ["listing_report"], one: "Activity report", many: "activity reports", url: "activity-report" },
  // One deal's negotiation written up as one document (negotiationHistory.ts, New feature 81).
  negotiation_history: { look: "report", keys: ["negotiation_history"], one: "Negotiation history", many: "negotiation histories", url: "negotiation-history" },
  // His own forms filled from a deal, and the packet of them (fill_document packet, New feature 2).
  form: { look: "form", keys: ["form"], one: "Form", many: "forms", url: "form" },
  packet: { look: "form", keys: ["packet"], one: "Packet", many: "packets", url: "packet" },
};

/**
 * A GROUP is several kinds asked about as one thing.
 *
 * "Contracts" is the only real one: the papers a deal actually runs on. It is a concept
 * in the trade, not a synonym, which is why it cannot be handled by the model picking a
 * canonical id, there is no single id that means it.
 */
/**
 * THE LETTERS, DECLARED ONCE (the desk 11-04): the document kinds that are a letter a deal runs on (a lease letter of intent, a purchase
 * offer), as stored on deliverables.kind. A form's kind (loi_lease, loi_purchase, templates) is not a document's. Read by every place
 * that asks "is this document a letter" (emailLetter, heldSend, documentViews, dealCounter, dealViews, quickQuestions).
 */
export const LETTER_KINDS: ReadonlySet<string> = new Set(["loi", "purchase_offer"]);

export const KIND_GROUPS: Record<string, string[]> = {
  contract: ["loi", "addendum", "purchase_offer"],
};

// parse-only: our own document kind keys
const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** The id an asked-for kind is, through its other spellings (KIND_SPELLINGS); else as asked. */
const spelledId = (asked: string): string => { const id = norm(asked); return Object.hasOwn(KIND_SPELLINGS, id) ? KIND_SPELLINGS[id] : id; };

export function storedKeysFor(asked: string): string[] {
  const id = spelledId(asked);
  if (KIND_GROUPS[id]) return KIND_GROUPS[id].flatMap((k) => DOCUMENT_KINDS[k]?.keys ?? [k]);
  if (DOCUMENT_KINDS[id]) return DOCUMENT_KINDS[id].keys;
  // Already a stored key ("availability_survey"): return its whole family, so a filter on
  // one half of a drifted pair does not silently miss the other half.
  // parse-only: our own document kind keys
  const owner = Object.values(DOCUMENT_KINDS).find((k) => k.keys.includes(id));
  return owner ? owner.keys : [id];
}

/** The kind a STORED key belongs to. */
export function kindOf(storedKey: string): DocumentKind | null {
  const k = norm(storedKey);
  // parse-only: our own document kind keys
  return Object.values(DOCUMENT_KINDS).find((d) => d.keys.includes(k)) ?? null;
}

/** "Letter of intent". Falls back to the key with its underscores opened out. */
export const wordFor = (storedKey: string): string =>
  // parse-only: our own document kind keys
  kindOf(storedKey)?.one ?? norm(storedKey).replace(/_/g, " ");

/**
 * WHAT A DEAL'S DOCUMENT IS CALLED BESIDE ITS DEAL (the test lane, 10-09: a purchase offer tagged "(Letter of
 * intent)" on the deal's own line and in the documents list). The letter is stored under one kind for a lease and a
 * sale; the deal's stored kind says which paper it is. Every other kind by its own name. No word is read. Pure.
 */
export function paperTag(docKind: string, dealKind: string | null | undefined): string {
  return kindOf(docKind) === DOCUMENT_KINDS.loi && isPurchaseKind(dealKind) ? DOCUMENT_KINDS.purchase_offer.one : wordFor(docKind);
}

/** "letters of intent". */
export const pluralFor = (asked: string): string => {
  const id = norm(asked);
  // parse-only: our own document kind keys
  if (KIND_GROUPS[id]) return id === "contract" ? "contracts" : `${id.replace(/_/g, " ")}s`;
  // parse-only: our own document kind keys
  return DOCUMENT_KINDS[id]?.many ?? kindOf(id)?.many ?? `${norm(id).replace(/_/g, " ")}s`;
};

/** Singular, lowercase, no article: "letter of intent". For "no X yet". */
export const singularFor = (asked: string): string => {
  const id = norm(asked);
  // parse-only: our own document kind keys
  if (KIND_GROUPS[id]) return id.replace(/_/g, " ");
  // parse-only: our own document kind keys
  return (DOCUMENT_KINDS[id]?.one ?? kindOf(id)?.one ?? norm(id).replace(/_/g, " ")).toLowerCase();
};

/** The short word that goes in a share link. */
export const urlWordFor = (storedKey: string): string =>
  // parse-only: our own document kind keys
  kindOf(storedKey)?.url ?? norm(storedKey).replace(/_/g, "-");

/** The canonical ids, for a tool description. The model picks one of these. */
export const KIND_IDS = [...Object.keys(DOCUMENT_KINDS), ...Object.keys(KIND_GROUPS)];

/**
 * THE OTHER SPELLINGS OF THE SAME KIND, for the typed `kind` choice (audit category B, 10-06): each
 * kind's stored keys, its singular and plural names and its id with an "s", spelled as the choice
 * field spells them (lower case, underscores). Built from the table above, never a list of phrasings
 * of an ask: "letters_of_intent" is the plural this table already names. A value that is none of
 * these is refused plainly by the schema, with the ids.
 */
export const KIND_SPELLINGS: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  // parse-only: our own document kind keys
  const add = (spelled: string, id: string) => { const k = norm(spelled); if (k && !(k in out) && !KIND_IDS.includes(k)) out[k] = id; };
  for (const [id, k] of Object.entries(DOCUMENT_KINDS)) {
    for (const key of k.keys) add(key, id);
    add(k.one, id); add(k.many, id); add(`${id}s`, id);
  }
  for (const id of Object.keys(KIND_GROUPS)) add(`${id}s`, id);
  return out;
})();

/** THE LOOK OF A STORED DOCUMENT KIND (shared/looks.ts): its kind's own look; null for a key no kind here keeps. Pure. */
export const lookOf = (storedKey: string | null | undefined): DocLook | null => (storedKey ? kindOf(storedKey)?.look ?? null : null);
