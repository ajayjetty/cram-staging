/**
 * HIS FORMS, AS OPS OF THE FORM'S DESCRIPTION (the old rename_template and list_templates, rebuilt on the descriptions,
 * 10-18; A5 on the bridge, 10-06: "save this as my estoppel form"). A Word file he uploaded is filed as his form of a kind
 * (op file, a new form: the upload's stored original, filed once; one filed before from the same file is that form); a form
 * is filed again as another kind (op refile), renamed (op rename), its blanks named or a sample shown on a deal (op check, the
 * form check at upload, formCheck.ts). Every write goes through TEMPLATE_STORE (docWork.ts addTemplate, writeTemplate).
 * Which kind a form is, is his to say: the kind is kept only when he said it (provenance), else asked. Nothing is sent.
 */
import { resultLine } from "../../../sendResult";
import { namedExactly } from "../../../resolver";
import { z } from "zod";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { provenanceForm, type EntityContract } from "../../../entities/defineEntity";
import { gateSaid } from "../../../provenanceGate";
import { replaceTemplate, TEMPLATE, TEMPLATE_KIND, TEMPLATE_STORE, writeTemplate } from "./template";
import { getBusinessDocumentRows } from "../../../db";
import { kindsFit } from "../templateKinds";
import { blanksPassed, formText, placedOn, templateFromUpload, templatesOf, type TemplateRow } from "../docWork";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const KINDS = Object.keys(TEMPLATE_KIND) as [string, ...string[]];
const kindSaid = (k: string) => TEMPLATE_KIND[k] ?? k;

async function formOf(businessId: number, id: number): Promise<TemplateRow> {
  const tpl = (await templatesOf(businessId)).find((t) => t.id === id);
  if (!tpl) refuse(`There is no form #${id} on file. Nothing was changed.`);
  return tpl!;
}
async function rowNow(businessId: number, id: number): Promise<RecordRow> {
  const p = await TEMPLATE_STORE.get(businessId, id);
  return p ? rowOfProjection(TEMPLATE, p) : { id, label: `form #${id}`, fields: {} };
}

const BLANKS = z.record(z.string(), z.unknown()).describe("Every blank of the form as it is written, each to its field: {\"<blank as written>\":\"<field>\"} (or {\"field\",\"as\",\"unit\"}).");

/**
 * WHAT FOLLOWS A FORM FILED: a tenancy notice form's blanks, named by Claude, are kept on tenancy fields; a form checked at
 * upload is read now (its blanks named, the three lists said), or its text given to be read when its blanks are not placed.
 */
/** A form's kind: one of ours by its key, its case and spacing aside ("LOI" is loi); else as he said it. Pure. */
// parse-only: case and spacing of a kind Claude typed, against our own keys
const kindOf = (said: string): string => (KINDS as readonly string[]).find((k) => k === said.trim().toLowerCase().split(" ").filter(Boolean).join("_")) ?? said.trim();

async function afterFiled(businessId: number, tpl: TemplateRow, kind: string, name: string, blanks: unknown, filed: string, changed: boolean): Promise<string> {
  const check = await import("../formCheck");
  if ((await import("../tenancyLetter")).isTenancyTemplateKind(kind) && blanksPassed(blanks)) {
    const got = await check.placeTenancyBlanks(businessId, { ...tpl, kind, name }, blanks);
    return "ask" in got ? got.ask : `${filed}\n\n${got.said}`;
  }
  if (check.checkedAtUpload(kind)) {
    const now = { ...tpl, kind, name };
    if (blanksPassed(blanks)) {
      const got = await check.checkForm(businessId, now, blanks);
      return "ask" in got ? got.ask : `${changed ? `${filed}\n\n` : ""}${got.said}`;
    }
    if (!placedOn(tpl)) return `${filed}\n\n${check.readFormNote(now, await formText(tpl))}`;
  }
  return `${filed}\n${resultLine({ template: { templateId: tpl.id, kind } })}`;
}

