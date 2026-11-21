/**
 * Who a model call is for, and what for, without threading it through every signature.
 *
 * The ai_usage table (usage.ts) needs an account and a feature on every row, and the
 * calls that spend happen deep inside tools, judges and background jobs. Like the thread
 * (threadScope.ts), the answer rides the async context: the chat turn, a background job
 * or the win-back tick says "this is business 27, feature chat" once, and every model
 * call beneath it is counted against that.
 */
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * `purpose`: what a call is FOR inside the feature ("decide", "judge.claim", "tool.build_website").
 * Every call in a chat turn used to be "chat", so nobody could see which layer cost what
 * (the one-brain block, step 1, Next Phase - Planning Phase/PLAN-one-brain.md).
 */
export type UsageScope = {
  businessId?: number | null; feature?: string; purpose?: string;
  /**
   * What every model call under this scope cost, added up as it is recorded (usage.ts). One
   * object, shared by every scope layered under it, so work with its own money cap (the Market
   * Report Reader's read of one report, over several turns) can read what it has spent.
   */
  spend?: { usd: number };
};

const store = new AsyncLocalStorage<UsageScope>();

/** Run `fn` with this scope, layered over whatever scope it was called in. */
export function withUsage<T>(scope: UsageScope, fn: () => T): T {
  return store.run({ ...(store.getStore() ?? {}), ...scope }, fn);
}

/** Set the scope for the rest of this async flow (a tRPC mutation body). */
export function enterUsage(scope: UsageScope): void {
  store.enterWith({ ...(store.getStore() ?? {}), ...scope });
}

export function currentUsage(): UsageScope {
  return store.getStore() ?? {};
}

