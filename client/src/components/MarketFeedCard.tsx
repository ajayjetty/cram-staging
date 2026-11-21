// What's happening near you, and what the crew can do about it.
//
// ONE ranked list, not tabs. The owner doesn't care that one row came from Eventbrite and
// the next from the Mercury News; they care that a networking night is in ten days and a
// café opened last week. Filters narrow that list, they don't split it into sources the
// owner has to sort for themselves.
//
// THE RULE THIS RENDERS: a card gets buttons only when there is someone we can actually
// reach. Everything else drops to a plain line under "also worth knowing", honest, still
// useful, and no button we can't honour. The canonical case is a touring band playing 200
// yards away: wonderful signal, no contact path, no button.
//
// Pressing a button sends its prompt to the crew and opens the assistant. It does NOT
// paste into the composer, a button that types for you and waits is a slower way to type.

import { useMemo, useState } from "react";
import { MoreButton } from "@/shell/MoreButton";
import { moreCount } from "@shared/moreLine";
import { useLocation } from "wouter";
import {
  Building2, CalendarDays, ExternalLink, Loader2, RefreshCw, Target, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

type Offer = { label: string; prompt: string; capability: string };
type PlanFit = {
  moveN: number; moveTitle: string; line: string; matched: string[];
  via: "words" | "prospect";
};
type Card = {
  id: number;
  kind: string;
  title: string;
  description: string | null;
  score: number;
  reason: string | null;
  url: string | null;
  entityName: string | null;
  actionable: boolean;
  distanceMiles: number | null;
  whenMs: number | null;
  source: string;
  linkKind: "source" | "place" | null;
  why: string;
  placeId: string | null;
  offers: Offer[];
  planFit: PlanFit | null;
};

type Filter = "all" | "plan" | "events" | "businesses" | "soon";

const SOURCE_LABEL: Record<string, string> = {
  eventbrite: "eventbrite.com",
  google_news: "local news",
  gdelt: "news",
  // ⚠️ "source", not "web search". Which engine found it is our plumbing, not the owner's
  // business, the label's only job is to say "this link is where the claim came from".
  perplexity: "source",
  chatgpt: "source",
  google_ai: "source",
  // Not "news", nobody reported it. Saying where it came from is the honest label.
  places: "spotted on the map",
};

/**
 * "in 10 days" / "3 days ago", the owner reads time, not timestamps.
 *
 * ⚠️ News used to render as a bare date ("4 Nov"), which is unreadable as age: a story from
 * LAST November looked like next week. Past items now say how long ago, and anything not
 * from this year carries its year, so no amount of squinting makes it look current.
 */
function whenLabel(kind: string, ms: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  const days = Math.round((ms - Date.now()) / 86_400_000);
  if (kind === "market_event") {
    if (days < 0) return "";
    if (days === 0) return "today";
    if (days === 1) return "tomorrow";
    return `in ${days} days`;
  }
  const ago = -days;
  if (ago <= 0) return "today";
  if (ago === 1) return "yesterday";
  if (ago < 14) return `${ago} days ago`;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, sameYear
    ? { day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" });
}

/**
 * "20 hours ago" / "3 days ago", how old the snapshot is, in the owner's words.
 *
 * Shown beside the refresh button once the snapshot is a day old, because nothing pulls
 * automatically any more. Without it the tile looks live when it's actually yesterday's,
 * and the owner has no reason to press the one button that would update it.
 */
function ageLabel(checked: Date | null): string {
  if (!checked) return "";
  const hrs = Math.floor((Date.now() - checked.getTime()) / 3_600_000);
  if (hrs < 1) return "just now";
  if (hrs === 1) return "1 hour ago";
  if (hrs < 24) return `${hrs} hours ago`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

function distLabel(mi: number | null): string {
  if (mi == null || !Number.isFinite(mi)) return "";
  if (mi < 1) return "under a mile";
  const n = Math.round(mi);
  return `${n} mile${n === 1 ? "" : "s"}`;
}

export default function MarketFeedCard() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<Filter>("all");

  // No polling and no background refresh: reading is free, pulling costs money, and the
  // owner decides when we spend it. The snapshot stands until they press refresh.
  // The top five and four; the "N more" tap reads every card (bug 5).
  const [all, setAll] = useState(false);
  const feed = trpc.dashboard.marketFeed.useQuery(all ? { all: true } : undefined, { placeholderData: (prev) => prev });
  const refresh = trpc.dashboard.refreshMarketFeed.useMutation({
    onSuccess: (r: any) => {
      utils.dashboard.marketFeed.invalidate();
      // Say what's on screen. "31 things nearby" over a list of five is the product
      // contradicting itself; the raw number is our business, not the owner's.
      if (r?.shown) toast.success(`${r.shown} worth acting on nearby.`);
      else if (r?.found) toast.info("Checked, nothing worth acting on yet.");
      else toast.info("Nothing new nearby just now.");
    },
    onError: () => toast.error("Couldn't check just now."),
  });
  const dismiss = trpc.dashboard.dismissOpportunity.useMutation({
    onSuccess: () => utils.dashboard.marketFeed.invalidate(),
  });

  const actionable: Card[] = feed.data?.actionable ?? [];
  const alsoWorth: Card[] = feed.data?.alsoWorthKnowing ?? [];
  const more = moreCount(feed.data?.actionableTotal ?? actionable.length, actionable.length) + moreCount(feed.data?.alsoTotal ?? alsoWorth.length, alsoWorth.length);

  const shown = useMemo(() => {
    const soon = (c: Card) =>
      c.whenMs != null && c.whenMs - Date.now() < 14 * 86_400_000 && c.whenMs > Date.now();
    return actionable.filter((c) =>
      filter === "all" ? true
        : filter === "plan" ? !!c.planFit
        : filter === "events" ? c.kind === "market_event"
        : filter === "businesses" ? c.kind !== "market_event"
        : soon(c));
  }, [actionable, filter]);

  const planCount = actionable.filter((c) => c.planFit).length;

  /**
   * No collapse and no "show more". This sits beside the crew's work, so the tile stands only
   * about one card tall and scrolls internally, the owner sees one at rest and reveals the
   * rest (and the "also worth knowing" half) by scrolling the box, never by clicking.
   */

  /**
   * Where a button goes.
   *
   * ⚠️ NOT everything belongs in the assistant. "Offer a perk" sent a chat message that
   * created an offer, and the owner couldn't tell what it had done or where it had gone -
   * proposing something to a nearby business is co-marketing, and co-marketing has its own
   * page with the partner list, their verified contact details and the proposal flow.
   * Routing it there means the button lands on a screen that shows the business, rather
   * than a conversation that describes it.
   *
   * Everything else still starts a turn, because drafting an email or a post genuinely IS
   * the assistant's job.
   */
  const act = (offer: Offer, card: Card) => {
    if (offer.capability === "offer_perk" && card.placeId) {
      const q = new URLSearchParams({ place: card.placeId, name: card.entityName ?? "" });
      navigate(`/co-marketing?${q.toString()}`);
      return;
    }
    navigate(`/assistant?ask=${encodeURIComponent(offer.prompt)}`);
  };

  const checked = feed.data?.checkedAt ? new Date(feed.data.checkedAt) : null;
  // ⚠️ Three states, not two. The first-ever check runs in the background for a minute or
  // so, and during it the card said "Checking…" in the header while the body declared
  // "Nothing nearby worth acting on yet", a contradiction, and the second half reads as a
  // verdict we hadn't reached. "Nothing found" may only be claimed AFTER a completed check.
  // Only a refresh the OWNER started can be in flight now, nothing runs behind the page.
  const checking = refresh.isPending;
  const empty = !feed.isLoading && !checking && !actionable.length && !alsoWorth.length;
  const stillChecking = !feed.isLoading && checking && !actionable.length && !alsoWorth.length;

  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">What's happening near you</h3>
          <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
            {refresh.isPending
              ? "Checking…"
              : checked
                ? `Checked ${checked.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
                : "Not checked yet"}
            {/* Say what we're looking FOR, not just when we looked. The searches are aimed
                at the active plan, and an owner who can't see that reads the tile as
                generic local news. */}
            {feed.data?.aimedAt && (
              <span className="text-primary"> · aimed at “{feed.data.aimedAt}”</span>
            )}
          </p>
        </div>
        {/* The nudge lives NEXT to the button, not in the header line, so the prompt and
            the thing that acts on it are one gesture apart. Only once it's worth saying. */}
        <div className="flex items-center gap-1.5 shrink-0">
          {feed.data?.stale && !refresh.isPending && (
            <span className="text-[11px] text-primary/90 hidden sm:inline">
              {checked ? `Checked ${ageLabel(checked)}, refresh for what's new` : "Refresh to look around"}
            </span>
          )}
          <Button
            size="sm" variant="ghost" className="h-7 px-2 text-xs shrink-0"
            disabled={refresh.isPending}
            title={checked ? `Last checked ${ageLabel(checked)}` : "Never checked"}
            onClick={() => refresh.mutate()}
          >
            {refresh.isPending
              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
              : <RefreshCw className="w-3.5 h-3.5" />}
          </Button>
        </div>
      </div>

      {/* Chips narrow the one list. Only rendered when there's enough to be worth narrowing -
          a filter bar over two items is furniture. */}
      {actionable.length > 2 && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {([
            ["all", "All"],
            // Only offered when something actually fits, a filter that always empties the
            // list teaches the owner the plan link doesn't work.
            ...(planCount ? [["plan", `Fits your plan (${planCount})`] as const] : []),
            ["events", "Events"], ["businesses", "Businesses"], ["soon", "Next 2 weeks"],
          ] as const)
            .map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key as Filter)}
                className={`text-[11px] px-2.5 py-1 rounded-md border transition-colors ${
                  filter === key
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
        </div>
      )}

      {feed.isLoading && (
        <p className="text-xs text-muted-foreground py-6 text-center">Looking around your area…</p>
      )}

      {/* ⚠️ The WHOLE tile has to look busy, not just the header.
          Pressing refresh changed one word in the subheading to "Checking…" while the list
          underneath sat there showing yesterday's cards, so the owner watched a screen
          that appeared to have finished, with no sign anything was happening, for the
          minute the pull actually takes. The list is dimmed and frozen while we check,
          which reads as "these are about to change" rather than "these are the answer". */}
      {checking && !stillChecking && (
        <p className="text-xs text-primary py-2 text-center inline-flex items-center justify-center gap-1.5 w-full">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Checking for what's new, this takes a minute.
        </p>
      )}

      {/* A check takes a minute or two (news queries + Places lookups). Say that, and say
          what to do, never a verdict mid-check. */}
      {stillChecking && (
        <p className="text-xs text-muted-foreground py-6 text-center">
          Looking around your area, this takes a minute or two.
        </p>
      )}

      {/* ⚠️ Two different empties, and they must not read the same. Nothing pulls
          automatically now, so a tile with no snapshot has NOT concluded there's nothing
          nearby, it hasn't looked yet, and the owner is the one who starts it. */}
      {empty && (
        <p className="text-xs text-muted-foreground py-6 text-center">
          {checked
            ? "Nothing nearby worth acting on right now. Press refresh to look again."
            : "Press refresh to see what's happening near you."}
        </p>
      )}

      <div className={`space-y-2 max-h-[13rem] overflow-y-auto pr-1 transition-opacity ${checking ? "opacity-40 pointer-events-none" : ""}`}>
        {shown.map((c) => (
          <div key={c.id} className="group rounded-lg border border-border/60 bg-background/40 p-3">
            <div className="flex items-start gap-2.5">
              {c.kind === "market_event"
                ? <CalendarDays className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                : <Building2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />}
              <div className="flex-1 min-w-0">
                <div className="flex items-start gap-2">
                  <p className="text-sm font-medium text-foreground leading-snug flex-1">{c.title}</p>
                  <button
                    type="button"
                    aria-label="Not useful"
                    className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground shrink-0"
                    onClick={() => dismiss.mutate({ id: c.id })}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Why it's here, from the scorer, never a generated sentence. */}
                {(c.entityName || c.distanceMiles != null || c.whenMs) && (
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {[
                      c.entityName ? `${c.entityName}` : "",
                      distLabel(c.distanceMiles),
                      whenLabel(c.kind, c.whenMs),
                    ].filter(Boolean).join(" · ")}
                  </p>
                )}

                {/* THE PLAN LINK, said out loud.
                    Without this the feed is aimed at the strategy only inside a search
                    query the owner never sees, so a plan-relevant story looks identical
                    to a random one, and the connection may as well not exist. */}
                {c.planFit && (
                  <p className={`text-[11px] mt-1.5 inline-flex items-center gap-1 ${
                    // A story genuinely about the plan's subject earns the accent colour; a
                    // "right shape of thing" match is weaker evidence and is drawn quieter,
                    // so the strong claim never borrows the weak one's confidence.
                    c.planFit.via === "words"
                      ? "text-primary font-medium"
                      : "text-muted-foreground"
                  }`}>
                    <Target className="w-3 h-3 shrink-0" />
                    {c.planFit.line}
                  </p>
                )}

                {/* ONE explanation. Written by the server against THIS business, see
                    marketAim.whyItMatters. Never clamped: it is two short sentences by
                    construction, and a reason cut off mid-word is worse than no reason. */}
                {c.why && (
                  <p className="text-xs text-foreground/70 mt-1.5 leading-snug">{c.why}</p>
                )}
                {/* ⚠️ Only when it genuinely ADDS something.
                    Three lines used to stack up on one card, the plan badge, a built
                    sentence, and the engine's own summary, all saying the same thing, with
                    the last one truncated. The summary IS the why-line for live-search
                    finds, so this now only fires for a news article's own snippet. */}
                {c.description && c.description !== c.why && (
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{c.description}</p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                  {c.offers.map((o, i) => (
                    <Button
                      key={o.prompt}
                      size="sm"
                      variant={i === 0 ? "default" : "outline"}
                      className="h-7 text-[11px] px-2.5"
                      title={o.capability === "offer_perk" && c.placeId
                        ? `Open co-marketing for ${c.entityName ?? "this business"}`
                        : o.prompt}
                      onClick={() => act(o, c)}
                    >
                      {o.label}
                    </Button>
                  ))}
                  {c.url && (
                    <a
                      href={c.url} target="_blank" rel="noreferrer"
                      className="ml-auto text-[10px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      {/* Say where it goes. "local news" over a Google Maps listing would
                          be a small lie, and this link exists to be trusted. */}
                      {c.linkKind === "place" ? "See the listing" : SOURCE_LABEL[c.source] ?? c.source}
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
        {/* The honest half, nearby items with nobody to contact, so no buttons. It lives
            INSIDE the scroll box now, so scrolling reveals it too: no "show more" click, and
            nothing hidden behind one. */}
        {!!alsoWorth.length && (
          <div className="pt-3 border-t border-border/60">
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground mb-2">
              Also worth knowing ({alsoWorth.length}), no one we can reach
            </p>
            <div className="space-y-1.5">
              {alsoWorth.map((c) => (
                <p key={c.id} className="text-xs text-muted-foreground leading-snug">
                  {c.title}
                  {c.url && (
                    <a href={c.url} target="_blank" rel="noreferrer" className="ml-1.5 text-[10px] hover:text-foreground">
                      <ExternalLink className="w-3 h-3 inline" />
                    </a>
                  )}
                  {/* ⚠️ These rows were TITLE ONLY, and that's where every live-search find
                      lands (nobody to contact, so no buttons). So the most useful sentence
                      we have, "reach out about team offsites and lunch-and-learn
                      workshops", was being thrown away precisely where the owner needed it
                      to judge whether the item was worth their time. */}
                  {c.why && (
                    <span className="block text-[11px] text-foreground/70 mt-0.5">{c.why}</span>
                  )}
                  {c.planFit?.via === "words" && (
                    <span className="block text-[10px] text-primary/80 mt-0.5">{c.planFit.line}</span>
                  )}
                </p>
              ))}
            </div>
          </div>
        )}
        <MoreButton n={more} busy={all && feed.isFetching} onClick={() => setAll(true)} className="text-muted-foreground" />
      </div>
    </div>
  );
}
