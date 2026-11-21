import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import type { TrpcContext } from "./context";
import { outsideScope, tenantMode, withBusinessScope } from "../tenant";
import { NOT_LOADED, NOT_SAVED, databaseFailureLog, faultLog, isDatabaseFailure, isDatabaseText, isFaultNotOurs } from "./dbError";
import { withLogin, type Login } from "./loginScope";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  // An error's MESSAGE is for the owner; its stack is about our internals. The default
  // formatter ships the full trace in dev payloads, so a text file wearing a .pdf name
  // answered the owner with ten frames of parser internals. The message survives; the
  // trace stays in the server log where it belongs.
  //
  // THE DATABASE'S OWN WORDS ARE NOT FOR THE OWNER EITHER (Bug 326). A write that failed in the
  // middle of a turn came back as "Failed query: insert into chatMessages ... params: ...", the
  // statement and its values, on the screen. When the message about to be sent IS the
  // database's (our own refusals, also ones that keep its error under them, are sent as
  // written), he reads that it went wrong on our side and to try again. That is: the layer's
  // wrapper text, also when one of our errors was raised with it copied in and nothing under
  // it; or the driver's own error passed through as it was. Why it failed is written to the
  // server's log here, once, without the statement's values (dbError.ts, databaseFailureLog):
  // the request's own log line (watch.ts) is only written for a server fault.
  //
  // AND A REFUSAL WITH NO WORDS OF OURS IS NOT SHOWN AS ITS CODE (the owner, 10-09: nothing on a screen a realtor
  // would not understand). 187 places refuse with a bare code and no sentence, and the screen then showed the
  // code itself: "NOT_FOUND". A form that was not filled as the server needs came back as the checker's own list
  // of issues, as JSON. Both are given a plain sentence here, where the answer is formed (plainRefusal); a refusal
  // that carries a sentence of ours is sent as written, and the code still travels beside it for the screens.
  errorFormatter({ shape, error, type, path, ctx }) {
    const { stack: _stack, ...data } = (shape.data ?? {}) as typeof shape.data & { stack?: string };
    const cause = error.cause as { message?: unknown } | undefined;
    const theirs = isDatabaseText(shape.message) || (isDatabaseFailure(error.cause) && shape.message === cause?.message);
    // A FAULT IN OUR OWN CODE OR UNDER IT IS NOT A REFUSAL OF OURS (the desk, 10-10): its text ("Cannot read
    // properties of undefined", a refused connection with its host and port) went to the browser as written. A
    // failure that reached here unwrapped (the server made it an internal error with the fault's own message) and
    // is a fault by what it is (dbError.ts isFaultNotOurs) is answered in the same plain words as a failed read or
    // save, and its text and trace go to our log. An error of ours with a sentence for him is sent as written.
    if (!theirs && (data as { code?: unknown }).code === "INTERNAL_SERVER_ERROR" && shape.message === cause?.message && isFaultNotOurs(error.cause)) {
      console.error(faultLog(path, type, ctx?.user?.id, error.cause));
      return { ...shape, message: type === "query" ? NOT_LOADED : NOT_SAVED, data };
    }
    if (!theirs) {
      const plain = plainRefusal(String((data as { code?: unknown }).code ?? ""), shape.message, error.cause, type);
      return plain ? { ...shape, message: plain, data } : { ...shape, data };
    }
    console.error(databaseFailureLog(path, type, ctx?.user?.id, error));
    return { ...shape, message: type === "query" ? NOT_LOADED : NOT_SAVED, data };
  },
});

/**
 * The sentence for a refusal that has none of ours: thrown with only its code (the message is then the code's
 * own name), or raised by the form's checker (its message is a list of issues, as JSON). Null when the refusal
 * carries words of ours. Which sentence goes by the code alone; nothing is read from the request. Pure.
 */
export function plainRefusal(code: string, message: string, cause: unknown, type: string): string | null {
  const fromChecker = cause instanceof ZodError;
  if (!fromChecker && message !== code) return null;
  if (fromChecker) return "Something in that was not filled in the way it needs to be. Check it and try again.";
  switch (code) {
    case "NOT_FOUND": return "I could not find that. It may have been removed, or changed since this screen opened.";
    case "FORBIDDEN": return "This login cannot do that.";
    case "UNAUTHORIZED": return "Please sign in again.";
    case "TOO_MANY_REQUESTS": return "That was asked too many times in a row. Wait a moment and try again.";
    case "CONFLICT": return "That was changed by someone else at the same moment. Open it again and try once more.";
    case "PRECONDITION_FAILED": case "BAD_REQUEST": case "UNPROCESSABLE_CONTENT": return "That could not be done as it was asked. Check it and try again.";
    case "TIMEOUT": return "That took too long and was stopped. Try again in a moment.";
    default: return type === "query" ? NOT_LOADED : NOT_SAVED;
  }
}

export const router = t.router;
export const publicProcedure = t.procedure;

/**
 * A procedure a public page calls with no login: a review page, a shared report, an invite. It
 * finds its account by the link it was given, which is a lookup across accounts, and says so
 * (TENANT_UNSCOPED in server/tenant.ts). A plain publicProcedure does not: a query it runs reads no rows.
 */
export const publicPageProcedure = t.procedure.use(({ next }) => outsideScope(() => next()));

