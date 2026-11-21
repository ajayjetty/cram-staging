/**
 * A PHONE NUMBER AS TWILIO TAKES IT (found by the review of 10-01; fixed for every text).
 *
 * Twilio's REST API wants the recipient in E.164: a plus sign, the country code, the digits,
 * and nothing else. Its own page for error 21211 lists "(555) 123-4567", "15551234567" and
 * "+1 555 123 4567" as invalid. Numbers reach us as people write them ("408 555 0142"), and
 * no sender changed them, so whether a text went depended on how its number had been typed.
 *
 * The rule here is the one Twilio's own TwiML documents for a number with no plus sign: it is
 * in the SENDER's country. So a number is completed with our sending number's country code,
 * and only when that makes a whole number:
 *
 *   already "+..."                        the plus and its digits, spaces and dashes removed
 *   sender is +1, 10 digits               +1 and the ten digits, when they read as a US or
 *                                         Canadian number (area code and exchange start 2 to 9)
 *   sender is +1, 11 digits starting 1    the same ten, after the 1
 *   anything else                         returned as it was given: Twilio decides, and says why
 *
 * Letters, an extension, too few or too many digits: left alone, never guessed. Pure.
 */
export function toE164(raw: unknown, sender: string | null | undefined): string {
  // Never throws, whatever it is handed: the text sender calls this outside its own try.
  if (typeof raw !== "string") return raw == null ? "" : String(raw);
  // Marks that show nothing (copied with a number from a phone's contacts) are not part of it.
  // parse-only: invisible Unicode marks
  const given = raw.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "").trim();
  if (!given) return given;
  // Only the marks people put in a number are dropped. Anything else (letters, "x12") is not ours to read.
  // parse-only: phone number characters
  if (!/^[+\d\s().\-]+$/.test(given)) return given;
  // parse-only: phone digits
  const digits = given.replace(/\D/g, "");
  if (given.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : given;
  const from = (sender ?? "").trim();
  if (from.startsWith("+1")) {
    // A US or Canadian number has an area code and an exchange that each start 2 to 9. Ten
    // digits that do not (a number one digit short, another country's national number
    // starting 0 or 1) are not completed: Twilio is left to refuse them.
    const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits.length === 10 ? digits : "";
    // parse-only: a ten-digit NANP number
    if (/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) return `+1${ten}`;
  }
  return given;
}

/**
 * TWO NUMBERS ARE ONE LINE HOWEVER THEY WERE WRITTEN (Bug 237, the desk's decision 10-01).
 *
 * The table's rule against two contacts with one number compares the number as it was typed,
 * so "408 555 0199" and "+14085550199" were two contacts, and a lead's number written one way
 * did not find the contact written the other. Here both are put in the one form a text is
 * sent in (toE164, with our sending country when there is no plus sign) and compared digit
 * for digit. A number that cannot be completed is compared by its own digits. Nothing stored
 * is changed: this is how two numbers are compared, at an add and at a lookup. Pure.
 */
export function sameLine(a: unknown, b: unknown, sender: string | null | undefined = "+1"): boolean {
  const x = lineKey(a, sender);
  return !!x && x === lineKey(b, sender);
}

/**
 * The one form a number is compared in: the digits of the number as a text is sent to it. Two
 * numbers are one line when their keys are equal. "" for anything with fewer than seven digits,
 * which is never matched to another. For a list checked against many (an import). Pure.
 */
export function lineKey(v: unknown, sender: string | null | undefined = "+1"): string {
  let out = "";
  for (const ch of toE164(typeof v === "string" ? v : "", sender || "+1")) if (ch >= "0" && ch <= "9") out += ch;
  return out.length >= 7 ? out : "";
}
