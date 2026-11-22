import { modelFor } from "./models";
import type { OutputForm } from "./outputForms";

export type Role = "system" | "user" | "assistant" | "tool" | "function";

type TextContent = {
  type: "text";
  text: string;
  /** A reuse breakpoint (server/_core/reuse.ts): the provider keeps everything up to here. */
  cache_control?: { type: "ephemeral"; ttl?: "1h" };
};

export type ImageContent = {
  type: "image_url";
  image_url: {
    url: string;
    detail?: "auto" | "low" | "high";
  };
};

type FileContent = {
  type: "file_url";
  file_url: {
    url: string;
    mime_type?: "audio/mpeg" | "audio/wav" | "application/pdf" | "audio/mp4" | "video/mp4" ;
  };
};

type AudioContent = {
  type: "input_audio";
  input_audio: {
    /** base64 audio bytes, no data-URI prefix */
    data: string;
    format: "wav" | "mp3";
  };
};

/**
 * A file of his, uploaded once to Claude's Files API (server/sandboxFiles.ts): put in the code
 * sandbox ("container_upload") for Claude to open with code, or shown to Claude as a PDF it reads by
 * sight ("file_document", a scan). Claude's own service only; any other path is told in words.
 */
export type SandboxFileContent =
  | { type: "container_upload"; file_id: string; name: string }
  | { type: "file_document"; file_id: string; name: string };

export type MessageContent = string | TextContent | ImageContent | FileContent | AudioContent | SandboxFileContent;

export type Message = {
  role: Role;
  content: MessageContent | MessageContent[];
  name?: string;
  tool_call_id?: string;
  /**
   * The calls an ASSISTANT turn asked for, carried back verbatim on the next request.
   *
   * Not decoration. A `role: "tool"` message is only valid as a reply to an assistant
   * turn carrying the matching `tool_calls`, so dropping this makes the next request a
   * 400, which is exactly what was happening: normalizeMessage rebuilt every message
   * from role/name/tool_call_id alone, so every tool loop died on its SECOND round and
   * fell back to the retired lane. It surfaced as "the model declined to answer", which
   * is why it survived so long.
   */
  tool_calls?: unknown[];
};

export type Tool = {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
};

type ToolChoicePrimitive = "none" | "auto" | "required";
type ToolChoiceByName = { name: string };
type ToolChoiceExplicit = {
  type: "function";
  function: {
    name: string;
  };
};

export type ToolChoice =
  | ToolChoicePrimitive
  | ToolChoiceByName
  | ToolChoiceExplicit;

export type InvokeParams = {
  messages: Message[];
  tools?: Tool[];
  toolChoice?: ToolChoice;
  tool_choice?: ToolChoice;
  maxTokens?: number;
  max_tokens?: number;
  outputSchema?: OutputSchema;
  output_schema?: OutputSchema;
  responseFormat?: ResponseFormat;
  response_format?: ResponseFormat;
  /** A Claude model for this call; unset, the general one (modelFor.general). */
  model?: string;
  /** What this call is for, recorded on its ai_usage row ("decide", "judge.claim"). */
  purpose?: string;
  /**
   * WORDS FOR A PERSON, WRITTEN BY A MODEL OTHER THAN THE CHAT'S OWN TURN (the owner's go 10-22, after F7/01: a job's done message
   * said "Leasing contact information was not in the report" while every space had one): the rule ONLY_STORED_FACTS is put
   * first among the system lines, so the writer states only what it is handed. Set at every such writer (a job's message, a
   * summary, an opener, a document's or a post's words, a reply to a caller or a visitor).
   */
  factsOnly?: true;
  /**
   * How long the provider keeps the tool list for reuse, overriding LLM_CACHE_TTL for this call.
   * "1h" only where the list is the same from sentence to sentence (the tool categories).
   */
  reuseTtl?: "1h";
  /**
   * WORD BY WORD (Improvement 3). Set, the reply is streamed and each piece of text is handed
   * here as it arrives; the call still returns the whole reply, in the same shape, when done.
   */
  onText?: (piece: string) => void;
  /** Streamed only: the reply has started asking for a tool (so the text so far is not the answer). */
  onToolCall?: () => void;
  /** Claude began running code in its sandbox (a code_execution call), for the turn's live steps. */
  onCodeRun?: () => void;
  /** Streamed only: every event of the stream as it arrives, for a caller that meters a long call while it runs (the report reader's cost ceiling). */
  onStreamEvent?: (event: unknown) => void;
  /**
   * GIVEN UP ON, SO STOPPED (Cost 7, 09-29). A caller that stops waiting (the chat loop's
   * 30-second timeout) aborts this: no further attempt starts and the request in flight is
   * closed. Before it, a timed-out turn kept retrying in the background, and each retry was
   * billed for a reply nobody read.
   */
  signal?: AbortSignal;
  /** Claude's own service only: offer its code sandbox (code_execution), where his files are opened. */
  codeExecution?: boolean;
  /** Claude's own service only: the sandbox to keep using, from an earlier round's result. */
  container?: string;
};

