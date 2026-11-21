/**
 * A BLANK SETTINGS FORM IS NOT SAVED OVER WHAT IS STORED (the desk's decision, 10-10; his to reverse).
 *
 * The Settings screen, on the web and on every phone already installed, sends its whole form on Save. When the
 * screen's load of the business fails, that form is empty boxes with the industry at "other"; if he then types a
 * name and an email and saves, every other box is written as it stands: the website, the phone, the address and
 * the notes about the business blanked, and the industry set to "other", which takes his trade's screens away.
 * The web no longer lets that happen (it saves nothing until what is stored has been read, and sends only what he
 * changed). A phone already installed cannot be changed tonight, so the server refuses the one save that has
 * that shape. Every other save goes through exactly as before.
 *
 * The shape: the website, the phone, the address and the notes ALL arrive, and ALL arrive empty. (The email is
 * not part of it: an empty email is already refused.) Refused when that would empty two or more of them that are
 * stored, or when the same save would set the industry to "other" from a stored trade. Someone who truly means to
 * clear all four clears them in two saves. Pure.
 */
export const BLANK_FORM_NOT_SAVED = "Not saved: this would have emptied your business details. Nothing was changed.";

const FIELDS = ["website", "phone", "address", "knowledgeBase"] as const;
type Sent = Partial<Record<(typeof FIELDS)[number] | "industry", unknown>>;
type Stored = Partial<Record<(typeof FIELDS)[number] | "industry", unknown>>;

const empty = (v: unknown): boolean => typeof v === "string" && v.trim() === "";
const has = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";

/** True when this save is the blank form over stored details, and so must not be written. */
export function isBlankFormOverStored(sent: Sent, stored: Stored): boolean {
  // Every one of the four must have been sent, and sent empty: a save that leaves a field out does not touch it.
  if (!FIELDS.every((k) => empty(sent[k]))) return false;
  const wouldEmpty = FIELDS.filter((k) => has(stored[k])).length;
  const dropsTrade = sent.industry === "other" && has(stored.industry) && stored.industry !== "other";
  return wouldEmpty >= 2 || dropsTrade;
}
