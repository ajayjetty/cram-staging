/**
 * THE TIME ZONES A BUSINESS PICKS FROM (Rule 4, BUILD-1031: his zone is asked, never guessed). The US zones, with this device's own zone listed
 * first and said as that, never picked for him. The phone keeps the same list (CramMobile Settings).
 */
export const US_ZONES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "America/Los_Angeles", label: "Pacific" }, { value: "America/Denver", label: "Mountain" }, { value: "America/Phoenix", label: "Arizona" },
  { value: "America/Chicago", label: "Central" }, { value: "America/New_York", label: "Eastern" }, { value: "America/Anchorage", label: "Alaska" },
  { value: "Pacific/Honolulu", label: "Hawaii" },
];

/** The list with this device's zone first, marked "(this device)"; nothing is chosen by it. */
export function zoneOptions(deviceWord = "this device"): Array<{ value: string; label: string }> {
  let here = "";
  try { here = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ""; } catch { /* the device did not say: the list alone */ }
  if (!here) return [...US_ZONES];
  const known = US_ZONES.find((z) => z.value === here);
  return known
    ? [{ ...known, label: `${known.label} (${deviceWord})` }, ...US_ZONES.filter((z) => z.value !== here)]
    : [{ value: here, label: `${here} (${deviceWord})` }, ...US_ZONES];
}
