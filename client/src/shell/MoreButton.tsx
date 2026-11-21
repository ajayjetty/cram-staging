/**
 * The "14 more" tap under a list that stops (the owner's bug 5, 10-14): the figure, and one
 * tap shows the rest. Nothing shows when none are left out.
 */
import { moreLabel } from "@shared/moreLine";

export function MoreButton({ n, onClick, busy, className = "" }: { n: number; onClick: () => void; busy?: boolean; className?: string }) {
  if (!(n > 0)) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`mt-2 self-start rounded-lg px-3 py-1.5 text-[12.5px] opacity-70 transition hover:bg-[var(--shell-hover)] hover:opacity-100 disabled:opacity-40 ${className}`}
    >
      {busy ? "Showing them…" : moreLabel(n)}
    </button>
  );
}
