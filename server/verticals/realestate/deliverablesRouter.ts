/**
 * Deliverables router, create, list and share the documents a business hands out.
 * Composition happens in server/deliverables/*; this is only the owner-facing surface.
 */
import { documentLink } from "../../../shared/newDocument";
import { MAX_DOCUMENT_BASE64_CHARS } from "../../../shared/fileSize";
import { TRPCError } from "@trpc/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { partsNotRead, backgroundWriteFailed } from "../../notRead";
import { deliverables } from "../../../drizzle/schema";
import { protectedProcedure, router } from "../../_core/trpc";
import { ENV } from "../../_core/env";
import { sendPush } from "../../push";
import { publishDeliverable, readyLine, statusFrom } from "../../deliverables/publish";
import { workerView } from "../../workerView";
import { runInBackground, type JobOutcome } from "../../jobs";
import { agentTypeFor } from "../../../shared/workOwners";
import { indexChunks, splitIntoChunks } from "../../retrieval/index";
import { flattenSections } from "../../recall";
import { getBusinessByUserId, getBusinessDocumentOf, getDb, getDeliverablesByBusinessId, insertFeedItem, updateDeliverable } from "../../db";
import { documentInputs, fileDocument, readDocumentValues, rewriteDocument, writeDocumentValues } from "./documentValues";
import { intakeFromSource, keptForRerun, type IntakeKind } from "./intake";
import { ownerReviewPath } from "./ownerReview";
import { changesSinceLastDraft } from "./draftChanges";
import { openReviewsOfKind, reviewsOfKind } from "../../reviewQueue";
import { composeBov, type BOVInputs } from "./bov";
import { composeFlyer, type FlyerInputs } from "./flyer";
import { composeLandlordReport, statementChanges, type LandlordReportInputs, type ReportFinancials } from "./landlordReport";
import { statementKey } from "./statementKey";
import { outOfDateChecked } from "./documentSources";
import { composeAvailabilitySurvey, type SurveyInputs } from "./availabilitySurvey";
import { composeOfferingMemorandum, type OMInputs } from "./offeringMemorandum";
import { documentSlug } from "./docSlug";
import { deliverableHeadlines } from "./deliverablesRead";
import { BlanksLeft, dealKinds, dealTitles, heldBecause, documentsSent, heldDocs, letterHeldUntilSent, offTheSearch, oldOpenLink, onlyYouLine, ONLY_YOU_SAID, onlyUntilShared, releaseDocument, restoreDocument, withdrawDocument } from "./docWork";
import { paperOf } from "./loiWork";

const tenantSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sf: z.number().nonnegative().optional().nullable(),
  leaseType: z.string().trim().max(24).optional().nullable(),
  expiry: z.string().trim().max(40).optional().nullable(),
  annualRent: z.number().nonnegative().optional().nullable(),
});

const capexSchema = z.object({
  year: z.string().trim().max(12).optional().nullable(),
  title: z.string().trim().min(1).max(160),
  detail: z.string().trim().optional().nullable(),
});

const compSchema = z.object({
  address: z.string().trim().min(3).max(240),
  saleDate: z.string().trim().max(40).optional().nullable(),
  salePrice: z.number().nonnegative().optional().nullable(),
  buildingSf: z.number().nonnegative().optional().nullable(),
  capRatePct: z.number().min(0).max(100).optional().nullable(),
  adjustmentPct: z.number().min(-90).max(90).optional().nullable(),
  adjustmentNote: z.string().trim().optional().nullable(),
});

/**
 * Every document's headline, what a list shows, without its body.
 *
 * The Documents list and the deal page read the full rows to show a title: every
 * section, every rent-roll row, every comparable, for each document. Only these columns
 * are read now. The rule getDeliverablesByBusinessId applies is kept exactly: a row that
 * says "ready" but has neither sections to render nor a stored file is reported as the
 * draft it is, so no list ever puts a live link over a page that 404s.
 */
// Moved to `deliverablesRead` (a leaf) to break an import cycle: the deal list needs to
// read documents, and reaching them through this router pulled the whole module graph
// back on itself, leaving REAL_ESTATE_MODULE.gaps undefined at import time. Re-exported
// so nothing that already imports it from here has to change.
export { deliverableHeadlines };

type EarlierStatement = { id: number; title: string; financials: Partial<ReportFinancials> | null };

/**
 * The statements already on file for this building and this month, taken off the shelf because
 * a new one has just been made (Bug 228). The same key the fees and the portfolio read by: the
 * building's address and the period's label, case and spacing aside. Ready and held ones both;
 * one already withdrawn, failed or still being made is left as it is. Each is marked with the
 * statement that replaced it. Newest first.
 */
async function replaceEarlierStatements(businessId: number, newId: number, address: string, periodLabel: string, propertyName: string, propertyId: number | null): Promise<EarlierStatement[]> {
  const db = await getDb();
  if (!db) return [];
  const key = (v: unknown) => String(v ?? "").trim().toLowerCase().split(" ").filter(Boolean).join(" ");
  const all = await db.select({ id: deliverables.id, title: deliverables.title, status: deliverables.status, propertyId: deliverables.propertyId })
    .from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.kind, "property_report"))).orderBy(desc(deliverables.id));
  // Each statement's building and month as printed, and its figures, from its own typed row (documentValues.ts).
  const values = await readDocumentValues(businessId, all.map((r) => r.id), ["statement"]);
  const rows = all.map((r) => ({ ...r, statement: values.get(r.id)?.statement }));
  const earlier = rows.filter((r) => {
    // Only ones made BEFORE this one (two made at the same moment must not each take the other
    // off), and only the same building BY NAME as well as by address: two buildings that share
    // an address line ("Plaza Bldg A", "Plaza Bldg B") are not each other's (found by review, 10-01).
    if (r.id >= newId || (r.status !== "ready" && r.status !== "needs_owner")) return false;
    const i = r.statement ?? {};
    // TWO TIED TO BUILDINGS ARE THE SAME BUILDING BY ITS ID (g9b-propertyid): two "100 Main St" in two towns are two
    // buildings, and one's statement never takes the other's off. The month as the key below reads it.
    if (r.propertyId != null && propertyId != null) {
      const mine = statementKey(propertyId, periodLabel);
      return r.propertyId === propertyId && mine != null && statementKey(propertyId, i.periodLabel) === mine;
    }
    // The month and the address however they were written (Bug 248): "Oct 2026" is October 2026.
    // No key (no letter or digit in the address and the month): nothing to match by, so nothing is replaced.
    const mine = statementKey(address, periodLabel);
    return mine != null && statementKey(i.address, i.periodLabel) === mine && key(i.propertyName) === key(propertyName);
  });
  for (const r of earlier) {
    await rewriteDocument(businessId, r.id, { status: "withdrawn", withdrawnFrom: r.status, withdrawnAt: new Date() }, { links: { replaced_by: [newId] } });
    // Out of search too: a replaced statement is not quoted as the month's (Bug 249).
    await offTheSearch(businessId, r.id);
  }
  return earlier.map((r) => ({ id: r.id, title: r.title, financials: (r.statement?.financials ?? null) as Partial<ReportFinancials> | null }));
}

