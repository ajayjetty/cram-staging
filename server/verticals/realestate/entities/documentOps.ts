/**
 * HIS DOCUMENTS, CHANGED AS OPS OF THE DOCUMENT'S DESCRIPTION (the old delete_document and file_document's made-document part,
 * rebuilt on the descriptions, 10-18; the replace op was the realtor's #3539). A document is never deleted (rule 5):
 *   withdraw      taken off the shelf: it leaves every list and its link stops opening; the status it had is kept, so
 *                 restore brings it back exactly; anything already sent from it stays sent;
 *   restore       back on the shelf as it was; one that replaced it is taken off in its turn (Bug 228's reader);
 *   release       a document held for his eyes (a figure from a confidential file, a client page held by rule, a survey or a
 *                 letter his alone until shared) opened by his own word in his own chat: who and when are written on it;
 *   put_on_deal   a document made here put on another deal as well (#3757): a typed link on it, its own deal kept;
 *   take_off_deal that link taken off again (the deal it was put on, never its own); each is the other's undo;
 *   supersede     marked replaced by a newer one, kept and listed as replaced, never offered for a send.
 * Every write goes through the document's store (db.ts updateDeliverable), logged there with its op; "undo" is each op's own
 * way back, registered here. Nothing is sent to anyone.
 */
import { resultLine } from "../../../sendResult";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import type { Applied, OpSpec, Patch, RecordRow } from "../../../records/types";
import { RefusedWrite, registerDomainUndo, wrote } from "../../../entities/store";
import { DOCUMENT, DOCUMENT_STORE } from "../../../entities/horizontal/document";
import { deliverables } from "../../../../drizzle/schema";
import { getBusinessByUserId, getDb, updateDeliverable } from "../../../db";
import { ENV } from "../../../_core/env";
import { turnUserId } from "../../../_core/turnPayload";
import { blanksOfDocuments, blanksSaid, heldDocs, heldLetter, onlyUntilShared, openLetter, releaseDocument, restoreDocument, withdrawDocument } from "../docWork";
import { valuesOf, writeLinks as writeDocumentLinks } from "../documentValues";
import { inOneTransaction } from "../../../tenant";
import { workedOnDeal } from "../lastList";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };

type DocRow = { id: number; title: string; kind: string; status: string; slug: string; supersededById?: number | null; supersededFrom?: string | null; dealId?: number | null };
/** His documents through their store (every status: a withdrawn one is brought back by its #id). A failed read throws. */
export const docRows = async (biz: number, ids?: number[]): Promise<DocRow[]> =>
  // parse-only: membership in a typed list of ids
  ((await DOCUMENT_STORE.rows(biz)) as unknown as DocRow[]).filter((r) => !ids || ids.includes(r.id));
export const docRow = (d: DocRow): RecordRow => {
  const by = d.supersededById;
  return { id: d.id, label: d.title, fields: { title: d.title, kind: d.kind, status: d.status, slug: d.slug, dealId: d.dealId ?? null, ...(by != null ? { by: `#${by}` } : {}) } };
};
async function rowNow(biz: number, id: number, fallback: RecordRow): Promise<RecordRow> {
  const [d] = await docRows(biz, [id]);
  return d ? docRow(d) : fallback;
}
const applied = (before: RecordRow, after: RecordRow, said: string): Applied =>
  ({ before, after, said, changed: [{ field: "status", before: String(before.fields.status ?? ""), after: String(after.fields.status ?? "") }] });

// ── Replaced by a newer one ──────────────────────────────────────────────────────

