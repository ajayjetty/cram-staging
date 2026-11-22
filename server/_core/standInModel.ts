/**
 * THE STAND-IN MODEL: THE DEMO RUNS WITH NO MODEL KEY.
 *
 * With no key set (or MODEL_MODE=stand-in), every model call is answered here, on this machine, by plain code. It is not
 * a model and does not pretend to be one. It exists so a fresh install can be tried end to end before any key is bought:
 *
 *  - It reads no words. The chat shows four demo buttons, each a typed action (DEMO_ACTIONS), and each becomes the same
 *    tool call a real model would make. The tools, the records, the account wall, the approvals and the printed cards are
 *    all the real ones. Anything typed gets one line saying that a model key is needed to understand it.
 *  - Every other model call in the app (a summary, a draft, a job's message) gets an empty, well-formed answer, so nothing
 *    made up is ever written to a record.
 *
 * It never reads a file with judgment, never drafts a letter and never decides anything. For that, the builder puts their
 * own model key in `.env`, and this file is no longer used.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { InvokeParams, InvokeResult, Message, ToolCall } from "./llm";

export type ModelMode = "live" | "stand-in";

/** Which model answers: the real one when a key is set, the stand-in when none is (or when MODEL_MODE says so). */
export function modelMode(): ModelMode {
  const said = (process.env.MODEL_MODE ?? "").trim().toLowerCase();
  if (said === "stand-in" || said === "standin" || said === "demo") return "stand-in";
  if (said === "live") return "live";
  return (process.env.ANTHROPIC_API_KEY ?? "").trim() ? "live" : "stand-in";
}

export const STAND_IN_NAME = "stand-in (no model key)";
export const STAND_IN_NOTE = "This answer came from the built-in stand-in, which only runs simple lookups. Put your own model key in .env for real answers.";
const HELP = "I am the built-in stand-in, not a model, so I cannot read what you type. Press one of the demo buttons above the message box, or put your own model key in .env and restart to talk to Cram for real.";

/** The demo's buttons: a typed action each, with the words shown in the chat. */
export const DEMO_ACTIONS = [
  { id: "contacts", label: "Show my contacts" },
  { id: "buildings", label: "Show my buildings" },
  { id: "searches", label: "Show my searches" },
  { id: "add_contact", label: "Add a sample contact" },
] as const;
export type DemoAction = (typeof DEMO_ACTIONS)[number]["id"];
export const DEMO_ACTION_IDS = DEMO_ACTIONS.map((a) => a.id) as [DemoAction, ...DemoAction[]];

/** The made-up person the "add" button adds. */
export const SAMPLE_CONTACT = { name: "Priya Nair", email: "priya@example.com" } as const;

const pressed = new AsyncLocalStorage<DemoAction | undefined>();
/** One chat turn, with the button that started it (none when words were typed). */
export function withDemoAction<T>(action: DemoAction | undefined, fn: () => T): T { return pressed.run(action, fn); }

const textOf = (m: Message | undefined): string => {
  const c = m?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p === "string" ? p : (p as { type?: string; text?: string }).type === "text" ? (p as { text: string }).text : "")).join("\n");
  return c && typeof c === "object" && (c as { type?: string }).type === "text" ? (c as { text: string }).text : "";
};

/** An empty, well-formed value for a JSON schema: nothing made up is ever handed back. */
export function emptyFor(schema: Record<string, unknown> | undefined): unknown {
  if (!schema) return {};
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  const type = Array.isArray(schema.type) ? (schema.type as string[]).find((t) => t !== "null") : (schema.type as string | undefined);
  if (Array.isArray(schema.type) && (schema.type as string[]).includes("null")) return null; // parse-only: a JSON schema's type list
  switch (type) {
    case "object": {
      const out: Record<string, unknown> = {};
      const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
      const required = new Set((schema.required as string[] | undefined) ?? Object.keys(props));
      for (const [k, v] of Object.entries(props)) if (required.has(k)) out[k] = emptyFor(v);
      return out;
    }
    case "array": return [];
    case "number": case "integer": return 0;
    case "boolean": return false;
    case "null": return null;
    default: return "";
  }
}

/** The record kinds the read tool takes on this account, read from the tool's own form. */
function kindsOffered(params: InvokeParams, tool: string): Set<string> {
  const t = (params.tools ?? []).find((x) => x.function?.name === tool);
  const kind = ((t?.function?.parameters as { properties?: { kind?: { enum?: string[] } } } | undefined)?.properties?.kind?.enum) ?? [];
  return new Set(kind);
}

const READ_KIND: Partial<Record<DemoAction, string>> = { contacts: "contact", buildings: "property", searches: "client_search" };

