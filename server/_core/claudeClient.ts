/**
 * THE BRAIN, THROUGH CLAUDE'S OFFICIAL LIBRARY (Improvement 14).
 *
 * The hand-written client (llm.ts) posts every model call itself, in the OpenAI shape, and the
 * two worst bugs of the project lived in it: dropped `tool_calls` and an unnormalised address.
 * A call whose model is Claude goes through here instead when ANTHROPIC_API_KEY is set: the
 * library owns the address, the retries, the streamed reply and the typed errors. Until the key
 * is set nothing reaches this file.
 *
 * This is the ONLY file that talks to the library. It takes the request llm.ts already takes
 * and hands back the result llm.ts already returns, so the chat loop, the judges and the cost
 * record are unchanged. What we own is the translation, written as pure functions so every
 * piece is checked without a model (claudeClient.test.ts).
 *
 * The system text is where this differs from the old path, and why it should settle Cost 9:
 * our leading system messages become Claude's system blocks IN ORDER, each reuse mark where we
 * put it. The rules and the category index end at the hour mark; the recorded state follows it.
 * The fixed part is then reused across turns whatever the state says.
 */
import { modelMaxOutput } from "./modelOutput";
import type Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import type { InvokeParams, InvokeResult, Message, MessageContent, Tool, ToolCall, ToolChoice } from "./llm";
import { reuseMark } from "./reuse";
import { recordUsage } from "./usage";
import { CLAUDE_PRICES } from "./models";
import { strictForClaude, strictForm, unNullable } from "./claudeBrain";

type Mark = { type: "ephemeral"; ttl?: "1h" };

/** What the request needs from the library, so a test can stand in for it. */
export type ClaudeMessages = {
  create(body: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming, opts?: { signal?: AbortSignal }): Promise<Anthropic.Beta.BetaMessage>;
  stream(body: Omit<Anthropic.Beta.Messages.MessageCreateParamsNonStreaming, "stream">, opts?: { signal?: AbortSignal }): {
    on(event: "text", fn: (delta: string) => void): unknown;
    on(event: "streamEvent", fn: (event: Anthropic.Beta.BetaRawMessageStreamEvent) => void): unknown;
    finalMessage(): Promise<Anthropic.Beta.BetaMessage>;
  };
};

export const claudeKey = (): string => (process.env.ANTHROPIC_API_KEY ?? "").trim();

/** "anthropic/claude-opus-5.5" (a setting written with a vendor prefix) and "claude-opus-5-5" (Claude's own) are both Claude. */
export const isClaudeModel = (model: string | undefined | null): boolean => /^(anthropic\/)?claude-/i.test(String(model ?? "").trim()); // parse-only: a model id's form

