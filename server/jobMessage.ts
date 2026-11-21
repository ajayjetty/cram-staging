/**
 * A BACKGROUND JOB'S RESULT OR FAILURE, WRITTEN BY CLAUDE FROM THE FACTS (the owner, 10-05, in the bug
 * lane's chat: "A background job's result or failure is written by Claude from the facts, one model
 * call each, in the background"). Work he asked for (a survey, a page, a long read) finishes after his
 * turn; what it did, or why it stopped, reached his chat as the tool's own text, or a fixed sentence of
 * ours. Now one model call writes the message from those facts, and code only stores it with the work's
 * cards. Under the test runner a stand-in passes the facts through, so no test reaches a model.
 */
import { invokeLLM } from "./_core/llm";

export type JobFacts = { asked: string; done: boolean; facts: string };
type Writer = (f: JobFacts) => Promise<string>;

/**
 * ONLY WHAT RAN (the realtor's survey, 10-05): a failed survey's message said "I've exported it again
 * with the proper column headings", which nothing did; the facts held the tool's own advice and the
 * prompt asked for "what he can do". Now the message says what the work did, or its error as given.
 */
const SYSTEM = `You are writing ONE short message in the owner's chat about work he asked for, which just finished (or could not finish). Say only what the work did for him, never how it was done, or that it stopped and its error exactly as the facts give it. Never say that you or anyone did, will do or redid anything the facts do not say was done; never offer a fix of your own. Never add a figure, a name or a step that is not in the facts. Plain words, first person, under 70 words; when the facts list several items with figures (one line each), give one short line for each instead, keeping its figures; when the facts ask for a small table, write it as a Markdown table with only the columns they name, and that table may go over the word count. No headings. If the facts carry a list of results, a card with them is shown under your message: do not repeat the list.`;

const claudeWrites: Writer = async (f) => {
  const resp = await invokeLLM({ factsOnly: true,
    purpose: "job_message",
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: `What he asked for: ${f.asked}\n${f.done ? "It ran. What the tool returned, word for word (advice in it is the tool's, not something done):" : "It could not finish."}\n${f.facts}` },
    ],
  } as never);
  const choice = (resp as { choices?: Array<{ message?: { content?: unknown }; finish_reason?: string | null }> }).choices?.[0];
  const text = String(choice?.message?.content ?? "").trim();
  if (!text) throw new Error(`the AI returned no text (stop reason: ${choice?.finish_reason ?? "none"})`);
  return text;
};

let writer: Writer = process.env.VITEST ? async (f) => f.facts : claudeWrites;

/** The message for his chat, in Claude's words. When it cannot be written, the direct error is thrown (the owner, 10-05). */
export async function writeJobMessage(f: JobFacts): Promise<string> {
  const text = (await writer(f)).trim();
  if (!text) throw new Error("the AI returned no text");
  return text;
}
