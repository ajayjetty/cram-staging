/**
 * WHERE EVERY VALUE CAME FROM.
 *
 * The point is not to look careful. It is that a mistake has to be SURVIVABLE: the owner
 * should already know which number to doubt before anything leaves, so when we are wrong
 * they catch it rather than hear about it from a client.
 *
 * ## Four states, no percentages
 *
 * The request was confidence scores, and a percentage is the wrong shape. Nobody behaves
 * differently at 87 than at 72, so the number becomes wallpaper, and then the one value
 * that really is a guess wears the same badge as everything else.
 *
 *   said     the owner said it, and when. No colour.
 *   record   read from their own records. No colour.
 *   guessed  we worked it out from something adjacent. THE ONLY THING THAT IS COLOURED.
 *   blank    nobody has said. Muted, and it stays blank.
 *
 * If everything is flagged, nothing is. Exactly one state gets colour.
 *
 * ## A blank stays a blank
 *
 * Never filled with something plausible. This is the lesson from the letter that went out
 * stating a base rate of "dollar Seventy Five": a record that LOOKS full is unrecoverable
 * because nobody goes looking, while a visible gap asks to be filled.
 */
export type Source = "said" | "record" | "guessed" | "blank";

export type ValueRow = {
  label: string;
  /** What it says. Empty for a blank. */
  value?: string;
  source: Source;
  /** Where it came from, in the owner's terms: `you said "a dollar eighty five", 19 Sept`. */
  from: string;
};

export function ValueList({ rows }: { rows: ValueRow[] }) {
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <Row key={r.label} row={r} />
      ))}
    </div>
  );
}

function Row({ row }: { row: ValueRow }) {
  const guessed = row.source === "guessed";
  const blank = row.source === "blank";

  return (
    <div
      className={`flex items-baseline justify-between gap-3 ${
        guessed ? "rounded-lg px-2.5 py-2" : ""
      }`}
      style={guessed ? { background: "var(--tint-orange)" } : undefined}
    >
      <span
        className="shrink-0 text-[13px]"
        style={{ color: guessed ? "var(--tint-orange-fg)" : undefined, opacity: guessed ? 1 : 0.6 }}
      >
        {row.label}
      </span>
      <span className="min-w-0 text-right">
        <span
          className="text-[13px]"
          style={{
            color: guessed ? "var(--tint-orange-fg)" : undefined,
            opacity: blank ? 0.45 : 1,
          }}
        >
          {blank ? "Blank" : row.value}
        </span>
        <span
          className="mt-0.5 block text-[12px] leading-snug"
          style={{ color: guessed ? "var(--tint-orange-fg)" : undefined, opacity: guessed ? 0.85 : 0.5 }}
        >
          {row.from}
        </span>
      </span>
    </div>
  );
}

/**
 * The look before it leaves.
 *
 * NOT a standing disclaimer. Standing disclaimers stop being read inside a week, and then
 * the day one of them mattered it was invisible like all the others.
 *
 * TWO things, drawn from what is actually uncertain on this specific thing. Never three:
 * three is a list, and a list gets skipped. The order they are chosen in: a guessed value
 * first (especially a name or an address), then blanks, then a figure read from speech
 * rather than digits, then a number that is unusual against the owner's own book.
 *
 * And the buttons are the recommendation. "Read it first" comes BEFORE "Send", because the
 * first button is what we think they should press. It is never worded "Send anyway",
 * which frames reading as an obstacle.
 */
export function BeforeItGoes({
  what, to, worthALook, onRead, onSend, onNotYet,
}: {
  what: string;
  to?: string;
  worthALook: string[];
  onRead?: () => void;
  onSend?: () => void;
  onNotYet?: () => void;
}) {
  // Every one: a warning before a send is never left off (the owner's rule 1, 10-13).
  const looks = worthALook;

  return (
    <div className="rounded-xl border-2 p-3.5" style={{ borderColor: "var(--shell-send)" }}>
      <div className="text-[12px] opacity-75">Before this goes{to ? ` to ${to}` : ""}</div>
      <div className="mt-1.5 text-[13px]">{what}</div>

      {looks.length > 0 && (
        <div className="mt-3 border-t border-[var(--shell-line)] pt-3">
          <div className="text-[12px] opacity-75">
            {looks.length === 1 ? "One thing worth a look" : `${looks.length} things worth a look`}
          </div>
          <div className="mt-2 flex flex-col gap-2">
            {looks.map((line) => (
              <div key={line} className="flex gap-2">
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full" style={{ background: "var(--tint-orange-fg)" }} />
                <span className="text-[13px] leading-relaxed">{line}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-3.5 flex flex-wrap gap-2">
        <button onClick={onRead} className="rounded-full border border-[var(--shell-line-strong)] px-3.5 py-1.5 text-[13px]">
          Read it first
        </button>
        <button onClick={onSend} className="rounded-full border border-[var(--shell-line-strong)] px-3.5 py-1.5 text-[13px]">
          Send
        </button>
        <button onClick={onNotYet} className="rounded-full border border-[var(--shell-line)] px-3.5 py-1.5 text-[13px] opacity-75">
          Not yet
        </button>
      </div>
    </div>
  );
}