/** A Claude model named with a vendor prefix or dots, as Claude's own service names it. */
export function claudeModelId(model: string): string {
  return model.trim().replace(/^anthropic\//i, "").replace(/\./g, "-"); // parse-only: a model id's form
}

/** Whether this call goes through the official library: a Claude model, and the key is set. */
export function goesToClaude(model: string | undefined | null): boolean {
  return !!claudeKey() && isClaudeModel(model);
}

/** Models that take a system message later in the conversation (the others get it in the system text). */
const MID_SYSTEM = /^claude-(opus-(4-8|5|5-5)|sonnet-5-5|fable-5|fable-5-1|mythos-5|mythos-5-1)$/;
/** Models that refuse a forced tool choice: they are asked in words in the same call. */
const NO_FORCED_CHOICE = /^claude-(opus-5-5|sonnet-5-5|fable-5-1|mythos-5-1)$/;

/** A part of our request Claude cannot take (a picture of a type it does not read): said as the error. */
export class ClaudeRequestRefused extends Error {
  readonly claudeRefused = true;
}

/** What rides on an assistant message between rounds of one turn: Claude's own blocks, as they came. */
export type ClaudeCarry = { content: Anthropic.Beta.BetaContentBlock[]; prefix: string };

// ── Our request, in Claude's shape ────────────────────────────────────────────

const markOf = (part: unknown): Mark | undefined => {
  const m = (part as { cache_control?: Mark } | null)?.cache_control;
  return m && m.type === "ephemeral" ? (m.ttl === "1h" ? { type: "ephemeral", ttl: "1h" } : { type: "ephemeral" }) : undefined;
};

const parts = (content: MessageContent | MessageContent[]): MessageContent[] => (Array.isArray(content) ? content : [content]);

/** A message's text parts as Claude's text blocks, marks kept; empty text is left out (Claude refuses it). */
function textBlocks(content: MessageContent | MessageContent[]): Anthropic.Beta.BetaTextBlockParam[] {
  const out: Anthropic.Beta.BetaTextBlockParam[] = [];
  for (const p of parts(content)) {
    const text = typeof p === "string" ? p : p.type === "text" ? p.text : "";
    if (!text) continue;
    const mark = typeof p === "string" ? undefined : markOf(p);
    out.push({ type: "text", text, ...(mark ? { cache_control: mark } : {}) });
  }
  return out;
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

/** A user message's parts: text, pictures and PDFs. Anything Claude cannot take is refused, said. */
function userBlocks(content: MessageContent | MessageContent[]): Anthropic.Beta.BetaContentBlockParam[] {
  const out: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const p of parts(content)) {
    if (typeof p === "string" || p.type === "text") { out.push(...textBlocks(p)); continue; }
    if (p.type === "image_url") {
      const data = /^data:([^;,]+);base64,(.*)$/.exec(p.image_url.url);
      if (!data) { out.push({ type: "image", source: { type: "url", url: p.image_url.url } }); continue; }
      const media = IMAGE_TYPES.find((t) => t === data[1]);
      if (!media) throw new ClaudeRequestRefused(`a picture of type ${data[1]} cannot be sent to Claude`);
      out.push({ type: "image", source: { type: "base64", media_type: media, data: data[2] } });
      continue;
    }
    // His file in the code sandbox, or a PDF Claude reads by sight (a scan), by its Files API id (server/sandboxFiles.ts).
    if (p.type === "container_upload") { out.push({ type: "container_upload", file_id: p.file_id }); continue; }
    if (p.type === "file_document") { out.push({ type: "document", source: { type: "file", file_id: p.file_id }, title: p.name.slice(0, 200) }); continue; }
    if (p.type === "file_url" && (p.file_url.mime_type ?? "application/pdf") === "application/pdf") {
      out.push({ type: "document", source: { type: "url", url: p.file_url.url } });
      continue;
    }
    throw new ClaudeRequestRefused(`a ${p.type} part cannot be sent to Claude`);
  }
  return out;
}

const asText = (content: MessageContent | MessageContent[]): string =>
  parts(content).map((p) => (typeof p === "string" ? p : p.type === "text" ? p.text : JSON.stringify(p))).join("\n");

const isThinking = (b: { type: string }) => b.type === "thinking" || b.type === "redacted_thinking";

/**
 * A SERVER TOOL'S CALL GOES BACK WITH ITS RESULT, OR NEITHER GOES (10-05). A server tool call Claude
 * started and the service never answered in the same reply (a turn closed while paused, a reply
 * cut at its cap) was carried into the next round on its own, and Claude refused the whole request
 * (a server tool use "was found without a corresponding" result block). Paired by id: a
 * server_tool_use is kept when a block of the same reply answers its id,
 * and an answer is kept when its call is there. Everything else is kept as it came. Pure.
 */
export function pairedServerBlocks<T extends { type: string }>(content: T[]): T[] {
  const idOf = (b: T) => String((b as { id?: unknown }).id ?? "");
  const answers = (b: T) => b.type !== "tool_result" && typeof (b as { tool_use_id?: unknown }).tool_use_id === "string";
  const asked = new Set(content.filter((b) => b.type === "server_tool_use").map(idOf));
  const answered = new Set(content.filter(answers).map((b) => String((b as { tool_use_id?: unknown }).tool_use_id)));
  return content.filter((b) => (b.type === "server_tool_use" ? answered.has(idOf(b)) : answers(b) ? asked.has(String((b as { tool_use_id?: unknown }).tool_use_id)) : true));
}

/** What a reasoning block was written against: the system text and the tools. Marks do not count. */
export function prefixOf(system: Array<{ text: string }>, tools: Array<{ name: string; description?: string; input_schema: unknown }>): string {
  const body = JSON.stringify({
    system: system.map((s) => s.text),
    tools: tools.map((t) => [t.name, t.description ?? "", t.input_schema]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  });
  return createHash("sha256").update(body).digest("hex").slice(0, 16);
}

function forcedInWords(choice: ToolChoice): string {
  const name = typeof choice === "object" ? ("name" in choice ? choice.name : choice.function.name) : null;
  return name
    ? `Call the ${name} tool now. Do not answer in words.`
    : "Call one of the tools now. Do not answer in words.";
}

/** Claude's code sandbox (no beta header): Python, with the libraries Claude chooses; no internet. */
export const CODE_EXECUTION: Anthropic.Beta.Messages.BetaCodeExecutionTool20260521 = { type: "code_execution_20260521", name: "code_execution" };

export type ClaudeRequest = {
  model: string;
  max_tokens: number;
  system: Anthropic.Beta.BetaTextBlockParam[];
  messages: Anthropic.Beta.BetaMessageParam[];
  tools?: Array<Anthropic.Beta.BetaTool | Anthropic.Beta.Messages.BetaToolSearchToolRegex20251119 | Anthropic.Beta.Messages.BetaCodeExecutionTool20260521>;
  /** The code sandbox to keep using (an earlier round's). */
  container?: string;
  tool_choice?: Anthropic.Beta.BetaToolChoice;
  output_config?: Anthropic.Beta.BetaOutputConfig;
  /** What this request's system text and tools hash to; a reasoning block made against another is left out. */
  prefix: string;
};

/**
 * Our request (the OpenAI shape the loop builds) as Claude's. Pure.
 */
export function toClaudeRequest(params: InvokeParams, model: string): ClaudeRequest {
  const midSystem = MID_SYSTEM.test(model); // parse-only: a model id's form
  const system: Anthropic.Beta.BetaTextBlockParam[] = [];
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  const carried: Array<{ at: number; carry: ClaudeCarry }> = [];
  const list = [...params.messages];

  // A forced choice the model refuses is asked in words, as the last thing it reads.
  const choice = params.toolChoice ?? params.tool_choice;
  const hasTools = !!params.tools?.length;
  let tool_choice: Anthropic.Beta.BetaToolChoice | undefined;
  if (hasTools && choice && choice !== "auto") {
    if (choice === "none") tool_choice = { type: "none" };
    else if (NO_FORCED_CHOICE.test(model)) list.push({ role: "system", content: forcedInWords(choice) }); // parse-only: a model id's form
    else if (choice === "required") tool_choice = { type: "any" };
    else tool_choice = { type: "tool", name: "name" in choice ? choice.name : choice.function.name };
  }

  let i = 0;
  // The system messages at the top are the system text, in order, each mark where we put it.
  for (; i < list.length && list[i].role === "system"; i++) system.push(...textBlocks(list[i].content));

  for (; i < list.length; i++) {
    const m = list[i];
    if (m.role === "system") {
      // A run of later system messages is one message. It stays in place when the model takes
      // one there (after a user message, and last or before the assistant); otherwise it joins
      // the system text, which keeps it ours rather than the owner's.
      const run: string[] = [];
      for (; i < list.length && list[i].role === "system"; i++) run.push(asText(list[i].content));
      const next = list[i];
      i--;
      const text = run.filter(Boolean).join("\n\n");
      if (!text) continue;
      const inPlace = midSystem && messages[messages.length - 1]?.role === "user" && (!next || next.role === "assistant");
      if (inPlace) messages.push({ role: "system", content: text });
      else system.push({ type: "text", text });
      continue;
    }
    if (m.role === "tool" || m.role === "function") {
      // Every result of one round goes back in ONE message: split across several, Claude stops
      // asking for tools side by side.
      // A file's text goes as a passage Claude can cite (Improvement 125): its answer then points
      // at the exact words.
      const cite = (m as Message & { cite?: { title: string } }).cite;
      // The turn's mark on the round's last result (chatRouter.ts markTurn): every result up to it is read from the store next round.
      const mark = (m as Message & { mark?: Mark }).mark;
      const text = asText(m.content) || "(no output)";
      const block: Anthropic.Beta.BetaToolResultBlockParam = {
        type: "tool_result", tool_use_id: String(m.tool_call_id ?? ""), ...(mark ? { cache_control: mark } : {}),
        content: cite
          ? [{ type: "search_result", source: cite.title, title: cite.title, content: [{ type: "text", text }], citations: { enabled: true } }]
          : text,
      };
      const last = messages[messages.length - 1];
      if (last?.role === "user" && Array.isArray(last.content) && last.content.every((b) => b.type === "tool_result")) last.content.push(block);
      else messages.push({ role: "user", content: [block] });
      continue;
    }
    if (m.role === "assistant") {
      const carry = (m as Message & { claude?: ClaudeCarry }).claude;
      if (carry?.content?.length) {
        const paired = { ...carry, content: pairedServerBlocks(carry.content) };
        carried.push({ at: messages.length, carry: paired });
        messages.push({ role: "assistant", content: paired.content as unknown as Anthropic.Beta.BetaContentBlockParam[] });
        continue;
      }
      const blocks: Anthropic.Beta.BetaContentBlockParam[] = [...textBlocks(m.content)];
      for (const c of (m.tool_calls ?? []) as ToolCall[]) {
        let input: unknown = {};
        try { input = JSON.parse(c.function?.arguments || "{}"); } catch { input = {}; }
        blocks.push({ type: "tool_use", id: c.id, name: c.function?.name ?? "", input });
      }
      if (blocks.length) messages.push({ role: "assistant", content: blocks });
      continue;
    }
    const blocks = userBlocks(m.content);
    if (blocks.length) messages.push({ role: "user", content: blocks });
  }

  // Claude's first message is the user's. A history that opens on our own reply gets a line before it.
  if (!messages.length) {
    const last = system.pop();
    messages.push({ role: "user", content: last ? last.text : "Continue." });
  } else if (messages[0].role !== "user") {
    messages.unshift({ role: "user", content: "(The conversation so far.)" });
  }

  // Strict is given where Claude's limits leave room (claudeBrain.ts).
  const strictNames = hasTools
    ? strictForClaude(params.tools!.map((t) => ({
      name: t.function.name, strict: (t.function as { strict?: boolean }).strict === true, parameters: (t.function.parameters ?? {}) as Record<string, unknown>,
    })))
    : new Set<string>();
  // AT MOST FOUR MARKS A REQUEST (the provider's limit; the chat turn's conversation mark made five, 10-19): the tools
  // come first in what is stored, so a mark in the system text already keeps the whole list, and the list's own end mark is
  // left off then (any mark: the chat's are five minutes since 10-21, and the breakpoints stay where they were).
  const systemKeepsTools = system.some((b) => !!b.cache_control);
  const endMark = systemKeepsTools ? undefined : params.reuseTtl === "1h" ? { type: "ephemeral" as const, ttl: "1h" as const } : reuseMark();
  const last = (params.tools?.length ?? 0) - 1;
  // With the sandbox and no other tool, the list still carries the sandbox (the live check, 10-04: a
  // container_upload is refused unless code execution is in the request).
  const tools: ClaudeRequest["tools"] = !hasTools && params.codeExecution ? [] : hasTools
    ? params.tools!.map((t: Tool, n) => {
      // The loop marks the fixed head; the list's end is marked here, as llm.ts does.
      const mark = n === last ? endMark : markOf(t);
      const strict = strictNames.has(t.function.name);
      // OUR STRICT SHAPE GOES BACK TO CLAUDE'S FOR EVERY TOOL IN IT, strict to Claude or not (Flow 6
      // row 4, 10-05): a tool past Claude's strict limits kept "every field required, an optional one
      // nullable", so create_campaign told Claude audience and eventDate were required while its
      // description said to leave them out.
      const ours = strict || (t.function as { strict?: boolean }).strict === true;
      // A tool sent strict goes in Claude's strict form (live 10-20, turn 3898: a carried strict tool's integer bounds,
      // "exclusiveMinimum, maximum are not supported", refused every call): its bounds are said in words.
      const own = ours ? unNullable(t.function.parameters ?? {}) : (t.function.parameters ?? {});
      const schema = strict ? strictForm(own) : own;
      return {
        name: t.function.name,
        ...(t.function.description ? { description: t.function.description } : {}),
        input_schema: { type: "object", properties: {}, ...schema } as Anthropic.Beta.BetaTool.InputSchema,
        ...(mark ? { cache_control: mark } : {}),
        ...(strict ? { strict: true } : {}),
      };
    })
    : undefined;
  // HIS FILES, OPENED WITH CODE (the sandbox file tool): the code sandbox, after his tools.
  if (params.codeExecution && tools) tools.push(CODE_EXECUTION);

  const prefix = prefixOf(system, (tools ?? []).map((t) => ("input_schema" in t ? t : { name: t.name, input_schema: t.type })));
  // Reasoning blocks go back unchanged, or not at all. One made against other tools or other
  // system text (a category was opened since) is refused on a new account, and leaving all of
  // them out is allowed: so when any one is stale, none go.
  if (carried.some((c) => c.carry.prefix !== prefix)) {
    for (const c of carried) {
      const kept = c.carry.content.filter((b) => !isThinking(b));
      messages[c.at] = { role: "assistant", content: kept as unknown as Anthropic.Beta.BetaContentBlockParam[] };
    }
  }

  const format = params.responseFormat ?? params.response_format;
  const schema = params.outputSchema ?? params.output_schema ?? (format?.type === "json_schema" ? format.json_schema : undefined);
  const effort = (process.env.CHAT_ROUTER_EFFORT ?? "").trim().toLowerCase();
  const output_config: Anthropic.Beta.BetaOutputConfig = {
    ...(["low", "medium", "high", "xhigh", "max"].includes(effort) ? { effort: effort as Anthropic.Beta.BetaOutputConfig["effort"] } : {}), // parse-only: the API's effort enum
    // An answer form goes in Claude's strict form, as a strict tool does (claudeBrain.ts strictForm; live 10-20, the layout
    // map's nullable unit choice was refused as sent).
    ...(schema?.schema ? { format: { type: "json_schema" as const, schema: strictForm(schema.schema) } } : {}),
  };

  return {
    model,
    max_tokens: Math.min(params.max_tokens ?? params.maxTokens ?? modelMaxOutput(model), modelMaxOutput(model)),
    system,
    messages: messages.filter((m) => !Array.isArray(m.content) || m.content.length > 0),
    ...(tools ? { tools } : {}),
    ...(tool_choice ? { tool_choice } : {}),
    ...(Object.keys(output_config).length ? { output_config } : {}),
    ...(params.container ? { container: params.container } : {}),
    prefix,
  };
}

// ── Claude's reply, in the shape the loop reads ───────────────────────────────

// The price list is with the model names, in the one place they are written (Improvement 39).
const PRICES = CLAUDE_PRICES;

type Counts = Pick<Anthropic.Beta.BetaUsage, "input_tokens" | "output_tokens" | "cache_read_input_tokens" | "cache_creation_input_tokens" | "cache_creation">;

/** What one call cost at list price, from Claude's own counts. Claude's service sends no bill. */
export function claudeCostUsd(model: string, u: Counts): number {
  const [fresh, reused, kept5m, kept1h, out] = (PRICES.find(([re]) => re.test(model)) ?? PRICES[0])[1]; // parse-only: a model id's form, for its price
  const stored = u.cache_creation_input_tokens ?? 0;
  const hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const five = u.cache_creation ? u.cache_creation.ephemeral_5m_input_tokens ?? 0 : stored;
  return ((u.input_tokens ?? 0) * fresh + (u.cache_read_input_tokens ?? 0) * reused + five * kept5m + hour * kept1h + (u.output_tokens ?? 0) * out) / 1e6;
}

/**
 * ONE LINE A CALL, FOR THE LOG ONLY: how long the call took, when the service began answering, when the first
 * block of the reply began, when the first word of the answer came, how much the model thought before it, and
 * what was read from the store and written to it. The times after the total are known only for a streamed call.
 * Nothing he sees and nothing Claude is told comes from this. Pure.
 */
export function callTimingLine(c: {
  model: string; purpose?: string; totalMs: number; started?: number; first?: number; firstWord?: number;
  content?: Array<{ type: string; thinking?: string }>; usage?: Counts;
}): string {
  const thinking = (c.content ?? []).filter(isThinking);
  const chars = thinking.reduce((n, b) => n + (typeof b.thinking === "string" ? b.thinking.length : 0), 0);
  const ms = (n: number | undefined) => (n == null ? "not known" : `${n}ms`);
  const u = c.usage;
  return `[Claude] call ${c.model}${c.purpose ? ` (${c.purpose})` : ""}: total=${c.totalMs}ms started=${ms(c.started)} first block=${ms(c.first)} first word=${ms(c.firstWord)}`
    + ` thinking=${chars} chars in ${thinking.length} block${thinking.length === 1 ? "" : "s"}`
    + ` in=${u?.input_tokens ?? "?"} from the store=${u?.cache_read_input_tokens ?? 0} to the store=${u?.cache_creation_input_tokens ?? 0}`
    // Of what went to the store, how much is kept an hour (the owner, 10-25: the week's measure of the hour against five minutes).
    + ` (an hour=${u?.cache_creation?.ephemeral_1h_input_tokens ?? 0}) out=${u?.output_tokens ?? "?"}`;
}

const FINISH: Record<string, string> = {
  end_turn: "stop", stop_sequence: "stop", pause_turn: "stop", tool_use: "tool_calls",
  // The model's context window full is not a cut of the answer's own length: said as that (the owner's rule, 10-13).
  max_tokens: "length", model_context_window_exceeded: "context_window", refusal: "content_filter",
};

/** Claude's reply as the result llm.ts returns: words, tool calls, why it stopped, the counts. Pure. */
export function fromClaudeReply(reply: Anthropic.Beta.BetaMessage, prefix: string): InvokeResult {
  let text = "";
  const calls: ToolCall[] = [];
  /** What Claude's answer cited, word for word, and from which file (Improvement 125). */
  const citations: Array<{ title: string; text: string }> = [];
  // WITH CODE RUN IN THE SANDBOX, THE ANSWER IS WHAT COMES AFTER THE LAST RUN: "Let me open the file"
  // before it is Claude working, not the answer (the sandbox file tool).
  const isRun = (b: { type: string; name?: string }) => /^(bash_code_execution_tool_result|text_editor_code_execution_tool_result)$/.test(b.type) // parse-only: the API's block type names
    || (b.type === "server_tool_use" && /code_execution/.test(String(b.name ?? ""))); // parse-only: the API's tool names
  const lastRun = reply.content.reduce((at, b, i) => (isRun(b as { type: string; name?: string }) ? i : at), -1);
  for (let i = 0; i < reply.content.length; i++) {
    const b = reply.content[i];
    if (b.type === "text" && i < lastRun) continue;
    if (b.type === "text") {
      text += b.text;
      for (const c of (b.citations ?? []) as Array<{ type: string; cited_text?: string; title?: string | null; source?: string }>) {
        if (c.type === "search_result_location" && c.cited_text?.trim()) citations.push({ title: String(c.title ?? c.source ?? ""), text: c.cited_text.trim() });
      }
    }
    else if (b.type === "tool_use") calls.push({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } });
  }
  const u = reply.usage;
  const reused = u.cache_read_input_tokens ?? 0;
  const prompt = (u.input_tokens ?? 0) + reused + (u.cache_creation_input_tokens ?? 0);
  const carry: ClaudeCarry = { content: reply.content, prefix };
  const message = {
    role: "assistant" as const, content: text,
    ...(calls.length ? { tool_calls: calls } : {}),
    ...(citations.length ? { citations } : {}),
    // Claude's own blocks, for the next round of this turn (the loop copies it onto the message it keeps).
    claude: carry,
  };
  const container = (reply as { container?: { id?: string } | null }).container?.id;
  return {
    id: reply.id, created: Math.floor(Date.now() / 1000), model: reply.model,
    ...(container ? { container } : {}),
    choices: [{ index: 0, message, finish_reason: FINISH[String(reply.stop_reason)] ?? (calls.length ? "tool_calls" : "stop") }],
    usage: {
      prompt_tokens: prompt, completion_tokens: u.output_tokens ?? 0, total_tokens: prompt + (u.output_tokens ?? 0),
      prompt_tokens_details: { cached_tokens: reused },
      cost: claudeCostUsd(reply.model, u),
    } as InvokeResult["usage"],
  };
}

// ── The call ──────────────────────────────────────────────────────────────────

let testMessages: ClaudeMessages | null = null;

/** The workspace a key not scoped to one uses (Bug 374): ANTHROPIC_WORKSPACE_ID, or "" when unset. */
export const claudeWorkspace = (): string => (process.env.ANTHROPIC_WORKSPACE_ID ?? "").trim();

/**
 * WHAT THE LIBRARY IS MADE WITH. A key that is not scoped to a workspace was refused on every call
 * (Bug 374: 400, "must include the anthropic-workspace-id header"), so every turn went by the
 * categories. With ANTHROPIC_WORKSPACE_ID set, that header goes on every call. Pure.
 */
export function claudeClientOptions(key: string, workspace = claudeWorkspace()): { apiKey: string; maxRetries: number; defaultHeaders?: Record<string, string> } {
  // The library waits and tries again itself on an overload, a rate limit, a server error and a dropped connection.
  return { apiKey: key, maxRetries: 3, ...(workspace ? { defaultHeaders: { "anthropic-workspace-id": workspace } } : {}) };
}

let client: { key: string; workspace: string; messages: ClaudeMessages } | null = null;
async function claudeMessages(): Promise<ClaudeMessages> {
  if (testMessages) return testMessages;
  const key = claudeKey();
  const workspace = claudeWorkspace();
  if (!client || client.key !== key || client.workspace !== workspace) {
    const { default: Sdk } = await import("@anthropic-ai/sdk");
    client = { key, workspace, messages: new Sdk(claudeClientOptions(key, workspace)).beta.messages as unknown as ClaudeMessages };
  }
  return client.messages;
}

/** Pauses after which each further one is warned in the log. A paused turn is always carried on to its end; the caller's timeout bounds it. */
export const PAUSES_WARN_AT = 4;

/**
 * pause_turn: the paused reply is sent back as the assistant's turn so far, in the same sandbox, and
 * the parts are joined into one reply with their counts added. Any other stop is returned as it is.
 */
export async function carryOnPaused(
  messages: ClaudeMessages,
  body: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming,
  reply: Anthropic.Beta.BetaMessage,
  signal?: AbortSignal,
  /** Told the joined reply after each part, so what was used is known if the caller closes the call during a later part. */
  onPart?: (soFar: Anthropic.Beta.BetaMessage) => void,
  /** The caller's own streamed part (invokeLLM's streamPart), so a watched call's later parts are told to its watchers as the first was (L106). */
  sendPart?: (body: unknown, soFar: Anthropic.Beta.BetaMessage) => Promise<Anthropic.Beta.BetaMessage>,
): Promise<Anthropic.Beta.BetaMessage> {
  let out = reply;
  for (let n = 0; out.stop_reason === "pause_turn"; n++) {
    if (n >= PAUSES_WARN_AT) console.warn(`[claudeClient] a paused turn carried on a ${n + 1}th time`);
    const container = (out as { container?: { id?: string } | null }).container?.id;
    // A long reply streams, as the first call does: the library refuses a whole reply that could outlast its wait.
    const soFar = out;
    const send = (b: unknown, o: { signal?: AbortSignal }) => (sendPart ? sendPart(b, soFar)
      : body.max_tokens > 16000 ? messages.stream(b as never, o).finalMessage() : messages.create(b as never, o)) as Promise<Anthropic.Beta.BetaMessage>;
    const next = await send({
      ...body,
      messages: [...body.messages, { role: "assistant", content: out.content as unknown as Anthropic.Beta.BetaContentBlockParam[] }],
      ...(container ? { container } : {}),
    }, { signal });
    const add = (a?: number | null, b?: number | null) => (a ?? 0) + (b ?? 0);
    out = {
      ...next,
      content: [...out.content, ...next.content],
      usage: {
        ...next.usage,
        input_tokens: add(out.usage.input_tokens, next.usage.input_tokens),
        output_tokens: add(out.usage.output_tokens, next.usage.output_tokens),
        cache_read_input_tokens: add(out.usage.cache_read_input_tokens, next.usage.cache_read_input_tokens),
        cache_creation_input_tokens: add(out.usage.cache_creation_input_tokens, next.usage.cache_creation_input_tokens),
      },
    };
    onPart?.(out);
  }
  return out;
}

/**
 * WHAT A CALL HAD USED WHEN ITS CALLER CLOSED IT IS COUNTED (the owner's report reads, 10-08: the code read of
 * a report ran 8 minutes on the model, our own timer (the limit then) closed it, and its row and the read's cost line said $0.00;
 * the service bills what a closed call used all the same). A streamed call says what it took in when it starts
 * and what it has written as it goes; a paused turn's finished parts say theirs. That is recorded under the
 * call's own purpose, as any finished call is. Less than the bill by what the last moments wrote, never more.
 */
function recordClosedCall(model: string, used: Counts | undefined, purpose?: string): void {
  if (!used) return;
  const reused = used.cache_read_input_tokens ?? 0;
  const prompt = (used.input_tokens ?? 0) + reused + (used.cache_creation_input_tokens ?? 0);
  const written = used.output_tokens ?? 0;
  if (!prompt && !written) return;
  recordUsage(model, prompt, reused, written, { costUsd: claudeCostUsd(model, used), ...(purpose ? { purpose } : {}) });
  console.log(`[Claude] ${model} call closed by its caller after using ${prompt.toLocaleString("en-US")} tokens in and ${written.toLocaleString("en-US")} out; counted`);
}

/**
 * One model call through the official library, answered in llm.ts's result shape. NOTHING STANDS IN
 * FOR IT (the owner, 10-05): the library's own retries on a transient error are the only second try. A
 * request or a key Claude refuses, an empty balance, an outage that outlasts the retries: each is
 * thrown as Claude said it. What Claude wrote, empty or cut off, is returned as it is, for the caller
 * to say so.
 */
export async function invokeClaude(params: InvokeParams): Promise<InvokeResult> {
  const { default: Sdk } = await import("@anthropic-ai/sdk");
  const { OutOfCreditError, isOutOfCredit } = await import("./llm");
  const messages = await claudeMessages();
  const model = claudeModelId(String(params.model ?? ""));
  if (params.signal?.aborted) throw new Error("LLM call given up by its caller; no further attempts");
  // The platform's budget for the period (MODEL_CAP_SCOPE=platform, the owner 10-16): used up, the call is refused with the plain sentence.
  await (await import("../modelCredit")).budgetDoor();
  const { prefix, ...req } = toClaudeRequest(params, model);
  const body = { ...req, max_tokens: Math.min(params.max_tokens ?? params.maxTokens ?? modelMaxOutput(model), modelMaxOutput(model)) };
  let reply: Anthropic.Beta.BetaMessage;
  // WHERE A CALL'S TIME WENT (the desk, 10-10, from a one-line reply that took 44 seconds: the log could not say
  // how much was the service starting, the model's own thinking, or the answer). Kept for the log line only.
  const began = Date.now();
  const at: { started?: number; first?: number; firstWord?: number } = {};
  /** When each block of a streamed reply began, ms from the call's start, by its index (roundTrace.ts logs code runs with it). */
  const blockAt: number[] = [];
  /** When each block of a streamed reply ended (content_block_stop), ms from the call's start, by its index. */
  const blockEnd: number[] = [];
  /** What the call has used so far, as the service has said it: for a call its caller closes (recordClosedCall). */
  let used: Counts | undefined;
  const closed = () => { recordClosedCall(model, used, params.purpose); return new Error("LLM call given up by its caller; no further attempts"); };
  /**
   * ONE STREAMED PART OF THE CALL, ITS EVENTS TOLD TO THE CALLER (L106, 10-23: a paused turn's later parts were sent without these, so
   * the upload's stuck-connection timer and its round cap heard nothing from them). `offset`: the blocks of the parts before it, so
   * each block keeps its place in the joined reply; `soFar`: what those parts used, the base of this part's counts.
   */
  const streamPart = (b: typeof body, offset: number, soFar?: Counts): Promise<Anthropic.Beta.BetaMessage> => {
    const stream = messages.stream(b, { signal: params.signal });
    const add = (part: Counts): Counts => (soFar ? Object.fromEntries(Array.from(new Set([...Object.keys(soFar), ...Object.keys(part)]))
      .map((k) => [k, typeof (soFar as Record<string, unknown>)[k] === "number" || typeof (part as Record<string, unknown>)[k] === "number"
        ? Number((soFar as Record<string, unknown>)[k] ?? 0) + Number((part as Record<string, unknown>)[k] ?? 0) : (part as Record<string, unknown>)[k]])) as Counts : part);
    let partUsed: Counts | undefined;
    stream.on("text", (delta) => { at.firstWord ??= Date.now() - began; params.onText?.(delta); });
    stream.on("streamEvent", (event) => {
      if (event.type === "message_start") at.started ??= Date.now() - began;
      if (event.type === "content_block_start") { at.first ??= Date.now() - began; blockAt[offset + event.index] = Date.now() - began; }
      if (event.type === "content_block_stop") blockEnd[offset + event.index] = Date.now() - began;
      // The service says what the call took in as it starts, and what it has written so far as it goes.
      if (event.type === "message_start") { partUsed = { ...(event.message.usage as Counts) }; used = add(partUsed); }
      if (event.type === "message_delta" && event.usage) { partUsed = { ...(partUsed ?? {}), ...Object.fromEntries(Object.entries(event.usage as unknown as Record<string, unknown>).filter(([, v]) => v != null)) } as Counts; used = add(partUsed); }
      params.onStreamEvent?.(event);
      if (event.type === "content_block_start" && event.content_block.type === "tool_use") params.onToolCall?.();
      if (event.type === "content_block_start" && event.content_block.type === "server_tool_use" && /code_execution/.test(String((event.content_block as { name?: string }).name ?? ""))) params.onCodeRun?.(); // parse-only: the API's tool names
    });
    return stream.finalMessage();
  };
  const watched = !!(params.onText || params.onCodeRun || params.onStreamEvent);
  try {
    // Streamed when the caller shows the words as they come, and for a long reply: the
    // library refuses a whole reply that could outlast its ten-minute wait.
    if (watched || body.max_tokens > 16000) {
      reply = await streamPart(body, 0);
    } else {
      reply = await messages.create(body, { signal: params.signal });
    }
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    if (err instanceof Sdk.APIUserAbortError || params.signal?.aborted) throw closed();
    if (err instanceof Sdk.APIError && typeof err.status === "number" && isOutOfCredit(err.status, why)) throw new OutOfCreditError(`LLM invoke failed: ${why}`);
    if (err instanceof Sdk.BadRequestError || err instanceof Sdk.UnprocessableEntityError) throw new Error(`Claude refused the request: ${why}`);
    if (err instanceof Sdk.AuthenticationError || err instanceof Sdk.PermissionDeniedError || err instanceof Sdk.NotFoundError) throw new Error(`Claude refused the key or the model (${err.status}): ${why}`);
    throw new Error(`LLM invoke failed: ${why}`);
  }
  console.log(callTimingLine({ model, purpose: params.purpose, totalMs: Date.now() - began, ...at, content: reply.content as never, usage: reply.usage as Counts }));
  // A LONG SANDBOX TURN THE SERVICE PAUSED (pause_turn): sent back as it is, in the same sandbox,
  // so Claude carries on; what each part said is one assistant turn, and every part is counted.
  used = reply.usage as Counts;
  try {
    reply = await carryOnPaused(messages, body as never, reply, params.signal, (soFar) => { used = soFar.usage as Counts; },
      watched ? (b, soFar) => streamPart(b as typeof body, soFar.content.length, soFar.usage as Counts) : undefined);
  } catch (err) {
    // Closed while a paused turn was being carried on: its finished parts are counted, and it is said as any closed call is.
    if (err instanceof Sdk.APIUserAbortError || params.signal?.aborted) throw closed();
    throw err;
  }
  // A server tool's call with no answer in the reply is left out of the next round (pairedServerBlocks); said here, with why the reply stopped.
  const unpaired = reply.content.length - pairedServerBlocks(reply.content).length;
  if (unpaired) console.warn(`[Claude] ${reply.model} reply (${reply.stop_reason}) had ${unpaired} server tool block(s) without their pair; left out of the next round`);
  const result = fromClaudeReply(reply, prefix);
  // What this call was sent and gave back, part by part, for the turn's rounds (roundTrace.ts; the owner's order, 10-21).
  (await import("./roundTrace")).recordRound({ model: reply.model, ...(params.purpose ? { purpose: params.purpose } : {}), ms: Date.now() - began, ...(at.firstWord != null ? { firstWordMs: at.firstWord } : {}), body, content: reply.content as unknown[], usage: reply.usage as never, stopReason: reply.stop_reason, blockAt, blockEnd });
  // Where this call's time went, for the turn's trace (the desk, 10-14): the same numbers as the log line above.
  {
    const u = reply.usage as Counts | undefined;
    const thinkingChars = (reply.content ?? []).filter(isThinking).reduce((n, b) => n + (typeof (b as { thinking?: string }).thinking === "string" ? (b as { thinking: string }).thinking.length : 0), 0);
    result.callStats = { ...(at.firstWord != null ? { firstWordMs: at.firstWord } : {}), thinkingChars, inTokens: (u?.input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0), fromStore: u?.cache_read_input_tokens ?? 0, toStore: u?.cache_creation_input_tokens ?? 0, outTokens: u?.output_tokens ?? 0 };
  }
  const u = result.usage as (InvokeResult["usage"] & { prompt_tokens_details?: { cached_tokens?: number }; cost?: number }) | undefined;
  if (u) recordUsage(result.model, u.prompt_tokens, u.prompt_tokens_details?.cached_tokens, u.completion_tokens,
    { ...(typeof u.cost === "number" ? { costUsd: u.cost } : {}), ...(params.purpose ? { purpose: params.purpose } : {}) });
  if (reply.stop_reason === "refusal") {
    const cat = (reply as { stop_details?: { category?: string | null } | null }).stop_details?.category ?? "no category";
    console.warn(`[Claude] ${result.model} declined the request (${cat})`);
  }
  return result;
}