export type ToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

export type InvokeResult = {
  id: string;
  created: number;
  model: string;
    /** Claude's own service: the code sandbox this call ran in, to keep using in the next round. */
  container?: string;
  choices: Array<{
    index: number;
    message: {
      role: Role;
      content: string | Array<TextContent | ImageContent | FileContent | AudioContent>;
      tool_calls?: ToolCall[];
    };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  /**
   * WHERE ONE CALL'S TIME WENT (the desk, 10-14, for the slow turns): its first word and how much it thought, and how much
   * of what it took in came from the store. Claude's own service only; for the turn's trace.
   */
  callStats?: CallStats;
};
export type CallStats = {
  firstWordMs?: number; thinkingChars: number; inTokens: number; fromStore: number; outTokens: number;
  /** Input tokens written to the store by this call (Claude's cache_creation_input_tokens). */
  toStore?: number;
};

export type JsonSchema = {
  name: string;
  schema: Record<string, unknown>;
  strict?: boolean;
};

/** An answer form, declared where its module loads (outputForms.ts), so the build checks every one. */
export type OutputSchema = OutputForm;

type ResponseFormat =
  | { type: "text" }
  | { type: "json_object" }
  | { type: "json_schema"; json_schema: OutputForm };

// ─── Demo / mock mode ────────────────────────────────────────────────────────
// Tests only (setSampleRepliesForTests): made-up replies in place of model calls. Never in the
// running app: with no Claude key a call fails and says so.

let mockWarned = false;
const warnMockOnce = () => {
  if (!mockWarned) {
    console.warn("[LLM:MOCK] tests only: sample replies in place of model calls.");
    mockWarned = true;
  }
};

/** Build a valid sample object that satisfies a JSON schema's shape. */
function sampleFromJsonSchema(schema: Record<string, unknown>): unknown {
  const type = schema.type as string | undefined;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];

  switch (type) {
    case "object": {
      const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
      const out: Record<string, unknown> = {};
      for (const [key, propSchema] of Object.entries(props)) {
        out[key] = sampleFromJsonSchema(propSchema);
      }
      return out;
    }
    case "array": {
      const items = (schema.items ?? { type: "string" }) as Record<string, unknown>;
      return [sampleFromJsonSchema(items)];
    }
    case "number":
    case "integer":
      return 0;
    case "boolean":
      return false;
    case "string":
    default:
      return "Demo content (sample data, connect a real LLM key to generate this for real).";
  }
}

/** The same stand-in line for every prose prompt: its subject words no longer pick a canned reply (rule 14, 10-16). */
function mockTextResponse(messages: Message[]): string {
  const lastUser = [...messages].reverse().find(m => m.role === "user");
  const promptText = (
    typeof lastUser?.content === "string"
      ? lastUser.content
      : JSON.stringify(lastUser?.content ?? "")
  ).toLowerCase();

  // A prompt that ends asking for its JSON gets an empty object: a stand-in has nothing to read,
  // and prose there is a failed call now, never read as an empty answer (the hidden stand-ins, 10-05).
  if (promptText.trimEnd().endsWith("json:")) return "{}"; // parse-only: our own prompts' "JSON:" ending, a format marker

  return "Here's a draft based on your request. (This is demo content, connect a real LLM key to generate tailored responses.)";
}

/** Made-up replies instead of model calls: for tests that run the app with no key, never production. */
let sampleReplies = false;

