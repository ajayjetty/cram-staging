/**
 * THE LOOP'S OWN TOOLS' FORMS (G3.15, 10-18): resolve_entity, hand_to_operator, remember, read_file, recall, open_files and
 * answer_changes, each one zod form with each field's meaning. The JSON the model reads is made from it by toolSchema.ts;
 * nothing here is written as JSON by hand. The tools read what Claude sent as they did; these forms are what it is shown.
 */
import { z } from "zod";
import { REMEMBER_REPLACES_LINE } from "./oneLayer";

const nothingOr = <T extends z.ZodTypeAny>(t: T) => t.nullable();

/** WHICH RECORD HE MEANS (item 2.8, server/resolver.ts resolveRef): a typed reference, never his words for code to read. */
export const RESOLVE_FORM = z.object({
  by: z.enum(["id", "shown", "value"]),
  kind: nothingOr(z.string()),
  id: nothingOr(z.number()),
  n: nothingOr(z.number()),
  field: nothingOr(z.string()),
  value: nothingOr(z.union([z.string(), z.number()])),
}).strict();

export const HANDOFF_FORM = z.object({
  what: z.string(),
  why: z.string(),
  about: nothingOr(z.string()),
  aboutKind: nothingOr(z.enum(["contact", "property", "deal", "tenancy"])),
  aboutId: nothingOr(z.number()),
}).strict();

/** remember, with `replaces`: the earlier fact this corrects (oneLayer.ts REMEMBER_REPLACES_LINE says it in the description). */
export const REMEMBER_FORM = z.object({
  fact: z.string(),
  about: nothingOr(z.string()),
  aboutKind: nothingOr(z.enum(["contact", "property", "deal"])),
  aboutId: nothingOr(z.number()).describe("That record's id, as a tool returned it; never guessed. Null: a note about the business."),
  email: nothingOr(z.string()),
  phone: nothingOr(z.string()),
  replaces: nothingOr(z.string()),
}).strict();
export { REMEMBER_REPLACES_LINE };

export const READ_FILE_FORM = z.object({
  fileId: nothingOr(z.string()), name: nothingOr(z.string()),
  part: nothingOr(z.number()).describe("With no file named: the page of the list of the owner's files. A file is always read whole."),
  templateId: nothingOr(z.string()),
}).strict();

export const RECALL_FORM = z.object({ about: nothingOr(z.string()) }).strict();

export const OPEN_FILES_FORM = z.object({
  fileIds: z.array(z.union([z.string(), z.number()])),
});

export const ANSWER_CHANGES_FORM = z.object({
  answer: z.enum(["yes", "no", "undo"]), change: nothingOr(z.string()), step: nothingOr(z.string()),
}).strict();
