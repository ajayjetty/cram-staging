/**
 * THE REGISTRY'S GENERATOR FOR THE SAVE TOOLS (MASTER 2.1; the toolgen change, 11-04). generatedInputOf(tool, kind) is a save tool's input as
 * Claude is sent it, made again from the registry: every field that is a contract fact is made afresh from its contract (factSlot.ts: the
 * fact's type, its count, its description from the fact's describe), the tool's own fields (ids, its choices, its day forms) as the tool
 * declares them, and the whole put through the same steps the request takes (chatRouter.ts toolShape, router/describe.ts, claudeClient.ts).
 * A field tied to a fact but typed by hand (factOf with a schema of its own, not factSlot) cannot be made again: it is marked, and the
 * registry check (check-registry-1103 part A) finds the tool's input unlike the one sent.
 */
import { z } from "zod";
import { capabilitiesFor } from "../capabilities/registry";
import { factTieOf } from "../capabilities/define";
import { moduleById } from "../verticals/registry";
import { everyContract } from "./registry";
import { toolShape } from "../chatRouter";
import { toolDescription, withGeneratedDescriptions } from "../router/describe";
import { toClaudeRequest } from "../_core/claudeClient";
import { MADE_FROM, factSlot } from "./factSlot";
import { controlDescribe } from "./controls";

type Def = { type?: string; shape?: Record<string, z.ZodTypeAny> };
const defOf = (s: unknown): Def | undefined => (s as { _zod?: { def?: Def } } | null)?._zod?.def;

/** A field tied to a fact by hand: no generator made it, so it is sent as the registry would never make it. */
const HAND_TYPED = z.literal("typed by hand, not generated from the registry");

/** One field made again: a fact factSlot made, from its contract; a plain object, its fields each made again; any other, as declared. Pure. */
function again(s: z.ZodTypeAny): z.ZodTypeAny {
  const def = defOf(s);
  if (!def) return s;
  const made = MADE_FROM.get(def as object);
  if (made) return factSlot(made.c, made.fact as never, made.count, made.day, { ...(made.untold ? { untold: true as const } : {}), ...(made.coerce ? { coerce: true as const } : {}) });
  if (factTieOf(s)) return HAND_TYPED;
  if (def.type !== "object" || !def.shape) return s;
  // An object holding no fact is itself, as declared (its strictness with it); one holding facts is made again around them.
  const fields = Object.entries(def.shape).map(([k, v]) => [k, v, again(v)] as const);
  if (fields.every(([, v, w]) => v === w)) return s;
  return (s as z.ZodObject<z.ZodRawShape>).extend(Object.fromEntries(fields.map(([k, , w]) => [k, w])));
}

/** The save tool's input as sent, made again from the registry; its kind names the record it saves. Throws on a tool not offered. */
export function generatedInputOf(tool: string, kind: string): Record<string, unknown> {
  const module = moduleById("realestate");
  const cap = capabilitiesFor(module as never).find((c) => c.name === tool);
  if (!cap) throw new Error(`entries: ${tool} is not offered to a brokerage`);
  const contracts = new Map(everyContract(module ? [module as never] : []).map((c) => [c.name, c] as const));
  if (!contracts.has(kind)) throw new Error(`entries: ${kind} is no registered contract`);
  const facts = (k: string, fact: string): string | undefined => (contracts.get(k)?.facts as Record<string, { describe?: string }> | undefined)?.[fact]?.describe ?? controlDescribe(k, fact);
  const form = again(cap.form) as z.ZodObject<z.ZodRawShape>;
  const shape = toolShape(form);
  const spec = { type: "function" as const, function: { name: cap.name, description: toolDescription(cap), ...shape, parameters: withGeneratedDescriptions(form, shape.parameters, facts) } };
  const params = { messages: [{ role: "system", content: "." }, { role: "user", content: "." }], tools: [spec], toolChoice: "auto", maxTokens: 300, reuseTtl: "1h", codeExecution: true };
  const sent = ((toClaudeRequest(params as never, "claude-opus-5-5").tools ?? []) as Array<{ name?: string; input_schema?: Record<string, unknown> }>).find((t) => t.name === tool);
  return sent?.input_schema ?? {};
}