/** A document marked replaced by a newer one, or no longer: its status and its pointer through its store, its card marked. */
async function supersede(biz: number, id: number, by: number | null, said: string): Promise<{ before: RecordRow; after: RecordRow; said: string }> {
  const [was] = await docRows(biz, [id]);
  if (!was) refuse("That document is not among his documents.");
  const before = docRow(was);
  if (by != null) {
    if (by === id) refuse("A document cannot replace itself.");
    const [newer] = await docRows(biz, [by]);
    if (!newer || newer.status === "withdrawn") refuse(`There is no document #${by} on file to replace it.`);
    await updateDeliverable(biz, id, { status: "superseded", supersededById: by, supersededFrom: was.status ?? "ready", supersededAt: new Date() }, { op: "supersede", said });
  } else {
    await updateDeliverable(biz, id, { status: typeof was.supersededFrom === "string" ? was.supersededFrom : "ready", supersededById: null, supersededFrom: null, supersededAt: null }, { op: "unsupersede", said });
  }
  // Its card in the conversation says so, in place (filedPaper.ts); a mark that could not be written is said.
  const cardLeft = await (await import("../filedPaper")).markDocumentCards(biz, id, by)
    .then(() => "", () => ` Its card in the conversation could not be marked ${by != null ? "replaced" : "back"} just now.`);
  const after = await rowNow(biz, id, before);
  return {
    before, after,
    said: by != null
      ? `**${before.label}** is marked replaced by #${by}. It is kept and listed as replaced, and it is not offered for sending.${cardLeft}`
      : `**${before.label}** is no longer marked replaced.${cardLeft}`,
  };
}

// ── Off the shelf, and back ──────────────────────────────────────────────────────

async function withdraw(biz: number, row: RecordRow, said: string): Promise<Applied> {
  if (row.fields.status === "withdrawn") refuse(`**${row.label}** is already off the shelf. Op restore brings it back.`);
  await withdrawDocument(biz, row.id, { op: "withdraw", said });
  const dealId = Number(row.fields.dealId);
  if (dealId > 0) workedOnDeal(biz, dealId);
  return applied(row, await rowNow(biz, row.id, row), `**Took ${row.label} off the shelf.** It no longer shows in Documents and its link stops opening. Anything already sent from it stays sent.\n${resultLine({ withdrawn: { documentId: row.id } }, [{ job: "change_a_record", kind: "document", ids: { targetId: row.id }, args: { op: "restore" } }])}`);
}

async function restore(biz: number, row: RecordRow, said: string): Promise<Applied> {
  if (row.fields.status !== "withdrawn") refuse(`**${row.label}** is on the shelf already. Nothing was changed.`);
  const back = await restoreDocument(biz, row.id, { op: "restore", said });
  const dealId = Number(row.fields.dealId);
  if (dealId > 0) workedOnDeal(biz, dealId);
  return applied(row, await rowNow(biz, row.id, row), `**${row.label}** is back on the shelf, as it was, and its link opens again.`
    + (back.took ? ` It had been replaced by a later one of the same name (#${back.took.id}): that one is off the shelf now and no longer counted, so this is the one that stands. Its link no longer opens.` : ""));
}

// ── Released by his word ─────────────────────────────────────────────────────────

// parse-only: our own address without its trailing slash
const linkOf = (slug: string | undefined) => (slug ? `: ${ENV.appUrl.replace(/\/+$/, "")}/d/${slug}` : "");

/**
 * RELEASE A HELD DOCUMENT (Bug 58, decided by the owner 09-27): only the signed-in owner, in his own chat turn; a scheduler,
 * job or autopilot run has no person behind it and is refused. A letter his alone until shared is opened (who and when on
 * it); a survey held only until shared is shared; a client page, a snapshot, an activity report, a negotiation page or a
 * listing package held by rule is published; a document held for a figure from a confidential file is released, with why.
 */
