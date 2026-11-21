/**
 * WHAT HE SAID AND WHAT WAS GUESSED, ON AN OP THAT MAKES A RECORD (10-18; the gate deals' open applies, dealOps.ts openDeal,
 * on defineEntity.ts provenanceForm): a fact passed and not named in `stated`, or given as `inferred`, is taken out before
 * anything is written and asked back (store.ts heldSaid). A fact the new record cannot be made without, held so, refuses the
 * whole op: nothing is made, and the fact is asked back.
 */
import { RefusedWrite, heldSaid } from "./entities/store";
import type { HeldFact, ProvenanceForm } from "./entities/defineEntity";

type Patch = Record<string, unknown>;

/** The patch with only the facts he said, and the line that asks the others back (empty when none were held). */
export function gateSaid(form: ProvenanceForm, patch: Patch, needed: string[], how: string): { patch: Patch; asked: string } {
  const g = form.gate(patch);
  const held = g.held as HeldFact[];
  const asked = heldSaid(held, [], how);
  const heldFields = form.facts.filter((f) => held.some((h) => h.fact === f.fact)).flatMap((f) => f.fields);
  if (needed.some((n) => heldFields.indexOf(n) >= 0)) throw new RefusedWrite(`Nothing was made.\n\n${asked}`);
  return { patch: g.args as Patch, asked };
}
