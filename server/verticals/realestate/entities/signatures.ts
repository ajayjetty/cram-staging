/**
 * WHO SIGNED, AND WHO ACCEPTED BY HIS WORD ONLY, ONE CONTRACT PER TABLE (G3.5 R3, 10-17): the deal's record
 * (signatureRecords), each signature block read off a signed copy (signatureBlocks) and each side he says accepted
 * (signatureWords). Every one of those is a typed column (rule 14); they lived as one JSON value on the task
 * (`tasks.record` -> "signatures") until G3.5 (drizzle/pending/g3-5-signatures-copy.ts moves the old values once).
 *
 * A newer read of a side's block, or his word again for a side, takes the older one's place: the older is marked
 * `removedAt`, never deleted (rule 5), and no reader shows it. The record's version is the guard between two writes.
 */
import { signatureBlocks, signatureRecords, signatureWords } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { dealTitleNow } from "../../../entities/follows";

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
const REMOVED = "when a newer one took its place; a list never shows it";

export const SIGNATURES = defineEntity({
  name: "signatures",
  label: "record of signatures", plural: "records of signatures",
  owner: "realestate",
  table: signatureRecords,
  // RC1, the owner 10-23: no copies. The deal's title as the deal holds it now, by its #id.
  follows: { dealTitle: dealTitleNow(signatureRecords.dealId, signatureRecords.businessId, signatureRecords.dealTitle) },
  idColumn: signatureRecords.id,
  tenantColumn: signatureRecords.businessId,
  changeKind: "signature_facts",
  labelField: "dealTitle", identity: ["dealTitle"],
  version: signatureRecords.version,
  facts: {
    taskId: fact.ref({ label: "record", column: signatureRecords.taskId, to: "task", describe: "The record's #id (the #id of the task that carries it)." }),
    dealId: fact.ref({ label: "deal", column: signatureRecords.dealId, to: "deal", describe: "The deal it is about, by #id." }),
    // Read through the deal by its #id (follows above); the column is the title as it was when made: a copy of the deal's title (Rule 5).
    dealTitle: { ...fact.text({ label: "deal (title then)", column: signatureRecords.dealTitle, maxLength: 512, describe: "The deal's title when the record was made." }), copyOf: "deal.title" },
  },
  create: { required: ["taskId", "dealId", "dealTitle"] },
  update: { forbidden: { taskId: "a record stays on its own task", dealId: "one record per deal", dealTitle: "the deal's title when the record was made" } },
});

const PARENT = { fact: "signaturesId", to: () => SIGNATURES as unknown as EntityContract, read: "whole" as const };

export const SIGNATURE_BLOCK = defineEntity({
  name: "signatureBlock",
  label: "signature block",
  owner: "realestate",
  table: signatureBlocks,
  idColumn: signatureBlocks.id,
  tenantColumn: signatureBlocks.businessId,
  changeKind: "signature_block",
  labelField: "party", identity: ["party"],
  parent: PARENT,
  facts: {
    signaturesId: fact.ref({ label: "record", column: signatureBlocks.signaturesId, to: "signatures", describe: "The deal's record of signatures, by #id." }),
    party: fact.text({ label: "side", column: signatureBlocks.party, maxLength: WHOLE, describe: "The side the block is for (tenant, landlord, guarantor...)." }),
    signerName: fact.text({ label: "signer", column: signatureBlocks.signerName, maxLength: WHOLE, describe: "The name on the block, as the file has it." }),
    signed: fact.boolean({ label: "signed", column: signatureBlocks.signed, describe: "true when the block is signed." }),
    dateWritten: fact.text({ label: "dated", column: signatureBlocks.dateWritten, maxLength: WHOLE, describe: "The date beside the signature exactly as the file writes it; only on a signed block." }),
    quote: fact.words({ label: "the file's words", column: signatureBlocks.quote, maxLength: WHOLE, notFor: ["signed"], describe: "The block's words on the file, as read." }),
    fileName: fact.text({ label: "file", column: signatureBlocks.fileName, maxLength: 512, describe: "The signed copy's name as it was on file." }),
    scanned: fact.boolean({ label: "read off a scan", column: signatureBlocks.scanned, describe: "true when it was read off a scanned page." }),
    removedAt: fact.datetime({ label: "replaced", column: signatureBlocks.removedAt, describe: "When a newer read of the side took its place." }),
    // Its place in the record's list, written by the record's own store (signatureStore.ts, columns), read back by it for order.
    position: fact.integer({ label: "place", column: signatureBlocks.position, unit: "count", min: 0, describe: "Its place in the record's list, from 1." }),
  },
  create: { required: ["signaturesId", "party", "signed", "fileName"], forbidden: { removedAt: "a block is replaced by a newer read" } },
  update: { forbidden: { signaturesId: "a block stays on its record", party: "a block of another side is another block" } },
  search: { exclude: { removedAt: REMOVED } },
  rules: [
    (f, c) => (c.touched("dateWritten", "signed") && f.dateWritten != null && f.signed !== true ? "a date beside a signature is on a signed block only." : null),
  ],
});

export const SIGNATURE_WORD = defineEntity({
  name: "signatureWord",
  label: "acceptance by word", plural: "acceptances by word",
  owner: "realestate",
  table: signatureWords,
  idColumn: signatureWords.id,
  tenantColumn: signatureWords.businessId,
  changeKind: "signature_word",
  labelField: "party", identity: ["party"],
  parent: PARENT,
  facts: {
    signaturesId: fact.ref({ label: "record", column: signatureWords.signaturesId, to: "signatures", describe: "The deal's record of signatures, by #id." }),
    party: { ...fact.text({ label: "side", column: signatureWords.party, maxLength: WHOLE, describe: "The side he says accepted." }), ownOf: "the side his word names as accepted; a block's side is the one read off a signed copy" },
    acceptedOn: fact.date({ label: "accepted on", short: "accepted", column: signatureWords.acceptedOn, precision: signatureWords.acceptedOnPrecision, describe: "The day of the acceptance, YYYY-MM-DD: the day he gave, else the day he said it." }),
    toldOn: fact.date({ label: "said on", column: signatureWords.toldOn, precision: signatureWords.toldOnPrecision, describe: "The day he said so, when he gave the day of acceptance himself, YYYY-MM-DD." }),
    said: fact.words({ label: "the words of the acceptance", column: signatureWords.said, maxLength: WHOLE, notFor: ["acceptedOn", "toldOn"], describe: "His sentence, whole." }),
    removedAt: fact.datetime({ label: "replaced", column: signatureWords.removedAt, describe: "When his word again for the side took its place." }),
    // Its place in the record's list, written by the record's own store (signatureStore.ts, columns), read back by it for order.
    position: fact.integer({ label: "place", column: signatureWords.position, unit: "count", min: 0, describe: "Its place in the record's list, from 1." }),
  },
  create: { required: ["signaturesId", "party", "acceptedOn", "said"], forbidden: { removedAt: "replaced by his word again" } },
  update: { forbidden: { signaturesId: "stays on its record", party: "another side is another acceptance", said: "his sentence is kept as it came" } },
  search: { exclude: { removedAt: REMOVED } },
});
