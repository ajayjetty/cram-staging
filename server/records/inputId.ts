/**
 * AN ID FROM AN OPERATION'S PATCH, OR A TYPED REFUSAL (DECISIONS 1ep; the reliability run on a81406725: a client-talk record with no dealId
 * reached SQL as NaN, 22P02, and a listing answer said "There is no listing #NaN"). The door takes each part of a patch that fits and makes
 * an operation's own fields optional (doors.ts opFormOf), so an operation that needs a record's #id reads it here, before any SQL: a whole
 * positive number is the id; anything else (absent, null, a word, a fraction) refuses the change as data, {refused: "missing", field},
 * which the change door answers (change.ts). Never Number() of an absent id. Pure but for the throw.
 */
import { RefusedWrite } from "../entities/store";
import { resultLine } from "../sendResult";

export function inputId(v: unknown, field: string): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (Number.isInteger(n) && n > 0) return n;
  throw new RefusedWrite(resultLine({ refused: "missing", field, ...(v === undefined || v === null || v === "" ? {} : { sent: v }) }));
}
