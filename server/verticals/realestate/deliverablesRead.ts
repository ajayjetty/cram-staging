/**
 * Reading the book of documents. A LEAF: it imports the database and the document's views (entities/documentParts.ts), nothing of the router.
 *
 * This lived inside `deliverablesRouter`, which is a tRPC router that pulls in push
 * notifications, background jobs, retrieval indexing and the worker view. Anything
 * wanting to READ the documents had to drag all of that along with it.
 *
 * That went from untidy to broken the moment the deal list needed it. "Which of my deals
 * have a survey ready to send?" crosses the two books, so `dealList` imported the router,
 * the router's own graph reaches back to the module, and the cycle left
 * `REAL_ESTATE_MODULE.gaps` undefined at import time. A guard test caught it before it
 * shipped; the same shape once produced a 500 on every turn in this codebase, from a
 * binding used before it was initialised, and it presented as a total outage.
 *
 * So the read moves down here where it belongs, and the router re-exports it so nothing
 * that already imports it has to change.
 */
import { getDb } from "../../db";
import { DOCUMENT_HEADLINES } from "./entities/documentParts";
import { titleWithoutEmDashes } from "../../../shared/noDashes";

/**
 * Every document on file, newest first, with just enough to name it and find what it
 * belongs to. Deliberately not the sections or the file bytes: this answers "what is
 * there", and loading a hundred documents' contents to count them is how a list gets slow.
 */
export async function deliverableHeadlines(businessId: number) {
  if (!(await getDb())) return [];
  // Through the document's contract: its named view (entities/documentParts.ts DOCUMENT_HEADLINES), this business's alone.
  const rows = await DOCUMENT_HEADLINES.rows(businessId);
  // "Ready" has to mean openable. A row marked ready with neither sections nor a file
  // behind it is a draft that lost its body, and reporting it as ready sends somebody to
  // an empty page.
  // A document taken off the shelf ("delete that draft", docWork.ts) is withdrawn, never
  // deleted: it leaves every list here and its link stops answering, and "bring it back"
  // restores it with the status it had.
  return rows.filter((r) => r.status !== "withdrawn").map(({ hasSections, fileKey, ...d }) => ({
    ...d,
    links: d.links ?? [],
    // Titles made before Bug 81 carry an em dash ("Letter of intent — ..."); read without it.
    title: titleWithoutEmDashes(d.title ?? ""),
    status: d.status === "ready" && !hasSections && !(fileKey && fileKey.length) ? "draft" : d.status,
  }));
}

/** A document is on this deal: its own (its dealId column), or put on it as well (its put_on links). Pure. */
export const onDeal = (d: { dealId?: number | null; links?: number[] | null }, dealId: number): boolean =>
  // parse-only: membership in a typed list of ids
  d.dealId === dealId || (d.links ?? []).includes(dealId);
