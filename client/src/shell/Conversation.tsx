/**
 * The conversation. This is the product.
 *
 * ## The one thing that decides whether this reads as an assistant
 *
 * THE ASSISTANT'S TEXT HAS NO BUBBLE. Plain text on the page background, at the full
 * measure. Every product that wraps the answer in a card, a border or a tinted box reads
 * as enterprise software no matter what colours it uses, and every product people actually
 * enjoy talking to does not. The owner's message gets a subtle bubble because it needs to
 * be told apart from the answer; the answer does not, because there is nothing to tell it
 * apart from.
 *
 * ## No crew attribution
 *
 * The first draft of the plan argued for keeping it. The owner cut it: a business owner
 * wants to know the campaign went out, not which named agent wrote it.
 *
 * ## Measure
 *
 * 720px and centred, whatever the window does. Text that runs the width of a 27 inch
 * monitor is unreadable, and the fix is not a narrower window.
 */
import { useDemoActions } from "./modulesOn";
import { echoAfterSettle, echoStored } from "./chatEcho";
import { placeUnderItsTurn } from "@shared/feedPlace";
import { waitingShown } from "./waitingShown";
import { ownerPhotosOf, wordsBesidePhotos, type OwnerPhoto } from "./ownerPhotos";
import { messageTime, messageTimeFull } from "../../../shared/messageTime";
import { ConfirmSendModal, type PendingConfirmation } from "@/components/ConfirmSendModal";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { PanelLeft, PanelRight, ArrowUp, ArrowDown, Paperclip, ChevronRight, Mic, ThumbsUp, ThumbsDown } from "lucide-react";
import { useSpeechToText } from "@/hooks/useSpeechToText";
import { answerKey, closesOnQuietTurn, dealToReadAgain, replyOpenedAfter, stillByReply, type ReplyOpened } from "./panelFollows";
import { underReplySaid, type ReadsNow } from "./runningLine";
import { readsLineOf, useChatReads } from "./chatReads";
import { workbookPanel } from "./Workbook";
import { appRestarting } from "./appRestarting";
import { cardAbout, cardsOf, cardToPanel, handleLine, oneTapSteps, panelLine, panelOf, previewsOf, previewLine, previewToPanel, shortRows, type PanelOfAnswer } from "./turnCards";
import { actionButton, btn, DocChip, docLookOf } from "@/lib/looks";
import { Streamdown } from "streamdown";

/**
 * PLACEHOLDERS SHOW AS WRITTEN.
 *
 * A reply that says `add "Sincerely, <your name>"` or `say "draft the LOI for <deal>"`
 * lost the words in angle brackets: the renderer read them as page tags and drew
 * nothing. Display only, and it decides nothing: a PATTERN escapes the opening bracket of
 * `<word>` or `<two words>` (letters and spaces only) so it reads as text. Real links and
 * anything with attributes are left alone; replies carry no page tags of their own.
 */
function showPlaceholders(text: string): string {
  // parse-only: escapes a tag-like < so it shows as text
  return text.replace(/<(?=[A-Za-z][A-Za-z ]{0,40}>)/g, "&lt;");
}
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { deliverTurn, GAVE_UP_NOTE, newRunId } from "@shared/turnDelivery";
import { currentStep, earlierSteps, keepingLine } from "@shared/stepLabels";
import type { OpenThing } from "@shared/openThing";
import type { PanelContent } from "./Panel";
import { useUploader } from "./upload";
import { OWNER_SCROLL_MS, PIN_GAP, pinSpacer, setterFor, stillFollowing, useInFlight } from "./inflight";

type Props = {
  onOpenPanel: (c: PanelContent | null) => void;
  /** The key of what the panel shows now, when it has one: a readout an earlier turn opened is told by it (panelFollows.ts). */
  panelKey?: string | null;
  railOpen: boolean;
  onToggleRail: () => void;
  /** A sentence chosen from a chip on another screen, to be sent as if typed. */
  asking?: string | null;
  /** Called once it has been sent, so the same sentence cannot fire twice. */
  onAsked?: () => void;
  /** An in-app link the shell answers itself (a deal opens in the panel). True when it did. */
  onOpenLink?: (href: string) => boolean;
  /** What is open on the right: sent with each message, so "it" means it. */
  open?: OpenThing | null;
  /**
   * Which conversation. A number: that one. "new": a fresh one,
   * empty until the first message starts it. Omitted: the newest.
   */
  thread?: number | "new";
  /** The first message of a "new" conversation started it: this is its id. */
  onThreadStarted?: (id: number) => void;
};

/** The deal a card is about, when the card says so: that deal opens instead of the card. */
const dealOf = (c: Record<string, unknown>): number | null => {
  const id = Number((c.opens as { deal?: unknown } | undefined)?.deal);
  return Number.isFinite(id) && id > 0 ? id : null;
};

