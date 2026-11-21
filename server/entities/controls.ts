/**
 * THE REGISTRY'S TOOL CONTROLS (toolgen, desk ruling 11-05): a tool's inputs that are no fact of a record (how many to draft now, which
 * ladder, where on the site, the words of an instruction) are declared here once, each a typed control entry: its label, its type, its
 * allowed choices, its range, its unit, and what Claude reads about it. The tool's field is generated from the entry by the same generator
 * as a contract fact (factSlot.ts), so the field Claude is sent and the check its call meets are made from one declaration.
 *
 * Each tool's entries are its own set (`tool:<name>`). A control is never stored: a value he states that is kept on a record is a contract
 * fact, never a control (rule 14).
 */
import { z } from "zod";
import type { SlotContract } from "./factSlot";
import { flag } from "../argFlag";
import { choice } from "../capabilities/define";

/** One control: what it is, its type, and (for a choice) its allowed values. */
/** listMin: when the tool takes a list of it, the fewest items the list may hold (the tool's own rule, kept with the entry). */
export type ControlSpec = ({ label: string; describe?: string; type: "text"; maxLength?: number; minLength?: number; trim?: true }
  | { label: string; describe?: string; type: "words"; minLength?: number; trim?: true }
  | { label: string; describe?: string; type: "count"; min?: number; max?: number; unit?: string }
  | { label: string; describe?: string; type: "number"; min?: number; positive?: true; unit?: string }
  | { label: string; describe?: string; type: "yes_no"; forgiving?: true }
  | { label: string; describe?: string; type: "choice"; choices: readonly [string, ...string[]]; spellings?: true }
  | { label: string; describe?: string; type: "map" }
  | { label: string; describe?: string; type: "day" }) & { listMin?: number };

/** A control as a fact the slot generator reads: its kind and its schema. */
type ControlFact = { kind: string; label: string; describe?: string; unit?: string; listMin?: number; schema: z.ZodTypeAny };

/** The schema of one control, from its type. Pure. */
function schemaOf(s: ControlSpec): z.ZodTypeAny {
  switch (s.type) {
    case "text": { let t = z.string(); if (s.trim) t = t.trim(); if (s.minLength != null) t = t.min(s.minLength); if (s.maxLength != null) t = t.max(s.maxLength); return t; }
    case "words": { let t = z.string(); if (s.trim) t = t.trim(); return s.minLength != null ? t.min(s.minLength) : t; }
    case "day": return z.string().trim();
    case "count": { let n = z.number().int(); if (s.min != null) n = n.min(s.min); if (s.max != null) n = n.max(s.max); return n; }
    case "number": { let n = z.number(); if (s.positive) n = n.positive(); if (s.min != null) n = n.min(s.min); return n; }
    // forgiving: yes or no as a boolean or as the word (argFlag.ts flag), as a tool that took it so keeps taking it.
    case "yes_no": return s.forgiving ? flag : z.boolean();
    // spellings: the choice takes the obvious spellings of its own words (capabilities/define.ts choice), as a tool that took it so keeps.
    case "choice": return s.spellings ? choice(s.choices) : z.enum(s.choices);
    // A map of his words to his words (a form's blanks as he read them, to the field each fills).
    case "map": return z.record(z.string(), z.string());
  }
}
/** The slot generator's kind for a control's type (factSlot.ts factValueOf). */
const KIND_OF: Record<ControlSpec["type"], string> = { text: "text", words: "words", count: "integer", number: "number", yes_no: "boolean", choice: "enum", day: "text", map: "object" };

/** Every tool's controls, by their set's name: what a tied field's description is read from. */
export const CONTROL_SETS = new Map<string, SlotContract>();

/** What a control's value is, by its declared type. */
type OutOf<S> = S extends { type: "choice"; choices: readonly (infer C)[] } ? C : S extends { type: "count" | "number" } ? number : S extends { type: "yes_no" } ? boolean : string;

/** A tool's control entries, as a set the slot generator takes (factSlot(CONTROLS, "limit", "optional")). Registered by its name. */
export function defineControls<const T extends Record<string, ControlSpec>>(tool: string, specs: T): { name: string; facts: { [K in keyof T]: ControlFact & { schema: z.ZodType<OutOf<T[K]>> } } } {
  const facts = Object.fromEntries(Object.entries(specs).map(([k, s]) => [k, { kind: KIND_OF[s.type], label: s.label, describe: s.describe, ...("unit" in s && s.unit ? { unit: s.unit } : {}), ...(s.listMin != null ? { listMin: s.listMin } : {}), schema: schemaOf(s) }])) as { [K in keyof T]: ControlFact & { schema: z.ZodType<OutOf<T[K]>> } };
  const set = { name: `tool:${tool}`, facts };
  if (CONTROL_SETS.has(set.name)) throw new Error(`controls: ${tool} has two control sets`);
  CONTROL_SETS.set(set.name, set);
  return set;
}

/** A control's description, by its set's name and its key, or undefined. Pure. */
export function controlDescribe(set: string, key: string): string | undefined {
  return (CONTROL_SETS.get(set)?.facts[key] as ControlFact | undefined)?.describe;
}
