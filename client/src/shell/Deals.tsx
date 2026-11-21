/**
 * Deals on the web. The phone's Deals screen, mirrored.
 *
 * The shell shipped with four places and this was not one of them, on the argument that a
 * deal is reached by asking. The owner, looking at the web beside the phone: "the web
 * version doesn't have deals with status". The phone has had this list since M1, on the
 * same four procedures, `deals.list`, `deals.get`, `deals.setStage`, `deals.addTerms` -
 * so nothing here needed a line of server code; it needed a place.
 *
 * ## Only when the account has the module
 *
 * A vertical is everything horizontal PLUS its own tools. Deals is a real-estate tool, so
 * this place exists only for an account with the real-estate module and AJ Drums never
 * sees it. The Rail asks `dashboard.getVerticalModule` and decides; this file does not
 * re-check, because a place that renders and then says "not for you" is worse than one
 * that is simply not there.
 *
 * ## The panel takes the writes
 *
 * A row opens the deal in the panel: what was agreed, who is on it, the rounds, and the
 * chips to ASK. Under them, the changes: stage, rename, kind, the building, a person, a
 * note, archive. Each is one control on the same procedure the conversation's door runs
 * (`deals.setStage`, `deals.update`, `deals.fixProperty`, `deals.addParty`,
 * `deals.archive`), so a stage moved here and a stage said out loud are one code path
 * with the same guards. Nothing here sends: reaching the other side stays a sentence.
 */
import { STAGE_LIST, stageLabel } from "@shared/dealStage";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearch } from "wouter";
import { trpc } from "@/lib/trpc";
import type { PanelContent } from "./Panel";
import { KIND, quiet, useDealPanel, word, type Row } from "./dealPanel";
import { ListSearch, rowMatches } from "./ListSearch";
import { NotRead } from "./NotRead";
import { rowNotRead } from "./dealParts";

export function Deals({ onOpenPanel, onAsk }: { onOpenPanel: (c: PanelContent | null) => void; onAsk: (s: string) => void }) {
  const list = trpc.deals.list.useQuery();
  const all = (list.data ?? []) as Row[];
  // The search box (New feature 90): the deal's name, kind, stage, figures and who has it.
  const [q, setQ] = useState("");
  const rows = useMemo(() => all.filter((r) => rowMatches(q, r.title, KIND[r.kind] ?? word(r.kind), stageLabel(r.kind, r.stage), r.numbers?.rate, r.numbers?.size, r.holder?.who)), [all, q]);
  // The panel and its writes live in dealPanel.tsx, shared with the shell so a deal opens
  // in place from a card or a person as well as from this list.
  const { show } = useDealPanel({ onOpenPanel, onAsk });

  /**
   * Arriving with a deal named: /app/deals?deal=109, where every old /deals/109 link
   * lands. Read on EVERY arrival, not only the first mount: the shell keeps this place
   * mounted, so a mount-only read opened the first deal and none after it. The address
   * is cleaned so a refresh shows the list, not the same panel again.
   */
  const search = useSearch();
  const lastSearch = useRef<string>("");
  useEffect(() => {
    const id = Number(new URLSearchParams(search).get("deal"));
    if (!id || lastSearch.current === search) return;
    lastSearch.current = search;
    void show(id);
    window.history.replaceState(null, "", "/app/deals");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Grouped by stage, management apart, the phone's cut, for the same reason: the
  // question a broker asks walking between meetings is what is in negotiation and what is
  // close, never how many they have.
  const groups = useMemo(() => {
    const active = rows.filter((r) => r.kind !== "management");
    const recurring = rows.filter((r) => r.kind === "management");
    const order: string[] = [];
    const by = new Map<string, Row[]>();
    for (const r of active) {
      if (!by.has(r.stage)) { by.set(r.stage, []); order.push(r.stage); }
      by.get(r.stage)!.push(r);
    }
    // Each group by the one label map (L29), in the kinds' own order of stages.
    const rank = (st: string) => Math.max(...Object.values(STAGE_LIST).map((l) => (l as readonly string[]).indexOf(st)));
    order.sort((a, b) => rank(a) - rank(b));
    const out = order.map((stage) => ({ key: stage, title: stageLabel(null, stage), rows: by.get(stage)! }));
    if (recurring.length) out.push({ key: "management", title: "Management", rows: recurring });
    return out;
  }, [rows]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-8 py-8">
        <h1 className="text-[20px] font-medium tracking-tight">Deals</h1>
        <p className="mt-1.5 text-[13px] opacity-50">
          {list.isError ? "" : all.length === 1 ? "1 in play. " : `${all.length} in play. `}You can also just ask, and the panel opens.
        </p>
        {all.length > 0 && <ListSearch value={q} onChange={setQ} placeholder="Find a deal by name, address, stage or client" />}

        {list.isLoading ? (
          <div className="py-12 text-[13px] opacity-40">Getting your deals…</div>
        ) : list.isError ? (
          <NotRead what="Your deals" />
        ) : all.length > 0 && !rows.length ? (
          <div className="py-10 text-[13px] opacity-50">No deal matches "{q}".</div>
        ) : !rows.length ? (
          <div className="mt-6 rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-6">
            <p className="text-[13px]">No deals yet.</p>
            <p className="mt-1 text-[12px] leading-relaxed opacity-50">
              Tell it in the conversation and it will open one. "New tenant client looking for 8,000 feet in the East Bay" is enough to start.
            </p>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.key} className="mt-7">
              <h2 className="mb-1 text-[13px] font-medium opacity-55">
                {g.title} <span className="font-normal opacity-70">· {g.rows.length}</span>
              </h2>
              <div className="flex flex-col">
                {g.rows.map((r, i) => (
                  <button
                    key={r.id}
                    onClick={() => void show(r.id, r)}
                    className={`flex items-center gap-3 py-3 text-left transition hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px]">{r.title}</span>
                      <span className="mt-0.5 block truncate text-[12px] opacity-50">
                        {/* A part of the row that could not be read says so here, beside the deal (dealParts.ts). */}
                        {[(r as { spaceGone?: string | null }).spaceGone ? `Flag: ${(r as { spaceGone?: string | null }).spaceGone}` : null, KIND[r.kind] ?? word(r.kind), r.numbers?.rate, r.numbers?.size, r.holder?.who, ...rowNotRead(r.notRead)].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5">
                      {/* Whose move it is comes from the terms: unreadable, no move is shown. */}
                      {r.numbers?.turnLabel && !(r.notRead ?? []).includes("terms") && ( // parse-only: membership in a typed list, our own keys or ids
                        <span className={`rounded px-1.5 py-px text-[11px] ${r.numbers.turn === "yours" ? "bg-[var(--shell-fg)] text-[var(--shell-bg)]" : "border border-[var(--shell-line)] opacity-70"}`}>
                          {r.numbers.turnLabel}
                        </span>
                      )}
                      <span className="text-[11px] opacity-45">{quiet(r.updatedAt)}</span>
                    </span>
                    <i className="ti ti-chevron-right text-[16px] opacity-35" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
