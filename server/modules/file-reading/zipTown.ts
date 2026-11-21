/**
 * THE TOWN OF A ZIP BY THE US POSTAL TABLE (build-1030 M2): a report with no city column left every town empty. The read passes the
 * ZIP as a typed value; its town is the postal table's (the zipcodes package, the table places.ts also reads), never words read here.
 * Null when it is not a ZIP the table knows. Pure.
 */
import zipcodes from "zipcodes";

export function townOfZip(zip: string | null | undefined): { city: string; state: string } | null {
  const five = String(zip ?? "").trim().slice(0, 5);
  const r = five.length === 5 ? zipcodes.lookup(five) : undefined;
  return r?.city ? { city: r.city, state: r.state } : null;
}