export function Conversation({ railOpen, onToggleRail, asking, onAsked, onOpenPanel, onOpenLink, open, panelKey, thread, onThreadStarted }: Props) {
  /** What a reply opened on the right by itself, until he opens something himself or closes the panel (panelFollows.ts). */
  const replyOpened = useRef<ReplyOpened>(null);
  const [draft, setDraft] = useState("");
  /**
   * THE CONVERSATION ON SCREEN. "New chat" did nothing but say there was one
   * conversation; the server has had threads since 09-24. The one asked for, or the
   * newest; null only until the list has loaded, so nothing is drawn from the wrong one.
   */
  const threads = trpc.dashboard.listThreads.useQuery(undefined, { refetchOnWindowFocus: false, staleTime: 5_000 });
  const viewThread: number | "new" | null = thread === "new"
    ? "new"
    : typeof thread === "number"
      ? thread
      : threads.data
        ? (threads.data[0]?.id ?? 0)
        : null;
  // What a send goes to, read at the moment of sending (a ref, so a queued message and a
  // "new" conversation that has just been given its id both land where they belong).
  const threadRef = useRef(viewThread);
  threadRef.current = viewThread;
  /**
   * The owner's message, shown the instant they send it.
   *
   * The server writes it when the TURN STARTS, not when it finishes, so a refetch landing
   * mid-flight pulls in the real row while this echo is still on screen and the message
   * renders twice. That bug is why the phone repainted the same message every twelve
   * seconds for a week. Here the echo is cleared the moment the mutation settles, and the
   * history refetch happens after, so the two can never both be on screen.
   */
  // In the store above this screen (inflight.ts), so leaving mid-reply loses nothing.
  const fly = useInFlight();
  const pending = fly.pending;
  const setPending = setterFor("pending");
  /** The conversation the echo belongs to: switching to another one mid-reply must not show it there. */
  const pendingThread = fly.pendingThread;
  const setPendingThread = setterFor("pendingThread");
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /**
   * Whether the owner is at the end of the conversation. The auto-scroll below follows
   * only then. It used to follow every new turn, and a turn landing while the owner was
   * reading something older yanked them to the bottom: "I could not scroll up until I
   * refreshed". Reading is not interrupted; a reply arriving while you are at the end
   * still brings itself into view.
   */
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  /** When the owner last touched the scroll: wheel, touch, keys, or a press on the scrollbar. */
  const ownerTouched = useRef(0);
  const markOwner = () => { ownerTouched.current = Date.now(); };
  /**
   * FOLLOW THE CONVERSATION'S OWN HEIGHT (09-30). A reply that arrives as a card keeps growing
   * after it lands (rows, pictures, a panel's preview), and the scroll that followed the new
   * turn stopped short: a list of 32 deals ended 727px below the view. Whatever makes it grow,
   * the end is brought into view while the owner has not scrolled up to read.
   */
  const contentRef = useRef<HTMLDivElement>(null);
  /**
   * THE MESSAGE JUST SENT GOES TO THE TOP, THE WAY CHATGPT AND CLAUDE DO IT.
   *
   * Following the end still left the owner scrolling to read: the view sat on the LAST lines
   * of a reply, or on a card still drawing, and the start of the answer was above the fold.
   * Now a send lifts the owner's message to the top of the view and the reply grows in under
   * it. A spacer below the conversation makes the room for that while the reply is short and
   * shrinks as it grows, so nothing jumps. The view holds there, whatever else changes height
   * (a card drawing, the panel opening and narrowing the column), until the owner scrolls
   * themselves; the arrow at the bottom takes them to the end.
   */
  const spacerRef = useRef<HTMLDivElement>(null);
  /** A send happened in this conversation: the spacer keeps its message liftable to the top. */
  const pinned = useRef(false);
  /** And the view holds it there until the owner scrolls. */
  const holding = useRef(false);
  /** More below than is shown: the arrow to the end appears. */
  const [below, setBelow] = useState(false);
  const measureBelow = (box: HTMLDivElement) => setBelow(box.scrollHeight - box.scrollTop - box.clientHeight > 160);
  const layout = () => {
    const box = scrollRef.current;
    const content = contentRef.current;
    const spacer = spacerRef.current;
    if (!box || !content) return;
    const owners = content.querySelectorAll("[data-owner]");
    const mine = owners[owners.length - 1] as HTMLElement | undefined;
    if (spacer) {
      if (pinned.current && mine) {
        const boxTop = box.getBoundingClientRect().top;
        const ownerTop = mine.getBoundingClientRect().top - boxTop + box.scrollTop;
        const spacerTop = spacer.getBoundingClientRect().top - boxTop + box.scrollTop;
        const padEnd = content.getBoundingClientRect().bottom - spacer.getBoundingClientRect().bottom;
        spacer.style.height = `${pinSpacer({ ownerTop, spacerTop, padEnd, clientHeight: box.clientHeight })}px`;
        if (holding.current) box.scrollTop = Math.max(0, ownerTop - PIN_GAP);
      } else {
        spacer.style.height = "0px";
      }
    }
    if (!holding.current && atEnd.current) box.scrollTop = box.scrollHeight;
    lastTop.current = box.scrollTop;
    measureBelow(box);
  };
  /** The conversation the lift belongs to, so a different one opens at its end. */
  const shownThread = useRef<number | "new" | null>(null);
  /** A message is going out: lift it to the top once it is on screen. */
  const pinNext = () => {
    pinned.current = true;
    holding.current = true;
    atEnd.current = false;
  };
  useEffect(() => {
    const content = contentRef.current;
    const box = scrollRef.current;
    if (!content || !box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => layout());
    ro.observe(content);
    ro.observe(box);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // And after every render, before it is painted: a row above can grow while another shrinks,
  // which moves the held message without changing the height the observer watches (measured
  // 10-01: 72 px down for a moment when the conversation was read again).
  useLayoutEffect(() => { if (holding.current) layout(); });
  const uploader = useUploader();

  /**
   * THE FEED, NOT THE HISTORY TABLE. This is where the cards are.
   *
   * Every reply is written twice: once to `chatMessages` (role, content, createdAt, and
   * nothing else) and once to `dashboardFeed` as an `assistant_message` row whose
   * `metadata.cards` carries every result card and preview the turn produced. The shell
   * read `getChatHistory`, which is the first table, so `t.metadata` was undefined on
   * every row and the card handles wired into this screen never once had data. The
   * phone reads `getFeed` and has rendered cards all along; the web read the copy with
   * no cards and showed the plain text, which is why a document list arrived as
   * bullets with the addresses run together.
   *
   * Only the two conversational types are turns. Briefings, task updates, drafts and
   * reports are feed entries, not things somebody said.
   */
  // Re-read every few seconds while the tab is visible. A letter drafted in the
  // background, a file read on the Knowledge page, a reminder that went out: the server
  // writes them into the conversation and nothing on the web side ever re-read it, so
  // they appeared only after a refresh. The phone has polled since M1.
  // The newest rows only, with "Show earlier" at the top (bug 34): the whole history on
  // every poll took twenty seconds to draw on a busy account.
  const [feedLimit, setFeedLimit] = useState(120);
  const feedThread = typeof viewThread === "number" ? viewThread : 0;
  const feed = trpc.dashboard.getFeed.useQuery({ limit: feedLimit, threadId: feedThread }, {
    // A fresh conversation has nothing to read yet; the list decides the newest first.
    enabled: typeof viewThread === "number",
    refetchOnWindowFocus: false, refetchInterval: 6000, refetchIntervalInBackground: false,
    // The previous rows stay up while the SAME conversation refetches, never while another
    // one loads: that would show one conversation's words under another's name.
    placeholderData: (prev, prevQuery) =>
      ((prevQuery?.queryKey?.[1] as { input?: { threadId?: number } } | undefined)?.input?.threadId === feedThread ? prev : undefined),
  });
  const moreEarlier = viewThread !== "new" && (feed.data?.length ?? 0) >= feedLimit;
  const utils = trpc.useUtils();

  /**
   * Work still running in the background: an LOI, a survey, a report.
   *
   * The reply to "draft the LOI" is "On it, I'll post it here when it's done", and the
   * result is written into the thread minutes later. This screen read the thread once and
   * again only after the owner sent something, so the promised post never appeared: the
   * owner was left looking at "On it" with nothing to say it was still going. It now asks
   * what is running, every few seconds and only while something is, shows it, and reads
   * the thread again the moment the work finishes.
   */
  // Asked with the page behind another tab or window too (the test lane's B12, 10-16: a page not in front never asked
  // again, so "Drafting the LOI" stayed after the letter was done, and the result showed only on a reload). Asked only
  // while something runs; its end reads the conversation again (below), which a page behind is read for as well.
  const running = trpc.dashboard.getRunningAgents.useQuery(undefined, {
    refetchOnWindowFocus: false,
    refetchInterval: (q) => ((q.state.data?.agents?.length ?? 0) > 0 ? 3000 : false),
    refetchIntervalInBackground: true,
  });
  const runningCount = running.data?.agents?.length ?? 0;
  // The files being read are one line under the reply, not one name a piece of work (runningLine.ts): asked for
  // only while something runs, and it is the same question the side panel asks.
  // This chat's own files (chatReads.ts, read by the shell for the chat on screen), never the account's newest batch.
  const chatReads = useChatReads();
  // ONLY THIS CHAT'S WORK UNDER ITS REPLY: each running job's own conversation, never another chat's read.
  const ownWork = (running.data?.agents ?? []).filter((a) => Number((a as { thread?: unknown }).thread ?? 0) === feedThread);
  const underReply = underReplySaid(ownWork, runningCount > 0 ? (chatReads.view as ReadsNow | null) : null);
  const wasRunning = useRef(0);
  useEffect(() => {
    if (wasRunning.current > 0 && runningCount < wasRunning.current) void utils.dashboard.getFeed.invalidate();
    wasRunning.current = runningCount;
  }, [runningCount, utils]);

  /**
   * THE MESSAGE ON ITS WAY, and what the screen says while it waits.
   *
   * Every push to main restarts the live app, and a message sent in that minute used to
   * be lost with the dots spinning for ever. Each message now carries an id made here;
   * the server writes the turn down under it the moment it starts. When the connection
   * breaks, or the reply is slow, this screen asks the server where the message stands
   * (shared/turnDelivery.ts): still being answered, answered, or never arrived. Only
   * "never arrived" sends it again, so nothing the server already has runs twice.
   */
  const busy = fly.busy;
  const setBusy = setterFor("busy");
  /**
   * THE ANSWER BEING WRITTEN SHOWS ONLY IN ITS OWN CHAT (M18, the owner, 10-21: every chat showed it working while one was):
   * the turn in flight is the app's one, so another chat on screen shows none of its words or steps.
   */
  const ownTurn = busy && fly.pendingThread === viewThread;
  const note = fly.note;
  const setNote = setterFor("note");
  const notice = fly.notice;
  const setNotice = setterFor("notice");
  const failed = fly.failed;
  const setFailed = setterFor("failed");

  /**
   * The turn being answered: its id, for the steps and the Stop button, and
   * when it was sent, for the seconds counting up.
   */
  const working = fly.working;
  const setWorking = setterFor("working");
  const progress = trpc.dashboard.getRunProgress.useQuery({ runId: working?.runId ?? "" }, {
    enabled: busy && !!working, refetchInterval: 1000, refetchIntervalInBackground: false, refetchOnWindowFocus: false,
  });
  const stopTurn = trpc.dashboard.stopTurn.useMutation();

  /**
   * WORD BY WORD. When the server says the answer streams for this account, the
   * turn's live stream is opened and the answer shows as it is written, with the steps. The
   * record's own copy (polled above) shows when the stream cannot open. The finished
   * reply, from the conversation, replaces it when the turn is done.
   */
  const [live, setLive] = useState<{ draft?: string; steps?: Array<{ label: string; status: string }>; stopping?: boolean } | null>(null);
  const streaming = !!(progress.data as { streaming?: boolean } | undefined)?.streaming;
  // Keyed on the turn's id, not the turn: marking it answered must not reopen the stream and
  // drop the words already shown (10-01).
  const runIdLive = working?.runId;
  useEffect(() => {
    if (!busy || !runIdLive || !streaming || typeof EventSource === "undefined") return;
    const es = new EventSource(`/api/chat/stream/${encodeURIComponent(runIdLive)}`);
    es.onmessage = (e) => { try { setLive(JSON.parse(e.data)); } catch { /* one bad piece is skipped */ } };
    es.onerror = () => es.close();
    return () => { es.close(); setLive(null); };
  }, [busy, runIdLive, streaming]);
  // Once the answer is back, its own words show at once; the saved copy, with its cards,
  // replaces them when the conversation is read again (a few seconds on a busy account).
  const writing = ((working?.done && working.answer) || live?.draft || (progress.data as { draft?: string } | undefined)?.draft || "").trim();

  // A send that stops at choosing its recipients (a campaign, review requests) opens the picker
  // here, as it did on the old dashboard; the new app never showed it.
  const [confirmSend, setConfirmSend] = useState<Array<PendingConfirmation & { heldTaskId?: number }>>([]);
  const heldSent = trpc.tasks.heldSent.useMutation();

  /**
   * WHAT A NEW CHAT BRINGS FROM THE LAST ONE, as the owner ticks it on the
   * empty new chat: what was on screen, and what was decided and is still open. Both off, so a
   * fresh chat starts light. Sent with the first message only.
   */
  const [carry, setCarry] = useState<{ screen: boolean; summary: boolean }>({ screen: false, summary: false });
  const lastChat = (threads.data ?? [])[0] as { id: number; title: string } | undefined;

  /**
   * A NEW CONVERSATION IS STARTED ONCE. A file sent into a new chat starts the
   * conversation, and so does a first message: sent one after the other before either is back,
   * each started its own, with the files in one and the question and its answer in the other.
   * While a file is starting the conversation this holds the promise of its id, and a message
   * waits for it and goes there. A file sent while a first message is being answered waits for
   * that conversation's id the same way (`attach`).
   */
  const starting = useRef<Promise<number | undefined> | null>(null);
  const busyRef = useRef(false);
  /** The microphone wrote into the box since the last send. */
  const spokeRef = useRef(false);
  /** The demo button behind the message being sent (no model key). */
  const demoPressed = useRef<string | null>(null);
  const demoActions = useDemoActions();

  // `sentAt` is the moment he pressed Send (the owner's test, 10-19: with a file the seconds counted while it was kept,
  // then began again when the message went). The seconds count from there until the answer, through every step.
  // spoken: the words came from the microphone (the knowledge feed keeps how a thing came in: text or voice).
  const deliver = async (message: string, target: number | "new" | null, files?: { attachmentIds: number[]; photoIds: number[]; photoNames?: string[]; echo?: string }, sentWith?: { open: typeof open; byReply: boolean }, sentAt: number = Date.now(), spoken = false) => {
    setBusy(true);
    busyRef.current = true;
    setNotice(null);
    setFailed(null);
    const demo = demoPressed.current;
    demoPressed.current = null;
    const runId = newRunId();
    setWorking({ runId, since: sentAt, afterId: newestId.current });
    if (target === "new" && starting.current) {
      const id = await starting.current.catch(() => undefined);
      if (typeof id === "number" && id > 0) {
        target = id;
        // The echo moves with the conversation to its number.
        setPendingThread((t) => (t === "new" ? id : t));
      }
    }
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const threadId = target === null ? undefined : target;
    const carried = target === "new" && lastChat && (carry.screen || carry.summary) ? { from: lastChat.id, ...carry } : undefined;
    if (carried) setCarry({ screen: false, summary: false });
    const out = await deliverTurn({
      send: (signal) => utils.client.dashboard.chat.mutate({
        // What is open goes with the message, and whether a reply opened it or he did (panelFollows.ts stillByReply).
        message, timezone, runId, threadId, ...(demo ? { demoAction: demo as never } : {}), ...(carried ? { carry: carried } : {}), ...((sentWith ? sentWith.open : open) ? { open: (sentWith ? sentWith.byReply : stillByReply(replyOpened.current, open)) ? { ...(sentWith ? sentWith.open : open)!, byReply: true } : (sentWith ? sentWith.open : open)! } : {}),
        ...(files?.attachmentIds.length ? { attachmentIds: files.attachmentIds } : {}), ...(files?.photoIds.length ? { photoIds: files.photoIds, photoNames: files.photoNames } : {}),
        ...(spoken ? { spoken: true } : {}),
      }, { signal }),
      status: async () => (await utils.client.dashboard.turnStatus.query({ runId })).state,
      // An answer from our own server carries a code; a restart is a broken connection or
      // the host's error page, which carry none.
      fromServer: (e) => e instanceof TRPCClientError && typeof (e.data as { code?: unknown } | undefined)?.code === "string",
      onNote: setNote,
      // "The app is restarting" is said only when our own check says so; with nothing answering at all it is
      // his connection, and the line says the message could not be sent yet (appRestarting.ts).
      restarting: () => appRestarting(),
    });
    // The answer is in. What is on screen (the echo, the live words) stays until the saved
    // copy is read, and the two swap in one frame (below).
    const answer = out.outcome === "replied" ? String((out.reply as { reply?: unknown } | undefined)?.reply ?? "") : "";
    setWorking((w) => (w && w.runId === runId ? { ...w, done: true, answer } : w));
    if (out.outcome === "replied") {
      const asks = (out.reply as { pendingConfirmations?: PendingConfirmation[] } | undefined)?.pendingConfirmations ?? [];
      // Added to the queue: a reply that lands while a picker is open must not replace it.
      if (asks.length) setConfirmSend((q) => [...q, ...asks]);
    }
    // A send with no reply says so and offers the same message again with one press (09-30).
    // "refused" (the server answered with an error) used to leave nothing on screen at all.
    if (out.outcome === "gave-up") {
      setNotice(GAVE_UP_NOTE.replace(" Your message is back in the box; send it again in a minute.", ""));
      setFailed({ text: message, thread: target });
    }
    if (out.outcome === "refused") {
      // The server's reason as it gave it, a sentence of its own (Bug 326: the database's raw
      // words sat here in brackets). And not "nothing was changed": a step of the turn may have
      // run before it failed, and that is not known here.
      const why = out.error instanceof Error ? out.error.message.trim() : "";
      setNotice(why ? `That one did not go through. ${why}` : "That one did not go through. Send it again in a moment.");
      setFailed({ text: message, thread: target });
    }
    // THE CONVERSATION THE TURN WAS WRITTEN IN, WHEN IT IS NOT THE ONE ON SCREEN (the owner, 10-07: his screen
    // was on a conversation number his account does not have; the replies were saved elsewhere and he saw
    // nothing). The reply says where it was written, and the screen goes there.
    const writtenIn = out.outcome === "replied" ? (out.reply as { thread?: unknown } | undefined)?.thread : undefined;
    if (typeof target === "number" && typeof writtenIn === "number" && writtenIn > 0 && writtenIn !== target) {
      const from = target;
      threadRef.current = writtenIn;
      setPendingThread((t) => (t === from ? writtenIn : t));
      onThreadStarted?.(writtenIn);
    }
    // The first message of a new conversation started it. Its id is the one the reply was written in (L117: the newest in the
    // list could be an older chat a finished read had just written to); a turn with no reply has no such id, and the newest in
    // the list is read as before. Taken BEFORE the next queued message goes, so that one lands in the same conversation.
    if (target === "new" && out.outcome !== "gave-up") {
      const id = typeof writtenIn === "number" && writtenIn > 0 ? writtenIn : (await utils.client.dashboard.listThreads.query().catch(() => null))?.[0]?.id;
      if (typeof id === "number") {
        threadRef.current = id;
        // The echo moves with the conversation to its number, so it stays up while the
        // numbered conversation loads.
        setPendingThread((t) => (t === "new" ? id : t));
        onThreadStarted?.(id);
      }
    }
    void utils.dashboard.listThreads.invalidate();
    /**
     * THE HANDOFF, WITHOUT A GAP (the owner, 10-01: "it disappears for a sec after the results,
     * then it loads ... sometimes it shows the previous message"). The echo and the live
     * words were cleared the moment the answer came back, and the saved copies only arrived
     * with the next read of the conversation: for a second there was nothing, and the view,
     * holding the newest message at the top, held the one before it instead. Now the
     * conversation is read first, and only then are the echo and the live words let go.
     */
    await utils.dashboard.getFeed.invalidate().catch((e) => console.error("[conversation] reading the conversation again failed", e));
    // Only the echo of THIS message. A queued message can already be on its way by the
    // time this runs, and clearing unconditionally wiped its echo: it vanished from the
    // screen until its answer landed.
    // With files, the echo is his words and their names (files.echo), not his words alone (the owner's screen, 10-12:
    // it was never let go and stayed under the answer).
    setPending((p) => echoAfterSettle(p, message, files?.echo));
    setBusy(false);
    busyRef.current = false;
    // The next message he sent while this ran starts on the server now: asked at once, so it shows as working.
    void utils.dashboard.queuedMessages.invalidate();
    // A reply can have started background work; ask now rather than wait for a poll
    // that is not running yet.
    await utils.dashboard.getRunningAgents.invalidate();
  };

  const turns = useMemo(() => {
    // A new conversation shows nothing, even when a disabled query still holds another's rows.
    const rows = (viewThread === "new" ? [] : feed.data ?? []) as Array<{
      id: number; feedType: string; content: string; metadata?: unknown; createdAt: string | Date;
    }>;
    const sorted = rows
      .filter((r) => r.feedType === "user_message" || r.feedType === "assistant_message")
      .map((r) => ({
        id: r.id,
        role: r.feedType === "user_message" ? "user" : "assistant",
        content: r.content,
        metadata: r.metadata,
        at: new Date(r.createdAt).getTime(),
      }))
      // Oldest first, regardless of how the reader orders them; id breaks a tie so two
      // rows written in the same millisecond keep their true order.
      .sort((a, b) => a.at - b.at || a.id - b.id);
    // Background work's message under the turn that asked for it (L37; shared/feedPlace.ts).
    return placeUnderItsTurn(sorted.map((t) => ({ ...t, user: t.role === "user" }))).map(({ user: _u, ...t }) => t);
  }, [feed.data, viewThread]);
  // A CARD THAT NAMES A FILE THE PANEL DOES NOT HOLD YET (a read started, or ended, between two asks): the chat's files are asked
  // again every few seconds until they hold it, so the card and the panel never say two things.
  const namedFiles = turns.flatMap((t) => cardsOf(t.metadata)).flatMap((c) => (Array.isArray(c.reads) ? (c.reads as number[]) : []));
  const unheld = namedFiles.filter((id) => !(chatReads.view?.files ?? []).some((f) => f.documentId === id)).length;
  useEffect(() => {
    if (!unheld) return;
    const t = setInterval(() => chatReads.refresh(), 2500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unheld]);
  const newestId = useRef(0);
  newestId.current = turns.reduce((m, t) => Math.max(m, t.id), 0);
  /**
   * The saved copies of the turn in flight are on screen: the owner's message, and after the
   * answer is in, the reply. The echo and the live words step aside in that same frame, so
   * the swap has no gap and no double.
   */
  const afterId = working?.afterId ?? Number.MAX_SAFE_INTEGER;
  const replyShown = !!working?.done && turns.some((t) => t.role === "assistant" && t.id > afterId);

  useEffect(() => {
    // To the true end, at once: scrollIntoView on the end marker stopped above the bottom
    // padding, and its smooth animation fired scroll events of its own (09-30).
    layout();
    // The live words and steps as they grow (bucketed, so a stream does not scroll per letter).
  }, [turns.length, pending, busy, Math.floor(writing.length / 80), (live?.steps ?? progress.data?.steps ?? []).length]);

  /**
   * A DRAFT OPENS ON THE RIGHT BY ITSELF.
   *
   * The owner: "when I say a draft, show up on the right side". A NEW reply that carries
   * something made (a post, a poster, a page, a letter with its file) opens it in the
   * panel, where it can be changed and approved. Only replies that arrive while the owner
   * is here: the history loaded on open never pops a panel. When a post's picture lands
   * after the reply (it is drawn in the background), the open panel is refreshed with it.
   */
  const seenMax = useRef<number | null>(null);
  const autoOpened = useRef<{ id: number; pending: boolean; answer?: boolean } | null>(null);
  /** What the panel shows now, by the shell's own record (the effect below has a name of its own called `open`). */
  const panelAbout = open;
  /**
   * THE LINE UNDER AN ANSWER THAT SAYS WHAT IT OPENED ON THE RIGHT (turnCards.ts panelLine, L110): whether it is open now, and one
   * tap to open it again. From the answer's own cards (panelOf), the same choice the reply's own opening makes.
   */
  const rightOf = (turnId: number, cards: Array<Record<string, unknown>>): { text: string; open: boolean; show: () => void; card: Record<string, unknown> } | null => {
    const p: PanelOfAnswer | null = panelOf(cards);
    if (!p) return null;
    const isOpen = p.kind === "answer" ? panelKey === answerKey(turnId)
      : p.kind === "deal" ? open?.type === "deal" && open.id === p.deal
      : open?.type === "document" && !!open.slug && open.slug === cardAbout(p.card)?.slug;
    const text = panelLine(p, isOpen);
    if (!text) return null;
    const show = () => {
      replyOpened.current = replyOpenedAfter(replyOpened.current, "he opened something");
      replyPanelUp.current = false;
      if (p.kind === "deal") { onOpenLink?.(`/deals/${p.deal}`); return; }
      onOpenPanel(p.kind === "answer" ? { ...cardToPanel(p.card, (s) => send(s)), key: answerKey(turnId) } : cardToPanel(p.card, (s) => send(s)));
    };
    return { text, open: isOpen, show, card: p.card };
  };
  // He closed the panel: what a reply had opened is not on the right any more, and the same thing opened again is his own opening.
  useEffect(() => { if (!open) replyOpened.current = replyOpenedAfter(replyOpened.current, "the panel closed"); }, [open]);
  /**
   * A REPLY'S PANEL IS UP, whether or not it is about one record (the screens tool, 10-13, on U5: a held change's card
   * and a list carry no record, so stillByReply never saw them and they stayed through the next turn). Set when a reply
   * opens a panel; let go when he opens something himself, or something else becomes what is open.
   */
  const replyPanelUp = useRef(false);
  /** What the reply's panel is about, as shown; a different thing open on the right means he moved on. */
  const replyPanelAbout = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !replyPanelUp.current) return;
    const now = JSON.stringify(open);
    const same = now === replyPanelAbout.current || stillByReply(replyOpened.current, open);
    if (!same) replyPanelUp.current = false;
  }, [open]);
  useEffect(() => {
    if (!turns.length) return;
    const maxId = turns.reduce((m, t) => Math.max(m, t.id), 0);
    const madeIn = (t: (typeof turns)[number]): { panel?: PanelContent; deal?: number; pending: boolean; answer?: boolean } | null => {
      const pv = previewsOf(t.metadata)[0];
      if (pv) return { panel: previewToPanel(pv, (s) => send(s)), pending: !!pv.imagePending };
      // THE ONE CHOICE OF WHAT AN ANSWER OPENS (turnCards.ts panelOf): the document it made, as itself (its own page, /d/<slug>,
      // framed); else the deal it changed (the deal on the right with the new round's terms and the change marked). The list,
      // readout or before and after that answered him is the card under the answer already: never copied to the panel (tracker
      // 21-25 T4, TRACE item 15). He can still open one on the right himself (rightOf).
      const p = panelOf(cardsOf(t.metadata));
      if (!p) return null;
      if (p.kind === "deal") return { deal: p.deal, pending: false };
      if (p.kind === "document") {
        const about = cardAbout(p.card);
        if (about?.type !== "document" || !about.slug) return null;
        const url = `/d/${encodeURIComponent(about.slug)}`;
        return { panel: { title: about.label || "Document", kind: "document", about, frame: url, links: [{ label: "Open", url, primary: true }] }, pending: false };
      }
      return null;
    };
    const show = (made: { panel?: PanelContent; deal?: number }) => {
      // Opened by this reply, not by him (panelFollows.ts): said with his next message while it is still what is open.
      const about = made.deal != null ? { type: "deal", id: made.deal } : made.panel?.about ? { type: made.panel.about.type, id: made.panel.about.id, slug: made.panel.about.slug } : null;
      replyOpened.current = replyOpenedAfter(replyOpened.current, { reply: about });
      replyPanelUp.current = true;
      replyPanelAbout.current = made.deal != null ? JSON.stringify({ type: "deal", id: made.deal }) : JSON.stringify(made.panel?.about ?? null);
      if (made.deal != null) onOpenLink?.(`/deals/${made.deal}`);
      else if (made.panel) onOpenPanel(made.panel);
    };
    if (seenMax.current === null) { seenMax.current = maxId; return; }
    // The picture landed on the post already open: show it.
    const open = autoOpened.current;
    if (open?.pending) {
      const t = turns.find((x) => x.id === open.id);
      const made = t ? madeIn(t) : null;
      if (made && !made.pending) { autoOpened.current = { id: open.id, pending: false }; show(made); }
    }
    if (maxId <= seenMax.current) return;
    const fresh = turns.filter((t) => t.id > (seenMax.current ?? 0) && t.role === "assistant").reverse();
    seenMax.current = maxId;
    let opened = false;
    for (const t of fresh) {
      const made = madeIn(t);
      if (made) { autoOpened.current = { id: t.id, pending: made.pending, ...(made.answer ? { answer: true } : {}) }; show(made); opened = true; break; }
    }
    // A NEW ANSWER THAT OPENS NOTHING CLOSES THE READOUT AN EARLIER ANSWER OPENED (the owner's Flow 2 screen,
    // 10-07: "What is hosted" still showed three turns later). Only that readout, and only while it is still
    // what the panel shows: a letter, a post, a deal, or anything he opened himself stays.
    if (!opened && fresh.length && closesOnQuietTurn(autoOpened.current, panelKey)) { autoOpened.current = null; onOpenPanel(null); }
    // THE DEAL OPEN ON THE RIGHT IS READ AGAIN WHEN AN ANSWER LANDS (panelFollows.ts dealToReadAgain): what the turn
    // just changed on it (terms settled, a stage moved, a person added) is what the panel shows.
    const again = dealToReadAgain(opened, fresh.length, panelAbout);
    if (again != null) onOpenLink?.(`/deals/${again}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns]);

  /**
   * The echo of what the owner just said is shown until the server's own row for it
   * arrives. With the feed polling, that row can land while the echo is still up; the
   * echo steps aside the moment the last turn on file IS the echo.
   */
  const last = turns[turns.length - 1];
  // His own message stored after this send is the echo's row, whatever order it lists his files in (the owner's screen,
  // 10-12: the stored line named the photos in the server's order, so it never matched and showed twice).
  const echoSaved = echoStored(pending, turns, afterId);
  const echo = pending && pendingThread === viewThread && !echoSaved && !(last && last.role === "user" && last.content === pending) ? pending : null;

  /**
   * A FILE WAITS ON THE COMPOSER FOR HIS WORDS. The paperclip, a drop or a paste puts it
   * there; Send takes his words and the files as ONE message, and Claude reads both. Sent with no
   * words, the files are still one message, and Claude says what each is.
   */
  const [held, setHeld] = useState<File[]>([]);
  const attach = async (files: File[]) => {
    if (!files.length) return;
    setHeld((h) => [...h, ...files.filter((f) => !h.some((x) => x.name === f.name && x.size === f.size))]);
  };

  /**
   * A file dropped anywhere on the screen while the conversation is open goes the same road
   * as the paperclip. Only a drag that carries files counts, so text dragged within the page
   * is left alone. The counter follows enter and leave across child elements.
   */
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const attachRef = useRef(attach);
  attachRef.current = attach;
  useEffect(() => {
    // parse-only: the drag event's data type
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; dragDepth.current += 1; setDropping(true); };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDropping(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDropping(false);
      void attachRef.current(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  /**
   * Messages sent while a reply is still being written, in order.
   *
   * Enter used to do nothing while a turn ran, and said nothing either: the text stayed in
   * the box, the owner typed the next thing, and both went as one message ("undo change
   * #157undo change #156"). A message sent mid-reply now waits here, on screen, and goes
   * the moment the reply lands. Each one is its own turn, in the order it was sent.
   */
  // KEPT ON THE SERVER THE MOMENT IT IS SENT.
  // The server answers each, in order, as his own turn when the one before it ends (server/queuedTurns.ts),
  // so a reload, another tab or leaving the chat loses none of them. This screen shows what is waiting.
  const waitingList = trpc.dashboard.queuedMessages.useQuery({ threadId: feedThread }, {
    enabled: typeof viewThread === "number",
    refetchOnWindowFocus: true,
    refetchInterval: (q) => (busy || (q.state.data?.length ?? 0) > 0 ? 2000 : 6000), refetchIntervalInBackground: false,
  });
  /** Being kept right now: shown at once, gone when the server has it (and it shows from there). */
  const [keeping, setKeeping] = useState<Array<{ key: number; text: string; thread: number | "new" | null }>>([]);
  const waiting = typeof viewThread === "number" ? (waitingList.data ?? []) : [];
  /** The messages being kept, each sent to the server after the one before it (keep never throws). */
  const keptInOrder = useRef<Promise<void>>(Promise.resolve());
  const keep = async (text: string, to: number | "new" | null) => {
    const key = Date.now() + Math.random();
    setKeeping((k) => [...k, { key, text, thread: to }]);
    const sentWith = leaveReplyPanel();
    try {
      await utils.client.dashboard.queueMessage.mutate({
        message: text, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...(to === null ? {} : { threadId: to }), ...(working?.runId ? { behind: working.runId } : {}),
        ...(sentWith.open ? { open: sentWith.byReply ? { ...sentWith.open, byReply: true } : sentWith.open } : {}),
      });
      await utils.dashboard.queuedMessages.invalidate().catch((e) => console.error("[conversation] reading what is waiting again failed", e));
    } catch (e) {
      // Not kept: his words go back in the box (after anything typed since), and he is told.
      setDraft((d) => (d.trim() ? `${d}\n${text}` : text));
      const why = e instanceof Error ? e.message.trim() : "";
      toast.error(why ? `That message was not kept. ${why}` : "That message was not kept. It is back in the box.");
    } finally {
      setKeeping((k) => k.filter((x) => x.key !== key));
    }
  };

  /**
   * A WAITING MESSAGE BEING ANSWERED shows like any turn: his words, then the working line with its steps
   * and live words, by the id the server made for it. When it is done, the saved copy takes its place.
   */
  const following = useRef<{ runId: string; text: string } | null>(null);
  // The turns this screen sent itself: the list names the one answering now too, and this screen already shows its own.
  const ownRuns = useRef(new Set<string>());
  if (working?.runId && following.current?.runId !== working.runId) ownRuns.current.add(working.runId);
  useEffect(() => {
    const now = waiting.find((w) => w.running && !ownRuns.current.has(w.runId));
    const was = following.current;
    if (was && !waiting.some((w) => w.runId === was.runId && w.running) && !waitingList.isFetching) {
      following.current = null;
      setWorking((w) => (w && w.runId === was.runId ? { ...w, done: true } : w));
      void (async () => {
        await utils.dashboard.getFeed.invalidate().catch((e) => console.error("[conversation] reading the conversation again failed", e));
        setPending((p) => (p === was.text ? null : p));
        setBusy(false);
        busyRef.current = false;
        await utils.dashboard.getRunningAgents.invalidate();
      })();
      return;
    }
    if (!was && now && !busyRef.current && typeof viewThread === "number") {
      following.current = { runId: now.runId, text: now.text };
      setBusy(true);
      busyRef.current = true;
      setNotice(null);
      setFailed(null);
      setWorking({ runId: now.runId, since: now.startedAt ? new Date(now.startedAt).getTime() : Date.now(), afterId: newestId.current });
      setPending(now.text);
      setPendingThread(viewThread);
      pinNext();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingList.data, waitingList.isFetching, viewThread]);
  // THE CONVERSATION IS READ AGAIN WHEN WHAT IS WAITING CHANGES (the test lane's retest, 10-15: a turn's question and answer
  // were not shown after a reload, and a message already answered still read "Waiting"): one gone or begun means rows to show.
  const waitingSig = waiting.map((w) => `${w.runId}:${w.running ? 1 : 0}`).join(",");
  const lastSig = useRef<string | null>(null);
  useEffect(() => {
    if (!waitingList.isSuccess) return;
    if (lastSig.current !== null && lastSig.current !== waitingSig) void utils.dashboard.getFeed.invalidate().catch((e) => console.error("[conversation] reading the conversation again failed", e));
    lastSig.current = waitingSig;
  }, [waitingSig, waitingList.isSuccess, utils]);
  // And the waiting list is asked again when the conversation's rows change, so an answered one leaves it then.
  const feedNewest = feed.data?.[feed.data.length - 1] as { id?: number } | undefined;
  useEffect(() => {
    if (typeof viewThread === "number") void utils.dashboard.queuedMessages.invalidate().catch((e) => console.error("[conversation] reading what is waiting again failed", e));
  }, [feedNewest?.id, feed.data?.length, viewThread, utils]);

  /**
   * WHAT IS OPEN GOES WITH THE MESSAGE, THEN A PANEL A REPLY OPENED STEPS ASIDE (the owner's screen, 10-12, U5: the last
   * turn's two photos stayed on the right while the new turn ran). Taken at the moment he sends, so "it" still means
   * what was open; a panel he opened himself stays. The reply opens its own when it has one.
   */
  const leaveReplyPanel = (): { open: typeof open; byReply: boolean } => {
    const sentWith = { open, byReply: stillByReply(replyOpened.current, open) };
    if (sentWith.byReply || replyPanelUp.current) { replyPanelUp.current = false; onOpenPanel(null); }
    return sentWith;
  };

  const send = (override?: string, to: number | "new" | null = threadRef.current) => {
    const text = (override ?? draft).trim();
    // Whether the microphone wrote any of it, taken once per message.
    const spoken = !override && spokeRef.current;
    if (!override) spokeRef.current = false;
    // Files waiting on the composer go with the words he typed; with none, on their own.
    if (!override && held.length) {
      const files = held;
      // Files sent with no words are a turn too: Claude says what each
      // one is, in its own words; nothing is written into the conversation by code.
      if (busy) { toast.message("Your files go with your message when this reply is in."); return; }
      setHeld([]);
      setDraft("");
      const sentWith = leaveReplyPanel();
      setPending([text, `📎 ${files.map((f) => f.name).join(", ")}`].filter(Boolean).join("\n\n"));
      setPendingThread(to);
      pinNext();
      const sentAt = Date.now();
      void (async () => {
        const up = await uploader.hold(files, sentAt, typeof viewThread === "number" ? viewThread : undefined);
        if (!up.documentIds.length && !up.photoIds.length) { setPending(null); setDraft(text); return; }
        // The line as the server keeps it: his words, then the pictures, then the documents.
        const echoLine = [text, ...(up.photoNames.length ? [`📎 ${up.photoNames.join(", ")}`] : []), ...(up.documentNames.length ? [`📎 ${up.documentNames.join(", ")}`] : [])].filter(Boolean).join("\n\n");
        setPending(echoLine);
        await deliver(text, to, { attachmentIds: up.documentIds, photoIds: up.photoIds, photoNames: up.photoNames, echo: echoLine }, sentWith, sentAt, spoken);
      })();
      return;
    }
    if (!text) return;
    if (!override) setDraft("");
    // Sent while a reply is being written, or while messages already wait: kept on the server, in line.
    if (busy || waiting.length > 0 || keeping.length > 0) {
      // One after another, in the order sent: two kept at once raced and the later could be kept first (10-18).
      keptInOrder.current = keptInOrder.current.then(() => keep(text, to));
      return;
    }
    setPending(text);
    setPendingThread(to);
    pinNext();
    void deliver(text, to, undefined, leaveReplyPanel(), Date.now(), spoken);
  };

  // Another conversation opened: what was "seen" belongs to the last one, so nothing from
  // this one's history opens on the right as if it had just arrived.
  useEffect(() => {
    seenMax.current = null;
    autoOpened.current = null;
    setNotice(null);
    setFailed(null);
    // Another conversation opens at its end. Not a blink through "none yet" while the list
    // loads (it goes 0, null, 0 on a load, measured 10-01), and not a new chat getting its
    // number mid-reply: the same conversation keeps its message where it was lifted.
    const was = shownThread.current;
    if (viewThread !== null) shownThread.current = viewThread;
    if (viewThread !== null && viewThread !== was && !(busy && was === "new")) {
      pinned.current = false;
      holding.current = false;
      atEnd.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewThread]);

  /**
   * A chip pressed in Library arrives here and sends itself.
   *
   * Cleared through `onAsked` the moment it fires, so a re-render cannot send it twice.
   * A duplicate send is not a cosmetic bug here: two campaigns, two letters, two of
   * whatever the sentence asked for.
   */
  useEffect(() => {
    if (!asking) return;
    send(asking);
    onAsked?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asking]);

  const empty = viewThread !== null && (viewThread === "new" || !feed.isLoading) && !turns.length && !echo && !busy;
  // The same steps as the top of Today, for an empty chat. Asked only while the chat is empty,
  // and asked again each time it becomes empty: a step done in the last chat must not be offered again.
  const today = trpc.mobile.today.useQuery(undefined, { enabled: empty, refetchOnWindowFocus: false, staleTime: 0 });
  const starters = (empty ? today.data?.starters ?? [] : []) as Array<{ label: string; say: string; why: string }>;
  // Starting something new from his trade's core flows.
  const starts = (empty ? (today.data as { starts?: Array<{ label: string; say: string }> } | undefined)?.starts ?? [] : []);

  return (
    <>
      {dropping && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--shell-bg)]/80">
          <div className="rounded-2xl border-2 border-dashed border-[var(--shell-line-strong)] px-10 py-8 text-[15px]">
            Drop to add to your library
          </div>
        </div>
      )}
      {/* A header only when the rail is hidden, so there is a way back to it. Otherwise
          nothing: a title bar above a conversation is chrome that says nothing. */}
      {!railOpen && (
        <div className="flex items-center px-3 py-3">
          <button
            onClick={onToggleRail}
            aria-label="Show sidebar"
            className="rounded-md p-1.5 opacity-50 transition hover:bg-[var(--shell-hover)] hover:opacity-100"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const byOwner = Date.now() - ownerTouched.current < OWNER_SCROLL_MS;
          // The owner's own scroll lets go of the lifted message.
          if (byOwner) holding.current = false;
          atEnd.current = !holding.current && stillFollowing(atEnd.current, lastTop.current, el, byOwner);
          lastTop.current = el.scrollTop;
          measureBelow(el);
        }}
        onWheel={markOwner}
        onTouchMove={markOwner}
        onPointerDown={markOwner}
        onKeyDown={markOwner}
        // The browser's own scroll anchoring shifted the page when the panel opened and the
        // column narrowed; following does that job here.
        style={{ overflowAnchor: "none" }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div ref={contentRef} className="mx-auto w-full max-w-[720px] px-6 py-10">
          {empty ? (
            <div className="pt-[18vh] text-center">
              <h1 className="text-[28px] font-medium tracking-tight">What needs doing?</h1>
              <p className="mt-3 text-[15px] opacity-50">
                Ask about your deals, your customers, or anything that went out.
              </p>
              {/*
                THE NEXT STEP ON AN EMPTY SCREEN (Improvement 46, second version). The same list
                as the top of Today, from the server: what waits in his own records, what he
                asks again and again, tools he has not tried. Each sends its sentence on one
                press, with the reason under it. Nothing here is a fixed list.
              */}
              {starters.length ? (
                <div className="mx-auto mt-8 flex max-w-[520px] flex-col gap-2 text-left">
                  {starters.map((n) => (
                    <button
                      key={n.say}
                      onClick={() => send(n.say)}
                      disabled={busy}
                      className="rounded-xl border border-[var(--shell-line)] px-4 py-3 text-left transition hover:border-[var(--shell-line-strong)] disabled:opacity-50"
                    >
                      {/* What and whose (Improvement 127): the sentence it sends names its record; the reason under it. */}
                      <div className="text-[14.5px] font-medium">{n.say}</div>
                      {n.why ? <div className="mt-0.5 text-[12.5px] opacity-55">{n.why}</div> : null}
                    </button>
                  ))}
                </div>
              ) : null}
              {starts.length ? (
                <div className="mx-auto mt-6 max-w-[520px] text-left">
                  <div className="text-[12.5px] opacity-55">Start something new</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {starts.map((st) => (
                      <button
                        key={st.say}
                        onClick={() => send(st.say)}
                        disabled={busy}
                        className="rounded-full border border-[var(--shell-line)] px-3 py-1.5 text-[13px] transition hover:border-[var(--shell-line-strong)] disabled:opacity-50"
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {viewThread === "new" && lastChat ? (
                <div className="mx-auto mt-8 max-w-[460px] rounded-xl border border-[var(--shell-line)] p-4 text-left">
                  <div className="text-[13px] font-medium">Bring from your last chat{lastChat.title ? `, "${lastChat.title}"` : ""}</div>
                  <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[14px]">
                    <input type="checkbox" className="mt-1" checked={carry.screen} onChange={(e) => setCarry((c) => ({ ...c, screen: e.target.checked }))} />
                    <span>What was on screen: the list, and the deal just worked on</span>
                  </label>
                  <label className="mt-2 flex cursor-pointer items-start gap-2.5 text-[14px]">
                    <input type="checkbox" className="mt-1" checked={carry.summary} onChange={(e) => setCarry((c) => ({ ...c, summary: e.target.checked }))} />
                    <span>What was decided, and what is still open</span>
                  </label>
                  <p className="mt-3 text-[12.5px] opacity-55">Your records and notes come to every chat.</p>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-8">
              {moreEarlier && (
                <div className="text-center">
                  <button
                    onClick={() => setFeedLimit((n) => n + 120)}
                    className={btn("secondary").className}
                  >
                    Show earlier
                  </button>
                </div>
              )}
              {turns.map((t) =>
                t.role === "user" ? (
                  <Owner key={t.id} text={t.content} at={t.at} photos={ownerPhotosOf(t.metadata)} lift />
                ) : (t.metadata as { erased?: unknown } | null | undefined)?.erased ? (
                  // A reply taken out whole with a note he deleted (L124b): its one plain line, quiet, nothing to press.
                  <p key={t.id} className="text-[14px] italic opacity-60" role="note">{t.content}</p>
                ) : (
                  <Assistant
                    key={t.id}
                    at={t.at}
                    traceId={traceOf(t.metadata)}
                    text={t.content}
                    cards={cardsOf(t.metadata)}
                    previews={previewsOf(t.metadata)}
                    onRight={rightOf(t.id, cardsOf(t.metadata))}
                    // His own click on a card or a link in the conversation: what is open from here on is his choice.
                    onOpenPanel={(c) => { replyOpened.current = replyOpenedAfter(replyOpened.current, "he opened something"); replyPanelUp.current = false; onOpenPanel(c); }}
                    onOpenLink={onOpenLink ? (href) => { replyOpened.current = replyOpenedAfter(replyOpened.current, "he opened something"); replyPanelUp.current = false; return onOpenLink(href); } : undefined}
                    onAsk={(sentence) => send(sentence)}
                  />
                ),
              )}
              {echo && <Owner text={echo} lift />}
              {ownTurn && working && writing && !replyShown ? (
                <div className="text-[15px] leading-[1.7] [&_p]:mb-3 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_strong]:font-semibold" aria-live="polite">
                  <Streamdown>{writing}</Streamdown>
                </div>
              ) : null}
              {ownTurn && working && (replyShown || working.done) ? null : ownTurn && working ? (
                <Working
                  steps={live?.steps ?? progress.data?.steps ?? []}
                  since={working.since}
                  stopping={stopTurn.isPending || !!(live?.stopping ?? progress.data?.stopping)}
                  onStop={() => stopTurn.mutate({ runId: working.runId })}
                />
              ) : uploader.keeping ? (
                <Keeping names={uploader.keeping.names} kept={uploader.keeping.kept} since={uploader.keeping.since} />
              ) : (ownTurn || uploader.busy) && <Thinking />}
              {ownTurn && note && <p className="text-[14px] opacity-60" role="status">{note}</p>}
              {!busy && notice && (
                <div className="flex flex-wrap items-center gap-3" role="status">
                  <p className="text-[14px] opacity-60">{notice}</p>
                  {failed && failed.thread === viewThread && (
                    <button
                      onClick={() => { const f = failed; setFailed(null); setNotice(null); send(f.text, f.thread); }}
                      className={btn("secondary").className}
                    >
                      Try again
                    </button>
                  )}
                </div>
              )}
              {waitingShown(waiting, { followingRunId: following.current?.runId ?? null, ownRunIds: ownRuns.current, userRowsSinceTurn: turns.filter((t) => t.role === "user" && t.id > afterId).length }).map((w) => (
                <div key={w.runId} className="opacity-50">
                  <Owner text={w.text} />
                  <p className="mt-1 text-right text-[12px]">{w.label}</p>
                </div>
              ))}
              {keeping.filter((k) => k.thread === viewThread).map((k) => (
                <div key={k.key} className="opacity-50">
                  <Owner text={k.text} />
                  <p className="mt-1 text-right text-[12px]">Waiting: goes after this reply</p>
                </div>
              ))}
              {!busy && ownWork.length > 0 && underReply && (
                <div className="flex items-center gap-2 text-[14px] opacity-50" role="status">
                  <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-current" />
                  {underReply}
                </div>
              )}
            </div>
          )}
          <div ref={spacerRef} aria-hidden="true" />
          <div ref={endRef} />
        </div>
      </div>

      {/* To the end, when there is more below than is shown. */}
      <div className="relative">
        {/* The words under the arrow fade out, so it does not sit across a line of them. */}
        {below && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -top-20 h-20"
            style={{ background: "linear-gradient(to top, var(--shell-bg) 25%, transparent)" }}
          />
        )}
        {below && (
          <button
            onClick={() => {
              const box = scrollRef.current;
              if (!box) return;
              holding.current = false;
              atEnd.current = true;
              box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
            }}
            aria-label="Scroll to the end"
            className="absolute -top-12 left-1/2 z-10 -translate-x-1/2 rounded-full border border-[var(--shell-line)] bg-[var(--shell-bg)] p-2 shadow-md transition hover:bg-[var(--shell-hover)]"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        )}
      </div>

      {demoActions.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-2 px-6 pb-2" aria-label="Demo actions">
          {demoActions.map((d) => (
            <button key={d.id} disabled={busy} onClick={() => { demoPressed.current = d.id; send(d.label); }}
              className="rounded-full border border-[var(--shell-line)] px-3 py-1.5 text-[13px] transition hover:bg-[var(--shell-hover)] disabled:opacity-50">{d.label}</button>
          ))}
        </div>
      )}
      <Composer value={draft} onChange={setDraft} onSend={() => send()} onSpoke={() => { spokeRef.current = true; }} busy={busy} onFiles={attach} uploading={uploader.busy}
        held={held} onUnhold={(i) => setHeld((h) => h.filter((_f, j) => j !== i))} />
      <ConfirmSendModal
        pending={confirmSend[0] ?? null}
        onDone={() => {
          // A held step that stopped here is closed once the picker sent it.
          const done = confirmSend[0];
          if (done?.heldTaskId) void heldSent.mutateAsync({ taskId: done.heldTaskId }).catch(() => toast.error("It went, but it could not be marked done here just now, so it may still show as waiting."));
          setConfirmSend((q) => q.slice(1));
          void utils.dashboard.getFeed.invalidate();
        }}
        onCancel={() => setConfirmSend((q) => q.slice(1))}
      />
    </>
  );
}

/** The owner. A bubble, because it has to be told apart from the answer. */
/** When a message was sent, small and quiet, the whole date on hover. */
function SentAt({ at, align }: { at?: number; align: "left" | "right" }) {
  if (!at) return null;
  const when = messageTime(at);
  if (!when) return null;
  return (
    <div className={`mt-1 text-[11.5px] opacity-45 ${align === "right" ? "text-right" : ""}`} title={messageTimeFull(at)}>
      {when}
    </div>
  );
}

function Owner({ text, at, lift, photos = [] }: { text: string; at?: number; lift?: boolean; photos?: OwnerPhoto[] }) {
  const words = wordsBesidePhotos(text, photos.length);
  return (
    // `data-owner`: a sent message the view can lift to the top (a queued one is not sent yet).
    <div className="flex flex-col items-end" data-owner={lift ? "" : undefined}>
      {/* His pictures, as pictures (U6, 10-12): they were only named. */}
      {photos.length ? (
        <div className="mb-1.5 flex max-w-[80%] flex-wrap justify-end gap-1.5">
          {photos.map((p) => (p.kind === "video"
            ? <video key={p.id} src={p.url} className="h-28 w-28 rounded-xl object-cover" muted playsInline />
            : <img key={p.id} src={p.url} alt="" className="h-28 w-28 rounded-xl object-cover" />))}
        </div>
      ) : null}
      {words ? (
        <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-[var(--shell-owner)] px-4 py-2.5 text-[15px] leading-relaxed">
          {words}
        </div>
      ) : null}
      <SentAt at={at} align="right" />
    </div>
  );
}

/** The answer. NO bubble. This is the line that decides how the whole product reads. */
function Assistant({
  text, cards, previews, onOpenPanel, onOpenLink, onAsk, at, traceId, onRight,
}: {
  /** What this answer opened on the right, said in one line under it (L110). */
  onRight?: { text: string; open: boolean; show: () => void; /** The card it opens (one shape per answer). */ card?: Record<string, unknown> } | null;
  at?: number;
  /** The turn's trace, for the thumbs under the answer. */
  traceId?: number | null;
  text: string;
  cards: Array<Record<string, unknown>>;
  previews: Array<Record<string, unknown>>;
  onOpenPanel: (c: PanelContent | null) => void;
  onOpenLink?: (href: string) => boolean;
  onAsk: (s: string) => void;
}) {
  // Claude's reply as Claude wrote it: nothing of it is cut beside a card.
  const prose = showPlaceholders(text);
  // This chat's files, for a card whose change started reading them (chatReads.ts).
  const chatReads = useChatReads();

  return (
    <div>
      {prose.trim() ? (
        <div className="text-[15px] leading-[1.7] [overflow-wrap:anywhere] [&_:is(td,th)]:[overflow-wrap:normal] [&_:is(td,th)]:[word-break:normal] [&_p]:mb-3 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_strong]:font-semibold">
          {/* A long address in the words (a route, a page) wraps, never runs off the screen (the test lane's Flow 1, 10-14).
              A table's cells wrap only between words ("Redwo od City", "7,5 00" on the owner's screen, 10-18); a wide table
              scrolls inside its own frame. */}
          <Streamdown>{prose}</Streamdown>
        </div>
      ) : null}

      {/* WHERE THE FULLER RESULT IS (L110, the owner 10-23: he did not know results open on the right): one line, code-written. */}
      {onRight ? (
        <button
          onClick={onRight.show}
          className={`${prose.trim() ? "mt-1" : ""} mb-1 inline-flex items-center gap-1.5 ${btn("chip").className}`}
          style={{ borderColor: "var(--tint-blue-fg)", color: "var(--tint-blue-fg)" }}
        >
          <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />
          {onRight.text}
        </button>
      ) : null}

      {/*
        A HANDLE, not the card. The card itself opens in the panel, because a fourteen-row
        table squeezed into the 720px measure has to drop columns while the same table in
        the 480px panel keeps every one, and because rendering it in both places is how
        the same list came out twice in one answer.
      */}
      {(cards.length > 0 || previews.length > 0) && (
        <div className={`flex flex-col gap-2 ${prose.trim() ? "mt-3" : ""}`}>
          {previews.map((p, i) => (
            <button
              key={`preview-${i}`}
              onClick={() => onOpenPanel(previewToPanel(p, onAsk))}
              className="flex w-full items-center gap-3 rounded-xl border border-[var(--shell-line)] p-2 pr-3.5 text-left transition hover:border-[var(--shell-line-strong)] hover:bg-[var(--shell-hover)]"
            >
              {/* A thumbnail, because the whole point is that the owner can see it
                  without opening anything. A pending one shows its own state rather
                  than an empty frame. */}
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg"
                style={{ background: "var(--tint-violet)" }}
              >
                {p.imageUrl ? (
                  <img src={String(p.imageUrl)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <i
                    className={`ti ti-${p.imagePending ? "loader" : p.url ? "world" : "photo"} text-[17px]`}
                    style={{ color: "var(--tint-violet-fg)" }}
                    aria-hidden="true"
                  />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">
                  {String(p.title ?? "Made for you")}
                </span>
                <span className="mt-0.5 block truncate text-[12.5px] opacity-50">{previewLine(p)}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 opacity-40" />
            </button>
          ))}
          {cards.map((card, i) => {
            // THE NEXT CARD: each row is a button, and one tap sends its sentence. It
            // used to open the panel, where the real button was a bubble under "Ask about this":
            // two clicks, and the first looked like nothing had happened.
            // Only the steps that can be pressed: no code-written "Needs" row.
            const steps = oneTapSteps(card)?.filter((step) => step.say);
            if (steps && !steps.length) return null;
            if (steps) {
              return (
                <div key={`${String(card.title)}-${i}`} className="rounded-xl border border-[var(--shell-line)] px-3.5 py-3">
                  <div className="text-[12.5px] font-medium opacity-60">{String(card.title)}</div>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {steps.map((step, j) => {
                      // Its colour says what it does (shared/looks.ts): the first filled, the second outlined.
                      const look = actionButton(step.look, j === 0);
                      return (
                      <button
                        key={j}
                        onClick={() => onAsk(step.say)}
                        title={step.say}
                        className={`flex w-full items-center gap-3 border-transparent text-left ${look.className}`}
                        style={look.style}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px] font-medium">{step.label}</span>
                          {step.why && <span className="block text-[12.5px] opacity-85">{step.why}</span>}
                        </span>
                        <ArrowUp className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
                      </button>
                      );
                    })}
                  </div>
                </div>
              );
            }
            // ONE SHAPE PER ANSWER (design spec A1): the card the answer opens on the right is that one line above, never also a card here.
            if (onRight && card === onRight.card && !(Array.isArray(card.reads) && card.reads.length)) return null;
            // THE TABLE OF A FILE THIS CARD STARTED READING, ONCE SAVED (phase 9): each saved file opens as a table of what it saved.
            const sheets = (Array.isArray(card.reads) ? (card.reads as number[]) : [])
              .map((id) => chatReads.view?.files.find((f) => f.documentId === id))
              .filter((f): f is NonNullable<typeof f> => !!f && f.state === "done" && !f.none && f.saved > 0);
            return (
            <div key={`${String(card.title)}-${i}`} className="flex flex-col gap-1.5">
            <button
              onClick={() => {
                // A card whose change started reading files opens those files on the right, as they stand.
                if (Array.isArray(card.reads) && card.reads.length) { chatReads.open(); return; }
                const deal = dealOf(card);
                if (deal != null && onOpenLink?.(`/deals/${deal}`)) return;
                onOpenPanel(cardToPanel(card, onAsk));
              }}
              className="flex w-full items-center gap-3 rounded-xl border border-[var(--shell-line)] px-3.5 py-3 text-left transition hover:border-[var(--shell-line-strong)] hover:bg-[var(--shell-hover)]"
            >
              {/* What document it is, by its typed look (shared/looks.ts): one colour and icon per kind. */}
              {docLookOf(card.look) ? <DocChip look={docLookOf(card.look)!} /> : null}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{String(card.title)}</span>
                <span className="mt-0.5 block truncate text-[12.5px] opacity-50">
                  {[readsLineOf(Array.isArray(card.reads) ? (card.reads as number[]) : [], chatReads.view) ?? handleLine(card), String(card.subtitle ?? "")].filter(Boolean).join(" · ")}
                </span>
                {/* The answer IS its rows. "Which one closes soonest" came back as a card
                    titled "1 of 32 deals" with the deal itself one click away, and the row
                    lines are stripped from the prose because the card has them. The first
                    five are shown right here; the rest, counted, open in the panel. */}
                {shortRows(card).rows.map((r, j) => (
                  <span key={j} className="mt-2 block text-[14px]">
                    <span className="font-medium">{r.name}</span>
                    {r.meta && <span className="block text-[12.5px] opacity-60">{r.meta}</span>}
                  </span>
                ))}
                {shortRows(card).more > 0 && (
                  <span className="mt-2 block text-[12.5px] opacity-60">and {shortRows(card).more} more</span>
                )}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 opacity-40" />
            </button>
            {sheets.length ? (
              <div className="flex flex-wrap gap-2 pl-1">
                {sheets.map((f) => (
                  <button
                    key={f.documentId}
                    onClick={() => onOpenPanel(workbookPanel(f.documentId, f.fileName))}
                    className={btn("secondary").className}
                  >
                    {sheets.length === 1 ? "Open the table" : `Open the table: ${f.fileName}`}
                  </button>
                ))}
              </div>
            ) : null}
            </div>
            );
          })}
        </div>
      )}
      <SentAt at={at} align="left" />
      {traceId ? <Thumbs traceId={traceId} /> : null}
    </div>
  );
}

/** The turn's trace id, when the answer carries one. Pure. */
function traceOf(metadata: unknown): number | null {
  const id = (metadata as { traceId?: unknown } | null | undefined)?.traceId;
  return typeof id === "number" && id > 0 ? id : null;
}

/** What can be wrong with an answer, as he picks it. */
const WRONG = ["Wrong numbers", "Left something out", "Too slow", "Not what I asked", "Something else"] as const;

/**
 * THUMBS UP OR DOWN ON AN ANSWER. Up is one tap. Down opens a
 * short choice of what was wrong and a line of his own words; both are kept on the turn's trace
 * (dashboard.rateTurn) and nothing is said in the chat.
 */
function Thumbs({ traceId }: { traceId: number }) {
  const rate = trpc.dashboard.rateTurn.useMutation();
  const [state, setState] = useState<"none" | "up" | "asking" | "down">("none");
  const [wrong, setWrong] = useState<string>("");
  const [words, setWords] = useState("");
  const send = (rating: "up" | "down") => {
    rate.mutate({ traceId, rating, ...(rating === "down" ? { wrong: wrong || undefined, words: words.trim() || undefined } : {}) }, {
      onSuccess: () => setState(rating),
      onError: () => toast.error("That could not be saved just now."),
    });
  };
  if (state === "up" || state === "down") {
    return <p className="mt-1 text-[12.5px] opacity-55">{state === "up" ? "Thanks." : "Thanks. We will look at this one."}</p>;
  }
  return (
    <div className="mt-1">
      <div className="flex items-center gap-1">
        <button aria-label="Good answer" onClick={() => send("up")} className="rounded-md p-1.5 opacity-45 transition hover:bg-[var(--shell-hover)] hover:opacity-100">
          <ThumbsUp className="h-3.5 w-3.5" />
        </button>
        <button aria-label="Something was wrong" onClick={() => setState(state === "asking" ? "none" : "asking")} className="rounded-md p-1.5 opacity-45 transition hover:bg-[var(--shell-hover)] hover:opacity-100">
          <ThumbsDown className="h-3.5 w-3.5" />
        </button>
      </div>
      {state === "asking" ? (
        <div className="mt-2 max-w-[420px] rounded-xl border border-[var(--shell-line)] p-3">
          <p className="mb-2 text-[13px] font-medium">What was wrong?</p>
          <div className="flex flex-wrap gap-1.5">
            {WRONG.map((w) => (
              <button key={w} onClick={() => setWrong(w)}
                className={`rounded-full border px-2.5 py-1 text-[12.5px] transition ${wrong === w ? "border-[var(--shell-line-strong)] bg-[var(--shell-hover)]" : "border-[var(--shell-line)] opacity-75 hover:opacity-100"}`}>
                {w}
              </button>
            ))}
          </div>
          <textarea value={words} onChange={(e) => setWords(e.target.value)} rows={2} placeholder="In your words (optional)"
            className="mt-2 w-full resize-none rounded-lg border border-[var(--shell-line)] bg-transparent p-2 text-[13px] outline-none" />
          <div className="mt-2 flex justify-end">
            <button disabled={!wrong || rate.isPending} onClick={() => send("down")}
              className={btn("primary").className} style={btn("primary").style}>
              Send
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * What the crew is doing while it works: each step in plain words as it
 * starts, the one running now with the dots, the seconds since the message went, and Stop.
 * A long turn used to show three dots and nothing else for 38 seconds.
 */
function Working({ steps, since, stopping, onStop }: {
  steps: Array<{ label: string; status: string }>; since: number; stopping: boolean; onStop: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  // Every step of the turn stays on screen until the answer (10-05: the oldest, Claude's own line
  // first, dropped off once a round had more than four), and a step still running is not ticked.
  // Each line once: the one running now is not also shown above it (shared/stepLabels.ts earlierSteps).
  const earlier = earlierSteps(steps);
  return (
    <div className="space-y-1.5 text-[14px]" role="status" aria-live="polite">
      {earlier.map((s, i) => (
        <div key={i} className="flex items-center gap-2 opacity-45">
          <span aria-hidden>{s.status === "failed" ? "\u00d7" : s.status === "done" ? "\u2713" : "\u00b7"}</span>
          <span>{s.label}</span>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Thinking />
        <span className="opacity-70">{stopping ? "Stopping. Nothing new will start." : currentStep(steps)}</span>
        <span className="tabular-nums opacity-40">{seconds}s</span>
        {!stopping && (
          <button
            onClick={onStop}
            className={`ml-auto ${btn("chip").className}`}
          >
            Stop
          </button>
        )}
      </div>
    </div>
  );
}

/** Seconds since a moment, counting up once a second. */
function useSecondsSince(since: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.floor((now - since) / 1000));
}

/**
 * The files he sent being kept, before his message goes (the owner's Flow 1 run, 10-06: six large
 * reports went up one by one with three dots and nothing else for half a minute). What he sent,
 * how many are kept, and the seconds.
 */
function Keeping({ names, kept, since }: { names: string[]; kept: number; since: number }) {
  const seconds = useSecondsSince(since);
  return (
    <div className="flex items-center gap-3 text-[14px]" role="status" aria-live="polite">
      <Thinking />
      <span className="opacity-70">{keepingLine(names, kept)}</span>
      <span className="tabular-nums opacity-40">{seconds}s</span>
    </div>
  );
}

function Thinking() {
  return (
    <div className="flex gap-1.5 py-1" aria-label="Working">
      {[0, 150, 300].map((d) => (
        <span
          key={d}
          className="h-1.5 w-1.5 animate-pulse rounded-full bg-current opacity-40"
          style={{ animationDelay: `${d}ms` }}
        />
      ))}
    </div>
  );
}

/**
 * Pinned to the bottom, grows with the text, and Enter sends.
 *
 * Shift+Enter for a newline is the convention every one of these products shares, and
 * getting it backwards is the fastest way to make somebody send half a sentence.
 *
 * The microphone types into the box as the owner speaks (the browser's own speech
 * recognition, so no cost and nothing through our server). It never sends: the words
 * land in the box and the owner presses send, the same as typing. Browsers without
 * speech recognition (Firefox) show no microphone.
 */
function Composer({
  value, onChange, onSend, onSpoke, busy, onFiles, uploading, held = [], onUnhold,
}: { value: string; onChange: (v: string) => void; onSend: () => void; /** The microphone wrote words into the box. */ onSpoke?: () => void; busy: boolean; onFiles: (files: File[]) => void; uploading: boolean; held?: File[]; onUnhold?: (i: number) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /**
   * What was in the box when the microphone started. Speech goes after it, so typed words
   * are never replaced by spoken ones.
   */
  const spokenAfter = useRef("");
  /**
   * Whether speech still writes into the box. The browser can deliver its last words a
   * moment after the owner stops, which is wanted after a tap on the microphone; after a
   * send or a keystroke it would put words back into a box the owner just cleared or
   * edited, so either of those closes it.
   */
  const taking = useRef(false);
  const mic = useSpeechToText((spoken) => {
    if (!taking.current) return;
    onSpoke?.();
    onChange(spokenAfter.current ? `${spokenAfter.current} ${spoken}` : spoken);
  });

  const toggleMic = () => {
    if (mic.listening) { mic.stop(); return; }
    spokenAfter.current = value.trimEnd();
    taking.current = true;
    mic.start();
    // Back to the box, so Enter sends rather than pressing the microphone again.
    ref.current?.focus();
  };

  const send = () => {
    taking.current = false;
    if (mic.listening) mic.stop();
    onSend();
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  return (
    <div className="shrink-0 px-6 pb-6">
      <div className="mx-auto w-full max-w-[720px]">
        {held.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5 px-1" aria-label="Files to send with your message">
            {held.map((f, i) => (
              <span key={`${f.name}-${i}`} className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--shell-line)] bg-[var(--shell-input)] py-1 pl-2.5 pr-1 text-[13px]">
                <Paperclip className="h-3.5 w-3.5 shrink-0 opacity-50" />
                <span className="truncate">{f.name}</span>
                <button aria-label={`Remove ${f.name}`} onClick={() => onUnhold?.(i)} className="rounded-full px-1.5 opacity-50 hover:bg-[var(--shell-hover)] hover:opacity-100">×</button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-[22px] border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2.5 shadow-sm transition focus-within:border-[var(--shell-line-strong)]">
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (fileRef.current) fileRef.current.value = "";
              if (files.length) onFiles(files);
            }}
          />
          <button
            aria-label="Attach a file"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="mb-0.5 rounded-lg p-1.5 opacity-50 transition hover:bg-[var(--shell-hover)] hover:opacity-100 disabled:opacity-25"
          >
            <Paperclip className="h-[18px] w-[18px]" />
          </button>

          {mic.supported && (
            <button
              aria-label={mic.listening ? "Stop listening" : "Speak"}
              aria-pressed={mic.listening}
              title={mic.listening ? "Stop listening" : "Speak"}
              onClick={toggleMic}
              className={
                mic.listening
                  ? "mb-0.5 rounded-lg bg-[var(--shell-send)] p-1.5 text-[var(--shell-send-fg)] transition"
                  : "mb-0.5 rounded-lg p-1.5 opacity-50 transition hover:bg-[var(--shell-hover)] hover:opacity-100"
              }
            >
              <Mic className="h-[18px] w-[18px]" />
            </button>
          )}

          <textarea
            ref={ref}
            rows={1}
            value={value}
            placeholder={mic.listening ? "Listening" : "Ask anything"}
            onChange={(e) => {
              // Typing takes the box back from the microphone.
              if (taking.current) {
                taking.current = false;
                if (mic.listening) mic.stop();
              }
              onChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            onPaste={(e) => {
              // A pasted picture is a file, not text: it goes the paperclip's road.
              const files = Array.from(e.clipboardData?.files ?? []);
              if (!files.length) return;
              e.preventDefault();
              onFiles(files);
            }}
            className="max-h-[200px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-relaxed outline-none placeholder:opacity-40"
          />

          <button
            onClick={send}
            disabled={!value.trim() && !held.length}
            aria-label="Send"
            className="mb-0.5 rounded-full bg-[var(--shell-send)] p-1.5 text-[var(--shell-send-fg)] transition disabled:opacity-25"
          >
            <ArrowUp className="h-[18px] w-[18px]" />
          </button>
        </div>
        {mic.blocked && (
          <p className="mt-2 px-3 text-[13px] opacity-60">
            The microphone is blocked for this site. Allow it from the address bar and try again.
          </p>
        )}
      </div>
    </div>
  );
}
