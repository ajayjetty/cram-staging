/**
 * Embeddings.
 *
 * One model, one dimension, stored in the same Postgres everything else lives in. The
 * dimension is pinned in the column type, so changing models means a backfill and not a
 * silent corruption where half the rows are 1536 long and half are 3072 and every
 * similarity score is nonsense.
 *
 * Nothing here throws into a caller. If embeddings are unavailable the search still runs
 * lexically, which is worse but honest, rather than the whole question failing.
 */
import { ENV } from "../_core/env";
import { EMBED_DIM, modelFor, vendorAddress } from "../_core/models";
import { recordUsage } from "../_core/usage";
import { optionalRead } from "../notRead";

export const EMBED_MODEL = modelFor.embed();
export { EMBED_DIM };
/** The provider's own cap is higher, but large batches make one slow request into one slow failure. */
const BATCH = 96;

/**
 * Search vectors come from OpenAI's own service with its own key (OPENAI_API_KEY): Claude makes no
 * vectors, and the same model keeps every stored vector the same size (EMBED_DIM), so nothing is
 * re-indexed. Unset, the search runs on words alone.
 */
const endpoint = (): string => vendorAddress.openAiEmbeddings();

function embeddingsAvailable(): boolean {
  return !!ENV.openaiApiKey;
}

/** Postgres vector literal. pgvector wants "[1,2,3]", not a JSON array of strings. */
export function toVectorLiteral(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x : 0)).join(",")}]`;
}

/**
 * THE MOST OF ONE PASSAGE THAT IS SENT FOR ITS VECTOR (Bug 429; production log, 10-08: "[embeddings] 400 ...
 * maximum input length is 8192 tokens", then "0 passages got a meaning vector"). The service refuses the
 * WHOLE request when one input is over its limit, so one over-long stored passage cost every passage in its
 * batch its vector, at every start. A passage longer than this is sent as its first part only. The passage
 * itself is stored whole and is still found by its words; only its meaning vector speaks for its start.
 * 8,000 characters is under the limit even where a character is a token of its own.
 */
const VECTOR_INPUT_CHARS = 8000;

/** What is sent for one passage's vector: its text, cut to VECTOR_INPUT_CHARS. Whitespace alone is refused by the provider and would fail the whole batch. Pure. */
function forVector(text: string): string {
  const t = (text ?? "").trim();
  return (t.length > VECTOR_INPUT_CHARS ? t.slice(0, VECTOR_INPUT_CHARS).trim() : t) || "empty";
}

function chunkBatches<T>(items: T[], size = BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Returns one vector per input, in order. A null means that one could not be embedded and
 * the caller should store the row without a vector rather than drop the passage: a chunk
 * that is lexically searchable is far better than a chunk that does not exist.
 */
export async function embed(texts: string[]): Promise<Array<number[] | null>> {
  return (await embedSaid(texts)).vectors;
}

/**
 * Where a request for vectors stands (G3.15b): "made" (the service answered), "unavailable" (no key: meaning search is not set
 * up, and is said as words only), "failed" (the service was asked and did not answer: said as a failure, never as nothing).
 */
export type EmbedState = "made" | "unavailable" | "failed";

/** The vectors and whether the request for them failed, so a caller says a failure instead of passing over it. */
export async function embedSaid(texts: string[]): Promise<{ vectors: Array<number[] | null>; state: EmbedState }> {
  if (!texts.length) return { vectors: [], state: "made" };
  if (!embeddingsAvailable()) return { vectors: texts.map(() => null), state: "unavailable" };
  let failed = false;

  const out: Array<number[] | null> = [];
  const cut = texts.filter((t) => (t ?? "").trim().length > VECTOR_INPUT_CHARS).length;
  if (cut) console.log(`[embeddings] ${cut} of ${texts.length} passage(s) are longer than ${VECTOR_INPUT_CHARS} characters; each is sent as its first ${VECTOR_INPUT_CHARS} for its vector and stays whole in the store`);
  for (const batch of chunkBatches(texts)) {
    const began = Date.now();
    try {
      const res = await fetch(endpoint(), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${ENV.openaiApiKey}` },
        // Each passage as it is sent for its vector: cut when over the service's limit (forVector).
        body: JSON.stringify({ model: EMBED_MODEL, input: batch.map(forVector) }),
      });
      if (!res.ok) {
        const detail = (await res.text().catch((e) => optionalRead("the embeddings service's error detail", e))) ?? "";
        console.error(`[embeddings] ${res.status} ${detail}`.slice(0, 300));
        failureAlarm(`${res.status}:${providerCode(detail)}`, `answered ${res.status}${providerCode(detail) ? ` (${providerCode(detail)})` : ""}`);
        for (const _ of batch) out.push(null);
        failed = true;
        continue;
      }
      const json = (await res.json()) as { data?: Array<{ embedding?: number[]; index?: number }>; usage?: { prompt_tokens?: number } };
      recordUsage(EMBED_MODEL, json.usage?.prompt_tokens ?? 0, 0, 0, { ms: Date.now() - began, purpose: "embed" });
      const rows = json.data ?? [];
      // The provider returns an index per row; trusting array order has bitten people.
      const byIndex = new Map<number, number[]>();
      rows.forEach((r, i) => byIndex.set(typeof r.index === "number" ? r.index : i, r.embedding ?? []));
      for (let i = 0; i < batch.length; i++) {
        const v = byIndex.get(i);
        // A row with no vector of the right size is a failed answer, said as one (G3.15b).
        if (!(v && v.length === EMBED_DIM)) { failed = true; failureAlarm("shape", `answered without a vector of ${EMBED_DIM} numbers`); }
        out.push(v && v.length === EMBED_DIM ? v : null);
      }
    } catch (e: unknown) {
      console.error("[embeddings] request failed:", (e as { message?: string })?.message);
      failureAlarm("request", "could not be reached");
      for (const _ of batch) out.push(null);
      failed = true;
    }
  }
  return { vectors: out, state: failed ? "failed" : "made" };
}


