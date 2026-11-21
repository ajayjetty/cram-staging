/**
 * THIS CHAT'S FILES, SHARED BY THE PANEL AND THE CARDS UNDER THE ANSWERS (the owner's top priority, 10-21): one stored state,
 * read once by the shell (deliverables.chatReads), so a card never says "Done" for a file whose read is running, and the panel
 * and the card never say two things. `open` puts the files on the right (on a narrow screen too).
 */
import { createContext, useContext } from "react";
import type { ReadsView } from "./reportReads";
import { REVIEW_LINE } from "@shared/uploadReview";

export const ChatReads = createContext<{ view: ReadsView | null; open: () => void; /** Ask again now (a card names a file the view does not hold yet). */ refresh: () => void }>({ view: null, open: () => {}, refresh: () => {} });
export const useChatReads = () => useContext(ChatReads);

/**
 * THE LINE OF A CARD WHOSE CHANGE STARTED READING FILES (its `reads`), from their stored reads: "Reading" while any is read or
 * waits, then "Saved: N listings, M spaces" for one file ("N files saved" for several), or what was not saved. Null when the
 * chat's reads do not hold them yet: the card's own word ("Reading") stands. Pure.
 */
export function readsLineOf(ids: number[], view: ReadsView | null): string | null {
  if (!view || !ids.length) return null;
  const files = view.files.filter((f) => ids.includes(f.documentId)); // parse-only: membership in a list of ids
  if (!files.length) return null;
  if (files.some((f) => f.state === "reading" || f.state === "waiting")) return files.length === 1 ? "Reading" : `Reading ${files.length} files`;
  const n = (k: number) => k.toLocaleString("en-US");
  const failed = files.filter((f) => f.state === "failed").length;
  if (files.length === 1) {
    const f = files[0];
    if (f.state === "failed") return "Not saved";
    if (f.review) return REVIEW_LINE;
    if (f.none) return "No listings in this file";
    return `Saved: ${f.listings ? `${n(f.listings)} ${f.listings === 1 ? "listing" : "listings"}, ` : ""}${n(f.saved)} ${f.saved === 1 ? "space" : "spaces"}`;
  }
  const held = files.filter((f) => f.review).length;
  const saved = files.length - failed - held;
  return [`${n(saved)} ${failed || held ? "saved" : "files saved"}`, failed ? `${n(failed)} not saved` : "", held ? `${n(held)} for review` : ""].filter(Boolean).join(", ");
}
