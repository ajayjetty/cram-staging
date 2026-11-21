/**
 * A LEASE'S START OR END, AS HE READS IT (the test lane on the date pieces, 10-10; the desk's go: "it is what a
 * user reads"). A lease's days are kept as they were given, and were said back as kept: a day Claude typed as a
 * date read "from 2026-11-01, to 2028-10-31" in a move-in's answer, a move-out's, a building's tenants, on the
 * web's Properties screen.
 *
 * ONLY HOW IT IS SAID. A value kept in the date's own form is said in words: "November 1, 2026". Anything else
 * is his own words and is said exactly as kept ("June 2028", "10/31/2028", "when the build-out is done"): nothing
 * is worked out and no day is filled in. What is kept does not change. Nothing on file is "" here: each place
 * that says a lease's day already says, in its own words, that none is on file.
 *
 * In shared/ so the server's answers and the web's screens say it the same way. Pure.
 */
export function leaseDaySaid(kept: string | null | undefined): string {
  const s = String(kept ?? "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return s;
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  // Not a day of the calendar ("2026-13-45"): it is not a date, so it is said as kept.
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return s;
  return new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}