/** The tool call a pressed button becomes; none when no button was pressed or the tool is not offered. */
export function standInCalls(action: DemoAction | undefined, params: InvokeParams): ToolCall[] {
  if (!action) return [];
  const tools = new Set((params.tools ?? []).map((t) => t.function?.name));
  const call = (name: string, args: Record<string, unknown>): ToolCall => ({ id: `standin_${Math.random().toString(36).slice(2, 10)}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
  if (action === "add_contact") return tools.has("new_client") ? [call("new_client", { name: SAMPLE_CONTACT.name, kind: "person", company: [], samePerson: [false] })] : [];
  const kind = READ_KIND[action];
  return kind && tools.has("query_records") && kindsOffered(params, "query_records").has(kind) ? [call("query_records", { kind })] : [];
}

function reply(content: string, calls: ToolCall[] = []): InvokeResult {
  return {
    id: `standin-${Math.random().toString(36).slice(2)}`,
    created: Math.floor(Date.now() / 1000),
    model: STAND_IN_NAME,
    choices: [{ index: 0, message: { role: "assistant", content, ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: calls.length ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

/**
 * TESTS ONLY: a scripted model. A test hands in a function that is asked first on every model call; what it returns is the
 * model's reply for that call (null leaves the call to the stand-in). This is how a test runs a real chat turn through the
 * real loop, tools, approvals and guards, with the model's side written out by the test. Nothing in the app calls it.
 */
type Script = (params: InvokeParams) => InvokeResult | null;
let script: Script | null = null;
export function setModelScriptForTests(fn: Script | null): void { script = fn; }
export const hasModelScript = (): boolean => script !== null;
/** A model reply for a script: words, or tool calls by name and arguments. */
export function scriptedReply(text: string, calls: Array<{ name: string; args: Record<string, unknown> }> = []): InvokeResult {
  return reply(text, calls.map((c, i) => ({ id: `scripted_${Date.now().toString(36)}_${i}`, type: "function" as const, function: { name: c.name, arguments: JSON.stringify(c.args) } })));
}

/** One model call, answered by the stand-in. */
export function standInInvoke(params: InvokeParams): InvokeResult {
  if (script) {
    const scripted = script(params);
    if (scripted) {
      const m = scripted.choices[0]?.message;
      if (m?.tool_calls?.length) params.onToolCall?.(); else if (typeof m?.content === "string" && m.content) params.onText?.(m.content);
      return scripted;
    }
  }
  const say = (text: string, calls: ToolCall[] = []) => { if (text && !calls.length) params.onText?.(text); if (calls.length) params.onToolCall?.(); return reply(text, calls); };
  const isChat = (params.tools ?? []).some((t) => t.function?.name === "query_records");
  if (!isChat) {
    // A side call (a summary, a draft, a job's message): an empty, well-formed answer. Nothing is made up.
    const schema = params.outputSchema ?? params.output_schema;
    const format = params.responseFormat ?? params.response_format;
    if (schema?.schema) return reply(JSON.stringify(emptyFor(schema.schema as Record<string, unknown>)));
    if (format?.type === "json_schema") return reply(JSON.stringify(emptyFor(format.json_schema?.schema as Record<string, unknown>)));
    if (format?.type === "json_object") return reply("{}");
    return reply("");
  }
  let lastUser = -1;
  for (let i = params.messages.length - 1; i >= 0; i--) if (params.messages[i].role === "user") { lastUser = i; break; }
  const action = pressed.getStore();
  const after = params.messages.slice(lastUser + 1);
  const results = after.filter((m) => m.role === "tool").map(textOf);
  if (results.length) {
    // The sample contact just added: its email follows, on the record number the tool answered with.
    const id = action === "add_contact" && results.length === 1 ? results[0].match(/in your contacts \(#(\d+)\)/)?.[1] : undefined; // parse-only: the record number in our own tool's fixed answer
    if (id && (params.tools ?? []).some((t) => t.function?.name === "change_record")) {
      return say("", [{ id: `standin_${Math.random().toString(36).slice(2, 10)}`, type: "function",
        function: { name: "change_record", arguments: JSON.stringify({ kind: "contact", targetId: Number(id), op: "update", patch: { email: SAMPLE_CONTACT.email, stated: ["email"] } }) } }]);
    }
    // The tools have run. What they answered is said as it is: the stand-in adds no fact of its own.
    const last = results[results.length - 1].split("\n{")[0].trim();
    // An answer that is only data for a model (a refusal with its reasons) is not shown raw.
    const shown = !last || last.startsWith("{") || last.startsWith("[") ? "The tool could not do that as asked." : last;
    return say(`${shown}\n\n${STAND_IN_NOTE}`);
  }
  const calls = standInCalls(action, params);
  if (calls.length) return say("", calls);
  return say(HELP);
}
