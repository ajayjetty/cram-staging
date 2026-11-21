/**
 * THE CHAT BRAIN IS CLAUDE, ON ITS OWN SERVICE (the only brain since the owner's word of 10-05: that a failed Claude
 * call or tool execution surfaces the direct error, with nothing standing in). Each round offers the tool the router
 * picked (server/router/jobs.ts). A request Claude refuses is the direct error, on the
 * trace; there is no second provider, no category path and no breaker.
 *
 * What is left here: the shape of a tool's schema as Claude's strict mode takes it.
 */

/**
 * Claude's strict tools (its structured outputs) take a limited set: at most 20 strict tools in a
 * request, 24 optional fields and 16 fields of more than one type across them. A tool past what
 * is left goes without strict: its arguments are still checked by its own form and the figure
 * guard, as every tool's are.
 */
export const STRICT_LIMITS = { tools: 20, optional: 24, unions: 16 } as const;

type Schema = Record<string, unknown>;

/**
 * WHAT CLAUDE'S STRICT MODE TAKES, as Anthropic documents it (platform.claude.com/docs/en/build-with-claude/
 * structured-outputs, "JSON Schema limitations"): the basic types, enum of plain values, const, anyOf, allOf,
 * $ref/$defs/definitions, default, required, additionalProperties false, these string formats, minItems 0 or 1, and
 * pattern. description and title annotate. Numeric bounds, string lengths and array bounds past minItems 1 are refused.
 */
export const STRICT_KEYWORDS = [
  "type", "properties", "required", "additionalProperties", "items", "enum", "const", "anyOf", "allOf",
  "$ref", "$defs", "definitions", "default", "format", "minItems", "pattern", "description", "title",
] as const;
export const STRICT_FORMATS = ["date-time", "time", "date", "duration", "email", "hostname", "uri", "ipv4", "ipv6", "uuid"] as const;

/**
 * Our strict shape (every field required, an optional one nullable) back to Claude's: an
 * optional field is left out of `required` and keeps its own type. Pure.
 */
export function unNullable(schema: Schema): Schema {
  const walk = (node: unknown): unknown => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    const n = { ...(node as Schema) };
    if (n.type === "array" && n.items) n.items = walk(n.items);
    if (n.type !== "object" || !n.properties) return n;
    const required: string[] = [];
    const props: Schema = {};
    for (const [k, v] of Object.entries(n.properties as Schema)) {
      let p = walk(v) as Schema;
      const types = Array.isArray(p?.type) ? (p.type as string[]) : null;
      const anyNull = Array.isArray(p?.anyOf) && (p.anyOf as Schema[]).some((x) => x?.type === "null");
      // Null leaves the values with the type (live, 10-04: "Enum value None does not match declared
      // type 'string'" refused the first attempt of every turn, on resolve_entity's kind).
      const noNullEnum = (x: Schema): Schema => (Array.isArray(x.enum) ? { ...x, enum: (x.enum as unknown[]).filter((v) => v !== null) } : x);
      // parse-only: a JSON schema's type list
      if (types?.includes("null")) {
        const rest = types.filter((t) => t !== "null");
        p = noNullEnum({ ...p, type: rest.length === 1 ? rest[0] : rest });
      } else if (anyNull) {
        const rest = (p.anyOf as Schema[]).filter((x) => x?.type !== "null").map(noNullEnum);
        // The one choice left takes the place of the anyOf, whole: when it is itself a choice (a nullish union, "a list,
        // a word or a number, or nothing"), its own anyOf is what it says, and the field kept only its description
        // (live 10-20, search_files' files: "Schema type is missing", every call refused while the tool was carried).
        const { anyOf: _choices, ...own } = p;
        p = rest.length === 1 ? { ...own, ...rest[0] } : { ...own, anyOf: rest };
        p = noNullEnum(p);
      // parse-only: a JSON schema's required keys
      } else if ((n.required as string[] | undefined)?.includes(k)) {
        required.push(k);
      }
      props[k] = p;
    }
    return { ...n, properties: props, required };
  };
  return walk(schema) as Schema;
}

/**
 * A schema in Claude's strict form: each bound strict mode does not take (numeric bounds, string lengths, item counts
 * past minItems 1, a format outside its list) leaves the schema and is said in the field's description in plain words,
 * so the model still knows it; the tool's own form still checks it on the way in. Every level: properties, items,
 * anyOf and allOf members, $defs. The whole-number range a form gives every integer (the largest safe integer) is
 * the number type's own reach and is not said. Pure.
 */