const INTAKE_JOB = "intake_read";
type IntakeRead = { kind: string; source: string; hint: string | null; fileName: string | null };

/** Reading what he sent, behind the chat: the same work on the first run and on one started again after a restart. */
async function readInBackground(read: IntakeRead): Promise<JobOutcome> {
  const result = await intakeFromSource(read.kind as IntakeKind, read.source, read.hint ?? undefined);
  if (!result) {
    throw new Error("I could not make sense of it. A cleaner export, or the key details pasted in, would work.");
  }
  const missing = (result as { missing?: string[] }).missing ?? [];
  return {
    message: missing.length
      ? `📑 Read ${read.fileName ?? "what you sent"}. I could not find ${missing.length} thing${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}.` // rule4-ok: names the upload when its file name is not given
      : `📑 Read ${read.fileName ?? "what you sent"}. Everything I needed is there.`, // rule4-ok: names the upload when its file name is not given
    result: result as Record<string, unknown>,
    notify: true,
  };
}
// A PAID READ NEVER STARTS AGAIN BY ITSELF (the owner, 10-23, L102): this read calls the model (intake.ts intakeFromSource), so a
// read cut by a restart is not registered to start again (jobs.ts startAgainWith); the recovery tells him, and he asks again.

/** A Library row as docWork.oldOpenLink reads a document. Pure. */
const oldOf = (d: { kind: unknown; status: unknown; heldUntilShared: boolean | null; sharedAt: Date | null; gateHeldUntilShared: boolean | null; releasedAt: Date | null }) => ({
  kind: d.kind, status: d.status, heldUntilShared: d.heldUntilShared, sharedAt: d.sharedAt, gateHeldUntilShared: d.gateHeldUntilShared, releasedAt: d.releasedAt,
});

