/**
 * A small in-memory limiter for the pages with no login (the vendor's job page, an owner's
 * page) and for wrong passwords. One server, so memory is enough; a key with nothing recent
 * is deleted, so the map cannot grow without bound.
 *
 * THE ADDRESS IS A WEAK KEY. It is read from headers a proxy sets, and where a proxy passes a
 * client's own header through it can be forged. So every page with no login also limits by
 * something a caller cannot choose: its own slug. The address limit slows an honest flood;
 * the slug limit is the one that holds.
 */
import type { Request } from "express";

/** The caller's address: the edge's own header first, then the forwarded list, then the socket. */
export function addressOf(req: Pick<Request, "headers" | "ip">): string {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v ?? "").split(",")[0].trim();
  return one(req.headers["x-real-ip"]) || one(req.headers["x-forwarded-for"]) || req.ip || "unknown";
}

export type Limiter = {
  /** True when this key may act now; the act is counted when it may. */
  allow: (key: string, now?: number) => boolean;
  /** True when this key has used its allowance. Counts nothing. */
  spent: (key: string, now?: number) => boolean;
  reset: () => void; size: () => number;
};

export function makeLimiter(max: number, windowMs: number, maxKeys = 5_000): Limiter {
  const hits = new Map<string, number[]>();
  const prune = (now: number) => { hits.forEach((at, k) => { if (!at.some((t) => now - t < windowMs)) hits.delete(k); }); };
  return {
    allow(key: string, now = Date.now()): boolean {
      if (hits.size >= maxKeys) prune(now);
      // Still full after pruning: a flood of new keys. Refuse new ones rather than grow.
      if (hits.size >= maxKeys && !hits.has(key)) return false;
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= max) { hits.set(key, recent); return false; }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
    spent: (key: string, now = Date.now()): boolean => (hits.get(key) ?? []).filter((t) => now - t < windowMs).length >= max,
    reset: () => hits.clear(),
    size: () => hits.size,
  };
}
