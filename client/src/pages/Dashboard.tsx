import { useAuth } from "@/_core/hooks/useAuth";
import { showsProse } from "@/lib/stepProse";
import { CLARIFY_ANSWER_MARKER } from "@shared/const";
import NoticedCard from "@/components/NoticedCard";
import MarketReport from "@/components/MarketReport";
import GrowthStrategy from "@/components/GrowthStrategy";
import CrewAnswer from "@/components/CrewAnswer";
import CrewCard from "@/components/CrewCard";
import CrewReply from "@/components/CrewReply";
import ReplyTiles from "@/components/ReplyTiles";
import CrewWork from "@/components/CrewWork";
import ResearchResult, { type ResearchBriefPayload } from "@/components/ResearchResult";
import TurnCards from "@/components/TurnCards";
import ArtifactPreviews, { type ArtifactPreview as ArtifactPreviewT } from "@/components/ArtifactPreviews";
import InlineAsk, { type InlineClarify } from "@/components/InlineAsk";
import type { ActOpts } from "@/components/MissionTrack";
import CrewStatusBar from "@/components/CrewStatusBar";
import BackgroundAgents from "@/components/BackgroundAgents";
import MissionTrack from "@/components/MissionTrack";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import PartnerPicks from "@/components/PartnerPicks";
import { trpc } from "@/lib/trpc";
import { useLocation, useSearch } from "wouter";
import { useFocusParam } from "@/hooks/useFocusParam";
import { toast } from "sonner";
import { useState, useRef, useEffect, useMemo } from "react";
import { useSessionState } from "@/hooks/useSessionState";
import { crewByAgentType } from "@shared/crew";
import { averageStars } from "@shared/reviewWords";
import { CrewAvatar } from "@/components/CrewAvatar";
import { motion } from "framer-motion";
import { Streamdown } from "streamdown";
import { TextShimmer } from "@/components/motion/text-shimmer";
import { GlowEffect } from "@/components/motion/glow-effect";
import DashboardLayout from "@/components/DashboardLayout";
import { ConfirmSendModal, type PendingConfirmation } from "@/components/ConfirmSendModal";
import { choiceLabel, isCrewStep } from "@/lib/choiceLabel";
import { newParkedSends } from "@/lib/parkedSends";
import { prefetchFeedLink, openFeedLink } from "@/lib/feedNav";
import { goalNotice } from "@/lib/goalNotice";
import DailyBriefing from "@/components/DailyBriefing";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Zap, Phone, Star, Megaphone, Globe, MessageSquare, Users, Target,
  Send, Loader2, RefreshCw,
  ListTodo, Share2, Mail,
  Inbox, Sparkles, ArrowDown, ChevronDown, ChevronUp,
  ThumbsUp, CalendarClock, FileText, ArrowRight, AlertTriangle, Check,
  Mic, MicOff, ShieldCheck, XCircle,
  Play,
} from "lucide-react";
import { useSpeechToText } from "@/hooks/useSpeechToText";
import { AttachButton, AttachmentChip, useChatAttachment } from "@/components/ChatAttachment";

// Phase 1: render actionable feed items as cards with a deep-link button (instead of
// "…review it in the X tab" text). Flip to false to fall back to plain feed bubbles.
const FEATURE_FEED_CARDS = true;

// Icons for the ready-made prompt chips (keyed by the server `icon` hint).
const PROMPT_ICONS: Record<string, React.ElementType> = {
  star: Star, megaphone: Megaphone, send: Send, share: Share2,
  globe: Globe, phone: Phone, list: ListTodo, inbox: Inbox, users: Users,
  thumbsUp: ThumbsUp, mail: Mail, calendar: CalendarClock, fileText: FileText, refresh: RefreshCw,
};

// The owner's IANA timezone, sent with each chat message so the crew interprets
// and displays times ("schedule for 10am") in their local zone.
const USER_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

const AGENT_ICONS: Record<string, React.ElementType> = {
  receptionist: Phone,
  reputation: Star,
  marketer: Megaphone,
  social: Share2,
  geo_seo: Globe,
  microsites: Globe,
  paid_ads: Target,
  web_assistant: MessageSquare,
  system: Zap,
  user: Users,
  account_manager: Users,
};

const AGENT_LABELS: Record<string, string> = {
  receptionist: "Receptionist",
  reputation: "Reputation Mgr",
  marketer: "Marketer",
  social: "Social",
  geo_seo: "GEO/SEO",
  microsites: "Microsites",
  paid_ads: "Paid Ads",
  web_assistant: "Web Assistant",
  system: "AI Crew",
  user: "You",
  account_manager: "Account Manager",
  // The market tile's outreach receipts sign as the partnerships agent, same name the
  // status line uses (CrewStatusBar.AGENT_NAME), or the card renders raw "co_marketing".
  co_marketing: "Partnerships",
};

const FEED_TYPE_COLORS: Record<string, string> = {
  briefing: "border-l-primary",
  task_update: "border-l-muted-foreground",
  call_summary: "border-l-blue-500",
  review_draft: "border-l-yellow-500",
  campaign_draft: "border-l-purple-500",
  geo_report: "border-l-green-500",
  lead_captured: "border-l-cyan-500",
  am_resolution: "border-l-orange-500",
  user_message: "border-l-primary",
  assistant_message: "border-l-muted-foreground",
};

