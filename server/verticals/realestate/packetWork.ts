/**
 * FILL A PACKET OF FORMS FROM ONE DEAL (New feature 2, the owner 09-29).
 *
 * A deal goes out as several of the firm's own forms at once: the letter of intent, an
 * addendum, an exhibit or two. Each is a template he uploaded once and whose blanks he
 * confirmed (server/templates). fill_letter fills one of them; this fills the ones he names
 * together, from the same deal record, so a blank that six forms share is ONE blank: named
 * once, with the forms it is in, and filled by one sentence.
 *
 * Each form is filed as its own Word file (the letter as a letter of intent, the rest as
 * forms), and one PDF of them all, with a cover page, is filed as the deal's packet. Nothing
 * is sent: email_document with document "packet" holds one email with the packet attached,
 * and only "send it" fires it. A packet with blanks is not sent (emailWork.ts refuses it).
 */
import { addFiledPaperCard } from "./filedPaper";
import { and } from "drizzle-orm";
import { fileDocument } from "./documentValues";
import { getDeal } from "./deals";
import { storagePut } from "../../storage";
import { ENV } from "../../_core/env";
import { type MappedPlaceholder } from "../../templates/mapping";
import { fillLetter, generateLetter, LETTER_FIELDS_SAID, writerSays, placeLetterBlanksFirst } from "./generate";
import { MapNotConfirmed, NoBlanksPlaced } from "./blankAsk";
import { formTextOf } from "../../templates/docx";
import { lineOfBlank } from "../../../shared/formBlanks";
import { formText, ONLY_YOU_PACKET, pickTemplate, templateNote, templatesOf } from "./docWork";
import { formDocumentTitle, formReadyAsk, howToFill, isPurchaseDeal, letterFields, dealOfCallLoosely } from "./loiWork";
import { formKindAsk, formSaid } from "./kindFits";
import { humanTerm } from "./dealTerms";
import { blankNameFor, namesOnList, ownLineNames } from "./blankNames";
import { documentSlug } from "./docSlug";
import { mergePacket } from "./propertyWork";
import { wordFileToPdf } from "./public";
import { wroteOnDeal } from "./lastList";
import { absoluteUrl } from "./cardText";
import { resultText } from "../../sendResult";
import { READ_BEFORE_IT_GOES } from "../../templates/verify";
import { jsonList, listArg } from "../../listArg";
import { addTurnStated, markStoppedForCorrection } from "../../_core/turnPayload";

type Biz = { id: number; name: string };
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type FillPacketArgs = { dealId?: unknown; forms?: unknown;
  /** One form by its template id, as his other tools take it: the same as forms holding that id. */ templateId?: unknown;
  /** A Word file he just sent, by its upload id: used when it is already one of his forms; otherwise Claude is told the two steps. */ uploadId?: unknown };

/** One blank across the packet: its plain name, the sentence that fills it, the forms it is in. */
export type PacketBlank = { name: string; say: string; forms: string[]; /** Still blank only for how it is named: Claude names it again, he is not asked. */ naming?: boolean;
  /** The form's own line the blank stands in, whole, as the filled page reads (lineOfBlank): what the ask quotes. */ line?: string };

/**
 * The packet's blanks, each named ONCE. A blank mapped to a record field is the same blank
 * in every form that has it; one with nothing mapped is its own, per form. Pure.
 */
