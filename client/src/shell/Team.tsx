/**
 * Team on the web (New feature 83). The phone's Team screen, mirrored.
 *
 * Each person who signs in to the account: the deals and client searches they have, where each
 * stands, and what they did lately, from the records (`people.team`, server/teamActivity.ts).
 * Chats are each person's own and are not shown here. A deal opens in the panel, the same as on
 * Deals; who has it is changed there or by saying so in the conversation.
 *
 * Listed in the rail only when more than one person signs in to the account.
 */
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import type { PanelContent } from "./Panel";
import { useDealPanel } from "./dealPanel";

const WINDOWS = [
  { value: 1, label: "Today" },
  { value: 7, label: "This week" },
  { value: 30, label: "This month" },
] as const;

const at = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function Team({ onOpenPanel, onAsk }: { onOpenPanel: (c: PanelContent | null) => void; onAsk: (s: string) => void }) {
  const [since, setSince] = useState<(typeof WINDOWS)[number]["value"]>(7);
  const team = trpc.people.team.useQuery({ days: since }, { staleTime: 30_000 });
  const { show } = useDealPanel({ onOpenPanel, onAsk });
  const v = team.data;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-8 py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[20px] font-medium tracking-tight">Team</h1>
            <p className="mt-1.5 text-[13px] opacity-50">Who has which deal and client, and what each person did. Chats stay with each person.</p>
          </div>
          <div className="flex gap-1">
            {WINDOWS.map((w) => (
              <button
                key={w.value}
                onClick={() => setSince(w.value)}
                className={`rounded-md px-2.5 py-1 text-[12px] transition ${since === w.value ? "bg-[var(--shell-fg)] text-[var(--shell-bg)]" : "border border-[var(--shell-line)] opacity-70 hover:opacity-100"}`}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>

        {team.isLoading ? (
          <div className="py-12 text-[13px] opacity-40">Getting your team…</div>
        ) : team.isError || !v ? (
          <div className="py-12 text-[13px] opacity-60">Could not read the team just now. Try again in a moment.</div>
        ) : (
          <>
            {v.people.map((p) => (
              <section key={p.userId} className="mt-8">
                <h2 className="text-[15px] font-medium">
                  {p.you ? `${p.name} (you)` : p.name}
                  <span className="ml-2 text-[12px] font-normal opacity-45">{p.roleLabel}</span>
                </h2>
                <div className="mt-2 grid gap-6 md:grid-cols-2">
                  <div>
                    <h3 className="mb-1 text-[12px] font-medium opacity-55">Has {p.work.length ? `· ${p.work.length}` : ""}</h3>
                    {p.work.length ? (
                      <div className="flex flex-col">
                        {p.work.map((w, i) => (
                          <button
                            key={`${w.kind}-${w.id}`}
                            disabled={w.kind !== "deal"}
                            onClick={() => (w.kind === "deal" ? void show(w.id) : onAsk(`What does ${w.label} need?`))}
                            className={`flex items-center gap-3 py-2 text-left transition enabled:hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""}`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13.5px]">{w.label}</span>
                              <span className="block truncate text-[12px] opacity-50">{[w.kindLabel, w.stage].filter(Boolean).join(" · ")}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[12.5px] opacity-50">No open deals or client searches.</p>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-1 text-[12px] font-medium opacity-55">Did, {v.sinceLabel}</h3>
                    {p.did.length ? (
                      <ul className="flex flex-col">
                        {p.did.map((d, i) => (
                          <li key={i} className={`py-2 text-[13px] ${i ? "border-t border-[var(--shell-line)]" : ""}`}>
                            <span className="block">{d.what}</span>
                            <span className="block text-[11.5px] opacity-45">{at(d.at)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[12.5px] opacity-50">Nothing yet.</p>
                    )}
                  </div>
                </div>
              </section>
            ))}
            {v.others.map((o) => (
              <section key={o.who} className="mt-8">
                <h2 className="text-[15px] font-medium">{o.who}<span className="ml-2 text-[12px] font-normal opacity-45">On the team, does not sign in</span></h2>
                <div className="mt-2 flex flex-col">
                  {o.work.map((w, i) => (
                    <button key={`${w.kind}-${w.id}`} onClick={() => (w.kind === "deal" ? void show(w.id) : undefined)}
                      className={`py-2 text-left text-[13.5px] transition hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""}`}>
                      {w.label} <span className="text-[12px] opacity-50">{[w.kindLabel, w.stage].filter(Boolean).join(" · ")}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
