/**
 * Which package applies to a business.
 *
 * One lookup, keyed on the vertical a business already resolves to. A trade we have no
 * package for gets the generic one, which is the honest answer: no
 * vocabulary, and no assumptions borrowed from somebody else's industry.
 */
import { getBusinessById } from "../db";
import { verticalKey, type VerticalKey } from "../verticals";
import { allModules } from "../verticals/registry";
import { GENERIC_PACKAGE, type DomainPackage } from "./types";

export type { DomainPackage } from "./types";
export { GENERIC_PACKAGE } from "./types";

/**
 * Packages come from the vertical registry, so adding a trade touches nothing here.
 * A trade with no module has no package and gets the generic one, which is the honest
 * answer: no vocabulary, no borrowed assumptions.
 */
function packages(): Partial<Record<VerticalKey, DomainPackage>> {
  return Object.fromEntries(allModules().map(m => [m.id, m.package]));
}

export function packageFor(key: VerticalKey | null | undefined): DomainPackage {
  return (key && packages()[key]) || GENERIC_PACKAGE;
}

// A business's trade changes roughly never and this is read on every question, so it is
// cached briefly: not a database round trip per keystroke, but not a deploy to change
// either.
const TTL_MS = 5 * 60_000;
const cache = new Map<number, { key: VerticalKey; at: number }>();

export async function packageForBusiness(businessId: number): Promise<DomainPackage> {
  const hit = cache.get(businessId);
  if (hit && Date.now() - hit.at < TTL_MS) return packageFor(hit.key);
  try {
    const biz = await getBusinessById(businessId);
    if (!biz) return GENERIC_PACKAGE;
    const key = verticalKey(biz as never);
    cache.set(businessId, { key, at: Date.now() });
    return packageFor(key);
  } catch {
    // A failed lookup runs generic rather than failing the question.
    return GENERIC_PACKAGE;
  }
}
