/**
 * WHAT HE TOLD IT, ON THE WEB (the owner's knowledge feed, 10-22). Two parts:
 *   - KnowledgeFeedSection, on the Knowledge screen: every entry newest first with its date, what it says, its use (private,
 *     internal, approved for public use: his tap is his yes), what it is marked as and what it is on; his words corrected, and his
 *     delete, for good. The privacy promise, word for word, above it.
 *   - AddedToday, on the right panel: "Added to your knowledge today", one line each.
 * Plain words only: no ids, no field names (rule 9). The phone's screens call the same procedures (server/routers/knowledge.ts).
 */
import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { ADDED_TODAY, BACKUPS_LINE, KNOWLEDGE_USAGE_WORDS, PRIVACY_PROMISE } from "@shared/knowledge";
import { NotRead } from "./NotRead";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";

type Usage = keyof typeof KNOWLEDGE_USAGE_WORDS;

/** A day as YYYY-MM-DD, `back` days before `from` (both the browser's own day). Pure. */
function dayBefore(from: string, back: number): string {
  const [y, m, d] = from.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - back));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

/** Today in the browser's own zone, YYYY-MM-DD. */
function browserToday(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

/** Each step back shows this many more days: a page, never a cut (every earlier entry is one press away). */
const PAGE_DAYS = 30;

export function KnowledgeFeedSection() {
  const utils = trpc.useUtils();
  const [pages, setPages] = useState(1);
  const today = browserToday();
  const from = dayBefore(today, PAGE_DAYS * pages - 1);
  const list = trpc.knowledge.list.useQuery({ from, to: today });
  const refresh = () => { void utils.knowledge.list.invalidate(); void utils.knowledge.today.invalidate(); };
  const entries = list.data?.entries ?? [];

  return (
    <section className="mt-7">
      <h2 className="mb-1 text-[13px] font-medium opacity-75">What you told me{entries.length ? ` · ${entries.length}` : ""}</h2>
      <p className="mb-3 text-[12.5px] leading-relaxed opacity-75">{PRIVACY_PROMISE} {BACKUPS_LINE}</p>
      {list.isLoading ? (
        <div className="py-6 text-[13px] opacity-75">Reading…</div>
      ) : list.isError && !entries.length ? (
        <NotRead what="What you told me" />
      ) : !entries.length ? (
        <div className="rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-6">
          <p className="text-[13px]">Nothing kept in the last {PAGE_DAYS * pages} days.</p>
          <p className="mt-1 text-[12px] leading-relaxed opacity-75">Say "add this to my knowledge" in the chat, tell it what happened, or send a photo.</p>
        </div>
      ) : (
        <div className="flex flex-col">
          {entries.map((e, i) => <EntryRow key={e.id} e={e} first={i === 0} onChanged={refresh} />)}
        </div>
      )}
      <button onClick={() => setPages((p) => p + 1)} className="mt-3 text-[12.5px] underline-offset-2 opacity-70 transition hover:underline hover:opacity-100">
        Show the {PAGE_DAYS} days before
      </button>
    </section>
  );
}

type Entry = inferRouterOutputs<AppRouter>["knowledge"]["list"]["entries"][number];

function EntryRow({ e, first, onChanged }: { e: Entry; first: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [words, setWords] = useState(e.words ?? "");
  const [confirming, setConfirming] = useState(false);
  const [anyway, setAnyway] = useState(false);
  const setUsage = trpc.knowledge.setUsage.useMutation({ onSuccess: () => { onChanged(); toast.success("Saved"); }, onError: (x) => toast.error(x.message) });
  const edit = trpc.knowledge.edit.useMutation({ onSuccess: () => { setEditing(false); onChanged(); toast.success("Saved; the earlier version is kept"); }, onError: (x) => toast.error(x.message) });
  const remove = trpc.knowledge.remove.useMutation({
    onSuccess: (r) => {
      setConfirming(false);
      onChanged();
      const out = r.alreadyOut.length ? ` Already out before you deleted it: ${r.alreadyOut.map((s) => `${s.what} on ${s.when}`).join("; ")}.` : "";
      toast.success(`Deleted for good.${r.draftsErased ? ` ${r.draftsErased === 1 ? "The draft" : `${r.draftsErased} drafts`} that used it ${r.draftsErased === 1 ? "was" : "were"} erased too.` : ""}${out}`);
    },
    onError: (x) => toast.error(x.message),
  });
  const line = first ? "" : "border-t border-[var(--shell-line)]";
  if (e.deleted) return <div className={`py-2.5 text-[12.5px] opacity-75 ${line}`}>{e.day}: {e.deleted}</div>;
  return (
    <div className={`flex items-start gap-3 py-3 ${line}`}>
      {e.photoUrl ? <img src={e.photoUrl} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" /> : null}
      <div className="min-w-0 flex-1">
        <div className="text-[12px] opacity-75">{e.day}{e.kind ? `, ${e.kind}` : ""}{e.came === "voice" ? ", said aloud" : ""}</div>
        {editing ? (
          <div className="mt-1 flex flex-col gap-2">
            <textarea value={words} onChange={(x) => setWords(x.target.value)} rows={3} className="w-full rounded-lg border border-[var(--shell-line)] bg-transparent px-2 py-1.5 text-[13px]" />
            <div className="flex gap-2">
              <button disabled={!words.trim() || edit.isPending} onClick={() => edit.mutate({ id: e.id, words: words.trim() })} className="rounded-lg px-3 py-1 text-[12px] font-medium disabled:opacity-40" style={{ background: "var(--shell-send)", color: "var(--shell-send-fg)" }}>Save</button>
              <button onClick={() => { setEditing(false); setWords(e.words ?? ""); }} className="rounded-lg border border-[var(--shell-line-strong)] px-3 py-1 text-[12px]">Cancel</button>
            </div>
          </div>
        ) : (
          <div className="mt-0.5 text-[13px] leading-relaxed">{e.summary}</div>
        )}
        {e.words && e.words !== e.summary && !editing ? <div className="mt-0.5 text-[12px] leading-relaxed opacity-75">"{e.words}"</div> : null}
        {e.flags.length ? <div className="mt-1 text-[12px] opacity-75">Marked: {e.flags.join(", ")}. Never used in anything that goes out unless you say so.</div> : null}
        {e.on.length ? <div className="mt-0.5 text-[12px] opacity-75">On {e.on.join(", ")}</div> : null}
        {e.photoUrl ? <div className="mt-0.5 text-[12px] opacity-75">{e.publicPhotoUrl ? "Your photo stays private; the copy used publicly has its location and camera details taken out." : "Your photo stays private; no public copy of it could be made."}</div> : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            aria-label="Who can use it"
            value={e.usage}
            disabled={setUsage.isPending}
            onChange={(x) => setUsage.mutate({ id: e.id, usage: x.target.value as Usage, ...(x.target.value === "publishable" && e.flags.length ? { override: anyway } : {}) })}
            className="rounded-lg border border-[var(--shell-line)] bg-transparent px-2 py-1 text-[12px]"
          >
            {(Object.keys(KNOWLEDGE_USAGE_WORDS) as Usage[]).map((u) => <option key={u} value={u}>{KNOWLEDGE_USAGE_WORDS[u]}</option>)}
          </select>
          {e.flags.length && e.usage !== "publishable" ? (
            <label className="flex items-center gap-1 text-[12px] opacity-70">
              <input type="checkbox" checked={anyway} onChange={(x) => setAnyway(x.target.checked)} /> Use it anyway
            </label>
          ) : null}
          {!editing ? <button onClick={() => setEditing(true)} className="text-[12px] opacity-75 hover:underline">Edit</button> : null}
          {confirming ? (
            <span className="flex items-center gap-2 text-[12px]">
              <span className="opacity-70">Delete for good? Its words and photo are erased everywhere: the chat, and drafts that used it.</span>
              <button disabled={remove.isPending} onClick={() => remove.mutate({ id: e.id })} className="rounded-lg px-2.5 py-1 font-medium text-white disabled:opacity-40" style={{ background: "#b42318" }}>Delete</button>
              <button onClick={() => setConfirming(false)} className="rounded-lg border border-[var(--shell-line-strong)] px-2.5 py-1">Keep it</button>
            </span>
          ) : (
            <button onClick={() => setConfirming(true)} className="text-[12px] opacity-75 hover:underline">Delete</button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The right panel's "Added to your knowledge today": one line each, what it says and its use. */
export function AddedToday() {
  const today = trpc.knowledge.today.useQuery(undefined, { refetchInterval: 20000, refetchOnWindowFocus: true });
  const rows = today.data?.entries ?? [];
  // AN EMPTY SLOT IS HIDDEN (screen-rules M4).
  if (!rows.length && !today.isError) return null;
  return (
    <section aria-label={ADDED_TODAY} className="mb-5">
      <div className="text-[11px] font-medium uppercase tracking-wide opacity-75">{ADDED_TODAY}</div>
      <div className="mt-1.5">
        {today.isError && !rows.length ? (
          <p className="text-[13px] opacity-75">What you added today could not be read just now.</p>
        ) : !rows.length ? (
          <p className="text-[13px] opacity-75">Nothing yet today. Tell me what happened, or send a photo.</p>
        ) : (
          <ul className="space-y-1">
            {rows.map((e) => (
              <li key={e.id} className="text-[13px] leading-snug">
                {e.summary} <span className="opacity-75">({e.usageWords.toLowerCase()})</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
