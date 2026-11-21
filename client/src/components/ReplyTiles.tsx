// The proof numbers under the verdict.
//
// Server-built (see server/replyTiles.ts) from the competitor table the turn already
// measured, the client never derives a figure, so a tile cannot disagree with the table
// behind it. Renders nothing when the turn measured nothing, which is most turns.

export type ReplyTile = {
  value: string;
  label: string;
  sub?: string;
  tone?: "good" | "gap" | "plain";
};

export default function ReplyTiles({ tiles }: { tiles?: ReplyTile[] | null }) {
  if (!Array.isArray(tiles) || !tiles.length) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {tiles.map((t, i) => (
        <div
          key={i}
          className="flex-1 basis-32 min-w-0 rounded-lg border border-border bg-muted/40 px-3 py-2"
        >
          <div
            className={`text-[17px] font-bold leading-tight tabular-nums ${
              t.tone === "good" ? "text-emerald-400" : t.tone === "gap" ? "text-amber-400" : "text-foreground"
            }`}
          >
            {t.value}
          </div>
          <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {t.label}
            {t.sub && <><br />{t.sub}</>}
          </div>
        </div>
      ))}
    </div>
  );
}