export function strictForm(schema: Schema): Schema {
  const SAFE = Number.MAX_SAFE_INTEGER;
  const walk = (node: unknown): unknown => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    let n = { ...(node as Schema) };
    // A CHOICE THAT MAY BE NOTHING IS THE CHOICE, OR NOTHING: an enum's values all of its one type (live 10-20, the layout
    // map's new-field unit, our strict shape's type ["string", "null"] with null among the values: "Enum value 'sq_ft' does
    // not match declared type ['string', 'null']" refused the call before the model ran).
    // parse-only: a JSON schema's enum values and type list
    if (Array.isArray(n.enum) && (Array.isArray(n.type) || (n.enum as unknown[]).includes(null))) {
      const values = n.enum as unknown[];
      const types = Array.isArray(n.type) ? (n.type as string[]) : typeof n.type === "string" ? [n.type] : Array.from(new Set(values.map(jsonTypeOf)));
      const choices: Schema[] = types.filter((t) => t !== "null")
        .map((t) => ({ type: t, enum: values.filter((v) => v !== null && fitsType(t, v)) }))
        .filter((c) => c.enum.length);
      // parse-only: a JSON schema's type list and enum values
      if (types.includes("null") || values.includes(null)) choices.push({ type: "null" });
      const { type: _type, enum: _enum, ...own } = n;
      n = choices.length === 1 ? { ...own, ...choices[0] } : { ...own, anyOf: choices };
    }
    const said: string[] = [];
    const num = (k: string) => (typeof n[k] === "number" ? (n[k] as number) : undefined);
    const lo = num("minimum");
    const hi = num("maximum") === SAFE ? undefined : num("maximum");
    const xlo = num("exclusiveMinimum");
    const xhi = num("exclusiveMaximum") === SAFE ? undefined : num("exclusiveMaximum");
    if (lo !== undefined && lo !== -SAFE && hi !== undefined) said.push(`from ${lo} to ${hi}`);
    else {
      if (lo !== undefined && lo !== -SAFE) said.push(`at least ${lo}`);
      if (hi !== undefined) said.push(`at most ${hi}`);
    }
    if (xlo !== undefined && xlo !== -SAFE) said.push(`more than ${xlo}`);
    if (xhi !== undefined) said.push(`less than ${xhi}`);
    if (num("multipleOf") !== undefined) said.push(`a multiple of ${n.multipleOf}`);
    const minL = num("minLength");
    const maxL = num("maxLength");
    if (minL === 1) said.push("not empty");
    else if (minL !== undefined && minL > 1) said.push(`at least ${minL} characters`);
    if (maxL !== undefined) said.push(`at most ${maxL} characters`);
    const minI = num("minItems");
    if (minI !== undefined && minI > 1) said.push(`at least ${minI} items`);
    if (num("maxItems") !== undefined) said.push(`at most ${n.maxItems} items`);
    if (n.uniqueItems === true) said.push("no item listed twice");
    // parse-only: a JSON schema's format keyword against Claude's documented format list
    const offFormat = typeof n.format === "string" && !(STRICT_FORMATS as readonly string[]).includes(n.format);
    if (offFormat) said.push(`in ${n.format} form`);
    for (const k of ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "maxItems", "uniqueItems"]) delete n[k];
    if (minI !== undefined && minI > 1) delete n.minItems;
    if (offFormat) delete n.format;
    if (said.length) {
      const words = said.join(", ");
      n.description = typeof n.description === "string" && n.description ? `${n.description} (${words})` : words.charAt(0).toUpperCase() + words.slice(1);
    }
    if (n.items) n.items = walk(n.items);
    if (n.properties && typeof n.properties === "object") n.properties = Object.fromEntries(Object.entries(n.properties as Schema).map(([k, v]) => [k, walk(v)]));
    for (const d of ["$defs", "definitions"]) if (n[d] && typeof n[d] === "object") n[d] = Object.fromEntries(Object.entries(n[d] as Schema).map(([k, v]) => [k, walk(v)]));
    for (const c of ["anyOf", "allOf"]) if (Array.isArray(n[c])) n[c] = (n[c] as unknown[]).map(walk);
    return n;
  };
  return walk(schema) as Schema;
}

/** A value's JSON type, as an enum's declared type names it. Pure. */
function jsonTypeOf(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v === "object" ? (Array.isArray(v) ? "array" : "object") : typeof v;
}
const fitsType = (t: string, v: unknown) => jsonTypeOf(v) === t || (t === "number" && jsonTypeOf(v) === "integer");

/**
 * EACH PART OF A SCHEMA CLAUDE'S STRICT MODE REFUSES (a strict tool's input or an answer form, output_config.format), named
 * with where it is; none is the schema Claude takes. The build's boot check runs it on every one (scripts/boot-check.ts).
 * A keyword or format outside the documented list, minItems past 1, an open additionalProperties, an enum of objects, and an
 * enum whose values are not all of its one declared type (live 10-20, the layout map: "Enum value 'sq_ft' does not match
 * declared type ['string', 'null']"). Pure.
 */
