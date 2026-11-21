/**
 * WHERE A NEW DOCUMENT IS MADE (Improvement 50): one address, said once.
 *
 * The form that makes a flyer, an opinion of value, an owner statement, an availability
 * survey or an offering memorandum is a page of the app: Library, Documents, New document.
 * The server hands out its address (the chat's "Make the flyer" button), and the app reads
 * it. Both sides read this file, so a button can never point at a page that is not there,
 * which is what happened twice (to a redirect that dropped the form, then to the earlier
 * design's page).
 *
 * No trade's words here beyond the five kinds' ids, which are the document specs' own keys.
 */

/**
 * WHERE A DOCUMENT ALREADY MADE IS: the Library's Documents shelf. The crew's "Open the document"
 * links and its replies pointed at "/deals?view=documents" and said "Deals → Documents": that
 * address now lands on the Deals list, and the new app has no such place (the desk, 10-01).
 */
export const DOCUMENTS_SHELF = "/app/library/document";

/**
 * The shelf, with the document named. The shelf opens newest first, which is where a document
 * just made sits; the page does not yet scroll to the one named (the id is there for when it does).
 */
export const documentLink = (deliverableId: number | string): string => `${DOCUMENTS_SHELF}?focus=${deliverableId}`;

/** Where a made document is, in the words the chat uses. Words, not arrows: he reads it (item 77). */
export const DOCUMENTS_WHERE = "Library, then Documents";

/** The page. Under /app/, so the app opens it in place, with the rail and the conversation kept. */
export const NEW_DOCUMENT_PAGE = "/app/library/document/new";

/** Where it is, in the words the chat uses. */
export const NEW_DOCUMENT_WHERE = "Library, then Documents, then New document";

/** The kinds the form makes, in the order it offers them. The same keys as DOC_SPECS. */
export const NEW_DOCUMENT_KINDS = ["flyer", "bov", "property_report", "availability_survey", "offering_memorandum"] as const;
export type NewDocumentKind = (typeof NEW_DOCUMENT_KINDS)[number];

// parse-only: checks a typed enum value
const isKind = (v: unknown): v is NewDocumentKind => (NEW_DOCUMENT_KINDS as readonly string[]).includes(String(v));
const idOf = (v: string | null): number | undefined => {
  const n = Number(v ?? "");
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** The address of the page with a kind chosen, a file already sent, and the sentence for its box. */
export function newDocumentLink(kind: NewDocumentKind, said = "", fileId?: number | null): string {
  const q = new URLSearchParams({ kind });
  if (fileId) q.set("file", String(fileId));
  const hint = said.trim();
  if (hint) q.set("hint", hint);
  return `${NEW_DOCUMENT_PAGE}?${q.toString()}`;
}

/** What an address asks the page for. A kind the form does not make is no kind: he picks one. */
export function newDocumentAsk(search: string): { kind: NewDocumentKind | null; fileId?: number; hint?: string; fromDocId?: number } {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const kind = q.get("kind");
  if (!isKind(kind)) return { kind: null };
  const hint = (q.get("hint") ?? "").trim();
  return { kind, fileId: idOf(q.get("file")), hint: hint || undefined, fromDocId: idOf(q.get("from")) };
}

/**
 * WHERE AN ADDRESS OF THE OLD DEALS PAGE GOES NOW. Feed rows and cards written before 10-01
 * still carry "/deals?view=documents&focus=7": that opened the Deals list. A document link opens
 * the shelf with its document named, a "new document" link opens the form, anything else the
 * Deals place. Pure.
 */
export function oldDealsLink(search: string): string {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (q.get("view") !== "documents") return "/app/deals";
  const kind = q.get("new");
  if (isKind(kind)) return newDocumentLink(kind, q.get("hint") ?? "", idOf(q.get("file")));
  const focus = idOf(q.get("focus"));
  return focus ? documentLink(focus) : DOCUMENTS_SHELF;
}

/** Is this the page's address? For the app's own routing. */
export const isNewDocumentPath = (path: string): boolean => path === NEW_DOCUMENT_PAGE || path === `${NEW_DOCUMENT_PAGE}/`;

// ─── His own forms (the contracts page) ──────────────────────────────────────────────────

/**
 * WHERE HIS OWN FORMS ARE: his Word templates, a form filled from a deal, and a lease filled
 * from a rental application. A page of the app beside New document. It lived on the earlier
 * design's page ("Deals → Contracts"), which the current app does not have.
 */
export const FORMS_PAGE = "/app/library/document/forms";

/** Where it is, in the words the chat uses. */
export const FORMS_WHERE = "Library, then Documents, then Your forms";

/** The page, with a rental application already sent in the chat for it to read. */
export function formsLink(applicationFileId?: number | null): string {
  return applicationFileId ? `${FORMS_PAGE}?${new URLSearchParams({ application: String(applicationFileId) }).toString()}` : FORMS_PAGE;
}

/** What an address asks the page for: the application's file, when one was sent. */
export function formsAsk(search: string): { applicationFileId?: number } {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return { applicationFileId: idOf(q.get("application")) };
}

/** Is this the page's address? For the app's own routing. */
export const isFormsPath = (path: string): boolean => path === FORMS_PAGE || path === `${FORMS_PAGE}/`;
