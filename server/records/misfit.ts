/**
 * A PART OF A CALL THAT DOES NOT FIT ITS FORM, NAMED (rule 3, the owner's lifecycle rule 10-20: the tool door takes every item
 * that fits, names each misfit with its path and the form it accepts, and never refuses the whole call for one): the path in
 * the call (patch.rent, filters.status[1]), what was wrong in zod's words, and the accepted form read off the field's own
 * schema (one of its choices, a figure, a day, words), never coerced and never loosened. Shared by change_record's patch and
 * query_records' filters. Pure.
 */
import { z } from "zod";

export type Misfit = { path: string; why: string; form: string;
  /** The record's own figure fields are named with it (change.ts): a figure was sent as a new text field (customFields.ts TEXT_NOT_BY_NATURE). */
  onFile?: true };

/** The accepted form of a schema, read off it: its choices, its type, its description. Pure. */
export function formSaid(schema: z.ZodTypeAny): string {
  let s = schema;
  for (let i = 0; i < 6; i++) {
    if (s instanceof z.ZodOptional || s instanceof z.ZodNullable || s instanceof z.ZodDefault) s = (s as unknown as { unwrap: () => z.ZodTypeAny }).unwrap();
    else break;
  }
  const raw = schema.description ?? s.description;
  const described = raw && raw.endsWith(".") ? raw.slice(0, -1) : raw;
  const kind = (x: z.ZodTypeAny): string => {
    if (x instanceof z.ZodEnum) return `one of ${(x.options as unknown[]).map(String).join(", ")}`;
    if (x instanceof z.ZodLiteral) return `exactly ${JSON.stringify((x as unknown as { value: unknown }).value)}`;
    if (x instanceof z.ZodNumber) return "a figure (a number, no units or words)";
    if (x instanceof z.ZodBoolean) return "true or false";
    if (x instanceof z.ZodString) return "words";
    if (x instanceof z.ZodArray) return `a list of ${kind(x.element as z.ZodTypeAny)}`;
    if (x instanceof z.ZodObject) return `an object with ${Object.keys(x.shape).join(", ")}`;
    if (x instanceof z.ZodUnion) return (x.options as z.ZodTypeAny[]).map(kind).join(", or ");
    return "the form its description gives";
  };
  return described ? `${kind(s)}: ${described}` : kind(s);
}

/** Each issue of one part's parse, as a misfit at its full path under `at`. Pure. */
export function misfitsOf(at: string, schema: z.ZodTypeAny, error: z.ZodError): Misfit[] {
  const form = formSaid(schema);
  return error.issues.map((i) => ({ path: [at, ...i.path.map(String)].join("."), why: i.message, form }));
}

/** Misfits said for Claude, each with its path and the form it takes. Pure. */
export function misfitsSaid(list: Misfit[]): string {
  return list.map((m) => `${m.path}: ${m.why}; it takes ${m.form}`).join(" | ");
}