export function strictRefusals(schema: unknown, at: string): string[] {
  const out: string[] = [];
  const walk = (node: unknown, where: string): void => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const n = node as Schema;
    // parse-only: a JSON schema's keywords against Claude's documented list
    for (const k of Object.keys(n)) if (!(STRICT_KEYWORDS as readonly string[]).includes(k)) out.push(`${where}: ${k}`);
    // parse-only: a JSON schema's format keyword against Claude's documented format list
    if ("format" in n && !(STRICT_FORMATS as readonly string[]).includes(String(n.format))) out.push(`${where}: format ${String(n.format)}`);
    if ("minItems" in n && n.minItems !== 0 && n.minItems !== 1) out.push(`${where}: minItems ${String(n.minItems)}`);
    if ("additionalProperties" in n && n.additionalProperties !== false) out.push(`${where}: additionalProperties ${JSON.stringify(n.additionalProperties)}`);
    if (Array.isArray(n.enum)) {
      const values = n.enum as unknown[];
      if (values.some((v) => v !== null && typeof v === "object")) out.push(`${where}: enum of objects`);
      if (Array.isArray(n.type)) out.push(`${where}: enum with the types ${JSON.stringify(n.type)}`);
      else if (typeof n.type === "string") {
        const off = values.filter((v) => !fitsType(n.type as string, v));
        if (off.length) out.push(`${where}: enum values ${JSON.stringify(off)} not of type ${n.type}`);
      }
    }
    for (const [k, v] of Object.entries((n.properties ?? {}) as Schema)) walk(v, `${where}.${k}`);
    if (n.items) walk(n.items, `${where}[]`);
    for (const d of ["$defs", "definitions"]) for (const [k, v] of Object.entries((n[d] ?? {}) as Schema)) walk(v, `${where}.${d}.${k}`);
    for (const c of ["anyOf", "allOf"]) (Array.isArray(n[c]) ? (n[c] as unknown[]) : []).forEach((m, i) => walk(m, `${where}.${c}[${i}]`));
  };
  walk(schema, at);
  return out;
}

/** How many optional and many-typed fields a schema has, anywhere in it. Pure. */
export function strictCost(schema: Schema): { optional: number; unions: number } {
  let optional = 0;
  let unions = 0;
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const n = node as Schema;
    if (Array.isArray(n.type) && n.type.length > 1) unions++;
    if (Array.isArray(n.anyOf) && n.anyOf.length > 1) unions++;
    if (n.items) walk(n.items);
    if (n.properties && typeof n.properties === "object") {
      const req = new Set((n.required as string[] | undefined) ?? []);
      for (const [k, v] of Object.entries(n.properties as Schema)) { if (!req.has(k)) optional++; walk(v); }
    }
    for (const a of (Array.isArray(n.anyOf) ? n.anyOf : [])) walk(a);
  };
  walk(schema);
  return { optional, unions };
}

/**
 * THE TOOLS THAT GO STRICT FIRST (the owner 11-02, testing lane ORDER.md S1 to S10): the tools a record the work depends on is written
 * from, then the workflow tools whose one call answers a job. Claude takes at most 20 strict tools a request, so these are given strict
 * before any other; a tool not named here goes strict only with room left. A lane adds its write tool here when it builds it, and
 * scripts/check-strict-budget-1102.ts fails the build when one of them is sent without strict.
 */
export const STRICT_FIRST: readonly string[] = [
  // The record writes (S1 to S10) are not strict since the hotfix of 11-03 (PROVEN_STRICT below): the app checks their input.
  // The workflow tools.
  "email_letter", "act", "match", "compare", "catch_up", "client_handoff", "holding_up", "open_letter", "find_document", "query_sql",
];

/**
 * THE ONLY TOOLS SENT STRICT (the owner 11-03, hotfix): exactly the 15 stable-2026-11-02-2 sent strict, 5,445 bytes of strict schemas,
 * which Anthropic took. Since the release of 11-03 the 10 record writes went strict too (about 53,600 bytes) and Anthropic refused every
 * chat turn: "The compiled grammar is too large" (live 11-03 10:44). Every other tool goes non-strict; its input is checked by the app.
 */
export const PROVEN_STRICT: ReadonlySet<string> = new Set([
  "resolve_entity", "hand_to_operator", "remember", "read_file", "recall", "query_sql", "act", "email_letter", "match", "compare",
  "catch_up", "client_handoff", "holding_up", "open_letter", "find_document",
]);

/**
 * Which tools go strict to Claude, within its limits: those named in STRICT_FIRST first, in that order, then the rest in the order
 * given (the always-sent ones first). Only a tool in PROVEN_STRICT and already strict in our shape (its form converts) is a candidate,
 * and a tool that waits to be found is never one. Pure.
 */
export function strictForClaude(tools: Array<{ name: string; strict: boolean; parameters: Schema }>): Set<string> {
  const out = new Set<string>();
  let optional = 0;
  let unions = 0;
  const rank = (name: string) => { const at = STRICT_FIRST.indexOf(name); return at < 0 ? STRICT_FIRST.length : at; };
  const ordered = tools.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t.name) - rank(b.t.name) || a.i - b.i).map(({ t }) => t);
  for (const t of ordered) {
    if (!PROVEN_STRICT.has(t.name) || !t.strict || out.size >= STRICT_LIMITS.tools) continue;
    const c = strictCost(unNullable(t.parameters));
    if (optional + c.optional > STRICT_LIMITS.optional || unions + c.unions > STRICT_LIMITS.unions) continue;
    optional += c.optional;
    unions += c.unions;
    out.add(t.name);
  }
  return out;
}
