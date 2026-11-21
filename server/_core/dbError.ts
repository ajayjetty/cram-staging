import { DrizzleQueryError } from "drizzle-orm";

/**
 * WHAT A FAILED WRITE WAS (Bug 194).
 *
 * Seven places meant to answer "you already have a contact with that number" and looked for
 * Postgres's "unique index refused it" code (23505) on the error itself. The database layer
 * wraps the driver's error ("Failed query: insert into customers ..."), so the code is on the
 * wrapper's `cause`: none of the seven ever saw it, and the raw failed query was shown to the
 * owner. One reader, for all of them: the error's own code, and its causes'.
 */
export function isDuplicateRow(e: unknown): boolean {
  let x = e as { code?: unknown; cause?: unknown } | null | undefined;
  for (let depth = 0; depth < 5 && x && typeof x === "object"; depth++) {
    if (x.code === "23505") return true;
    x = x.cause as typeof x;
  }
  return false;
}

/** The driver's own codes for a connection that failed (postgres.js, errors.js): a plain Error whose message holds the host and port. */
const DRIVER_CONNECTION_CODES = new Set(["CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "CONNECT_TIMEOUT"]);

/**
 * Whether a message is the database layer's own wrapper text: the fixed words it opens every
 * failed statement with (drizzle-orm, errors.js). For an error of ours that was raised with the
 * layer's message copied in and nothing kept under it: the text is all there is to read.
 */
export const isDatabaseText = (message: string): boolean => message.trimStart().startsWith("Failed query:");

/**
 * WHETHER AN ERROR IS THE DATABASE'S OWN (Bug 326): the layer's wrapper ("Failed query: insert
 * into ... params: ..."), the driver's error, or either kept under another error. Its message
 * holds the statement and its values, which can be what a customer wrote, and it reached the
 * screen as the reason a turn "did not go through". Read from the error itself and its causes:
 * the layer's own class (it sets no name), the driver's class by its name, the driver's codes for
 * a connection that failed, and the wrapper's fixed opening words. Only errors are read.
 */
export function isDatabaseFailure(e: unknown): boolean {
  let x = e as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown } | null | undefined;
  for (let depth = 0; depth < 5 && x && typeof x === "object"; depth++) {
    if (x instanceof DrizzleQueryError || x.name === "PostgresError") return true;
    if (typeof x.code === "string" && DRIVER_CONNECTION_CODES.has(x.code)) return true;
    if (typeof x.message === "string" && isDatabaseText(x.message)) return true;
    x = x.cause as typeof x;
  }
  return false;
}

/**
 * THE LINE FOR THE SERVER'S LOG when the database's words were kept off the screen: which
 * request, whose, why the driver said it failed (its code and its own message), and the start of
 * the statement. NOT the statement's values: they can be what a customer wrote, and a log is read
 * by more people than the screen was. Pure.
 */
export function databaseFailureLog(path: string | undefined, type: string, userId: unknown, error: { message?: string; cause?: unknown }): string {
  let why = "";
  let statement = "";
  let x = error as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown; query?: unknown } | null | undefined;
  for (let depth = 0; depth < 6 && x && typeof x === "object"; depth++) {
    if (!statement && typeof x.query === "string") statement = x.query;
    // The innermost error that is not the wrapper is the driver's reason.
    if (typeof x.message === "string" && !isDatabaseText(x.message)) why = `${typeof x.code === "string" ? `${x.code}: ` : ""}${x.message}`;
    x = x.cause as typeof x;
  }
  // An error raised with the wrapper's message copied in: the statement is the text before its values.
  if (!statement && typeof error.message === "string" && isDatabaseText(error.message)) statement = error.message.split("\nparams:")[0];
  // parse-only: whitespace and character cleanup for display
  const one = (t: string, max: number) => t.replace(/\s+/g, " ").trim().slice(0, max);
  return `[db] ${type} ${path ?? "an unnamed procedure"} failed for user ${userId ?? "none"}: ${one(why, 300) || "no reason given by the driver"}; statement: ${one(statement, 300) || "not known"}`;
}

/** What he reads when a save failed on the database: plainly, and what to do. Not "nothing was saved": a step before it may have been. The detail is in the server's log. */
export const NOT_SAVED = "Something went wrong on our side while saving that. Try again in a moment.";
/** The same for a read. */
export const NOT_LOADED = "Something went wrong on our side, so that could not be loaded. Try again in a moment.";

/**
 * A FAULT'S OWN TEXT IS NOT FOR THE BROWSER EITHER (the desk, 10-10, from the test lane's look at a route that
 * failed). The database's words were already kept off a route's answer (above). What still went out as written was
 * the text of a fault in our own code or under it: "Cannot read properties of undefined (reading 'map')",
 * "Unexpected token < in JSON at position 0", "connect ECONNREFUSED 10.0.0.5:5432", and our own marker for a
 * database that is not there. None is a sentence of ours for him; each speaks of how the app is built.
 *
 * Told by what the error IS, never by reading its words: the language's own fault classes, a system error by the
 * fields the runtime puts on one, and our one fixed marker by equality. An error of ours raised with a sentence
 * for him (a plain Error, one of our own classes, a refusal) is none of these and is sent as written, as before.
 */
export const DATABASE_NOT_AVAILABLE = "Database not available";

export function isFaultNotOurs(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  if (e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError || e instanceof SyntaxError || e instanceof EvalError || e instanceof URIError) return true;
  if (typeof AggregateError !== "undefined" && e instanceof AggregateError) return true;
  const x = e as { syscall?: unknown; errno?: unknown; code?: unknown; message?: unknown };
  // A system error as the runtime raises it (a refused or lost connection, a missing file): it names hosts, ports and paths.
  if (typeof x.syscall === "string" || (typeof x.errno === "number" && typeof x.code === "string")) return true;
  return x.message === DATABASE_NOT_AVAILABLE;
}

/**
 * THE LINE FOR THE SERVER'S LOG when a fault's text was kept off a route's answer: which request, whose, what kind
 * of fault and its own message, and where in our code it was raised (the trace, for us; it never leaves the server).
 */
export function faultLog(path: string | undefined, type: string, userId: unknown, e: unknown): string {
  const x = e as { name?: unknown; message?: unknown; stack?: unknown; code?: unknown } | null;
  const kind = [typeof x?.name === "string" ? x.name : "Error", typeof x?.code === "string" ? x.code : ""].filter(Boolean).join(" ");
  const trace = typeof x?.stack === "string" ? x.stack.split("\n").slice(1, 6).map((l) => l.trim()).join(" | ") : "";
  // parse-only: error message cleanup for the log
  return `[route] ${type} ${path ?? "an unnamed procedure"} failed for user ${userId ?? "none"}: ${kind}: ${String(x?.message ?? "").replace(/\s+/g, " ").slice(0, 300)}${trace ? `; ${trace}` : ""}`;
}

