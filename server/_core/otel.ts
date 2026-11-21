/**
 * TRACES IN THE OPEN STANDARD (Improvement 123): each chat turn, each model call and each tool as
 * OpenTelemetry GenAI spans, beside the chatTraces and aiUsage rows, so any trace viewer
 * (Langfuse, Phoenix, Grafana) can read them and the viewer stays ours to change.
 *
 *   invoke_agent Cram     one chat turn: the account, the conversation, how it ended, its
 *                              tokens and what its model calls cost (the turn's own, not a window)
 *   chat <model>               one model call: the model asked and the one that answered, tokens
 *                              in, out and reused, what it was for, its cost
 *   execute_tool <tool>        one tool the turn ran
 *
 * Names and attributes follow the GenAI semantic conventions (gen_ai.*); ours are cram.*.
 * Nothing about what was said is put on a span: no message, no tool arguments, no result.
 *
 * Sent only when OTEL_EXPORTER_OTLP_ENDPOINT is set (with OTEL_EXPORTER_OTLP_HEADERS for a key,
 * read by the exporter itself). Unset: no provider is made, every span is the library's no-op, and
 * nothing leaves.
 */
import { context, SpanKind, SpanStatusCode, trace, type Attributes, type Span } from "@opentelemetry/api";

export const TRACER = "cram";
let started = false;

/** Make the provider once, when an address is set. Tests pass their own exporter. */
export async function startTracing(exporter?: unknown): Promise<boolean> {
  if (started) return true;
  const endpoint = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "").trim();
  if (!endpoint && !exporter) return false;
  const [{ BasicTracerProvider, BatchSpanProcessor, SimpleSpanProcessor }, { AsyncLocalStorageContextManager }, { resourceFromAttributes }] = await Promise.all([
    import("@opentelemetry/sdk-trace-base"), import("@opentelemetry/context-async-hooks"), import("@opentelemetry/resources"),
  ]);
  const out = exporter ?? new (await import("@opentelemetry/exporter-trace-otlp-http")).OTLPTraceExporter({ headers: otlpHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS) });
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({ "service.name": process.env.OTEL_SERVICE_NAME || "cram" }),
    spanProcessors: [exporter ? new SimpleSpanProcessor(out as never) : new BatchSpanProcessor(out as never)],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(provider);
  started = true;
  return true;
}

/** The standard's header list, "key=value,key2=value2", values URL-encoded. Pure. */
export function otlpHeaders(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (raw ?? "").split(",")) {
    const at = part.indexOf("=");
    if (at <= 0) continue;
    try { out[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim()); } catch { /* a value that cannot be read is left out */ }
  }
  return out;
}

const tracer = () => trace.getTracer(TRACER);

/** Run `fn` inside a span; the span ends with it, marked as an error when it throws. */
export async function inSpan<T>(name: string, attrs: Attributes, fn: (span: Span) => Promise<T>, kind: SpanKind = SpanKind.INTERNAL): Promise<T> {
  return tracer().startActiveSpan(name, { kind, attributes: attrs }, async (span) => {
    try {
      return await fn(span);
    } catch (e) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: (e as Error)?.message?.slice(0, 200) });
      throw e;
    } finally {
      span.end();
    }
  });
}

/** One model call's span attributes, from the call and its result. Pure. */
export function chatAttributes(req: { model?: string; purpose?: string }, res: {
  model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; cost?: number };
  finish?: string | null;
} | null, costUsd?: number): Attributes {
  const u = res?.usage;
  return {
    "gen_ai.operation.name": "chat",
    ...(req.model ? { "gen_ai.request.model": req.model } : {}),
    ...(res?.model ? { "gen_ai.response.model": res.model } : {}),
    ...(u?.prompt_tokens != null ? { "gen_ai.usage.input_tokens": u.prompt_tokens } : {}),
    ...(u?.completion_tokens != null ? { "gen_ai.usage.output_tokens": u.completion_tokens } : {}),
    ...(u?.prompt_tokens_details?.cached_tokens != null ? { "gen_ai.usage.cache_read.input_tokens": u.prompt_tokens_details.cached_tokens } : {}),
    ...(res?.finish ? { "gen_ai.response.finish_reasons": [res.finish] } : {}),
    ...(req.purpose ? { "cram.purpose": req.purpose } : {}),
    ...(typeof costUsd === "number" ? { "cram.cost.usd": Math.round(costUsd * 1e6) / 1e6 } : {}),
  };
}

// ── What a turn's model calls cost, tied to the turn ────────────────────────────

import { AsyncLocalStorage } from "node:async_hooks";

export type TurnTally = { micros: number; calls: number };
const tallies = new AsyncLocalStorage<TurnTally>();

/** Run a turn with its own tally: every model call made inside it, by anyone, is added (usage.ts). */
export function withTurnTally<T>(fn: (tally: TurnTally) => Promise<T>): Promise<T> {
  const tally: TurnTally = { micros: 0, calls: 0 };
  return tallies.run(tally, () => fn(tally));
}

/** Called for every model call recorded (server/_core/usage.ts). */
export function addToTurn(micros: number): void {
  const t = tallies.getStore();
  if (!t) return;
  t.micros += micros;
  t.calls += 1;
}
