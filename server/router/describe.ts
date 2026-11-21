/**
 * EVERY TOOL'S AND JOB'S DESCRIPTION, GENERATED FROM THE REGISTRY (plan 11-03, item 2.11; IMPACT-2.11, VERDICT-2.11-2). One pure
 * generator: what Claude reads about a tool is made here from its declaration (catalog, tier, approval, the kinds it names), each field's
 * from its registry tie (a ref's kind; a contract fact by its key, factOf), and nothing else. A field with no tie carries no description:
 * Claude reads its name and its type. No tool input changes: only description text (check-descriptions-only-2.11).
 *
 * The ratchet counts a description as handwritten unless it equals what this generator makes for that tool and field (it recomputes;
 * it never reads a record of what was made).
 */
import type { z } from "zod";
import { refKindOf, factTieOf } from "../capabilities/define";
import type { Tier, Approval } from "../capabilities/define";

/** What a tool's tier and approval mean to the call, worded once (define.ts's own definitions of them). */
const TIER_SAID: Record<Tier, string> = {
  record: "It changes only his own records, at once.",
  draft: "It makes something for him to read; nothing leaves.",
  outbound: "It reaches a person outside the firm.",
};
const APPROVAL_SAID: Record<Approval, string> = {
  prepares: "It writes what would go and holds it; nothing is sent until he releases it.",
  releases: "It is his yes reaching a held message by its #id; only on his own message.",
  held: "The call is held for his yes and runs only on it.",
};

/** The fields of a declaration the generator reads. */
export type Declared = { catalog: string; tier: Tier; approval?: Approval; reads?: string };

/** A tool's description, from its declaration. Pure. */
export function toolDescription(d: Declared): string {
  return [d.catalog, d.reads ? "It only reads." : TIER_SAID[d.tier], d.approval ? APPROVAL_SAID[d.approval] : ""].filter(Boolean).join(" ");
}

/** A ref field's description, from its kind. Pure. */
export function refDescription(kind: string, optional: boolean): string {
  return `The ${kind}'s #id from a tool's result; never its name.${optional ? " Without it nothing is done: the ones it could be are listed with their ids." : ""}`;
}

/** A contract fact's describe, by its registry key (kind and fact), from the contracts. */
export type FactDescribes = (kind: string, fact: string) => string | undefined;

type Def = { type?: string; innerType?: unknown; element?: unknown; shape?: Record<string, unknown>; in?: unknown; out?: unknown; options?: unknown[] };
const defOf = (s: unknown): Def | undefined => (s as { _zod?: { def?: Def } } | null)?._zod?.def;

/** What one zod field generates, or undefined (no tie). Pure. */
function generatedFor(s: unknown, optional: boolean, facts: FactDescribes): string | undefined {
  const kind = refKindOf(s);
  if (kind) return refDescription(kind, optional);
  const tie = factTieOf(s);
  if (tie) return facts(tie.kind, tie.fact);
  return undefined;
}

/**
 * THE INPUT SCHEMA AS SENT, ITS DESCRIPTIONS GENERATED: every description in `json` (the schema toolSchemaOf made from `form`) is taken
 * off, then each field with a registry tie gets its generated one. Walks the form and the schema together: optional, nullable and default
 * wrappers, objects, arrays, and the strict shape's ["x","null"] or anyOf. Returns a new schema; `json` is not changed. Pure.
 */
export function withGeneratedDescriptions(form: z.ZodTypeAny, json: Record<string, unknown>, facts: FactDescribes): Record<string, unknown> {
  const strip = (j: unknown): unknown => {
    if (Array.isArray(j)) return j.map(strip);
    if (!j || typeof j !== "object") return j;
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(j as Record<string, unknown>)) if (k !== "description") o[k] = k === "properties" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, strip(pv)])) : strip(v);
    return o;
  };
  const out = strip(json) as Record<string, unknown>;
  const walk = (s: unknown, j: Record<string, unknown> | undefined, optional: boolean): void => {
    if (!j) return;
    const d = defOf(s);
    if (!d) return;
    const gen = generatedFor(s, optional, facts);
    if (gen) { j.description = gen; return; }
    switch (d.type) {
      case "optional": case "nullable": case "default": case "prefault": case "readonly": case "nonoptional": walk(d.innerType, j, optional || d.type === "optional"); return;
      case "pipe": walk(d.in, j, optional); return;
    }
    // The schema side of a nullable field in the strict shape: the field's own branch of anyOf.
    const any = j.anyOf as Array<Record<string, unknown>> | undefined;
    const own = any ? any.find((b) => b.type !== "null") : j;
    if (!own) return;
    if (d.type === "object") for (const [k, v] of Object.entries(d.shape ?? {})) walk(v, (own.properties as Record<string, Record<string, unknown>> | undefined)?.[k], false);
    else if (d.type === "array") walk(d.element, own.items as Record<string, unknown> | undefined, false);
  };
  walk(form, out, false);
  return out;
}
