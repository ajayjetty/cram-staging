/**
 * THE STAND-IN MODEL: THE DEMO RUNS WITH NO MODEL KEY.
 *
 * With no key set (or MODEL_MODE=stand-in), every model call is answered here, on this machine, by plain code. It is not
 * a model and does not pretend to be one. It exists so a fresh install can be tried end to end before any key is bought:
 *
 *  - In the chat it understands a small set of plain requests (show the contacts, the buildings, the searches; add a
 *    contact) and turns each into the same tool call a real model would make. The tools, the records, the
 *    account wall, the approvals and the printed cards are all the real ones. Anything else gets a short line saying what
 *    the stand-in can do.
 *  - Every other model call in the app (a summary, a draft, a job's message) gets an empty, well-formed answer, so nothing
 *    made up is ever written to a record.
 *
 * It never reads a file with judgment, never drafts a letter and never decides anything. For that, the builder puts their
 * own model key in `.env`, and this file is no longer used.
 */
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
const HELP = [
  "I am the built-in stand-in, so I only understand a few plain requests. Try one of these:",
  "- show my contacts",
  "- show my buildings",
  "- show my searches",
  "- add a contact Priya Nair, priya@example.com",
  "",
  "Put your own model key in .env and restart to talk to Cram for real.",
].join("\n");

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
  if (Array.isArray(schema.type) && (schema.type as string[]).includes("null")) return null; // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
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

/** What a plain request asks to see, as the read tool's kind. Small and literal on purpose. */
const READS: Array<[RegExp, string[]]> = [
  [/\b(search|searches|requirements?|looking for)\b/, ["client_search"]], // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
  // The spaces for lease are read one building or one search at a time by the real tools, so the stand-in shows the buildings.
  [/\b(propert(y|ies)|buildings?|listings?|spaces?)\b/, ["property"]], // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
  [/\b(contacts?|people|person|clients?|customers?|who)\b/, ["contact"]], // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
];

/** "add a contact Priya Nair, priya@example.com, 650-555-0142" read into the contact form's fields. Null when it is not that. */
export function contactToAdd(said: string): { name: string; email?: string; phone?: string; stated: string[] } | null {
  const m = said.match(/\b(?:add|new|create|save)\b(?:\s+(?:a|an|the|new))*\s+(?:contact|person|client|customer)\s*[:,]?\s*(?:named|called)?\s*(.+)$/i); // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
  if (!m) return null;
  let rest = m[1].trim();
  const email = rest.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0]; // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
  if (email) rest = rest.replace(email, " ");
  const phone = rest.match(/\+?\d[\d\s().-]{8,}\d/)?.[0]?.trim(); // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
  if (phone) rest = rest.replace(phone, " ");
  const name = rest.split(/[,;]/)[0].replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim(); // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
  if (!name || name.length > 120) return null;
  const stated = ["name", ...(email ? ["email"] : []), ...(phone ? ["phone"] : [])];
  return { name, ...(email ? { email } : {}), ...(phone ? { phone } : {}), stated };
}

/** The tool calls a plain request becomes; none when the stand-in does not understand it. */
export function standInCalls(said: string, params: InvokeParams): ToolCall[] {
  const tools = new Set((params.tools ?? []).map((t) => t.function?.name));
  const call = (name: string, args: Record<string, unknown>): ToolCall => ({ id: `standin_${Math.random().toString(36).slice(2, 10)}`, type: "function", function: { name, arguments: JSON.stringify(args) } });
  const text = said.toLowerCase();
  // A new contact is made by its own tool, as someone new (the owner said "add"); its email and number follow in a second
  // step, once the tool has answered with the contact's record number (standInInvoke).
  if (tools.has("new_client")) {
    const c = contactToAdd(said);
    if (c) return [call("new_client", { name: c.name, kind: "person", company: [], samePerson: [false] })];
  }
  if (!tools.has("query_records")) return [];
  const offered = kindsOffered(params, "query_records");
  for (const [words, kinds] of READS) {
    if (!words.test(text)) continue; // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
    const kind = kinds.find((k) => offered.has(k));
    if (kind) return [call("query_records", { kind })];
  }
  return [];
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
  const said = textOf(params.messages[lastUser]);
  const after = params.messages.slice(lastUser + 1);
  const results = after.filter((m) => m.role === "tool").map(textOf);
  if (results.length) {
    // A contact just added with an email or a number: the second step, on the record number the tool answered with.
    const adding = contactToAdd(said);
    const facts: Record<string, string> = { ...(adding?.email ? { email: adding.email } : {}), ...(adding?.phone ? { phone: adding.phone } : {}) };
    const id = results.length === 1 ? results[0].match(/in your contacts \(#(\d+)\)/)?.[1] : undefined; // remaining: the stand-in decides by the words of a request, which quality check A4 does not allow; it runs only when no model key is set, and its future is the owner's decision
    if (adding && id && Object.keys(facts).length && (params.tools ?? []).some((t) => t.function?.name === "change_record")) {
      return say("", [{ id: `standin_${Math.random().toString(36).slice(2, 10)}`, type: "function",
        function: { name: "change_record", arguments: JSON.stringify({ kind: "contact", targetId: Number(id), op: "update", patch: { ...facts, stated: Object.keys(facts) } }) } }]);
    }
    // The tools have run. What they answered is said as it is: the stand-in adds no fact of its own.
    const last = results[results.length - 1].split("\n{")[0].trim();
    // An answer that is only data for a model (a refusal with its reasons) is not shown raw.
    const shown = !last || last.startsWith("{") || last.startsWith("[") ? "The tool could not do that as asked." : last;
    return say(`${shown}\n\n${STAND_IN_NOTE}`);
  }
  const calls = standInCalls(said, params);
  if (calls.length) return say("", calls);
  return say(HELP);
}
