/**
 * NOTHING ON AN AD CHANGED UNSEEN (the desk, 10-13, under the owner's rule 1: what he approves is exactly what goes).
 * Said on the plan before his yes: a line the crew's copy was shortened on, with what it wrote beside it; and which
 * of the plan's lines Google takes, when it holds more than one ad can carry. Both from the server's own functions,
 * so the screen says what the launch does.
 */
import { shortenedLines } from "../../../server/adCopy";
import { googleAssetsGoing } from "../../../server/googleAssetsGoing";
import { fieldLabel } from "@/components/adFields";

/** The lines of one ad shortened to fit, each with the original. Nothing when none was. */
export function ShortenedNote({ creative }: { creative: unknown }) {
  const lines = shortenedLines(creative);
  if (!lines.length) return null;
  const surface = String((creative as { platform?: unknown })?.platform ?? "");
  return (
    <div className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
      {lines.map((l) => (
        <p key={l.field} className="break-words">
          <span className="font-medium">{fieldLabel(surface, l.field)} {l.to ? `shortened to fit ${l.max} characters` : `left off: it could not fit ${l.max} characters whole`}.</span>{" "}
          <span className="text-muted-foreground">The crew wrote: "{l.from}"</span>
        </p>
      ))}
    </div>
  );
}

/** Which headlines and descriptions go on Google and which do not. Nothing when every line goes. */
export function GoogleLinesGoing({ creatives }: { creatives: unknown }) {
  const g = googleAssetsGoing(creatives);
  const parts = [
    { name: "headlines", ...g.headlines },
    { name: "descriptions", ...g.descriptions },
  ].filter((p) => p.left.length);
  if (!parts.length) return null;
  return (
    <div className="mt-3 rounded-md border border-border bg-secondary/30 px-2.5 py-2 text-[11px]">
      {parts.map((p) => (
        <div key={p.name} className="mb-1.5 last:mb-0">
          <p className="font-medium">Google takes {p.most} {p.name} per ad. These {p.go.length} go:</p>
          <ul className="ml-4 list-disc break-words">{p.go.map((t) => <li key={t}>{t}</li>)}</ul>
          <p className="mt-1 font-medium">These {p.left.length} do not:</p>
          <ul className="ml-4 list-disc break-words text-muted-foreground">{p.left.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}
