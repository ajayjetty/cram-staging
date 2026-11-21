import { sameValue } from "@shared/sameValue";

/**
 * SETTINGS SENDS ONLY THE BOXES HE CHANGED (the desk, 10-10).
 *
 * The form used to send every box on every Save, so whatever a box happened to hold was written, changed or not:
 * a form whose load had failed sent its empty boxes over what was stored. The server's save leaves alone any
 * field that is not sent, so sending only what moved means a Save can only ever write what he touched. Pure.
 */

/**
 * The entries of `full` (what the form would send whole) whose boxes differ from what is stored.
 * `boxesOf`: a sent field made from more than one box (the hours, from the seven day lines and the closure notes).
 * `always`: fields sent on every save whether they moved or not.
 */
export function onlyChanged<F extends Record<string, unknown>>(
  full: Record<string, unknown>, form: F, stored: F,
  opts: { boxesOf?: Record<string, Array<keyof F>>; always?: string[] } = {},
): Record<string, unknown> {
  const moved = (box: keyof F) => !sameValue(form[box], stored[box]);
  const out: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(full)) {
    const boxes = opts.boxesOf?.[field] ?? [field as keyof F];
    // parse-only: field keys
    if ((opts.always ?? []).includes(field) || boxes.some(moved)) out[field] = value;
  }
  return out;
}
