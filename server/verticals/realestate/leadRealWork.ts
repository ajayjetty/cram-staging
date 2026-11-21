/**
 * HIS REPRESENTATION OR LISTING AGREEMENT FILLED FOR A LEAD: REAL WORK, KEPT AS IT WAS, TAKING THE LEAD AND ITS DEAL BY THEIR
 * RECORDS (the lead tool rebuilt on the descriptions, 10-18; rebuilt in step 4). The lead's op agreement (entities/leadOps.ts)
 * keeps the agreement's terms and days on the lead's typed rows, then hands this the deal and the lead it found by #id: his
 * own form (Library, Your forms) filled from the deal and those terms, filed with the deal. Nothing is sent.
 */
import { addFiledPaperCard } from "./filedPaper";
import { fileDocument } from "./documentValues";
import { storagePut } from "../../storage";
import { ENV } from "../../_core/env";
import type { MappedPlaceholder } from "../../templates/mapping";
import { documentSlug } from "./docSlug";
import { absoluteUrl } from "./cardText";
import { namesOnList } from "./blankNames";
import { failedWords, retryNote } from "./typedArgs";
import type { Lead } from "./leadStore";
import { failedTo } from "./leadRules";

type Biz = { id: number; name: string; timezone?: string | null };
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** His representation or listing agreement, filled from the deal and the lead's own terms, and filed. */
export async function fillAgreement(
  biz: Biz, deal: { id: number; kind: string; title: string }, lead: Lead, named: string, templateId: number | null,
): Promise<{ ok: true; title: string; lines: string[] } | { ok: false; lines: string[] }> {
  const { pickTemplate, templatesOf } = await import("./docWork");
  const kind = deal.kind === "listing_lease" || deal.kind === "listing_sale" ? "listing_agreement" : deal.kind === "management" ? "" : "rep_agreement";
  const word = kind === "listing_agreement" ? "listing agreement" : kind === "rep_agreement" ? "representation agreement" : "management agreement";
  // His forms, read strictly: a failed read is said as that, never "No forms are on file".
  const all = await templatesOf(biz.id).catch(failedTo(`biz=${biz.id}: his forms could not be read`));
  if (!all) return { ok: false, lines: [`- Your forms could not be read just now, so the ${word} was not filled. Nothing was filed.${retryNote()}`] };
  if (!all.length) return { ok: false, lines: [`- No forms are on file, so the ${word} was not filled. Send me your Word ${word} here once, or add it in Library, under Your forms; every lead after fills from it.`] };
  const pick = await pickTemplate(biz.id, kind || "other", named || undefined, deal.id, templateId ?? undefined).catch((e: unknown) => {
    failedTo(`biz=${biz.id}: the ${word} form could not be picked`)(e);
    return undefined;
  });
  if (pick === undefined) return { ok: false, lines: [`- Your ${word} form could not be read just now, so it was not filled. Nothing was filed.${retryNote()}`] };
  if (!pick) return { ok: false, lines: [`- No ${word} form is on file. In Library, under Your forms, set your form's kind to ${word === "listing agreement" ? "Listing agreement" : "Representation agreement"}, or name the form. On file: ${all.map((t) => t.name).join(", ")}. Nothing was filled.`] };
  // No form named by its #id: his forms are listed for Claude (that kind first), and nothing is
  // filled; the note already says so (docWork.pickTemplate, the owner's rule 10-05).
  if ("ask" in pick) return { ok: false, lines: [pick.ask] };
  const tpl = pick.tpl;
  // A lease's form is not filled for a sale deal, nor a sale's for a lease deal (the owner, 10-10; kindFits.ts).
  const { formKindAsk, formSaid } = await import("./kindFits");
  const formKind = await formKindAsk(biz.id, deal, formSaid(tpl), `- Your ${tpl.name} was not filled`);
  if (formKind) return { ok: false, lines: [formKind] };
  const { generateLetter, placeLetterBlanksFirst } = await import("./generate");
  let out: Awaited<ReturnType<typeof generateLetter>>;
  try {
    out = await generateLetter(biz.id, { dealId: deal.id, templateId: tpl.id, overrides: lead.agreement?.terms ?? {} },
      { fileKey: tpl.fileKey, fileName: tpl.fileName, placeholders: (tpl.placeholders ?? []) as MappedPlaceholder[] });
  } catch (e) {
    const gen = await import("./blankAsk");
    if (e instanceof gen.MapNotConfirmed) return { ok: false, lines: [`- Your ${tpl.name} was not filled yet: its blanks are shown to you once first. Nothing was filed.`, `\n${e.ask}`] };
    if (e instanceof gen.NoBlanksPlaced) return { ok: false, lines: [`- Your ${tpl.name} was not filled yet. Nothing was filed.`, `\n${placeLetterBlanksFirst([{ id: tpl.id, name: tpl.name }], await (await import("./docWork")).formText(tpl))}`] };
    return { ok: false, lines: [`- I could not fill your ${tpl.name}: ${e instanceof Error ? e.message : String(e)}. Nothing was filed.`] };
  }
  const rows = out.check.rows as Array<{ field?: string | null; label: string; state: string }>;
  // Each by its plain name; two that share one, each by its own line on the form (blankNames.ts namesOnList: an
  // "Addressed to" blank and a "Dear" blank were both "Dear line").
  const blanks = namesOnList(rows.filter((r) => r.state === "missing"), false).map((n) => n.trim() || "a blank");
  const { key } = await storagePut(`forms/${biz.id}/${Date.now()}-${out.fileName}`, out.buffer, DOCX, { bucket: ENV.supabaseDocsBucket }).catch((e: unknown) => { failedTo(`biz=${biz.id}: the filled ${word} could not be stored`)(e); return { key: "" }; });
  if (!key) return { ok: false, lines: [`- I filled your ${tpl.name} but could not keep the file just now. Nothing was filed.${retryNote()}`] };
  // Titled from its form (FIX4 D, loiWork.ts formDocumentTitle): what the form calls itself, else its name.
  const title = `${(await import("./loiWork")).formDocumentTitle(tpl as never, deal.kind)}: ${deal.title}`;
  // The link does not carry the client's name.
  const slug = documentSlug("form", "agreement");
  const row = await fileDocument({
    businessId: biz.id, kind: "form", title, status: "ready", slug,
    dealId: deal.id, templateId: tpl.id, fileKey: key, fileName: out.fileName,
    // His alone until his approved email to it goes or he shares its link, as a packet's forms (the desk, 10-16).
    heldUntilShared: true,
  }, { paper: { blanks }, fields: [] }).catch((e: unknown) => ({ failed: failedWords(e) }));
  // A failed save says the database's own words (Flow 4 on the bridge, 10-06: the reason was swallowed).
  if (!row || "failed" in (row as object)) return { ok: false, lines: [`- I filled your ${tpl.name} but could not file it: ${row ? (row as { failed: string }).failed : "the database kept no row for it"}. Nothing was filed.`] };
  // Its card with Open, Download PDF, Word and View deal rides the message, from the chat or the background (filedPaper.ts).
  addFiledPaperCard({ kind: "form", title, slug, word: true, dealId: deal.id, blanks, about: deal.title });
  return {
    ok: true, title,
    lines: [
      `- Your ${tpl.name} is filled for ${deal.title}: [PDF](${absoluteUrl(`/d/${slug}.pdf`)}) · [Word](${absoluteUrl(`/d/${slug}.docx`)}).`,
      blanks.length ? `- Still blank: ${Array.from(new Set(blanks)).join(", ")}.` : "- Every blank is filled.",
      "- Nothing was sent. Say to email it to the client and it is held for your yes.",
      // A blank with no value: Claude asks him for it, by its name (the owner, 10-05).
      ...(blanks.length ? [(await import("./blankAsk")).askForBlanks(Array.from(new Set(blanks)))] : []),
    ],
  };
}
