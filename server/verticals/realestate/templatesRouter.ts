/**
 * The firm's own forms: uploaded once, filled for ever after.
 *
 * Upload discovers the blanks and guesses what each one wants. The guess is shown back to
 * the owner and is correctable, because one person writing one template over several
 * years produces several conventions and no parser gets them all right first time.
 */
import { optionalRead } from "../../notRead";
import { backgroundWriteFailed } from "../../notRead";
import { TRPCError } from "@trpc/server";
import { agentTypeFor } from "../../../shared/workOwners";
import { z } from "zod";
import { protectedProcedure, router } from "../../_core/trpc";
import { renameTemplate } from "./docWork";
import { getBusinessByUserId, getBusinessDocumentOf, getDb, insertFeedItem } from "../../db";
import { addTemplate, removeTemplate, templateRow, templateRows, writeTemplate } from "./entities/template";
import { isStorageConfigured, storagePut } from "../../storage";
import { formBytes, printedBlanks, textOf } from "../../templates/docx";
import { MapNotConfirmed, NoBlanksPlaced } from "./generate";
import { mapPlaceholders, type MappedPlaceholder } from "../../templates/mapping";
import { TENANCY_FIELD_LABELS, isTenancyTemplateKind } from "./tenancyLetter";
import { packageForBusiness } from "../../domains/registry";
import { generateLetter, TENANT_OVERRIDE } from "../../verticals/realestate/generate";
import { extractDocumentText } from "../../documents";
import { FORMS_PAGE } from "../../../shared/newDocument";
import { MAX_DOCUMENT_BASE64_CHARS } from "../../../shared/fileSize";
import { applicationFromFields, type ReadApplication } from "./application";
import { LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS } from "./dealTerms";
import { checkedAtUpload, readFormAtUpload } from "./formCheck";
import { formLists } from "../../../shared/formBlanks";

/** The fields that come from the records rather than the negotiated terms. */
const CONTEXT_LABELS: Record<string, string> = {
  $clientName: "Client / tenant name",
  $propertyAddress: "Property address",
  $suite: "Suite",
  $landlordName: "Landlord / seller name",
  $brokerName: "Your firm",
  $agentAddress: "Your firm's address",
  $agentPhone: "Your firm's phone",
  $agentEmail: "Your firm's email",
  $today: "Today's date",
};

/**
 * What a lease can take from an application. Only facts about the tenancy itself: who,
 * which unit, from when. Income and employer are for the decision, and belong in the
 * summary, not in the lease.
 */
export function leaseValuesFromApplication(read: ReadApplication): Array<{ field: string; label: string; value: string }> {
  const by = new Map(read.fields.map((f) => [f.key, f.value]));
  const out: Array<{ field: string; label: string; value: string }> = [];
  const put = (field: string, label: string, v: string | undefined) => { if (v) out.push({ field, label, value: v }); };
  put("$clientName", CONTEXT_LABELS.$clientName, by.get("applicantName"));
  put("premises", LEASE_FIELD_LABELS.premises, by.get("desiredUnit"));
  put("rentalCommencement", LEASE_FIELD_LABELS.rentalCommencement, by.get("moveInDate"));
  return out;
}

/**
 * The lease-from-application screens send the applicant under "$clientName" and label it
 * "Tenant name". The applicant IS the tenant, whichever side the deal is on, so it goes to
 * the letter as the tenant (Bug 179's reader: on a listing it filled the "Client" blank and
 * left the "Tenant" blank empty). Pure.
 */
export function applicantAsTenant(overrides: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!overrides || !("$clientName" in overrides)) return overrides;
  const { $clientName, ...rest } = overrides;
  return { ...rest, [TENANT_OVERRIDE]: $clientName };
}

// The six tenant notices after the first two (New feature 75): each filled from a tenancy, as the late notice is.
const KINDS = ["loi_lease", "loi_purchase", "loi", "lease", "listing_agreement", "rep_agreement", "late_notice", "renewal_offer", "rent_increase", "entry_notice", "default_notice", "option_reminder", "estoppel", "move_out", "other"] as const;
/** Word documents only. A PDF cannot be filled in without rebuilding it, which would
 *  lose the letterhead this whole feature exists to preserve. */
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** What the owner needs in order to answer, rather than a count they cannot act on. */
const describeUndecided = (u: Array<{ rule: string; missing: string[] }>): string =>
  u.map((x) => `${x.rule} (needs ${x.missing.join(", ")})`).join("; ");

