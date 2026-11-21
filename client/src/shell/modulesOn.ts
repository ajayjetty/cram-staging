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

/** The older standalone screens that belong to a module, by the start of their address. */
const SCREENS: Array<[string, string]> = [
  ["/receptionist", "phone-answering"],
  ["/web-assistant", "inbox"], ["/agent-inbox", "inbox"], ["/app/chats", "inbox"],
  ["/reputation", "front-of-house"], ["/marketer", "front-of-house"], ["/geo-seo", "front-of-house"], ["/microsites", "front-of-house"],
  ["/paid-ads", "front-of-house"], ["/co-marketing", "front-of-house"], ["/offers", "front-of-house"], ["/loyalty", "front-of-house"],
  ["/design-studio", "front-of-house"], ["/design", "front-of-house"], ["/review-requests", "front-of-house"],
  ["/social-media", "front-of-house"], ["/social-calendar", "front-of-house"], ["/audit", "front-of-house"],
  ["/cockpit", "front-of-house"], ["/opportunities", "front-of-house"],
];

/** The module a screen's address belongs to, or null for a core screen. Pure. */
export function moduleOfScreen(path: string): string | null {
  const p = (path || "").toLowerCase();
  for (const [prefix, name] of SCREENS) if (p === prefix || p.startsWith(`${prefix}/`)) return name;
  return null;
}

/** Whether a screen may be shown: a core screen always; a module's screen only while its module is on. Unknown yet: shown. Pure. */
export function screenAllowed(path: string, on: string[] | null): boolean {
  const owner = moduleOfScreen(path);
  return owner == null || on == null || on.includes(owner); // parse-only: a module's name in the server's own list
}
