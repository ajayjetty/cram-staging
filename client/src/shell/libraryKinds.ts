/**
 * What the shelf holds, and where each kind comes from.
 *
 * Library is the marketing and content shelf: the things a business MADE and SENT, and
 * what came back. Deliberately NOT the deal book. Deals and customers are reached by
 * asking, and the panel opens beside the conversation. Browsing a list of deals is a
 * dashboard habit rather than a need, and the owner said it plainly: it should not feel
 * like a 1990s dashboard to send a review campaign.
 *
 * ## Honest about what is not wired
 *
 * Only `document` has a real query today (`deliverables.list`). The rest are declared here
 * with `query: null` and the grid says so, because a switcher tab that silently shows
 * nothing is indistinguishable from a business that has nothing, and that is the exact
 * false-absence failure this product has been fighting for a month.
 *
 * Adding a kind is a row here plus a query. Nothing in the grid changes.
 */
export type LibraryKind = {
  /** The id in the URL and the switcher. */
  id: string;
  /** What the owner calls it, plural, in the switcher. */
  label: string;
  /** Tabler icon name, without the `ti-`. */
  icon: string;
  /**
   * Which tRPC query feeds it. Null means there is no source yet, and the grid SAYS so
   * rather than rendering an empty shelf that reads as "you have none".
   */
  query: "deliverables" | "sent" | "posts" | "pages" | "partners" | "campaigns" | "uploads" | "drafts" | "chatFiles" | null;
  /** Shown only to an account of this trade (its spaces are a real-estate account's). */
  only?: "realestate";
};

export const LIBRARY_KINDS: LibraryKind[] = [
  { id: "all", label: "All", icon: "layout-grid", query: "deliverables" },
  { id: "document", label: "Documents", icon: "file-text", query: "deliverables" },
  /** The documents he sent with his messages (the owner, 10-23, D8): filed here, in Knowledge only once he says to keep one. */
  { id: "chatfile", label: "Sent in chat", icon: "paperclip", query: "chatFiles" },
  { id: "post", label: "Posts", icon: "photo", query: "posts" },
  { id: "campaign", label: "Campaigns", icon: "mail", query: "campaigns" },
  { id: "text", label: "Texts", icon: "message-2", query: null },
  /** Everything hosted: landing pages, blog posts and FAQ pages are one table (`microsites.list`). */
  { id: "page", label: "Pages", icon: "world", query: "pages" },
  { id: "review", label: "Reviews", icon: "star", query: null },
  /**
   * What left the building: campaign sends with their opens, review requests, the
   * crew's texts and emails, and what is held for a yes. Read from `sent.list`, which
   * is the same reading "what have I sent" gets in the conversation.
   */
  { id: "sent", label: "Sent", icon: "send", query: "sent" },
  /**
   * The businesses he co-markets with (New feature 20): proposed, agreed, and those his half
   * of a joint offer has gone out for. Read from `coMarketing.listPartnerships` and
   * `coMarketing.listCampaigns`, the same rows the chat's partner tools act on.
   */
  { id: "partner", label: "Partners", icon: "users", query: "partners" },
  /**
   * The reports and exports he sent whose spaces are saved (phase 9, the owner's yes 10-22): each opens as a table of what it
   * saved, beside the chat (Workbook.tsx), read from `deliverables.uploadTables`.
   */
  { id: "upload", label: "Uploads", icon: "table", query: "uploads", only: "realestate" },
  /**
   * What Claude wrote and keeps as a draft (the one way of working, 10-22): pages, posts and the rest, the newest version of each,
   * read only, from `drafts.list`. A change or an action is asked in chat.
   */
  { id: "draft", label: "Drafts", icon: "pencil", query: "drafts" },
];

export const kindById = (id: string): LibraryKind =>
  LIBRARY_KINDS.find((k) => k.id === id) ?? LIBRARY_KINDS[0];

/**
 * What a DOCUMENT is, within the document shelf.
 *
 * Every deliverable is one category ("document"), so tinting by category alone painted
 * the whole shelf one colour and every card carried the same page icon. A broker does not
 * have "documents", they have letters of intent, surveys, flyers and opinions of value,
 * and those are as different from each other as a campaign is from a review.
 *
 * So the tint splits by what the paper DOES. Contracts are one family, what goes to a
 * client to look at is another, what values a building is a third. Still a category and
 * never a status: a letter of intent is the same colour whether it was accepted or
 * refused.
 *
 * A kind with no row here gets the neutral card rather than a guessed colour.
 */
