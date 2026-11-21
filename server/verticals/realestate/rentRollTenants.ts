/**
 * A RENT ROLL HE SENDS SETS UP ITS TENANTS ON THE BUILDING (Bug 398, the owner's Flow 2 on his test
 * account, 10-07: a landlord's rent roll was named, shown and ticked off the listing's list, and its
 * two tenants never went on the building, so a notice to one of them had nobody to go to).
 *
 * Nothing is read from the rent roll here: Claude has read it. This says, as facts from the records,
 * which building the file is tied to, who is on file as a tenant there, and the one call that puts a
 * tenant on it. Which rows are tenants, and which of them are already on file, is Claude's to judge.
 * It says what it set up and he corrects it.
 */
import { forClaude } from "../../whichOne";
import { getProperty } from "./deals";
import { dayIn, leaseState } from "./leaseDay";
import { tenancyRentShown } from "./rentWords";
import { sayUnit } from "./units";
import { zoneOf } from "./zone";
import { leaseDaySaid } from "../../../shared/leaseDaySaid";

/** The file kind Claude names a rent roll (fileKinds.ts). */
export const RENT_ROLL_KIND = "rent_roll";

/** A tenant on file, from the typed columns (d9f7a0683: the text copies leaseStart, leaseEnd and rent are gone, 0084). */
type Tenant = { id: number; tenantName: string; unit?: string | null; leaseStartOn?: string | null; leaseEndOn?: string | null; rentMonthly?: number | null; rentRateValue?: number | null; rentRateUnit?: string | null; rentRateBasis?: string | null; status?: string | null };

/** One tenant on file, as the note lists it. Pure. */
export function tenantOnFile(t: Tenant): string {
  const rent = tenancyRentShown(t);
  const bits = [t.unit ? sayUnit(t.unit) : "", t.leaseStartOn ? `from ${leaseDaySaid(t.leaseStartOn)}` : "", t.leaseEndOn ? `lease to ${leaseDaySaid(t.leaseEndOn)}` : "", rent ? `rent ${rent}` : ""].filter(Boolean);
  return `#${t.id} ${t.tenantName}${bits.length ? ` (${bits.join(", ")})` : ""}`;
}

/** The call that puts one rent-roll tenant on a building, in words for Claude. Pure. */
function theCall(building: string, listedOnly: boolean): string {
  return `one change_record {"kind":"tenancy","op":"add"} each with ${building}, tenantName as the rent roll writes it, and the unit, leaseStartOn, leaseEndOn, rentMonthly, depositValue and depositUnit it gives `
    + `(rentMonthly is the base rent in dollars a month, a number; a yearly figure worked out to a month; depositValue is the deposit as the roll states it, a number, with depositUnit usd, or months_of_rent when it is stated as months of rent)`
    + (listedOnly ? `, and managed false, since this building is not marked as one he manages (leave managed out if he says he manages it)` : "");
}

/** What follows the call: what is not a tenant, what is left alone, what he is told. Pure. */
const AFTER = "A vacant suite is not a tenant. A tenant already on file is left as it is: where the rent roll differs from what is on file, say the difference and write nothing over it. "
  + "Then tell him, by name and suite, who you set up from the rent roll, and that he can correct any of it.";

/**
 * The note for a rent roll tied to a building: who is on file there and how the others are set up.
 * "" when the building is not on file; a read that fails THROWS (never "no tenant is on file"). `fileName` and `documentId` name the file to Claude.
 */
export async function rentRollTenantsNote(businessId: number, at: { documentId: number; fileName: string; propertyId: number }): Promise<string> {
  const p = (await getProperty(businessId, at.propertyId)) as { id: number; address: string; city?: string | null; managed?: boolean | null } | null;
  if (!p) return "";
  const { tenanciesOf } = await import("./propertyWork");
  const today = dayIn(await zoneOf(businessId));
  const here = ((await tenanciesOf(businessId, p.id)) as Tenant[]).filter((t) => leaseState(t as never, today) !== "past");
  const where = `${p.address}${p.city ? `, ${p.city}` : ""} (#${p.id})`;
  const onFile = here.length
    ? `On file as tenants there: ${here.map(tenantOnFile).join("; ")}.`
    : "No tenant is on file there.";
  return forClaude(
    `"${at.fileName}" (#${at.documentId}) is a rent roll for ${where}. ${onFile} `
    + `Every tenant the rent roll lists who is not among them is not on the building yet: set each up now, ${theCall(`propertyId ${p.id}`, !p.managed)}. ${AFTER}`,
  );
}

/** The note for a rent roll tied to no building yet: how its tenants are set up once Claude says which building it is for. Pure. */
export function rentRollUnfiledNote(at: { documentId: number; fileName: string }): string {
  return forClaude(
    `"${at.fileName}" (#${at.documentId}) is a rent roll and is filed under no building, so its tenants are on no building yet. `
    + `You have read which building it is for. Every tenant the rent roll lists who is not already on file there is set up now, `
    + `${theCall("propertyId (or property, the address as the rent roll or he gives it)", false)}; `
    + `pass managed false when he lists or sells the building for its owner and has not said he manages it. A whole export of buildings he manages is import_appfolio instead. ${AFTER}`,
  );
}