async function release(biz: number, row: RecordRow): Promise<Applied> {
  const userId = turnUserId();
  const owner = userId ? await getBusinessByUserId(userId) : null;
  if (!userId || owner?.id !== biz) refuse("A held document is released only by you, in your own chat. Nothing was changed.");
  // A filled form with an empty blank is never opened to others (L104): said here; the writers refuse it too (docWork noBlanksLeft).
  const empty = await blanksOfDocuments(biz, [row.id]);
  if (empty.length) refuse(`${blanksSaid(empty)} Nothing was shared.`);
  const slug = String(row.fields.slug ?? "") || undefined;
  if (await heldLetter(biz, row.id)) {
    await openLetter(biz, row.id, userId!, "his share");
    return applied(row, await rowNow(biz, row.id, row), `**${row.label} is shared.** Shared by you just now${linkOf(slug)}. Anyone with the link can open it. Nothing has been sent; send the link when you are ready.`);
  }
  const doc = (await heldDocs(biz)).find((d) => d.id === row.id);
  if (!doc) refuse(`**${row.label}** is not held for review, so there is nothing to release. Nothing was changed.`);
  const shared = doc!.kind === "availability_survey" && onlyUntilShared(doc!);
  const why = await releaseDocument(biz, doc!, userId!);
  const after = await rowNow(biz, row.id, row);
  if (shared) return applied(row, after, `**${doc!.title} is shared.** Shared by you just now${linkOf(doc!.slug)}. Anyone with the link can open it. Nothing has been sent to the client; send the link when you are ready.`);
  // A client page is held by rule, not for a figure (Bug 106): publishing it is the release.
  if (["client_page", "market_snapshot", "listing_report", "negotiation_history", "listing_package"].indexOf(doc!.kind) >= 0) {
    return applied(row, after, `**${doc!.title} is live.** Published by you just now${linkOf(doc!.slug)}. Anyone with the link can open it. Nothing has been sent to ${doc!.kind === "listing_report" ? "the owner of the building" : doc!.kind === "negotiation_history" || doc!.kind === "listing_package" ? "anyone" : "the client"}; send the link when you are ready.`);
  }
  return applied(row, after, `**Released ${doc!.title}.** It was held because ${why ? why.charAt(0).toLowerCase() + why.slice(1) : "a figure in it also appears in a file that stays in your account unless you approve the send"} Released by you just now; it is ready to send, and its link opens for anyone you give it to.`);
}

// ── On another deal as well ──────────────────────────────────────────────────────

/** The deal a document was made on (its dealId column) and the deals it is put on as well (its put_on links); a failed read refuses. */
async function dealsOf(biz: number, id: number, nothing: string): Promise<{ dealId: number | null; links: number[] }> {
  const db = await getDb();
  if (!db) refuse(`Your documents could not be read just now. ${nothing}`);
  const [stored] = await db!.select({ dealId: deliverables.dealId }).from(deliverables).where(and(eq(deliverables.businessId, biz), eq(deliverables.id, id))).limit(1);
  const links = (await valuesOf(biz, id, ["links"])).links?.put_on ?? [];
  return { dealId: stored?.dealId ?? null, links };
}

/**
 * THE DEALS A DOCUMENT IS PUT ON, WRITTEN WITH ITS STORE'S LINE: its put_on links as given (deliverableLinks rows, real foreign
 * keys; one taken off is marked, never deleted), and the change logged through the document's store as `op` with the deal it
 * moved kept for that op's undo (StoreCtx.undoState), so "undo that" takes it off again, or puts it back. One transaction.
 */
async function writeLinks(biz: number, id: number, links: number[], op: string, dealId: number, said: string): Promise<void> {
  await inOneTransaction(biz, async () => {
    await writeDocumentLinks(biz, id, "put_on", links);
    wrote(await DOCUMENT_STORE.write(biz, id, { updatedAt: new Date() }, { domain: true, op, said, undoState: { dealId } }));
  });
}

