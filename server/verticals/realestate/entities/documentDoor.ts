/**
 * A DOCUMENT'S DOOR ON A BROKERAGE (G3.15: the document contract's kind, entities/horizontal/document.ts; this entry takes the
 * horizontal one's place). query_records lists his documents by the contract's facts and the door's own filters (whether it is
 * a draft, its kind of paper, the town of its deal's building, a deal it is on), its views (documentViews.ts) read the shelf,
 * one document and what a memorandum lacks; its ops (documentOps.ts) take one off the shelf and back, release one held for
 * his review, put one on another deal and take it off again, mark one replaced. A document taken off the shelf or failed is listed only when asked.
 * Read through the document's store; every write through it, logged there once.
 */
import type { DoorOverlay } from "../../../records/doors";
import { DOCUMENT } from "../../../entities/horizontal/document";
import { rowsOf } from "../../../entities/store";
import { inList } from "../../../inList";
import { deliverables } from "../../../../drizzle/schema";
import { lookOf } from "../documentKinds";
import { documentDoor } from "../../../records/document";
import { turnActedOnDeal } from "../lastList";
import { DOCUMENT_OPS, docRow, docRows } from "./documentOps";
import { DOCUMENT_VIEWS } from "./documentViews";

export const DOCUMENT_DOOR: DoorOverlay = {
  ...documentDoor,
  entities: [DOCUMENT.name],
  // 2.10 A: made by fill_document's run, and by fill_letter, the surveys, read_om, the market snapshot and report, among about 15 paths.
  madeBy: { by: "tool", tool: "fill_document" },
  synonyms: ["letter", "LOI", "survey", "flyer", "offer", "addendum", "paperwork", "contract"],
  display: ["title", "kind"],
  ops: DOCUMENT_OPS,
  views: DOCUMENT_VIEWS,
  read: async (biz, ids) => (await docRows(biz, ids)).map(docRow),
  // Each document made or changed in a chat, on the panel by its kind's look and the address that opens it (L110): the ids' rows only.
  openOf: async (biz, ids) => {
    const rows = ids.length ? await rowsOf<{ id: number; kind: string; slug: string }>(DOCUMENT, biz, {}, { where: [inList(deliverables.id, ids)] }) : [];
    // Every document prints as a PDF at its own address (public.ts /d/:slug.pdf): the Files slot's Download.
    return new Map(rows.map((d) => [d.id, { look: lookOf(d.kind), open: `/d/${encodeURIComponent(d.slug)}`, file: { type: "PDF" as const, download: `/d/${encodeURIComponent(d.slug)}.pdf?download=1` } }] as const));
  },
  // Taken off the shelf or failed: listed only when asked (includeClosed, or a filter on its status).
  hiddenUnlessAsked: { hide: [{ fact: "status", in: ["withdrawn", "failed"] }], unless: ["status"], said: "taken off the shelf or failed" },
  // A change to a document on a deal is the turn's work on that deal (lastList.ts turnActedOnDeal).
  worked: (businessId, row, how) => { const d = Number(row.fields.dealId); if (d > 0) turnActedOnDeal(businessId, d, how === "changed"); },
};
