/**
 * AN UPLOAD'S WHOLE READING, ONE CONTRACT (item 11, the owner's yes 10-21; table uploadReadings, 0093): the two files Claude's
 * program wrote for a read that landed, whole, the program that read it and the hash of the file's text. Written once per read
 * by the market report reader after its save (marketReportReader.ts), read by a save again with no model call
 * (resaveFromReading.ts). No record kind of the doors: no one asks for it in chat, and it is never changed after it is kept.
 */
import { uploadReadings } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";

/** No length is put on a reading (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
const KEPT = "a reading is kept as it landed and never changed";

export const UPLOAD_READING = defineEntity({
  name: "upload_reading",
  label: "reading of an upload",
  plural: "readings of uploads",
  owner: "realestate",
  table: uploadReadings,
  idColumn: uploadReadings.id,
  tenantColumn: uploadReadings.businessId,
  changeKind: "upload_reading",
  labelField: "textHash", identity: ["textHash"],
  // OUR OWN KEYS AND IDS, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads them.
  display: { hide: { textHash: "the read text's own hash" } },
  facts: {
    uploadId: fact.ref({ label: "upload", column: uploadReadings.uploadId, to: "upload", describe: "The upload it is the reading of, by #id." }),
    rowsFile: fact.words({ label: "rows as printed", column: uploadReadings.rowsFile, maxLength: WHOLE, notFor: [], describe: "rows.jsonl as Claude's program wrote it: every row and value printed." }),
    labelsFile: fact.words({ label: "labels and meanings", column: uploadReadings.labelsFile, maxLength: WHOLE, notFor: [], describe: "labels.json as Claude's program wrote it: each label, its field, unit and basis, and its whole meanings map." }),
    programUploadId: fact.ref({ label: "program from", column: uploadReadings.programUploadId, to: "upload", describe: "The upload whose kept program read it; none: a program written for this file." }),
    textHash: fact.text({ label: "text hash", column: uploadReadings.textHash, maxLength: 64, describe: "sha256 of the file's text it read." }),
    spaces: fact.integer({ label: "spaces", column: uploadReadings.spaces, unit: "count", min: 0, describe: "The spaces the read handed over." }),
    // WHICH HAND-BACK IT HOLDS (0096): the old read's sheet files, or the upload pipeline's typed lines (uploadV2/keep.ts).
    format: fact.enum({ label: "hand-back", column: uploadReadings.format, vocabulary: ["sheet", "jsonl"] as const, describe: "sheet: rows.jsonl and labels.json of the old read; jsonl: the upload pipeline's suites and properties, typed." }),
    readAt: fact.datetime({ label: "read", column: uploadReadings.readAt, describe: "When the read landed." }),
  },
  create: { required: ["uploadId", "rowsFile", "labelsFile", "textHash", "spaces"], forbidden: { readAt: "when the read landed" } },
  update: { forbidden: { format: KEPT, uploadId: KEPT, rowsFile: KEPT, labelsFile: KEPT, programUploadId: KEPT, textHash: KEPT, spaces: KEPT, readAt: KEPT } },
  search: { exclude: { rowsFile: "read whole by the save, never searched", labelsFile: "read whole by the save, never searched", textHash: "compared whole", readAt: "read with the reading" } },
});