/** The form filed as this kind and, when free, this name (another form of the name keeps its own). */
async function refileAs(businessId: number, tpl: TemplateRow, kind: string, name: string, blanks: unknown, made: boolean): Promise<Applied> {
  const all = await templatesOf(businessId);
  const was = tpl.kind;
  const rename = !!name && name !== tpl.name && !namedExactly(all.filter((x) => x.id !== tpl.id), (x) => x.name, name).length;
  if (was !== kind || rename) await writeTemplate(businessId, tpl.id, { kind, ...(rename ? { name: name.slice(0, 200) } : {}) } as never);
  const shownName = rename ? name.slice(0, 200) : tpl.name;
  const filed = `**Filed.** ${tpl.fileName} is on file as your ${kindSaid(kind)} form, "${shownName}"${!made && was !== kind ? `; it was filed as ${kindSaid(was)} before` : ""}.`
    + `${name && !rename && name !== tpl.name ? ` Another form is already called "${name}", so its name is unchanged.` : ""}`;
  const said = await afterFiled(businessId, tpl, kind, shownName, blanks, filed, was !== kind || rename || made);
  const after = await rowNow(businessId, tpl.id);
  return {
    before: made ? { id: tpl.id, label: tpl.name, fields: {} } : { id: tpl.id, label: tpl.name, fields: { name: tpl.name, kind: was } }, after, wrote: was !== kind || rename || made,
    changed: [...(was !== kind ? [{ field: "kind", before: kindSaid(was), after: kindSaid(kind) }] : []), ...(rename ? [{ field: "name", before: tpl.name, after: shownName }] : [])],
    said,
  };
}

/** Which kind a form is, kept only when he said it: one passed and not stated, or guessed, is asked back first. */
const FILE_PROVENANCE = provenanceForm([[TEMPLATE as unknown as EntityContract, ["kind"]]]);
const FILE_FORM = {
  uploadId: z.number().int().positive().describe("The Word file he uploaded that is his form, by its upload #id."),
  // AN OPEN LIST (L12, the rerun's F1: kind "loi" was turned back on the first call and filed as loi_lease on the second): one of
  // these as he says it, or another kind of form in his own words, kept as said.
  kind: z.string().trim().min(1).max(32).describe(`What kind of form it is, as he says: usually one of ${KINDS.map((k) => `${k} (${TEMPLATE_KIND[k]})`).join(", ")}; loi when he says a letter of intent without saying lease or purchase; another kind of form in his own words is kept as said.`),
  name: z.string().trim().min(1).max(200).optional().describe("His name for the form, when he gives one."),
  blanks: BLANKS.optional(),
  sameForm: z.enum(["replace", "keep_both"]).optional().describe("His answer when the tool asked whether this file replaces a form of his of the same kind: replace (the new file is his form; the old one is kept, marked replaced) or keep_both (two forms, nothing marked). Only on his answer."),
  replaces: z.number().int().positive().optional().describe("With sameForm replace, when the tool named more than one form: the #id of the one he says it replaces."),
  ...FILE_PROVENANCE.shape,
};

/**
 * THE FORMS OF HIS A NEW UPLOAD MAY BE ANOTHER COPY OF, DECIDED IN CODE BY TYPED FACTS ONLY (L175, the owner 10-26: "decided in code, not by
 * Claude"; rule 4, no name or word decides it): every form on file of the same typed kind (kindsFit), and every form whose own upload has
 * the same bytes (contentHash) whatever its kind. The file already that form's own is that form (templateFromUpload), not another copy. Pure.
 */
export function formsLikeUpload(uploadId: number, kind: string, uploads: ReadonlyArray<{ id: number; fileKey: string | null; contentHash?: string | null }>,
  forms: ReadonlyArray<{ id: number; fileKey: string | null; kind: string }>): Array<{ formId: number; by: "kind" | "bytes" }> {
  const doc = uploads.find((d) => d.id === uploadId);
  return forms.filter((t) => !(doc && t.fileKey === doc.fileKey)).flatMap((t): Array<{ formId: number; by: "kind" | "bytes" }> => {
    const bytes = !!doc?.contentHash && uploads.some((d) => d.fileKey === t.fileKey && d.contentHash === doc.contentHash);
    return bytes ? [{ formId: t.id, by: "bytes" as const }] : kindsFit(t.kind, kind) ? [{ formId: t.id, by: "kind" as const }] : [];
  });
}