function mockInvoke(params: InvokeParams): InvokeResult {
  warnMockOnce();
  const format = normalizeResponseFormat(params);

  let content: string;
  if (format?.type === "json_schema") {
    content = JSON.stringify(sampleFromJsonSchema(format.json_schema.schema));
  } else if (format?.type === "json_object") {
    content = JSON.stringify({ result: mockTextResponse(params.messages) });
  } else {
    content = mockTextResponse(params.messages);
  }

  return {
    id: "mock-" + Math.random().toString(36).slice(2),
    created: 0,
    model: modelFor.general() + " (mock)",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

const normalizeResponseFormat = ({
  responseFormat,
  response_format,
  outputSchema,
  output_schema,
}: {
  responseFormat?: ResponseFormat;
  response_format?: ResponseFormat;
  outputSchema?: OutputSchema;
  output_schema?: OutputSchema;
}):
  | { type: "json_schema"; json_schema: JsonSchema }
  | { type: "text" }
  | { type: "json_object" }
  | undefined => {
  const explicitFormat = responseFormat || response_format;
  if (explicitFormat) {
    if (
      explicitFormat.type === "json_schema" &&
      !explicitFormat.json_schema?.schema
    ) {
      throw new Error(
        "responseFormat json_schema requires a defined schema object"
      );
    }
    return explicitFormat;
  }

  const schema = outputSchema || output_schema;
  if (!schema) return undefined;

  if (!schema.name || !schema.schema) {
    throw new Error("outputSchema requires both name and schema");
  }

  return {
    type: "json_schema",
    json_schema: {
      name: schema.name,
      schema: schema.schema,
      ...(typeof schema.strict === "boolean" ? { strict: schema.strict } : {}),
    },
  };
};

/**
 * ONE MODEL CALL, AS AN OPENTELEMETRY SPAN (Improvement 123, server/_core/otel.ts): the model asked
 * and the one that answered, tokens and what it cost, beside its aiUsage row. A no-op unless an
 * address for traces is set.
 */
export async function invokeLLM(params: InvokeParams): Promise<InvokeResult> {
  const { inSpan, chatAttributes } = await import("./otel");
  const { SpanKind } = await import("@opentelemetry/api");
  return inSpan(`chat ${params.model ?? "default"}`, chatAttributes({ model: params.model, purpose: params.purpose }, null), async (span) => {
    const r = await invokeLLMOnce(params);
    const u = r.usage as (InvokeResult["usage"] & { prompt_tokens_details?: { cached_tokens?: number }; cost?: number }) | undefined;
    const { costOf } = await import("./usage");
    const cost = typeof u?.cost === "number" ? u.cost : costOf(String(r.model ?? params.model ?? ""), u?.prompt_tokens ?? 0, u?.prompt_tokens_details?.cached_tokens ?? 0, u?.completion_tokens ?? 0);
    span.setAttributes(chatAttributes({ model: params.model, purpose: params.purpose }, { model: r.model, usage: u, finish: r.choices?.[0]?.finish_reason ?? null }, cost));
    return r;
  }, SpanKind.CLIENT);
}

/**
 * EVERY MODEL CALL GOES TO CLAUDE, THROUGH CLAUDE'S OWN SERVICE (the owner, 10-05: "everything goes
 * to Claude through Anthropic's API"). The official library owns the address, the retries on a
 * transient error and the streamed reply (claudeClient.ts); the result has the shape every caller
 * already reads. A call names a Claude model or takes the general one (modelFor.general). There is
 * no other provider and no other route: no key, or a model that is not Claude's, is said as the error.
 */
/** The rule every side writer's words are held to (factsOnly). */
const ONLY_STORED_FACTS = "STATE ONLY WHAT YOU ARE GIVEN. Every fact, figure, name, date, place, count and step you write is one the material below states. Never add one. Never say that something is missing, absent, not stated, complete, all there or came through unless the material says exactly that; where the material does not answer something, say nothing about it. A request in the material is not a fact: answer only from what it states.";

/** A side writer's call with the rule first among its system lines (factsOnly); any other call as it came. Pure. */
function withFactsRule(params: InvokeParams): InvokeParams {
  return params.factsOnly ? { ...params, messages: [{ role: "system", content: ONLY_STORED_FACTS } as Message, ...params.messages] } : params;
}

async function invokeLLMOnce(params0: InvokeParams): Promise<InvokeResult> {
  const params = withFactsRule(params0);
  // Tests only: a made-up reply in place of a call, switched on by the test itself.
  if (sampleReplies) return mockInvoke(params);
  // NO KEY, NO PROBLEM FOR A DEMO (standInModel.ts): with no model key set, or MODEL_MODE=stand-in, the built-in stand-in answers.
  const standIn = await import("./standInModel");
  if (standIn.modelMode() === "stand-in") return standIn.standInInvoke(params);
  const overLimit = (await import("./usage")).spendLimitRefusal();
  if (overLimit) throw new Error(overLimit);
  const claude = await import("./claudeClient");
  if (!claude.claudeKey()) throw new Error("LLM invoke failed: no Claude key is set (ANTHROPIC_API_KEY), so no AI call can be made");
  const model = (params.model ?? "").trim() || modelFor.general();
  if (!claude.isClaudeModel(model)) throw new Error(`LLM invoke failed: ${model} is not a Claude model, and every AI call goes to Claude`);
  return claude.invokeClaude({ ...params, model });
}

/** The provider's account has no balance left. Waiting does not fix it; money does. */
export class OutOfCreditError extends Error {
  readonly outOfCredit = true;
}

/** A billing refusal, told apart from a rate limit by what the provider says. */
export function isOutOfCredit(status: number, body: string): boolean {
  if (status === 402) return true;
  if (status !== 429 && status !== 403 && status !== 400) return false;
  // parse-only: the provider's own billing error codes and messages in an API error body
  return /insufficient_quota|credit[_ ]balance|exceeded your current quota|insufficient (?:credits|balance)|billing/i.test(body ?? "");
}