/** A document made here, put on a deal as well as its own (#3757): a put_on link with a real foreign key; its own deal stays. */
async function putOnDeal(biz: number, row: RecordRow, patch: Patch, said: string): Promise<Applied> {
  if (row.fields.status === "withdrawn") refuse(`**${row.label}** is off the shelf. Op restore brings it back first. Nothing was filed.`);
  const { getDeal } = await import("../deals");
  const deal = await getDeal(biz, inputId(patch.dealId, "dealId"));
  if (!deal) refuse(`There is no deal #${patch.dealId}. Nothing was filed.`);
  const on = await dealsOf(biz, row.id, "Nothing was filed.");
  const links = on.links;
  // parse-only: membership in a typed list of ids
  if (on.dealId === deal!.id || links.includes(deal!.id)) refuse(`**${row.label}** is already on **${deal!.title}**. Nothing changed.`);
  await writeLinks(biz, row.id, [...links, deal!.id], "put_on_deal", deal!.id, said);
  const own = on.dealId != null && on.dealId > 0 ? await getDeal(biz, on.dealId) : null;
  workedOnDeal(biz, deal!.id);
  return {
    before: row, after: await rowNow(biz, row.id, row), changed: [{ field: "deal", after: deal!.title }],
    said: `**${row.label}** is on **${deal!.title}** now${own ? `, and still on **${own.title}**` : ""}. It shows with that deal's documents.`,
  };
}

/**
 * A DOCUMENT TAKEN OFF A DEAL IT WAS PUT ON (put_on_deal's way back): the link to that deal marked taken off; the deal it
 * was made on stays (that is where it was made, not a link). The document itself is kept, on the shelf.
 */
async function takeOffDeal(biz: number, row: RecordRow, patch: Patch, said: string): Promise<Applied> {
  const dealId = inputId(patch.dealId, "dealId");
  const on = await dealsOf(biz, row.id, "Nothing was changed.");
  const links = on.links;
  const { getDeal } = await import("../deals");
  const deal = await getDeal(biz, dealId);
  const name = deal ? `**${deal.title}**` : `deal #${dealId}`;
  if (on.dealId === dealId) refuse(`**${row.label}** was made on ${name}, so it stays on it. Nothing was changed.\n${resultLine({ madeOnDeal: { documentId: row.id, dealId } }, [{ job: "change_a_record", kind: "document", ids: { targetId: row.id }, args: { op: "withdraw" } }])}`);
  // parse-only: a deal id in a typed list of ids
  if (!links.includes(dealId)) refuse(`**${row.label}** is not on ${name}. Nothing was changed.`);
  await writeLinks(biz, row.id, links.filter((n) => n !== dealId), "take_off_deal", dealId, said);
  workedOnDeal(biz, dealId);
  return {
    before: row, after: await rowNow(biz, row.id, row), changed: [{ field: "deal", before: deal?.title ?? `#${dealId}`, after: "" }],
    said: `**${row.label}** is off ${name} now; it no longer shows with that deal's documents. The document itself is kept.`,
  };
}

/** The undo of a link moved: the deal kept on the change line (undoState) put back on, or taken off, through the store. */
async function linkUndo(biz: number, change: { recordId: number; before: Record<string, unknown> }, on: boolean): Promise<{ said: string; undone: boolean }> {
  const dealId = Number((change.before.$undo as { dealId?: unknown } | undefined)?.dealId);
  if (!Number.isInteger(dealId) || dealId <= 0) return { said: "Which deal that was is not on the change, so it cannot be put back from chat. Nothing was changed.", undone: false };
  const links = (await dealsOf(biz, change.recordId, "Nothing was changed.")).links.filter((n) => n !== dealId);
  await writeLinks(biz, change.recordId, on ? [...links, dealId] : links, on ? "put_on_deal" : "take_off_deal", dealId, "undo");
  return { said: on ? "Undone. The document is on that deal again." : "Undone. The document is off that deal again.", undone: true };
}