/**
 * Every signed-in request runs inside its own business's scope (Improvement 36): the database
 * itself then refuses another account's rows, whatever a query's WHERE clause says.
 *
 * Switched off (TENANT_RLS unset), this is a plain call and costs nothing: no lookup, no scope.
 * Our own staff (a superadmin, an account manager) work across accounts and are not scoped;
 * neither is a login with no business yet (onboarding makes one).
 */
/** Which business a login works for, remembered for a minute: one lookup, not one for every call. */
const businessOf = new Map<number, { id: number; at: number }>();
const REMEMBER_MS = 60_000;

export async function inBusinessScope<T>(user: { id: number; role?: string | null; isSuperAdmin?: boolean | null }, run: () => Promise<T>): Promise<T> {
  const mode = tenantMode();
  if (mode === "off") return run();
  // Our own staff work across accounts on purpose, and that is said (TENANT_UNSCOPED).
  if (user.isSuperAdmin === true || user.role === "admin") return outsideScope(run);
  const known = businessOf.get(user.id);
  let businessId = known && Date.now() - known.at < REMEMBER_MS ? known.id : null;
  if (businessId == null) {
    const { getBusinessByUserId } = await import("../db");
    let biz: { id: number } | null | undefined;
    try { biz = await getBusinessByUserId(user.id); }
    catch (e) {
      // A lookup that FAILED is not "this login has no business" (the review, 10-01): running
      // on without the wall because the database hiccuped is the wall failing open. With the
      // wall on the request fails; in audit nothing is enforced anyway, so it runs and is said.
      if (mode === "on") throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Something went wrong on our side. Try again in a moment." });
      console.warn(`[Tenant audit] user ${user.id}: the business could not be looked up, so this request was not audited: ${(e as Error)?.message}`);
      return run();
    }
    // No business yet: onboarding, which makes one. Not remembered, so the next call sees it.
    // It has no account to be walled into, so it runs as the app, and says so.
    if (!biz) return outsideScope(run);
    businessId = biz.id;
    if (businessOf.size > 5_000) businessOf.clear();
    businessOf.set(user.id, { id: businessId, at: Date.now() });
  }
  return withBusinessScope(businessId, run);
}

/**
 * Which person on which account a login is (New feature 83), remembered for a minute like the
 * business above. A login with no account yet (onboarding, our own staff) is no one in
 * particular: what it writes carries no person, and it sees every conversation, as before.
 */
const loginOf = new Map<number, { login: Login | null; at: number }>();

export async function loginFor(userId: number): Promise<Login | null> {
  const known = loginOf.get(userId);
  if (known && Date.now() - known.at < REMEMBER_MS) return known.login;
  const { getBusinessByUserId } = await import("../db");
  const biz = await getBusinessByUserId(userId);
  const login = biz ? { userId, holder: biz.userId === userId } : null;
  // No account yet is not remembered: onboarding makes one, and the next call should see it.
  if (login) {
    if (loginOf.size > 5_000) loginOf.clear();
    loginOf.set(userId, { login, at: Date.now() });
  }
  return login;
}

/** A person removed from an account: nothing about them is remembered on this server. */
export function forgetLogin(userId: number): void {
  loginOf.delete(userId);
  businessOf.delete(userId);
}

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  const user = ctx.user;
  // A login that could not be read is not "no one in particular" (who sees every conversation): the request fails (G8).
  const login = await loginFor(user.id);
  return withLogin(login, () => inBusinessScope(user, () => next({
    ctx: {
      ...ctx,
      user,
    },
  })));
});

/**
 * EVERY SIGNED-IN REQUEST IS ONE CALL, ANSWERED ONCE (G3.1, made shared at G3.5: one middleware for every router, the
 * horizontal ones and every trade's): run as a tool call is, under its own key, so each store line it writes is stamped
 * with it. A mutation sent again with the same x-idempotency-key (the web and the phone keep it on a retry) is answered
 * with the first run's own result, as a success, and nothing runs or is written (entities/store.ts earlierCall). A
 * request with no key of its own gets a fresh one: stamped, never a repeat.
 */
const oneRequestOnce = t.middleware(async ({ ctx, type, next }) => {
  const sent = (ctx as { req?: { headers?: Record<string, unknown> } }).req?.headers?.["x-idempotency-key"];
  const given = typeof sent === "string" && sent.trim() ? sent.trim().slice(0, 48) : null;
  const callId = `route-${given ?? randomUUID()}`;
  const [{ withToolCall }, store, { getBusinessByUserId }] = await Promise.all([import("./toolCallScope"), import("../entities/store"), import("../db")]);
  const userId = (ctx as { user?: { id: number } | null }).user?.id;
  const biz = type === "mutation" && given && userId != null ? await getBusinessByUserId(userId) : null;
  if (biz) {
    // THE SAME REQUEST AGAIN (its own key): answered as the first run answered, a success, and nothing runs or is written.
    const again = await store.earlierCall(biz.id, store.changeKeyFor(callId));
    if (again?.result && "data" in again.result) return { ok: true as const, data: superjson.deserialize(again.result.data as never), marker: undefined as never } as never;
    if (again) throw new TRPCError({ code: "CONFLICT", message: again.words });
  }
  return withToolCall(callId, async () => {
    const res = await next();
    // Its answer kept with its change, so the same request again gets it back (entities/store.ts rememberCallResult).
    if (biz && res.ok) await store.rememberCallResult(biz.id, store.changeKeyFor(callId), { data: superjson.serialize(res.data) });
    return res;
  });
});

export const protectedProcedure = t.procedure.use(requireUser).use(oneRequestOnce);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== 'admin') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
