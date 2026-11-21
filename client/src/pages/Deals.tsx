/**
 * The deals pipeline. The brokerage's daily object.
 *
 * Stages are columns, not headings over a list, because a broker's question is never "how
 * many deals do I have". It is "what is sitting in negotiation" and "what is about to close".
 *
 * ⚠️ Each card says where the deal STANDS, the term that matters, who moved last, and what
 * is waiting to be read. The first version of this screen was titles and a stage badge, so
 * every card looked the same and the only way to learn that a counter had been sitting
 * unanswered for three days was to open every deal in turn.
 *
 * "Need you" counts two things only: a counter from the other side nobody has answered, and
 * a document filed against the deal that has not been read. Nothing else is urgent enough to
 * put a number at the top of the page.
 *
 * Management engagements are a separate row. They recur rather than close, so a column of
 * stages makes no sense for them. Lost deals fold away: kept, never in the way.
 */
import { isLostStage, STAGE_LABEL } from "@shared/dealStage";
import { DEAL_KIND_KEYS, dealKindSaid } from "@shared/dealWords";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { Building2, ChevronDown, ChevronUp, FileSignature, FileText, KanbanSquare, Loader2, Plus, Repeat } from "lucide-react";
import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import DocumentsView from "@/components/realestate/DocumentsView";
import ContractsView from "@/components/realestate/ContractsView";
import { toast } from "sonner";

/** A deal's kind as the screen says it: the one list (shared/dealWords.ts), its first letter raised. */
const KIND_LABEL: Record<string, string> = Object.fromEntries(DEAL_KIND_KEYS.map((k) => [k, dealKindSaid(k) ?? k]));
const KINDS = Object.keys(KIND_LABEL);

/** One order for every deal kind, from the one list of stages (L29, shared/dealStage.ts): marketing and touring are one column, both "showing it". */
const COLUMNS: Array<{ key: string; title: string; stages: string[] }> = [
  { key: "prospect", title: STAGE_LABEL.prospect, stages: ["prospect"] },
  { key: "showing", title: `${STAGE_LABEL.marketing} & ${STAGE_LABEL.touring.toLowerCase()}`, stages: ["marketing", "touring"] },
  { key: "offer", title: STAGE_LABEL.offer, stages: ["offer", "offer_drafted"] },
  { key: "negotiating", title: STAGE_LABEL.negotiating, stages: ["negotiating"] },
  { key: "agreed", title: `${STAGE_LABEL.terms_agreed} or ${STAGE_LABEL.under_contract.toLowerCase()}`, stages: ["terms_agreed", "under_contract"] },
  { key: "closing", title: STAGE_LABEL.closing, stages: ["closing"] },
  { key: "won", title: STAGE_LABEL.won, stages: ["won"] },
];

type Summary = {
  rounds: number;
  /** `name`: what the round on the table is called, in the chat's own words (Bug 301). */
  onTable: { from: string; name?: string | null; headline: string | null; at: string } | null;
  agreed: string | null;
  toRead: number;
};
type Deal = { id: number; title: string; kind: string; stage: string; side: string | null; updatedAt: string; summary?: Summary };

const daysSince = (at: string) => Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000));
const waitingOn = (d: Deal) => d.summary?.onTable?.from === "them";
const needsYou = (d: Deal) => waitingOn(d) || (d.summary?.toRead ?? 0) > 0;

/**
 * Documents and contracts are views of this page, not tabs of their own in the sidebar.
 * Adding a sidebar entry is a product call still to be made; the button at the top of Deals
 * is not, and it is where a broker already is when they need the paperwork.
 */
const VIEWS = [
  { key: "pipeline", label: "Pipeline", icon: KanbanSquare },
  { key: "documents", label: "Documents", icon: FileText },
  { key: "contracts", label: "Contracts", icon: FileSignature },
] as const;