export const deliverablesRouter = router({
  /** THE DOCUMENT BESIDE THE CHAT (documentPanel.ts): one paper's newest version, its fields with where each comes from, its earlier ones. */
  panel: protectedProcedure.input(z.object({ documentId: z.number().int().positive() })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business on this account." });
    const out = await (await import("./documentPanel")).panelOf(biz.id, input.documentId);
    if (!out) throw new TRPCError({ code: "NOT_FOUND", message: "That document is not among your documents." });
    return out;
  }),
  /** One field of the newest version edited (documentPanel.ts editField): the record it comes from changed, then a new version folds the old. */
  editField: protectedProcedure.input(z.object({
    documentId: z.number().int().positive(),
    position: z.number().int().min(0),
    words: z.string(),
    figure: z.object({ value: z.number(), unit: z.string().min(1), basis: z.string().min(1).optional() }).optional(),
  })).mutation(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business on this account." });
    return (await import("./documentPanel")).editField(biz.id, input, "edited in the document panel");
  }),
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    // The share link is built HERE, not on the client. The phone talks to whatever
    // address it found the server on (a laptop's LAN IP during a demo), and a client
    // that builds its own link would hand a prospect a URL that dies with the wifi.
    // appUrl, not publicUrl: publicUrl can be pointed at an ngrok host for Twilio.
    //
    // In dev, appUrl says localhost, and "localhost" ON A PHONE is the phone itself,
    // so every Open button dead-ended in Safari. The one address proven to work from
    // wherever the caller is standing is the one this very request arrived on.
    // parse-only: URL syntax
    const configured = ENV.appUrl.replace(/\/+$/, "");
    const reqHost = ctx.req.headers.host;
    // parse-only: URL syntax
    const base = /localhost|127\.0\.0\.1/.test(configured) && reqHost
      ? `${ctx.req.protocol ?? "http"}://${reqHost}`
      : configured;
    // A PART THAT COULD NOT BE READ IS NAMED ON EACH ROW (G8): never shown as no flags, no answer, no deal name.
    const notRead = partsNotRead("documents list", biz.id);
    const [docs, flags, answers, titles, stale, held, kinds] = await Promise.all([
      deliverableHeadlines(biz.id),
      notRead.part("the flags on documents", openReviewsOfKind(biz.id, ["flag_compliance", "flag_confidential"]), []),
      notRead.part("the owners' answers", reviewsOfKind(biz.id, ["client_feedback"]), []),
      notRead.part("the deal names", dealTitles(biz.id), new Map<number, string>()),
      // Which are out of date, why, and the sentence that makes each again (Improvement 6).
      // A check that could not be made is named on each row (below), never left as "not out of date".
      outOfDateChecked(biz.id),
      // Why each held document is held, in the gate's own words: the row said "private figure"
      // for every hold, a legal wording flag included (the review of 09-30).
      notRead.part("why documents are held", heldDocs(biz.id), []),
      // Each deal's stored kind, for the name of its paper (below).
      notRead.part("the kinds of deals", dealKinds(biz.id), new Map<number, string>()),
    ]);
    // The documents a send of is on record, for an old open link (docWork.oldOpenLink): unread, each old one stays his alone.
    const sent = docs.some((d) => oldOpenLink(oldOf(d))) ? await documentsSent(biz.id).catch((e: unknown) => {
      console.error(`[old link] biz=${biz.id}: sends could not be read, old links are said as his alone:`, (e as Error)?.message);
      return null;
    }) : null;
    const heldWhy = new Map<number, string>(held.map((h) => [h.id, h.kind === "availability_survey" && onlyUntilShared(h) ? ONLY_YOU_SAID : heldBecause(h)]));
    // The surveys held only until he sends or shares them, for the same line a letter and a packet carry (the desk, 10-15).
    const surveyOnlyYou = new Set(held.filter((h) => h.kind === "availability_survey" && onlyUntilShared(h)).map((h) => h.id));
    const flagged = new Map<number, number>();
    for (const f of flags) {
      if (f.subjectType === "deliverable" && f.subjectId) flagged.set(f.subjectId, (flagged.get(f.subjectId) ?? 0) + 1);
    }
    // Newest answer per document. The list is already newest first, so the first one wins.
    const answered = new Map<number, { decision: string | null; line: string; at: Date }>();
    for (const a of answers) {
      if (a.subjectType !== "deliverable" || !a.subjectId || answered.has(a.subjectId)) continue;
      answered.set(a.subjectId, { decision: a.decision ?? null, line: a.summary ?? "", at: a.createdAt });
    }
    return docs.map((d) => {
      return {
        id: d.id, kind: d.kind, title: d.title, status: d.status,
        slug: d.slug, createdAt: d.createdAt,
        address: d.address ?? null,
        // Which deal it is for, named on the card: "which deal is this LOI for" at a glance.
        dealId: d.dealId ? Number(d.dealId) : null,
        dealTitle: d.dealId ? titles.get(Number(d.dealId)) ?? null : null,
        // The form it was filled on and the tenancy it is for, so a shelf counts a form's own earlier drafts only (the
        // test lane's Flow 5, 10-14). Fields ADDED; the phone shows no earlier drafts.
        templateId: d.templateId ? Number(d.templateId) : null,
        tenancyId: d.tenancyId ? Number(d.tenancyId) : null,
        // THE PAPER'S NAME, BY ITS DEAL'S STORED KIND (the desk, 10-10): a purchase offer and a lease's letter are
        // both stored as "loi", so every list called a purchase offer a "Letter of intent". The words are the ones
        // the rest of a deal's paper uses (loiWork.ts paperOf). Null for every other kind of document and for a
        // letter with no deal, which a list names as it always did. A field ADDED; the phone was checked at its remote.
        paper: d.kind === "loi" && d.dealId && kinds.has(Number(d.dealId)) ? paperOf(kinds.get(Number(d.dealId))).title : null,
        blanks: Array.isArray(d.blanks) ? d.blanks.length : 0,
        shareUrl: `${base}/d/${d.slug}`,
        pdfUrl: `${base}/d/${d.slug}.pdf`,
        // Only a finished document can be put in front of its owner.
        ownerReviewUrl: d.status === "ready" ? `${base}${ownerReviewPath(d.slug)}` : null,
        ownerAnswer: answered.get(d.id) ?? null,
        flags: flagged.get(d.id) ?? 0,
        outOfDate: stale.stale.get(d.id) ?? null,
        // THE CHECK COULD NOT BE MADE (the desk, 10-10): `outOfDate` is null as when a document is current, so a
        // screen that has no word for this shows it as it did. A field ADDED; the phone was checked at its remote.
        outOfDateUnchecked: !stale.checked,
        // What could not be read for this list just now, in plain words (G8); empty when all was read. A field ADDED.
        unread: [...notRead.parts],
        heldWhy: d.status === "needs_owner" ? heldWhy.get(d.id) ?? "" : null,
        // A survey, letter or packet only he can open until he sends it or shares its link (the desk, 10-15). A field ADDED.
        onlyYou: d.status === "needs_owner" && surveyOnlyYou.has(d.id) ? ONLY_YOU_SAID
          : letterHeldUntilSent({ kind: d.kind, status: d.status, heldUntilShared: d.heldUntilShared, sharedAt: d.sharedAt }) ? onlyYouLine(d.kind)
          // And one made before the mark, still ready and never sent or shared (the owner's yes, 10-16).
          : oldOpenLink(oldOf(d)) && !(sent && (sent.ids.has(d.id) || sent.slugs.has(String(d.slug)))) ? onlyYouLine(d.kind) : null,
      };
    });
  }),

  /** Off the shelf, and back: the same helpers "delete that draft" and "bring it back" run. */
  withdraw: protectedProcedure
    .input(z.object({ id: z.number().int().positive(), restore: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      if (input.restore) await restoreDocument(biz.id, input.id);
      else await withdrawDocument(biz.id, input.id);
      return { ok: true };
    }),

  /**
   * The owner releases a held document from the Documents page: what "release it" does in the
   * chat (docWork.releaseDocument). His own press, on his own document, and only one that is held.
   */
  release: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const doc = (await heldDocs(biz.id)).find((d) => d.id === input.id);
      if (!doc) throw new TRPCError({ code: "NOT_FOUND", message: "That document is not held, so there is nothing to release." });
      // A filled form with an empty blank is not released (L104): the same sentence as the chat's, each blank named.
      const why = await releaseDocument(biz.id, doc, ctx.user.id).catch((e: unknown) => {
        if (e instanceof BlanksLeft) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `${e.message} Nothing was released.` });
        throw e;
      });
      return { ok: true, why };
    }),

  /** A finished document's facts, so "make another like this" starts from them. */
  inputsOf: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const doc = (await getDeliverablesByBusinessId(biz.id)).find((d) => d.id === input.id);
      if (!doc) throw new TRPCError({ code: "NOT_FOUND", message: "That document is gone." });
      // Its values from their typed columns and rows, in the shape the form takes them (documentValues.ts inputsView).
      const inputs = (await documentInputs(biz.id, [doc])).get(doc.id) ?? {};
      return { kind: doc.kind, title: doc.title, inputs };
    }),

  /**
   * What changed since the draft before this one (Improvement 4): the document's panel marks
   * each field that moved. By id, or by the slug of its link. Null when there is none earlier.
   */
  changesSince: protectedProcedure
    .input(z.object({ id: z.number().int().positive().optional(), slug: z.string().max(80).optional() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      return changesSinceLastDraft(biz.id, input);
    }),

  /** Compose an offering memorandum. Facts in, document out, nothing invented. */
  createOfferingMemorandum: protectedProcedure
    .input(z.object({
      propertyName: z.string().trim().min(1).max(160),
      address: z.string().trim().min(4).max(240),
      askingPrice: z.number().nonnegative().optional().nullable(),
      buildingSf: z.number().nonnegative().optional().nullable(),
      landSf: z.number().nonnegative().optional().nullable(),
      occupancyPct: z.number().min(0).max(100).optional().nullable(),
      grossScheduledIncome: z.number().nonnegative().optional().nullable(),
      expenseRecoveries: z.number().nonnegative().optional().nullable(),
      operatingExpenses: z.number().nonnegative().optional().nullable(),
      tenants: z.array(tenantSchema).optional(),
      capitalImprovements: z.array(capexSchema).optional(),
      photoAssetIds: z.array(z.number()).optional(),
      notes: z.string().trim().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const slug = documentSlug("offering_memorandum", input.propertyName);
      const row = await fileDocument({
        businessId: biz.id,
        kind: "offering_memorandum",
        title: input.propertyName,
        status: "draft",
        slug,
      }, { memorandum: input });

      try {
        const sections = await composeOfferingMemorandum(workerView(biz), input as OMInputs);
        const gate = await publishDeliverable({ outbound: true,
          businessId: biz.id, deliverableId: row.id, sections: sections as never,
          checkText: (sections as { checkText?: string }).checkText ?? "",
        });
        // Searchable the moment it exists. A document the realtor cannot ask about is
        // a document they have to go and open.
        void indexChunks(biz.id, splitIntoChunks(flattenSections(sections)).map((text, ord) => ({
          sourceType: "deliverable" as const, sourceId: row.id, ord, label: row.title, text,
        }))).catch((e) => backgroundWriteFailed("indexing the document for search", e));
        void sendPush(biz.id, {
          title: "Your document is ready",
          body: readyLine(row.title, gate),
          data: { tab: "files", pane: "documents", deliverableId: row.id },
        }).catch((e) => backgroundWriteFailed("the phone notification", e));
        await insertFeedItem({
          businessId: biz.id,
          feedType: "task_update",
          agentType: agentTypeFor("offering_memorandum"),
          content: `📄 Drafted an offering memorandum for ${input.propertyName}. Review it before you send it.`,
          metadata: { link: documentLink(row.id), cta: "Open the document", deliverableId: row.id },
        } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
        return { id: row.id, slug, status: statusFrom(gate), confidentiality: gate.confidentiality ?? null };
      } catch (e: any) {
        await updateDeliverable(biz.id, row.id, { status: "failed" } as any).catch((e) => backgroundWriteFailed("marking the document as failed", e));
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.message ?? "Could not compose the document." }); // rule4-ok: an error's own message, not a record value
      }
    }),

  /** The tenant-rep survey: the broker's own availability data, presented as theirs. */
  createAvailabilitySurvey: protectedProcedure
    .input(z.object({
      title: z.string().trim().max(120).optional().nullable(),
      presentedBy: z.string().trim().max(120).optional().nullable(),
      criteria: z.string().trim().optional().nullable(),
      properties: z.array(z.object({
        address: z.string().trim().min(4).max(240),
        status: z.string().trim().optional().nullable(),
        propertyDescription: z.string().trim().optional().nullable(),
        notes: z.string().trim().optional().nullable(),
        spaces: z.array(z.object({
          label: z.string().trim().min(1).max(80),
          sfMin: z.number().nonnegative().optional().nullable(),
          sfMax: z.number().nonnegative().optional().nullable(),
          rate: z.string().trim().optional().nullable(),
          maxContiguousSf: z.number().nonnegative().optional().nullable(),
          leaseType: z.string().trim().optional().nullable(),
          dateAvailable: z.string().trim().optional().nullable(),
          serviceType: z.string().trim().optional().nullable(),
          // The basis the Services word quotes, typed at import (the listing's leaseBasis); kept through an edit.
          basis: z.string().trim().optional().nullable(),
          description: z.string().trim().optional().nullable(),
        })),
      })).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const title = input.title?.trim() || "Properties for Lease";
      const slug = documentSlug("availability_survey", title);
      const row = await fileDocument({
        businessId: biz.id, kind: "availability_survey", title,
        status: "draft", slug,
      }, { survey: { presentedBy: input.presentedBy ?? null, criteria: input.criteria ?? null, properties: input.properties } });

      try {
        // Its figures by Postgres, from the survey as just filed (L43+).
        const figures = await (await import("./documentFigures")).surveyFigures(biz.id, row.id);
        const sections = await composeAvailabilitySurvey(workerView(biz), input as SurveyInputs, figures);
        // Only he can open it until he sends it or shares its link (the desk, 10-14), as one made in chat.
        const gate = await publishDeliverable({ outbound: true, heldUntilShared: true,
          businessId: biz.id, deliverableId: row.id, sections: sections as never,
          checkText: (sections as { checkText?: string }).checkText ?? "",
        });
        // Searchable the moment it exists. A document the realtor cannot ask about is
        // a document they have to go and open.
        void indexChunks(biz.id, splitIntoChunks(flattenSections(sections)).map((text, ord) => ({
          sourceType: "deliverable" as const, sourceId: row.id, ord, label: row.title, text,
        }))).catch((e) => backgroundWriteFailed("indexing the document for search", e));
        void sendPush(biz.id, {
          title: "Your document is ready",
          body: readyLine(row.title, gate),
          data: { tab: "files", pane: "documents", deliverableId: row.id },
        }).catch((e) => backgroundWriteFailed("the phone notification", e));
        await insertFeedItem({
          businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("availability_report"),
          content: `📄 Put together an availability survey (${sections.summary.propertyCount} properties, ${sections.summary.spaceCount} spaces). Review before you send it.`,
          metadata: { link: documentLink(row.id), cta: "Open the survey", deliverableId: row.id },
        } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
        // The line his screens show for a survey only he can see (a field ADDED; web and phone read it).
        const onlyYou = !gate.confidentiality?.needsOwner && !gate.legalHold;
        return { id: row.id, slug, status: statusFrom(gate), confidentiality: gate.confidentiality ?? null, heldLine: onlyYou ? ONLY_YOU_SAID : null };
      } catch (e: any) {
        await updateDeliverable(biz.id, row.id, { status: "failed" } as any).catch((e) => backgroundWriteFailed("marking the document as failed", e));
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.message ?? "Could not compose the survey." }); // rule4-ok: an error's own message, not a record value
      }
    }),

  /**
   * INTAKE, the broker's own material becomes a structured draft.
   *
   * Accepts a file (rent roll spreadsheet, CoStar export, PDF) and/or pasted or
   * transcribed text. Returns the extracted inputs plus the fields we could NOT
   * find, so the owner fixes six blanks instead of typing sixty. Deliberately does
   * NOT create the deliverable: he confirms first, then calls create.
   */
  intake: protectedProcedure
    .input(z.object({
      kind: z.enum(["offering_memorandum", "availability_survey", "flyer", "bov", "property_report"]),
      fileName: z.string().trim().max(200).optional(),
      mimeType: z.string().trim().max(120).optional(),
      contentBase64: z.string().max(MAX_DOCUMENT_BASE64_CHARS).optional(),
      /** Pasted text, a voice transcript, or the owner's own notes. */
      text: z.string().trim().max(60_000).optional(),
      hint: z.string().trim().optional(),
      /** A file already uploaded (sent in chat, or in Settings), read from its stored text. */
      documentId: z.number().int().positive().optional(),
      /** Run behind the chat instead of holding it open. Used for file drops. */
      background: z.boolean().optional(),
      /** The chat open on his screen (tracker 21-25 T5): the read runs in it, so what it saves lists there. */
      threadId: z.number().int().min(0).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      let source = input.text?.trim() ?? "";

      if (input.documentId) {
        const stored = await getBusinessDocumentOf(biz.id, input.documentId);
        if (!stored) throw new TRPCError({ code: "NOT_FOUND", message: "That file is gone. Send it again." });
        source = [source, stored.extractedText ?? ""].filter(Boolean).join("\n\n");
      }

      if (input.contentBase64 && input.fileName) {
        // ONE UPLOAD DOOR (G3.14b, 10-17): a file sent here is stored, indexed and named by the same door every upload
        // takes (business.addDocument: its checks, its one stored text, the same file kept once), then read from that
        // stored text by its id, as a file sent in chat is. This read its own copy and kept nothing, so the file was
        // never on file, never searchable, and its text was read a second way.
        const { appRouter } = await import("../../routers");
        const up = await appRouter.createCaller(ctx).business.addDocument({ fileName: input.fileName, mimeType: input.mimeType, contentBase64: input.contentBase64, held: true });
        const stored = await getBusinessDocumentOf(biz.id, up.id);
        if (!stored) throw new TRPCError({ code: "NOT_FOUND", message: `${input.fileName} could not be read back just now. Send it again.` });
        source = [source, stored.extractedText ?? ""].filter(Boolean).join("\n\n");
      }

      if (!source.trim()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Send a file or some text to work from." });
      }

      /**
       * Reading a long document takes fifteen to forty five seconds. Waiting for it holds
       * the chat turn open, which either times out or leaves the owner looking at a
       * frozen box, and both read as broken rather than as slow.
       *
       * `background` is opt-in so the existing caller, which awaits the facts and then
       * shows them, keeps working exactly as it did. A file drop uses the background
       * lane; a quick paste does not need to.
       */
      if (input.background) {
        const what = input.fileName ? `Reading ${input.fileName}` : "Reading what you sent";
        // What it takes to read it again if a restart cuts it (Improvement 87): kept on the job's row, and gone from it when the job ends.
        // Only as much of the text as the reading itself takes: a 15 MB file's whole text was kept on the row and rewritten at every beat.
        const read = { kind: input.kind as string, source, hint: input.hint ?? null, fileName: input.fileName ?? null };
        const job = await runInBackground(biz.id, "intake", what, () => readInBackground(read), { name: INTAKE_JOB, args: { ...read, source: keptForRerun(source) } }, input.threadId != null ? { thread: input.threadId } : {});
        // Their words, about their document, not about our architecture.
        return { queued: true as const, jobId: job.id, message: `${what}. I'll come back when it's done.` };
      }

      const result = await intakeFromSource(input.kind as IntakeKind, source, input.hint);
      if (!result) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "I couldn't make sense of that source. Try a cleaner export, or paste the key details.",
        });
      }
      return result;
    }),

  /**
   * The reports he sent with his last message with files, as they are read in the background
   * (reportBatch.ts): each file's state (waiting, reading N of T, done, failed with its error), the
   * line for the top of the panel, and whether all are finished. Null when there is none to show.
   * The web opens its right-hand panel from this; the phone reads the same shape.
   *
   * A LOOK THAT FAILS IS NEVER ANSWERED AS NONE (the desk, 10-10): the answer is the view last given, with one
   * field more (`notRefreshed`), so a screen keeps what it had. Only when this process has no view to give does
   * the request fail, in a plain line; the web and the phone each keep what they show when a request fails.
   */
  /**
   * THIS CHAT'S FILES AND THEIR READS (the owner's top priority, 10-21): every file sent in this conversation, each with where
   * its read stands and what is saved, from the stored rows (reportBatch.ts chatReadsView). The web's panel and the card under
   * the answer read it; it never shows another chat's files. Null when the chat has sent none.
   */
  chatReads: protectedProcedure.input(z.object({ thread: z.number().int().min(0) })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    const batch = await import("./reportBatch");
    try {
      return await batch.chatReadsView(biz.id, input.thread);
    } catch (e) {
      if (!(e instanceof batch.LookNotRead)) throw e;
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Where your files stand could not be read just now." });
    }
  }),
  /**
   * ONE UPLOAD AS A WORKBOOK (phase 9, the owner's yes 10-22; uploadWorkbook.ts): its Summary, Listings and Properties, read from
   * the rows that upload saved. The web's right panel and the phone's table read it. A read that fails says so.
   */
  uploadWorkbook: protectedProcedure.input(z.object({ documentId: z.number().int().positive() })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
    const wb = await import("./uploadWorkbook");
    const { withBusinessScope } = await import("../../tenant");
    try {
      return await withBusinessScope(biz.id, () => wb.uploadWorkbook(biz.id, input.documentId));
    } catch (e) {
      if (e instanceof wb.UploadNotFound) throw new TRPCError({ code: "NOT_FOUND", message: "That file is not on this account." });
      console.error(`[upload-workbook] biz=${biz.id} upload=${input.documentId} not read: ${(e as Error)?.message ?? e}`);
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The table could not be read just now." });
    }
  }),
  /** His uploads with saved spaces, newest first: the Library's Uploads shelf, each opened as its workbook. */
  uploadTables: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const { withBusinessScope } = await import("../../tenant");
    try {
      return await withBusinessScope(biz.id, async () => (await import("./uploadWorkbook")).uploadsWithTables(biz.id));
    } catch (e) {
      console.error(`[upload-workbook] biz=${biz.id} uploads not read: ${(e as Error)?.message ?? e}`);
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Your uploads could not be read just now." });
    }
  }),
  /**
   * THE PHONE'S DOWNLOAD (uploadWorkbookRoute.ts): the path of one upload's spreadsheet with a key good for 15 minutes, for the
   * phone's browser, where its sign-in does not travel; the phone puts its own server address in front. The upload must be
   * this account's.
   */
  workbookLink: protectedProcedure.input(z.object({ documentId: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
    const { uploadOnFile } = await import("./uploadWorkbook");
    const { withBusinessScope } = await import("../../tenant");
    if (!(await withBusinessScope(biz.id, () => uploadOnFile(biz.id, input.documentId)))) throw new TRPCError({ code: "NOT_FOUND", message: "That file is not on this account." });
    const { workbookKey } = await import("./uploadWorkbookRoute");
    const { workbookHref } = await import("../../../shared/workbook");
    return { path: workbookHref(input.documentId, await workbookKey(ctx.user.id, input.documentId)) };
  }),
  reportReads: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    const batch = await import("./reportBatch");
    try {
      return await batch.reportBatchView(biz.id);
    } catch (e) {
      if (!(e instanceof batch.LookNotRead)) throw e;
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Where your reports stand could not be read just now." });
    }
  }),

  /** What is running behind the chat, so the owner sees it rather than wonders. */
  jobs: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const { recentJobs } = await import("../../jobs");
    return (await recentJobs(biz.id)).map((j) => ({
      id: j.id, kind: j.kind, label: j.label, status: j.status,
      error: j.error, startedAt: j.startedAt, finishedAt: j.finishedAt,
    }));
  }),

  /** The listing-winning document. Every figure computed; never called an appraisal. */
  createBov: protectedProcedure
    .input(z.object({
      propertyName: z.string().trim().min(1).max(160),
      address: z.string().trim().min(4).max(240),
      ownerName: z.string().trim().max(160).optional().nullable(),
      propertyType: z.string().trim().max(60).optional().nullable(),
      buildingSf: z.number().nonnegative().optional().nullable(),
      landSf: z.number().nonnegative().optional().nullable(),
      yearBuilt: z.string().trim().max(20).optional().nullable(),
      occupancyPct: z.number().min(0).max(100).optional().nullable(),
      tenantCount: z.number().nonnegative().optional().nullable(),
      grossScheduledIncome: z.number().nonnegative().optional().nullable(),
      expenseRecoveries: z.number().nonnegative().optional().nullable(),
      otherIncome: z.number().nonnegative().optional().nullable(),
      operatingExpenses: z.number().nonnegative().optional().nullable(),
      capRates: z.array(z.number().min(0.1).max(30)).optional().nullable(),
      comps: z.array(compSchema).optional(),
      assumptions: z.object({
        vacancyPct: z.number().min(0).max(50).optional(),
        managementPct: z.number().min(0).max(20).optional(),
        reservesPerSf: z.number().min(0).max(20).optional(),
      }).optional().nullable(),
      noiBasis: z.enum(["in_place", "stabilized", "pro_forma"]).optional().nullable(),
      effectiveDate: z.string().trim().max(20).optional().nullable(),
      recommendedListPrice: z.number().nonnegative().optional().nullable(),
      listPriceRationale: z.string().trim().optional().nullable(),
      notes: z.string().trim().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const slug = documentSlug("bov", input.propertyName);
      const row = await fileDocument({
        businessId: biz.id, kind: "bov", title: input.propertyName,
        status: "draft", slug,
      }, { valuation: input as BOVInputs });

      try {
        const sections = await composeBov(workerView(biz), input as BOVInputs);
        if (!sections) {
          await updateDeliverable(biz.id, row.id, { status: "failed" } as any);
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "I can't value this yet. I need either income and a cap rate, or comparable sales, before I'll put a number on it.",
          });
        }
        const gate = await publishDeliverable({
          businessId: biz.id, deliverableId: row.id, sections: sections as never,
          checkText: (sections as { checkText?: string }).checkText ?? "",
          legalFlags: (sections as { legalFlags?: never[] }).legalFlags ?? [],
        });
        // Searchable the moment it exists. A document the realtor cannot ask about is
        // a document they have to go and open.
        void indexChunks(biz.id, splitIntoChunks(flattenSections(sections)).map((text, ord) => ({
          sourceType: "deliverable" as const, sourceId: row.id, ord, label: row.title, text,
        }))).catch((e) => backgroundWriteFailed("indexing the document for search", e));
        void sendPush(biz.id, {
          title: "Your document is ready",
          body: readyLine(row.title, gate),
          data: { tab: "files", pane: "documents", deliverableId: row.id },
        }).catch((e) => backgroundWriteFailed("the phone notification", e));
        await insertFeedItem({
          businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("opinion_of_value"),
          content: `📊 Prepared an opinion of value for ${input.propertyName}: ${sections.cover.valueLine}. Review it before it goes to the owner.`,
          metadata: { link: documentLink(row.id), cta: "Open the opinion", deliverableId: row.id },
        } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
        return {
          id: row.id, slug, status: statusFrom(gate),
          valueRange: sections.valueRange,
          confidentiality: gate.confidentiality ?? null,
        };
      } catch (e: any) {
        if (e instanceof TRPCError) throw e;
        await updateDeliverable(biz.id, row.id, { status: "failed" } as any).catch((e) => backgroundWriteFailed("marking the document as failed", e));
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.message ?? "Could not prepare the opinion." }); // rule4-ok: an error's own message, not a record value
      }
    }),

  /** One page. The Gamma replacement, and the highest-frequency document of the week. */
  createFlyer: protectedProcedure
    .input(z.object({
      propertyName: z.string().trim().min(1).max(160),
      address: z.string().trim().min(4).max(240),
      purpose: z.enum(["for_lease", "for_sale"]).optional().nullable(),
      askingPrice: z.string().trim().max(60).optional().nullable(),
      availableSf: z.string().trim().max(60).optional().nullable(),
      propertyType: z.string().trim().max(60).optional().nullable(),
      features: z.array(z.string().trim().min(1).max(120)).optional(),
      highlights: z.array(z.object({
        label: z.string().trim().min(1).max(40),
        value: z.string().trim().min(1).max(80),
      })).optional(),
      photoAssetIds: z.array(z.number()).optional(),
      contactName: z.string().trim().max(120).optional().nullable(),
      contactPhone: z.string().trim().max(40).optional().nullable(),
      contactEmail: z.string().trim().max(200).optional().nullable(),
      licenseNumber: z.string().trim().max(40).optional().nullable(),
      notes: z.string().trim().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const slug = documentSlug("flyer", input.propertyName);
      const row = await fileDocument({
        businessId: biz.id, kind: "flyer", title: input.propertyName,
        status: "draft", slug,
      }, { flyer: input as FlyerInputs });

      try {
        const sections = await composeFlyer(workerView(biz), input as FlyerInputs);
        // The headline and blurb written for it, read back when it is made again (draftChanges.ts withCopy).
        await writeDocumentValues(biz.id, row.id, { flyer: { headline: sections.headline, blurb: sections.blurb } });
        const gate = await publishDeliverable({ outbound: true,
          businessId: biz.id, deliverableId: row.id, sections: sections as never,
          checkText: (sections as { checkText?: string }).checkText ?? "",
        });
        // Searchable the moment it exists. A document the realtor cannot ask about is
        // a document they have to go and open.
        void indexChunks(biz.id, splitIntoChunks(flattenSections(sections)).map((text, ord) => ({
          sourceType: "deliverable" as const, sourceId: row.id, ord, label: row.title, text,
        }))).catch((e) => backgroundWriteFailed("indexing the document for search", e));
        void sendPush(biz.id, {
          title: "Your document is ready",
          body: readyLine(row.title, gate),
          data: { tab: "files", pane: "documents", deliverableId: row.id },
        }).catch((e) => backgroundWriteFailed("the phone notification", e));
        const flags = gate.flags;
        await insertFeedItem({
          businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("property_flyer"),
          content: flags
            ? `📄 Made a flyer for ${input.propertyName}. ${flags} thing(s) to look at before it goes out.`
            : `📄 Made a flyer for ${input.propertyName}. Compliance check came back clean.`,
          metadata: { link: documentLink(row.id), cta: "Open the flyer", deliverableId: row.id },
        } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
        return { id: row.id, slug, status: statusFrom(gate), confidentiality: gate.confidentiality ?? null };
      } catch (e: any) {
        await updateDeliverable(biz.id, row.id, { status: "failed" } as any).catch((e) => backgroundWriteFailed("marking the document as failed", e));
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: e?.message ?? "Could not make the flyer." }); // rule4-ok: an error's own message, not a record value
      }
    }),

  /**
   * The monthly landlord report, the only document in the set that RECURS. Twelve times
   * a year per property, for ever, currently assembled by hand out of exports and a
   * spreadsheet. Every figure is computed from the rows supplied; the model writes the
   * covering paragraph and nothing else.
   */
  createLandlordReport: protectedProcedure
    .input(z.object({
      /** The building on file it is for, by id (g9b-propertyid). Without it the statement is not tied to a building. */
      propertyId: z.number().int().positive().optional().nullable(),
      propertyName: z.string().trim().min(1).max(160),
      address: z.string().trim().min(4).max(240),
      periodLabel: z.string().trim().min(3).max(60),
      landlordName: z.string().trim().max(160).optional().nullable(),
      managerName: z.string().trim().max(160).optional().nullable(),
      units: z.array(z.object({
        unit: z.string().trim().min(1).max(40),
        tenant: z.string().trim().max(160).optional().nullable(),
        rentDue: z.number().nonnegative().optional().nullable(),
        rentPaid: z.number().nonnegative().optional().nullable(),
        leaseExpiry: z.string().trim().max(40).optional().nullable(),
        status: z.string().trim().max(24).optional().nullable(),
      })).optional(),
      otherIncome: z.array(z.object({
        label: z.string().trim().min(1).max(120), amount: z.number(),
        date: z.string().trim().max(40).optional().nullable(),
      })).optional(),
      expenses: z.array(z.object({
        label: z.string().trim().min(1).max(120), amount: z.number(),
        date: z.string().trim().max(40).optional().nullable(),
      })).optional(),
      repairs: z.array(z.object({
        date: z.string().trim().max(40).optional().nullable(),
        description: z.string().trim().min(1),
        cost: z.number().nonnegative().optional().nullable(),
        vendor: z.string().trim().max(120).optional().nullable(),
      })).optional(),
      maintenance: z.array(z.object({
        description: z.string().trim().min(1),
        urgency: z.enum(["urgent", "soon", "routine"]).optional().nullable(),
        estimate: z.number().nonnegative().optional().nullable(),
      })).optional(),
      managementFeePct: z.number().min(0).max(100).optional().nullable(),
      managementFeeFlat: z.number().nonnegative().optional().nullable(),
      openingBalance: z.number().optional().nullable(),
      notes: z.string().trim().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      try { return await fileLandlordReport(biz, input as LandlordReportInputs, input.propertyId ?? null); }
      catch (e: unknown) { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: (e as { message?: string })?.message ?? "Could not build the report." }); } // rule4-ok: an error's own message, not a record value
    }),
});

