/**
 * ASK: THE PANEL'S QUESTIONS, BY WORKFLOW (the owner's yes to panel-mockup-r2.html, 11-04; claude-notes quick-questions-spec v6). Read by
 * code from his records through server/quickQuestions.ts, no AI, $0:
 *   - "On this deal": the questions about the record open now (in-context), asked about it with no picker.
 *   - The groups (Deals, Clients, Listings, Documents, Tours & tasks, Contacts, Website, Notes, and Property management where kept), folded
 *     with their counts; the group of what is open unfolds first. Each opens with Get started while its data is not on file.
 *   - Each button says its kind by colour: green instant, dashed green fill-in (he picks or types its values first), blue search and
 *     violet reason (R3, server/quickReasons.ts). Search asks for his words, then shows passages of his files and notes, each named by
 *     its record. Reason shows the facts code read, then the model's judgment on them; it saves and sends nothing.
 * Every answer opens as a tab over the panel (Panel.tsx); its rows open their deal or document.
 */
import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { btn, kindChip } from "@/lib/looks";
import type { PanelContent } from "./Panel";

type Button = { id: string; label: string; subject?: "client" | "deal" | "space" | "document"; group?: string; kind?: string; on?: string;
  fields?: Array<{ name: string; label: string; type: "number" | "month" | "pick"; unit?: string }> };
type Fill = Record<string, string | number | string[]>;

