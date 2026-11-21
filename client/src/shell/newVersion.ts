/**
 * AN OPEN TAB LEARNS THAT A NEW VERSION IS LIVE (Improvement 96).
 *
 * The app is one page that stays open all day. When a fix to a screen goes live, a tab opened
 * before it keeps running the old screen until somebody refreshes it by hand: on 10-02 the
 * owner's tab still drew a card the old way hours after its fix was live, and it read as "not
 * fixed". So the open page asks, every few minutes and whenever the tab comes back into view,
 * for the page as the server serves it NOW, and compares the script that page loads with the
 * one this tab is running. A built page names its script by its contents, so a different name
 * is a different version of the screens. (A deploy that changed only the server leaves the
 * name as it is, and nothing is said: this tab is already running the newest screens.)
 *
 * What happens then: a line says a newer version is ready, with a button; and the tab reloads
 * by itself only at a SAFE MOMENT (`safeToReload`): out of view, on the conversation or Today
 * (never on a screen with a form half filled in), with no message being answered or waiting
 * to go, nothing typed and not sent, nothing being saved or uploaded, and no dialog open.
 * Never in the middle of a message. Anywhere else the line and its button are all there is.
 *
 * Its own file with no React in the two pure functions, so they are checked without a browser.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { inflight } from "./inflight";

/** How often an open tab asks. */
export const CHECK_EVERY_MS = 5 * 60_000;
/** Not more often than this, however many times the tab comes back into view. */
export const CHECK_GAP_MS = 60_000;
/** While a newer version waits, how often the tab looks for a safe moment. */
export const SAFE_EVERY_MS = 20_000;

/** One attribute of one tag as written: `src="/assets/index-abc.js"` gives the path. Null when absent. Pure. */
function attribute(tag: string, name: string): string | null {
  const lower = tag.toLowerCase();
  let at = 0;
  while ((at = lower.indexOf(name, at)) >= 0) {
    const before = lower[at - 1];
    let i = at + name.length;
    at = i;
    if (before !== " " && before !== "\n" && before !== "\t" && before !== "\r") continue;
    while (lower[i] === " ") i++;
    if (lower[i] !== "=") continue;
    i++;
    while (lower[i] === " ") i++;
    const quote = tag[i];
    if (quote !== '"' && quote !== "'") continue;
    const end = tag.indexOf(quote, i + 1);
    return end < 0 ? null : tag.slice(i + 1, end);
  }
  return null;
}

/** The script a page runs: the `src` of its first module script. Null for a page with none. Pure. */
export function entryScriptOf(html: string): string | null {
  const lower = (html ?? "").toLowerCase();
  let at = 0;
  while ((at = lower.indexOf("<script", at)) >= 0) {
    const end = lower.indexOf(">", at);
    if (end < 0) return null;
    const tag = html.slice(at, end + 1);
    at = end + 1;
    if ((attribute(tag, "type") ?? "").toLowerCase() !== "module") continue;
    const src = attribute(tag, "src");
    if (src) return src;
  }
  return null;
}

/**
 * Is the page the server serves now a newer build than the one this tab runs? Only when both
 * are BUILT pages (a script under /assets/, named by its contents) and the names differ. The
 * development server's page names its source file, which never changes: nothing is said there.
 * A page that could not be read (offline, an error page) is not a newer version. Pure.
 */
export function isNewerVersion(running: string | null, served: string | null): boolean {
  // parse-only: URL syntax
  const built = (s: string | null): s is string => !!s && s.includes("/assets/");
  return built(running) && built(served) && running !== served;
}

/** Is this a moment a reload loses nothing? Every one of these must be clear. Pure. */
export function safeToReload(now: { inView: boolean; reading: boolean; busy: boolean; waiting: number; echo: boolean; typed: boolean; saving: number; dialog: boolean }): boolean {
  return !now.inView && now.reading && !now.busy && now.waiting === 0 && !now.echo && !now.typed && now.saving === 0 && !now.dialog;
}

/** The script this tab is running, read from its own page. */
const runningScript = (): string | null =>
  typeof document === "undefined" ? null : document.querySelector('script[type="module"][src]')?.getAttribute("src") ?? null;

/**
 * Whether a newer version is ready, and the reload. The tab reloads by itself at a safe moment;
 * `reload` is the button, for when he is looking and wants it now.
 */
export function useNewVersion(
  /** The screen in front is one that is only read or talked to (the conversation, Today): no form on it can be half filled in. */
  reading: boolean,
): { ready: boolean; reload: () => void } {
  const [ready, setReady] = useState(false);
  const client = useQueryClient();
  const lastAsked = useRef(0);
  const readingNow = useRef(reading);
  readingNow.current = reading;

  useEffect(() => {
    const running = runningScript();
    // A page that is not a built one (the development server) never has a newer version.
    if (!isNewerVersion(running, `${running ?? ""}-other`)) return;
    let stopped = false;
    const ask = async () => {
      if (stopped || Date.now() - lastAsked.current < CHECK_GAP_MS) return;
      lastAsked.current = Date.now();
      try {
        // The page itself, as served now: never a kept copy.
        const res = await fetch(window.location.pathname, { cache: "no-store", headers: { accept: "text/html" } });
        if (!res.ok) return;
        if (!stopped && isNewerVersion(running, entryScriptOf(await res.text()))) setReady(true);
      } catch { /* offline, or the server is restarting: asked again later */ }
    };
    const timer = window.setInterval(() => void ask(), CHECK_EVERY_MS);
    const seen = () => { if (!document.hidden) void ask(); };
    document.addEventListener("visibilitychange", seen);
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", seen); };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const tryNow = () => {
      const turn = inflight.get();
      const typed = Array.from(document.querySelectorAll("textarea, input[type='text'], input:not([type])"))
        .some((el) => ((el as HTMLInputElement | HTMLTextAreaElement).value ?? "").trim() !== "");
      const safe = safeToReload({
        inView: !document.hidden, reading: readingNow.current, busy: turn.busy, // Messages sent mid-reply are kept on the server (server/queuedTurns.ts): a reload loses none of them.
        waiting: 0, echo: !!turn.pending, typed,
        saving: client.isMutating(), dialog: !!document.querySelector('[role="dialog"], [role="alertdialog"]'),
      });
      if (safe) window.location.reload();
    };
    const timer = window.setInterval(tryNow, SAFE_EVERY_MS);
    document.addEventListener("visibilitychange", tryNow);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tryNow); };
  }, [ready, client]);

  return { ready, reload: () => window.location.reload() };
}
