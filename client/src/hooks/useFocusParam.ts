import { useEffect, useRef } from "react";
import { useSearch } from "wouter";

// Reads ?focus=<id> from the URL and scrolls the matching [data-focus-id="<id>"]
// element into view, flashing a highlight ring. Powers feed deep-links so
// "Review & approve" lands on the exact item, not just the tab.
//
// Uses wouter's reactive useSearch so it re-fires when the focus param changes even
// without a remount. Because a query can report isLoading:false before its rows exist,
// we POLL for the element. And because secondary data (recipient lists, images) can
// reflow the page a second or two after we land, which would bounce the row away -
// we RE-ASSERT the centering for a short window, bailing the instant the user scrolls.
export function useFocusParam(ready: boolean) {
  const search = useSearch();
  const focusId = new URLSearchParams(search).get("focus");
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || !focusId || handledRef.current === focusId) return;
    const sel = `[data-focus-id="${CSS.escape(focusId)}"]`;

    const timers: number[] = [];
    let raf = 0;
    let tries = 0;
    let userScrolled = false;

    // Only genuine user intent cancels the re-assert, NOT our own scrollIntoView
    // (which fires 'scroll' but never wheel/touch/keydown).
    const markUser = () => { userScrolled = true; };
    const userEvents: Array<[string, EventListener]> = [
      ["wheel", markUser], ["touchmove", markUser], ["keydown", markUser], ["pointerdown", markUser],
    ];

    const center = () => {
      const el = document.querySelector<HTMLElement>(sel);
      if (el) el.scrollIntoView({ behavior: "auto", block: "center" });
    };

    const tick = () => {
      const el = document.querySelector<HTMLElement>(sel);
      if (el) {
        handledRef.current = focusId;
        userEvents.forEach(([ev, fn]) => window.addEventListener(ev, fn, { passive: true }));
        // Snap now, flash, then hold the row centered through late reflows.
        el.scrollIntoView({ behavior: "auto", block: "center" });
        el.classList.remove("focus-flash");
        void el.offsetWidth; // restart the animation if the class lingered
        el.classList.add("focus-flash");
        timers.push(
          window.setTimeout(() => !userScrolled && center(), 150),
          window.setTimeout(() => !userScrolled && center(), 450),
          window.setTimeout(() => !userScrolled && center(), 1000),
          window.setTimeout(() => !userScrolled && center(), 1800),
          window.setTimeout(() => el.classList.remove("focus-flash"), 2800),
        );
        return;
      }
      if (tries++ < 150) raf = requestAnimationFrame(tick); // keep looking ~2.5s while rows load
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      userEvents.forEach(([ev, fn]) => window.removeEventListener(ev, fn));
    };
  }, [ready, focusId]);
}