export function packetBlanks(
  forms: Array<{ form: string; rows: Array<{ field?: string | null; label: string; state: string; naming?: boolean; line?: string }> }>,
  dealTitle: string,
  /** The deal's kind: who "the client" and "the other side" are depends on the side he is on (Bug 179). */
  dealKind?: string | null,
): PacketBlank[] {
  const byKey = new Map<string, PacketBlank>();
  for (const f of forms) {
    const missing = f.rows.filter((r) => r.state === "missing");
    // Two blanks of ONE form on one field are each named by their own line (blankNames.ts ownLineNames: an
    // "Addressed to" blank and a "Dear" blank were one "Dear line" here and two lines once the form was opened).
    const byLine = ownLineNames(missing, dealKind ?? false);
    missing.forEach((r, i) => {
      const key = r.field ? `field:${r.field}${byLine[i] ? `:${byLine[i]}` : ""}` : `form:${f.form}:${r.label}`;
      // On a sale the landlord's blank is the seller's (blankNameFor, B3 on the bridge 10-06).
      const name = byLine[i] ?? ((r.field && blankNameFor(r.field, dealKind ?? false)?.name) || r.label.trim() || "A blank");
      const seen = byKey.get(key);
      // parse-only: field-name syntax and blank tokens / names in a list
      if (seen) { if (!seen.forms.includes(f.form)) seen.forms.push(f.form); return; }
      byKey.set(key, { name, say: howToFill(r.field ?? null, dealTitle, dealKind), forms: [f.form], ...(r.naming ? { naming: true } : {}), ...(r.line ? { line: r.line } : {}) });
    });
  }
  return Array.from(byKey.values());
}

/** "the LOI and Exhibit B", "all three forms". */
function inForms(b: PacketBlank, total: number): string {
  if (total > 2 && b.forms.length === total) return `all ${total} forms`;
  return b.forms.length > 1 ? `${b.forms.slice(0, -1).join(", ")} and ${b.forms[b.forms.length - 1]}` : b.forms[0];
}

/** The reply's blank list: one line a blank, the forms it is in, what to say. Pure. */
export function blankLines(blanks: PacketBlank[], total: number): string[] {
  return blanks.map((b) => `- ${b.name} (${inForms(b, total)}): ${b.say}`);
}

/**
 * THE FORMS CLAUDE NAMED, IN WHATEVER SHAPE THEY ARRIVED (a tester's live turns, 10-09: '["#27"]', the text of
 * a list, was split on commas into one item, '["#27"]', which is no id, so the form he named was read as a
 * name and never filled; a bare number was dropped). A list as it is, the text of a list as the list it holds
 * (listArg), a number as one id; plain text still names several by commas or semicolons, as before.
 */
const asList = (v: unknown): string[] =>
  (Array.isArray(v) || typeof v === "number" || jsonList(v) ? listArg(v) : typeof v === "string" ? v.split(/\s*[,;]\s*/) : []).map((s) => String(s ?? "").trim()).filter(Boolean);

/** A question for the start to return: typed, so `"ask" in` tells it from the work. */
const askBack = (ask: string): { ask: string } => ({ ask });

/**
 * WHICH DEAL AND WHICH FORMS, read before anything is filled. Reads only, so the module can ask it
 * in the turn before the packet is sent to the background (packetAskFirst, Flow 1 bridge 10-05).
 */