export default function Dashboard() {
  const { isAuthenticated, loading } = useAuth();
  const [, navigate] = useLocation();
  const [chatInput, setChatInput] = useState("");
  // Optimistic echo of the just-sent message, shown instantly while the (slow)
  // orchestrator runs, then cleared once the real feed has refetched.
  const [pendingMsg, setPendingMsg] = useState<string | null>(null);
  // Whether the in-flight message came from a button. The optimistic echo has to know:
  // rendering our own card prompt as a full "You" bubble for the 5-10s a turn takes puts
  // words in the owner's mouth, then quietly swaps them for a chip once it lands.
  const [pendingIsChoice, setPendingIsChoice] = useState(false);
  // The crew's reply, shown the instant the orchestrator returns it (from the
  // mutation result) instead of waiting for the feed to refetch.
  const [pendingReply, setPendingReply] = useState<string | null>(null);
  // Confirmation gateway: risky bulk sends the orchestrator held for approval.
  // The modal + all selection/send logic lives in the shared <ConfirmSendModal>.
  type Pending = PendingConfirmation;
  // ⚠️ Survives navigation. These used to be plain component state, so leaving the tab
  // and coming back silently threw away the approval: the step still SAID "confirm the
  // recipients in the pop-up", but the pop-up no longer existed and "Open" just navigated
  // away. An approval the owner never resolved must outlive a route change.
  const [pendingQueue, setPendingQueue] = useSessionState<Pending[]>("oj:pendingQueue", []);
  // The confirm modal is opt-IN. Queueing an approval no longer opens it, see the
  // banner above the composer for why.
  const [confirmOpen, setConfirmOpen] = useState(false);
  // What HAPPENED to an approval, kept after it leaves the queue. Previously the whole
  // block just disappeared on confirm or cancel, so the owner watched a send prompt
  // vanish with no idea whether 5 emails had gone out, failed, or been called off -
  // for the one action in the product that is irreversible.
  const [resolvedPendings, setResolvedPendings] = useState<Record<number, { outcome: "sent" | "cancelled"; label: string }>>({});
  // Per-step expansion in a strategy card, keyed `${feedItemId}:${index}`. Absent = use
  // the default (open for "owner" steps, collapsed for the rest).
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({});
  const [showScrollBtn, setShowScrollBtn] = useState(false); // jump-to-latest button
  const [promptsOpen, setPromptsOpen] = useState(false); // prompt-ideas popover
  // Offers are single-use per step. Clicking "Create a flyer" twice makes two flyers and
  // pushes the pending approval further out of sight, the button is a one-shot request,
  // not a control you hold down.
  // …and persisted for the same reason: the button flipping back to "Build the
  // partnership material" after a tab change invites a second request for work the crew
  // already did.
  const [usedOffers, setUsedOffers] = useSessionState<Record<string, boolean>>("oj:usedOffers", {});
  // Next-up selection. Default is ALL selected, so we track the ones the owner turned OFF
  // (a stepKey in here = deselected). `nextRequested` hides items once they've been sent to
  // draft, so they don't linger in the list looking un-done.
  const [nextDeselected, setNextDeselected] = useState<Record<string, boolean>>({});
  const [nextRequested, setNextRequested] = useSessionState<Record<string, boolean>>("oj:nextRequested", {});
  const [startedPlans, setStartedPlans] = useSessionState<Record<string, boolean>>("oj:startedPlans", {});
  const feedEndRef = useRef<HTMLDivElement>(null);
  const feedContainerRef = useRef<HTMLDivElement>(null);
  // The last progress list we actually saw, see `liveSteps` below for why it is kept.
  const liveStepsRef = useRef<Array<{ label: string; status: string; detail?: string }>>([]);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const didInitialScroll = useRef(false);
  // Voice input for the command bar, free browser speech-to-text. The spoken
  // text drops into the input (editable) and runs through the same orchestrator.
  const voiceBaseRef = useRef("");
  const { supported: micSupported, listening, start: startMic, stop: stopMic } = useSpeechToText((text, isFinal) => {
    const base = voiceBaseRef.current;
    setChatInput((base ? base + " " : "") + text);
    if (isFinal) chatInputRef.current?.focus();
  });
  const handleMicToggle = () => {
    if (listening) { stopMic(); return; }
    voiceBaseRef.current = chatInput.trim();
    startMic();
  };
  // Auto-grow the command bar so long text wraps to multiple lines instead of
  // scrolling off sideways. Caps at ~7 lines, then scrolls internally.
  const autoGrowChat = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };
  useEffect(() => { autoGrowChat(chatInputRef.current); }, [chatInput]);
  const utils = trpc.useUtils();

  const business = trpc.business.getMine.useQuery(undefined, { enabled: isAuthenticated });
  // Which goal's lane this view shows. null = the ad-hoc lane (the default Assistant).
  // Driven by the URL (?goal=<missionId>) so goal cards, notices and "Open in Assistant"
  // all deep-link into the same state, and back/forward work.
  const goalParam = new URLSearchParams(useSearch()).get("goal");
  const goalId = goalParam ? Number(goalParam) || null : null;
  // Scoped view: the server filters to the goal's lane. Default view: fetch everything and
  // keep only the ad-hoc lane client-side (missionId == null), the full feed is already
  // the page's working set, so this costs nothing extra.
  const feed = trpc.dashboard.getFeed.useQuery(goalId ? { missionId: goalId } : undefined, {
    enabled: !!business.data,
    refetchInterval: 15000,
  });
  const goalsQuery = trpc.dashboard.listGoals.useQuery(undefined, { enabled: !!business.data, refetchInterval: 30_000 });
  const goals = goalsQuery.data?.goals ?? [];
  // ⚠️ `listGoals` returns ACTIVE goals only. Open a goal that has finished, or land on
  // one before that list has come back, and the lookup misses, which is how the header
  // came to read "Goal: #20" at the top of a conversation about a real, named goal. An id
  // is not a name; it tells the owner nothing and reads like a bug, because it is one.
  //
  // So fall back to fetching the goal itself. `goalById` returns it whatever its status.
  const scopedFromList = goalId ? goals.find((g: { id: number }) => g.id === goalId) : undefined;
  const scopedFetched = trpc.dashboard.goalById.useQuery(
    { missionId: goalId ?? 0 },
    { enabled: !!goalId && !scopedFromList, staleTime: 30_000 },
  );
  const scopedGoal = scopedFromList ?? scopedFetched.data?.goal ?? undefined;
  // (A `latestBreakdown` memo used to live here, carrying the most recent market standing,
  // strategy and partner list forward onto every answer card that hadn't computed its own.
  // Removed, see the note at the CrewAnswer payload below for why. The data is untouched:
  // each breakdown still renders on the card that produced it, so nothing was lost except
  // the repetition. Recoverable from git if the carry-forward is ever wanted again.)

  // ⚠️ Must live HERE, with the other top-level queries, not down beside the code that uses
  // it. Placed lower it sat after an early return, so a render that bailed early called
  // fewer hooks than one that didn't, "Rendered more hooks than during the previous
  // render", and the whole Dashboard fell into the error boundary.
  const activeMission = trpc.dashboard.activeMission.useQuery(undefined, {
    enabled: !!business.data,
    refetchInterval: 30_000,
  });
  // Persistent approval hub, HITL items that need the owner, surfaced right where they chat.
  const pendingActions = trpc.dashboard.getPendingActions.useQuery(undefined, { enabled: !!business.data, refetchInterval: 20000 });
  const chatHistory = trpc.dashboard.getChatHistory.useQuery(undefined, { enabled: !!business.data });
  // Deep-link: /assistant?focus=<feedItemId> (e.g. clicking an old chat in the cockpit's
  // recent activity) scrolls to & flashes that exact message instead of the tab bottom.
  const focusId = new URLSearchParams(useSearch()).get("focus");
  useFocusParam(!!feed.data);
  const tasks = trpc.tasks.list.useQuery(undefined, { enabled: !!business.data });
  const reviews = trpc.reputation.getReviews.useQuery(undefined, { enabled: !!business.data });
  const campaigns = trpc.marketer.getCampaigns.useQuery(undefined, { enabled: !!business.data });
  const calls = trpc.receptionist.getCallLogs.useQuery(undefined, { enabled: !!business.data });
  const myPosts = trpc.socialPosts.listMine.useQuery(undefined, { enabled: !!business.data });
  const weeklySummary = trpc.dashboard.getWeeklySummary.useQuery(undefined, { enabled: !!business.data });
  const promptSuggestions = trpc.dashboard.getPromptSuggestions.useQuery(undefined, { enabled: !!business.data });

  // "Start this plan", see dashboard.startPlan. It creates a mission, never a send, so
  // there is nothing here to confirm; the HITL gateway still guards anything outbound.
  const startPlan = trpc.dashboard.startPlan.useMutation({
    onSuccess: (r: { started: boolean; reason: string; moves: number; activeTitle?: string }, vars) => {
      utils.dashboard.getFeed.invalidate();
      utils.dashboard.activeMission?.invalidate?.();
      if (r.started) {
        toast.success(`Started, ${r.moves} move${r.moves === 1 ? "" : "s"}. I'll tell you what needs you.`);
        return;
      }
      if (r.reason === "already-running") {
        // Naming the plan and offering the swap in the same toast. "Finish or drop that one
        // first" told the owner what was wrong and left them to go and find it.
        setStartedPlans((m) => ({ ...m, [vars.feedItemId]: false }));
        toast.info(`You're already running "${r.activeTitle ?? "another plan"}".`, {
          action: {
            label: "Swap to this one",
            onClick: () => {
              setStartedPlans((m) => ({ ...m, [vars.feedItemId]: true }));
              startPlan.mutate({ feedItemId: vars.feedItemId, replaceActive: true });
            },
          },
          duration: 10000,
        });
        return;
      }
      setStartedPlans((m) => ({ ...m, [vars.feedItemId]: false }));
      toast.info("Nothing outstanding in this plan to start.");
    },
    onError: (e: { message: string }, vars) => {
      setStartedPlans((m) => ({ ...m, [vars.feedItemId]: false }));
      toast.error(e.message);
    },
  });

  const generateBriefing = trpc.dashboard.generateDailyBriefing.useMutation({
    onSuccess: () => {
      utils.dashboard.getFeed.invalidate();
      toast.success("Daily briefing generated!");
    },
    onError: (e) => toast.error(e.message),
  });

  // "Do it" on a briefing task. The crew works out HOW at the moment it is pressed, so
  // three honest outcomes have to be distinguishable: it ran, it is waiting on the
  // owner's approval, or it is genuinely theirs to do and we say so instead of pretending.
  const [runningTaskId, setRunningTaskId] = useState<number | null>(null);
  const runTask = trpc.taskQueue.runNow.useMutation({
    onSuccess: (r) => {
      setRunningTaskId(null);
      utils.dashboard.getFeed.invalidate();
      if (r.ran && r.held) toast.success("Ready for you to approve.");
      else if (r.ran) toast.success(r.note || "Done.");
      else toast.info(r.note || "That one needs you.");
    },
    onError: (e) => { setRunningTaskId(null); toast.error(e.message); },
  });

  // Live "thinking → steps" progress for the current message. The server streams each
  // step's status keyed by this runId; we poll it while the message is pending, then
  // keep it accessible as a collapsed "Show steps" toggle after the reply lands.
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  // Per-persisted-crew_run-card UI state (survives reload since the card is in the feed):
  const [runStepsShown, setRunStepsShown] = useState<Record<number, boolean>>({});   // steps list expanded, keyed by feed item id
  const [runStepOpen, setRunStepOpen] = useState<Record<string, boolean>>({});        // a step's detail expanded, keyed `${itemId}-${idx}`
  const runIdRef = useRef<string | null>(null);
  // Synchronous double-send guard, see sendChat for why isPending can't do this alone.
  const sendingRef = useRef(false);
  const attachment = useChatAttachment();
  // The mission move currently in flight, held across a clarification round-trip. A ref, not
  // state: it must be readable by the very next send without waiting for a re-render.
  const pendingMoveRef = useRef<number | null>(null);
  // When the in-flight turn began, so the status line can show elapsed seconds. A slow turn
  // has to LOOK slow rather than broken, a bare spinner never answers "should I keep
  // waiting?".
  const [turnStartedAt, setTurnStartedAt] = useState<number | null>(null);
  // The tracker panel above the composer, opened from the status line.
  const [missionPanelOpen, setMissionPanelOpen] = useState(false);
  // ── Running a whole goal, not one step ────────────────────────────────────────
  //
  // Start used to run move 1 and stop. The owner then had to find "Do this next" on
  // the goal card and press it once per step - seven presses for a seven-step plan,
  // each one a chance to lose the thread. A goal is something you set going, not
  // something you crank.
  //
  // So Start drives the whole plan: fire a move, wait for the turn to land, refetch
  // the goal, fire the next. The loop stops for exactly two reasons:
  //   - the plan finished        -> the summary card
  //   - the owner pressed Stop   -> whatever already ran is kept
  //
  // Bulk sends are PARKED, never asked about mid-run: interrupting a seven-step run
  // with a send-to-38-people modal is how a run stops being automatic. They collect
  // on the summary card, where approving them is one deliberate decision.
  type RunMove = {
    id: number; n: number; title: string; status: string; blockedReason?: string | null; blockKind?: string | null;
    // Carried so the summary's crew panel can show WHO owned each step, the attribution
    // the old bespoke summary box dropped entirely.
    agentType?: string | null; result?: string | null;
  };
  type GoalCardShape = {
    id: number; title: string; doneCount: number; totalCount: number;
    moves: RunMove[];
    next: { n: number; title: string; prompt: string } | null;
  };
  type RunState = {
    missionId: number;
    title: string;
    status: "running" | "asking" | "stopped" | "done";
    step: string;
    stepN: number;
    doneCount: number;
    total: number;
    did: string[];
    review: ReviewItem[];
    parked: Pending[];
    /** The goal's steps as they finished, the crew panel's rows. */
    moves?: RunMove[];
  };
  /**
   * A step the run could not finish, and enough to do something about it.
   *
   * This was a plain string. The card rendered five of them under a warning triangle with
   * no button anywhere, and the owner's verdict was "not clear what I should do too very
   * bad", which was fair: the card named problems and offered no way to touch any of them.
   */
  type ReviewItem = { title: string; reason?: string; moveId?: number; n?: number };

  // ⚠️ Session-backed, not plain useState.
  //
  // The summary card IS the deliverable of a run, the one place that answers "what did
  // that do?". Held in component state it died with the component: an Assistant remount
  // (or the owner glancing at another tab and coming back) and the receipt for four
  // minutes of work was simply gone, with nothing on screen saying a run had happened.
  const [goalRun, setGoalRun] = useSessionState<RunState | null>("oj:goalRun2", null);
  // Signals between the loop and the mutation's onSuccess. Refs, not state: the loop
  // reads them between awaits, where a re-render has not necessarily happened yet.
  const runActiveRef = useRef(false);
  const runStopRef = useRef(false);
  const runParkedRef = useRef<Pending[]>([]);
  const goalRunRef = useRef<RunState | null>(null);
  goalRunRef.current = goalRun;
  // Restoring a run mid-flight restores the PICTURE of one, not the loop, that lives in
  // this component and did not survive. A spinner over nothing is worse than no spinner,
  // so a restored run is reported as what it now is: stopped, with a way to resume.
  const rehydratedRef = useRef(false);
  useEffect(() => {
    if (rehydratedRef.current) return;
    rehydratedRef.current = true;
    const prev = goalRunRef.current;
    if (!prev || (prev.status !== "running" && prev.status !== "asking")) return;
    setGoalRun({ ...prev, status: "stopped" });
    // ⚠️ And re-read the counts from the goal itself.
    //
    // The snapshot in session storage is from the last tick before the remount, so it
    // undercounts whatever the interrupted run had just finished. Observed: a card reading
    // "Stopped · 0 of 4 steps done" directly beneath a header reading "2/4 done". Two
    // numbers for one fact, on one screen, the owner has no way to know which lied, so
    // they stop trusting both. The goal is the authority; ask it.
    void utils.client.dashboard.goalById
      .query({ missionId: prev.missionId })
      .then((r) => {
        const g = r?.goal;
        if (!g) return;
        setGoalRun((cur) =>
          cur && cur.missionId === prev.missionId
            ? { ...cur, doneCount: g.doneCount, total: g.totalCount, title: g.title || cur.title }
            : cur,
        );
      })
      .catch(() => undefined);
  }, []);

  const chat = trpc.dashboard.chat.useMutation({
    // Light up the top-bar Crew Island's "working" state while the orchestrator runs.
    onMutate: () => { window.dispatchEvent(new CustomEvent("crew:working", { detail: { label: "Working on your request…" } })); },
    onSuccess: (data, vars: { mission?: { title: string } } | undefined) => {
      // A slow tool acknowledges and runs in the background, so by the time this returns a
      // job may already be running. Refresh the background-agent strip now rather than
      // waiting for its idle poll, so a fast build still shows its named agent.
      utils.dashboard.getRunningAgents.invalidate();
      // Show the reply immediately, it's already the final, synthesized reply, so
      // no need to wait for the feed refetch to render it.
      if (typeof data?.reply === "string" && data.reply.trim()) setPendingReply(data.reply);
      const pend = data?.pendingConfirmations as Pending[] | undefined;
      if (pend?.length) {
        // Mid-run this is PARKED, not shown. See the note on RunState.
        if (runActiveRef.current) {
          // ⚠️ De-duplicated, and not as tidiness, see newParkedSends. Four steps of one
          // goal each decided the same review-request send was needed, so the card offered
          // the same eight guests four times, and four presses of Review & send would have
          // been four emails each.
          const fresh = newParkedSends(runParkedRef.current, pend);
          if (fresh.length) {
            runParkedRef.current = [...runParkedRef.current, ...fresh];
            const parked = runParkedRef.current;
            setGoalRun((r) => (r ? { ...r, parked } : r));
          }
        } else {
          setPendingQueue((q) => [...q, ...pend]);
        }
      }

      // ⚠️ START MUST ACTUALLY START.
      //
      // Pressing Start seeded the goal and stopped. `advanceMission` does run on a seeding
      // turn, but it only completes a move when the turn executed a SUBSTANTIVE action -
      // and the seeding turn answers conversationally, so nothing moved. The owner was left
      // with a plan, a button that said "Started", and no way forward except hunting
      // through the goal card for a Continue they had to find themselves.
      //
      // So the seeding turn hands straight off to the runner, which takes the plan
      // from move 1 to the end. The turns it fires carry no `mission`, so they cannot
      // loop back into this branch.
      const startedId = (data as { startedMissionId?: number | null } | undefined)?.startedMissionId;
      if (startedId && !startedChainRef.current) {
        startedChainRef.current = true;
        void (async () => {
          try {
            await runGoal(startedId);
          } finally {
            startedChainRef.current = false;
          }
        })();
      }
    },
    onError: (e) => toast.error(e.message),
    onSettled: async () => {
      window.dispatchEvent(new Event("crew:idle")); // clear the island's "working" state
      // Refetch the real feed/history FIRST, then drop the optimistic echo, so the
      // user's message never flashes out before the persisted one renders.
      await Promise.all([
        utils.dashboard.getFeed.invalidate(),
        utils.dashboard.getChatHistory.invalidate(),
        // The status line's own source. Without this it lags a turn behind, still showing
        // "move 2 of 6" after the move that just finished.
        utils.dashboard.activeMission.invalidate(),
        // A crew action may have auto-completed a Game Plan play → refresh the island/plan.
        utils.onboarding.getStrategy.invalidate(),
      ]);
      setPendingMsg(null);
      // Cleared with the message it describes. Left set, the NEXT typed message would
      // render for a moment as though the owner had clicked something.
      setPendingIsChoice(false);
      setPendingReply(null);
      setActiveRunId(null);
    },
  });

  // Poll live step progress for the in-flight message (server records it in memory).
  // After completion the persisted crew_run feed card carries the steps for the drill-down.
  const runProgress = trpc.dashboard.getRunProgress.useQuery(
    { runId: activeRunId ?? "" },
    { enabled: !!activeRunId && chat.isPending, refetchInterval: 900 },
  );

  // Send a message: echo it instantly (optimistic), clear the box, then run the
  // orchestrator. The input doesn't sit there full while the slow model thinks.
  const sendChat = (
    raw: string,
    // `force` skips the double-send guards below. ONLY the goal runner sets it: it
    // awaits each turn, so the very thing those guards protect against - two sends
    // racing in one tick - cannot happen, while `chat.isPending` can still read true
    // from inside the previous turn's own onSuccess and would silently drop move 2.
    opts?: { clarifyAnswer?: boolean; renderAsChoice?: boolean; force?: boolean; quiet?: boolean } & ActOpts,
  ) => {
    const message = raw.trim();
    if (!message || (chat.isPending && !opts?.force)) return Promise.resolve(undefined);
    // `chat.isPending` alone isn't enough. It only flips on the re-render AFTER mutate, so
    // two events in the same tick, Enter plus the button, or a double-click on a card
    // action, both read it as false and both send. That is the duplicate message. The ref
    // updates synchronously, so the second one loses.
    if (sendingRef.current && !opts?.force) return Promise.resolve(undefined);
    sendingRef.current = true;
    setTimeout(() => { sendingRef.current = false; }, 400);
    setPendingMsg(message);
    setChatInput("");
    const runId = (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID()
      : `run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    runIdRef.current = runId;
    setActiveRunId(runId);
    // Remember which move this send belongs to, so a clarification answer can resume it.
    // A send that names a move sets it; a plain send the owner typed clears it, because
    // they have changed the subject and the next answer is not about the old move.
    setTurnStartedAt(Date.now());
    if (opts?.missionMove !== undefined) pendingMoveRef.current = opts.missionMove;
    else if (!opts?.clarifyAnswer) pendingMoveRef.current = null;
    // A card press is a choice, not a typed message, same speech act as answering a
    // clarify popup, so it gets the same quiet treatment in the transcript.
    // `renderAsChoice` only controls whether the transcript reads "you chose …": the picker
    // passes it false so its composed sentence renders as a normal message, not a chip.
    const asChoice = !!((opts?.renderAsChoice ?? opts?.clarifyAnswer) || opts?.fromCard);
    setPendingIsChoice(asChoice);
    // ⚠️ Returns the promise. The goal runner (see runGoal) drives the steps of a plan one
    // after another and has to know when a turn has actually finished before starting the
    // next, `mutate` is fire-and-forget and would launch all seven at once. Callers that
    // don't care can still ignore it; the catch keeps a failed turn from surfacing as an
    // unhandled rejection for them, and hands the runner `undefined` so it can stop.
    // A file goes up at the moment of sending, and only with the words that say what it is
    // for. If it will not upload, the message is put back rather than sent without it.
    const attached = opts?.force ? Promise.resolve(undefined) : attachment.upload();
    return attached.then((attachmentIds) => {
      if (attachmentIds === null) { setPendingMsg(null); setChatInput(message); return undefined; }
      return chat.mutateAsync({
      message, timezone: USER_TZ, runId,
      attachmentIds,
      quiet: opts?.quiet,
      mission: opts?.mission,
      missionMove: opts?.missionMove,
      // The lane. An explicit missionId (a goal card's button) wins; otherwise a send
      // composed INSIDE a goal-scoped view belongs to that goal, typing in Maya's thread
      // and having the reply land in the ad-hoc lane would split one conversation in two.
      missionId: opts?.missionId ?? (goalId ?? undefined),
      });
    }).catch(() => undefined);
  };

  // One Start runs the whole plan: every pass completes, credits or parks one step, so the
  // run ends when no open, unblocked step is left, however many moves the plan has.

  // The first move the runner may fire, open, and not blocked. See nextRunnableStep.
  const nextRunnable = async (missionId: number) => {
    const r = await utils.client.dashboard.nextRunnableStep.query({ missionId }).catch(() => null);
    return r?.step ?? null;
  };

  // ⚠️ By id, NOT out of listGoals. listGoals is active-only, so a run that completed its
  // last step watched the goal finish and disappear from under it, see goalById.
  const fetchGoalCard = async (missionId: number): Promise<GoalCardShape | null> => {
    const r = await utils.client.dashboard.goalById.query({ missionId }).catch(() => null);
    return (r?.goal as GoalCardShape | undefined) ?? null;
  };

  // Take a goal from wherever it is to the end. See the RunState note.
  const runGoal = async (missionId: number) => {
    if (runActiveRef.current) return;
    let card = await fetchGoalCard(missionId);
    if (!card) {
      // Clear the "starting" placeholder the continue link raised, or it spins for ever.
      setGoalRun((r) => (r && r.missionId === missionId && r.stepN === 0 ? null : r));
      return;
    }
    runActiveRef.current = true;
    // ⚠️ Drop approvals left over from an EARLIER run.
    //
    // A send parked by a previous run joins the ordinary approval queue when that run ends,
    // and the queue is session-backed, so starting a new goal showed "google review
    // requests · 7 recipients · Review & send" before the new run had done anything. It
    // read as this run jumping straight to the send. Anything still genuinely needed will
    // be raised again by the run itself.
    setPendingQueue([]);
    runStopRef.current = false;
    // A resumed run keeps what it already parked; a fresh one starts empty.
    const resuming = goalRunRef.current?.missionId === missionId && goalRunRef.current.status === "asking";
    if (!resuming) runParkedRef.current = [];
    const did: string[] = resuming ? [...(goalRunRef.current?.did ?? [])] : [];
    const review: ReviewItem[] = resuming ? [...(goalRunRef.current?.review ?? [])] : [];
    // `stepN` is the move's OWN number, not doneCount + 1: a run that parks two steps it
    // cannot finish still reaches move 4, and a banner insisting it is on "step 2 of 7"
    // while the title underneath has plainly moved on is a banner nobody trusts again.
    const snapshot = (
      status: RunState["status"], c: GoalCardShape | null, step: string, stepN: number,
    ): RunState => ({
      missionId, title: c?.title ?? card?.title ?? "", status, step, stepN,
      doneCount: c?.doneCount ?? 0, total: c?.totalCount ?? 0,
      did: [...did], review: [...review], parked: [...runParkedRef.current],
      moves: c?.moves ? [...c.moves] : undefined,
    });
    setGoalRun(snapshot("running", card, card.next?.title ?? "", card.next?.n ?? card.doneCount + 1));
    try {
      for (;;) {
        if (runStopRef.current) { setGoalRun(snapshot("stopped", card, "", 0)); return; }
        const move = await nextRunnable(missionId);
        if (!move) break; // nothing open and unblocked left, the plan is as far as it goes
        setGoalRun(snapshot("running", card, move.title, move.n));
        const before = card?.doneCount ?? 0;
        const landed = await sendChat(move.prompt, {
          // ⚠️ `quiet`, the step works, it does not narrate.
          //
          // Each step used to write its own answer card, so a six-step run produced six
          // conversations about one plan the owner had already agreed to. The run reports
          // once, at the end, through writeRunSummary.
          fromCard: true, missionId, missionMove: move.n, force: true, quiet: true,
        });
        if (!landed) { review.push({ title: move.title, reason: "that turn didn't come back" }); break; }
        const after = await fetchGoalCard(missionId);
        if (!after) break;
        card = after;
        if (after.doneCount > before) { did.push(move.title); continue; }

        // The step did not complete. Two shapes, both of which the run carries on past -
        // steps 5 to 7 have nothing to do with step 2's missing website.
        // Did this turn actually produce something? The chat turn reports the actions it
        // executed, and that is the difference between "the crew couldn't move this" and
        // "the crew built it and it's waiting on you".
        const ranActions = ((landed as { actions?: string[] } | undefined)?.actions ?? []).length > 0;

        const stuck = after.moves.find((m) => m.n === move.n && m.status === "blocked");
        if (stuck) {
          // ⚠️ Blocked on an approval means the work HAPPENED and a send is waiting. That
          // send is already its own row under "Waiting for your go-ahead", with the
          // recipients and a Review & send button.
          //
          // Listing it AGAIN under "Needs your review", as "Gather and showcase
          // testimonials, Waiting for you to approve the send", is the same item twice,
          // in two sections, with two different buttons. It reads as two problems and it
          // is not even one. The step did its job.
          did.push(stuck.title);
          continue;
        }
        // Still open and no further along. Firing it again buys the same non-answer, so
        // park it, the same call the owner's own "Skip this" makes, minus the model turn.
        // The step title, and nothing else.
        //
        // This used to append "- needs you before it can go further" to every row. Five
        // parked steps meant the same eleven words five times under a heading that already
        // said "Needs your review", which buried the only part that differed: which step.
        // The section says it once now, below its heading.
        const moveId = after.moves.find((m) => m.n === move.n)?.id;
        // ⚠️ Say what actually happened.
        //
        // "the crew couldn't move this on its own" was printed under steps that had just
        // drafted an offer and a facebook post. The move simply wasn't credited; the work
        // was real, and telling the owner otherwise makes the whole card untrustworthy.
        review.push({
          title: move.title,
          moveId,
          n: move.n,
          reason: ranActions
            ? "drafted, it's in the thread above, take a look when you can"
            : "the crew couldn't move this on its own",
        });
        if (!moveId) break;
        const parked = await utils.client.dashboard.skipGoalStep
          .mutate({ moveId })
          .then(() => true)
          .catch(() => false);
        if (!parked) break;
        card = await fetchGoalCard(missionId);
      }
      const final = (await fetchGoalCard(missionId)) ?? card;
      // ⚠️ Account for EVERY step, including the ones this run never reached.
      //
      // Observed: "Run finished · 2 of 4 steps done" over an empty card. Two steps had
      // simply not happened and the receipt said nothing about them, so the only way to
      // find out what became of half the plan was to scroll the timeline and work it out.
      // A summary that silently omits the unfinished half is not a summary, it is a score.
      //
      // Anything already reported keeps its own wording; the rest are named with whatever
      // the goal knows about why they stopped.
      // ⚠️ `skipped` counts as unfinished, not as handled.
      //
      // Skipped is what the runner marks a step it PARKED, the owner never asked for it to
      // be dropped. Excluding it here produced the emptiest possible receipt: "Run finished
      // · 2 of 4 steps done" and not one word about the other two, on a run that had parked
      // both. Only `done` is actually finished.
      for (const m of final?.moves ?? []) {
        if (m.status === "done") continue;
        // A move blocked on a send is represented under "Waiting for your go-ahead".
        // By the move's own typed kind (g10c), never the reason's words.
        if (m.status === "blocked" && m.blockKind === "approval") {
          // parse-only: titles already listed
          if (!did.includes(m.title)) did.push(m.title);
          continue;
        }
        if (review.some((r) => r.title === m.title)) continue;
        review.push({
          moveId: m.id,
          n: m.n,
          title: m.title,
          reason: m.blockedReason
            ?? (m.status === "skipped" ? "parked by the run" : "the run never reached this one"),
        });
      }
      setGoalRun(snapshot("done", final, "", 0));
      // The run's report card, one message in the thread, with every step and its owner in
      // the crew panel beside it. Written server-side from the mission itself, so it can
      // only describe what actually happened.
      await utils.client.dashboard.writeRunSummary
        .mutate({ missionId, runId: runIdRef.current ?? undefined })
        .then(() => { void utils.dashboard.getFeed.invalidate(); })
        .catch(() => undefined);
      // Anything the run held back now joins the ordinary approval queue, which renders it
      // as the strip the owner already knows ("… · 7 recipients · Review & send"). Queued,
      // NOT opened: a modal appearing by itself the moment a run ends is a jump-scare, and
      // the owner should choose when to read a send.
      if (runParkedRef.current.length) {
        setPendingQueue((q) => [...q, ...runParkedRef.current]);
        runParkedRef.current = [];
      }
    } finally {
      runActiveRef.current = false;
      // A run always ends in a card. Every ordinary exit above already set one; this
      // catches the one that cannot be planned for, a throw somewhere in the middle -
      // which would otherwise leave the banner spinning over a loop that is no longer
      // running, with no receipt for the work that did happen.
      setGoalRun((r) => (r && r.status === "running" ? { ...r, status: "stopped" } : r));
    }
  };

  // Arrive from a card with work already chosen: /assistant?ask=<prompt> runs it.
  //
  // The market feed's buttons deep-link here rather than filling the composer, a button
  // that types for you and then waits is a slower way to type. The owner pressed "pitch
  // your space" on the cockpit; landing on a pre-filled box they still have to submit
  // would be a second decision they already made.
  //
  // ⚠️ The ref guard is load-bearing. Without it React's double-invoked effects (and every
  // later re-render while the param is still in the URL) fire the same turn repeatedly -
  // three identical pitches to the same business. The param is stripped immediately so a
  // reload can't replay it either.
  const askedRef = useRef(false);
  const askParam = new URLSearchParams(useSearch()).get("ask");
  useEffect(() => {
    if (!askParam || askedRef.current || !business.data) return;
    askedRef.current = true;
    window.history.replaceState({}, "", "/assistant");
    // A PLAIN send, not a card press. `fromCard` renders as the quiet italic "you chose
    // …" aside, right for a one-word chip sitting under the card that explains it, wrong
    // here: this press ARRIVES from another page, so the aside was the only record of what
    // was asked, truncated to uselessness. The full sentence as a normal bubble IS the
    // context the reply hangs off.
    sendChat(askParam);
  }, [askParam, business.data]);

  // /assistant?draft=<start of a sentence>&hint=<an example> fills the composer and waits.
  // For a button whose sentence only the owner can finish ("Record terms on X: …"): ?ask=
  // sent the half-sentence as it was, and the broker had no idea what shape the rest took.
  const draftedRef = useRef(false);
  const searchNow = new URLSearchParams(useSearch());
  const draftParam = searchNow.get("draft");
  const hintParam = searchNow.get("hint");
  const [composerHint, setComposerHint] = useState<string | null>(null);
  useEffect(() => {
    if (!draftParam || draftedRef.current) return;
    draftedRef.current = true;
    window.history.replaceState({}, "", "/assistant");
    setChatInput(draftParam);
    setComposerHint(hintParam);
    setTimeout(() => {
      const el = chatInputRef.current;
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }, 50);
  }, [draftParam, hintParam]);

  // A goal card's "Continue" arrives as /assistant?goal=<id>&continue=<n>, the dashboard
  // never runs chat itself (one build path, §2.4). Same ref guard + param strip as ?ask=,
  // and the same reason: React re-fires effects, and a replayed continue would double-run
  // a move. The prompt is the server-composed one off the goal card, never client-composed.
  // One-shot: a Start chains into its first move exactly once per turn.
  const startedChainRef = useRef(false);
  const continuedRef = useRef(false);
  const continueParam = new URLSearchParams(useSearch()).get("continue");
  // ⚠️ Say "starting" the instant the link lands, BEFORE the business query, the goal fetch
  // and the first turn, which together take a few seconds. Without this the page read as
  // idle right after the owner pressed Start: "Ready, nothing in progress" and a live
  // "Do this next" button, so it looked like it was waiting for them to press again. It
  // wasn't, it was about to run on its own. The runner overwrites this placeholder the
  // moment it has the real card (`stepN` 0 marks it as the placeholder; nothing else sets 0).
  const startingRef = useRef(false);
  useEffect(() => {
    if (!continueParam || !goalId || startingRef.current || continuedRef.current) return;
    startingRef.current = true;
    setGoalRun((r) =>
      r && r.missionId === goalId && (r.status === "running" || r.status === "asking")
        ? r
        : {
            missionId: goalId, title: "your plan", status: "running", step: "starting the first step",
            stepN: 0, doneCount: 0, total: 0, did: [], review: [], parked: [],
          },
    );
  }, [continueParam, goalId]);
  useEffect(() => {
    if (!continueParam || !goalId || continuedRef.current || !business.data) return;
    // ⚠️ Deliberately does NOT look the goal up in `goals` first.
    //
    // It used to, and `listGoals` returns only goals in an active state, so a Continue
    // link for anything that list did not happen to contain returned here silently, every
    // render, for ever. On screen that is a page that loads, says "Ready, nothing in
    // progress", and does nothing at all: the same dead Start the runner was built to fix,
    // moved one layer down.
    //
    // The URL names the goal. `runGoal` fetches it by id (`goalById`, any status) and works
    // out for itself which move it may fire, so this gate was never buying anything.
    continuedRef.current = true;
    window.history.replaceState({}, "", `/assistant?goal=${goalId}`);
    // Continue means CONTINUE, the runner takes it from wherever the goal is to the end,
    // not one step and a shrug. Same entry point for a freshly created goal (createGoal
    // lands here) and for picking an old one back up, so there is exactly one answer to
    // "what does pressing this do?" whichever button you pressed.
    //
    // ⚠️ The move number in the URL is deliberately NOT checked against the goal's `next`.
    // It used to be, and a goal with a blocked move reports `next: null`, so after any
    // approval was raised, this link quietly did nothing at all. The runner works out for
    // itself which move it may fire (nextRunnableStep); the URL only says which goal.
    void runGoal(goalId);
  }, [continueParam, goalId, business.data]);

  // Click a ready-made prompt → autofill the command bar (editable) and focus it,
  // so the owner can tweak before sending. Respects the slow model (no auto-send).
  const useTemplate = (prompt: string) => {
    setChatInput(prompt);
    setPromptsOpen(false);
    requestAnimationFrame(() => {
      const el = chatInputRef.current;
      if (el) { el.focus(); el.setSelectionRange(prompt.length, prompt.length); }
    });
  };

  const scrollFeedToBottom = () => {
    const el = feedContainerRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };
  // ⚠️ Whether the reader was at the bottom has to be measured BEFORE the new card is in
  // the DOM. The follow-the-conversation effect below used to compute it afterwards, by
  // which point a tall reply had already grown `scrollHeight`, so every substantial answer
  // looked like "the user has scrolled up to read history", the feed stayed put, and the
  // owner had to hunt for the reply they had just asked for. Recorded here on every scroll
  // (and assumed true before the reader has scrolled at all).
  const wasNearBottom = useRef(true);
  // Show the jump-to-latest button only when the user has scrolled up.
  const onFeedScroll = () => {
    const el = feedContainerRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    wasNearBottom.current = nearBottom;
    setShowScrollBtn(!nearBottom);
  };

  const dequeuePending = () => setPendingQueue((q) => q.slice(1));
  /** Record the outcome of the front pending BEFORE it leaves the queue, so the step it
   *  belonged to can say what happened instead of the block silently disappearing. */
  const markPendingResolved = (outcome: "sent" | "cancelled") => {
    const p = pendingQueue[0];
    if (!p || typeof p.step !== "number") return;
    const n = p.recipients?.length ?? 0;
    setResolvedPendings((m) => ({
      ...m,
      [p.step as number]: {
        outcome,
        label: outcome === "sent"
          ? `Sent${n ? ` to ${n} ${n === 1 ? "person" : "people"}` : ""}.`
          : "Cancelled, nothing was sent.",
      },
    }));
  };

  useEffect(() => {
    // Scroll the feed container directly (NOT scrollIntoView, which bubbles to
    // ancestor scrollers and shoves the pinned header/metrics/input around, U1/U2).
    const el = feedContainerRef.current;
    if (!el) return;
    const count = feed.data?.length ?? 0;
    if (count === 0) return;
    // Jump to newest on first load; afterwards only follow new messages when the
    // user is already near the bottom, so reading history isn't yanked down (U3).
    if (!didInitialScroll.current) {
      // When deep-linked to a specific message, let useFocusParam center it instead of
      // yanking to the bottom.
      if (!focusId) el.scrollTop = el.scrollHeight;
      didInitialScroll.current = true;
      return;
    }
    // The pre-update reading, not a fresh one, see `wasNearBottom`.
    if (wasNearBottom.current) el.scrollTop = el.scrollHeight;
  }, [feed.data]);

  // When a message is sent, jump to the bottom so the optimistic echo + thinking
  // indicator are immediately visible.
  useEffect(() => {
    if (!pendingMsg) return;
    const el = feedContainerRef.current;
    // Sending is an explicit "I am at the live end of this conversation", so it re-arms the
    // follow even if the owner had scrolled up to re-read something first.
    wasNearBottom.current = true;
    if (el) el.scrollTop = el.scrollHeight;
  }, [pendingMsg]);

  // NO forced redirect to onboarding. Bouncing users caused the double-onboarding
  // loop (accounts with a business but no onboardingCompletedAt got re-run every
  // visit). Instead: no business → a friendly finish-setup screen (below); has a
  // business but not finished → a soft, non-blocking nudge in the chat.
  const needsOnboarding = !business.isLoading && !!business.data && !(business.data as any).onboardingCompletedAt;

  // Wait for BOTH auth and the business query before deciding what to show, otherwise
  // the full dashboard flashes for a moment before the finish-setup screen replaces it
  // (looks like a bounce). One clean spinner instead.
  if (loading || business.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // No business yet, the chat can't run without one, so show a friendly finish-setup
  // screen (never a dead spinner, never a forced bounce to /onboarding).
  if (!business.data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center rounded-2xl border border-border bg-card p-8">
          <div className="w-12 h-12 rounded-xl bg-primary/15 flex items-center justify-center mx-auto mb-4">
            <Sparkles className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-xl font-semibold mb-1.5">Let's finish setting up</h1>
          <p className="text-sm text-muted-foreground mb-5">
            Your crew needs a few details about your business to start working, that's what powers your personalization, your game plan, and every feature. Takes about 2 minutes.
          </p>
          <Button className="w-full" onClick={() => navigate("/onboarding")}>Complete setup</Button>
        </div>
      </div>
    );
  }

  // Group-by-lane, NEVER interleave (§2.5 hard rule). The default view is the ad-hoc lane
  // only (missionId null), a running goal appears in it as one compact notice line, not
  // as its turns. The scoped view is served pre-filtered, so this filter is a no-op there.
  const feedItems = [...(feed.data ?? [])]
    .reverse()
    .filter((i) => (goalId ? true : (i as { missionId?: number | null }).missionId == null));
  // The server persists the user's message as soon as the turn STARTS, not when it
  // finishes, so any refetch landing mid-flight (the 20s pending-actions poll, a window
  // refocus, an action's own invalidate) pulls the real row in while the optimistic echo
  // is still on screen, and the message renders TWICE until onSettled clears the echo.
  //
  // Suppress the PERSISTED row, never the echo. Hiding the echo instead looks like the
  // obvious fix and is wrong: while a turn is in flight the echo is the only copy that
  // is guaranteed to be rendered, so hiding it makes the message vanish for the whole
  // 5-10s the model is thinking. The echo always shows; its twin waits its turn.
  /** Invisible characters out, whitespace collapsed: two copies of one message compare equal. */
  const sameText = (s: string): string =>
    // parse-only: zero-width characters and whitespace
    (s ?? "").replace(/[​-‏⁠-⁤﻿]/g, "").replace(/\s+/g, " ").trim();

  const suppressPersistedEcho = (item: { agentType?: string | null; content?: string | null }) =>
    !!pendingMsg &&
    item?.agentType === "user" &&
    // Strip the choice marker first. It's appended server-side to the persisted copy, and
    // it's made of zero-width characters, which `trim()` does not remove, so comparing
    // raw text meant a chip answer never matched its own echo and both rendered at once.
    //
    // Named marker AND the whole invisible class, plus whitespace collapsed: the event
    // intake adds its own U+2064 markers, and a copy that differs by a newline is still
    // the same message. Every one of those makes this comparison fail, and a failed
    // comparison renders the owner's message twice. The phone had exactly this bug with
    // the marker, where nothing bounded it and the duplicate stayed for good.
    sameText(String(item?.content ?? "").split(CLARIFY_ANSWER_MARKER).join("")) === sameText(pendingMsg);

  // Pending approvals attach to the step that raised them, but only on the MOST RECENT
  // plan, step numbers repeat across turns, and an approval must never appear under an
  // unrelated step from an older card.
  // Only the newest answer card shows the mission tracker.
  //
  // Every card of a mission carries the mission payload, because each is a true snapshot of
  // where things stood when it was written. Rendering all of them stacked five trackers down
  // the feed, four of them stale, each with its own live "Do this next" button, so an old
  // card could fire a move that had already been done.
  // Follow the NEWEST answer card, not the newest one that happens to carry a mission.
  //
  // Searching for the latest card WITH a mission meant a mission finished ten turns ago kept
  // rendering forever: newer cards correctly carried nothing, so the search skipped past them
  // and found the stale one again. The server attaches the mission to every card while one is
  // running, so "the newest answer has no mission" is exactly equivalent to "nothing is
  // running", and then nothing should show.
  const newestAnswer = [...feedItems]
    .reverse()
    .find((i: { metadata?: unknown }) => (i.metadata as { kind?: string } | null)?.kind === "crew_answer");
  // Same rule for the question a card asks: only the newest one is live. An older card
  // still SHOWS what was asked and chosen, it just cannot be answered again.
  const newestAskId = newestAnswer?.id;
  const newestMissionCard = (newestAnswer?.metadata as { mission?: unknown } | null)?.mission ? newestAnswer : undefined;
  const newestMissionId = newestMissionCard?.id;
  // Same rule for the standing tiles (4.9 stars / 55 reviews / 7th of 8). They are derived
  // from the market read, so every turn that touched it carried a copy, and a six-step
  // goal run stacked the identical three tiles six times down one thread. They are a
  // STANDING, not a result: true once, not once per step. Newest card only.
  /**
   * The progress lines to show right now.
   *
   * ⚠️ Held across turns on purpose. Each step of a run is its own turn with its own runId,
   * so for the second or two before the new turn reports anything, `runProgress` is empty -
   * and the panel collapsed to "Your crew is thinking…", blanking five completed lines. Over
   * a five-step run that is five visible resets, which reads as the thing restarting rather
   * than progressing. Keep the last real list until a new one arrives.
   */
  const freshSteps = (runProgress.data?.steps ?? []) as Array<{ label: string; status: string; detail?: string }>;
  if (freshSteps.length) liveStepsRef.current = freshSteps;
  // ⚠️ Do NOT clear mid-run. A goal run is a chain of turns, and `chat.isPending` dips
  // false in the gap between each one, clearing there reproduces the exact blanking this
  // is meant to stop. Only forget the lines once the whole run is over.
  const runLive = !!goalRun && (goalRun.status === "running" || goalRun.status === "asking");
  if (!chat.isPending && !runLive) liveStepsRef.current = [];
  const liveSteps = freshSteps.length ? freshSteps : liveStepsRef.current;

  const newestTilesId = [...feedItems]
    .reverse()
    .find((i: { metadata?: unknown }) => {
      const t = (i.metadata as { tiles?: unknown } | null)?.tiles;
      return Array.isArray(t) && t.length > 0;
    })?.id;
  // The standing state the status line reports between turns.
  //
  // Read from its own query, NOT from the last feed card: the feed only carries the mission
  // on turns that were about the mission, so sourcing it there made the status line blank
  // itself the moment the owner asked about anything else, exactly when a persistent
  // indicator is most useful. A finished mission is not a current state, so it reads as
  // "Ready" rather than lingering as though still running.
  const liveMission = activeMission.data && !activeMission.data.complete ? activeMission.data : null;
  /**
   * A run is in flight and has a step to name, and when it is, it outranks `liveMission`
   * in the status line above the composer.
   *
   * `liveMission` comes from getActiveMission, which does not always resolve to the goal
   * the runner happens to be driving. So the bar fell through to its empty state and read
   * "Ready, nothing in progress." directly beneath a banner reading "Working through
   * You're rated 4.9★ · Step 3 of 4", with a Stop button beside it. One of those was
   * wrong and the owner had no way to tell which, the same way "7th of 6 nearby"
   * destroyed trust in a card that was otherwise correct. The runner knows what it is
   * doing; let it speak.
   */
  // `stepN === 0` is the "starting" placeholder the continue link raises before the goal is
  // fetched, it counts as running so the status line never says "nothing in progress"
  // beside a banner that is plainly about to run something.
  const runningNow = !!goalRun && goalRun.status === "running" && (goalRun.total > 0 || goalRun.stepN === 0);

  const newestStrategy = [...feedItems]
    .reverse()
    .find((i: { metadata?: unknown }) => (i.metadata as { kind?: string } | null)?.kind === "crew_strategy");
  const newestStrategyId = newestStrategy?.id;
  // Which step numbers actually EXIST to render into. A pending is only "placed" if the
  // newest plan really has that step, a turn can carry a stepped send and still render
  // as a crew_run card with no plan at all, and filtering on `step` alone made those
  // approvals vanish silently. Anything not placed falls back to the card below.
  const placedSteps = new Set<number>(
    (((newestStrategy?.metadata as { steps?: Array<{ n?: number }> } | null)?.steps ?? [])
      .map((s) => s?.n)
      .filter((n): n is number => typeof n === "number")),
  );
  // The turn that produced the newest plan. Placement must agree with the same rule the
  // step rows use, if a pending is skipped here but doesn't bind to a step either, the
  // approval disappears entirely and the owner never learns the emails weren't sent.
  const newestStrategyRunId = (newestStrategy?.metadata as { runId?: string } | null)?.runId;
  const unplacedPending = pendingQueue.filter(
    (p) =>
      !(
        newestStrategyId != null &&
        typeof p.step === "number" &&
        !!p.runId &&
        p.runId === newestStrategyRunId &&
        placedSteps.has(p.step)
      ),
  );

  // Analytics summary
  const pendingTasks = (tasks.data ?? []).filter(t => t.status === "awaiting_approval").length;
  // Reviews given no stars are left out of the average (rule 3); none with stars: "-".
  const avgStars = averageStars(reviews.data ?? []);
  const avgRating = avgStars == null ? "-" : avgStars.toFixed(1);
  const activeCampaigns = (campaigns.data ?? []).filter(c => c.status === "approved").length;
  const recentCalls = (calls.data ?? []).filter(c => {
    const d = new Date(c.createdAt);
    return Date.now() - d.getTime() < 7 * 24 * 60 * 60 * 1000;
  }).length;
  const scheduledPosts = (myPosts.data ?? []).filter(p => p.status === "queued" || p.status === "approved").length;

  return (
    <DashboardLayout fullHeight>
      {/* Header, one compact row. It was 81px: an h1, a subtitle restating what the
          highlighted sidebar item already says, and a full-size button. On a 650px-tall
          window that plus the top bar and trial banner ate 27% of the screen before a
          single message, so the composer needed a scroll to reach. The title still
          toggles the weekly metrics panel; that panel largely duplicates the Dashboard,
          so it's a disclosure rather than something occupying the page by default. */}
      <header className="border-b border-border px-6 py-2 flex items-center justify-between gap-3 shrink-0">
        {/* The weekly stats tiles that used to live here are GONE, Pending Approvals,
            Avg Rating, Campaigns (7 days), Calls (7 days) are all on the Dashboard, and
            a second copy pinned above the conversation cost a row of the screen to tell
            the owner something they didn't come to this page for. */}
        <h1 className="font-display text-base font-bold truncate">AI Crew Feed</h1>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs shrink-0"
          onClick={() => generateBriefing.mutate()}
          disabled={generateBriefing.isPending}
        >
          {generateBriefing.isPending ? (
            <Loader2 className="w-3 h-3 mr-1.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3 h-3 mr-1.5" />
          )}
          Daily Briefing
        </Button>
      </header>

      {/* Scoped goal view (§2.5): only this goal's turns render below, a self-contained
          thread that reads as one story. The bar is the exit back to the ad-hoc lane. */}
      {goalId && (
        <div className="flex items-center gap-2 border-b border-border bg-primary/5 px-6 py-2">
          <Target className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="min-w-0 truncate text-[13px] font-medium text-foreground">
            Goal: {(scopedGoal as { title?: string } | undefined)?.title ?? "loading…"}
          </span>
          {(scopedGoal as { doneCount?: number; totalCount?: number } | undefined)?.totalCount ? (
            <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">
              {(scopedGoal as { doneCount: number }).doneCount}/{(scopedGoal as { totalCount: number }).totalCount} done
            </span>
          ) : null}
          <button
            onClick={() => navigate("/assistant")}
            className="ml-auto shrink-0 text-[12px] font-medium text-muted-foreground hover:text-foreground"
          >
            ← All conversations
          </button>
        </div>
      )}

      {/* Feed (scrollable), the chat keeps full height. */}
      <div className="relative flex-1 min-h-0">
        <div ref={feedContainerRef} onScroll={onFeedScroll} className="h-full overflow-y-auto p-6 space-y-3">
        {/* What the crew noticed on its own, above the conversation, the owner shouldn't
            have to know the right question to ask before anything useful happens. Ad-hoc
            lane only: inside a goal's thread it would be off-topic by definition. */}
        {!goalId && <NoticedCard onAct={(prompt) => sendChat(prompt, { fromCard: true })} busy={chat.isPending} />}
        {feed.isLoading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : feedItems.length === 0 && !pendingMsg && goalId ? (
          // A goal thread with no turns yet, started before lane-scoping, or brand new.
          // Honest and goal-specific: the generic "pick a starting point" tiles would
          // invite off-topic sends INTO this goal's lane.
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
              <Target className="w-8 h-8 text-primary" />
            </div>
            <h3 className="font-semibold text-lg mb-2">No conversation on this goal yet</h3>
            <p className="text-muted-foreground text-sm max-w-sm">
              Everything the crew does on it from now on lands here. Press Continue on the
              goal card, or ask about it below.
            </p>
          </div>
        ) : feedItems.length === 0 && !pendingMsg ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
              <Zap className="w-8 h-8 text-primary" />
            </div>
            <h3 className="font-semibold text-lg mb-2">Your crew is ready</h3>
            <p className="text-muted-foreground text-sm max-w-sm mb-6">
              Pick a starting point below, or ask your crew anything.
            </p>
            {(promptSuggestions.data?.length ?? 0) > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-xl mb-6">
                {promptSuggestions.data!.slice(0, 6).map((s) => {
                  const Icon = PROMPT_ICONS[s.icon] ?? Sparkles;
                  return (
                    <button
                      key={s.id}
                      onClick={() => useTemplate(s.prompt)}
                      className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left hover:border-primary/40 hover:bg-muted/40 transition-colors"
                    >
                      <span className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 text-primary">
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium truncate">{s.label}</span>
                        <span className="block text-[11px] text-muted-foreground truncate">{s.reason ?? s.category}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <Button variant="outline" onClick={() => generateBriefing.mutate()} disabled={generateBriefing.isPending}>
              {generateBriefing.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Zap className="w-4 h-4 mr-2" />}
              Generate First Briefing
            </Button>
          </div>
        ) : (
          <>
          {feedItems.map((item) => {
            // Its optimistic twin is already on screen at the bottom, rendering this
            // too is the double-message bug. Only ever skipped while a turn is in
            // flight; once pendingMsg clears, this row is the one you keep.
            if (suppressPersistedEcho(item)) return null;
            const isNewestStrategy = item.id === newestStrategyId;
            const Icon = AGENT_ICONS[item.agentType] ?? Zap;
            const borderColor = FEED_TYPE_COLORS[item.feedType] ?? "border-l-border";
            const isUser = item.agentType === "user";
            // An answer to one of OUR popups. Rendered as a small aside, picking a chip
            // is not the same speech act as typing a message, and showing it as one made
            // the transcript read like the owner had said something they never said.
            // parse-only: our own marker
            if (isUser && String(item.content ?? "").includes(CLARIFY_ANSWER_MARKER)) {
              return (
                <div key={item.id} data-focus-id={String(item.id)} className="scroll-mt-20 flex justify-end">
                  <span className="text-[11px] text-muted-foreground italic">
                    {(() => {
                      const said = String(item.content).split(CLARIFY_ANSWER_MARKER).join("").trim();
                      // "you chose" is for a choice the owner made. A step the runner fired
                      // is the crew's own move, and claiming otherwise reads as the app
                      // putting words in their mouth.
                      return isCrewStep(said)
                        ? <>working through “{choiceLabel(said)}”</>
                        : <>you chose “{choiceLabel(said)}”</>;
                    })()}
                  </span>
                </div>
              );
            }
            // Deep-link an action to its surface, so the owner acts without hunting tabs.
            const meta = item.metadata as { link?: string; cta?: string } | null;
            const actionLink = !isUser ? meta?.link : undefined;
            const actionCta = meta?.cta || "Open";

            // A strategy turn is ONE card: the crew's read of the goal, then the plan as
            // rows. Each row carries its own artifacts, so the plan and the receipts are
            // the same object, no separate "drafted a post" cards repeating it above.
            if ((item.metadata as any)?.kind === "crew_strategy" || (item.metadata as any)?.kind === "crew_answer") {
              const cardRunId = (item.metadata as any).runId as string | undefined;
              // A research goal's report renders as the brief, verdict, tiles, one line per
              // step, instead of the acting-goal body. Only when the server built one; an
              // older run, or a run whose brief failed, gets the ordinary body below.
              const rb = (item.metadata as any)?.researchBrief as ResearchBriefPayload | undefined;
              const steps = ((item.metadata as any).steps ?? []) as Array<{
                n: number; title: string; why?: string; how?: string; howLabel?: string;
                offer?: { label: string; prompt: string };
                state: "running" | "now" | "owner" | "next"; evidence?: string;
                artifacts?: Array<{ label: string; link?: string; cta?: string }>;
              }>;
              const BADGE: Record<string, { text: string; cls: string }> = {
                running: { text: "Running", cls: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25" },
                now: { text: "Just did", cls: "bg-primary/10 text-primary border-primary/25" },
                owner: { text: "Your move", cls: "bg-amber-500/10 text-amber-400 border-amber-500/25" },
              };
              // What the crew produced moves BEHIND the arrow: receipts are proof, and
              // only the part that needs the owner belongs in front of them. Built from the
              // same `steps` this card already carries, so nothing new is fetched.
              // ⚠️ A run report shows EVERY step.
              //
              // The filter below is right for an ordinary turn, the panel is for receipts,
              // so a step that produced nothing has nothing to prove. A run report is the
              // opposite: its whole job is to account for all six steps, including the ones
              // that produced nothing and the ones waiting on the owner. Filtering those out
              // would leave the report card describing work its own panel refused to list.
              const isRunReport = !!(item.metadata as { runReport?: boolean } | null)?.runReport;
              const crewSteps = isRunReport
                ? steps
                : steps.filter((s) => (s.artifacts?.length ?? 0) > 0 || s.state === "running" || !!(s as { evidence?: string }).evidence);
              return (
                <div key={item.id} data-focus-id={String(item.id)} className="scroll-mt-20 flex gap-3">
                  <div className="w-8 h-8 shrink-0" />
                  <CrewCard
                    time={item.createdAt}
                    crewCount={crewSteps.length + (((item.metadata as any)?.sources?.length) ?? 0)}
                    crewOpen={isRunReport}
                    checkedCount={((item.metadata as any)?.sources?.length) ?? 0}
                    crew={
                      <CrewWork
                        steps={crewSteps}
                        sources={(item.metadata as any)?.sources}
                        onPrefetch={(l) => prefetchFeedLink(utils, l)}
                        onOpen={(l) => { prefetchFeedLink(utils, l); openFeedLink(l, navigate); }}
                      />
                    }
                  >
                    <div>
                      {rb && (
                        <ResearchResult
                          brief={rb}
                          cardId={String(item.id)}
                          busy={chat.isPending}
                          onAsk={(p) => sendChat(p, { fromCard: true })}
                        />
                      )}
                      {/* Claude's reply as written: nothing of it is cut beside the cards (audit category C, 10-06). */}
                      {!rb && item.content && (
                        <CrewReply markdown={item.content} />
                      )}
                      {/* The result cards this turn's actions produced, a lapsed-customer
                          list, a numbers readout, a before/after, a schedule. Right under
                          the reply, because they ARE the answer; see shared/cards.ts. */}
                      <TurnCards cards={(item.metadata as any)?.cards} busy={chat.isPending} onAct={(p) => sendChat(p, { fromCard: true })} />
                      {/* What the crew MADE, in the reply. The receipts used to end with
                          directions to a tab; the owner now sees the post or the flyer and
                          can keep it without going anywhere. See ArtifactPreviews. */}
                      <ArtifactPreviews
                        previews={((item.metadata as any)?.previews ?? []) as ArtifactPreviewT[]}
                        onOpen={(l) => { prefetchFeedLink(utils, l); openFeedLink(l, navigate); }}
                      />
                      {/* The question, answered where it was asked. Live only on the newest
                          card, so an older one can't rewind the conversation. */}
                      {(item.metadata as any)?.clarify && (
                        <InlineAsk
                          ask={(item.metadata as any).clarify as InlineClarify}
                          busy={chat.isPending}
                          live={item.id === newestAskId}
                          onAnswer={(text, asChoice) => sendChat(text, { clarifyAnswer: true, renderAsChoice: asChoice })}
                        />
                      )}
                      {/* The numbers the verdict rests on. Server-built from the market
                          this turn measured; absent on turns that measured nothing. */}
                      <ReplyTiles tiles={!rb && item.id === newestTilesId ? (item.metadata as any)?.tiles : undefined} />

                      {/* The researched plan IS the answer, lead with it, right under the
                          verdict and its numbers, ABOVE the levers and the "your move" steps.
                          It's the part actually built from what we measured (income, capacity,
                          demographics), so it's what the owner came for. The tool-offers below
                          are what the crew CAN do; this is what it THINKS. */}
                      {(item.metadata as any)?.strategy && (
                        <div className="mt-2">
                          <GrowthStrategy
                            strategy={(item.metadata as any).strategy}
                            onAsk={(p, o) => sendChat(p, { ...o, fromCard: true })}
                            busy={chat.isPending}
                          />
                        </div>
                      )}

                      {/* Finished work and work-that-needs-you are NOT equal weight. Four
                          "Just did" rows were taking 4x the space of the one step the owner
                          had to act on, which is what made a plan feel cluttered even once
                          each row collapsed. So the crew's output becomes a strip of
                          receipts, glanceable, one click to the artifact, and only
                          "Your move" gets a full card. Nothing is hidden: the strip expands
                          into the same detailed rows. */}
                      {!rb && (() => {
                        const indexed = steps.map((s, i) => ({ s, i }));
                        // A step holding a pending send is NOT done, it is the one thing
                        // waiting on the owner. Classified by `state` alone it landed in
                        // the receipts strip and its approval got collapsed into a chip,
                        // which is exactly how someone misses that emails never went out.
                        const awaitsOwner = (x: { s: { n: number; state: string } }) =>
                          x.s.state === "owner" ||
                          (isNewestStrategy && pendingQueue.some((p) => p.step === x.s.n));
                        // "Did something" = the crew produced a real artifact AND it isn't
                        // waiting on the owner. A step with NO artifact did nothing, counting
                        // it under "your crew did N things" with a ✓ is exactly how an empty
                        // "Next up" step looked completed ("did 4 things" when it did 2). Those
                        // drop to the open list below, where renderStep badges them "Next up".
                        const didSomething = (x: { s: { n: number; state: string; artifacts?: Array<unknown>; evidence?: string } }) =>
                          // An analysis step (measure, competitors) produces no browsable artifact -
                          // its whole result is the evidence line, but it DID the work. Count evidence,
                          // or a done step with a result reads "Next up" here while the crew panel says Done.
                          !awaitsOwner(x) && (((x.s.artifacts?.length ?? 0) > 0) || !!x.s.evidence);
                        // "next" = the crew CAN do this and deferred it, so the owner pulls it
                        // from the Next-up list. Only while un-drafted and un-requested; once it
                        // has an artifact it's Done, once requested it's on its way.
                        const isNext = (x: { s: { n: number; state: string; artifacts?: Array<unknown> } }, i: number) =>
                          x.s.state === "next" && !((x.s.artifacts?.length ?? 0) > 0) && !nextRequested[`${item.id}:${i}`];
                        const doneSteps = indexed.filter((x) => didSomething(x));
                        const nextSteps = indexed.filter((x) => isNext(x, x.i));
                        // Exclude ALL "next" steps from Your move, they're either in the Next-up
                        // list (active) or hidden (already requested, drafting in a new turn).
                        const ownerSteps = indexed.filter((x) => !didSomething(x) && x.s.state !== "next");
                        const doneKey = `${item.id}:done`;
                        // Open by default. The drafted artifacts, a landing page, an offer -
                        // ARE the value the owner wants to see; hiding them behind a chip that
                        // shows only the step title is why "the page was drafted but never
                        // shown". The heavy market/strategy analysis keeps its own collapse
                        // (the breakdown toggle); the crew's actual OUTPUT does not.
                        const doneOpen = openSteps[doneKey] ?? true;
                        const renderStep = ({ s, i }: { s: (typeof steps)[number]; i: number }) => {
                          // A "now" step the crew never produced anything for is still
                          // planned, not done, don't claim credit the artifacts don't back.
                          const done = s.state !== "now" || !!s.artifacts?.length || !!(s as { evidence?: string }).evidence;
                          const badge = BADGE[s.state === "now" && !done ? "planned" : s.state]
                            ?? { text: "Next up", cls: "bg-muted text-muted-foreground border-border" };
                          // Collapsed by default. A five-step plan with every `why`,
                          // instruction and artifact expanded was a long vertical scroll
                          // you had to read end-to-end to find the one thing needing you.
                          // Default view is five scannable rows; you open the step you're
                          // acting on. "Your move" steps start OPEN, they're the ones
                          // with something to do, and hiding the instruction behind a
                          // click is how a doable step goes back to being a slogan.
                          const stepKey = `${item.id}:${i}`;
                          // A send waiting on approval belongs to THIS step. Rendered here
                          // it replaces the artifact CTA, which used to navigate to
                          // /review-requests and strand the owner on a page with no send
                          // in sight, and it removes the second, disconnected approval
                          // card that was easy to scroll past entirely.
                          const stepPending = isNewestStrategy
                            ? pendingQueue.find((p) => p.step === s.n)
                            : undefined;
                          const stepResolved = isNewestStrategy ? resolvedPendings[s.n] : undefined;
                          // Open by default when there's something to SEE, an owner step's
                          // instruction, a pending send, or a real artifact (the drafted page /
                          // offer). A "Just did" step whose artifact stays hidden is the whole
                          // "it drafted the page but doesn't show it" complaint.
                          const isOpen = openSteps[stepKey] ?? (s.state === "owner" || !!stepPending || (s.artifacts?.length ?? 0) > 0);
                          const primary = s.artifacts?.find((a) => a.link);
                          const hasDetail = !!s.how || (s.artifacts?.length ?? 0) > 0 || !!s.evidence;
                          return (
                            <div key={i} className="rounded-lg border border-border/50 bg-background/40">
                              <div className="flex gap-2.5 px-2.5 py-2">
                                <span className="mt-0.5 w-5 h-5 shrink-0 rounded-full bg-muted/60 border border-border text-[11px] font-medium flex items-center justify-center text-muted-foreground">
                                  {s.n > 0 ? s.n : "+"}
                                </span>
                                <div className="flex-1 min-w-0">
                                  {/* Wraps, and the title only truncates from `sm`. At 375px
                                      the title, badge and CTA cannot share a line, held on
                                      one row, the title collapsed to "B…" and the badge sat
                                      on top of the CTA. Now the CTA drops to its own line
                                      and the title gets the width it needs. */}
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-medium text-foreground min-w-0 sm:truncate">{s.title}</span>
                                    <span className={`shrink-0 rounded-full border px-1.5 py-px text-[10px] font-medium ${badge.cls}`}>
                                      {badge.text}
                                    </span>
                                    {/* The CTA rides on the title row rather than sitting
                                        under a paragraph, it's the thing you click. */}
                                    <div className="ml-auto flex items-center gap-1.5 shrink-0">
                                      {/* The approval outranks the artifact link: this step
                                          hasn't finished, it's waiting on the owner. */}
                                      {stepPending ? (
                                        <Button size="sm" className="h-7 text-xs" onClick={() => setConfirmOpen(true)}>
                                          Review &amp; send
                                        </Button>
                                      ) : FEATURE_FEED_CARDS && primary?.link && (
                                        <button
                                          onMouseEnter={() => prefetchFeedLink(utils, primary.link!)}
                                          onClick={() => { prefetchFeedLink(utils, primary.link!); openFeedLink(primary.link!, navigate); }}
                                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline whitespace-nowrap"
                                        >
                                          {primary.cta || "Open"} <ArrowRight className="w-3 h-3" />
                                        </button>
                                      )}
                                      {hasDetail && (
                                        <button
                                          onClick={() => setOpenSteps((m) => ({ ...m, [stepKey]: !isOpen }))}
                                          aria-expanded={isOpen}
                                          aria-label={isOpen ? "Hide details" : "Show details"}
                                          className="p-1 -m-1 text-muted-foreground/70 hover:text-foreground"
                                        >
                                          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {s.why && (
                                    <p className={`text-xs text-muted-foreground mt-0.5 leading-snug ${isOpen ? "" : "line-clamp-1"}`}>{s.why}</p>
                                  )}
                                  {isOpen && (
                                    <>
                                      {/* Unmissable, and in context. Amber because nothing
                                          has gone out yet and the owner is the gate. */}
                                      {/* What happened, once they've decided. Replaces the
                                          approval rather than removing it, so an
                                          irreversible send always leaves a receipt. */}
                                      {!stepPending && stepResolved && (
                                        <div className={`mt-1.5 rounded-lg border px-2.5 py-1.5 flex items-center gap-1.5 text-xs ${
                                          stepResolved.outcome === "sent"
                                            ? "border-emerald-500/30 bg-emerald-500/[0.07] text-emerald-400"
                                            : "border-border bg-muted/30 text-muted-foreground"
                                        }`}>
                                          {stepResolved.outcome === "sent"
                                            ? <Check className="w-3.5 h-3.5 shrink-0" />
                                            : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                                          <span>{stepResolved.label}</span>
                                        </div>
                                      )}
                                      {stepPending && (
                                        <div className="mt-1.5 rounded-lg border border-amber-500/40 bg-amber-500/[0.08] px-2.5 py-2">
                                          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-amber-400 font-medium">
                                            <ShieldCheck className="w-3.5 h-3.5" /> Waiting on you, nothing has been sent
                                          </div>
                                          <p className="text-xs text-foreground/90 mt-1 leading-relaxed">
                                            {stepPending.description || stepPending.title}
                                            {stepPending.recipients?.length > 0 && (
                                              <> <span className="text-muted-foreground">
                                                ({stepPending.recipients.length} recipient{stepPending.recipients.length === 1 ? "" : "s"})
                                              </span></>
                                            )}
                                          </p>
                                          <div className="mt-2 flex items-center gap-2">
                                            <Button size="sm" className="h-7 text-xs" onClick={() => setConfirmOpen(true)}>
                                              Review recipients &amp; send
                                            </Button>
                                            <button onClick={dequeuePending} className="text-[11px] text-muted-foreground hover:text-foreground">
                                              Not now
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                      {/* The instruction for a "Your move" step, the part
                                          they act on, often the exact wording to paste. */}
                                      {s.how && (
                                        <div className="mt-1.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-2.5 py-2">
                                          {/* A research run's last step is a decision brief, not a
                                              to-do, the server names the box accordingly. */}
                                          <p className="text-[10px] uppercase tracking-wide text-amber-400/90 font-medium mb-0.5">{s.howLabel ?? "How to do it"}</p>
                                          <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap">{s.how}</p>
                                          {/* The half of this step the crew CAN do. They walk
                                              into the gym; we make the flyer they walk in
                                              with. Sends the prompt back through the normal
                                              orchestrator, same routing, same approvals,
                                              same artifacts, so the button adds no new
                                              execution path, just removes the typing. */}
                                          {s.offer && (
                                            <Button
                                              size="sm"
                                              className="mt-2 h-7 text-xs"
                                              disabled={chat.isPending || !!usedOffers[stepKey]}
                                              onClick={() => { setUsedOffers((m) => ({ ...m, [stepKey]: true })); sendChat(s.offer!.prompt, { fromCard: true }); }}
                                            >
                                              {usedOffers[stepKey]
                                                ? <><Check className="w-3 h-3 mr-1.5" /> Asked for it</>
                                                : <><Sparkles className="w-3 h-3 mr-1.5" /> {s.offer.label}</>}
                                            </Button>
                                          )}
                                        </div>
                                      )}
                                      {/* One home per paragraph, see client/src/lib/stepProse.ts.
                                          The crew panel carries the prose for finished work;
                                          the body carries it for the step the owner must act
                                          on. Rendering it unconditionally here is what put an
                                          owner step's instruction on screen twice. */}
                                      {s.evidence && showsProse(s, "body") && (
                                        <p className="text-[11px] text-emerald-400/80 mt-1">{s.evidence}</p>
                                      )}
                                      {!!s.artifacts?.length && (
                                        <div className="mt-1.5 space-y-1">
                                          {s.artifacts.map((a, j) => (
                                            <div key={j} className="rounded-lg border border-border/70 bg-muted/20 px-2.5 py-1.5">
                                              <p className="text-xs text-muted-foreground leading-snug">{a.label}</p>
                                              {FEATURE_FEED_CARDS && a.link && a !== primary && (
                                                <button
                                                  onMouseEnter={() => prefetchFeedLink(utils, a.link!)}
                                                  onClick={() => { prefetchFeedLink(utils, a.link!); openFeedLink(a.link!, navigate); }}
                                                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                                                >
                                                  {a.cta || "Open"} <ArrowRight className="w-3 h-3" />
                                                </button>
                                              )}
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        };
                        // Artifact-level, not step-level. ONE plan step can produce TWO
                        // deliverables, "Increase local visibility" made a GEO report AND a
                        // landing page, but shown as a single step-chip that links only to GEO,
                        // the page went unseen unless you expanded twice. So flatten: every
                        // artifact is its own "thing the crew did", counted and openable on its
                        // own. GEO is one, the landing page is one, the offer is one → "did 3".
                        const doneArtifacts = doneSteps.flatMap(({ s }) => s.artifacts ?? []);
                        return (
                          <div className="mt-3 space-y-3">
                            {/* Moved into the crew panel behind the arrow - see CrewCard.
                                Kept here, guarded, because it is the same data and this is
                                the one line to flip if the panel turns out worse. */}
                            {false && doneArtifacts.length > 0 && (
                              <div className="rounded-lg border border-border/50 bg-background/40 px-2.5 py-2">
                                <button
                                  onClick={() => setOpenSteps((m) => ({ ...m, [doneKey]: !doneOpen }))}
                                  aria-expanded={doneOpen}
                                  className="w-full flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"
                                >
                                  <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                  <span className="font-medium text-foreground">
                                    Your crew did {doneArtifacts.length} thing{doneArtifacts.length === 1 ? "" : "s"}
                                  </span>
                                  <ChevronDown className={`w-3.5 h-3.5 ml-auto shrink-0 transition-transform ${doneOpen ? "rotate-180" : ""}`} />
                                </button>
                                {doneOpen && (
                                  <div className="mt-2 space-y-1.5">
                                    {doneArtifacts.map((a, k) => (
                                      <div key={k} className="rounded-lg border border-border/60 bg-background/40 px-2.5 py-2">
                                        <p className="text-xs text-foreground/90 leading-snug">{a.label}</p>
                                        {FEATURE_FEED_CARDS && a.link && (
                                          <button
                                            onMouseEnter={() => prefetchFeedLink(utils, a.link!)}
                                            onClick={() => { prefetchFeedLink(utils, a.link!); openFeedLink(a.link!, navigate); }}
                                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                                          >
                                            {a.cta || "Open"} <ArrowRight className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                            {/* Next up, crew-doable levers deliberately deferred so a growth
                                answer isn't a wall of drafts. Selectable (all on by default);
                                "Draft selected" sends their prompts back through the orchestrator
                                and they leave the list on their way to Done. */}
                            {nextSteps.length > 0 && (() => {
                              const selKey = (i: number) => `${item.id}:${i}`;
                              const selected = nextSteps.filter(({ i }) => !nextDeselected[selKey(i)]);
                              const draftSelected = () => {
                                if (!selected.length || chat.isPending) return;
                                const lines = selected.map(({ s }) => `- ${s.offer?.prompt ?? s.title}`).join("\n");
                                sendChat(`Draft these for me:\n${lines}`, { fromCard: true });
                                setNextRequested((m) => {
                                  const n = { ...m };
                                  selected.forEach(({ i }) => { n[selKey(i)] = true; });
                                  return n;
                                });
                              };
                              return (
                                <div className="rounded-lg border border-border/50 bg-background/40 px-2.5 py-2">
                                  <div className="flex items-center gap-2 text-xs mb-1.5">
                                    <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                                    <span className="font-medium text-foreground">Next up, I can draft these too</span>
                                  </div>
                                  <div className="space-y-0.5">
                                    {nextSteps.map(({ s, i }) => {
                                      const on = !nextDeselected[selKey(i)];
                                      return (
                                        <button
                                          key={i}
                                          type="button"
                                          onClick={() => setNextDeselected((m) => ({ ...m, [selKey(i)]: on }))}
                                          className="w-full flex items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted/40"
                                        >
                                          <span className={`mt-0.5 w-4 h-4 shrink-0 rounded border flex items-center justify-center ${on ? "bg-primary border-primary" : "border-border"}`}>
                                            {on && <Check className="w-3 h-3 text-primary-foreground" />}
                                          </span>
                                          <span className="flex-1 min-w-0">
                                            <span className="text-xs font-medium text-foreground">{s.title}</span>
                                            {s.why && <span className="block text-[11px] text-muted-foreground leading-snug line-clamp-1">{s.why}</span>}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="mt-2">
                                    <Button size="sm" className="h-7 text-xs" disabled={!selected.length || chat.isPending} onClick={draftSelected}>
                                      <Sparkles className="w-3 h-3 mr-1.5" /> Draft selected ({selected.length})
                                    </Button>
                                  </div>
                                </div>
                              );
                            })()}
                            {/* The part that needs them. Never collapsed, never a chip.
                                Grouped by WHEN: an owner handed five equally-urgent steps
                                does none of them, so the plan says what starts this week
                                and what can wait. Headings only appear once there's more
                                than one group, a single heading is just noise. */}
                            {(() => {
                              const H: Array<{ key: string; label: string }> = [
                                { key: "week", label: "This week" },
                                { key: "month", label: "This month" },
                                { key: "quarter", label: "Next 90 days" },
                              ];
                              const groups = H
                                .map((h) => ({ ...h, rows: ownerSteps.filter((x) => (x.s as any).horizon === h.key) }))
                                .filter((g) => g.rows.length > 0);
                              // Anything the server couldn't phase still has to render.
                              const ungrouped = ownerSteps.filter((x) => !H.some((h) => h.key === (x.s as any).horizon));
                              if (groups.length <= 1) return <>{ownerSteps.map(renderStep)}</>;
                              return (
                                <>
                                  {groups.map((g) => (
                                    <div key={g.key} className="space-y-1.5">
                                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground/70 pt-1">
                                        {g.label}
                                      </div>
                                      {g.rows.map(renderStep)}
                                    </div>
                                  ))}
                                  {ungrouped.map(renderStep)}
                                </>
                              );
                            })()}
                    {/* The rest of the turn, market analysis, partners, strategy, in
                        one fixed order beneath the plan, instead of as separate feed rows
                        that raced the reply and landed above the question. */}
                    <CrewAnswer
                      payload={(() => {
                        const md = item.metadata as any;
                        const base = item.id === newestMissionId ? md : { ...md, mission: undefined };
                        // A card shows the breakdown ONLY when it computed one.
                        //
                        // ⚠️ It used to be carried forward onto every answer that didn't have
                        // its own, so the standing and strategy "ride along". In practice that
                        // meant the row "See where you stand vs nearby competitors, nearby
                        // partners to reach & the full growth strategy" appeared under every
                        // single reply, including "drafted an introduction to Blacksmith" and
                        // a two-line offer card. It is a standing report about the business,
                        // not about this turn, and repeating it under an unrelated answer is
                        // like stapling a P&L to every email: it costs space on every card,
                        // makes every reply look identical, and teaches the owner to skip it -
                        // so it isn't read on the one turn it actually matters.
                        //
                        // The continuity it was reaching for is already carried by the mission
                        // status line above the composer, which is persistent chrome rather
                        // than something re-stated in the transcript.
                        return base;
                      })()}
                      onAct={(p, o) => sendChat(p, { ...o, fromCard: true })}
                      busy={chat.isPending}
                    />
                    {/* An answer that leads somewhere, a file sent in chat going to the form
                        that makes the document, carries its door on the card itself. */}
                    {actionLink && (item.metadata as any)?.kind === "crew_answer" && (
                      <button
                        onMouseEnter={() => prefetchFeedLink(utils, actionLink)}
                        onClick={() => { prefetchFeedLink(utils, actionLink); openFeedLink(actionLink, navigate); }}
                        className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-xs font-medium px-2.5 py-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {actionCta} <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {/* Start sits UNDER the plan: the owner reads what is proposed, then
                        commits. Above it, they were being asked to agree to something they
                        had not seen yet. */}
                    {/* ⚠️ Never on a run report.
                        A report describes work that already happened. Offering "Start this
                        plan" underneath it invites the owner to run the same five steps
                        again, and the button's own lookup then fails, because the report
                        lives in the goal's lane. It is a receipt, not a proposal. */}
                    {!isRunReport && steps.some((st) => (st.artifacts?.length ?? 0) === 0 && st.state !== "now") && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          className="h-9 text-[13px] font-semibold"
                          disabled={startPlan.isPending || startedPlans[item.id]}
                          onClick={() => {
                            setStartedPlans((m) => ({ ...m, [item.id]: true }));
                            startPlan.mutate({ feedItemId: item.id });
                          }}
                        >
                          {startedPlans[item.id]
                            ? <><Check className="w-3.5 h-3.5 mr-1.5" /> Started</>
                            : <><Play className="w-3.5 h-3.5 mr-1.5" /> Start this plan</>}
                        </Button>
                        <span className="text-[11px] text-muted-foreground">
                          I'll work through it and only interrupt when something needs you.
                        </span>
                      </div>
                    )}
                          </div>
                        );
                      })()}
                    </div>
                  </CrewCard>
                </div>
              );
            }

            // A persisted "crew_run" card renders as a collapsible steps drill-down (not a
            // chat bubble), so the run's steps survive a reload.
            if ((item.metadata as any)?.kind === "crew_run") {
              const steps = ((item.metadata as any).steps ?? []) as any[];
              if (steps.length < 2) return null;
              const shown = !!runStepsShown[item.id];
              return (
                <div key={item.id} data-focus-id={String(item.id)} className="scroll-mt-20 flex gap-3">
                  <div className="w-8 h-8 shrink-0" />
                  <div className="flex-1 max-w-none">
                    <button
                      type="button"
                      onClick={() => setRunStepsShown((m) => ({ ...m, [item.id]: !m[item.id] }))}
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {shown ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      {shown ? "Hide steps" : `Show steps (${steps.length})`}
                    </button>
                    {shown && (
                      <div className="mt-1.5 space-y-0.5 rounded-lg border border-border bg-muted/20 px-2 py-1.5">
                        {steps.map((s: any, i: number) => {
                          const hasDetail = !!(s.detail || s.link);
                          const k = `${item.id}-${i}`;
                          const open = !!runStepOpen[k];
                          return (
                            <div key={i}>
                              <button
                                type="button"
                                onClick={() => hasDetail && setRunStepOpen((m) => ({ ...m, [k]: !m[k] }))}
                                className={`w-full flex items-center gap-2 text-xs rounded px-1 py-0.5 text-left ${hasDetail ? "hover:bg-muted/50 cursor-pointer" : "cursor-default"}`}
                              >
                                {s.status === "failed"
                                  ? <span className="w-3 h-3 shrink-0 text-center text-red-500 leading-none">×</span>
                                  : <Check className="w-3 h-3 text-emerald-500 shrink-0" />}
                                <span className="flex-1 text-muted-foreground">{s.label}</span>
                                {hasDetail && (open
                                  ? <ChevronUp className="w-3 h-3 text-muted-foreground/60 shrink-0" />
                                  : <ChevronDown className="w-3 h-3 text-muted-foreground/60 shrink-0" />)}
                              </button>
                              {open && hasDetail && (
                                <div className="ml-5 mt-0.5 mb-1 rounded-md bg-background/60 border border-border/60 px-2.5 py-1.5">
                                  {s.detail && <p className="text-[11px] text-muted-foreground whitespace-pre-wrap leading-snug">{s.detail}</p>}
                                  {s.link && (
                                    <button
                                      type="button"
                                      onClick={() => navigate(s.link)}
                                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                                    >
                                      View <ArrowRight className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            // The morning briefing card, structured payload, rendered by Jett.
            if ((item.metadata as any)?.kind === "daily_briefing" && (item.metadata as any)?.payload) {
              return (
                <div key={item.id} data-focus-id={String(item.id)} className="scroll-mt-20 flex gap-3">
                  <div className="w-8 h-8 shrink-0" />
                  <div className="flex-1 min-w-0 max-w-2xl">
                    <DailyBriefing
                      payload={(item.metadata as any).payload}
                      generatedAt={item.createdAt as any}
                      runningTaskId={runningTaskId}
                      onRun={(taskId) => { setRunningTaskId(taskId); runTask.mutate({ taskId }); }}
                    />
                  </div>
                </div>
              );
            }

            // The growth strategy, what the BUSINESS should do, phased.
            if ((item.metadata as any)?.kind === "growth_strategy") {
              return (
                <div key={item.id} data-focus-id={String(item.id)} className="scroll-mt-20 flex gap-3">
                  <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 agent-system">
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 min-w-0 max-w-none">
                    <GrowthStrategy strategy={(item.metadata as any).strategy} onAsk={(p, o) => sendChat(p, { ...o, fromCard: true })} busy={chat.isPending} />
                  </div>
                </div>
              );
            }

            // The full local market analysis, sections, league table, takeaway.
            if ((item.metadata as any)?.kind === "market_report") {
              const rep = (item.metadata as any).report;
              return (
                <div key={item.id} data-focus-id={String(item.id)} className="scroll-mt-20 flex gap-3">
                  <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 agent-geo_seo">
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 min-w-0 max-w-none">
                    <MarketReport report={rep} onAct={(p) => sendChat(p, { fromCard: true })} busy={chat.isPending} />
                  </div>
                </div>
              );
            }

            // Real nearby businesses the crew found, rendered as an interactive card in
            // the reply itself. The payload rides in the feed item's metadata because
            // chat history is text-only, this way it survives a reload.
            if ((item.metadata as any)?.kind === "partner_picks") {
              const picks = ((item.metadata as any).partners ?? []) as any[];
              const pickMode = ((item.metadata as any).mode === "customer" ? "customer" : "partner") as "customer" | "partner";
              return (
                <div key={item.id} data-focus-id={String(item.id)} className="scroll-mt-20 flex gap-3">
                  <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 agent-system">
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 min-w-0 max-w-none space-y-2">
                    {item.content && <p className="text-sm text-muted-foreground">{item.content}</p>}
                    <PartnerPicks partners={picks} mode={pickMode} />
                  </div>
                </div>
              );
            }

            return (
              <div
                key={item.id}
                data-focus-id={String(item.id)}
                className={`scroll-mt-20 flex gap-3 ${isUser ? "flex-row-reverse" : ""}`}
              >
                {crewByAgentType(item.agentType) ? (
                  <CrewAvatar member={crewByAgentType(item.agentType)!} size={32} />
                ) : (
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 agent-${item.agentType}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                )}
                {/* min-w-0 is load-bearing: without it a flex child refuses to shrink and
                    a long word / URL overflows the bubble instead of wrapping. */}
                <div className={`flex-1 min-w-0 max-w-none ${isUser ? "items-end" : ""}`}>
                  <div className={`flex items-center gap-2 mb-1 ${isUser ? "justify-end" : ""}`}>
                    <span className="text-xs font-medium text-muted-foreground">
                      {crewByAgentType(item.agentType)
                        ? `${crewByAgentType(item.agentType)!.name} · ${AGENT_LABELS[item.agentType] ?? crewByAgentType(item.agentType)!.role}`
                        : AGENT_LABELS[item.agentType] ?? item.agentType}
                    </span>
                    <span className="text-xs text-muted-foreground/50">
                      {new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <div
                    className={`rounded-xl px-4 py-3 text-sm leading-relaxed border-l-2 break-words [overflow-wrap:anywhere] [&_:is(td,th)]:[overflow-wrap:normal] [&_:is(td,th)]:[word-break:normal] [&_pre]:overflow-x-auto [&_pre]:max-w-full [&_table]:block [&_table]:overflow-x-auto ${borderColor} ${
                      isUser
                        ? "bg-primary/10 border-primary/30 text-foreground"
                        : "bg-card border-border text-foreground"
                    }`}
                  >
                    <Streamdown>{item.content}</Streamdown>
                    {FEATURE_FEED_CARDS && actionLink && (
                      <button
                        onMouseEnter={() => prefetchFeedLink(utils, actionLink)}
                        onClick={() => { prefetchFeedLink(utils, actionLink); openFeedLink(actionLink, navigate); }}
                        className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-xs font-medium px-2.5 py-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {actionCta} <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {/* Running goals in the ad-hoc lane: ONE mutating notice line per goal, never
              their turns (§2.5). Click → the goal's own scoped thread. */}
          {!goalId && goals.length > 0 && (
            <div className="space-y-1 pt-1">
              {(goals as Array<Parameters<typeof goalNotice>[0]>).map((g) => {
                const n = goalNotice(g);
                return (
                  <button
                    key={g.id}
                    onClick={() => navigate(`/assistant?goal=${g.id}`)}
                    className={`flex w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-[12.5px] transition-colors hover:bg-muted/50 ${
                      n.state === "waiting" || n.state === "approve"
                        ? "border-amber-400/40 text-foreground"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    <span className="shrink-0">{n.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{n.line}</span>
                    <span className="shrink-0 text-[11px] text-primary">Open ›</span>
                  </button>
                );
              })}
            </div>
          )}
          {/* Optimistic echo of the just-sent message + a thinking indicator -
              shown instantly so the chat feels responsive while the model runs. */}
          {pendingMsg && (pendingIsChoice ? (
            // Same shape it settles into, so nothing changes under the owner when the turn
            // lands. Previously this was a full bubble for the whole 5-10s wait and then
            // silently became a chip, which read as the app rewriting what they'd said.
            <div className="flex justify-end">
              <span className="text-[11px] text-muted-foreground italic">
                {isCrewStep(pendingMsg)
                  ? <>working through “{choiceLabel(pendingMsg)}”</>
                  : <>you chose “{choiceLabel(pendingMsg)}”</>}
              </span>
            </div>
          ) : (
            <div className="flex gap-3 flex-row-reverse">
              <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 agent-user">
                <Users className="w-3.5 h-3.5" />
              </div>
              <div className="flex-1 max-w-none">
                <div className="flex items-center gap-2 mb-1 justify-end">
                  <span className="text-xs font-medium text-muted-foreground">You</span>
                </div>
                <div className="rounded-xl px-4 py-3 text-sm leading-relaxed border-l-2 border-l-primary bg-primary/10 border-primary/30 text-foreground">
                  {pendingMsg}
                </div>
              </div>
            </div>
          ))}
          {(chat.isPending || pendingReply) && (
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 agent-system">
                <Zap className="w-3.5 h-3.5" />
              </div>
              <div className="flex-1 max-w-none">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs font-medium text-muted-foreground">AI Crew</span>
                </div>
                <div className="rounded-xl px-4 py-3 text-sm leading-relaxed bg-card border border-border border-l-2 border-l-primary text-foreground">
                  {chat.isPending ? (
                    liveSteps.length > 0 ? (
                      <div className="space-y-1.5">
                        <TextShimmer className="text-sm" duration={1.3}>Your crew is working…</TextShimmer>
                        <div className="space-y-1.5">
                          {liveSteps.map((s: any, i: number) => (
                            <div key={i} className="flex items-baseline gap-2 text-xs">
                              <span className="shrink-0 translate-y-0.5">
                                {s.status === "running"
                                  ? <Loader2 className="w-3 h-3 animate-spin text-primary" />
                                  : s.status === "failed"
                                    ? <span className="w-3 h-3 block text-center text-red-500 leading-none">×</span>
                                    : <Check className="w-3 h-3 text-emerald-500" />}
                              </span>
                              <span className={`min-w-0 flex-1 ${s.status === "done" ? "text-muted-foreground" : "text-foreground"}`}>
                                {s.label}
                                {/* ⚠️ The FINDING, not just the verb.
                                    "Reading your website" proves nothing; "5 things you offer"
                                    is the evidence, and it was being computed and thrown away.
                                    This is the whole reason the wait is worth watching. */}
                                {s.detail && (
                                  <span className="text-muted-foreground">, {s.detail}</span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <TextShimmer className="text-sm" duration={1.3}>Your crew is thinking…</TextShimmer>
                    )
                  ) : (
                    <motion.div
                      initial={{ opacity: 0, y: 6, filter: "blur(6px)" }}
                      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                      transition={{ duration: 0.3, ease: "easeOut" }}
                    >
                      <Streamdown>{pendingReply!}</Streamdown>
                    </motion.div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Approval sits IN the conversation, at the end of the turn that raised it -
              not as a bar pinned above the composer. A global bar reads as chrome and
              says nothing useful ("N things need approval"); here it is the last thing
              in the thread, naming the actual send and its actual recipient count, one
              line tall. */}
          {unplacedPending.length > 0 && !confirmOpen && (
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-amber-500/10 text-amber-400 border border-amber-500/25">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <div className="flex-1 min-w-0 max-w-none">
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-foreground min-w-0">
                      {unplacedPending[0].title}
                    </span>
                    {unplacedPending[0].recipients?.length > 0 && (
                      <span className="shrink-0 rounded-full border border-amber-500/25 bg-amber-500/10 px-1.5 py-px text-[10px] font-medium text-amber-400">
                        {unplacedPending[0].recipients.length} recipient{unplacedPending[0].recipients.length === 1 ? "" : "s"}
                      </span>
                    )}
                    <div className="ml-auto flex items-center gap-2 shrink-0">
                      <button
                        onClick={dequeuePending}
                        className="text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        Not now
                      </button>
                      <Button size="sm" className="h-7 text-xs" onClick={() => setConfirmOpen(true)}>
                        Review &amp; send
                      </Button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 leading-snug">
                    {unplacedPending[0].description || "Nothing goes out until you approve it."}
                  </p>
                </div>
              </div>
            </div>
          )}
          </>
        )}
          <div ref={feedEndRef} />
        </div>

        {/* Jump to latest, ChatGPT-style, shown only when scrolled up */}
        {showScrollBtn && (
          <button
            onClick={scrollFeedToBottom}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center justify-center w-9 h-9 rounded-full bg-card border border-border shadow-md hover:bg-muted transition-colors"
            aria-label="Scroll to latest message"
          >
            <ArrowDown className="w-4 h-4 text-foreground" />
          </button>
        )}
      </div>

      {/* Soft setup nudge, shown until onboarding is completed. Never blocks the chat. */}
      {needsOnboarding && (
        <div className="px-4 pt-3 shrink-0">
          <div className="max-w-3xl mx-auto flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5">
            <Sparkles className="w-4 h-4 text-primary shrink-0" />
            <p className="text-xs text-foreground/90 flex-1 min-w-0">
              Looks like you haven't finished setup, complete it so your crew can personalize everything and switch on all your features.
            </p>
            <Button size="sm" className="h-7 text-xs shrink-0" onClick={() => navigate("/onboarding")}>
              Complete setup
            </Button>
          </div>
        </div>
      )}

      {/* One-question picker, INLINE in the chat, right above the composer. The crew
          asks for one detail (ad goal, design type…) and you CHOOSE it; typing your own
          answer in the box below still works for anything not on the list. */}

      {/* A run in flight, and what it left behind when it ends. The owner pressed one
          button; this is the only place that tells them what that button is doing. */}
      {goalRun && (goalRun.status === "running" || goalRun.status === "asking") && (
        <div className="border-t border-border px-4 pt-3 shrink-0">
          <div className="max-w-3xl mx-auto rounded-xl border border-primary/30 bg-card shadow-sm p-3">
            <div className="flex items-center gap-2">
              {goalRun.status === "running"
                ? <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
                : <MessageSquare className="w-4 h-4 text-primary shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-foreground truncate">
                  {goalRun.status === "running" ? "Working through" : "Waiting on you:"} {goalRun.title}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {goalRun.total > 0 && goalRun.stepN > 0 && `Step ${goalRun.stepN} of ${goalRun.total}`}
                  {goalRun.step ? ` · ${goalRun.step}` : ""}
                </p>
              </div>
              <button
                onClick={() => {
                  runStopRef.current = true;
                  setGoalRun((r) => (r ? { ...r, status: "stopped" } : r));
                }}
                className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium hover:border-primary/60"
              >
                Stop
              </button>
            </div>
            {goalRun.total > 0 && (
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${Math.round((goalRun.doneCount / goalRun.total) * 100)}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* The receipt. Three questions an owner has at the end of a run, in the order
          they ask them: what happened, what needs me, what is waiting to be sent. A
          section with nothing in it is omitted rather than shown empty, "Needs your
          review: none" is a line that makes people look for the thing that isn't there. */}
      {/* ⚠️ The run's receipt is a CARD IN THE THREAD, not an overlay.

          There used to be a floating panel here: what the crew did, what needed review,
          what was waiting to send. It sat on top of the conversation in a shape nothing
          else in the app uses, so a run ended by covering the thread with a status
          readout instead of answering in it.

          `writeRunSummary` now writes one ordinary answer card when the run finishes -
          the same card an Assistant reply uses, with the crew panel on the right listing
          every step, who owned it, and what came of it. See server/runReport.ts. */}


      {/* Where you are, on demand, opened from the status line.
          A DIALOG, not a strip above the composer. Six moves across three phases, each with
          its evidence line, is a page of text; squeezed into a 42vh sliver it was unreadable
          and still stole room from the input. A modal gets the whole screen, and closing it
          puts you back exactly where you were.
          ⚠️ The `sm:` prefix on max-w is mandatory, DialogContent ends its base classes with
          `sm:max-w-lg`, and tailwind-merge keeps an unprefixed max-w-* alongside it, so the
          responsive rule wins at every viewport ≥640px and the dialog renders at 512px. */}
      <Dialog open={missionPanelOpen && !!liveMission} onOpenChange={setMissionPanelOpen}>
        {/* Bounded to the viewport and laid out as a column, so ONLY the move list scrolls.
            With a fixed height on the list instead, header + "next up" + list + footer added
            up to more than 100vh and the dialog clipped off the top and bottom of the screen.
            `dvh` rather than `vh` because mobile browser chrome makes vh lie. */}
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-[min(44rem,calc(100vw-2rem))]">
          <DialogHeader>
            <DialogTitle>Where you've got to</DialogTitle>
          </DialogHeader>
          {/* The action FIRST. The list below is context for a decision you've usually
              already made, so burying the button under six moves meant scrolling past
              everything you'd finished to reach the one thing you opened this to press. */}
          {liveMission?.next && (
            <div className="shrink-0 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Next up</div>
              <div className="mt-0.5 text-sm text-foreground/90">{liveMission.next.title}</div>
              {liveMission.next.detail && (
                <div className="mt-0.5 text-xs text-muted-foreground">{liveMission.next.detail}</div>
              )}
              {/* Disabled while the runner is live: after Start the crew works through the
                  plan on its own, and an enabled "Do this next" here read as "you must press
                  this too", the owner pressed it, and the same move fired twice. */}
              <Button
                size="sm"
                className="mt-2.5"
                disabled={chat.isPending || runLive}
                onClick={() => {
                  const n = liveMission.next!;
                  setMissionPanelOpen(false);
                  sendChat(n.prompt, { missionMove: n.n, fromCard: true });
                }}
              >
                {runLive ? "Running on its own…" : "Do this next"}
              </Button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {liveMission && (
              <MissionTrack
                mission={liveMission}
                onAct={(p, o) => { setMissionPanelOpen(false); sendChat(p, { ...o, fromCard: true }); }}
                busy={chat.isPending}
                hideNext
              />
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMissionPanelOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Chat input */}
      <div className="border-t border-border p-4 shrink-0">
        {/* The named agents working in the background, in their own lane, never over a
            message or the composer. A slow build (survey, LOI) runs after the turn returns,
            so the chat stays live; this is how the owner sees it is still going. */}
        <BackgroundAgents />
        {/* Always-present status line. Pinned here rather than in the feed because the feed
            scrolls away and this must be readable at all times, see CrewStatusBar. */}
        <CrewStatusBar
          busy={chat.isPending}
          steps={(runProgress.data?.steps ?? []) as any}
          startedAt={turnStartedAt}
          missionTitle={runningNow ? goalRun!.title : (liveMission?.title ?? null)}
          /* The "starting" placeholder (stepN 0, total 0) has no real numbers yet, pass
             none rather than render "move 0 of 0", which is nonsense the owner can read. */
          missionMove={runningNow ? (goalRun!.stepN > 0 ? goalRun!.stepN : null) : (liveMission?.current?.n ?? null)}
          missionTotal={runningNow ? (goalRun!.total > 0 ? goalRun!.total : null) : (liveMission?.totalCount ?? null)}
          nextMove={liveMission?.next?.title ?? null}
          expanded={missionPanelOpen}
          onToggle={liveMission ? () => setMissionPanelOpen((v) => !v) : undefined}
        />
        {composerHint && chatInput.trim() && (
          <p className="mb-1.5 text-xs text-muted-foreground">For example: {composerHint}</p>
        )}
        <AttachmentChip att={attachment} hasText={!!chatInput.trim()} />
        <div className="flex items-end gap-1.5 rounded-2xl border border-border bg-card px-2 py-2 transition-colors focus-within:border-primary/40">
          {/* Prompt ideas, an icon hint; opens a vertical menu (no scrolling). */}
          {(promptSuggestions.data?.length ?? 0) > 0 && (
            <Popover open={promptsOpen} onOpenChange={setPromptsOpen}>
              <PopoverTrigger asChild>
                <Button
                  size="icon"
                  variant="outline"
                  className="h-10 w-10 shrink-0 border-0 bg-transparent hover:bg-muted"
                  aria-label="Prompt ideas"
                  title="Prompt ideas"
                >
                  <Sparkles className="w-4 h-4 text-primary" />
                </Button>
              </PopoverTrigger>
              <PopoverContent side="top" align="start" className="w-80 p-0 overflow-hidden" onCloseAutoFocus={(e) => e.preventDefault()}>
                <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border bg-muted/30">
                  <Sparkles className="w-4 h-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground leading-tight">Suggested for you</p>
                    <p className="text-[11px] text-muted-foreground leading-tight">Based on what's happening right now</p>
                  </div>
                </div>
                <div className="max-h-80 overflow-y-auto p-1.5">
                  {promptSuggestions.data!.map((s) => {
                    const Icon = PROMPT_ICONS[s.icon] ?? Sparkles;
                    return (
                      <button
                        key={s.id}
                        onClick={() => useTemplate(s.prompt)}
                        className="group w-full flex items-start gap-3 px-2.5 py-2 rounded-lg text-left hover:bg-muted transition-colors"
                      >
                        <span className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0 group-hover:bg-primary/15 transition-colors">
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-medium text-foreground">{s.label}</span>
                          {(s.reason ?? s.category) && <span className="block text-xs text-muted-foreground leading-snug">{s.reason ?? s.category}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          )}
          <div className="flex-1 relative">
            <Textarea
              ref={chatInputRef}
              rows={1}
              placeholder={listening ? "Listening… speak your request" : "Ask your crew anything…"}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends; Shift+Enter inserts a newline.
                if (e.key === "Enter" && !e.shiftKey && chatInput.trim()) {
                  e.preventDefault();
                  sendChat(chatInput);
                }
              }}
              className="min-h-[40px] max-h-40 resize-none overflow-y-auto pr-11 py-2 border-0 bg-transparent shadow-none focus-visible:ring-0 leading-relaxed"
              disabled={chat.isPending}
            />
            {micSupported && (
              <button
                type="button"
                onClick={handleMicToggle}
                disabled={chat.isPending}
                title={listening ? "Stop listening" : "Speak your request"}
                aria-label={listening ? "Stop listening" : "Speak your request"}
                className={`absolute right-1.5 bottom-1.5 flex h-8 w-8 items-center justify-center rounded-md transition-colors disabled:opacity-40 ${
                  listening
                    ? "bg-red-500/15 text-red-500 animate-pulse"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
          </div>
          {/* The paperclip sits where the approvals icon used to. Pending sends still get their
              own feed row naming the send, so nothing waiting on the owner is hidden. */}
          <AttachButton att={attachment} disabled={chat.isPending} className="h-10 w-10" />
          <div className="relative shrink-0">
            {/* Accent glow: subtle when a message is ready, brighter while generating */}
            {(chatInput.trim() || chat.isPending) && (
              <GlowEffect intensity={chat.isPending ? "strong" : "soft"} duration={chat.isPending ? 2.6 : 4} className="rounded-md text-primary" />
            )}
            <Button
              size="icon"
              className="relative h-10 w-10 rounded-xl"
              disabled={!chatInput.trim() || chat.isPending}
              onClick={() => sendChat(chatInput)}
            >
              {chat.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </Button>
          </div>
        </div>
        {feedItems.length === 0 && (
          <p className="text-xs text-muted-foreground text-center mt-2">
            Your AI crew reads every message and adjusts priorities accordingly.
          </p>
        )}
      </div>

      {/* (The clarification picker is rendered INLINE above the composer, a modal for a
          one-word answer was heavy-handed and hid the conversation behind it.) */}

      {/* Confirmation gateway, risky bulk sends require explicit approval */}
      <ConfirmSendModal
        pending={confirmOpen ? (pendingQueue[0] ?? null) : null}
        onDone={() => { markPendingResolved("sent"); dequeuePending(); setConfirmOpen(false); }}
        onCancel={() => { markPendingResolved("cancelled"); dequeuePending(); setConfirmOpen(false); }}
      />
    </DashboardLayout>
  );
}

