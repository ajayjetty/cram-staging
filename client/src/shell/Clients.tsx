/**
 * Clients on the web (New feature 89): every client he is finding space for, and where each
 * stands. The phone's Clients screen, mirrored.
 *
 * A client's needs, ranking, survey, tour, client page and deal were only reachable from the
 * chat, in the side panel, when the chat opened them. This is their place, the way Deals is
 * the place for deals. A row opens the client on the right: the needs in full, and each piece
 * clickable: a document opens, the deal opens in place, the ranking and the tour are asked
 * for in the conversation. Nothing here writes; a change is still a sentence.
 *
 * Listed only for an account with the real-estate module, like Deals (the Rail decides).
 */
import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { ListSearch, rowMatches } from "./ListSearch";
import type { PanelContent } from "./Panel";
import { quiet } from "./dealPanel";
import { clientsNotRead, STAGE_NOT_READ, stageSure } from "./dealParts";
import type { ContactCard } from "@shared/contactCard";
import { personRows } from "./personCard";

type Client = {
  id: number; name: string; needs: string; needRows: Array<{ label: string; value: string; must: boolean }>;
  stage: string; touchedAt: number; holder: string | null;
  ranking: { count: number; at: string; files: string } | null;
  survey: { title: string; url: string } | null;
  page: { title: string; url: string } | null;
  tour: boolean;
  deal: { id: number; title: string; stage: string } | null;
  /** Every open deal they are his client on. */
  deals?: Array<{ id: number; title: string; stage: string; kind: string }>;
  /** The notes he linked to this search (#3555). */
  linkedNotes?: string[];
  /** The person this client is: the row opens their one card (Stable 1.0 item 1). */
  contactId?: number | null;
};

const day = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };

/** The panel for one client: the needs, and every piece made for them, each one clickable. */
export function clientPanel(c: Client, onAsk: (s: string) => void, notRead: string[] = []): PanelContent {
  // parse-only: our own source names in a list of unread sources
  const not = (p: string) => notRead.includes(p);
  const links: NonNullable<PanelContent["links"]> = [
    // Every deal they have open, each one a press away (a client can have more than one).
    ...(c.deals?.length ? c.deals : c.deal ? [c.deal] : []).map((d, i) => ({ label: `Deal: ${d.title} (${d.stage})`, link: `/deals/${d.id}`, ...(i === 0 ? { primary: true } : {}) })),
    ...(c.survey ? [{ label: `Survey: ${c.survey.title}`, url: c.survey.url }] : []),
    ...(c.page ? [{ label: `Client page: ${c.page.title}`, url: c.page.url }] : []),
  ];
  const ask = [
    // Scoring needs a search to score against: a client with only a deal is not offered it.
    // With the rankings unreadable neither is offered: it cannot be said whether one is kept.
    ...(c.ranking ? [`Show the ranking for ${c.name}`] : c.needRows.length && !not("ranking") ? [`Score the options for ${c.name}`] : []),
    ...(c.tour ? [`Show the tour for ${c.name}`] : []),
    `Where are we with ${c.name}?`,
  ];
  return {
    title: c.name,
    subtitle: [stageSure(c.stage, notRead) ? c.stage : STAGE_NOT_READ, c.ranking ? `${c.ranking.count} ranked ${day(c.ranking.at)}` : null, c.holder].filter(Boolean).join(" · "),
    kind: "list",
    rows: [
      ...(c.needRows.length ? c.needRows.map((r) => ({ name: r.label, meta: r.value, ...(r.must ? { right: "must" } : {}) }))
        // With the searches unreadable a client on a deal is listed without theirs: said as not read, never as none on file.
        : not("searches") ? [{ name: "Their search could not be read just now", meta: "Try again in a moment." }]
        : [{ name: c.deal ? "No search on file" : "No needs read yet", meta: "Say what they need and it is kept here." }]),
      // Each piece made for them that could not be read says so here, in the panel's own list.
      ...clientsNotRead(notRead.filter((p) => p !== "searches")).map((line) => ({ name: line })),
      // The notes he keeps on this search (#3555).
      ...(c.linkedNotes ?? []).map((n) => ({ name: "Note", meta: n })),
    ],
    links,
    ask,
    onAsk,
  };
}

/**
 * A CLIENT OPENS AS THEIR ONE CARD (Stable 1.0 item 1, 10-28): the person's card the Customers place opens (server/contactCard.ts), with
 * what was made for this client (their deals, survey and client page) and what can be asked. A client with no person on file, or whose
 * card could not be read, opens as before, with the card's absence said.
 */