const DOC_FAMILY: Record<string, { tint: string; icon: string }> = {
  loi: { tint: "aqua", icon: "file-text" },
  addendum: { tint: "aqua", icon: "file-text" },
  form: { tint: "aqua", icon: "file-text" },
  packet: { tint: "aqua", icon: "file-text" },
  made_pdf: { tint: "aqua", icon: "file-text" },
  purchase_offer: { tint: "aqua", icon: "file-text" },
  application: { tint: "aqua", icon: "file-text" },

  availability_survey: { tint: "blue", icon: "list-check" },
  survey: { tint: "blue", icon: "list-check" },
  shortlist: { tint: "blue", icon: "list-check" },
  client_page: { tint: "blue", icon: "world" },
  market_snapshot: { tint: "green", icon: "chart-bar" },
  listing_report: { tint: "green", icon: "chart-bar" },
  negotiation_history: { tint: "green", icon: "list-check" },
  listing_package: { tint: "green", icon: "list-check" },
  nnn_statement: { tint: "green", icon: "file-text" },

  flyer: { tint: "violet", icon: "photo" },
  property_flyer: { tint: "violet", icon: "photo" },
  offering_memorandum: { tint: "violet", icon: "book" },

  bov: { tint: "green", icon: "chart-bar" },
  opinion_of_value: { tint: "green", icon: "chart-bar" },
  om_critique: { tint: "green", icon: "chart-bar" },
  om_comparison: { tint: "green", icon: "chart-bar" },

  property_report: { tint: "orange", icon: "report" },
  monthly_landlord_report: { tint: "orange", icon: "report" },
};

/**
 * WHAT A DOCUMENT IS, IN HIS WORDS, ON ITS CARD (the pictures of 10-10: an offering memorandum and an opinion of
 * value for one building were two cards both reading "Marlow Plaza · Ready · Oct 10", told apart only by a colour).
 * The names New document uses for the five it makes; the trade's usual name for the rest. A kind not listed has
 * no name here and its card is as it was.
 */
const DOC_NAME: Record<string, string> = {
  availability_survey: "Availability survey", survey: "Availability survey", shortlist: "Shortlist",
  client_page: "Client page", market_snapshot: "Market snapshot", listing_report: "Activity report",
  negotiation_history: "Negotiation history", listing_package: "Marketing package", nnn_statement: "NNN statement", flyer: "Flyer", property_flyer: "Flyer",
  offering_memorandum: "Offering memorandum", bov: "Opinion of value", opinion_of_value: "Opinion of value",
  om_critique: "Memorandum review", om_comparison: "Side by side",
  property_report: "Landlord report", monthly_landlord_report: "Landlord report",
  loi: "Letter of intent", addendum: "Addendum", form: "Form", packet: "Packet",
  // A PDF Claude's own work wrote in a chat and filed (server/sandboxPdfFiled.ts, 10-11).
  made_pdf: "Document",
};

/**
 * The name to show on a card, or "" when the card's own title already says it (or the kind has no name here).
 * `paper` is a letter's own name from the server, by its deal's kind: a purchase offer is stored as the same kind
 * as a lease's letter, and its card read "Letter of intent · Purchase offer: ..." (the desk, 10-10). Pure.
 */
export function nameOnCard(kind: unknown, title: string, paper?: unknown): string {
  const name = (typeof paper === "string" && paper.trim()) || (DOC_NAME[String(kind ?? "").toLowerCase()] ?? "");
  return name && !title.toLowerCase().includes(name.toLowerCase()) ? name : ""; // parse-only: display: a name already in the title is not repeated
}

/**
 * The status words on a shelf card. In WORDS, never a colour. A document whose out-of-date check could not be
 * made (the server's `outOfDateUnchecked`; the desk, 10-10) is never called plainly "Ready": the card says the
 * check was not made. Pure.
 */
export function statusOnCard(item: { status?: unknown; blanks?: unknown; outOfDate?: unknown; outOfDateUnchecked?: unknown }): string {
  const status = String(item.status ?? "");
  if (status === "needs_owner") return "Held for your review";
  if (Number(item.blanks) > 0) return `${Number(item.blanks)} still blank`;
  if (item.outOfDate) return "Out of date";
  const word = status === "ready" ? "Ready" : "Draft";
  return item.outOfDateUnchecked ? `${word}, not checked for out of date` : word;
}

/** The tint and icon a card wears, from the deliverable's own stored kind. */
export const faceFor = (kind: unknown): { tint: string | null; icon: string } => {
  const f = DOC_FAMILY[String(kind ?? "").toLowerCase()];
  return f ? { tint: f.tint, icon: f.icon } : { tint: null, icon: "file-text" };
};
