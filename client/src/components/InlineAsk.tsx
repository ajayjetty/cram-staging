import { useState } from "react";
import { chipsForAsk } from "@/lib/clarifyChips";
import DetailsPicker from "@/components/DetailsPicker";

/**
 * The crew's question, answered INSIDE the reply that asked it.
 *
 * It used to be a popup pinned above the composer. Three things were wrong with that, and
 * they compounded:
 *
 *   1. **The question and its answer were in different places.** You read "what time does it
 *      start?" in a card halfway up the feed and answered it in a bar at the bottom of the
 *      screen. On a long reply the two were never visible at once.
 *   2. **It read as an interrogation.** A modal bar demanding input is a form. A couple of
 *      chips sitting under the sentence that asked is a conversation.
 *   3. **It could go stale.** The bar showed the LAST question asked, regardless of which
 *      card you were looking at.
 *
 * So the question travels with the card. Only the newest card is live, older ones show what
 * was asked and answered without offering buttons that would rewind the conversation.
 */
export type InlineClarify = {
  question: string;
  options?: string[];
  detailsAsk?: { missing: string[]; subject: string; suggestedDate?: string | null };
};

export default function InlineAsk({
  ask, busy, live, onAnswer,
}: {
  ask: InlineClarify;
  busy: boolean;
  /** False on any card but the newest, the answer belongs to the question at the end. */
  live: boolean;
  /** `asChoice` tags it as an answer to us, so the transcript reads "you chose …". */
  onAnswer: (text: string, asChoice: boolean) => void;
}) {
  const [typed, setTyped] = useState("");
  // The picker owns the fields it renders, a chip answering the same thing is a second
  // control that disagrees with the first. See client/src/lib/clarifyChips.ts.
  const options = chipsForAsk(ask.options, !!ask.detailsAsk);
  const disabled = busy || !live;

  return (
    <div className={`mt-3 pt-3 border-t border-border/60 ${live ? "" : "opacity-45 pointer-events-none"}`}>
      {/* The picker composes the sentence the owner would have written and sends it as an
          ordinary message, so the server sees exactly what typing would have produced -
          but a price cannot land in the time field and a weekday cannot contradict its date. */}
      {ask.detailsAsk && (
        <DetailsPicker
          ask={ask.detailsAsk}
          busy={disabled}
          onSubmit={(sentence) => onAnswer(sentence, false)}
        />
      )}

      {options.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {options.map((opt, i) => (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => onAnswer(opt, true)}
              className="text-xs rounded-full border border-border bg-background px-3 py-1.5 font-medium hover:border-primary/60 hover:bg-primary/10 hover:text-primary transition-colors disabled:opacity-50"
            >
              {opt}
            </button>
          ))}
        </div>
      )}

      {/* Answering in your own words never stops being available, the chips are a
          shortcut, not a cage. Hidden once the picker is up, which already collects
          everything this question needs. */}
      {!ask.detailsAsk && (
        <form
          className="flex items-center gap-2 mt-2"
          onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { onAnswer(typed.trim(), true); setTyped(""); } }}
        >
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={disabled}
            placeholder="…or answer in your own words"
            className="flex-1 min-w-0 text-xs rounded-full border border-border bg-background px-3 py-1.5 outline-none focus:border-primary/60 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={disabled || !typed.trim()}
            className="text-xs rounded-full border border-border bg-background px-3 py-1.5 font-medium hover:border-primary/60 hover:text-primary transition-colors disabled:opacity-40"
          >
            Send
          </button>
        </form>
      )}
    </div>
  );
}
