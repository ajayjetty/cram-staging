/**
 * A TOOL FIELD THAT IS A CONTRACT FACT, GENERATED FROM THE REGISTRY (MASTER 2.1; the toolgen change, 11-04). A save tool names the fact and how
 * many values it takes; its type is the fact's own schema in the contract (its label, describe and unit stay the contract's, and its
 * description is generated from the fact's describe, router/describe.ts). No tool types a contract fact by hand. A day fact takes the tool's
 * day form when one is named (a strict period, a {day, precision, words} item): the same form for every day fact of that tool.
 * Light on purpose: capability files import it at load; the generator that checks a tool against it is entries.ts.
 */
import { z } from "zod";
import { factOf } from "../capabilities/define";

/** How many values the field takes: exactly one, one or left out, one or null, a list, a list of none or one, or (for a list fact) one or
 *  its list, left out allowed (a tag said alone is taken as one). */
export type SlotCount = "one" | "optional" | "nullable" | "list" | "upToOne" | "oneOrList";
/** A contract as the slot reads it: its registry name and its facts. */
export type SlotContract = { name: string; facts: Record<string, unknown> };
type FactLike = { kind: string; schema: z.ZodTypeAny; listMin?: number };

/**
 * THE TYPE OF ONE VALUE OF A FACT, BY THE FACT'S KIND IN THE CONTRACT: the contract's own schema, every check with it (a string's length,
 * a figure's range); a whole number for a count or a #id; a day the tool's day form when it names one.
 * Throws on a fact the contract has not, or a kind not listed.
 */
export function factValueOf(c: SlotContract, fact: string, day?: z.ZodTypeAny): z.ZodTypeAny {
  const f = c.facts[fact] as FactLike | undefined;
  if (!f) throw new Error(`entries: ${c.name} has no fact ${fact}`);
  // Rule 8 (desk, 11-05): the generated field keeps every check the contract's own schema makes (lengths, ranges, a whole number), so a
  // generated tool never takes a value its hand-typed field refused.
  // Whole as a refinement, not .int(): .int() writes the safe-integer range over the contract's own bounds in what Claude reads.
  const whole = (t: z.ZodTypeAny) => (t instanceof z.ZodNumber ? t.refine(Number.isInteger, { message: "a whole number" }) : t);
  switch (f.kind) {
    case "date": return day ?? f.schema;
    case "integer": case "ref": return whole(f.schema);
    case "text": case "words": case "datetime": case "number": case "boolean": case "enum": case "list": case "object": case "money": return f.schema;
  }
  throw new Error(`entries: ${c.name}'s ${fact} is of kind ${f.kind}, which no tool field is generated for`);
}

/** Each field factSlot made, by its schema: what it was made from, so the generator (entries.ts) makes it again from the contract. */
export const MADE_FROM = new WeakMap<object, { c: SlotContract; fact: string; count: SlotCount; day?: z.ZodTypeAny; untold?: true; coerce?: true }>();

/** A list fact's field that also takes one item alone, left out allowed. Throws on a fact that is no list. Pure. */
function oneOrList(listSchema: z.ZodTypeAny): z.ZodTypeAny {
  if (!(listSchema instanceof z.ZodArray)) throw new Error("factSlot: oneOrList is for a list fact");
  return z.union([listSchema, listSchema.element as z.ZodTypeAny]).optional();
}

/** A number read from text ("5") with the same checks as the contract's schema: its bounds, and whole when the contract's was. Pure. */
function coercedWithChecks(typed: z.ZodTypeAny): z.ZodTypeAny {
  const base = (typed as unknown as { _zod: { def: { type: string; schema?: z.ZodTypeAny; checks?: unknown[] } } })._zod.def;
  // A refined number (pipe-less): its inner number's checks, and the refinement re-applied.
  const inner = base.type === "number" ? typed : (base.schema ?? typed);
  const checks = ((inner as unknown as { _zod: { def: { checks?: unknown[] } } })._zod.def.checks ?? []) as Parameters<z.ZodNumber["check"]>;
  const n = z.coerce.number().check(...checks);
  return inner === typed ? n : n.refine(Number.isInteger, { message: "a whole number" });
}

/** One value of a contract's fact, as its schema types it. */
type ValueOf<C extends SlotContract, K extends keyof C["facts"]> = C["facts"][K] extends { schema: infer S extends z.ZodTypeAny } ? z.output<S> : unknown;

/** The field: the fact's value type, counted, tied to its fact (its description generated from the contract). Pure. */
export function factSlot<C extends SlotContract, K extends keyof C["facts"] & string, N extends SlotCount>(c: C, fact: K, count: N, day?: z.ZodTypeAny, opts: { untold?: true; coerce?: true } = {}): z.ZodType<N extends "oneOrList" ? ValueOf<C, K> | (ValueOf<C, K> extends Array<infer E> ? E : never) | undefined : N extends "one" ? ValueOf<C, K> : N extends "optional" ? ValueOf<C, K> | undefined : N extends "nullable" ? ValueOf<C, K> | null : ValueOf<C, K>[]> {
  // COERCE: a figure written as text ("5" for five stars) is read as the number, then checked by the contract's own schema.
  const typed = factValueOf(c, fact, day);
  // An integer fact read from text stays whole (rule 8: "4.5" stars is refused as before).
  const kindOf = (c.facts[fact] as FactLike | undefined)?.kind;
  // The coerced number carries the contract's own checks (its range shows in what Claude reads; the whole-number check with it).
  const one = opts.coerce ? coercedWithChecks(typed) : typed;
  // A list keeps the fewest items its entry declares (a control's listMin).
  const listMin = (c.facts[fact] as FactLike | undefined)?.listMin;
  const list = listMin != null ? z.array(one).min(listMin) : z.array(one);
  const field = count === "oneOrList" ? oneOrList(one) : count === "one" ? one : count === "optional" ? one.optional() : count === "nullable" ? one.nullable() : count === "list" ? list : list.max(1);
  // UNTOLD: the type from the contract, no description sent (a field that carried none keeps the request's size; toolgen 11-04).
  const made = opts.untold ? field : factOf(c.name, fact, field);
  MADE_FROM.set((made as unknown as { _zod: { def: object } })._zod.def, { c, fact, count, day, ...(opts.untold ? { untold: true as const } : {}), ...(opts.coerce ? { coerce: true as const } : {}) });
  return made as never;
}
