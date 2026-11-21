/**
 * EVERY CHANGE THE SCREEN ASKS FOR IS SENT ONCE (G3.1, 10-17; the server: realestate/router.ts runs each request as one call
 * under its x-idempotency-key, and the stores write nothing for a key already applied).
 *
 * One place for the web's tRPC links (main.tsx):
 *  - each mutation gets a fresh key of its own, kept on the operation, so its own retry sends the SAME key;
 *  - a mutation that got no answer at all (the network dropped) is sent once more with that key: the server writes it once;
 *  - mutations go one per request (never batched), so one key is one mutation; reads stay batched.
 */
import { httpBatchLink, httpLink, retryLink, splitLink, type TRPCLink } from "@trpc/client";
import type { AnyRouter } from "@trpc/server";

export const IDEMPOTENCY_HEADER = "x-idempotency-key";

type Ctx = { idempotencyKey?: string };

/** A fresh key. */
export function freshKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Gives each mutation its key once; a retry of the same operation keeps it. */
export function mutationKeyLink<R extends AnyRouter>(): TRPCLink<R> {
  return () => ({ op, next }) => {
    if (op.type === "mutation") {
      const ctx = op.context as Ctx;
      if (!ctx.idempotencyKey) ctx.idempotencyKey = freshKey();
    }
    return next(op);
  };
}

/** The header a request carries for its operation: the mutation's own key; none for a read. */
export function idempotencyHeaders(op: { type: string; context: unknown }): Record<string, string> {
  const key = (op.context as Ctx).idempotencyKey;
  return op.type === "mutation" && key ? { [IDEMPOTENCY_HEADER]: key } : {};
}

/** A mutation is sent again once only when no answer came back at all (the server never said anything). */
export function retryUnanswered(opts: { op: { type: string }; error: { data?: unknown }; attempts: number }): boolean {
  return opts.op.type === "mutation" && opts.attempts < 2 && opts.error.data == null;
}

/** The web's links: keys, one retry of an unanswered mutation, mutations one per request with their key, reads batched. */
export function screenLinks<R extends AnyRouter>(base: { url: string; transformer: unknown; fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> }): TRPCLink<R>[] {
  const http = { url: base.url, transformer: base.transformer as never, fetch: base.fetch as never };
  return [
    mutationKeyLink<R>(),
    retryLink<R>({ retry: retryUnanswered as never }),
    splitLink<R>({
      condition: (op) => op.type === "mutation",
      true: httpLink<R>({ ...http, headers: ({ op }) => idempotencyHeaders(op) }),
      false: httpBatchLink<R>(http),
    }),
  ];
}
