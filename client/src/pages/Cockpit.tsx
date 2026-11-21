import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import OpenWorkCard from "@/components/OpenWorkCard";
import ReviewQueueCard from "@/components/ReviewQueueCard";
import PrioritiesCard from "@/components/PrioritiesCard";
import WinbackCard from "@/components/WinbackCard";
import MarketFeedCard from "@/components/MarketFeedCard";
import StandingCard from "@/components/StandingCard";
import { ConfirmSendModal, type PendingConfirmation } from "@/components/ConfirmSendModal";
import { prefetchFeedLink, openFeedLink } from "@/lib/feedNav";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { useSpeechToText, speak, stopSpeaking, ttsSupported } from "@/hooks/useVoice";
import {
  Mic, Send, Loader2, Volume2, VolumeX, Sparkles, ArrowRight,
  MessageSquare, ChevronRight, Check,
} from "lucide-react";
import { industryProfile } from "@/lib/industryProfile";
import { AnalyticsCard } from "@/components/AnalyticsCard";
import { TextShimmer } from "@/components/motion/text-shimmer";
import { Reveal } from "@/components/motion/reveal";
import { TextEffect } from "@/components/motion/text-effect";
import { GlowEffect } from "@/components/motion/glow-effect";
import { WorkingBar } from "@/components/motion/working-bar";
import Goals from "@/components/Goals";
import { AttachButton, AttachmentChip, useChatAttachment } from "@/components/ChatAttachment";
import { Button } from "@/components/ui/button";

const USER_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Where a recent-activity item links to: by the agent that produced it, else the assistant.
function routeForFeed(f: any): string {
  const byAgent: Record<string, string> = {
    marketer: "/marketer", reputation: "/reputation", geo_seo: "/geo-seo",
    microsites: "/microsites", paid_ads: "/paid-ads",
    receptionist: "/appointments", web_assistant: "/web-assistant", social: "/social-media",
  };
  if (f?.agentType && byAgent[f.agentType]) return byAgent[f.agentType];
  // Never by a word in the content (the owner's rule 14, 10-16): with no agent on the item, the assistant.
  return "/assistant";
}

// Human label for a destination route, shown on each activity row so the owner sees
// where a click goes before they take it.
const ROUTE_LABEL: Record<string, string> = {
  "/marketer": "Marketer", "/reputation": "Reputation", "/social-media": "Social",
  "/geo-seo": "GEO", "/appointments": "Appointments", "/receptionist": "Calls",
  "/microsites": "Microsites", "/co-marketing": "Co-marketing", "/design": "Design",
  "/contacts": "Contacts", "/assistant": "Assistant", "/web-assistant": "Web assistant",
  "oj:gameplan": "Game plan",
};

// A clean "City, Region" from a free-form address for the greeting, drops the
// street line and strips postcode-ish tokens, so "103-104 Upper St, London N1 1QN,
// UK" → "London, UK" and "650 California St, San Francisco, CA" → "San Francisco, CA".
function cityFromAddress(addr?: string | null): string {
  if (!addr) return "";
  let parts = addr.split(",").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return "";
  if (parts.length >= 3) parts = parts.slice(1); // drop the street line
  parts = parts
    .map((p) => p.split(/\s+/).filter((t) => !/\d/.test(t)).join(" ").trim()) // drop postcode tokens // parse-only: address format: postcode tokens
    .filter(Boolean);
  return parts.slice(-2).join(", ");
}