export default function DealsPage() {
  const [, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  const view = VIEWS.some((v) => v.key === params.get("view")) ? params.get("view")! : "pipeline";
  const utils = trpc.useUtils();
  const deals = trpc.deals.list.useQuery(undefined, { refetchInterval: 30000 });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("tenant_rep");
  const [showLost, setShowLost] = useState(false);

  const create = trpc.deals.create.useMutation({
    onSuccess: (d: { id: number }) => {
      utils.deals.list.invalidate();
      setAdding(false);
      setTitle("");
      navigate(`/deals/${d.id}`);
    },
    onError: (e) => toast.error(e.message),
  });

  const rows = (deals.data ?? []) as unknown as Deal[];
  const recurring = rows.filter((d) => d.kind === "management" && !isLostStage(d.stage) && d.stage !== "ended");
  const lost = rows.filter((d) => isLostStage(d.stage) || d.stage === "ended");
  const active = rows.filter((d) => d.kind !== "management" && !isLostStage(d.stage));
  const needCount = rows.filter((d) => !isLostStage(d.stage) && needsYou(d)).length;
  // A column with nothing in it, in a pipeline that has no deals that far along yet, is noise.
  // parse-only: typed stage keys
  const columns = COLUMNS.filter((c) => c.key !== "agreed" || active.some((d) => c.stages.includes(d.stage)));

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">Deals</h1>
            <p className="text-sm text-muted-foreground">
              {view === "documents" ? "Every document you've made, and whether the owner has seen it."
                : view === "contracts" ? "Your own Word forms, filled from a deal."
                : "Every engagement, where it stands, and what's waiting on you."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-border p-0.5">
              {VIEWS.map((v) => (
                <button
                  key={v.key}
                  onClick={() => navigate(v.key === "pipeline" ? "/deals" : `/deals?view=${v.key}`)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs ${view === v.key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <v.icon className="h-3.5 w-3.5" />{v.label}
                </button>
              ))}
            </div>
            {view === "pipeline" && <>
            {needCount > 0 && (
              <span className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-400">{needCount} need{needCount === 1 ? "s" : ""} you</span>
            )}
            <Button onClick={() => setAdding((v) => !v)} size="sm">
              <Plus className="mr-1.5 h-4 w-4" /> New deal
            </Button>
            </>}
          </div>
        </div>

        {view === "documents" && <DocumentsView params={params} />}
        {view === "contracts" && <ContractsView params={params} />}
        {view === "pipeline" && <>

        {adding && (
          <Card>
            <CardContent className="space-y-3 p-4">
              <Input autoFocus placeholder="What is it? e.g. 1400 Harlan Blvd, Suite 200" value={title} onChange={(e) => setTitle(e.target.value)} />
              <div className="flex flex-wrap gap-1.5">
                {KINDS.map((k) => (
                  <button
                    key={k}
                    onClick={() => setKind(k)}
                    className={`rounded-full border px-3 py-1 text-xs ${kind === k ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-secondary"}`}
                  >
                    {KIND_LABEL[k]}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Button size="sm" disabled={!title.trim() || create.isPending} onClick={() => create.mutate({ title: title.trim(), kind: kind as never })}>
                  {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
              </div>
            </CardContent>
          </Card>
        )}

        {deals.isLoading && (
          // The board's own shape, empty: five columns, a card or two each.
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5" aria-busy>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-24 rounded-lg" />
                {i % 2 === 0 && <Skeleton className="h-24 rounded-lg" />}
              </div>
            ))}
          </div>
        )}

        {!deals.isLoading && !rows.length && (
          <Card>
            <CardContent className="p-6 text-center">
              <Building2 className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">No deals yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Start one here, or just tell the crew in chat and it will set it up.</p>
            </CardContent>
          </Card>
        )}

        {active.length > 0 && (
          // Scrolls sideways inside itself on a narrow screen; the page never does.
          <div className="-mx-4 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
            {/* An empty column still shows where a deal would go, but gives its width to the ones with deals in them. */}
            <div
              className="grid min-w-[680px] gap-3"
              style={{ /* parse-only: typed stage keys */ gridTemplateColumns: columns.map((c) => (active.some((d) => c.stages.includes(d.stage)) ? "minmax(150px, 1.4fr)" : "minmax(96px, 0.7fr)")).join(" ") }}
            >
              {columns.map((col) => {
                // parse-only: typed stage keys
                const list = active.filter((d) => col.stages.includes(d.stage));
                return (
                  <div key={col.key} className="min-w-0">
                    <h2 className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      {col.title} <span className="normal-case tracking-normal">· {list.length}</span>
                    </h2>
                    <div className="space-y-2">
                      {list.map((d) => <DealCard key={d.id} deal={d} onOpen={() => navigate(`/deals/${d.id}`)} />)}
                      {!list.length && <div className="rounded-lg border border-dashed border-border/60 p-3 text-center text-[11px] text-muted-foreground">None</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {recurring.length > 0 && (
          <div>
            <h2 className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              <Repeat className="h-3.5 w-3.5" /> Management · {recurring.length}
              <span className="normal-case tracking-normal">, these recur rather than close</span>
            </h2>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {recurring.map((d) => <DealCard key={d.id} deal={d} onOpen={() => navigate(`/deals/${d.id}`)} />)}
            </div>
          </div>
        )}

        {lost.length > 0 && (
          <div>
            <button onClick={() => setShowLost((s) => !s)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              {showLost ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />} Lost · {lost.length}
            </button>
            {showLost && (
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {lost.map((d) => <DealCard key={d.id} deal={d} onOpen={() => navigate(`/deals/${d.id}`)} />)}
              </div>
            )}
          </div>
        )}
        </>}
      </div>
    </DashboardLayout>
  );
}

/** A card says where the deal stands, not just what it is called. */
function DealCard({ deal, onOpen }: { deal: Deal; onOpen: () => void }) {
  const s = deal.summary;
  const waiting = waitingOn(deal);
  const line = s?.onTable
    ? `${s.onTable.name ?? (s.onTable.from === "them" ? "Their counter" : "Your offer")}${s.onTable.headline ? ` · ${s.onTable.headline}` : ""}`
    : s?.agreed
      ? `Agreed · ${s.agreed}`
      : s?.rounds
        ? "Terms recorded"
        : "No terms yet";
  return (
    <button
      onClick={onOpen}
      className={`block w-full rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-primary/40 ${waiting ? "border-l-2 border-l-amber-500/70 border-y-border border-r-border" : "border-border"}`}
    >
      <p className="line-clamp-2 break-words text-sm font-medium leading-snug text-foreground">{deal.title}</p>
      <p className="truncate text-[11px] text-muted-foreground">
        {KIND_LABEL[deal.kind] ?? deal.kind}{deal.side ? ` · ${deal.side}` : ""}
      </p>
      {/* The line that says where it stands must be read whole, never cut to "a d…". */}
      <p className={`mt-1 line-clamp-2 break-words text-xs leading-snug ${s?.onTable || s?.agreed ? "text-foreground/90" : "text-muted-foreground"}`}>{line}</p>
      {(waiting || (s?.toRead ?? 0) > 0) && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {waiting && s?.onTable && (
            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10.5px] text-amber-400">
              Reply waiting {daysSince(s.onTable.at) === 0 ? "· today" : `${daysSince(s.onTable.at)}d`}
            </span>
          )}
          {(s?.toRead ?? 0) > 0 && (
            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10.5px] text-primary">{s!.toRead} to read</span>
          )}
        </div>
      )}
    </button>
  );
}
