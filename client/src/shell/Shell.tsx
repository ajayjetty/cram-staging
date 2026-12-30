/**
 * THE SHELL. Chat is not a page in the app; chat IS the app.
 *
 * What this replaces: a dashboard with a chat widget inside it, reached from a sidebar of
 * forty-eight destinations. The owner's own words for why: "I don't want this to become a
 * dashboard. I want it very slick, and the whole thing to be about chat on the screen."
 *
 * Three zones, and the third is usually absent:
 *
 *   rail            threads, and the four places that are not chat
 *   conversation    720px measure, centred, composer pinned to the bottom
 *   panel           what you are looking at, while you keep talking. Closed by default
 *
 * In Claude an artifact is something the model MADE. Here the panel holds something the
 * business HAS: the deal list, the letter of intent, the shortlist, the campaign that went
 * out. That is the whole difference, and it is why the CRM never needs a destination.
 *
 * Built as a NEW route rather than an edit to Dashboard.tsx, which is 2,677 lines and
 * carries every card, approval and clarify path in the product. Nothing about the old
 * screen changes while this one is proved out.
 *
 */
import { useEffect, useRef, useState } from "react";
import { PanelLeft } from "lucide-react";
import "./shell.css";
import { Rail } from "./Rail";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { Conversation } from "./Conversation";
import { Library } from "./Library";
import { Knowledge } from "./Knowledge";
import { Settings } from "./Settings";
import { Setup } from "./Setup";
import { Customers } from "./Customers";
import { Deals } from "./Deals";
import { Team } from "./Team";
import { Properties } from "./Properties";
import { Clients } from "./Clients";
import { Asked } from "./Asked";
import { Today } from "./Today";
import { Chats } from "./Chats";
import { Support } from "./Support";
import { Panel, type PanelContent } from "./Panel";
import { useDealPanel } from "./dealPanel";
import { isFormsPath, isNewDocumentPath } from "@shared/newDocument";
import { useNewVersion } from "./newVersion";
import { readsPanel, viewToShow, type ReadsView } from "./reportReads";
import { ChatReads } from "./chatReads";
import { closesOnMove, convOf } from "./panelFollows";
import { ComingUpPart, DonePart, NowPart, UsageMeter, WaitPart, useChatWorkspace, type RunningWork } from "./Workspace";
import { AskPart } from "./AskPart";
import { AddedToday } from "./KnowledgeFeed";
import { useInFlight } from "./inflight";
import { workbookPanel } from "./Workbook";
import { trpc } from "@/lib/trpc";
import { skipToken } from "@tanstack/react-query";

