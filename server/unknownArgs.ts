/**
 * AN ARGUMENT A TOOL DOES NOT HAVE IS REFUSED BEFORE THE TOOL RUNS, FOR EVERY TOOL (the owner's yes, 10-16, after the
 * lead tool's own check: "name" carried the person, was let through unread, and a lead opened with no client). By the
 * schema's own keys: the fields its top-level object names. A schema that takes an open record on purpose (a record,
 * a passthrough or catchall object, or a shape this cannot read) gives no list, and nothing is refused for it. What is
 * inside a field is the field's own schema's to judge. Pure.
 */
import { forClaude } from "./whichOne";

type Def = { type?: string; shape?: Record<string, unknown>; catchall?: unknown; innerType?: unknown; in?: unknown; out?: unknown; options?: unknown[]; left?: unknown; right?: unknown };

function defOf(s: unknown): Def | null {
  const z = (s as { _zod?: { def?: Def } } | null)?._zod?.def;
  return z && typeof z === "object" ? z : null;
}

/** The fields the schema's top-level object names, or null when it is open or not an object this can read. */
export function fieldsOf(schema: unknown): string[] | null {
  const d = defOf(schema);
  if (!d) return null;
  switch (d.type) {
    case "object": {
      const keys = Object.keys(d.shape ?? (schema as { shape?: Record<string, unknown> }).shape ?? {});
      // A passthrough that names fields is the trade's way of writing a form: its fields are the ones it names. One
      // that names none takes whatever comes, on purpose; a catchall with a schema of its own is an open record.
      const c = defOf(d.catchall)?.type;
      if (!d.catchall || c === "never") return keys;
      if (c === "unknown" || c === "any") return keys.length ? keys : null;
      return null;
    }
    case "optional": case "nullable": case "default": case "prefault": case "catch": case "readonly": case "nonoptional":
      return fieldsOf(d.innerType);
    case "pipe": {
      // A preprocess reads its input as the object after it; a transform reads it as the object before it.
      const into = defOf(d.in)?.type === "transform" ? d.out : d.in;
      return fieldsOf(into);
    }
    case "union": {
      const each = (d.options ?? []).map(fieldsOf);
      if (!each.length || each.some((f) => f === null)) return null;
      return Array.from(new Set(each.flat() as string[]));
    }
    case "intersection": {
      const l = fieldsOf(d.left), r = fieldsOf(d.right);
      return l && r ? Array.from(new Set([...l, ...r])) : null;
    }
    default:
      return null;
  }
}

/** A value that says something: an empty one is no argument (null, "", [] or {}), as the loop's other doors read it. */
function carries(v: unknown): boolean {
  return v !== null && v !== undefined && !(typeof v === "string" && !v.trim()) && !(Array.isArray(v) && !v.length)
    && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length);
}

/** Each argument carrying a value that the schema does not name; [] when the schema is open or every one is its own. */
export function unknownFields(schema: unknown, args: Record<string, unknown>): { unknown: string[]; fields: string[] } {
  const fields = fieldsOf(schema);
  if (!fields || !args || typeof args !== "object" || Array.isArray(args)) return { unknown: [], fields: fields ?? [] };
  const own = new Set(fields);
  return { unknown: Object.entries(args).filter(([k, v]) => !own.has(k) && carries(v)).map(([k]) => k), fields };
}

/**
 * A FIELD THAT HAS A NEW NAME IS REFUSED BY ITS OLD NAME, WITH THE NEW ONE SAID (entity contracts, 10-17: one name per fact;
 * an old name is never mapped silently). Each tool registers its own renames where its form is composed.
 */
const RENAMED = new Map<string, Record<string, string>>();
/** The old names among the arguments given, each with its new name. [] when none. Pure but for the table above. */
export function renamedIn(tool: string, args: Record<string, unknown> | null | undefined): Array<{ old: string; now: string }> {
  const table = RENAMED.get(tool);
  if (!table || !args || typeof args !== "object") return [];
  return Object.keys(args).filter((k) => Object.prototype.hasOwnProperty.call(table, k) && carries(args[k])).map((k) => ({ old: k, now: table[k] }));
}
/** What he reads: nothing was done, and which argument. */
export function unknownForOwner(unknown: string[]): string {
  return `Nothing was done: ${unknown.join(", ")} ${unknown.length === 1 ? "is not a field" : "are not fields"} here.`;
}

/** The same, with the note for Claude alone naming the tool's fields and how to call again. */
export function unknownRefusal(tool: string, unknown: string[], fields: string[]): string {
  const moved = renamedIn(tool, Object.fromEntries(unknown.map((k) => [k, true])));
  const movedLine = moved.length ? `${moved.map((f) => `${f.old} is now ${f.now}`).join("; ")}. ` : "";
  return `${unknownForOwner(unknown)}\n\n${forClaude(`${movedLine}${tool}'s fields are ${fields.length ? fields.join(", ") : "none: it takes no arguments"}. Nothing ran. Call ${tool} again with only these.`)}`;
}
