// useState that survives a route change.
//
// The dashboard keeps two things in component state that the owner reasonably expects to
// still be there when they come back to the tab: an approval they haven't answered yet,
// and the record of which one-shot buttons they already pressed. Losing either is not a
// cosmetic glitch, a dropped approval leaves a step claiming a pop-up exists when it
// doesn't, and a reset button invites asking twice for work already done.
//
// sessionStorage rather than localStorage: this is per-tab working state, not a
// preference. A new tab, or tomorrow, should start clean.

import { useCallback, useEffect, useRef, useState } from "react";

export function useSessionState<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  // Read once, lazily, reading on every render would deserialize on each keystroke.
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      // Private mode, quota, or corrupt JSON, behave exactly like useState.
      return initial;
    }
  });

  // The latest value, so the setter can persist without being re-created each render.
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch { /* storage full or unavailable, in-memory state still works */ }
  }, [key, value]);

  const set = useCallback((next: T | ((prev: T) => T)) => {
    setValue((prev) => (typeof next === "function" ? (next as (p: T) => T)(prev) : next));
  }, []);

  return [value, set];
}