// Greeting by the CURRENT user's local time (their machine's clock).
function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export default function Cockpit() {
  const { isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();

  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  const on = !!business.data;
  const suggestions = trpc.dashboard.getPromptSuggestions.useQuery(undefined, { enabled: on });
  const feed = trpc.dashboard.getFeed.useQuery(undefined, { enabled: on, refetchInterval: 20000 });
  const pending = trpc.dashboard.getPendingActions.useQuery(undefined, { enabled: on, refetchInterval: 30000 });

  // The whole home surface (greeting, command bar, analytics) speaks the owner's trade.
  const profile = industryProfile(business.data);

  const [input, setInput] = useState("");
  const [reply, setReply] = useState<string | null>(null);
  // A one-shot "go review it" CTA derived from the reply's executed actions; the key
  // bumps each reply so the glow replays.
  // Spoken replies are OFF by default, an app that starts talking at you unprompted is
  // hostile. The choice persists once made.
  const [voiceOn, setVoiceOn] = useState(() => {
    try { return localStorage.getItem("oj_voiceOn") === "1"; } catch { return false; }
  });
  const toggleVoice = () => setVoiceOn((v) => {
    const next = !v;
    if (!next) stopSpeaking();
    try { localStorage.setItem("oj_voiceOn", next ? "1" : "0"); } catch { /* ignore */ }
    return next;
  });
  // Never keep talking after the owner navigates away.
  useEffect(() => () => stopSpeaking(), []);
  const [pendingQueue, setPendingQueue] = useState<PendingConfirmation[]>([]);

  const stt = useSpeechToText({ onFinal: (t) => setInput(t) });

  // If this owner arrived via a co-marketing invite link, link the partnership to
  // their new business once they're onboarded (closes the two-sided loop).
  const claimInvite = trpc.coMarketing.claimInvite.useMutation({
    onSuccess: (r: any) => { if (r?.ok && !r?.already) toast.success("Co-marketing partnership linked, you can run joint campaigns now!"); localStorage.removeItem("oj_invite"); },
    onError: () => localStorage.removeItem("oj_invite"),
  });
  useEffect(() => {
    const t = typeof window !== "undefined" ? localStorage.getItem("oj_invite") : null;
    if (t && business.data && !claimInvite.isPending && !claimInvite.data) claimInvite.mutate({ token: t });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.data]);

  const attachment = useChatAttachment();
  const chat = trpc.dashboard.chat.useMutation({
    // Light up the top-bar Crew Island's "working" state while the orchestrator runs -
    // so it stays visible even if the owner navigates to another tab mid-request.
    onMutate: () => { window.dispatchEvent(new CustomEvent("crew:working", { detail: { label: "Working on your request…" } })); },
    onSuccess: (data: any) => {
      setInput("");
      if (data?.reply) { setReply(data.reply); if (voiceOn) speak(data.reply); }
      // A risky bulk send (send-to-all, review requests, scheduled send) comes back
      // held for approval, show the confirm modal right here instead of punting.
      if (data?.pendingConfirmations?.length) {
        setPendingQueue((q) => [...q, ...data.pendingConfirmations]);
      }
      utils.dashboard.getFeed.invalidate();
      // A crew action may have auto-completed a Game Plan play → refresh the island/plan.
      utils.onboarding.getStrategy.invalidate();
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => { window.dispatchEvent(new Event("crew:idle")); },
  });

  function send(text?: string) {
    const m = (text ?? input).trim();
    if (!m) return;
    if (stt.listening) stt.stop();
    setReply(null);
    // The file, if any, goes up now and only with the message that says what it is for.
    void attachment.upload().then((attachmentIds) => {
      if (attachmentIds === null) return;
      chat.mutate({ message: m, timezone: USER_TZ, attachmentIds });
    });
  }

  const feedItems = feed.data ?? [];
  const name = business.data?.name ?? "";
  const ProfileIcon = profile.icon;
  const canSend = !!(input.trim() || stt.transcript);

  // No business row yet, the account exists but setup never got far enough to create
  // one (signup closed on onboarding step 1, or "later" pressed before the profile was
  // captured). Without this, the page renders forever-pulsing skeletons and a live chat
  // bar whose every send errors "No business found.", the first screen a returning
  // half-signed-up owner sees. Same friendly finish-setup card as the Assistant
  // (Dashboard.tsx), but inside the layout so the app shell is still there.
  if (!business.isLoading && !business.data) {
    return (
      <DashboardLayout>
        <div className="max-w-6xl mx-auto px-6 py-16 flex items-center justify-center">
          <div className="max-w-md w-full text-center rounded-2xl border border-border bg-card p-8">
            <div className="w-12 h-12 rounded-xl bg-primary/15 flex items-center justify-center mx-auto mb-4">
              <Sparkles className="w-6 h-6 text-primary" />
            </div>
            <h1 className="text-xl font-semibold mb-1.5">Let's finish setting up</h1>
            <p className="text-sm text-muted-foreground mb-5">
              Your crew needs a few details about your business to start working, that's
              what powers your personalization, your game plan, and every feature. Takes
              about 2 minutes.
            </p>
            <Button className="w-full" onClick={() => navigate("/onboarding")}>Complete setup</Button>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="max-w-6xl mx-auto px-6 py-6 space-y-4">
        {/* Greeting, slim, so the actionable stuff rises above the fold */}
        <div>
          {business.isLoading || !business.data ? (
            <>
              <Skeleton className="h-7 w-64 max-w-full rounded-md" />
              <Skeleton className="h-4 w-48 max-w-full rounded-md mt-1.5" />
            </>
          ) : (
            <>
              <h1 className="font-display text-xl font-bold leading-tight">{timeGreeting()}{name ? `, ${name}` : ""}</h1>
              <p className="text-muted-foreground text-xs mt-0.5">
                {[profile.greetingSub, cityFromAddress(business.data?.address), new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })]
                  .filter(Boolean).join(" · ")}
              </p>
            </>
          )}
        </div>

        {/* The four things that make the crew useful. Disappears for good once done. */}
        <FirstRunCard />

        {/* Your numbers, one slim strip, not a screen-eating block */}
        <AnalyticsCard profile={profile} compact />

        {/* Command bar, the hero action, full width directly under the numbers so it reads as
            the primary move (not a box squeezed into a column). A working line sweeps its edge
            while the crew runs; the reply + suggestions sit inside it. */}
        <div className={`relative rounded-2xl border bg-card p-4 ${profile.accent.border}`}>
          {chat.isPending && <WorkingBar className={profile.accent.text} />}
          <AttachmentChip att={attachment} hasText={!!input.trim()} />
          <div className="flex items-center gap-2">
            <span className={`shrink-0 w-11 h-11 rounded-xl flex items-center justify-center ${profile.accent.bg} ${profile.accent.text}`}>
              <ProfileIcon className="w-5 h-5" />
            </span>
            <input
              value={stt.listening && stt.transcript ? stt.transcript : input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") send(); }}
              placeholder={stt.listening ? "Listening…" : profile.placeholder}
              className="flex-1 bg-transparent outline-none text-base placeholder:text-muted-foreground min-w-0"
            />
            <AttachButton att={attachment} disabled={chat.isPending} />
            <button
              onClick={() => stt.toggle()}
              disabled={!stt.supported}
              title={stt.supported ? (stt.listening ? "Stop listening" : "Speak to your crew") : "Voice not supported in this browser"}
              className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center transition-all ${stt.listening ? "bg-red-500 text-white animate-pulse" : `${profile.accent.bg} ${profile.accent.text} hover:opacity-80`} ${!stt.supported ? "opacity-40 cursor-not-allowed" : ""}`}
            >
              <Mic className="w-4 h-4" />
            </button>
            {ttsSupported() && (
              <button onClick={toggleVoice} title={voiceOn ? "Mute replies" : "Hear replies"} className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground">
                {voiceOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            )}
            <div className="relative shrink-0">
              {(canSend || chat.isPending) && (
                <GlowEffect intensity={chat.isPending ? "strong" : "soft"} duration={chat.isPending ? 2.6 : 4} className={`rounded-lg ${profile.accent.text}`} />
              )}
              <button
                onClick={() => send()}
                disabled={chat.isPending || !canSend}
                className={`relative h-9 px-3.5 rounded-lg text-white flex items-center justify-center transition-opacity ${profile.accent.solid} ${(!canSend && !chat.isPending) ? "opacity-40 cursor-not-allowed" : "hover:opacity-90"}`}
              >
                {chat.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* crew reply */}
          {(chat.isPending || reply) && (
            <div className="mt-3 rounded-xl bg-background border border-border p-3 text-sm">
              {chat.isPending
                ? <TextShimmer className="text-sm" duration={1.3}>Your crew is thinking…</TextShimmer>
                : <div className="flex items-start gap-2"><Sparkles className="w-4 h-4 text-primary mt-0.5 shrink-0" /><TextEffect per="word" className="text-sm leading-relaxed min-w-0 flex-1 break-words [overflow-wrap:anywhere] whitespace-pre-wrap">{reply!}</TextEffect></div>}

              {/* Footer: a quiet handoff into the Assistant, where this same thread continues. */}
              {!chat.isPending && reply && (
                <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between gap-2 flex-wrap">
                  <span />
                  <button onClick={() => navigate("/assistant")} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors">
                    Continue in Assistant <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* quick suggestions */}
          {!!suggestions.data?.length && !stt.listening && (
            <div className="mt-3 flex flex-wrap gap-2">
              {suggestions.data.slice(0, 5).map((s: any, i: number) => (
                <button key={i} onClick={() => send(s.prompt)} className="text-xs rounded-full border border-border bg-background hover:border-primary/40 px-3 py-1.5 text-muted-foreground hover:text-foreground">
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Your goals, the section that replaced the Next-best-action island. Full width
            above the fold: the owner's committed work outranks the awareness tiles below. */}
        <Goals />

        {/* Worth doing next, the ranked opportunities, folded onto Home so the
            sidebar needs only ONE front door. Full list still lives at
            /opportunities for anyone who deep-links there. */}
        <WorthDoingNext />

        {/* Two columns: your crew's work leads on the wide left; a bounded market-awareness rail
            sits on the right. The market feed scrolls internally, so the rail never runs away.
            Stacks to one column on mobile. */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4 items-start">
          {/* Left, your crew's work + where you stand: what needs you, who to win back, and
              your standing nearby. */}
          <div className="space-y-4 min-w-0">
            {/* What the crew is doing right now. Above the approval queue on purpose: work
                that is running, or that stopped, is news, and an approval can wait a
                minute longer than a failure can. Also only shows when there is something. */}
            <OpenWorkCard />

            {/* Priorities, the transient approval queue (only shows when something's waiting) */}
            <PrioritiesCard />

            {/* Band 2. Below the approval queue on purpose: an approval stops the line
                and a review does not, and one list would teach the owner to clear both
                without reading either. */}
            <ReviewQueueCard />

            {/* Win back lapsed customers, always-visible card (with the window selector + empty
                state) so the owner can always find it and dial the window in. */}
            <WinbackCard onPending={(p) => setPendingQueue((q) => [...q, p])} />

            {/* "Am I ahead or behind?", opens by default (still fetches at most once/hour). */}
            <StandingCard />
          </div>

          {/* Right, what's happening near you (bounded, scrolls internally) + recent activity. */}
          <div className="space-y-4 min-w-0">
            {/* What's happening near you, the market feed, height-capped with an internal scroll. */}
            <MarketFeedCard />

            {/* Recent activity */}
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-sm flex items-center gap-2"><MessageSquare className="w-4 h-4 text-primary" /> Recent activity</h2>
                <button onClick={() => navigate("/assistant")} className="text-xs text-primary hover:underline flex items-center gap-1">Open assistant <ArrowRight className="w-3 h-3" /></button>
              </div>
              {feed.data === undefined ? (
                <div className="space-y-2">
                  {[0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-full rounded-md" />)}
                </div>
              ) : feedItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing yet, give your crew a task above.</p>
              ) : (
                <div className="space-y-2">
                  {feedItems.map((f: any, i: number) => {
                    let link = f?.metadata?.link || routeForFeed(f);
                    // A conversational item deep-links to that exact message in the Assistant.
                    if (link === "/assistant") link = `/assistant?focus=${f.id}`;
                    const label = ROUTE_LABEL[link.split("?")[0]] ?? "Open";
                    return (
                      <Reveal key={f.id} index={i}>
                        <button
                          onMouseEnter={() => prefetchFeedLink(utils, link)}
                          onClick={() => { prefetchFeedLink(utils, link); openFeedLink(link, navigate); }}
                          className="group w-full flex items-center gap-3 text-left rounded-lg border border-border/60 px-3 py-2 hover:border-primary/40 hover:bg-muted/40 transition-colors"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-primary/50 shrink-0 group-hover:bg-primary transition-colors" />
                          <span className="flex-1 min-w-0 line-clamp-2 text-sm text-muted-foreground group-hover:text-foreground">{f.content}</span>
                          <span className="shrink-0 inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground/60 group-hover:text-primary transition-colors">
                            {label} <ChevronRight className="w-3.5 h-3.5" />
                          </span>
                        </button>
                      </Reveal>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmSendModal
        pending={pendingQueue[0] ?? null}
        onDone={() => setPendingQueue((q) => q.slice(1))}
        onCancel={() => setPendingQueue((q) => q.slice(1))}
      />
    </DashboardLayout>
  );
}

/**
 * The three things most worth doing, ranked by the growth brain, the content that
 * used to justify its own sidebar tab. Silent when there is nothing: a card that
 * says "no opportunities" is noise on a home screen.
 */
/**
 * The first run.
 *
 * Onboarding collects who the business IS. This is what the crew needs to WORK: the
 * owner's own voice, their photographs and files, an address that is really theirs to
 * send from, and one goal to aim at. A new account without them produces generic
 * marketing from a blank brain, which is the impression a first week must not leave.
 *
 * It renders nothing once every step is done and never comes back, a checklist that
 * outstays its welcome is the thing owners learn to scroll past.
 */
function FirstRunCard() {
  const [, navigate] = useLocation();
  const { data } = trpc.dashboard.firstRun.useQuery(undefined, { staleTime: 60_000 });
  if (!data || data.complete || !data.steps.length) return null;

  return (
    <div className="rounded-2xl border border-primary/30 bg-primary/[0.04] p-4">
      <div className="flex items-center justify-between gap-3 mb-2.5">
        <div>
          <h2 className="font-semibold text-sm">Set your crew up</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            A few things, once. Everything the crew writes and builds comes out of these.
          </p>
        </div>
        <span className="text-xs font-bold tabular-nums text-muted-foreground shrink-0">
          {data.doneCount}/{data.steps.length}
        </span>
      </div>
      <div className="space-y-1.5">
        {data.steps.map((step) => (
          <div
            key={step.key}
            className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 ${
              step.done ? "border-border/50 bg-muted/20" : "border-border bg-card"
            }`}
          >
            <div className={`mt-0.5 w-4 h-4 rounded-full shrink-0 flex items-center justify-center ${
              step.done ? "bg-emerald-500/15 text-emerald-600" : "border border-muted-foreground/40"
            }`}>
              {step.done && <Check className="w-3 h-3" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className={`text-sm font-medium ${step.done ? "text-muted-foreground line-through" : ""}`}>
                {step.title}
              </div>
              {!step.done && <div className="text-[11.5px] text-muted-foreground mt-0.5 leading-snug">{step.why}</div>}
            </div>
            {!step.done && (
              <button
                type="button"
                onClick={() => navigate(step.link)}
                className="shrink-0 text-xs font-semibold rounded-lg px-2.5 py-1 border border-border hover:border-primary/50 hover:text-primary transition-colors"
              >
                {step.cta}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function WorthDoingNext() {
  const [, navigate] = useLocation();
  const opp = trpc.dashboard.getOpportunities.useQuery(undefined, { refetchInterval: 120_000 });
  const items = ((opp.data?.needs ?? []) as Array<Record<string, any>>).slice(0, 3);
  if (opp.isLoading || items.length === 0) return null;
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold text-foreground">Worth doing next</h2>
        <button className="text-[12px] text-primary hover:underline" onClick={() => navigate("/opportunities")}>
          See all
        </button>
      </div>
      <div className="space-y-2">
        {items.map((o) => (
          <button
            key={String(o.id)}
            onClick={() => navigate(String(o.link || "/assistant"))}
            className="flex w-full items-start gap-3 rounded-xl border border-border bg-muted/40 p-3 text-left transition hover:border-primary"
          >
            <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" />
            <span className="min-w-0">
              <span className="block text-[13.5px] font-medium text-foreground">{String(o.title ?? "")}</span>
              {o.desc && <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{String(o.desc)}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
