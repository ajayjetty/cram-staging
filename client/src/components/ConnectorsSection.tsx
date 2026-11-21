import { useEffect, useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Loader2, Plug, CheckCircle2, Clock, AlertTriangle, RefreshCw } from "lucide-react";

/** Survives a reload mid-connect; the provider gives us no return trip of its own. */
const AWAITING_KEY = "cram:connect:awaiting";

/** Connect social channels via OAuth (login once, no API keys). Pinned at the top
 *  of the Social Media tab. Auto-publish goes live per platform once its app review
 *  clears; until then a connected channel still powers the "generate → ready" flow. */
export function ConnectorsSection() {
  const utils = trpc.useUtils();
  const list = trpc.connectors.list.useQuery();
  // Setup problems that are otherwise invisible, see the banner below.
  const setupIssues = trpc.connectors.setupIssues.useQuery();
  const [connecting, setConnecting] = useState<string | null>(null);
  // A connect tab is open somewhere; reconcile as soon as this tab is looked at again.
  // Seeded from sessionStorage so a reload mid-flow doesn't lose the pending connect.
  const [awaitingReturn, setAwaitingReturn] = useState(() => {
    try { return sessionStorage.getItem(AWAITING_KEY) === "1"; } catch { return false; }
  });
  // Set only when the browser blocked the connect window, so we can offer a plain link.
  const [pendingAuthUrl, setPendingAuthUrl] = useState<string | null>(null);
  const disconnect = trpc.connectors.disconnect.useMutation({
    onSuccess: (r) => {
      utils.connectors.list.invalidate();
      utils.connectors.setupIssues.invalidate();
      // The provider-side removal is the part that can fail, and it's the part that
      // stops the account costing money, so never report it as a clean success.
      if (r.warning) toast.warning("Disconnected here only", { description: r.warning });
      else toast.success("Disconnected");
    },
    onError: (e) => toast.error(e.message),
  });
  const setAuto = trpc.connectors.setAutoPublish.useMutation({
    onSuccess: () => utils.connectors.list.invalidate(),
    onError: (e) => toast.error(e.message),
  });
  // The managed connector mints its own authorization URL, we can't construct one.
  const startConnect = trpc.connectors.startConnect.useMutation();
  // After the owner returns, ask the PROVIDER what's connected rather than trusting the
  // return URL. A callback is attacker-reachable; an authenticated read isn't.
  const syncAccounts = trpc.connectors.syncAccounts.useMutation({
    onSuccess: (r) => {
      utils.connectors.list.invalidate();
      utils.connectors.setupIssues.invalidate();
      // Zero is the interesting case: the owner just completed a provider login and came
      // back to nothing. Silence there reads as the product being broken.
      if (r.connected > 0) toast.success(`Connected ${r.connected} account${r.connected === 1 ? "" : "s"}.`);
      else toast.warning("No new accounts linked", { description: "If you just connected one, it may have been added outside Cram, see the note above." });
    },
    onError: (e) => toast.error(e.message),
  });

  const onConnect = async (key: string, via: string) => {
    // Our own per-platform OAuth (Google) still uses the direct redirect.
    if (via !== "connector") { window.location.href = `/api/connectors/${key}/start`; return; }
    setConnecting(key);
    try {
      const { authUrl } = await startConnect.mutateAsync({ platform: key });
      // A NEW TAB, not a same-tab redirect.
      //
      // Zernio's /connect/{platform} takes no returnUrl/redirectUrl, after the platform
      // OAuth completes it drops the owner on ZERNIO's dashboard, not back here. With a
      // full redirect that's a dead end: they never return, the sync that reconciles
      // accounts never runs, and the row sits on "Connect" even though the account
      // linked fine. Keeping this tab alive means we can reconcile the moment they come
      // back to it. Opened from a click, so it isn't treated as an unsolicited popup.
      // ⚠️ NO "noopener" in the feature string. `window.open` returns null BY SPEC when
      // noopener is set, that's what it's for, the opener gets no handle back. Treating
      // that null as "popup blocked" sent this tab to the URL every single time: the new
      // tab opened AND this one navigated away to the same URL, which also destroyed the
      // awaiting-return state, so nothing ever reconciled. Sever the link afterwards
      // instead, which gets the same protection while keeping a usable return value.
      const tab = window.open(authUrl, "_blank");
      if (!tab) {
        // Genuinely blocked. Don't navigate away, that's the dead end we're avoiding.
        // Hand them the link instead, so this tab survives to do the reconcile.
        setPendingAuthUrl(authUrl);
        toast.error("Your browser blocked the connect window", {
          description: "Use the 'Open connect page' link below, then come back to this tab.",
        });
        return;
      }
      try { tab.opener = null; } catch { /* cross-origin once it navigates, fine */ }
      setAwaitingReturn(true);
      toast.info("Finish connecting in the new tab", {
        description: "Come back here when you're done, we'll pick it up automatically.",
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start the connection.");
    } finally {
      setConnecting(null);
    }
  };

  // Surface the OAuth round-trip result, then clean the URL.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const connected = q.get("connected");
    const err = q.get("connect_error");
    // The hosted flow returns here without telling us WHICH account landed, so we
    // reconcile against the provider on any return.
    const returned = connected != null || q.get("state") != null || q.get("code") != null;
    if (connected) toast.success(`Connected ${connected}`);
    if (returned) syncAccounts.mutate();
    if (err) toast.error(err.endsWith("not_configured") ? "That channel isn't set up yet, coming soon." : `Couldn't connect (${err})`);
    if (connected || err || returned) window.history.replaceState({}, "", window.location.pathname);
    // Reloaded mid-connect: the focus event we were waiting for already happened (or
    // never will), so reconcile now rather than leaving the row stuck on "Connect".
    if (!returned && awaitingReturn) { setAwaitingReturn(false); syncAccounts.mutate(); }
    // Runs once on mount, re-running on every mutation change would loop the sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Reconcile when the owner comes back to this tab after connecting.
   *
   * This is the substitute for the redirect Zernio doesn't offer: the connect tab ends
   * on their dashboard, so the only reliable signal that something MIGHT have changed is
   * this tab regaining focus. Gated on `awaitingReturn` so ordinary tab-switching
   * doesn't fire a sync on every alt-tab.
   */
  useEffect(() => {
    try {
      if (awaitingReturn) sessionStorage.setItem(AWAITING_KEY, "1");
      else sessionStorage.removeItem(AWAITING_KEY);
    } catch { /* private mode, the in-memory flag still works for this tab */ }
    if (!awaitingReturn) return;
    const onBack = () => {
      if (document.visibilityState !== "visible") return;
      setAwaitingReturn(false);
      syncAccounts.mutate();
    };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaitingReturn]);

  return (
    <section id="connectors" className="bg-card border border-border rounded-xl p-5">
      <div className="flex items-center gap-2 mb-1">
        <Plug className="w-4 h-4 text-primary" />
        <h3 className="font-semibold">Connectors</h3>
        {/* Manual escape hatch: the provider gives us no redirect back, so if the
            focus-based reconcile is missed the owner still has a way to finish. */}
        <Button
          variant="ghost" size="sm" className="ml-auto h-7 text-xs"
          onClick={() => syncAccounts.mutate()} disabled={syncAccounts.isPending}
        >
          {syncAccounts.isPending
            ? <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Checking…</>
            : <><RefreshCw className="w-3 h-3 mr-1" /> Refresh</>}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground mb-4">Connect a channel once (secure login, no API keys). Your crew can then auto-post to it.</p>

      {/*
        Accounts linked in the provider's own dashboard land in ITS default profile, not
        this business's, so they're filtered out here and the owner sees an empty list
        while their provider dashboard shows accounts. They also still count against the
        plan's allowance, so the next Connect fails on billing with no stated cause.
        Naming the situation is the whole fix, the accounts themselves stay hidden,
        because one provider account spans every tenant.
      */}
      {(setupIssues.data?.unlinkedAccounts ?? 0) > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500 mt-0.5" />
          <div>
            <p className="font-medium text-amber-600 dark:text-amber-400">
              {setupIssues.data!.unlinkedAccounts} account{setupIssues.data!.unlinkedAccounts === 1 ? "" : "s"} connected outside Cram
            </p>
            <p className="text-muted-foreground mt-0.5">
              They were linked in the provider's dashboard rather than here, so they aren't
              attached to your business and your crew can't post to them, but they still use
              up your plan's account slots. Disconnect them there, then use Connect below.
            </p>
          </div>
        </div>
      )}

      {/* The browser blocked the connect window. Navigating this tab there is exactly
          the dead end we're avoiding (the provider never sends anyone back), so offer
          the link and keep this tab alive to do the reconcile. */}
      {pendingAuthUrl && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0 text-muted-foreground" />
          <span className="flex-1">Your browser blocked the connect window.</span>
          <a
            href={pendingAuthUrl} target="_blank" rel="noopener noreferrer"
            onClick={() => { setPendingAuthUrl(null); setAwaitingReturn(true); }}
            className="font-medium text-primary underline underline-offset-2"
          >
            Open connect page
          </a>
        </div>
      )}

      {awaitingReturn && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-xs">
          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-primary" />
          <span className="flex-1">Waiting for you to finish connecting in the other tab, come back here when you're done.</span>
          <button onClick={() => { setAwaitingReturn(false); syncAccounts.mutate(); }} className="font-medium text-primary underline underline-offset-2">
            Done
          </button>
        </div>
      )}

      {list.isLoading ? (
        <div className="py-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(list.data ?? []).map((c) => {
            const connected = c.status === "connected";
            return (
              <div key={c.key} className="flex items-start gap-3 rounded-lg border border-border p-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white text-sm font-bold" style={{ backgroundColor: c.brandColor }}>
                  {c.label[0]}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium truncate">{c.label}</p>
                    {connected ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-green-400"><CheckCircle2 className="w-3 h-3" />Connected</span>
                    ) : c.configured ? null : (
                      <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Clock className="w-3 h-3" />Coming soon</span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    {connected ? (c.accountName ?? "Connected account") : c.note}
                  </p>

                  {connected ? (
                    <div className="flex items-center justify-between mt-2">
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Switch checked={c.autoPublish} onCheckedChange={(v) => setAuto.mutate({ platform: c.key, enabled: v })} />
                        {/* Say which mode this actually is. "Auto-post" next to a channel
                            that a human still publishes by hand is the kind of small lie
                            that makes owners stop trusting the whole product. */}
                        {c.liveAutoPublish ? "Auto-post" : "Auto-post (posts go out by hand for now)"}
                      </label>
                      <button className="text-xs text-muted-foreground hover:text-destructive" onClick={() => disconnect.mutate({ platform: c.key })} disabled={disconnect.isPending}>Disconnect</button>
                    </div>
                  ) : (
                    <Button
                      size="sm" variant="outline" className="mt-2 h-7 text-xs"
                      disabled={!c.configured || connecting === c.key}
                      onClick={() => onConnect(c.key, c.connectVia)}
                    >
                      {connecting === c.key ? (
                        <><Loader2 className="w-3 h-3 mr-1 animate-spin" />Opening…</>
                      ) : c.configured ? "Connect" : "Setup pending"}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