async function openClient(c: Client, onAsk: (s: string) => void, notRead: string[], fetchCard: (id: number) => Promise<ContactCard | null>): Promise<PanelContent> {
  const base = clientPanel(c, onAsk, notRead);
  if (!c.contactId) return base;
  const card = await fetchCard(c.contactId).catch(() => null);
  if (!card) return { ...base, rows: [...(base.rows ?? []), { name: "Their card could not be read just now", meta: "Try again in a moment." }] };
  // The card's asks, and the search's own (its ranking, its tour) where it has them.
  const searchAsks = [...(c.ranking ? [`Show the ranking for ${c.name}`] : c.needRows.length && !notRead.includes("ranking") ? [`Score the options for ${c.name}`] : []), ...(c.tour ? [`Show the tour for ${c.name}`] : [])]; // parse-only: our own source names in a list of unread sources
  return { ...base, about: { type: "contact", id: c.contactId, label: card.name }, personCard: true, title: card.name, subtitle: card.subtitle || base.subtitle, rows: personRows(card), ask: [...card.asks, ...searchAsks] };
}

export function Clients({ onOpenPanel, onAsk }: { onOpenPanel: (c: PanelContent | null) => void; onAsk: (s: string) => void }) {
  const utils = trpc.useUtils();
  // clientsParts, not clients: `clients` keeps answering the plain list the installed phones read.
  const list = trpc.deals.clientsParts.useQuery();
  // The rows, and the parts the server could not read just now (dealParts.ts): what was read stays on the screen.
  const all = (list.data?.rows ?? []) as Client[];
  const notRead = list.data?.notRead ?? [];
  const partLines = clientsNotRead(notRead);
  // The search box (New feature 90): the client's name, needs, stage, deal and who has them.
  const [q, setQ] = useState("");
  const rows = useMemo(() => all.filter((c) => rowMatches(q, c.name, c.needs, c.stage, c.deal?.title, c.holder)), [all, q]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1000px] px-8 py-8">
        <h1 className="text-[20px] font-medium tracking-tight">Clients</h1>
        <p className="mt-1.5 text-[13px] opacity-50">
          {list.isError || (partLines.length > 0 && !all.length) ? "Your clients."
            // A list that is missing clients (the searches or the deals unreadable) is not counted as if it were whole.
            // parse-only: our own source names in a list of unread sources
            : notRead.includes("searches") || notRead.includes("deals") ? `${all.length} listed.`
            : all.length === 1 ? "1 client." : `${all.length} clients.`}{all.length > 0 ? " Click one to see their needs, their deals and everything made for them." : ""}
        </p>
        {all.length > 0 && <ListSearch value={q} onChange={setQ} placeholder="Find a client by name, need, town or stage" />}
        {partLines.length > 0 && (
          <div className="mt-4 rounded-xl border border-[var(--shell-line)] px-4 py-3 text-[12px] leading-relaxed opacity-70" role="status">
            {partLines.map((line) => <p key={line}>{line}</p>)}
            <p className="opacity-70">Try again in a moment.</p>
          </div>
        )}

        {list.isLoading ? (
          <div className="py-12 text-[13px] opacity-40">Reading your clients…</div>
        ) : list.isError ? (
          <div className="py-12 text-[13px] opacity-60">Your clients could not be read just now. Try again in a moment.</div>
        ) : all.length > 0 && !rows.length ? (
          <div className="py-10 text-[13px] opacity-50">No client matches "{q}".</div>
        ) : !rows.length && partLines.length ? (
          // Nothing came and a part could not be read: the lines above say which. Never "No clients yet".
          null
        ) : !rows.length ? (
          <div className="mt-6 rounded-xl border border-dashed border-[var(--shell-line)] px-4 py-6">
            <p className="text-[13px]">No clients yet.</p>
            <p className="mt-1 text-[12px] leading-relaxed opacity-50">
              Tell it in the conversation: "New client Larch Bakery needs 2,500 to 3,500 feet of retail in San Carlos" is enough.
            </p>
          </div>
        ) : (
          <div className="mt-6 flex flex-col">
            {rows.map((c, i) => (
              <button
                key={c.id}
                onClick={async () => onOpenPanel(await openClient(c, onAsk, notRead, (id) => utils.retention.contactCard.fetch({ contactId: id }) as Promise<ContactCard>))}
                className={`flex items-center gap-3 py-3 text-left transition hover:bg-[var(--shell-hover)] ${i ? "border-t border-[var(--shell-line)]" : ""}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px]">{c.name}</span>
                  <span className="mt-0.5 block truncate text-[12px] opacity-50">{[c.needs, c.holder].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="rounded border border-[var(--shell-line)] px-1.5 py-px text-[11px] opacity-70">{stageSure(c.stage, notRead) ? c.stage : STAGE_NOT_READ}</span>
                  <span className="text-[11px] opacity-45">{quiet(new Date(c.touchedAt))}</span>
                </span>
                <i className="ti ti-chevron-right text-[16px] opacity-35" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
