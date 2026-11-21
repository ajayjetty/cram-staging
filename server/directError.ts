/**
 * THE DIRECT ERROR (the owner, 10-05: "If a Claude call or tool execution fails, surface the direct
 * error"). The only text written in place of Claude's reply, and only when the model call itself
 * failed: what failed and the error message in full, and nothing of ours beside it (audit category
 * C, 10-06: no canned prose). Pure.
 */

/** How every reply written in place of Claude's begins. */
export const STOPPED_WITH_ERROR = "This stopped with an error.";

export function directError(what: string, why: string): string {
  const w = what.trim();
  return `${STOPPED_WITH_ERROR} ${w.charAt(0).toUpperCase()}${w.slice(1)} failed.\nThe error: ${providerWords(why.trim()) || "no message came with it"}`;
}

/**
 * WHAT THE CUSTOMER SEES WHEN THE AI CALL FAILS ON OUR SIDE (the owner's explicit order, 10-07, an
 * exception to the no-canned-text rule: credit, overload, auth or an outage is ours, not his). The
 * provider's error is never shown to him; it stays in the team log and the outage alert.
 */
export const OUR_SIDE = "There's an issue on our side that we're working on right now. We'll be back shortly.";

/**
 * The heads a failed AI call's reply begins with: directError("the AI call", ...), and the call that writes
 * the answer after the tools ran, directError("the AI call that writes the answer", ...). The second was not
 * here (Bug 437; the realtor, 10-08, trace #3313): his turn filed his title report, the answer call failed for
 * want of credit, and he read the provider's own "Your credit balance is too low ... Plans & Billing".
 */
const AI_CALL_HEADS = [`${STOPPED_WITH_ERROR} The AI call failed.`, `${STOPPED_WITH_ERROR} The AI call that writes the answer failed.`];

/**
 * The reply as the customer reads it: a failed AI call's error paragraph becomes OUR_SIDE; what
 * landed before it stopped, and any change held for his yes, stay as written below it. Any other
 * text is returned as it came. Format only: our own head is compared, nothing of his. Pure.
 */
export function forCustomer(text: string): string {
  if (!AI_CALL_HEADS.some((h) => text.startsWith(h))) return text;
  const cut = text.indexOf("\n\n");
  return cut < 0 ? OUR_SIDE : `${OUR_SIDE}${text.slice(cut)}`;
}

/**
 * Is this stored reply our own line in place of an answer: the line the customer reads (OUR_SIDE), or the
 * direct error of a failed AI call as it was stored before that line existed. With it, what was said to have
 * landed before the turn stopped (the text under the first paragraph), or "". Null for any real answer.
 * Format only: our own heads are compared. Pure.
 */
export function insteadOfAnAnswer(text: string): { landed: string } | null {
  const t = text.trimStart();
  if (!t.startsWith(OUR_SIDE) && !AI_CALL_HEADS.some((h) => t.startsWith(h))) return null;
  const cut = t.indexOf("\n\n");
  return { landed: cut < 0 ? "" : t.slice(cut + 2).trim() };
}

/** Our own wrapper in front of a provider's error, which says nothing the line above does not. */
const OUR_PREFIX = "LLM invoke failed:";

/**
 * THE PROVIDER'S OWN WORDS, NOT ITS JSON (the realtor's hour, 10-07: "LLM invoke failed: 400
 * {"type":"error",...}" reached his chat). When the error text carries the provider's JSON body,
 * its own message field is said in its place, with the status code kept; any text of ours in
 * front of it is kept too, except the bare "LLM invoke failed:" wrapper. Text with no JSON body,
 * or a body with no message, is returned as it came. Format parsing only (parse-only): JSON.parse
 * of the body, and the digits of the status in front of it. Pure.
 */
export function providerWords(why: string): string {
  const at = why.indexOf("{");
  if (at < 0) return why;
  let body: unknown;
  try { body = JSON.parse(why.slice(at)); } catch { return why; }
  const msg = messageOf(body);
  if (!msg) return why;
  let lead = why.slice(0, at).trim();
  const status = lead.match(/(?:^|\s)(\d{3})$/)?.[1]; // parse-only: the status code just before the body
  if (status) lead = lead.slice(0, -status.length).trim();
  if (lead === OUR_PREFIX || lead === OUR_PREFIX.slice(0, -1)) lead = "";
  return `${lead ? `${lead} ` : ""}${msg}${status ? ` (status ${status})` : ""}`;
}

/** The message field of a provider's error body: {error: {message}} or {message}. parse-only. */
function messageOf(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const b = body as { message?: unknown; error?: unknown };
  if (b.error && typeof b.error === "object") {
    const m = (b.error as { message?: unknown }).message;
    if (typeof m === "string" && m.trim()) return m.trim();
  }
  return typeof b.message === "string" ? b.message.trim() : "";
}

/**
 * How a turn cut by its OWN time begins (the realtor's three reports, 10-06): our turn's time ran out,
 * the AI call did not fail, so it is never said as an error nor reported as an outage (chatRouter.ts
 * outOfTimeReply).
 */
export const OUT_OF_TURN_TIME = "Out of time for this turn";