async function packetStart(biz: Biz, args: FillPacketArgs, said: string) {
  // The deal Claude named by its #id (step 5, the owner's order 10-21: no gate on the conversation's client).
  const found = await dealOfCallLoosely(biz.id, undefined, said, (args as { dealId?: unknown }).dealId);
  if ("ask" in found) return askBack(found.ask);
  const deal = await getDeal(biz.id, found.dealId);
  if (!deal) return askBack("That deal is gone.");
  const all = await templatesOf(biz.id);
  if (!all.length) {
    return askBack("You have no forms on file yet. Drop each of your Word forms into the conversation once (the letter of intent, your addenda, your exhibits), confirm where each blank comes from, and every packet after fills from the deal.");
  }

  // WHICH FORMS: the ones Claude named by their #ids; with none named, the same forms as this
  // deal's last packet (a record of this deal, not recency across deals).
  // Only orders the forms listed for Claude: the deal's own stored kind compared exactly, never a pattern.
  const letterKind = isPurchaseDeal(deal.kind) ? "loi_purchase" : "loi_lease";
  // A PACKET IS ANY OF HIS FORMS, so the list for Claude names no kind as missing (the bridge, 10-08: asked for
  // his listing agreement on a sale listing, with that form on file, the note said "No purchase offer form is on
  // file ... ask for his purchase offer form"). The letter's kind only told the list which form to put first.
  const anyKind = "other";
  // A WORD FILE HE JUST SENT, PASSED BY ITS UPLOAD ID (the same run: "fill my listing agreement using this
  // template only" with the form attached was filled on the OTHER form, a second copy, with no word; the
  // tester's own sentence on 43). Already one of his forms: that form, and no other. Not yet: nothing is
  // filled, and Claude is told the two calls, since which kind of form it is is Claude's to say.
  // parse-only: field-name syntax and blank tokens / names in a list
  const idOf = (v: unknown) => { const n = Number(String(v ?? "").trim().replace(/^#/, "")); return Number.isInteger(n) && n > 0 ? n : null; };
  const upload = idOf(args.uploadId);
  let fromUpload: (typeof all)[number] | null = null;
  if (args.uploadId != null && String(args.uploadId).trim() !== "") {
    const doc = upload != null ? (await (await import("../../db")).getBusinessDocumentRows(biz.id)).find((d) => d.id === upload) : undefined;
    if (!doc) return askBack(`There is no upload ${String(args.uploadId)}. Nothing in the packet was filled.`);
    fromUpload = all.find((t) => !!doc.fileKey && t.fileKey === doc.fileKey) ?? null;
    if (!fromUpload) {
      // Not one of his forms yet (plan 11-03, item 2.5; DECISIONS 1ar): nothing filled, nothing in its place; the next steps as data.
      return askBack(resultText(`${doc.fileName} is not one of your forms yet, so nothing in the packet was filled.`, { made: false, uploadId: doc.id, isForm: false },
        [{ job: "change_record", kind: "template", args: { op: "file", patch: { uploadId: doc.id } } }, { job: "fill_document", kind: "packet" }]));
    }
  }
  const single = idOf(args.templateId);
  const asked = fromUpload ? [`#${fromUpload.id}`] : single != null ? [`#${single}`, ...asList(args.forms)] : asList(args.forms);
  const chosen: typeof all = [];
  if (asked.length) {
    for (const phrase of asked) {
      // Each form is the template Claude named by its #id ("#12"), and no other (the owner's rule,
      // 10-05): a name, or the literal "loi", lists his templates for Claude and fills nothing.
      const pick = await pickTemplate(biz.id, anyKind, phrase, deal.id, undefined, undefined, FORMS_ARG);
      // Not filled: the forms listed for Claude, and nothing written, so the call that comes back
      // with the ids records the terms once.
      if (!pick) return askBack(`No form on file matches "${phrase}". Nothing in the packet was filled.`);
      if ("ask" in pick) return askBack(pick.ask);
      if (!chosen.some((t) => t.id === pick.tpl.id)) chosen.push(pick.tpl);
    }
  } else {
    // THE FORMS ARE CLAUDE'S TO NAME (step 5, the owner's order 10-21): never the deal's last packet's by default.
    return askBack(templateNote(all, anyKind, undefined, `no forms were named for the packet on ${deal.title}, so nothing was filled.`, [], FORMS_ARG));
  }
  // A LEASE'S FORM IS NOT FILLED FOR A SALE DEAL, NOR A SALE'S FOR A LEASE DEAL (the owner, 10-10; kindFits.ts): the
  // whole packet is turned back, nothing filled, by each chosen form's own stored kind. A form of any other kind
  // (an addendum, an exhibit, an agreement) is neither and is filled as before.
  for (const tpl of chosen) {
    const formKind = await formKindAsk(biz.id, deal, formSaid(tpl), "Nothing in the packet was filled");
    if (formKind) return askBack(formKind);
  }
  return { deal, chosen };
}

/** How this tool takes a form: `forms`, a list of template ids. Said in every list of his forms it hands Claude (a tester's live turn, 10-08). */
// NO EXAMPLE ID (the test lane, 10-09): the note read (one form: ["#27"]) whatever forms he had, and a tester's failing
// call carried exactly "#27". An example number can be copied back as if it were one of his forms; the ids are in the list.
const FORMS_ARG = { one: "forms set to a list holding the #id of each form that fits, each as it is written in this list (a list even for one form)" };

/**
 * AN AGREEMENT IS NOT AN OFFER (the desk, 10-13): his representation or listing agreement on a tenant's or a buyer's deal
 * records no round and moves no stage. Its stored kinds compared exactly.
 */
function agreementOnlyFor(deal: { kind: string }, chosen: Array<{ kind: string }>): boolean {
  return (deal.kind === "tenant_rep" || deal.kind === "buyer_rep")
    && chosen.length > 0 && chosen.every((t) => t.kind === "rep_agreement" || t.kind === "listing_agreement");
}

/**
 * WHAT AN AGREEMENT PRINTS OF ITS TERMS, READ ONLY (step 5, the owner's order 10-21): its lead's agreement terms as stored,
 * nothing passed with the call over them. Terms are written before by change_record; the fill and its look print what is on file.
 */
async function agreementTermsToPrint(businessId: number, deal: { id: number }): Promise<Record<string, string>> {
  const { leadRows } = await import("./leadStore");
  return (await leadRows(businessId, { dealId: [deal.id] })).sort((a, b) => b.id - a.id)[0]?.agreement?.terms ?? {};
}

/** What fill_document packet would answer without filling (which deal, which forms), or null. Reads only. */
export async function packetAskFirst(biz: Biz, args: FillPacketArgs, said = ""): Promise<string | null> {
  const ask = await packetAskOnce(biz, args, said);
  // A stop asking for a corrected call, typed for the loop (turnPayload.ts markStoppedForCorrection): its resend runs again.
  if (ask) markStoppedForCorrection();
  return ask;
}
async function packetAskOnce(biz: Biz, args: FillPacketArgs, said: string): Promise<string | null> {
  const start = await packetStart(biz, args, said);
  if ("ask" in start) return start.ask;
  // EVERY FORM IS FILLED BY CODE FROM ITS LINKED FIELDS (plan 11-03, item 2.5): each form ready, as the letter's own (loiWork.ts
  // formReadyAsk): its blanks linked, his yes to its map. Nothing about a blank, a line or a word of a form is asked of Claude.
  const asks: string[] = [];
  for (const tpl of start.chosen) {
    const ask = await formReadyAsk(biz, start.deal, tpl as never, { dealId: start.deal.id, templateId: tpl.id });
    if (ask) asks.push(ask);
  }
  return asks.length ? asks.join(" ") : null;
}

export async function execFillPacket(biz: Biz, args: FillPacketArgs, said = ""): Promise<string> {
  const start = await packetStart(biz, args, said);
  if ("ask" in start) { markStoppedForCorrection(); return start.ask; }
  const { deal, chosen } = start;
  // AN AGREEMENT IS NOT AN OFFER (the desk, 10-13, from the tester's #3616 to #3622: his representation agreement's 12
  // months, 3% and November 1 start were recorded as "your offer", with the start as rental commencement, and the deal
  // moved to negotiating). Filling his representation or listing agreement records no round and moves no stage; its
  // commission and term are on the agreement itself, and its days and its signing go on the lead.
  // On a tenant's or a buyer's deal, where a round reads as an offer (the desk's (b), 10-13). A listing agreement on a
  // listing deal keeps T2: its terms are the listing's own, recorded so a fill again reads them from the deal.
  const agreementOnly = agreementOnlyFor(deal, chosen);
  // THE PACKET IS FILLED FROM WHAT IS ON FILE (step 5, the owner's order 10-21): a term he says is recorded before, by
  // save_round (the terms; an agreement's terms on its lead, op agreement); nothing is written here but the forms.
  const recordedTerms: { line: string; lead?: string } = { line: "" };
  const recordedLine = "";
  // An agreement prints its terms as kept on its lead (read only).
  const agreementSaved = agreementOnly ? await agreementTermsToPrint(biz.id, deal) : {};
  wroteOnDeal(biz.id, deal.id);

  // Each form filled from the same record, filed as its own Word file.
  const packetKey = `${deal.id}-${Date.now().toString(36)}`;
  const filled: Array<{ form: string; title: string; slug: string | null; pdf: Buffer | null; rows: Array<{ field?: string | null; label: string; state: string }>; left: string[] }> = [];
  const failed: string[] = [];
  /** Why each was not filled, as the fill said it: kept and logged (pass 2, D13). */
  const whyFailed: string[] = [];
  const unplaced: Array<{ id: number; name: string }> = [];
  /** Each form whose blank map he has not confirmed (D4), with the map for Claude to show him. */
  const toConfirm: string[] = [];
  const unplacedText: string[] = [];
  /** Names Claude placed a blank on that are no field and no term on this deal: said back, with the fields. */
  const noField: string[] = [];
  /** How a blank is named kept a value out of a form (generate.ts writerSays): said to Claude, form by form. */
  const naming: string[] = [];
  for (const tpl of chosen) {
    const isLetter = tpl.kind === "loi_lease" || tpl.kind === "loi_purchase";
    // Titled from its form (FIX4 D, loiWork.ts formDocumentTitle): what the form calls itself, a letter of intent form by its kind, else its name.
    const title = `${formDocumentTitle(tpl as never, deal.kind)}: ${deal.title}`;
    try {
      // FILLED BY CODE FROM THE FORM'S LINKED FIELDS AND THE DEAL'S RECORDS (plan 11-03, item 2.5): a letter form as fill_letter fills it
      // (generate.ts fillLetter, the deal and the form only); any other form from its saved map, an agreement's terms as kept on its lead.
      const out = isLetter ? await fillLetter(biz.id, { dealId: deal.id, templateId: tpl.id })
        : await generateLetter(biz.id, { dealId: deal.id, templateId: tpl.id, overrides: agreementSaved as never },
          { fileKey: tpl.fileKey, fileName: tpl.fileName, placeholders: (tpl.placeholders ?? []) as MappedPlaceholder[] });
      // EACH BLANK STILL STANDING CARRIES THE FORM'S OWN LINE IT STANDS IN (the tester's #3771, 10-16: the ask for the one
      // blank left read "what should Bayline Commercial find as the client's exclusive broker?", a question made from its
      // name). Found as text on the filled page, by its token and its row label (lineOfBlank); nothing read for meaning.
      const pageLines = formTextOf(out.buffer).split("\n").map((l) => l.trim()).filter(Boolean);
      const placed = new Map((out.missing ?? []).map((p) => [p.token, p]));
      const rows = (out.check.rows as Array<{ field?: string | null; label: string; value: string | null; state: "ok" | "missing" | "untraced"; naming?: boolean; token?: string }>)
        .map((r) => {
          const line = r.state === "missing" && r.token ? lineOfBlank({ token: r.token, rowLabel: placed.get(r.token)?.rowLabel }, pageLines) : null;
          // parse-only: field-name syntax and blank tokens / names in a list
          return line ? { ...r, line: line.replace(/\s+/g, " ") } : r;
        });
      const blanks = rows.filter((r) => r.state === "missing");
      const { key } = await storagePut(`forms/${biz.id}/${Date.now()}-${out.fileName}`, out.buffer, DOCX, { bucket: ENV.supabaseDocsBucket });
      let slug: string | null = null;
      if (key) {
        slug = documentSlug(isLetter ? "loi" : "form", title);
        await fileDocument({
          businessId: biz.id, kind: isLetter ? "loi" : "form", title, status: "ready", slug,
          dealId: deal.id, templateId: tpl.id, fileKey: key, fileName: out.fileName,
          // A letter in a packet, and each form filled in it, is his alone until his approved email to it goes or he
          // shares its link (the desk, 10-15; each form too, the desk 10-16: two forms filed here carried no mark).
          heldUntilShared: true,
        }, {
          paper: {
            packetKey,
            // Two blanks of one form on one field are each kept by their own line (blankNames.ts namesOnList).
            blanks: namesOnList(blanks, deal.kind),
            // The round of terms it was filled from, by its #id (migration 0076).
            ...(out.roundId != null ? { termsRoundId: out.roundId } : {}),
          },
          fields: letterFields(rows, isPurchaseDeal(deal.kind)),
        });
      }
      filled.push({ form: tpl.name, title, slug, pdf: await wordFileToPdf(out.buffer, out.fileName, title), rows, left: out.leftAsWritten ?? [] });
      // parse-only: field-name syntax and blank tokens / names in a list
      for (const f of out.blankMap?.unknownFields ?? []) if (!noField.includes(f)) noField.push(f);
      naming.push(...writerSays(out).map((say) => `on ${tpl.name}: ${say}`));
    } catch (e) {
      // A form whose blanks are not placed yet is said as that, not as a passing failure.
      // A form whose blank map he has not confirmed (D4): its map is shown to him; nothing of it is filled until his yes.
      if (e instanceof MapNotConfirmed) { toConfirm.push(`${tpl.name} (#${tpl.id}): ${e.ask}`); continue; }
      if (e instanceof NoBlanksPlaced) { unplaced.push({ id: tpl.id, name: tpl.name }); unplacedText.push(`#${tpl.id} ${tpl.name}:\n${await formText(tpl)}`); continue; }
      // WHY IT WAS NOT FILLED IS KEPT (pass 2, D13, job #3165, trace 4106: the listing agreement was "not filled" and only the
      // form's name was kept; the error itself was neither logged nor returned): logged, and handed to Claude to say plainly.
      const why = (e as Error)?.message?.split("\n")[0] ?? String(e);
      console.error(`[packet] biz=${biz.id} deal #${deal.id}: ${tpl.name} (#${tpl.id}) was not filled: ${why}`);
      failed.push(tpl.name);
      whyFailed.push(`${tpl.name}: ${why}`);
    }
  }
  // A form with no blank linked yet: link_form_blanks on it, as data (generate.ts placeLetterBlanksFirst); nothing about blanks is said to him.
  // Nothing filled and blanks to link: a stop asking for a corrected call (markStoppedForCorrection).
  if (!filled.length && unplaced.length) { markStoppedForCorrection(); return placeLetterBlanksFirst(unplaced, unplacedText.join("\n\n")); }
  if (!filled.length && toConfirm.length) { markStoppedForCorrection(); return toConfirm.join("\n\n"); }
  // WHY EACH WAS NOT FILLED IS KEPT (pass 2, D13): as data, the fill's own words, never shown to him as they are.
  if (!filled.length) return resultText(`I could not fill ${failed.join(", ")}. Nothing was sent.`, { made: false, failed: whyFailed });

  // One PDF of them all, filed as the deal's packet, carrying the packet's blanks so it is
  // not sent with holes in it.
  const blanks = packetBlanks(filled, deal.title, deal.kind);
  const name = `Packet: ${deal.title}`;
  // ONE FORM IS ITS OWN PDF, WITH NO COVER PAGE (the tester's representation agreement, 10-16: a single form came as two
  // pages, a cover listing one document, then the form). The cover lists the forms of a packet of more than one; a lone
  // form whose PDF could not be made keeps the cover, so the file still names it.
  const { bytes, skipped } = filled.length === 1 && filled[0].pdf
    ? { bytes: filled[0].pdf, skipped: [] as string[] }
    : await mergePacket(name, biz.name, filled.map((f) => ({ title: f.title, bytes: f.pdf })));
  const { key } = await storagePut(`packets/${biz.id}/${Date.now()}.pdf`, bytes, "application/pdf", { bucket: ENV.supabaseDocsBucket });
  let link = "";
  if (key) {
    const slug = documentSlug("packet", name);
    await fileDocument({
      businessId: biz.id, kind: "packet", title: name, status: "ready", slug,
      // parse-only: field-name syntax and blank tokens / names in a list
      dealId: deal.id, fileKey: key, fileName: `${name.replace(/[^\w.-]+/g, "-")}.pdf`,
      // His alone until his approved email to it goes or he shares its link (the desk, 10-15; docWork.letterHeldUntilSent).
      heldUntilShared: true,
    }, {
      paper: { packetKey, contents: filled.map((f) => f.title), blanks: blanks.map((b) => b.name) },
      // parse-only: field-name syntax and blank tokens / names in a list
      links: { template: chosen.filter((t) => !failed.includes(t.name)).map((t) => t.id) },
    });
    link = absoluteUrl(`/d/${slug}.pdf`);
    // THE FINISHED FILL'S OWN MESSAGE CARRIES ITS OWN LINK (the tester's #3773, 10-16: the message written behind the
    // conversation said "the packet is ready at the link above" and no link stood in it). Stated by code in front of the
    // writer's words (turnPayload.ts stated); nothing outside a background fill reads it.
    addTurnStated(`Your packet for ${deal.title}: ${link}`);
    // Its card with Open, Download PDF and View deal rides the message, from the chat or the background (filedPaper.ts).
    addFiledPaperCard({ kind: "packet", title: name, slug, word: false, dealId: deal.id, blanks: blanks.map((b) => b.name), about: deal.title });
  }

  const n = filled.length;
  const lines = [
    // A deal that was lost: said first, before anything about the packet (Bug 244).
    ...(recordedTerms.lead ? [recordedTerms.lead, ""] : []),
    `**Filled ${n} form${n === 1 ? "" : "s"} for ${deal.title}** from the deal's record, as one packet${link ? `: ${link}` : " (the PDF could not be filed just now; each form is in Documents)"}.${recordedLine}${link ? ` ${ONLY_YOU_PACKET}` : ""}`,
    ...filled.map((f, i) => `${i + 1}. ${f.form}${f.slug ? `: ${absoluteUrl(`/d/${f.slug}.pdf`)}` : ""}`),
    ...(failed.length ? [`Not filled: ${failed.join(", ")}.`] : []),
    ...(skipped.length ? [`Listed on the cover but not in the PDF: ${skipped.join(", ")} (open ${skipped.length === 1 ? "it" : "them"} from Documents).`] : []),
    "",
  ];
  // BLANKS LEFT AS THE FORM WRITES THEM ARE SAID (the bridge, 10-08: a listing agreement's start and end lines were
  // left standing on Claude's "optional" and the reply said "Nothing is blank"). They are not counted as blank and
  // nothing is asked for them; he is told they stand in the file, and Claude how one is placed on the record.
  const left = filled.filter((f) => f.left.length);
  if (left.length) {
    lines.push(
      `**Left as your form writes ${left.length === 1 && left[0].left.length === 1 ? "it" : "them"}, not filled:** ${left.map((f) => `${f.left.join(", ")}${n > 1 ? ` (${f.form})` : ""}`).join("; ")}.`,
      "",
    );
  }
  if (blanks.length) {
    lines.push(
      `**Still blank, each asked once across the packet (${blanks.length}):**`,
      ...blankLines(blanks, n),
      "",
      "Nothing has been sent.",
    );
  } else {
    lines.push(`**${left.length ? "Every other blank" : "Every blank"} found on ${n === 1 ? "this form" : "these forms"} is filled.** ${READ_BEFORE_IT_GOES} Nothing has been sent.`);
  }
  // WHAT THE FILL FOUND, AS DATA (plan 11-03, item 2.5; DECISIONS 1ar): each still-blank line with the form's own line (the owner, 10-05:
  // asked once, by its line), how a blank's naming kept a value out (generate.ts writerSays), a field no blank can be on, a form with no
  // blank linked yet, why a form was not filled; and the next steps: link_form_blanks on a form that needs it, the packet's held email.
  const asked = blanks.filter((b) => !b.naming);
  return resultText(lines.join("\n"), {
    made: true, dealId: deal.id, forms: filled.map((f) => f.form),
    ...(asked.length ? { ask: "blanks", blanks: asked.map((b) => ({ name: b.name, ...(b.line ? { line: b.line } : {}) })) } : {}),
    ...(left.length ? { leftAsWritten: left.map((f) => ({ form: f.form, places: f.left })) } : {}),
    ...(naming.length ? { naming } : {}),
    ...(noField.length ? { noField, fields: [...LETTER_FIELDS_SAID] } : {}),
    ...(unplaced.length ? { notLinked: unplaced.map((u) => ({ templateId: u.id, name: u.name })), formText: unplacedText.join("\n\n") } : {}),
    ...(whyFailed.length ? { failed: whyFailed } : {}),
  }, [
    ...unplaced.map((u) => ({ job: "link_form_blanks", ids: { templateId: u.id } })),
  ]);
}
