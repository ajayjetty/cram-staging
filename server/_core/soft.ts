/**
 * Fail-soft query wrapper for read-only aggregations.
 *
 * WHY: several screens fan out 6-15 independent reads under a single Promise.all -
 * which rejects the WHOLE batch if any one read fails. Against the Supabase session
 * pooler (client budget 15, our pool capped at 5, ~450ms RTT per query) a page load is
 * several round-trip waves, so an occasional dropped connection is normal. Under
 * Promise.all that one hiccup blanked every other section: the Opportunities home page
 * rendered "no opportunities" and the orchestrator lost its whole analytics context
 * because a single table stuttered.
 *
 * Use `soft()` on each read in a display/context aggregation so a failure degrades ONE
 * section to its empty value instead of the entire screen. Database reads only: no model
 * call is ever wrapped here, so nothing stands in for Claude. Keeps Promise.all's tuple types
 * (unlike allSettled) so call sites stay readable.
 *
 * ⚠️ Read-only paths ONLY. Never wrap a write, or a read whose absence would let the
 * caller act on wrong data (e.g. resolving recipients before a send), there, failing
 * loudly is correct.
 */
export function soft<T>(p: Promise<T>, empty: T, label: string): Promise<T> {
  return p.catch((e: unknown) => {
    console.error(`[soft:${label}]`, (e as Error)?.message ?? e);
    return empty;
  });
}
