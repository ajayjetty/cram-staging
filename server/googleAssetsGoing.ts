/**
 * WHICH OF A PLAN'S LINES GO ON GOOGLE, SAID BEFORE HIS YES (the desk, 10-13, under the owner's rule 1: nothing
 * changed unseen). A responsive search ad takes at most 15 headlines and 4 descriptions; a plan can hold more. The
 * launch sends the first that fit the count and the plan says which go and which do not, from this one function,
 * so the screen and the launch cannot disagree. Pure: imported by the web client as well.
 */
import { CREATIVE_LIMITS } from "./adPlatformSpecs";

type CopyLines = { platform?: string | null; headline?: string | null; primaryText?: string | null; description?: string | null };

/** One of each, compared as Google compares them (case and spacing do not make two different). */
export const distinctAsGoogle = (xs: string[]): string[] => {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = x.trim().toLowerCase().replace(/\s+/g, " "); if (seen.has(k)) return false; seen.add(k); return true; }); // parse-only: whitespace tidy
};

export type GoogleAssets = {
  headlines: { go: string[]; left: string[]; most: number };
  descriptions: { go: string[]; left: string[]; most: number };
};

/** The plan's Google lines, in order: the creatives for Google, or every creative when none says Google. */
export function googleAssetsGoing(creatives: unknown): GoogleAssets {
  const all = (Array.isArray(creatives) ? creatives : []) as CopyLines[];
  const forGoogle = all.filter((c) => String(c?.platform ?? "").startsWith("google"));
  const pool = forGoogle.length ? forGoogle : all;
  const heads = distinctAsGoogle(pool.map((c) => String(c?.headline ?? "")).filter((t) => t.trim()));
  const bodies = distinctAsGoogle(pool.flatMap((c) => [String(c?.primaryText ?? ""), String(c?.description ?? "")]).filter((t) => t.trim()));
  const mostH = CREATIVE_LIMITS.google.headline.maxCount, mostD = CREATIVE_LIMITS.google.description.maxCount;
  return {
    headlines: { go: heads.slice(0, mostH), left: heads.slice(mostH), most: mostH },
    descriptions: { go: bodies.slice(0, mostD), left: bodies.slice(mostD), most: mostD },
  };
}
