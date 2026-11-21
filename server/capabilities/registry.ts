/**
 * THE CAPABILITIES EACH BUSINESS HAS (the new system's Part 9.4): every horizontal capability, plus its own trade's, and
 * never another trade's. Shared code asks here; it never imports a trade's capabilities (a trade hands them over on its
 * module object, as it hands over its records).
 *
 * Put together once per module and checked then, so a mistake stops the server at start (scripts/boot-check.ts) and never
 * reaches a turn: names unique and not another tool's, a trade's capabilities its own, every ref a kind this business
 * has, a trade's widening of a horizontal capability naming one that exists.
 */
import { z } from "zod";
import { isToolResult, resultForModel, toolResult } from "./result";
import { clientFieldsOf, refKinds, type Capability, type CapabilityCtx } from "./define";
import { TOOL_AREA } from "../router/jobs";
import type { PendingConfirmation } from "../routers";
import { HORIZONTAL_CAPABILITIES } from "./horizontal";
import { kindsFor } from "../records/registry";
import { allModules } from "../verticals/registry";
import type { DoorOverlay } from "../records/doors";
import type { EntityContract } from "../entities/defineEntity";

/**
 * WHAT A TRADE ADDS TO A HORIZONTAL CAPABILITY (Part 12: a trade adds to a shared feature by filling a field on its module):
 * inputs only its records have (a brokerage's flyer prints a deal), and the sentence that says so. The horizontal run
 * receives them and hands them to the trade's own hook.
 */
export type Widening = { capability: string; input: z.ZodRawShape; describe?: string };

/** The slice of a module this file reads, structurally. */
export type ModuleWithCapabilities = {
  id: string;
  capabilities?: Capability[];
  widens?: Widening[];
  doors?: DoorOverlay[];
  entities?: EntityContract[];
} | null | undefined;

const MADE = new WeakMap<object, Capability[]>();
let horizontalOnly: Capability[] | null = null;

/** A horizontal capability with a trade's inputs added. Pure. */
function widened(cap: Capability, w: Widening): Capability {
  const input = { ...cap.input, ...w.input };
  return { ...cap, input, form: z.object(input) as unknown as Capability["form"], refs: refKinds(input) };
}

/** Every capability this business has, horizontal first, checked. Made once per module. */
export function capabilitiesFor(module: ModuleWithCapabilities): Capability[] {
  const cached = module ? MADE.get(module) : horizontalOnly;
  if (cached) return cached;
  const own = module?.capabilities ?? [];
  for (const c of own) if (c.module !== module?.id) throw new Error(`capability ${c.name} is ${c.module}'s, not ${module?.id}'s`);
  for (const c of HORIZONTAL_CAPABILITIES) if (c.module !== "horizontal") throw new Error(`capability ${c.name} is listed as horizontal but declares ${c.module}`);
  const widens = new Map((module?.widens ?? []).map((w) => [w.capability, w] as const));
  for (const name of Array.from(widens.keys())) if (!HORIZONTAL_CAPABILITIES.some((c) => c.name === name)) throw new Error(`${module?.id} widens ${name}, which is no horizontal capability`);
  const all = [...HORIZONTAL_CAPABILITIES.map((c) => (widens.has(c.name) ? widened(c, widens.get(c.name)!) : c)), ...own];
  const seen = new Set<string>();
  const kinds = new Set(kindsFor(module as never).map((k) => k.kind));
  for (const c of all) {
    if (seen.has(c.name)) throw new Error(`capability ${c.name} is declared twice`);
    seen.add(c.name);
    const unknown = c.refs.filter((k) => !kinds.has(k));
    if (unknown.length) throw new Error(`capability ${c.name} refers to ${unknown.join(", ")}, which ${module?.id ?? "a business with no trade"} has no kind of`);
  }
  if (module) MADE.set(module, all); else horizontalOnly = all;
  return all;
}

/** This business's capability by its name, or null: another trade's capability is not this business's. */
export function capabilityFor(module: ModuleWithCapabilities, name: string): Capability | null {
  return capabilitiesFor(module).find((c) => c.name === name) ?? null;
}

/** Whose capability a name is, whatever the business: "horizontal", a trade's id, or null for a name that is no capability. */
export function capabilityOwner(name: string): string | null {
  if (HORIZONTAL_CAPABILITIES.some((c) => c.name === name)) return "horizontal";
  return allModules().find((m) => (m.capabilities ?? []).some((c) => c.name === name))?.id ?? null;
}

/** A capability by its name, whatever the business (a name is one capability across every module), or null. */
export function anyCapability(name: string): Capability | null {
  return HORIZONTAL_CAPABILITIES.find((c) => c.name === name)
    ?? allModules().flatMap((m) => m.capabilities ?? []).find((c) => c.name === name)
    ?? null;
}

/** The reads among this business's capabilities, each with his words for what it reads. */
export function capabilityReads(module: ModuleWithCapabilities): Map<string, string> {
  return new Map(capabilitiesFor(module).flatMap((c) => (c.reads ? [[c.name, c.reads] as const] : [])));
}

