/**
 * WHO SIGNED A SIGNED COPY, AND WHO ACCEPTED BY HIS WORD ONLY, AS THE SIGNATURES' DESCRIPTION (Improvement 95; the old
 * signatures tool rebuilt on the descriptions, 10-18). One record per deal, its blocks and his words typed rows
 * (signatureStore.ts):
 *   op record     (no targetId) on a deal: the signature blocks Claude read off the signed copy (fileId; marked when read
 *                 off a scan), each side by its block (a newer read of a side takes the older one's place, kept marked),
 *                 and the sides he says accepted, by his word (with the day he gives, else today), never shown as signed.
 *                 When he names two sides or more with the day, the deal's agreed terms are dated as accepted that day too.
 *   view on_deal  where each side stands on a deal: signed (with the file's words and the day), accepted by his word,
 *                 or nothing read yet.
 * The day he gives is kept only when he said it (provenance): a day guessed is asked back and nothing is kept. Nothing is
 * sent and no closing step is changed here.
 */
import { todayInZone } from "../../../entities/hisDay";
import { z } from "zod";
import type { DoorOverlay } from "../../../records/doors";
import type { Applied, ApplyCtx, OpSpec, Patch, ViewSpec } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { provenanceForm, type EntityContract } from "../../../entities/defineEntity";
import { gateSaid } from "../../../provenanceGate";
import { getBusinessById, getBusinessDocumentOf } from "../../../db";
import { createTask, tasksByIds } from "../../../taskStore";
import { dealValues } from "../../../taskTies";
import { forClaude } from "../../../whichOne";
import { SCAN_CHECK, scannedRow } from "../../../documentLimits";
import { sameValue } from "../../../../shared/sameValue";
import { insertSignatures, saveSignatures, signatureRecords, type Block, type ByWord, type SignatureRecord } from "../signatureStore";
import { sayAccepted, sayAcceptedLong, setAcceptedOn } from "../acceptedOn";
import { lastAgreed } from "../dealTerms";
import { turnActedOnDeal, workedOnDeal } from "../lastList";
import { dealRec } from "./dealWrites";
import { SIGNATURES, SIGNATURE_BLOCK, SIGNATURE_WORD } from "./signatures";
import { dealInBook } from "./deal";
import { inputId } from "../../../records/inputId";

export const SIGNATURES_PREFIX = "Signatures: ";
const refuse = (words: string): never => { throw new RefusedWrite(words); };
type Kept = { blocks: Block[]; byWord: ByWord[] };
// parse-only: a side's name, its case and marks aside, for equality of sides
const sideKey = (s: string) => s.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();

/** Where each side stands, as he reads it: every signer of a side with its own day (the test lane, 10-09). Pure. */
export function standing(k: Kept): string[] {
  const parties = Array.from(new Set([...k.blocks.map((b) => b.party), ...k.byWord.map((w) => w.party)]));
  return parties.flatMap((p) => {
    const blocks = k.blocks.filter((x) => x.party === p);
    const w = k.byWord.filter((x) => x.party === p).pop();
    const one = (b: Block | undefined): string => {
      const who = `${p.charAt(0).toUpperCase()}${p.slice(1)}${b?.name ? ` (${b.name})` : ""}`;
      const scan = b?.scanned ? `, ${SCAN_CHECK}` : "";
      if (b?.signed) return `- ${who}: signed${b.date ? ` ${b.date}` : ""} ("${b.quote}", ${b.file})${scan}`;
      const notSigned = b ? `not signed on ${b.file} ("${b.quote}")${scan}` : "no signed copy read";
      if (w?.toldOn) return `- ${who}: accepted on ${sayAcceptedLong(w.acceptedOn)}, by your word given ${sayAcceptedLong(w.toldOn)} ("${w.said}"), ${notSigned}`;
      return w ? `- ${who}: accepted by your word on ${sayAcceptedLong(w.acceptedOn)} ("${w.said}"), ${notSigned}` : `- ${who}: ${notSigned}`;
    };
    return blocks.length ? blocks.map(one) : [one(undefined)];
  });
}