/** A WORD FILE HE UPLOADED, FILED AS HIS FORM OF A KIND (op file): the upload's stored original, once (templateFromUpload). */
async function fileUpload(businessId: number, rawPatch: Patch, _ctx: ApplyCtx): Promise<Applied> {
  if (typeof rawPatch.uploadId !== "number") refuse(`Which file is his form? Nothing was filed.\n${resultLine({ missing: ["uploadId"] })}`);
  if (typeof rawPatch.kind !== "string") refuse(`Which kind of form is it? Nothing was filed.\n${resultLine({ missing: ["kind"], kinds: KINDS })}`);
  const { patch, asked } = gateSaid(FILE_PROVENANCE, rawPatch, ["kind"], "op file again with kind named in stated, once he says which kind it is.");
  // A kind of ours said in another case or with spaces ("LOI", "rent increase") is that kind (Flow 7, the real run: "LOI" was filed and the
  // deal found no LOI form); another kind of form is kept as he said it.
  const kind = kindOf(String(patch.kind));
  // A FORM OF A KIND HE ALREADY HAS IS ALWAYS ASKED: REPLACE IT OR KEEP BOTH (L175, the owner's LOI retest 10-26: his LOI was filed twice, as
  // forms #51 and #52, under two names and from two files). Decided in code by typed facts (formsLikeUpload: the kind Claude typed, the
  // upload's bytes), never by Claude's judgment or a name. Nothing is filed until he answers (sameForm); replace marks the old form, which
  // names the new one (replaceTemplate), never deleted (rule 5); keep_both files a second form and marks nothing.
  const forms = await templatesOf(businessId);
  const uploads = (await getBusinessDocumentRows(businessId)) as Array<{ id: number; fileKey: string | null; contentHash?: string | null }>;
  const like = formsLikeUpload(inputId(patch.uploadId, "uploadId"), kind, uploads, forms);
  const named = (id: number) => forms.find((t) => t.id === id)!.name;
  if (like.length && patch.sameForm == null) {
    const which = like.map((l) => `**${named(l.formId)}**`).join(" or ");
    refuse(`You already have ${which} as your ${kindSaid(kind)} form. Replace ${like.length === 1 ? "it" : "one of them"} with this file, or keep both? Nothing was filed yet.\n${resultLine({ ask: { replaceOrKeepBoth: like.map((l) => ({ templateId: l.formId, name: named(l.formId), sameFile: l.by === "bytes" })) } }, [{ job: "change_a_record", kind: "template", args: { op: "file", sameForm: "replace" } }, { job: "change_a_record", kind: "template", args: { op: "file", sameForm: "keep_both" } }])}`);
  }
  const replaced = patch.sameForm === "replace" ? (like.length === 1 && patch.replaces == null ? like[0].formId : like.find((l) => l.formId === patch.replaces)?.formId) : undefined;
  if (patch.sameForm === "replace" && replaced == null) refuse(`Which form does it replace? Nothing was filed.\n${resultLine({ ask: { which: "template", replaces: like.map((l) => ({ templateId: l.formId, name: named(l.formId), sameFile: l.by === "bytes" })) } }, [{ job: "change_a_record", kind: "template", args: { op: "file", sameForm: "replace" } }])}`);
  const got = await templateFromUpload(businessId, inputId(patch.uploadId, "uploadId"), kind, undefined, "filed");
  if ("ask" in got) refuse(got.ask);
  const tpl = (got as { tpl: TemplateRow }).tpl;
  if (replaced != null && replaced !== tpl.id) await replaceTemplate(businessId, replaced, tpl.id);
  const out = await refileAs(businessId, tpl, kind, typeof patch.name === "string" ? patch.name.trim() : "", patch.blanks, true);
  const replacedLine = replaced != null && replaced !== tpl.id ? `\n\nIt replaces your earlier ${named(replaced)}, which is kept, marked replaced.` : patch.sameForm === "keep_both" && like.length ? `\n\nYour ${like.map((l) => named(l.formId)).join(" and ")} ${like.length === 1 ? "is" : "are"} kept as ${like.length === 1 ? "it is" : "they are"}.` : "";
  return asked ? { ...out, said: `${out.said}${replacedLine}\n\n${asked}` } : { ...out, said: `${out.said}${replacedLine}` };
}

async function refile(businessId: number, row: RecordRow, patch: Patch): Promise<Applied> {
  if (typeof patch.kind !== "string") refuse(`Which kind of form is it? Nothing was filed.\n${resultLine({ missing: ["kind"], kinds: KINDS })}`);
  return refileAs(businessId, await formOf(businessId, row.id), kindOf(String(patch.kind)), typeof patch.name === "string" ? patch.name.trim() : "", patch.blanks, false);
}

