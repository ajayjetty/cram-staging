/**
 * A WORD ONE OF HIS LISTS TOOK ON, ONE CONTRACT (item 10, the owner's yes 10-21: "the fixed word lists grow the way fields
 * already do"). Horizontal: every business's open lists grow the same way; which lists are open is each fact's own (facts.ts
 * `open`, a money fact's `basesOpen`).
 *
 * A row is made the first time a record of his is written with a word its list did not have (store.ts keepWords, in that
 * write's transaction, with where, who and the change set), or by Claude through this door before the word is first used. What
 * a word means is typed on it: for a lease basis, whether the tenant pays the taxes, the insurance, the common area costs and
 * the structure (null: not stated); a cost worked out by basis reads these (realestate basisMeaning.ts), never the word.
 * A word is never renamed (another word is another row) and never deleted (rule 5).
 */
import { vocabularyWords } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore, rowsOf } from "../store";

export const VOCABULARY_WORD = defineEntity({
  name: "vocabulary_word",
  label: "word of one of your lists",
  plural: "words of his lists",
  owner: "horizontal",
  table: vocabularyWords,
  idColumn: vocabularyWords.id,
  tenantColumn: vocabularyWords.businessId,
  changeKind: "vocabulary_word",
  labelField: "value", identity: ["value"],
  // OUR OWN KEYS AND IDS, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads them.
  display: { hide: { list: "our code for it, never on a card (the owner 10-24, rule 9)", firstRecordId: "a record's own #id", changeKey: "the change set's own key on the record of changes" } },
  facts: {
    list: fact.text({ label: "list", column: vocabularyWords.list, maxLength: 48, match: "whole", describe: "The list it is a word of: lease_basis_said (a listing's or a need's lease basis), lease_basis (a figure's basis), property_kind, space_type, door_kind, restroom_kind, power_phase, repair_trade." }),
    value: fact.text({ label: "word", column: vocabularyWords.value, maxLength: 64, match: "whole", describe: "The word, exactly as his records hold it." }),
    said: fact.words({ label: "what it means", column: vocabularyWords.said, maxLength: 2000, notFor: [], describe: "What the word means, in the words he or the file gave it." }),
    tenantPaysTaxes: fact.boolean({ label: "tenant pays the taxes", column: vocabularyWords.tenantPaysTaxes, describe: "A lease basis: whether the tenant pays the property taxes beside the rent. Leave out when not stated." }),
    tenantPaysInsurance: fact.boolean({ label: "tenant pays the insurance", column: vocabularyWords.tenantPaysInsurance, describe: "A lease basis: whether the tenant pays the building's insurance beside the rent. Leave out when not stated." }),
    tenantPaysCommonArea: fact.boolean({ label: "tenant pays the common area costs", column: vocabularyWords.tenantPaysCommonArea, describe: "A lease basis: whether the tenant pays the common area maintenance (CAM) beside the rent. Leave out when not stated." }),
    tenantPaysStructure: fact.boolean({ label: "tenant pays the roof and structure", column: vocabularyWords.tenantPaysStructure, describe: "A lease basis: whether the tenant pays for the roof and structure. Leave out when not stated." }),
    firstKind: fact.text({ label: "first used on", column: vocabularyWords.firstKind, maxLength: 64, describe: "The kind of record it was first used on." }),
    firstRecordId: fact.integer({ label: "first record", column: vocabularyWords.firstRecordId, unit: "count", describe: "The record it was first used on, by its #id." }),
    addedBy: fact.integer({ label: "added by", column: vocabularyWords.addedBy, unit: "count", describe: "The login it was first used under, by id; none for the app's own work (a file's read)." }),
    changeKey: fact.text({ label: "change", column: vocabularyWords.changeKey, maxLength: 80, describe: "The change set it came in with." }),
    createdAt: fact.datetime({ label: "added", column: vocabularyWords.createdAt, describe: "When it was first used." }),
  },
  create: {
    required: ["list", "value"],
    forbidden: {
      firstKind: "set when the word is first used on a record", firstRecordId: "set when the word is first used on a record",
      addedBy: "the login of the write that first used it", changeKey: "the change set it came in with", createdAt: "when it was first used",
    },
  },
  update: {
    forbidden: {
      list: "a word stays on its list", value: "a word is never renamed: another word is another row",
      firstKind: "where it was first used does not change", firstRecordId: "where it was first used does not change",
      addedBy: "who first used it does not change", changeKey: "the change set it came in with does not change", createdAt: "when it was first used does not change",
    },
  },
  search: { exclude: { changeKey: "a change set's key, read with the word", addedBy: "a login, read with the word" } },
});

export const VOCABULARY_WORD_STORE = entityStore(VOCABULARY_WORD as never);

/** The words one of his lists took on, with what each means, oldest first. Read only; a failed read is thrown. */
export async function wordsOf(businessId: number, list: string): Promise<Array<typeof vocabularyWords.$inferSelect>> {
  return (await rowsOf<typeof vocabularyWords.$inferSelect>(VOCABULARY_WORD as never, businessId, { list: [list] })).sort((a, b) => a.id - b.id);
}
