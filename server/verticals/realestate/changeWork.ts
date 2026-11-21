
import { titleWithTown, updateDeal } from "./deals";

/**
 * THE TOWN CORRECTED ON A BUILDING: each deal on it whose name carries the old town follows
 * (Bug 307), and its closing's row with it. Every door that fixes a building calls this. Returns
 * "X is now Y" for each, for the reply. Never throws.
 */
export async function townFollows(businessId: number, onBuilding: Array<{ id: number; title: string }>, oldTown: string | null | undefined, newTown: string | null | undefined): Promise<string[]> {
  const out: string[] = [];
  for (const one of onBuilding) {
    const next = titleWithTown(one.title, oldTown, newTown);
    if (!next) continue;
    let after: Awaited<ReturnType<typeof updateDeal>> | null;
    try { after = await updateDeal(businessId, one.id, { title: next }); } catch (e) {
      console.error(`[changeWork] biz=${businessId} deal=${one.id}: its name could not follow the town: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      out.push(`**${one.title}** could not be renamed to **${next}** just now`);
      continue;
    }
    if (after?.title !== next) continue;
    const closingFailed = await import("./closingRules").then((m) => m.closingRenamed(businessId, one.id, next)).then(() => false, (e: unknown) => {
      console.error(`[changeWork] biz=${businessId} deal=${one.id}: its closing could not be renamed: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return true;
    });
    out.push(`**${one.title}** is now **${next}**${closingFailed ? " (its closing's name could not be brought in line just now)" : ""}`);
  }
  return out;
}
