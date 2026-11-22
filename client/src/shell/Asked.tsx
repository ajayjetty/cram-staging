/**
 * Asked for. What this account asked the product to do that it could not, yet.
 *
 * The owner's rule: when we cannot do something, say so plainly, log it, and let
 * customers vote on what gets built. This is the vote. Two lists:
 *   - On our list: what our team chose to publish (planned or built), in our own title and
 *     one line, one vote per account (New feature 8). Never another account's words or name.
 *   - You asked for: the account's OWN asks, in the words they were asked in, with how many
 *     times, how many other businesses asked the same, and one vote each.
 * Other accounts' asks are never listed. The count beside an ask says people want it, not
 * that it is being built.
 *
 * The rail shows this place only once there is something in it.
 */
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { NotRead } from "./NotRead";

const when = (at: unknown): string => {
  const d = at ? new Date(at as string) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
};
const STATUS: Record<string, string> = { planned: "On the list", built: "Built" };

export function Asked() {
  const utils = trpc.useUtils();
  const list = trpc.asked.list.useQuery();
  const shared = trpc.asked.shared.useQuery();
  const vote = trpc.asked.vote.useMutation({
    onSuccess: () => { toast.success("Counted"); utils.asked.list.invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const voteShared = trpc.asked.voteShared.useMutation({
    onSuccess: () => { toast.success("Counted"); utils.asked.shared.invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const rows = list.data ?? [];
  const ours = shared.data ?? [];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-8 py-8">
        <h1 className="text-[20px] font-medium tracking-tight">Asked for</h1>
        <p className="mt-1.5 text-[13px] opacity-75">
          Things you asked for that it could not do yet. A vote moves one up the list of what gets built.
        </p>

        {ours.length > 0 && (
          <>
            <h2 className="mt-8 text-[12px] font-medium uppercase tracking-wide opacity-75">On our list</h2>
            <div className="mt-2 flex flex-col">
              {ours.map((item, i) => (
                <div key={item.id} className={`flex items-start gap-4 py-4 ${i ? "border-t border-[var(--shell-line)]" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px]">{item.title}</div>
                    <div className="mt-1 text-[12px] opacity-75">
                      {[item.description || null, STATUS[item.status] ?? null,
                        item.votes ? `${item.votes} ${item.votes === 1 ? "business" : "businesses"} voted` : null].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <button
                    disabled={voteShared.isPending || item.voted || item.status === "built"}
                    onClick={() => voteShared.mutate({ id: item.id })}
                    className="shrink-0 rounded-lg border border-[var(--shell-line-strong)] px-3 py-1.5 text-[12px] transition hover:bg-[var(--shell-hover)] disabled:opacity-40"
                  >
                    {item.status === "built" ? "Built" : item.voted ? "Voted" : "Vote"}
                  </button>
                </div>
              ))}
            </div>
            <h2 className="mt-8 text-[12px] font-medium uppercase tracking-wide opacity-75">You asked for</h2>
          </>
        )}

        {list.isLoading ? (
          <div className="py-12 text-[13px] opacity-75">Reading…</div>
        ) : list.isError ? (
          <NotRead what="What you asked for" />
        ) : !rows.length ? (
          <div className="mt-6 rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-6">
            <p className="text-[13px]">Nothing yet.</p>
            <p className="mt-1 text-[12px] leading-relaxed opacity-75">
              When you ask for something it cannot do, it says so and the ask lands here.
            </p>
          </div>
        ) : (
          <div className="mt-6 flex flex-col">
            {rows.map((g, i) => (
              <div key={g.id} className={`flex items-start gap-4 py-4 ${i ? "border-t border-[var(--shell-line)]" : ""}`}>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px]">{g.asked}</div>
                  <div className="mt-1 text-[12px] opacity-75">
                    {[
                      `asked ${g.timesAsked === 1 ? "once" : `${g.timesAsked} times`}`,
                      when(g.createdAt) ? `first on ${when(g.createdAt)}` : null,
                      g.others ? `${g.others} other ${g.others === 1 ? "business" : "businesses"} asked for this too` : null,
                      STATUS[g.status] ?? null,
                    ].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <button
                  disabled={vote.isPending || g.votes > 0 || g.status === "built"}
                  onClick={() => vote.mutate({ id: g.id })}
                  className="shrink-0 rounded-lg border border-[var(--shell-line-strong)] px-3 py-1.5 text-[12px] transition hover:bg-[var(--shell-hover)] disabled:opacity-40"
                >
                  {g.status === "built" ? "Built" : g.votes ? "Voted" : "Vote"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
