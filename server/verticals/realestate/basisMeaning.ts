/**
 * WHAT A LEASE BASIS MEANS, TYPED (item 10, the owner's word 10-21: "code that does math by basis uses that stored meaning; with
 * none stored it says basis not known, expenses unconfirmed and never guesses"). For each basis: whether the tenant pays the
 * property taxes, the insurance and the common area costs beside the rent, and the roof and structure (null: not known).
 *
 * The list's own bases have their meaning here, as their names define it; Modified Gross and Industrial Gross split the costs
 * differently lease by lease, so what the tenant pays under them is not known from the name. A basis his business took on
 * (vocabularyWord.ts, lists "lease_basis_said" and "lease_basis") has the meaning Claude or he stated for it, or none.
 */
import { oldPathCalled } from "../../modules/file-reading/guard";
import type { NewBasis } from "./reportSpaces";

export type BasisMeaning = { taxes: boolean | null; insurance: boolean | null; commonArea: boolean | null; structure: boolean | null };
export type BasisMeanings = ReadonlyMap<string, BasisMeaning>;

const none: BasisMeaning = { taxes: false, insurance: false, commonArea: false, structure: false };
const unknown: BasisMeaning = { taxes: null, insurance: null, commonArea: null, structure: null };
/** The list's own bases, both spellings (READ_BASES and LEASE_BASES). */
const OWN: Record<string, BasisMeaning> = {
  NNN: { taxes: true, insurance: true, commonArea: true, structure: false }, nnn: { taxes: true, insurance: true, commonArea: true, structure: false },
  "Single Net": { taxes: true, insurance: false, commonArea: false, structure: false }, single_net: { taxes: true, insurance: false, commonArea: false, structure: false },
  "Double Net": { taxes: true, insurance: true, commonArea: false, structure: false }, double_net: { taxes: true, insurance: true, commonArea: false, structure: false },
  "Full Service": none, full_service: none, Gross: none, gross: none, "Plus Utilities": none, plus_utilities: none, "Plus Electric": none, plus_electric: none,
  "Modified Gross": unknown, modified_gross: unknown, "Industrial Gross": unknown, industrial_gross: unknown,
};

/** Every basis his business has, with what it means: the list's own, then his own words with what was stated for each. Read only. */
export async function basisMeaningsOf(businessId: number): Promise<BasisMeanings> {
  const { wordsOf } = await import("../../entities/horizontal/vocabularyWord");
  const out = new Map<string, BasisMeaning>(Object.entries(OWN));
  for (const list of ["lease_basis_said", "lease_basis"]) {
    for (const w of await wordsOf(businessId, list)) {
      if (!out.has(w.value)) out.set(w.value, { taxes: w.tenantPaysTaxes ?? null, insurance: w.tenantPaysInsurance ?? null, commonArea: w.tenantPaysCommonArea ?? null, structure: w.tenantPaysStructure ?? null });
    }
  }
  return out;
}

/** Whether the tenant pays any of the building's running costs (taxes, insurance, common area) beside the rent: yes, no, or not known. Pure. */
export function tenantPaysCosts(m: BasisMeaning | undefined): "yes" | "no" | "unknown" {
  if (!m) return "unknown";
  const parts = [m.taxes, m.insurance, m.commonArea];
  if (parts.some((p) => p === true)) return "yes";
  return parts.every((p) => p === false) ? "no" : "unknown";
}

/**
 * THE BASES A READ DECLARED NEW, KEPT AS HIS WITH WHAT EACH MEANS (marketReportReader.ts, after its save): a word his business
 * already has takes the parts stated now where it had none; a word it does not have yet is made with them. Through the words'
 * store, each on the record of changes.
 */
export async function keepBases(businessId: number, bases: NewBasis[], said: string): Promise<void> {
  oldPathCalled("keepBases");
  const { wordsOf, VOCABULARY_WORD_STORE } = await import("../../entities/horizontal/vocabularyWord");
  const had = new Map((await wordsOf(businessId, "lease_basis_said")).map((w) => [w.value, w] as const));
  for (const b of bases) {
    const stated = { tenantPaysTaxes: b.taxes, tenantPaysInsurance: b.insurance, tenantPaysCommonArea: b.commonArea, tenantPaysStructure: b.structure, said: b.said };
    const w = had.get(b.word);
    const given = Object.fromEntries(Object.entries(stated).filter(([k, v]) => v != null && (!w || (w as Record<string, unknown>)[k] == null)));
    const r = w ? (Object.keys(given).length ? await VOCABULARY_WORD_STORE.update(businessId, w.id, given, { said, op: "meaning" }) : null)
      : await VOCABULARY_WORD_STORE.create(businessId, { list: "lease_basis_said", value: b.word, ...given }, { said, op: "declared" });
    if (r && !r.ok) throw new Error(`the basis "${b.word}" was not kept: ${r.refused}`);
  }
}
