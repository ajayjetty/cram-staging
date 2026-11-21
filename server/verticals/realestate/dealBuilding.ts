/**
 * THE BUILDING A DEAL IS OPENED ON, WHEN THE ADDRESS HE WROTE DISAGREES WITH THE ONE ON FILE (the owner's number
 * one, 10-10: one client's thing never reaches another's; the desk's decisions, his to reverse).
 *
 * Opening a deal took the building by its key with no question: "open a deal on 12 Marsh Avenue" with 12 Marsh
 * Street on file put the deal on 12 Marsh Street's record. Now, before anything is opened:
 *   - the address lands on no building on file, or on one it does not disagree with (he wrote less, or the same
 *     kind of street another way): nothing is asked, and the deal opens as it always did;
 *   - it lands only on a building it DISAGREES with (a different kind of street; addressDisagrees.ts; a
 *     different suite is not one, a suite being a unit of the building): he is asked "Is it this building, or a
 *     different one? Nothing was written.", the same one sentence adding a tenant asks (buildingQuestion.ts).
 *
 * HIS ANSWER IS CARRIED BY THE ADDRESS ITSELF, with no field added to the tool's form (the form's size is the
 * owner's own limit, promptBudget.test.ts): "this building" is the call made again with the address and town as
 * the building is written on file, which no longer disagrees; "a different building" in another town is the call
 * made again with that town, which no longer lands on it; and a different building in the SAME town cannot be
 * kept apart by the record at all, which the note under the question tells Claude to say to him plainly.
 */
import { addressKeyOf, listProperties, propertyKey } from "./deals";
import { addressDisagrees } from "./addressDisagrees";
import { buildingQuestion } from "./buildingQuestion";
import { forClaude } from "../../whichOne";

export type Building = { id: number; address: string; city: string | null };

/**
 * The buildings on file an address lands on while DISAGREEING with every one of them (a different kind of street):
 * the ones to ask about. Empty when it lands on none, or when one of them is written as he wrote it. As a deal
 * finds its building: the same street, and the same town when both say one. Shared with the rent roll's import. Pure.
 */
export function landsOnlyWhereItDisagrees(all: Building[], address: string, city?: string | null): Building[] {
  const landing = landingOn(all, address, city);
  const differ = landing.filter((p) => addressDisagrees(address, p.address));
  return differ.length && differ.length === landing.length ? differ : [];
}

/** The buildings on file an address lands on, as a deal finds its building: the same street, and the same town when both say one. Pure. */
export function landingOn(all: Building[], address: string, city?: string | null): Building[] {
  const street = addressKeyOf(address);
  if (!street) return [];
  const full = propertyKey(address, city);
  return all.filter((p) => { const k = propertyKey(p.address, p.city); return k === full || (full === street ? k.split("|")[0] === street : k === street); });
}