/** The reads open from outside the app (mcp.ts): every read but one declared insideOnly. */
export function capabilityReadsOutside(module: ModuleWithCapabilities): Set<string> {
  return new Set(capabilitiesFor(module).filter((c) => c.reads && !c.insideOnly).map((c) => c.name));
}

/** It only makes something for him to read, or holds what would go for his yes: a next step may sit one tap away. */
export function onlyDrafts(cap: Capability): boolean {
  return cap.tier === "draft" || cap.approval === "prepares";
}

/**
 * ONE CAPABILITY RUN, its input already checked against its form: the run's words, or a refusal said to Claude. What
 * releases a held message runs only on his own words in the conversation (or his yes to a held step, which carries them):
 * a goal step, a play, a schedule or the autopilot prepares, and never sends.
 */
export async function runCapability(cap: Capability, ctx: CapabilityCtx, input: Record<string, unknown>): Promise<{ text: string; refused?: true; pending?: PendingConfirmation; forModel?: string }> {
  if (cap.approval === "releases" && !ctx.said.trim()) {
    return { text: "That sends what is held for your yes, so it runs only when you say so in the conversation. Nothing was sent.", refused: true };
  }
  if (cap.onlyOnHisWords && !ctx.said.trim()) {
    return { text: "That one reaches people, so it runs only when you ask for it in the conversation.", refused: true };
  }
  // A CLIENT NAMED BUT NOT BY #ID (DECISIONS 1dh, 1ee): looked up among his contacts before the tool runs (clientDoor). A read that
  // fails is an error, never "not on file" (rule 3).
  const fields = clientFieldsOf((cap.input ?? {}) as z.ZodRawShape);
  if (fields.some((f) => (input[f.id] as number[] | undefined)?.[0] == null && (input[f.said] as string[] | undefined)?.[0])) {
    const { contactsRead } = await import("../contactsRead");
    // The client door's one compare (resolver.ts sameClientName; DECISIONS 1ga): case and spacing folded, then exact; a near name goes to Claude as candidates.
    const { sameClientName } = await import("../resolver");
    const door = clientDoor(cap.name, fields, input, await contactsRead<{ id: number; name: string }>(ctx.biz.id), sameClientName);
    if ("result" in door) return door.result;
    input = door.input;
  } else {
    const door = clientDoor(cap.name, fields, input, [], () => false);
    if ("result" in door) return door.result;
  }
  const out = await cap.run(ctx, input);
  if (out == null) return { text: "That could not be run.", refused: true };
  if (typeof out === "string") return { text: out };
  // THE ONE RESULT SHAPE (result.ts, batch A): the screen shows the answer; the model reads the answer and its data and next steps.
  if (isToolResult(out)) return { text: out.answer, forModel: resultForModel(out) };
  // A send that stops at its own confirmation (the recipients, checked and pressed by him): the pop-up is the yes.
  return "refused" in out ? { text: out.refused, refused: true } : { text: out.note, pending: out.pending };
}

/**
 * THE CLIENT DOOR (DECISIONS 1dh, 1ee), for every tool whose input takes its client by clientRef. Handed the client's #id, nothing to do.
 * Handed only the name as he said it: looked up among his contacts by the contact contract's own exact whole-name compare (same: contactOps.ts
 * sameContactName, case and spacing aside, no part of a name, no word match). One contact of that name: its #id is the client and the tool
 * runs. Several: they come back as data for him to choose, and the tool does not run. None: only then not on file, with new_client (its
 * area from the job list) as the next step, so the same turn makes the client and comes back. Neither given: the form's own refusal, the
 * client named. Pure.
 */
export function clientDoor(
  tool: string, fields: Array<{ said: string; id: string }>, input: Record<string, unknown>,
  contacts: ReadonlyArray<{ id: number; name: string }>, same: (a: string, b: string) => boolean,
): { input: Record<string, unknown> } | { result: { text: string; forModel: string; refused?: true } } {
  let out = input;
  for (const f of fields) {
    if ((out[f.id] as number[] | undefined)?.[0] != null) continue;
    const said = (out[f.said] as string[] | undefined)?.[0];
    if (!said) {
      const r = toolResult({ answer: "", data: { refused: "form", tool, why: `${f.id} (the client's #id) or ${f.said} (the client's name as said) is needed` } });
      return { result: { text: r.answer, forModel: resultForModel(r), refused: true } };
    }
    const named = contacts.filter((c) => same(c.name, said));
    if (named.length === 1) { out = { ...out, [f.id]: [named[0].id] }; continue; }
    const r = named.length
      ? toolResult({ answer: `${named.length} contacts on file are named ${said}: ${named.map((c) => `#${c.id}`).join(", ")}. Which one is the client?`, data: { severalOnFile: { kind: "client", said, ids: named.map((c) => c.id) } } })
      : toolResult({ answer: `${said} is not on file.`, data: { notOnFile: { kind: "client", said }, area: TOOL_AREA.new_client ?? null }, next: [{ job: "new_client", args: { name: said } }] });
    return { result: { text: r.answer, forModel: resultForModel(r) } };
  }
  return { input: out };
}

/** It runs only on his own words: never set for later, never run by a step nobody watched. */
export function onlyOnHisWords(cap: Capability): boolean {
  return cap.approval === "releases" || !!cap.onlyOnHisWords;
}