/** The deal's kept record, the one whose task is still on his list; null when none. A failed read throws. */
async function keptFor(businessId: number, dealId: number): Promise<SignatureRecord | null> {
  const recs = await signatureRecords(businessId, { dealId: [dealId] });
  if (!recs.length) return null;
  const onList = new Set((await tasksByIds(businessId, recs.map((r) => r.taskId))).filter((t) => t.removedAt == null).map((t) => t.id));
  return recs.find((r) => onList.has(r.taskId)) ?? null;
}

const standingSaid = (dealTitle: string, k: Kept, notes: string[] = []): string => {
  const lines = standing(k);
  if (!lines.length) return `No signed copy has been read for ${dealTitle}, and nobody is recorded as accepting. Upload the signed copy and ask me to read who signed.`;
  return [`Signatures on ${dealTitle}:`, ...lines, ...notes, ...(k.byWord.some((w) => !k.blocks.some((b) => b.party === w.party && b.signed)) ? ["Accepted by your word is not signed: the signed copy is still to come."] : [])].join("\n");
};

/** The day he gives that sides accepted, kept only when he said it. */
const RECORD_PROVENANCE = provenanceForm([[SIGNATURE_WORD as unknown as EntityContract, ["acceptedOn"]]]);
const DAY = (SIGNATURE_WORD.createSchema.shape as Record<string, z.ZodTypeAny>).acceptedOn;
const RECORD_FORM = {
  dealId: z.number().int().positive().describe("The deal, by #id."),
  fileId: z.number().int().positive().optional().describe("The signed copy he uploaded, by its #id, when blocks are passed."),
  blocks: z.array(z.object({
    party: z.string().trim().min(1).max(80).describe("The side the block is for: tenant, landlord, buyer, seller, guarantor..."),
    name: z.string().trim().max(200).optional().describe("The name on the block, as the file has it."),
    signed: z.boolean().describe("true when the block is signed."),
    date: z.string().trim().max(80).optional().describe("The date beside the signature exactly as the file writes it; only on a signed block."),
    quote: z.string().trim().min(1).describe("The block's words on the file, as read."),
  }).strict()).optional().describe("Each signature block as you read it off the signed copy."),
  acceptedBy: z.array(z.string().trim().min(1).max(80)).optional().describe("The sides he says accepted, by his word (never shown as signed)."),
  acceptedOn: DAY.optional().describe("The day he says those sides accepted, YYYY-MM-DD; left out when he gives no day (then today)."),
  ...RECORD_PROVENANCE.shape,
};

