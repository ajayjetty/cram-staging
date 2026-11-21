/**
 * WHAT IS OPEN ON THE RIGHT (Improvement 4). The panel says what it shows, and each message
 * carries it, so "it", "this" and "that one" can mean the thing the owner is looking at. The
 * label is the panel's own title; the id (or a document's slug) is how a tool names it.
 */
export const OPEN_TYPES = ["deal", "document", "post", "design", "page", "list", "contact", "building", "record"] as const;
export type OpenType = (typeof OPEN_TYPES)[number];
export type OpenThing = {
  type: OpenType; id?: number; slug?: string; label: string;
  /**
   * OPENED BY A REPLY, NOT BY HIM (the desk, 10-10): the conversation opened this by itself after an answer, and he
   * has opened nothing himself since. A panel a reply opened turns ago is still open while later turns work on
   * another deal; it is then not what he is pointing at. Set only while what a reply opened is still what the
   * panel shows; absent the moment he opens anything himself, and from any screen that does not say (then it is
   * read as opened by him).
   */
  byReply?: boolean;
};

/** How each is said to Claude. */
export const OPEN_WORD: Record<OpenType, string> = {
  deal: "the deal",
  document: "the document",
  post: "the social post",
  design: "the design",
  page: "the page",
  list: "the list",
  contact: "the contact",
  building: "the building",
  record: "the record",
};
