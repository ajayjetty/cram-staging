/**
 * One deal: where it stands, what to do next, and everything filed against it.
 *
 * The negotiation is the part the trade asked for by name: after four or five rounds you
 * want to know what was last agreed without going back through fifty emails. So the top of
 * the page answers exactly two questions, side by side, and never blurs them:
 *
 *   LAST AGREED  , the accepted round, complete (terms nobody restated carry forward).
 *   ON THE TABLE , the newest round nobody has accepted, with what moved from the agreed
 *                   terms struck through, and the three things a broker does next.
 *
 * A counter nobody accepted is the latest thing that happened and is precisely not what was
 * agreed. Showing the newest round as the answer would be a confident, readable, wrong
 * summary of the deal, which is what this page used to risk, one flat list at a time.
 *
 * Documents and people sit under it because they are what the next step is made of: the
 * addendum to open, the flyer with a wording flag, who the counter came from.
 */
import { isEndedStage, stageLabel } from "@shared/dealStage";
import { DEAL_KIND_KEYS, dealKindSaid } from "@shared/dealWords";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { trpc } from "@/lib/trpc";
import {
  ArrowLeft, Check, ChevronDown, ChevronUp, FileText, Image as ImageIcon, MapPin, Plus, ShieldAlert,
  StickyNote, Users,
} from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { newDocumentLink } from "@shared/newDocument";
import { toast } from "sonner";
import { acceptedDay, type Track } from "@/shell/dealPanel";
import { DEAL_PART_SAID } from "@/shell/dealParts";
import { wholeLine, wholeRows, type RecordShown } from "@/lib/recordWhole";

type Terms = Record<string, string | undefined>;
/** A round's name inside a sentence: "On the table · their opening offer". */
// parse-only: punctuation trimmed for display
const lower = (s: string) => s.replace(/^./, (c) => c.toLowerCase());

type Round = {
  id: number; version: number; status: string; authoredBy: string; at: string;
  terms: Terms; changes: Array<{ field: string; label?: string; from: string | null; to: string | null; removed?: boolean }>;
  note?: string | null;
  /** What the round is called, in the chat's own words: "Your asking rent", "Their opening offer" (Bug 301). */
  name?: string;
};
type Doc = { key: string; title: string; kind: string; at: string; url: string | null; status: string | null; flags: number };

/** A deal's kind as the screen says it: the one list (shared/dealWords.ts), its first letter raised. */
const KIND_LABEL: Record<string, string> = Object.fromEntries(DEAL_KIND_KEYS.map((k) => [k, dealKindSaid(k) ?? k]));

// parse-only: our own key or enum shown as words, or words back to the key
const humanize = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const daysSince = (at: string) => Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000));