/** The provider's own error code from its JSON answer (error.code, else error.type); "" when it has none. Parse-only: a typed field of its JSON. */
function providerCode(body: string): string {
  try {
    const e = (JSON.parse(body) as { error?: { code?: unknown; type?: unknown } }).error;
    return String(e?.code ?? e?.type ?? "").slice(0, 60);
  } catch { return ""; } // parse-only: a body that is not JSON has no code
}

/**
 * AN EMBEDDINGS CALL THAT FAILED TELLS THE TEAM (cost-1028, the owner 10-27: at 3:42 PM the provider answered 429 "no credits remaining"
 * on a test account's turn, search by meaning returned words only, and nobody was told). The team alarm (modelCredit.ts tellTeam: a push to
 * our phones and an email to support), once an hour for each kind of failure (its status and the provider's code; unreachable; no vector),
 * from production only. Never awaited: the turn goes on. MUTED unless EMBEDDINGS_ALARM is "on" (the owner 10-28, until the new key is
 * set): then one log line an hour for each kind says what would have been sent.
 */
const mutedSaidAt = new Map<string, number>();
function failureAlarm(kind: string, what: string): void {
  if (!ENV.embeddingsAlarmOn) {
    const now = Date.now();
    if (now - (mutedSaidAt.get(kind) ?? 0) >= 60 * 60_000) { mutedSaidAt.set(kind, now); console.error(`[embeddings] alarm muted (EMBEDDINGS_ALARM not on): ${kind}, ${what}`); }
    return;
  }
  void (async () => {
    const { tellsLive } = await import("../live");
    if (!tellsLive()) return;
    const { tellTeam } = await import("../modelCredit");
    const { currentUsage } = await import("../_core/usageScope");
    const biz = currentUsage().businessId;
    await tellTeam(`embeddings:${kind}`, "Search by meaning failed", `The embeddings service (OpenAI ${EMBED_MODEL}, key OPENAI_API_KEY) ${what}${biz ? ` on account ${biz}` : ""}. Search by meaning gives words-only results until it answers; the turn went on.`, 60 * 60_000);
  })().catch((e) => console.error("[embeddings] the team could not be told:", (e as Error)?.message));
}
