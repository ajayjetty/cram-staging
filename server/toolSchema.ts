/**
 * EVERY TOOL'S PARAMETERS, FROM ITS ONE ZOD FORM (G3.15, 10-18; one implementation of "a tool's schema"). A tool the model
 * is offered is described by its zod form, field by field with its meaning (`.describe`); the JSON the model reads is made
 * here and nowhere else (architecture.test.ts holds it): no schema written by hand, none read out of prose.
 *
 *  - z.toJSONSchema of the form, its input side;
 *  - in fewer characters: a choice among plain types is one list of types (compactSchema);
 *  - in the shape strict mode takes, when the form can be strict: every field listed as required, one that may be left out
 *    nullable (null joins its choices), no other key at any level. A form with an open map (any key to a value) cannot be
 *    strict: its schema is sent as it is, and `strict` is false.
 *
 * Pure: no database, no model.
 */
import { z } from "zod";

export type ToolSchema = { parameters: Record<string, unknown>; strict: boolean };

/**
 * THE SAME SCHEMA, IN FEWER CHARACTERS (Cost, 09-30). A field that is "a string or a number or nothing" was written as three
 * objects in an `anyOf`, on every typed field of every tool, and the tool list is the largest part of every call. A choice
 * among plain types is written as one list of types, which means exactly the same. Anything richer (an array with items,
 * an enum, an object) is left as it is.
 */
export function compactSchema<T>(node: T): T {
  if (Array.isArray(node)) return node.map((x) => compactSchema(x)) as unknown as T;
  if (!node || typeof node !== "object") return node;
  const n: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) n[k] = compactSchema(v);
  const any = n.anyOf;
  if (Array.isArray(any) && any.length && !("type" in n)) {
    const plain = (m: unknown): m is { type: string | string[] } =>
      !!m && typeof m === "object" && Object.keys(m as object).length === 1
      && (typeof (m as { type?: unknown }).type === "string" || Array.isArray((m as { type?: unknown }).type));
    if (any.every(plain)) {
      const types = Array.from(new Set(any.flatMap((m) => (m as { type: string | string[] }).type)));
      const { anyOf: _a, ...rest } = n;
      return { ...rest, type: types.length === 1 ? types[0] : types } as unknown as T;
    }
    // A choice, or nothing: one list of its values with null among them (a choice that may be left out, strict mode's way).
    const choice = (m: unknown): m is { type: string; enum: unknown[] } => !!m && typeof m === "object" && Object.keys(m as object).sort().join(",") === "enum,type"
      && typeof (m as { type?: unknown }).type === "string" && Array.isArray((m as { enum?: unknown }).enum);
    const isNull = (m: unknown) => !!m && typeof m === "object" && Object.keys(m as object).length === 1 && (m as { type?: unknown }).type === "null";
    if (any.length === 2 && any.some(choice) && any.some(isNull)) {
      const c = any.find(choice)!;
      const { anyOf: _a, ...rest } = n;
      return { ...rest, type: [c.type, "null"], enum: [...c.enum, null] } as unknown as T;
    }
  }
  return n as unknown as T;
}

/** A field that may be left out, as strict mode takes it: nothing (null) is one of its values. Pure. */
function nullable(node: Record<string, unknown>): Record<string, unknown> {
  if (Array.isArray(node.type)) return node.type.indexOf("null") >= 0 ? node : { ...node, type: [...node.type, "null"], ...(Array.isArray(node.enum) && node.enum.indexOf(null) < 0 ? { enum: [...node.enum, null] } : {}) };
  if (typeof node.type === "string") return { ...node, type: [node.type, "null"], ...(Array.isArray(node.enum) ? { enum: [...node.enum, null] } : {}) };
  if (Array.isArray(node.anyOf)) return node.anyOf.some((m) => (m as { type?: unknown })?.type === "null") ? node : { ...node, anyOf: [...node.anyOf, { type: "null" }] };
  return node;
}

/**
 * JSON Schema to the subset strict mode accepts, or null when it cannot be expressed: every property listed in `required`
 * and `additionalProperties: false` at every level, an optional property a nullable required one. An open map (its
 * additionalProperties a schema, or true) has no strict form: null, the sign to send the tool without strict. Pure.
 */
export function strictify(schema: Record<string, unknown>): Record<string, unknown> | null {
  const walk = (node: unknown): unknown | null => {
    if (!node || typeof node !== "object") return node;
    const n = { ...(node as Record<string, unknown>) };
    if (Array.isArray(n.anyOf)) {
      const each = (n.anyOf as unknown[]).map(walk);
      if (each.some((x) => x === null)) return null;
      n.anyOf = each;
    }
    if (n.type === "array") {
      if (n.items) { const items = walk(n.items); if (items === null) return null; n.items = items; }
      return n;
    }
    if (n.type !== "object") return n;
    const props = (n.properties ?? {}) as Record<string, unknown>;
    // An open-ended map: legitimate, and not expressible in strict mode.
    if (!Object.keys(props).length && n.additionalProperties !== false) return null;
    if (n.additionalProperties && n.additionalProperties !== false) return null;
    const required = new Set((Array.isArray(n.required) ? n.required : []) as string[]);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) {
      const w = walk(v) as Record<string, unknown> | null;
      if (w === null) return null;
      out[k] = required.has(k) ? w : nullable(w);
    }
    n.properties = out;
    n.required = Object.keys(out);
    n.additionalProperties = false;
    return n;
  };
  const done = walk(schema);
  return done === null ? null : (done as Record<string, unknown>);
}

/** A zod form's JSON Schema, its input side, without the $schema key (meaningful to a validator, noise to a tool API). */
export function jsonSchemaOf(form: z.ZodTypeAny): Record<string, unknown> {
  const { $schema: _drop, ...json } = z.toJSONSchema(form, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  return json;
}

/** A TOOL'S PARAMETERS FROM ITS FORM: strict when the form can be (and strict is wanted), else the form as it is, compact. */
export function toolSchemaOf(form: z.ZodTypeAny, opts: { strict?: boolean } = {}): ToolSchema {
  const json = compactSchema(jsonSchemaOf(form));
  if (opts.strict === false) return { parameters: json, strict: false };
  const strict = strictify(json);
  return strict ? { parameters: compactSchema(strict), strict: true } : { parameters: json, strict: false };
}