export default function DealDetailPage({ id }: { id: number }) {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showAllDocs, setShowAllDocs] = useState(false);
  const q = trpc.deals.get.useQuery({ id }, { refetchInterval: 30000 });
  const accept = trpc.deals.acceptTerms.useMutation({
    // A lost deal is reopened by agreeing a round, and the toast says so (Bug 306).
    onSuccess: (r) => { utils.deals.get.invalidate({ id }); utils.deals.list.invalidate(); const said = (r as { said?: string }).said; toast.success(said ? `Marked as agreed. ${said}` : "Marked as agreed"); },
    onError: (e) => toast.error(e.message),
  });
  const setStage = trpc.deals.setStage.useMutation({
    // On a listing a signing does more than move the stage: what else it did is said here too.
    onSuccess: (r) => { utils.deals.get.invalidate({ id }); utils.deals.list.invalidate(); const also = (r as { also?: string[] }).also ?? []; if (also.length) toast.message(also.join(" ")); },
    onError: (e) => toast.error(e.message),
  });
  // The deal's own stage list (server dealStages.ts): moved from here, it is kept as his move.
  const setTrackStage = trpc.deals.setTrackStage.useMutation({
    onSuccess: (r) => { utils.deals.get.invalidate({ id }); toast.success(r.same ? `Already at ${r.stage}.` : `Moved to ${r.stage}.${r.next ? ` Next is ${r.next}.` : ""}`); },
    onError: (e) => toast.error(e.message),
  });
  const [trackOpen, setTrackOpen] = useState(false);

  if (q.isLoading) {
    // The page's own shape, empty: back link, title block, stage bar, the four cards.
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6" aria-busy>
          <Skeleton className="h-4 w-16" />
          <div className="space-y-2">
            <Skeleton className="h-8 w-72 max-w-full" />
            <Skeleton className="h-4 w-48 max-w-full" />
          </div>
          <Skeleton className="h-1.5 w-full" />
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-56 rounded-xl" />
            <Skeleton className="h-56 rounded-xl" />
          </div>
        </div>
      </DashboardLayout>
    );
  }
  if (q.error || !q.data) {
    return (
      <DashboardLayout>
        <div className="p-6">
          <p className="text-sm text-muted-foreground">That deal is gone.</p>
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => navigate("/deals")}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Back to deals
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  const data = q.data as unknown as {
    deal: { id: number; title: string; kind: string; side: string | null; stage: string };
    /** `said`: each of the building's facts as the display projection says it, by fact (server/entities/display.ts saidOf). */
    /** `shown`: the building whole as the server's display says it (server displayLinks.ts shownOf): every fact by its label. */
    property: { address: string; city?: string | null; state?: string | null; shown?: RecordShown | null } | null;
    stages: string[];
    /** `shown`: each person whole as the server's display says it (server records/shown.ts); the page lists it. */
    parties: Array<{ id: number; name: string; role: string; isPrimary: boolean; shown?: RecordShown | null }>;
    timeline: Round[];
    /** Rounds undone, kept and marked withdrawn: the history only, never live; absent from an older server. */
    withdrawn?: Array<{ id: number; version: number; authoredBy: string; at: string }>;
    lastAgreed: { version: number; name?: string | null; terms: Terms; at: string; acceptedOn?: string | null } | null;
    labels?: Record<string, string>;
    documents?: Doc[];
    notes?: Array<{ id: number; body: string }>;
    track?: (Track & { history?: Array<{ label: string; line: string }> }) | null;
    /** His status for the deal as kept, said beside the stage (server router.ts deals.get statusSaid); absent from an older server. */
    statusSaid?: string | null;
  };
  const track = data.track ?? null;
  const { deal, property, parties, timeline, stages, lastAgreed } = data;
  const labels = data.labels ?? {};
  const label = (k: string) => labels[k] ?? humanize(k);
  const documents = data.documents ?? [];
  const notes = data.notes ?? [];
  // What moved between the people on the deal, newest first (New feature 74).
  const between = (data as { between?: Array<{ on: string; line: string; owed: boolean }> }).between ?? [];
  // Unreadable just now (the server's `notRead`): said in the card's place, never drawn as a deal on which nothing moved.
  // parse-only: membership in a typed list of ids, keys or enum values
  const betweenNotRead = ((data as { notRead?: string[] }).notRead ?? []).includes("between");

  // timeline is newest first. "On the table" is the newest round only if it is newer than
  // what was agreed and nobody has accepted it.
  const latest = timeline[0];
  // A declined or superseded round is closed: not on the table (Flow 2, 10-06).
  const onTable = latest && latest.status !== "accepted" && latest.status !== "declined" && latest.status !== "superseded" && (!lastAgreed || latest.version > lastAgreed.version) ? latest : null;
  const waitingDays = onTable?.authoredBy === "them" ? daysSince(onTable.at) : null;
  const stageIdx = Math.max(0, stages.indexOf(deal.stage));
  const where = property?.address ?? deal.title;
  const ask = (sentence: string) => navigate(`/assistant?ask=${encodeURIComponent(sentence)}`);

  const subtitle = [
    KIND_LABEL[deal.kind] ?? humanize(deal.kind),
    deal.side ? `acting for the ${deal.side}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
        <button onClick={() => navigate("/deals")} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Deals
        </button>

        {/* ── Header + stage ─────────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-foreground">{deal.title}</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {waitingDays != null && (
              <span className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-400">
                {onTable?.name ?? "Their counter"} · waiting {waitingDays === 0 ? "since today" : `${waitingDays}d`}
              </span>
            )}
            <span className="rounded-md bg-secondary px-2 py-1 text-xs capitalize text-foreground">{stageLabel(deal.kind, deal.stage)}</span>
            {/* Its space leased or taken off the market, beside the stage (the owner 10-24). */}
            {(data as { spaceGone?: string | null }).spaceGone && <span className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-400">Flag: {(data as { spaceGone?: string | null }).spaceGone}</span>}
            {data.statusSaid && <span className="text-xs text-muted-foreground">Status: <span className="text-foreground">{data.statusSaid}</span></span>}
          </div>
        </div>
        {/* The stage, as a track you can click. Moving a deal along is the most common edit. */}
        <div>
          <div className="flex gap-1">
            {stages.map((s, i) => (
              <button
                key={s}
                title={/* parse-only: our own key or enum shown as words, or words back to the key */ `Move to ${s.replace(/_/g, " ")}`}
                onClick={() => s !== deal.stage && setStage.mutate({ id, stage: s })}
                className={`h-1.5 flex-1 rounded-full transition-colors ${i <= stageIdx ? "bg-primary" : "bg-border hover:bg-muted-foreground/40"}`}
              />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
            <span className="capitalize">{stageLabel(deal.kind, stages[0] ?? "")}</span>
            <span className="capitalize">{stageLabel(deal.kind, stages[stages.length - 1] ?? "")}</span>
          </div>
        </div>

        {/* ── Its own stages: every step of this kind of deal, the current one marked, the next named ── */}
        {track && (
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Stages · {track.label}</p>
              <p className="text-xs text-muted-foreground">
                {track.current ? <>Now <span className="text-foreground">{track.current.label}</span></> : "Not set yet"}
                {track.next ? <> · next {track.next.label}</> : track.current ? " · the last stage" : null}
              </p>
            </div>
            <ol className="flex flex-wrap gap-1.5">
              {track.steps.map((st, i) => (
                <li key={st.key}>
                  <button
                    type="button"
                    // Each stage's moves, with their reasons, on hover. A click moves it there, back or forward.
                    title={[st.state === "now" ? "Current stage" : `Move to ${st.label}`, ...st.moves].join("\n")}
                    disabled={setTrackStage.isPending || st.state === "now"}
                    onClick={() => setTrackStage.mutate({ id, stage: st.key })}
                    className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                      st.state === "now" ? "border-primary bg-primary text-primary-foreground"
                        : st.state === "done" ? "border-primary/40 text-foreground hover:bg-secondary"
                          : st.state === "next" ? "border-dashed border-primary/60 text-foreground hover:bg-secondary"
                            : "border-border text-muted-foreground hover:bg-secondary"
                    }`}
                  >
                    {i + 1}. {st.label}
                  </button>
                </li>
              ))}
            </ol>
            {(track.history?.length ?? 0) > 0 && (
              <div className="mt-2">
                <button type="button" onClick={() => setTrackOpen((v) => !v)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                  {trackOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />} Why it moved ({track.history!.length})
                </button>
                {trackOpen && (
                  <ul className="mt-1.5 space-y-1 text-xs">
                    {track.history!.slice().reverse().map((h, i) => (
                      <li key={i} className="text-muted-foreground"><span className="text-foreground">{h.label}</span> · {h.line}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        )}

        {/* ── Where it stands ────────────────────────────────────────────────── */}
        <div className="grid gap-3 md:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-4">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {/* The date is the day the round was entered here, never a date of the deal, and says so (Bug 433). */}
              Last agreed{lastAgreed ? ` · ${lower(lastAgreed.name ?? `Round ${lastAgreed.version}`)}` : ""}{lastAgreed?.at && !Number.isNaN(new Date(lastAgreed.at).getTime()) ? (acceptedDay(lastAgreed.acceptedOn) ? ` · accepted ${acceptedDay(lastAgreed.acceptedOn)} (entered ${new Date(lastAgreed.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : ` · entered as agreed on ${new Date(lastAgreed.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`) : ""}
            </p>
            {lastAgreed ? (
              <TermGrid terms={lastAgreed.terms} label={label} />
            ) : (
              // A closed or lost deal says where it ended, never "nothing agreed yet" (the test lane's Flow 2, 10-14).
              <p className="text-sm text-muted-foreground">{isEndedStage(deal.stage) ? `${stageLabel(deal.kind, deal.stage)}: no round on this deal is marked agreed.` : "Nothing agreed yet. Anything below is a proposal until someone accepts it."}</p>
            )}
          </section>

          <section className={`rounded-xl border bg-card p-4 ${onTable ? "border-amber-500/40" : "border-border"}`}>
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              On the table{onTable ? ` · ${lower(onTable.name ?? (onTable.authoredBy === "them" ? "Their counter" : "Your offer"))}` : ""}
            </p>
            {onTable ? (
              <>
                <TermGrid terms={onTable.terms} label={label} against={lastAgreed?.terms} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" className="h-8 text-xs" disabled={accept.isPending} onClick={() => accept.mutate({ id: onTable.id })}>
                    <Check className="mr-1.5 h-3.5 w-3.5" /> Accept
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => ask(`I want to counter on ${where}.`)}>
                    Counter
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => ask(`I want to draft an addendum for ${where}.`)}>
                    Draft addendum
                  </Button>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {timeline.length ? "Nothing open, the latest round is the agreed one." : "No rounds yet."}
                </p>
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => navigate(`/assistant?draft=${encodeURIComponent(`Record terms on ${where}: `)}&hint=${encodeURIComponent(`Record terms on ${where}: $3.50 NNN, 5 years, 3 months free`)}`)}>
                  Record terms
                </Button>
              </div>
            )}
          </section>
        </div>

        {/* ── Documents · People ─────────────────────────────────────────────── */}
        <div className="grid gap-3 md:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-4">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-medium text-foreground"><FileText className="h-4 w-4 text-muted-foreground" /> Documents</h2>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-7 px-2 text-xs"><Plus className="mr-1 h-3.5 w-3.5" /> Make</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => ask(`Draft a letter of intent for ${where} from the agreed terms.`)}>Letter of intent</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => ask(`I want to draft an addendum for ${where}.`)}>Addendum</DropdownMenuItem>
                  {/* The documents desk, not chat: sent to chat, "make a property flyer for 88
                      Market St" was read as an EVENT flyer and asked for a start time and a
                      ticket price. The desk knows what a property flyer is. */}
                  <DropdownMenuItem onClick={() => navigate(newDocumentLink("flyer", where))}>Property flyer</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {documents.length ? (
              <ul className="divide-y divide-border/60">
                {(showAllDocs ? documents : documents.slice(0, 5)).map((d) => {
                  const Icon = d.flags ? ShieldAlert : d.kind === "flyer" ? ImageIcon : FileText;
                  return (
                    <li key={d.key}>
                      <button
                        disabled={!d.url}
                        onClick={() => d.url && window.open(d.url, "_blank", "noopener")}
                        className="flex w-full items-center gap-2 py-2 text-left text-sm disabled:cursor-default"
                      >
                        <Icon className={`h-4 w-4 shrink-0 ${d.flags ? "text-amber-400" : "text-muted-foreground"}`} />
                        <span className={`min-w-0 flex-1 truncate ${d.url ? "text-foreground hover:underline" : "text-muted-foreground"}`}>{d.title}</span>
                        {/* Two addenda share a title; the date is how you tell them apart. */}
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {new Date(d.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        </span>
                        {d.flags > 0 ? (
                          <span className="shrink-0 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-400">{d.flags} wording issue{d.flags === 1 ? "" : "s"}</span>
                        ) : d.status ? (
                          <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">{d.status}</span>
                        ) : !d.url ? (
                          <span className="shrink-0 text-[11px] text-muted-foreground">no file kept</span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-2 text-sm text-muted-foreground">Nothing made for this deal yet.</p>
            )}
            {documents.length > 5 && (
              <button onClick={() => setShowAllDocs((s) => !s)} className="mt-1 text-xs text-primary hover:underline">
                {showAllDocs ? "Show fewer" : `Show all ${documents.length}`}
              </button>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-4">
            <h2 className="mb-1 flex items-center gap-1.5 text-sm font-medium text-foreground"><Users className="h-4 w-4 text-muted-foreground" /> People</h2>
            {parties.length ? (
              <ul className="divide-y divide-border/60">
                {parties.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 py-2 text-sm">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-medium text-primary">
                      {p.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1 text-foreground">
                      <span className="block truncate">{p.name}</span>
                      {/* The person whole, every fact by its label as the server's display says it (the owner's order, 10-20). */}
                      {wholeLine(p.shown) ? <span className="block whitespace-pre-wrap break-words text-xs text-muted-foreground">{wholeLine(p.shown)}</span> : null}
                    </span>
                    <span className="shrink-0 text-xs capitalize text-muted-foreground">{p.role}{p.isPrimary === true ? " · primary" : p.isPrimary == null ? " · primary not set" : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-2 text-sm text-muted-foreground">Nobody recorded on this deal yet.</p>
            )}
            {between.length > 0 && (
              <div className="mt-2 border-t border-border/60 pt-2">
                <h3 className="mb-1 text-xs font-medium text-foreground">Between the parties</h3>
                <ul className="space-y-1">
                  {between.map((b, i) => (
                    <li key={i} className={`text-xs ${b.owed ? "text-foreground" : "text-muted-foreground"}`}>{b.line}</li>
                  ))}
                </ul>
              </div>
            )}
            {between.length === 0 && betweenNotRead && (
              <div className="mt-2 border-t border-border/60 pt-2">
                <h3 className="mb-1 text-xs font-medium text-foreground">Between the parties</h3>
                <p className="text-xs text-muted-foreground">{DEAL_PART_SAID.between}. Try again in a moment.</p>
              </div>
            )}
            {notes.length > 0 && (
              <div className="mt-2 space-y-1.5 border-t border-border/60 pt-2">
                {notes.map((n) => (
                  <p key={n.id} className="flex gap-1.5 text-xs text-muted-foreground">
                    <StickyNote className="mt-0.5 h-3 w-3 shrink-0" /> <span>{n.body}</span>
                  </p>
                ))}
              </div>
            )}
          </section>
        </div>

        {property && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" />
            {/* The stored address often already ends in the city; don't say it twice. */}
            {[property.address, property.city, property.state]
              // parse-only: display: an address part is not printed twice
              .filter((part, i) => part && (i === 0 || !property.address.toLowerCase().includes(String(part).toLowerCase())))
              .join(", ")}
          </p>
        )}
        {/* The building whole, every fact by its label as the server's display says it (the owner's order, 10-20). */}
        {property?.shown && wholeRows(property.shown).length > 0 && (
          <section className="rounded-xl border border-border bg-card p-4">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {wholeRows(property.shown).map((r, i) => (
                <div key={i} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{r.name}</dt>
                  <dd className="whitespace-pre-wrap break-words text-foreground">{r.meta}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {/* ── Every round, collapsed. The answer is above; this is the record. ── */}
        {(timeline.length > 0 || (data.withdrawn ?? []).length > 0) && (
          <section className="rounded-xl border border-border bg-card">
            <button onClick={() => setHistoryOpen((o) => !o)} className="flex w-full items-center justify-between p-4 text-sm font-medium text-foreground">
              <span>Negotiation history ({timeline.length})</span>
              {historyOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
            </button>
            {historyOpen && (
              <ol className="space-y-3 border-t border-border/60 p-4">
                {timeline.map((v) => (
                  <li key={v.id} className="rounded-lg border border-border/60 p-3">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-foreground">
                        {v.name ?? `Round ${v.version}`}
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          {v.name ? "" : `${v.authoredBy === "them" ? "from them" : "from us"} · `}entered {new Date(v.at).toLocaleDateString()}
                        </span>
                      </p>
                      <span className={`rounded-md px-2 py-0.5 text-[11px] ${v.status === "accepted" ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground"}`}>
                        {v.status}
                      </span>
                    </div>
                    {/* Only what MOVED. A term nobody restated is not a change, and old rounds
                        that recorded that silence as "→ null" are not shown as removals. */}
                    <ul className="space-y-0.5">
                      {v.changes.filter((c) => c.to != null || c.removed).map((c, i) => (
                        <li key={i} className="text-xs text-foreground">
                          <span className="text-muted-foreground">{label(c.field)}:</span>{" "}
                          {c.removed ? (
                            <><span className="line-through opacity-60">{c.from}</span> <span className="font-medium">dropped</span></>
                          ) : (
                            <>{c.from != null && <span className="mr-1 line-through opacity-60">{c.from}</span>}<span className="font-medium">{c.to}</span></>
                          )}
                        </li>
                      ))}
                      {!v.changes.some((c) => c.to != null || c.removed) && (
                        <li className="text-xs text-muted-foreground">Nothing moved from the round before.</li>
                      )}
                    </ul>
                    {v.note && <p className="mt-1.5 text-xs italic text-muted-foreground">{v.note}</p>}
                  </li>
                ))}
                {/* A round undone is kept, said as withdrawn: never live, never agreed (the owner's rule 5, 10-15). */}
                {[...(data.withdrawn ?? [])].sort((a, b) => b.version - a.version).map((w) => (
                  <li key={`withdrawn-${w.id}`} className="rounded-lg border border-dashed border-border/60 p-3 opacity-70">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-foreground">
                        Round {w.version}
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          {w.authoredBy === "them" ? "from them" : "from us"} · entered {new Date(w.at).toLocaleDateString()}
                        </span>
                      </p>
                      <span className="rounded-md bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground">Withdrawn</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">Undone. Kept here, no longer on the deal.</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
    </DashboardLayout>
  );
}

/**
 * Terms as a two-column list. With `against`, a value that differs from the agreed one shows
 * the agreed value struck through beside it, so the move is read, not worked out.
 */
function TermGrid({ terms, label, against }: { terms: Terms; label: (k: string) => string; against?: Terms }) {
  const entries = Object.entries(terms ?? {}).filter(([, v]) => v != null && String(v).trim() !== "");
  // A term that was agreed and is gone from what's on the table was DROPPED. Leaving it out
  // of the list made a removal look like nothing happened, the one change a broker most
  // needs to see before accepting.
  const dropped = against
    ? Object.entries(against).filter(([k, v]) => v != null && String(v).trim() !== "" && !(k in (terms ?? {})))
    : [];
  if (!entries.length && !dropped.length) return <p className="text-sm text-muted-foreground">No terms recorded.</p>;
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {dropped.map(([k, v]) => (
        <div key={`dropped-${k}`} className="contents">
          <dt className="text-muted-foreground">{label(k)}</dt>
          <dd className="min-w-0 break-words">
            <span className="mr-1.5 text-muted-foreground line-through">{v}</span>
            <span className="font-medium text-amber-400">dropped</span>
          </dd>
        </div>
      ))}
      {entries.map(([k, v]) => {
        const before = against?.[k];
        const moved = against && before != null && String(before).trim() !== String(v).trim();
        const isNew = against && before == null;
        return (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{label(k)}</dt>
            <dd className="min-w-0 break-words text-foreground">
              {moved && <span className="mr-1.5 text-muted-foreground line-through">{before}</span>}
              <span className={moved || isNew ? "font-medium" : ""}>{v}</span>
              {against && !moved && !isNew && <span className="ml-1.5 text-xs text-muted-foreground">(unchanged)</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