export function AskPart({ onOpenPanel, deal }: { onOpenPanel: (c: PanelContent) => void; /** The chat's current deal. */ deal?: number }) {
  const utils = trpc.useUtils();
  const buttons = trpc.dashboard.quickQuestions.useQuery(undefined, { staleTime: Infinity, refetchOnWindowFocus: false });
  const groups = trpc.dashboard.quickGroups.useQuery(undefined, { staleTime: 60_000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [picking, setPicking] = useState<{ b: Button; list: Array<{ id: number; name: string }> } | null>(null);
  const [filling, setFilling] = useState<{ b: Button; values: Fill; choices: Record<string, string[]> } | null>(null);
  const handlers = trpc.dashboard.quickButtons.useQuery(undefined, { staleTime: Infinity, refetchOnWindowFocus: false });
  const reason = trpc.dashboard.quickReason.useMutation();
  const [searching, setSearching] = useState<{ b: Button; blanks: Array<{ key: string; label: string }>; values: Record<string, string> } | null>(null);
  type R = { deal?: number; open?: string; act?: unknown; record?: unknown; name: string; earlier?: R[] };
  const rowsOf = (rows: R[]): Array<{ name: string; href?: string; earlier?: Array<{ name: string; href?: string }> }> =>
    rows.map(({ deal: d, open, act: _a, record: _r, earlier, ...r }) => ({ ...r, ...(open ? { href: open } : d ? { href: `/app/deals?deal=${d}` } : {}), ...(earlier?.length ? { earlier: rowsOf(earlier) } : {}) }));
  const search = async () => {
    if (!searching) return;
    setBusy(searching.b.id);
    try {
      const a = await utils.dashboard.quickSearch.fetch({ id: searching.b.id, blanks: searching.values });
      setSearching(null);
      // parse-only: the blank markers [..] in a button label left off its answer title; display formatting only
      onOpenPanel({ title: a.title.replace(/\s*\[[^\]]*\]/g, ""), kind: "list", ...(a.said ? { lines: [a.said] } : {}), rows: rowsOf(a.rows) });
    } catch (e) { toast.error((e as Error)?.message || "That search could not run just now."); }
    finally { setBusy(null); }
  };

  const ask = async (b: Button, subject?: number, fill?: Fill) => {
    setBusy(b.id);
    try {
      if (b.kind === "reason") {
        const r = await reason.mutateAsync({ id: b.id, ...(subject ? { subject } : {}) });
        setPicking(null);
        onOpenPanel({ title: r.title, kind: "list", lines: (r.text ?? "").split(/\n+/).filter(Boolean), rows: [{ name: "The facts it read", heading: true }, ...rowsOf(r.rows)] });
        return;
      }
      const a = await utils.dashboard.quickAnswer.fetch({ id: b.id, ...(subject ? { subject } : {}), ...(fill ? { fill } : {}) });
      setPicking(null); setFilling(null);
      onOpenPanel({ title: a.title, kind: "list", rows: rowsOf(a.rows) });
    } catch (e) {
      toast.error((e as Error)?.message || "That answer could not be read just now.");
    } finally { setBusy(null); }
  };
  const press = async (b: Button) => {
    if (b.kind === "search") {
      const blanks = handlers.data?.find((h) => h.id === b.id)?.blanks ?? [];
      setPicking(null); setFilling(null); setSearching({ b, blanks, values: {} });
      return;
    }
    if (b.subject) {
      // About the record open now: asked about it; else he picks it from his own, by name.
      if (b.subject === "deal" && deal != null) return void ask(b, deal);
      setBusy(b.id);
      try { setFilling(null); setPicking({ b, list: await utils.dashboard.quickSubjects.fetch({ of: b.subject }) }); }
      catch (e) { toast.error((e as Error)?.message || "That list could not be read just now."); }
      finally { setBusy(null); }
      return;
    }
    if (b.fields?.length) {
      setBusy(b.id);
      try {
        const choices: Record<string, string[]> = {};
        for (const f of b.fields.filter((x) => x.type === "pick")) choices[f.name] = await utils.dashboard.quickPick.fetch({ id: b.id, field: f.name });
        setPicking(null); setFilling({ b, values: {}, choices });
      } catch (e) { toast.error((e as Error)?.message || "Its choices could not be read just now."); }
      finally { setBusy(null); }
      return;
    }
    return void ask(b);
  };

  // Every hook above the early return: the count may not change between renders.
  const [askOpen, setAskOpen] = useState(true);
  const [hereOpen, setHereOpen] = useState(true);
  const all = (buttons.data ?? []) as Button[];
  if (!all.length) return null;
  const here = deal != null ? all.filter((b) => b.kind === "context" && b.on === "deal") : [];
  // EVERY GROUP STARTS FOLDED (the owner 11-05); what the screen is about is "On this deal", open above them. Each header folds on its own.
  const openGroup: string | null = null;

  const chip = (b: Button) => {
    const look = kindChip((b.kind ?? "instant") as never);
    return (
      <button key={b.id} disabled={busy != null} onClick={() => void press(b)} className={look.className} style={look.style}>
        {busy === b.id ? (b.kind === "reason" ? "Thinking…" : b.kind === "search" ? "Searching…" : "Reading…") : b.label}
      </button>
    );
  };

  return (
    <section aria-label="Ask" className="mb-5">
      <button className="text-[11px] font-medium uppercase tracking-wide opacity-75 hover:opacity-80" aria-expanded={askOpen} onClick={() => setAskOpen((o) => !o)}>Ask {askOpen ? "▾" : "▸"}</button>
      {!askOpen ? null : (<>
      {here.length ? (
        <div className="mt-1.5">
          <button className="text-[11.5px] opacity-75 hover:opacity-90" aria-expanded={hereOpen} onClick={() => setHereOpen((o) => !o)}>On this deal {hereOpen ? "▾" : "▸"}</button>
          {hereOpen ? <div className="mt-1 flex flex-wrap gap-1.5">{here.map(chip)}</div> : null}
        </div>
      ) : null}
      {picking ? (
        <div className="mt-2 rounded-lg border border-[var(--shell-line)] p-2">
          <div className="mb-1 flex items-center justify-between text-[12px] opacity-75">
            <span>{picking.b.label}: which {picking.b.subject}?</span>
            <button onClick={() => setPicking(null)}>Close</button>
          </div>
          {!picking.list.length ? <p className="text-[12.5px] opacity-75">No {picking.b.subject === "client" ? "open clients" : picking.b.subject === "deal" ? "open deals" : picking.b.subject === "document" ? "documents" : "spaces with a deal"} on file.</p> : (
            <ul className="max-h-56 overflow-y-auto">
              {picking.list.map((x) => (
                <li key={x.id}><button disabled={busy != null} onClick={() => void ask(picking.b, x.id)} className="w-full rounded px-1.5 py-1 text-left text-[12.5px] hover:bg-[var(--shell-hover)] disabled:opacity-50">{x.name}</button></li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {searching ? (
        <div className="mt-2 rounded-lg border border-[var(--shell-line)] p-2 text-[12.5px]">
          <div className="mb-1 flex items-center justify-between opacity-75">
            <span>{searching.b.label}</span>
            <button onClick={() => setSearching(null)} aria-label="Close">Close</button>
          </div>
          {searching.blanks.map((bl) => (
            <label key={bl.key} className="mb-1 grid gap-0.5">
              <span className="opacity-75">{bl.label}</span>
              <input value={searching.values[bl.key] ?? ""} onChange={(e) => setSearching({ ...searching, values: { ...searching.values, [bl.key]: e.target.value } })}
                onKeyDown={(e) => { if (e.key === "Enter") void search(); }} className="rounded border border-[var(--shell-line)] bg-transparent px-1.5 py-1" />
            </label>
          ))}
          <button disabled={busy != null || !searching.blanks.every((bl) => (searching.values[bl.key] ?? "").trim())} onClick={() => void search()}
            className={`${btn("chip").className} mt-1`}>{busy ? "Searching…" : "Search"}</button>
        </div>
      ) : null}
      {filling ? <FillForm filling={filling} setFilling={setFilling} busy={busy != null} onAsk={(v) => void ask(filling.b, undefined, v)} /> : null}
      <div className="mt-2">
        {(groups.data ?? []).map((g) => {
          const mine = all.filter((b) => b.group === g.id && !(b.kind === "context" && deal != null && b.on === "deal"));
          if (!mine.length) return null;
          const isOpen = opened[g.id] ?? g.id === openGroup;
          const locked = g.start.length > 0 && g.start.every((s) => !s.done);
          const noAi = mine.filter((b) => b.kind !== "search" && b.kind !== "reason");
          const further = mine.filter((b) => b.kind === "search" || b.kind === "reason");
          return (
            <div key={g.id} className="border-t border-[var(--shell-line)] py-1.5">
              <button className="flex w-full items-baseline justify-between text-left text-[13px] font-medium" aria-expanded={isOpen} onClick={() => setOpened((o) => ({ ...o, [g.id]: !isOpen }))}>
                <span>{g.label}</span><span className="text-[12px] font-normal opacity-75">{locked ? "not set up yet" : noAi.length}</span>
              </button>
              {!isOpen ? null : (
                <div className="mt-1.5">
                  {g.start.some((s) => !s.done) ? (
                    <div className="mb-2 rounded-lg px-3 py-2 text-[12.5px]" style={{ background: "var(--tint-green)", color: "var(--tint-green-fg)" }}>
                      <div className="font-medium">Get started</div>
                      <ul className="mt-1 space-y-0.5">{g.start.map((s) => <li key={s.label} className={s.done ? "line-through opacity-75" : ""}>{s.label}</li>)}</ul>
                    </div>
                  ) : null}
                  <div className={`flex flex-wrap gap-1.5 ${locked ? "pointer-events-none opacity-75" : ""}`}>{noAi.map(chip)}</div>
                  {further.length ? (<>
                    <div className="mt-2 text-[11.5px] opacity-75">Want to go further?</div>
                    <div className="mt-1 flex flex-wrap gap-1.5">{further.map(chip)}</div>
                  </>) : null}
                </div>
              )}
            </div>
          );
        })}
      </div>
      </>)}
    </section>
  );
}

/** A fill-in question open: each value picked from his own records or typed as a figure or a month, then read. */
function FillForm({ filling, setFilling, busy, onAsk }: {
  filling: { b: Button; values: Fill; choices: Record<string, string[]> };
  setFilling: (f: { b: Button; values: Fill; choices: Record<string, string[]> } | null) => void; busy: boolean; onAsk: (v: Fill) => void;
}) {
  const { b, values, choices } = filling;
  const set = (name: string, v: string | number | string[] | undefined) => {
    const next = { ...values };
    if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) delete next[name]; else next[name] = v;
    setFilling({ ...filling, values: next });
  };
  const field = "rounded-md border border-[var(--shell-line)] bg-[var(--shell-input)] px-2 py-1 text-[12.5px] outline-none";
  return (
    <div className="mt-2 rounded-lg border border-[var(--shell-line)] p-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[12px]">
        <span className="font-medium">{b.label}</span>
        <button className="opacity-75" onClick={() => setFilling(null)}>Close</button>
      </div>
      <div className="space-y-1.5">
        {(b.fields ?? []).map((f) => (
          <label key={f.name} className="flex items-center gap-2 text-[12.5px]">
            <span className="w-24 shrink-0 opacity-75">{f.label}</span>
            {f.type === "pick" ? (
              !(choices[f.name] ?? []).length ? <span className="opacity-75">None on file</span> : (
                <select aria-label={f.label ?? f.name} multiple={f.name.endsWith("s")} className={`${field} min-w-0 flex-1`} value={(values[f.name] as string[] | string | undefined) ?? (f.name.endsWith("s") ? [] : "")}
                  onChange={(e) => set(f.name, f.name.endsWith("s") ? Array.from(e.target.selectedOptions).map((o) => o.value) : e.target.value)}>
                  {f.name.endsWith("s") ? null : <option value="">Any</option>}
                  {choices[f.name].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              )
            ) : f.type === "month" ? (
              <input type="month" className={`${field} flex-1`} value={(values[f.name] as string | undefined) ?? ""} onChange={(e) => set(f.name, e.target.value)} />
            ) : (
              <span className="flex flex-1 items-center gap-1.5">
                <input type="number" inputMode="decimal" className={`${field} w-28`} value={(values[f.name] as number | undefined) ?? ""}
                  onChange={(e) => set(f.name, e.target.value === "" ? undefined : Number(e.target.value))} />
                {f.unit ? <span className="opacity-75">{f.unit}</span> : null}
              </span>
            )}
          </label>
        ))}
      </div>
      <div className="mt-2"><FillGo disabled={busy} onClick={() => onAsk(values)} /></div>
    </div>
  );
}

function FillGo({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const look = btn("primary");
  return <button disabled={disabled} onClick={onClick} className={look.className} style={look.style}>{disabled ? "Reading…" : "Show"}</button>;
}