/** At a desk's width (lg, 1024 px and up), followed as the window changes. */
function useWide(): boolean {
  const query = "(min-width: 1024px)";
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export default function Shell() {
  /**
   * Collapsed by default on a laptop. The default state of this product is a conversation
   * and nothing else: a rail that is always open is a navigation bar, and a navigation bar
   * is the dashboard we are leaving behind.
   */
  /**
   * Open on a laptop, closed on anything narrower.
   *
   * Measured once at mount rather than tracked, because this is a DEFAULT and not a
   * binding: somebody who opens the rail on a narrow window and then widens it should
   * still have it open, and somebody who closed it on a wide one should not have it
   * reappear when they resize. Guarded for the server render, where there is no window.
   */
  const [railOpen, setRailOpen] = useState(
    () => typeof window === "undefined" || window.innerWidth >= 1024,
  );
  const [panel, setPanel] = useState<PanelContent | null>(null);

  /**
   * THE REPORTS BEING READ OPEN THE PANEL (the owner, 10-06): one row per file he sent with his
   * message, each with its state, current while the panel shows it, and the finish at the top when
   * all are read. Asked while background work runs (the same question the conversation asks) or
   * while a batch is unfinished; opened once per batch, so closing it keeps it closed.
   */
  const agents = trpc.dashboard.getRunningAgents.useQuery(undefined, {
    refetchOnWindowFocus: false,
    refetchInterval: (q) => ((q.state.data?.agents?.length ?? 0) > 0 ? 3000 : false),
  });
  const workRunning = (agents.data?.agents?.length ?? 0) > 0;
  const wide = useWide();

  /**
   * TEXT IN THE SHELL IS ALWAYS SELECTABLE.
   *
   * The old DashboardLayout sets `document.body.style.userSelect = "none"` while its
   * sidebar is being dragged and clears it on cleanup. If that cleanup is ever missed -
   * the mouse released outside the window, a navigation mid-drag, the whole document
   * stays unselectable for the rest of the session, and the shell inherits it without
   * ever having touched it. The owner could not copy an answer out of the conversation
   * and had no way to know why.
   *
   * Reset on mount, unconditionally. The shell owns the body while it is showing.
   */
  useEffect(() => {
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
  }, []);
  const [here, go] = useLocation();
  // ON A NARROW SCREEN THE MENU IS A SHEET OVER THE PAGE: once a place is picked it gets out of the way. It used to stay
  // open and cover the screen that was just chosen.
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) setRailOpen(false);
  }, [here]);
  /**
   * A sentence the owner chose from a chip, on its way into the conversation.
   *
   * Held here rather than in Library because the chip is pressed on one screen and lands
   * on another: Library navigates to chat and the conversation picks this up and sends it.
   * That is the whole loop the design rests on. Look here, act there.
   */
  const [asking, setAsking] = useState<string | null>(null);
  const ask = (sentence: string) => {
    setAsking(sentence);
    go("/app");
  };
  /**
   * A deal named by a link opens in the panel, here, wherever the owner is.
   *
   * "View deal" on a card used to be a full navigation to /deals/12, which reloaded the
   * app, redirected to the Deals place and hoped it opened the panel on arrival. The
   * owner lost the conversation and got the list. The shell answers the link itself.
   */
  const dealPanel = useDealPanel({ onOpenPanel: setPanel, onAsk: ask });
  const onLink = (href: string): boolean => {
    // The two shapes a deal link has had: /deals/12 and /app/deals?deal=12. A format
    // check (regex) on a path we wrote ourselves, not a judgement about words.
    // parse-only: our own route path
    const m = href.match(/^\/(?:app\/)?deals(?:\/(\d+)|\?deal=(\d+))\/?$/);
    if (m) { void dealPanel.show(Number(m[1] ?? m[2])); return true; }
    // parse-only: our own route path
    if (href === "/app" || href.startsWith("/app/")) {
      // A form's page needs the room the panel takes, and on a narrow window the panel covers
      // it: "Make the flyer" pressed in the panel looked like it did nothing.
      const path = href.split("?")[0];
      if (isNewDocumentPath(path) || isFormsPath(path)) setPanel(null);
      go(href);
      return true;
    }
    return false;
  };
  // Which conversation (Bug 5): /app/t/<id> is one of them, /app/new a fresh one, /app
  // the newest. A format check on a path we wrote ourselves.
  const threadIn = /^\/app\/t\/(\d+)\/?$/.exec(here);
  const thread: number | "new" | undefined = here === "/app/new" ? "new" : threadIn ? Number(threadIn[1]) : undefined;
  // A CONVERSATION NUMBER THE ACCOUNT DOES NOT HAVE (the owner, 10-07: his page sat on /app/t/3, his account
  // has no conversation 3, and nothing he was sent could show there). Asked of the account's own list, read
  // fresh once for this address; when it is not there, the page goes to his newest conversation and says so.
  const threadList = trpc.dashboard.listThreads.useQuery(undefined, { refetchOnWindowFocus: false, staleTime: 5_000 });
  const threadChecked = useRef("");
  useEffect(() => {
    if (typeof thread !== "number" || thread <= 0 || !threadList.data) return;
    if (threadList.data.some((t) => t.id === thread) || threadChecked.current === here) return;
    threadChecked.current = here;
    void threadList.refetch().then((r) => {
      const list = r.data ?? [];
      if (list.some((t) => t.id === thread)) return;
      toast.message("That conversation is not on this account. Showing your latest one.");
      go(list[0] && list[0].id > 0 ? `/app/t/${list[0].id}` : "/app", { replace: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread, here, threadList.data]);
  /**
   * THIS CHAT'S FILES, ON THE RIGHT, AS STORED (the owner's top priority, 10-21, asked for days: "the right panel must accurately
   * show what is happening"). Every file sent in the conversation on screen, each with where its read stands and what is
   * saved, from the stored rows (deliverables.chatReads), never from the reply's words and never another chat's. Kept apart
   * from what the panel has open, so an answer, a record, a new message, a move to another chat and back, or a reload never
   * takes it off: it is read again for the chat on screen. Asked every few seconds while a file of it is open or work runs.
   */
  const chatThread: number | null = thread === "new" ? null : typeof thread === "number" ? thread : threadList.data ? (threadList.data[0]?.id ?? 0) : null;
  // A new chat has no number yet and asks for nothing (L117: it asked as chat 0 while off, and chat 0's files showed).
  const reads = trpc.deliverables.chatReads.useQuery(chatThread != null ? { thread: chatThread } : skipToken, {
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: true,
    refetchInterval: (q) => (chatThread != null && (workRunning || (q.state.data && !q.state.data.finished)) ? 2500 : false),
    // Another chat's files are never shown while this one's load: the previous answer stands only for the same chat.
    placeholderData: (prev, prevQuery) => ((prevQuery?.queryKey?.[1] as { input?: { thread?: number } } | undefined)?.input?.thread === chatThread ? prev : undefined),
  });
  // Work started or ended: ask at once rather than at the next tick. A skipped query (no thread yet) is not
  // refetched: calling refetch on its skipToken queryFn rejects with Missing queryFn and logs a console error (#10).
  // A skipped skipToken query has no queryFn: every manual refetch checks isEnabled first (issue #10).
  const refreshReads = () => { if (reads.isEnabled) void reads.refetch(); };
  useEffect(() => {
    refreshReads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workRunning]);
  // THE CLOCK TICKS EVERY SECOND BY ITSELF WHILE A FILE IS READ (Bug 431): one beat a second, only while a read is open.
  const [readsBeat, setReadsBeat] = useState(0);
  const readsView = viewToShow(reads.data as ReadsView | null | undefined, reads.isError, reads.dataUpdatedAt) ?? null;
  const readsRunning = !!readsView && !readsView.finished && readsView.files.length > 0;
  useEffect(() => {
    if (!readsRunning) return;
    const t = setInterval(() => setReadsBeat((b) => b + 1), 1000);
    return () => clearInterval(t);
  }, [readsRunning]);
  void readsBeat;
  /**
   * CLOSED BY HIM, BACK WHEN SOMETHING MOVES: closing the panel hides this chat's files until a file's state changes (a new
   * file, a read that ends, saves or stops), by the states themselves. Kept per chat, in this tab.
   */
  const [readsHidden, setReadsHidden] = useState<Record<string, string>>({});
  const readsMark = readsView ? readsView.files.map((f) => `${f.documentId}:${f.state}`).join(",") : "";
  const readsKey = String(chatThread ?? "new");
  const readsShown = !!readsView && readsView.files.length > 0 && readsHidden[readsKey] !== readsMark;
  // A saved file opens as a table of what it saved, in the panel (Workbook.tsx).
  const openSheet = (documentId: number, fileName: string) => setPanel(workbookPanel(documentId, fileName));
  const readsContent: PanelContent | null = readsShown && readsView ? { ...readsPanel(readsView), onOpenSheet: openSheet } : null;
  /** Below a desk's width the files never open over the chat by themselves: a line above the composer opens them on a tap (#3573). */
  const [readsOpenNarrow, setReadsOpenNarrow] = useState(false);
  const readsInPanel = wide || readsOpenNarrow ? readsContent : null;
  /** His tap on a file's card or the line above the composer: this chat's files on the right, as they stand. */
  const openReads = () => {
    setReadsHidden((h) => { const { [readsKey]: _gone, ...rest } = h; return rest; });
    setReadsOpenNarrow(true);
  };
  /**
   * THE WORKSPACE OF THIS CHAT, ALWAYS OPEN ON A DESK'S WIDTH (the owner's priority, 10-21, #87): the panel stays beside the chat
   * with what is happening now, what this chat did and what he can do next (Workspace.tsx); what he opens shows in it, and its
   * close goes back to this chat. Below a desk's width it is a sheet he opens from the top of the chat.
   */
  const [sheetOpen, setSheetOpen] = useState(false);
  // CLOSED BESIDE THE CHAT (the owner 11-05): his choice, kept on this browser; "This chat" brings it back.
  const [panelOff, setPanelOff] = useState(() => { try { return localStorage.getItem("panel-off") === "1"; } catch { return false; } });
  const setOff = (off: boolean) => { setPanelOff(off); try { localStorage.setItem("panel-off", off ? "1" : "0"); } catch { /* per-browser only */ } };
  const workspaceShown = (wide && !panelOff) || sheetOpen || readsOpenNarrow;
  const ownWork = (agents.data?.agents ?? []).some((a) => Number((a as { thread?: unknown }).thread ?? 0) === chatThread);
  const fly = useInFlight();
  const turnHere = fly.busy && fly.pendingThread === chatThread;
  const ws = useChatWorkspace(workspaceShown ? chatThread : null, ownWork || readsRunning || turnHere);
  // An answer just in, or work just ended: what this chat did is read again at once.
  const wasBusy = useRef(false);
  const refreshWorkspace = () => { if (ws.isEnabled) void ws.refetch(); };
  useEffect(() => {
    if (wasBusy.current && !fly.busy) refreshWorkspace();
    wasBusy.current = fly.busy;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fly.busy]);
  useEffect(() => {
    refreshWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workRunning]);
  const closePanel = () => {
    // What he opened closes back to this chat; the panel itself closes only where it is a sheet.
    if (panel) { setPanel(null); if (wide || sheetOpen) return; }
    setSheetOpen(false);
    setReadsOpenNarrow(false);
    if (!wide && readsMark) setReadsHidden((h) => ({ ...h, [readsKey]: readsMark }));
  };
  // THE PANEL FOLLOWS THE CONVERSATION (panelFollows.ts): a new chat, or another conversation, starts with it empty.
  const convWas = useRef(convOf(here));
  useEffect(() => {
    const was = convWas.current, now = convOf(here);
    convWas.current = now;
    if (closesOnMove(was, now, panel?.key)) setPanel(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);
  // Routed inside the shell rather than by the app router, so the rail and the panel
  // never unmount and the conversation is still there when they come back to it.
  // parse-only: our own route path
  const place = here.startsWith("/app/library")
    ? "library"
    // parse-only: our own route path
    : here.startsWith("/app/knowledge")
      ? "knowledge"
      // parse-only: our own route path
      : here.startsWith("/app/settings")
        ? "settings"
        // parse-only: our own route path
        : here.startsWith("/app/customers")
          ? "customers"
          // parse-only: our own route path
          : here.startsWith("/app/deals")
            ? "deals"
          // parse-only: our own route path
          : here.startsWith("/app/clients")
            ? "clients"
          // parse-only: our own route path
          : here.startsWith("/app/team")
            ? "team"
            // parse-only: our own route path
            : here.startsWith("/app/properties")
              ? "properties"
              // parse-only: our own route path
              : here.startsWith("/app/management")
                ? "management"
            // parse-only: our own route path
            : here.startsWith("/app/asked")
              ? "asked"
              // parse-only: our own route path
              : here.startsWith("/app/today")
                ? "today"
                // parse-only: our own route path
                : here.startsWith("/app/setup")
                  ? "setup"
                // parse-only: our own route path
                : here.startsWith("/app/chats")
                  ? "chats"
                  // parse-only: our own route path
                  : here.startsWith("/app/support")
                    ? "support"
                    : "chat";

  // A newer version of the screens is live: said in one line, reloaded at a safe moment (Improvement 96).
  const newVersion = useNewVersion(place === "chat" || place === "today");

  return (
    <div data-shell className="flex h-dvh w-full overflow-hidden bg-[var(--shell-bg)] text-[var(--shell-fg)]">
      <Rail open={railOpen} onToggle={() => setRailOpen((v) => !v)} />


      {/* The conversation takes whatever the rail and panel leave it, and never less than
          enough to hold the 720px measure without the composer jumping about. */}
      <main className="relative flex min-w-0 flex-1 flex-col">
        {newVersion.ready && (
          <div role="status" className="flex shrink-0 items-center justify-center gap-3 border-b border-[var(--shell-line)] px-4 py-1.5 text-[12.5px]">
            <span className="opacity-70">A newer version is ready. It loads by itself when you are away from this tab and nothing is in progress.</span>
            <button onClick={newVersion.reload} className="rounded-md border border-[var(--shell-line-strong)] px-2 py-0.5 font-medium transition hover:bg-[var(--shell-hover)]">
              Load it now
            </button>
          </div>
        )}
        {/*
          A WAY BACK TO THE RAIL FROM EVERY PLACE, not only from chat.

          The toggle lived inside Conversation, so closing the rail on Library, Knowledge
          or Settings left no way to open it again: the only route out was the browser's
          back button or typing a URL. It cost nothing on a laptop, where the rail starts
          open, and trapped anybody on a narrow window, where it starts closed.

          Chat still draws its own, positioned with its header, so this one stands down
          there to avoid two buttons in the same corner.
        */}
        {(!wide || panelOff) && place === "chat" && !sheetOpen ? (
          <button
            onClick={() => (wide ? setOff(false) : setSheetOpen(true))}
            className="absolute right-3 top-3 z-10 rounded-full border border-[var(--shell-line)] bg-[var(--shell-bg)] px-3 py-1 text-[12px] opacity-80 transition hover:opacity-100"
          >
            This chat
          </button>
        ) : null}
        {!railOpen && place !== "chat" && (
          <button
            onClick={() => setRailOpen(true)}
            aria-label="Show sidebar"
            className="absolute left-3 top-3 z-10 rounded-md p-1.5 opacity-75 transition hover:bg-[var(--shell-hover)] hover:opacity-100"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
        )}

        {place === "library" ? (
          <Library onOpenPanel={setPanel} onAsk={ask} />
        ) : place === "knowledge" ? (
          <Knowledge onOpenPanel={setPanel} onAsk={ask} />
        ) : place === "settings" ? (
          <Settings onAsk={ask} />
        ) : place === "customers" ? (
          <Customers onOpenPanel={setPanel} onAsk={ask} onOpenDeal={(id) => void dealPanel.show(id)} />
        ) : place === "deals" ? (
          <Deals onOpenPanel={setPanel} onAsk={ask} />
        ) : place === "clients" ? (
          <Clients onOpenPanel={setPanel} onAsk={ask} />
        ) : place === "team" ? (
          <Team onOpenPanel={setPanel} onAsk={ask} />
        ) : place === "properties" || place === "management" ? (
          <Properties key={place} managedOnly={place === "management"} onOpenPanel={setPanel} onAsk={ask} />
        ) : place === "asked" ? (
          <Asked />
        ) : place === "today" ? (
          <Today onAsk={ask} />
        ) : place === "chats" ? (
          <Chats />
        ) : place === "support" ? (
          <Support />
        ) : place === "setup" ? (
          <Setup />
        ) : (
          <ChatReads.Provider value={{ view: readsView, open: openReads, refresh: refreshReads }}>
          <Conversation
            onOpenPanel={setPanel}
            open={panel?.about ?? null}
            panelKey={panel?.key ?? null}
            railOpen={railOpen}
            onToggleRail={() => setRailOpen((v) => !v)}
            asking={asking}
            onAsked={() => setAsking(null)}
            onOpenLink={onLink}
            thread={thread}
            // Replace, not push: back from the new conversation goes where they were before
            // pressing New chat, not to an empty "new" that no longer exists.
            onThreadStarted={(id) => go(`/app/t/${id}`, { replace: true })}
          />
          </ChatReads.Provider>
        )}
      </main>

      {/*
        THE PANEL'S ROOM OPENS AND CLOSES, IT DOES NOT SNAP (the owner's screen, 10-12, U7: when the panel closed after an
        answer, the conversation jumped sideways in one frame as it re-centred in the width given back). On a wide screen
        the room beside the conversation now widens and narrows over a fifth of a second, so the conversation glides to
        its place. Under lg the panel slides over the conversation as before and this room takes no space.
      */}
      {readsView && readsView.files.length > 0 && !wide && !readsOpenNarrow && !panel && readsShown ? (
        <div className="fixed inset-x-0 bottom-[96px] z-30 flex justify-center px-4">
          <div className="flex max-w-[520px] items-center gap-3 rounded-full border border-[var(--shell-line)] bg-[var(--shell-bg)] px-4 py-2 text-[13px] shadow-sm">
            <span>{readsView.finished
              ? `${readsView.files.length === 1 ? "Your file is" : `Your ${readsView.files.length} files are`} finished.`
              : `Reading ${readsView.files.length === 1 ? "your file" : `your ${readsView.files.length} files`}...`}</span>
            <button className="font-medium underline underline-offset-2" onClick={() => setReadsOpenNarrow(true)}>Open</button>
            <button aria-label="Hide" className="opacity-75 hover:opacity-100" onClick={() => { if (readsMark) setReadsHidden((h) => ({ ...h, [readsKey]: readsMark })); }}>×</button>
          </div>
        </div>
      ) : null}
      <div className={`shrink-0 lg:overflow-hidden lg:transition-[width] lg:duration-200 lg:ease-out ${panel?.kind === "workbook" ? "lg:w-[min(62vw,1100px)]" : panel || readsInPanel || workspaceShown ? "lg:w-[480px]" : "lg:w-0"}`}>
        <Panel
          content={panel}
          reads={readsInPanel}
          // THE BUTTONS FIRST AND ALWAYS IN VIEW (the owner 11-05): the questions, grouped by workflow, held at the top; then usage, now and alerts.
          now={workspaceShown ? <AskPart onOpenPanel={setPanel} deal={ws.data?.current} /> : undefined}
          rest={workspaceShown ? (
            <>
              {/* WHAT THIS CHAT MADE OR CHANGED FIRST, DOCUMENTS AT ITS TOP (L110, the owner 10-23: a document made in the chat was
                  below the fold and he did not know to scroll). */}
              <UsageMeter />
              <NowPart thread={thread === "new" ? "new" : chatThread} reads={readsView} work={(agents.data?.agents ?? []) as RunningWork[]} workAt={agents.dataUpdatedAt} current={ws.data?.current} onOpenDeal={(id) => void dealPanel.show(id)} />
              <ComingUpPart onOpenDeal={(id) => void dealPanel.show(id)} onAsk={(x) => { setSheetOpen(false); ask(x); }} onOpenPanel={setPanel} />
              <DonePart ws={ws.data} onOpenDeal={(id) => void dealPanel.show(id)} onOpenPanel={setPanel} onAnswered={refreshWorkspace} />
              <DonePart ws={ws.data} documentsOnly onOpenDeal={(id) => void dealPanel.show(id)} onOpenPanel={setPanel} onAnswered={refreshWorkspace} />
              <AddedToday />
              <WaitPart ws={ws.data} running={ownWork || readsRunning || turnHere} />
            </>
          ) : undefined}
          kept={workspaceShown ? <DonePart ws={ws.data} documentsOnly onOpenDeal={(id) => void dealPanel.show(id)} onOpenPanel={setPanel} onAnswered={refreshWorkspace} /> : undefined}
          pinned={wide && !panelOff}
          onClose={closePanel}
          onHide={() => setOff(true)}
          onLink={onLink}
        />
      </div>
    </div>
  );
}
