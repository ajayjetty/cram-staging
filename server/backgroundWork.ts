/**
 * Which capability runs as a job, and what the owner is told meanwhile.
 *
 * A capability that finishes in a second answers in the turn. One that composes a document does not: the owner asks, gets
 * an immediate "on it", keeps talking, and the finished result arrives back in the same chat thread as its own message
 * when it is done (routers.ts, server/jobs.ts). The capability declares that it is slow (`slow`) and what it would only
 * have said (`askFirst`); its step line says what is happening (server/capabilities/define.ts), so no list of names and
 * no trade's words live here.
 */
import { resultText } from "./sendResult";
import { slowOf, type Capability, type CapabilityCtx } from "./capabilities/define";

/**
 * IN THE TURN, OR AS A JOB (Flow 1 bridge, 10-05). A slow capability is asked first what it would only have said (which
 * deal, which form, nothing to build from). Text is its result in this turn and no job is started, so Claude asks the
 * owner or calls again with what it needs; a question asked inside a job reached a writer with no tools, and no letter
 * was drafted. `background` is whether the work goes to a job. No words are read.
 */
export async function startOrAsk(cap: Capability, ctx: CapabilityCtx, input: Record<string, unknown>): Promise<{ ask: string } | { background: boolean }> {
  if (!slowOf(cap, input)) return { background: false };
  const ask = cap.askFirst ? await cap.askFirst(ctx, input) : null;
  return ask ? { ask } : { background: true };
}

/** What the acknowledgment says is happening: its step line, said mid-sentence ("drafting the letter"). Never a tool's name. */
export function backgroundLabel(cap: Capability): string {
  return `${cap.label.charAt(0).toLowerCase()}${cap.label.slice(1)}`;
}

/**
 * The tool's result in the turn (2.7 G0, DECISIONS 1ar): what was started, printed by code, then its typed facts as data: it runs behind the
 * conversation, its result arrives in this chat as a message of its own, with the document's card when it has one, and a send asked with it
 * is kept on its job and held when the document is made. No sentence tells Claude what to say or which tool not to call.
 */
export function backgroundAck(label: string, opts: { cardWithLinks?: boolean; /** A send asked with it is kept on its job (0217). */ sendKept?: boolean } = {}): string {
  return resultText(`Started: ${label}. Its result comes in this chat when it is done.`,
    { started: true, finished: false, resultArrives: "as_its_own_message", ...(opts.cardWithLinks ? { cardWithOpenAndDownload: true } : {}), ...(opts.sendKept ? { sendKept: "held_when_the_document_is_made" } : {}) });
}