async function rename(businessId: number, row: RecordRow, patch: Patch): Promise<Applied> {
  const tpl = await formOf(businessId, row.id);
  const name = String(patch.name).trim();
  if (namedExactly((await templatesOf(businessId)).filter((x) => x.id !== tpl.id), (x) => x.name, name).length) refuse(`Another form is already called "${name}". Pick a different name. Nothing was changed.`);
  await writeTemplate(businessId, tpl.id, { name: name.slice(0, 200) });
  return {
    before: row, after: await rowNow(businessId, tpl.id), changed: [{ field: "name", before: tpl.name, after: name }],
    said: `**Renamed.** Your ${tpl.name} is now the **${name}**.\n${resultLine({ template: { templateId: tpl.id } })}`,
  };
}

/**
 * A FORM'S BLANKS NAMED, OR A SAMPLE ASKED FOR (op check, the form check at upload, formCheck.ts): with blanks, they are
 * looked at on the form alone and kept only when every name can be written (one blank he now says what it is is the same
 * op with that one blank); a tenancy notice form's blanks are kept on tenancy fields; with sampleDealId, the form's lines as
 * they would read from that deal, nothing filed.
 */
async function check(businessId: number, row: RecordRow, patch: Patch): Promise<Applied> {
  const tpl = await formOf(businessId, row.id);
  const fc = await import("../formCheck");
  let said: string;
  if (blanksPassed(patch.blanks) && (await import("../tenancyLetter")).isTenancyTemplateKind(tpl.kind)) {
    const got = await fc.placeTenancyBlanks(businessId, tpl, patch.blanks);
    said = "ask" in got ? got.ask : got.said;
  } else if (blanksPassed(patch.blanks)) {
    if (!fc.checkedAtUpload(tpl.kind)) refuse(`Your ${tpl.name}'s blanks are placed when it is first filled. Nothing was changed.`);
    const got = await fc.checkForm(businessId, tpl, patch.blanks);
    said = "ask" in got ? got.ask : got.said;
  } else if (typeof patch.sampleDealId === "number") {
    said = await fc.formSample(businessId, tpl, patch.sampleDealId);
  } else {
    return refuse(`Nothing was checked: no blanks and no deal for a sample came with it.\n${resultLine({ missing: ["blanks", "sampleDealId"], oneOf: true })}`);
  }
  return { before: row, after: await rowNow(businessId, tpl.id), wrote: blanksPassed(patch.blanks), changed: [], said };
}

export const TEMPLATE_OPS: Record<string, OpSpec> = {
  file: {
    effect: "internal", creates: true, fields: [], form: FILE_FORM, notOnCard: ["stated", "inferred", "blanks", "uploadId"],
    describe: "file a Word file he uploaded (uploadId) as his form of a kind (kind, as he says it; stated names it), with his name for it; one filed before from the same file is that form; its blanks are read next",
    example: { say: "save this as my estoppel form", patch: { uploadId: 303, kind: "estoppel", stated: ["kind"] } },
    run: (biz, _row, patch, ctx) => fileUpload(biz, patch, ctx),
  },
  refile: {
    effect: "internal", fields: ["kind", "name", "blanks"], form: { kind: z.enum(KINDS).describe("The kind of form he says it is."), name: z.string().trim().min(1).max(200).optional(), blanks: BLANKS.optional() },
    notOnCard: ["blanks"],
    describe: "file this form as another kind (kind), and his name for it when he gives one",
    example: { say: "that form is my rent increase notice", patch: { kind: "rent_increase" } },
    run: (biz, row, patch) => refile(biz, row!, patch),
  },
  rename: {
    effect: "internal", fields: ["name"], form: { name: z.string().trim().min(1).max(200).describe("The new name, as he says it.") },
    describe: "rename this form",
    example: { say: "call that template the short LOI", patch: { name: "Short LOI" } },
    run: (biz, row, patch) => rename(biz, row!, patch),
  },
  check: {
    effect: "internal", fields: ["blanks", "sampleDealId"], form: { blanks: BLANKS.optional(), sampleDealId: z.number().int().positive().optional().describe("A deal's #id: the form's lines as they would read from that deal; nothing filed.") },
    notOnCard: ["blanks"],
    describe: "name this form's blanks (blanks: every blank as written to its field; after a refused check, only the lines it named, put right; or the one blank he now says what it is), or show a sample of it on a deal (sampleDealId); nothing is filled or sent",
    example: { say: "show me a sample on the Elm St deal", patch: { sampleDealId: 41 } },
    run: (biz, row, patch) => check(biz, row!, patch),
  },
};
