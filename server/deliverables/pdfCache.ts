/**
 * A PUBLISHED DOCUMENT'S PDF IS KEPT PRIVATELY (Improvement 40).
 *
 * What was wrong: the first time someone opened `/d/<slug>.pdf` the PDF was rendered, stored in
 * the PUBLIC media bucket, and the request was redirected to its storage address. That address
 * worked for ever, for anyone who had it: after the owner edited the document (the old PDF
 * stayed), after it was held again, after it was deleted, and around the acknowledgment an
 * off-market document asks for.
 *
 * Now: the PDF is kept in the PRIVATE bucket and only our own route hands its bytes over, after
 * the same checks as the page (published, acknowledged). Nobody is ever given a storage
 * address. The copy is tied to the page it was made from by a fingerprint of that page, so an
 * edited document gets a new PDF and the old one is removed. An old public copy is removed the
 * first time its document is opened (or all at once: scripts/private-pdfs.ts).
 *
 * The pointer lives in `deliverables.pdfUrl`, as before (no database change):
 *   private:<bucket/path>#<fingerprint>     ours
 *   https://...                             an old public copy, never served again
 *
 * No model call. The only parsing is of our own pointer and our own storage address.
 */
import { backgroundWriteFailed } from "../notRead";
import { createHash } from "node:crypto";

export type Pointer =
  | { kind: "private"; key: string; print: string }
  | { kind: "public"; url: string }
  | null;

const PRIVATE = "private:";

/** A fingerprint of the page the PDF is made from: the same page, the same PDF. */
export function pagePrint(html: string): string {
  return createHash("sha256").update(html).digest("hex").slice(0, 24);
}

export function pointerFor(key: string, print: string): string {
  return `${PRIVATE}${key}#${print}`;
}

export function readPointer(value: string | null | undefined): Pointer {
  const v = (value ?? "").trim();
  if (!v) return null;
  if (v.startsWith(PRIVATE)) {
    const hash = v.lastIndexOf("#");
    if (hash <= PRIVATE.length) return null;
    const key = v.slice(PRIVATE.length, hash);
    const print = v.slice(hash + 1);
    return key && print ? { kind: "private", key, print } : null;
  }
  // parse-only: URL scheme
  return /^https?:\/\//i.test(v) ? { kind: "public", url: v } : null;
}

/**
 * The storage key ("bucket/path") behind one of OUR public storage addresses, or null when the
 * address is not ours. Only an object we stored is ever removed.
 */
export function keyOfPublicUrl(url: string, storageBase: string): string | null {
  // parse-only: trailing slash on a URL
  const base = storageBase.replace(/\/+$/, "");
  const prefix = `${base}/storage/v1/object/public/`;
  if (!base || !url.startsWith(prefix)) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const key = decodeURIComponent(u.pathname.slice(new URL(prefix).pathname.length));
  // parse-only: storage key path segments
  return key && key.includes("/") && !key.split("/").includes("..") ? key : null;
}

export type PdfDeps = {
  /** Render the page to a PDF, or null when PDFs cannot be made on this instance. */
  render: (html: string) => Promise<Buffer | null>;
  /** Store privately, returning the key. Throws when storage is not available. */
  store: (bytes: Buffer) => Promise<string>;
  read: (key: string) => Promise<Buffer>;
  remove: (key: string) => Promise<void>;
  /** Keep the pointer on the document. */
  save: (pointer: string | null) => Promise<void>;
  /** The key behind an old public address, or null when it is not ours. */
  publicKey: (url: string) => string | null;
};

/**
 * The PDF of a published page: the kept copy when the page has not changed, a fresh one when
 * it has. Never a storage address. Storage being down never loses the PDF: it is rendered and
 * handed over, and kept next time.
 */
export async function pdfOfPage(pointer: string | null | undefined, html: string, deps: PdfDeps): Promise<Buffer | null> {
  const at = readPointer(pointer);
  const print = pagePrint(html);

  if (at?.kind === "private" && at.print === print) {
    try { return await deps.read(at.key); } catch { /* the copy is gone: make it again below */ }
  }

  const bytes = await deps.render(html);
  if (!bytes) return null;

  let keptKey: string | null = null;
  try {
    keptKey = await deps.store(bytes);
  } catch (e) {
    console.error("[pdf] the PDF was made but could not be kept:", (e as Error)?.message);
  }
  // The old copy goes whether or not the new one was kept: an edited page's old PDF, or a
  // public copy from before, is never served again and has no reason to exist.
  const old = at?.kind === "private" ? at.key : at?.kind === "public" ? deps.publicKey(at.url) : null;
  let removed = true;
  if (old && old !== keptKey) {
    try { await deps.remove(old); }
    catch (e) { removed = false; console.warn(`[pdf] an old copy could not be removed (${old}):`, (e as Error)?.message); }
  }
  // A PUBLIC copy that could not be removed must not be forgotten (the review, 10-01): its
  // address stays on the document, so the next open and the sweep script both try again, and
  // the new private copy, which nothing would point to, is taken back. A private old copy
  // that could not be removed is only clutter in a bucket nobody can read.
  if (!removed && at?.kind === "public") {
    if (keptKey) await deps.remove(keptKey).catch((e) => backgroundWriteFailed("removing the new private PDF copy", e));
    return bytes;
  }
  if (keptKey || at) await deps.save(keptKey ? pointerFor(keptKey, print) : null).catch((e) => backgroundWriteFailed("saving where the PDF copy is kept", e));
  return bytes;
}

const inFlight = new Map<string, Promise<Buffer | null>>();

/** One piece of work per key at a time: later callers wait for the first one's answer. */
export function oncePerDocument(key: string, work: () => Promise<Buffer | null>): Promise<Buffer | null> {
  const running = inFlight.get(key);
  if (running) return running;
  const p = work().finally(() => { inFlight.delete(key); });
  inFlight.set(key, p);
  return p;
}
