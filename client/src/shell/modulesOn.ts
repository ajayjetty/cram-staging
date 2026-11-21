/**
 * Which modules are switched on, asked of the server once (GET /api/modules). Null until the answer is in, or when it
 * could not be read: nothing is hidden on a guess.
 */
import { useEffect, useState } from "react";

let known: string[] | null = null;
let asking: Promise<string[] | null> | null = null;

export function useModulesOn(): string[] | null {
  const [on, setOn] = useState<string[] | null>(known);
  useEffect(() => {
    if (known) return;
    asking ??= fetch("/api/modules").then((r) => (r.ok ? r.json() : null)).then((j) => (Array.isArray(j?.on) ? (j.on as string[]) : null)).catch(() => null);
    let live = true;
    void asking.then((v) => { known = v; if (!v) asking = null; if (live) setOn(v); });
    return () => { live = false; };
  }, []);
  return on;
}