async function record(businessId: number, rawPatch: Patch, ctx: ApplyCtx): Promise<Applied> {
  // The day he gave is kept only when he said it: a day passed and not stated, or guessed, is asked back and nothing is kept.
  if (typeof rawPatch.dealId !== "number") refuse(`Which deal? Nothing was kept.`);
  const { patch } = gateSaid(RECORD_PROVENANCE, rawPatch, ["acceptedOn"], "op record again with acceptedOn named in stated, once he gives the day.");
  const d = await dealRec(businessId, inputId(patch.dealId, "dealId"));
  if (!d || !dealInBook(d)) refuse(`There is no deal #${patch.dealId} in the book. Nothing was kept.`);
  const deal = d!;
  workedOnDeal(businessId, deal.id);
  const said = ctx.reason;
  let before: SignatureRecord | null;
  try { before = await keptFor(businessId, deal.id); } catch (e) {
    console.error(`[signatures] biz=${businessId} deal ${deal.id}: the kept signatures could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return refuse(`The signatures kept for **${deal.title}** could not be read just now, so nothing was kept or changed.`);
  }
  const kept: Kept = { blocks: [...(before?.blocks ?? [])], byWord: [...(before?.byWord ?? [])] };
  const notes: string[] = [];
  const blocksIn = (patch.blocks as Array<{ party: string; name?: string; signed: boolean; date?: string; quote: string }> | undefined) ?? [];
  if (blocksIn.length) {
    if (typeof patch.fileId !== "number") refuse("Which file is the signed copy? Pass its #id from his uploads. Nothing was kept.");
    const doc = (await getBusinessDocumentOf(businessId, inputId(patch.fileId, "fileId"))) as { fileName?: string; label?: string | null; extractedText?: string | null; mimeType?: string | null; fileSize?: number | null } | undefined;
    if (!doc) refuse(`There is no upload #${patch.fileId}. Nothing was kept.`);
    // The file's own name on what was read (a file keeps its name).
    const file = doc!.fileName || `upload #${patch.fileId}`;
    // The blocks are what Claude read and passed (the owner, 10-05: nothing checks them against the file); off a scan, marked so.
    const read: Block[] = blocksIn.map((b) => ({ party: sideKey(b.party), name: b.name?.trim() || null, signed: b.signed, date: b.signed ? (b.date?.trim() || null) : null, quote: b.quote, file }))
      .filter((b) => !!b.party).map((b) => (scannedRow(doc as never) ? { ...b, scanned: true as const } : b));
    // A newer read of a side's block takes the place of the older one.
    kept.blocks = [...kept.blocks.filter((b) => !read.some((n) => n.party === b.party)), ...read];
  }
  // His zone, by the app's one rule (server/timezone.ts safeZone).
  const tz = (await import("../../../timezone")).safeZone(((await getBusinessById(businessId)) as { timezone?: string | null } | undefined)?.timezone);
  const today = todayInZone(tz);
  const acceptedOn = typeof patch.acceptedOn === "string" ? patch.acceptedOn : null;
  const named = Array.from(new Set(((patch.acceptedBy as string[] | undefined) ?? []).map(sideKey).filter(Boolean)));
  for (const p of named) {
    if (!said.trim()) continue;
    const had = kept.byWord.find((w) => w.party === p);
    const word: ByWord = acceptedOn ? { party: p, acceptedOn, toldOn: today, said: said.trim() } : { party: p, acceptedOn: today, said: said.trim() };
    // The same word again changes nothing; another word takes the older one's place (kept, marked).
    if (had && had.acceptedOn === word.acceptedOn && (had.toldOn ?? null) === (word.toldOn ?? null) && had.said === word.said) continue;
    kept.byWord = [...kept.byWord.filter((w) => w.party !== p), word];
  }
  const plain = (k: Kept) => ({ blocks: k.blocks.map(({ rowId: _r, ...b }) => b), byWord: k.byWord.map(({ rowId: _r, ...w }) => w) });
  const changed = !sameValue(plain(kept), plain({ blocks: before?.blocks ?? [], byWord: before?.byWord ?? [] }));
  // rule4-ok: an id not yet made starts at zero, not a stored value (named alike only since page_section_ref.recordId)
  let recordId = before?.recordId ?? 0;
  if (changed) {
    const wctx = { op: "signatures", said };
    if (before) {
      const w = await saveSignatures(businessId, before, kept, wctx);
      if (!w.ok) refuse(`The signatures kept for **${deal.title}** were changed by something else at the same moment, so nothing was kept. Say it again.`);
    } else {
      recordId = (await insertSignatures(businessId, async () => (await createTask(businessId, {
        title: `${SIGNATURES_PREFIX}${deal.title}`.slice(0, 512), description: "Who signed and who has not, and who accepted by his word only.",
        status: "done", recordKind: "signatures", ...dealValues({ id: deal.id, title: deal.title }),
      }, wctx)).id, { dealId: deal.id, dealTitle: deal.title, ...kept }, wctx)).recordId;
    }
  }
  // BOTH SIDES ACCEPTED ON A DAY HE GAVE: the agreed terms carry that day too. Two or more of the sides Claude typed, a
  // guarantor apart: the typed list, never a word of his sentence.
  if (acceptedOn && said.trim() && named.length) {
    if (named.filter((p) => p !== "guarantor").length >= 2) {
      let unread = false;
      const agreed = await lastAgreed(businessId, deal.id, deal.kind).catch((e: unknown) => {
        console.error(`[signatures] biz=${businessId} deal #${deal.id}: the agreed terms could not be read: ${(e as Error)?.message ?? e}`);
        unread = true;
        return null;
      });
      if (unread) notes.push("The agreed terms could not be read just now, so their acceptance date was not set.");
      else if (!agreed) notes.push("No terms are recorded as agreed on this deal, so there is no agreed round to date.");
      else notes.push(await setAcceptedOn(businessId, agreed.id, acceptedOn).catch((e: unknown) => { console.error(`[signatures] biz=${businessId} round #${agreed.id}: the acceptance date could not be saved: ${(e as Error)?.message ?? e}`); return false; })
        ? `The agreed terms are now dated as accepted on ${sayAccepted(acceptedOn)}.`
        : "The agreed terms' own acceptance date could not be saved.");
    } else {
    }
  }
  const { SIGNATURES_STORE } = await import("./index");
  const p = recordId ? await SIGNATURES_STORE.get(businessId, recordId) : null;
  const after = p ? rowOfProjection(SIGNATURES, p) : { id: 0, label: deal.title, fields: { dealId: deal.id } };
  return { before: { id: after.id, label: after.label, fields: {} }, after, wrote: changed, changed: [], said: standingSaid(deal.title, kept, notes) };
}

const SIGNATURE_OPS: Record<string, OpSpec> = {
  record: {
    effect: "internal", creates: true, fields: [], form: RECORD_FORM, notOnCard: ["stated", "inferred", "blocks"],
    describe: "the signatures on a deal (dealId): the blocks you read off the signed copy (fileId, blocks: each side, the name, signed or not, the date as written, the file's words), and the sides he says accepted by his word (acceptedBy, with acceptedOn the day he gives, named in stated); nothing is sent",
    example: { say: "both sides accepted on October 3", patch: { dealId: 41, acceptedBy: ["landlord", "tenant"], acceptedOn: "2026-10-03", stated: ["acceptedOn"] } },
    run: (biz, _row, patch, ctx) => record(biz, patch, ctx),
  },
};

const SIGNATURE_VIEWS: Record<string, ViewSpec> = {
  on_deal: {
    one: false, form: { dealId: z.number().int().positive().describe("The deal, by #id.") },
    describe: "where each side stands on a deal: signed (the file's words and the day), accepted by his word, or no signed copy read",
    example: { say: "who has signed the Harrison lease?", args: { dealId: 41 } },
    run: async (biz, _row, args) => {
      const d = await dealRec(biz, inputId(args.dealId, "dealId"));
      if (!d || !dealInBook(d)) return { text: `There is no deal #${args.dealId} in the book.` };
      workedOnDeal(biz, d.id);
      let k: SignatureRecord | null;
      try { k = await keptFor(biz, d.id); } catch { return { text: `The signatures kept for **${d.title}** could not be read just now.` }; }
      return { text: standingSaid(d.title, { blocks: k?.blocks ?? [], byWord: k?.byWord ?? [] }) };
    },
  },
};

export const SIGNATURES_DOOR: DoorOverlay = {
  entities: [SIGNATURES.name],
  synonyms: ["signatures", "who signed", "signed copy", "acceptance"],
  display: ["dealTitle"],
  ops: SIGNATURE_OPS,
  views: SIGNATURE_VIEWS,
  // A change to a deal's signatures is the turn's work on that deal (lastList.ts turnActedOnDeal).
  worked: (businessId, row, how) => turnActedOnDeal(businessId, Number(row.fields.dealId), how === "changed"),
};

/** A signature block or an acceptance by his word is kept by the deal's op record: a newer read of a side takes its place, kept marked. */
export const SIGNATURE_PART_DOORS: DoorOverlay[] = [
  { entities: [SIGNATURE_BLOCK.name], madeBy: { by: "parent", parent: "signatures", op: "record" }, display: ["party", "signerName"], withhold: { update: "a block is read again off the signed copy by op record on the deal's signatures" }, ops: {},
    hiddenUnlessAsked: { hide: [{ fact: "removedAt", set: true }], unless: [], said: "replaced by a newer read" } },
  { entities: [SIGNATURE_WORD.name], madeBy: { by: "parent", parent: "signatures", op: "record" }, display: ["party"], withhold: { update: "his word for a side is given again by op record on the deal's signatures" }, ops: {},
    hiddenUnlessAsked: { hide: [{ fact: "removedAt", set: true }], unless: [], said: "replaced by his word again" } },
];