export const templatesRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    // Each form with how many of its blanks his records fill now, by the fill run dry (L147, loiWork.ts formFillsNow).
    const { formFillsNow } = await import("./loiWork");
    return Promise.all((await templateRows(biz.id)).map(async (t) => ({ ...t, fillsNow: await formFillsNow(biz.id, t.id).catch((e) => optionalRead("formFillsNow (an empty answer is used in its place)", e) ?? null) })));
  }),

  upload: protectedProcedure
    .input(z.object({
      name: z.string().trim().min(2).max(200),
      kind: z.enum(KINDS).optional(),
      fileName: z.string().trim().min(3).max(300),
      /** Base64 of the .docx. */
      contentBase64: z.string().min(100),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      const db = await getDb();
      if (!biz || !db) throw new TRPCError({ code: "NOT_FOUND" });
      if (!isStorageConfigured()) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Your form could not be saved just now. Try again in a moment." });
      }
      // parse-only: file name / extension / MIME
      if (!/\.docx$/i.test(input.fileName)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "A form has to be a Word file. A PDF cannot be filled in without rebuilding it, which would lose your letterhead.",
        });
      }

      const bytes = Buffer.from(input.contentBase64, "base64");
      // Which field each blank is, is Claude's reading, passed the first time the template is
      // used to draft and stored on it (the owner, 10-05); nothing is placed by a blank's words.
      let placeholders: MappedPlaceholder[];
      try {
        // A late-rent notice and a renewal offer are about a TENANCY: their blanks are read with
        // a tenancy's words (tenant, amount due, pay by, new rent), not a deal's.
        // Opened to prove it is a Word file. Which field each blank is, is named by Claude when it first fills it
        // (blanks), and kept on it from then on (the audit, 10-05): no field is placed by a pattern.
        // EACH PRINTED BLANK IS KEPT AS ONE PLACE NOW (the owner's FIX3, 10-31, F1): a run the form prints as a blank, bracketed or
        // underscored (docx.ts printedBlanks), with the words that make it one place and the label it sits under. Which field each
        // is stays Claude's reading or his own: none is set here.
        placeholders = printedBlanks(textOf(formBytes(bytes))).map((b) => ({ token: b.token, part: b.part, label: b.part, rowLabel: b.rowLabel, field: null }));
      } catch {
        throw new TRPCError({ code: "BAD_REQUEST", message: "That file could not be opened as a Word document." });
      }

      const { key } = await storagePut(
        `templates/${biz.id}/${input.fileName}`, bytes, DOCX, { bucket: process.env.SUPABASE_DOCS_BUCKET || "business-documents" },
      );

      const row = await addTemplate(biz.id, {
        name: input.name, kind: input.kind ?? "other",
        fileName: input.fileName, fileKey: key, placeholders,
      } as never);

      // THE FORM CHECK AT UPLOAD (formCheck.ts), where it is on: the form is read now, in one unattended turn, and
      // the upload answers when its blanks are kept. A read that does not land leaves the form on file as before,
      // and he is told so.
      const checking = checkedAtUpload(row.kind);
      let checked = false;
      if (checking) {
        const read = await readFormAtUpload({ id: biz.id, name: biz.name, timezone: biz.timezone }, row.id)
          .catch((e) => { console.error(`[form-check] biz=${biz.id} template #${row.id} not read at upload:`, (e as Error)?.message); return null; });
        if (read?.checked) { placeholders = read.placeholders; checked = true; }
      }
      const lists = formLists(placeholders);
      const blanks = lists.fills.length + lists.nothing.length;

      const mapped = placeholders.filter((p) => p.field).length;
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("template_saved"),
        content: checked
          ? `📄 Saved your ${input.name}. I read it: ${blanks} blank${blanks === 1 ? "" : "s"}, ${lists.fills.length} that fill${lists.fills.length === 1 ? "s" : ""} from a deal.`
          : checking
            ? `📄 Saved your ${input.name}. I could not read its blanks just now. They are placed the first time you ask me in chat to fill it.`
            : mapped
              ? `📄 Saved your ${input.name}, with ${mapped} blank${mapped === 1 ? "" : "s"} placed.`
              : `📄 Saved your ${input.name}. Its blanks are placed the first time you ask me in chat to fill it: I read it then, and they are kept on it.`,
        metadata: { link: FORMS_PAGE, cta: "Check the fields" },
      } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

      // `checked` only where the check at upload is on: true when its blanks were read and kept, false when not.
      return { id: row.id, placeholders, ...(checking ? { checked } : {}) };
    }),

  /** The owner correcting a guess. Their answer always wins over ours. */
  setField: protectedProcedure
    .input(z.object({ id: z.number(), token: z.string().min(1), field: z.string().max(40).nullable() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const tpl = await templateRow(biz.id, input.id);
      if (!tpl) throw new TRPCError({ code: "NOT_FOUND" });

      const updated = tpl.placeholders.map((p) =>
        p.token === input.token ? { ...p, field: input.field } : p);
      await writeTemplate(biz.id, input.id, { placeholders: updated } as never);
      return { placeholders: updated };
    }),

  /** HIS YES TO A FORM'S BLANK MAP, FROM THE SCREEN (the owner, 10-23, D4): stamped once; every later letter on it reuses the map. */
  confirmMap: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const tpl = await templateRow(biz.id, input.id);
      if (!tpl) throw new TRPCError({ code: "NOT_FOUND", message: "That form is gone." });
      if (!tpl.placeholders.length) throw new TRPCError({ code: "BAD_REQUEST", message: `No blanks of your ${tpl.name} are read yet. Ask me in chat to fill it once and its blanks are shown to you.` });
      const at = new Date();
      await writeTemplate(biz.id, input.id, { mapConfirmedAt: at, mapConfirmedBy: ctx.user.id } as never);
      return { mapConfirmedAt: at };
    }),

  /**
   * What a blank can be filled from, for the owner's dropdown. The names are the same
   * canonical ones terms are stored under, so a choice here always has a value to find.
   */
  fieldChoices: protectedProcedure.query(() => {
    const seen = new Set<string>();
    const out: Array<{ field: string; label: string; group: "record" | "lease" | "purchase" | "tenancy" }> = [];
    const add = (field: string, label: string, group: "record" | "lease" | "purchase" | "tenancy") => {
      if (seen.has(field)) return;
      seen.add(field);
      out.push({ field, label, group });
    };
    for (const [field, label] of Object.entries(CONTEXT_LABELS)) add(field, label, "record");
    for (const [field, label] of Object.entries(LEASE_FIELD_LABELS)) add(field, label, "lease");
    for (const [field, label] of Object.entries(PURCHASE_FIELD_LABELS)) add(field, label, "purchase");
    // For a late-rent notice or a renewal offer: what a tenancy can fill.
    for (const [field, label] of Object.entries(TENANCY_FIELD_LABELS)) add(field, label, "tenancy");
    return out;
  }),

  /**
   * A rental application, read for a lease.
   *
   * Reads the form with the same reader the file upload uses, so the protected fields are
   * set aside here too, and proposes what the lease can take from it. Proposes only: the
   * broker sees every value and changes any of them before a lease is filled.
   */
  readApplication: protectedProcedure
    .input(z.object({
      /** What Claude read off the application, as typed fields (the owner, 10-05): applicantName, desiredUnit, moveInDate, ... */
      fields: z.record(z.string(), z.unknown()).optional(),
      /** The set-aside kinds the form asks for, never their values: dateOfBirth, sourceOfIncome, ... */
      onForm: z.array(z.string()).optional(),
      // Still accepted from the screens; no file's text is read here any more.
      fileName: z.string().trim().max(300).optional(),
      mimeType: z.string().trim().max(120).optional(),
      contentBase64: z.string().max(MAX_DOCUMENT_BASE64_CHARS).optional(),
      text: z.string().max(60_000).optional(),
      documentId: z.number().int().positive().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // No pattern reads the form: the figures are Claude's reading, passed as typed fields. With
      // none passed nothing is proposed, and the owner fills the lease's three lines on the screen.
      const read = applicationFromFields({ fields: input.fields, onForm: input.onForm });
      return { ...read, proposed: leaseValuesFromApplication(read) };
    }),

  /** Rename a template: the web's rename and "call that template the short LOI" run one helper. */
  rename: protectedProcedure
    .input(z.object({ id: z.number().int().positive(), name: z.string().trim().min(2).max(200) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await renameTemplate(biz.id, input.id, input.name);
      return { ok: true };
    }),

  // A FORM NOT READ AT UPLOAD, READ ON HIS PRESS (the test lane's Flow 5, 10-14: "0 of 0 blanks matched" on a notice with six
  // blanks): the same read the upload makes, and what it found or that it did not land.
  readNow: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const read = await readFormAtUpload({ id: biz.id, name: biz.name, timezone: biz.timezone }, input.id)
        .catch((e) => { console.error(`[form-check] biz=${biz.id} template #${input.id} not read on his press:`, (e as Error)?.message); return null; });
      if (!read?.checked) return { said: "I could not read its blanks just now. Try again in a moment, or ask me in chat to fill it and they are read then." };
      const lists = formLists(read.placeholders);
      const blanks = lists.fills.length + lists.nothing.length;
      return { said: `Read: ${blanks} blank${blanks === 1 ? "" : "s"}, ${lists.fills.length} that fill${lists.fills.length === 1 ? "s" : ""} from ${isTenancyTemplateKind(read.kind) ? "the tenancy" : "a deal"}.` };
    }),

  remove: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // Marked through its store, never deleted (rule 5, G3.14d): every read leaves it out; the file it was made from is kept.
      await removeTemplate(biz.id, input.id);
      return { ok: true };
    }),

  /**
   * The payoff: a deal plus a template, out as their own document.
   *
   * Returns the file inline rather than storing it. A letter of intent is a draft the
   * realtor reads, edits and sends themselves; parking it somewhere as a finished artefact
   * would imply it is done.
   */
  generate: protectedProcedure
    .input(z.object({
      dealId: z.number(),
      templateId: z.number(),
      /** Default false: an LOI is usually the NEXT offer, not a record of the last one. */
      useAgreed: z.boolean().optional(),
      overrides: z.record(z.string(), z.string()).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      const db = await getDb();
      if (!biz || !db) throw new TRPCError({ code: "NOT_FOUND" });

      const tpl = await templateRow(biz.id, input.templateId);
      if (!tpl) throw new TRPCError({ code: "NOT_FOUND", message: "That form is gone." });

      try {
        const out = await generateLetter(biz.id, { ...input, overrides: applicantAsTenant(input.overrides) }, {
          fileKey: tpl.fileKey, fileName: tpl.fileName,
          placeholders: tpl.placeholders,
        });
        await insertFeedItem({
          businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("template_saved"),
          content: (() => {
            if (out.missing.length) {
              return `📝 Drafted your ${tpl.name}. ${out.missing.length} blank${out.missing.length === 1 ? " is" : "s are"} still showing, so read it before it goes out.`;
            }
            const undecided = out.clauses.undecided.length;
            if (undecided) {
              return `📝 Drafted your ${tpl.name}. ${undecided} optional clause${undecided === 1 ? "" : "s"} I could not decide without more detail, so ${undecided === 1 ? "it is" : "they are"} left out. ${describeUndecided(out.clauses.undecided)}`;
            }
            return `📝 Drafted your ${tpl.name}. Every blank filled.`;
          })(),
          metadata: { link: `/deals?focus=${input.dealId}`, cta: "Open the deal", dealId: input.dealId },
        } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));

        return {
          fileName: out.fileName,
          contentBase64: out.buffer.toString("base64"),
          filled: out.filled.length,
          // Named, not just counted. "Three blanks left" is not actionable; knowing which
          // three is.
          missing: out.missing.map((m) => ({ token: m.token, label: m.label })),
          version: out.version,
          status: out.status,
          clauses: {
            included: out.clauses.include,
            removed: out.removedClauses,
            // Questions for the owner, not decisions we made for them.
            undecided: out.clauses.undecided,
          },
        };
      } catch (e: unknown) {
        if (e instanceof MapNotConfirmed) throw new TRPCError({ code: "BAD_REQUEST", message: `Check the blanks of your ${tpl.name} once first: open it under Your forms and press Confirm these blanks.` });
        if (e instanceof NoBlanksPlaced) throw new TRPCError({ code: "BAD_REQUEST", message: `The blanks of your ${tpl.name} are not placed yet. Ask me in chat to fill it once: I read it and place its blanks, and they are kept on it for every letter after.` });
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: (e as { message?: string })?.message ?? "Could not draft that." }); // rule4-ok: an error's own message, not a record value
      }
    }),
});
