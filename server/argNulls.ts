/**
 * A NULL IS KEPT WHERE THE FORM TAKES ONE, AND LEFT OUT WHERE IT DOES NOT (DECISIONS 1cz). Claude writes null in a field it has nothing
 * for. A field the form declares nullable takes it as sent (the loop's own forms, loopForms.ts nothingOr: read_file's fileId, part,
 * templateId; remember, recall, hand_to_operator). A field whose schema refuses null takes a missing value instead, at any depth: a field of
 * an object, an item of a list. So one honest null never throws the form away: an optional field sent null (09-23, "asking": null opened
 * nothing) or a need item {"must":null,"figure":null} (Bug 273, a new client's size, rent and towns refused). The form is then parsed once
 * (chatRouter.ts checkArgs); a wrong type is still refused, with its field named. Pure.
 *
 * A FIELD LEFT OUT WHERE THE FORM TAKES NULL IS NULL (DECISIONS 1el). A strict tool goes to Claude in its own form (claudeClient.ts,
 * claudeBrain.ts unNullable): each field the form declares required and nullable is sent as optional, so leaving it out is how Claude
 * says null (read_file {"fileId":"456"}, refused 6 of 6 on 052072358 for name, part and templateId). The same pass, at any depth, sets
 * null on an absent key whose field is required and takes null: unNullable's exact inverse. A required field that takes no null, left
 * out, is still refused by the parse, by name.
 */
type Def = { type?: string; innerType?: unknown; in?: unknown; element?: unknown; shape?: Record<string, unknown> };
const defOf = (s: unknown): Def | undefined => (s as { _zod?: { def?: Def } } | null)?._zod?.def;
const takes = (s: unknown, v: unknown): boolean => !!(s as { safeParse?: (v: unknown) => { success: boolean } })?.safeParse?.(v).success;
const takesNull = (s: unknown): boolean => takes(s, null);

/** The object or list schema under a field's wrappers (optional, nullable, default, pipe, readonly), or undefined. Pure. */
function inner(s: unknown): unknown {
  const d = defOf(s);
  if (!d) return undefined;
  switch (d.type) {
    case "optional": case "nullable": case "default": case "prefault": case "readonly": case "nonoptional": case "catch": return inner(d.innerType);
    case "pipe": return inner(d.in);
    case "object": case "array": return s;
  }
  return undefined;
}

/** The value with each null the form's schema refuses at its path left out, and each absent key whose field is required and takes null
 *  set to null; every other value as sent. Pure. */
export function nullsAsTheFormTakes(schema: unknown, value: unknown): unknown {
  const s = inner(schema);
  const d = defOf(s);
  if (!d || value === null || typeof value !== "object") return value;
  if (d.type === "array" && Array.isArray(value)) {
    return value.filter((v) => v !== null || takesNull(d.element)).map((v) => nullsAsTheFormTakes(d.element, v));
  }
  if (d.type === "object" && !Array.isArray(value)) {
    const shape = d.shape ?? {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const field = shape[k];
      // A field the form does not have is the schema's own to refuse (or the unknown-field check's), as sent.
      if (v === null && field && !takesNull(field)) continue;
      out[k] = field ? nullsAsTheFormTakes(field, v) : v;
    }
    // Left out where the form takes null and needs the key: null, as Claude's form said (1el).
    for (const [k, field] of Object.entries(shape)) if (!(k in out) && !(k in (value as Record<string, unknown>)) && takesNull(field) && !takes(field, undefined)) out[k] = null;
    return out;
  }
  return value;
}
