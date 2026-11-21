/**
 * THE FIELDS AN OP TAKES AND GATES, MADE FROM THE CONTRACT (the owner's lifecycle rule 1, 10-20: one authority for every
 * field; no hand list of which facts an op takes or which are gated by "he said it"). A fact added to the contract is taken
 * and gated the day it is added, in every op made from these. A leaf module: types only. Pure.
 */
import type { EntityContract } from "./defineEntity";

/**
 * THE FIELDS HIS WORD MUST NAME (the provenance gate, defineEntity.ts provenanceForm): of the fields an op takes (default:
 * the contract's create form), every field of a fact of the contract but the record's links (an id is found, never said)
 * and the facts the op names in `ungated`, each with why. THE OWNER'S CALL (desk, 10-20: his main complaint is being asked
 * again for what he already said): each gate covers exactly the facts it covered before, so `ungated` names the facts an op
 * takes that its gate never held (a record's own name among them). Gating them too is the alternative left for him
 * (PROGRESS-W6.md).
 */
export function saidFields(c: EntityContract, names: readonly string[] = Object.keys(c.createShape), ungated: Record<string, string> = {}): string[] {
  return names.filter((n) => {
    const d = c.fields[n];
    return !!d && c.facts[d.fact]?.kind !== "ref" && !(n in ungated) && !(d.fact in ungated);
  });
}

/**
 * THE GATED FIELDS A NEW RECORD CANNOT BE MADE WITHOUT (provenanceGate.ts gateSaid `needed`): of `names`, each field of a
 * fact the contract's create form requires. Held for not being said, the whole op is refused and the fact asked back.
 */
export function neededFields(c: EntityContract, names: readonly string[]): string[] {
  const required = (c.create.required ?? []) as readonly string[];
  return names.filter((n) => { const d = c.fields[n]; return !!d && required.indexOf(d.fact) >= 0; });
}

/**
 * THE FIELDS OF A FORM BUT THE ONES AN OP SETS ITSELF (an op's `fields`, from its contract's create or update form): `own`
 * names, with why, each fact the op works out and never takes from a patch (a tenancy's status from its start day). The
 * rest of the form is the op's, so a fact added to the contract is taken the day it is added.
 */
export function formBut(form: Record<string, unknown>, own: Record<string, string> = {}): string[] {
  return Object.keys(form).filter((n) => !(n in own));
}

/**
 * THE CONTRACT'S FIELDS A PATCH GIVES (rule 1: what a create or an update writes is the contract's, never a hand list of
 * keys): each of `names` with a value in the patch; null or blank is no value (rule 2, writing never clears).
 */
export function givenFields(patch: Record<string, unknown>, names: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const n of names) {
    const v = patch[n];
    if (v === undefined || v === null || (typeof v === "string" && !v.trim())) continue;
    out[n] = v;
  }
  return out;
}