export const DOCUMENT_OPS: Record<string, OpSpec> = {
  withdraw: {
    effect: "internal", soft: true, undo: "restore",
    describe: "take it off the shelf (kept, never deleted: it leaves every list and its link stops opening; restore brings it back as it was)",
    example: { say: "delete that draft LOI" },
    run: (biz, row, _patch, ctx) => withdraw(biz, row!, ctx.reason),
  },
  restore: {
    effect: "internal", soft: true, undo: "withdraw",
    describe: "bring a document taken off the shelf back, as it was (one that replaced it is taken off in its turn)",
    example: { say: "bring back the Claremont LOI" },
    run: (biz, row, _patch, ctx) => restore(biz, row!, ctx.reason),
  },
  release: {
    effect: "internal", noUndo: true,
    describe: "release a document held for his review, or share one only he can see, on his own word in his own chat (its link then opens for anyone he gives it to; nothing is sent)",
    example: { say: "release it, send it anyway" },
    run: (biz, row) => release(biz, row!),
  },
  put_on_deal: {
    effect: "internal", undo: "take_off_deal", fields: ["dealId"], form: { dealId: z.number().int().positive().describe("The other deal, by #id.") },
    describe: "put a document made here on another deal as well (dealId); its own deal stays",
    example: { say: "put that letter on the listing too", patch: { dealId: 41 } },
    run: (biz, row, patch, ctx) => putOnDeal(biz, row!, patch, ctx.reason),
  },
  take_off_deal: {
    effect: "internal", undo: "put_on_deal", fields: ["dealId"], form: { dealId: z.number().int().positive().describe("The deal it was put on, by #id.") },
    describe: "take a document off a deal it was put on (dealId); the deal it was made on stays, and the document is kept",
    example: { say: "take that letter off the listing", patch: { dealId: 41 } },
    run: (biz, row, patch, ctx) => takeOffDeal(biz, row!, patch, ctx.reason),
  },
  /**
   * A DOCUMENT REPLACED BY A NEWER ONE (the realtor's #3539). Kept and listed, never deleted or withdrawn, read as "replaced by
   * #N" wherever it is listed, and never offered for a send. A pointer: no change card of its own; its card is marked in place.
   */
  supersede: {
    effect: "internal", soft: true, pointer: true, undo: "unsupersede", fields: ["by"], form: { by: z.number().int().positive().describe("The newer document's #id.") },
    describe: "replaced by patch.by (the newer one's #id)", example: { say: "#15 replaces #12", patch: { by: 15 } },
    run: async (biz, row, patch, ctx) => { const r = await supersede(biz, row!.id, Number(patch.by), ctx.reason); return applied(r.before, r.after, r.said); },
  },
  // Undo's own way back ("undo that"); never said in the tool's text.
  unsupersede: {
    effect: "internal", soft: true, internal: true, pointer: true, describe: "not replaced after all",
    run: async (biz, row, _patch, ctx) => { const r = await supersede(biz, row!.id, null, ctx.reason); return applied(r.before, r.after, r.said); },
  },
};

// Each op's own way back, for "undo change #N" of the line its store logged.
registerDomainUndo(DOCUMENT.changeKind, ["supersede"], async (biz, change) => {
  const r = await supersede(biz, change.recordId, null, "undo");
  return { said: `Undone. ${r.said}`, undone: true };
});
/** Its way back is a replace said again, by the newer one's #id: what replaced it is not kept on the line. */
registerDomainUndo(DOCUMENT.changeKind, ["unsupersede"], async () =>
  ({ said: "That is put back by marking it replaced again, with the newer one's #id. Nothing was changed.", undone: false }));
registerDomainUndo(DOCUMENT.changeKind, ["withdraw"], async (biz, change) => {
  const back = await restoreDocument(biz, change.recordId, { op: "restore", said: "undo" });
  return { said: `Undone. The document is back on the shelf, as it was.${back.took ? ` The later one that replaced it (#${back.took.id}) is off the shelf now.` : ""}`, undone: true };
});
registerDomainUndo(DOCUMENT.changeKind, ["restore"], async (biz, change) => {
  await withdrawDocument(biz, change.recordId, { op: "withdraw", said: "undo" });
  return { said: "Undone. The document is off the shelf again.", undone: true };
});
registerDomainUndo(DOCUMENT.changeKind, ["put_on_deal"], (biz, change) => linkUndo(biz, change, false));
registerDomainUndo(DOCUMENT.changeKind, ["take_off_deal"], (biz, change) => linkUndo(biz, change, true));