/**
 * AN OWNER STATEMENT MADE AND FILED (the desk's form, and owner_statement in chat from his records; the T4 questions,
 * 10-13): composed, published through the gate, searchable, an earlier one for the same building and month replaced and
 * kept. A failure marks it failed and is thrown.
 */
export async function fileLandlordReport(biz: NonNullable<Awaited<ReturnType<typeof getBusinessByUserId>>>, input: LandlordReportInputs,
  /** The building it is for, by id (g9b-propertyid): the portfolio, an owner's page and a lender packet count it by this. Null: not tied to a building. */
  propertyId: number | null) {
  const title = `${input.propertyName}: ${input.periodLabel}`;
  const slug = documentSlug("property_report", title);
  const { propertyId: _onBuilding, ...asGiven } = input as LandlordReportInputs & { propertyId?: number | null };
  const row = await fileDocument({
    businessId: biz.id, kind: "property_report", title,
    status: "draft", slug, propertyId,
  }, { statement: asGiven });

  try {
    const sections = await composeLandlordReport(workerView(biz), input as LandlordReportInputs);
    // Its figures as computed, read by the portfolio, an owner's page and the statement made again (typed, step 6).
    await writeDocumentValues(biz.id, row.id, { statement: { financials: sections.financials } });
    const gate = await publishDeliverable({
      businessId: biz.id, deliverableId: row.id, sections: sections as never,
      checkText: (sections as { checkText?: string }).checkText ?? "",
    });
    // Searchable the moment it exists. A document the realtor cannot ask about is
    // a document they have to go and open.
    void indexChunks(biz.id, splitIntoChunks(flattenSections(sections)).map((text, ord) => ({
      sourceType: "deliverable" as const, sourceId: row.id, ord, label: row.title, text,
    }))).catch((e) => backgroundWriteFailed("indexing the document for search", e));
    void sendPush(biz.id, {
      title: "Your document is ready",
      body: readyLine(title, gate),
      data: { tab: "files", pane: "documents", deliverableId: row.id },
    }).catch((e) => backgroundWriteFailed("the phone notification", e));
    const f = sections.financials;
    // MADE AGAIN, IT REPLACES THE EARLIER ONE FOR THAT BUILDING AND MONTH (Bug 228). The
    // earlier statement is kept, off the shelf and marked as replaced, never deleted; and
    // what differs between the two is said, the fee first. Only once this one is made: a
    // statement that failed replaces nothing. And earlier ones that could not be read or taken off are THROWN (G8):
    // this one is marked failed below, never left on the shelf beside them as the month's second statement.
    const replaced = await replaceEarlierStatements(biz.id, row.id, input.address, input.periodLabel, input.propertyName, propertyId);
    const changed = replaced.length ? statementChanges(replaced[0].financials, f) : [];
    const many = replaced.length > 1;
    // Named by its own title and id; what happens to it and to its link; and, when this one
    // is held for his yes, that nothing is counted for the month until he releases it.
    const replacedNote = replaced.length
      ? `This replaces ${many ? `${replaced.length} statements` : "the statement"} made earlier (${replaced.map((r) => `"${r.title}" #${r.id}`).join(", ")}): ${many ? "they are" : "it is"} kept as replaced, no longer counted, and ${many ? "their links no longer open" : "its link no longer opens"}. `
        + (statusFrom(gate) === "needs_owner" ? `This one is held for your yes, so no statement is counted for ${input.periodLabel} at this building until you release it. ` : "")
        + `${many ? `Against the newest of them (#${replaced[0].id}): ` : ""}${changed.length ? changed.join(" ") : "No figure changed."}`
      : null;
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("monthly_landlord_report"),
      content: `📊 ${input.periodLabel} report for ${input.propertyName} is ready. ${
        f.arrears > 0 ? `${f.arrears.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })} is still outstanding.` : "Everything was collected."
      }${replacedNote ? ` ${replacedNote}` : ""}`,
      metadata: { link: documentLink(row.id), cta: "Open the report", deliverableId: row.id },
    } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    return {
      id: row.id, slug, status: statusFrom(gate),
      financials: sections.financials, missing: sections.missing,
      confidentiality: gate.confidentiality ?? null,
      replaced: replaced.map((r) => ({ id: r.id, title: r.title })), replacedNote,
    };
  } catch (e: unknown) {
    await updateDeliverable(biz.id, row.id, { status: "failed" } as never).catch((e) => backgroundWriteFailed("marking the document as failed", e));
    throw e;
  }
}
