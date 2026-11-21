/**
 * WHAT IS ALREADY HELD, READ ONCE, NEVER SOFTENED (the desk, 10-10; the sweep's first reader).
 *
 * Everything waiting for his yes lives in the tasks list. That list fails loudly by itself; each tool that looked
 * in it softened the failure by hand, about thirty times over, so a read that failed came back as "nothing is
 * held". On that answer a second message was held beside one already waiting (two yeses, two texts to one
 * tenant), and a message that should have been withdrawn stayed waiting. This is the one look-up in place of the
 * hand-written copies: it throws when the list cannot be read, and the caller holds nothing new and says so.
 *
 * The list everyone else reads (getTasksByBusiness) is unchanged; a tool moves here when it writes or sends on
 * the answer. Shared by the trade's tools; it names none of them.
 */
import { getTasksByBusiness } from "../../db";
import { byTask, heldRowsOf } from "./heldSendStore";

export type HeldTask = { id: number; title: string; status: string; description: string | null };

/** Every task of the business, as stored. A read that fails is thrown. */
export async function heldTasks(businessId: number): Promise<HeldTask[]> {
  return (await getTasksByBusiness(businessId)) as unknown as HeldTask[];
}

/**
 * The earlier message still held and not sent, which a new one replaces and never joins: found by its id (kept
 * on the record it is for) or by its exact title. Undefined when none is waiting. A read that fails is thrown.
 */
export async function earlierHeld(businessId: number, by: { id: number } | { title: string }): Promise<HeldTask | undefined> {
  const rows = await heldTasks(businessId);
  const held = byTask(await heldRowsOf(businessId, { status: ["held"] }));
  return rows.find((x) => ("id" in by ? x.id === by.id : x.title === by.title) && x.status !== "done" && (held.get(x.id)?.length ?? 0) > 0);
}

/** Said in place of a new hold when what is already waiting could not be read. */
export const heldNotRead = (toWhom: string): string =>
  `Whether a message to ${toWhom} is already waiting for your yes could not be read just now, so no new one was held. Nothing was sent.`;

/** The same failure, for our log. */
export const logHeldNotRead = (where: string, businessId: number, e: unknown): void =>
  console.error(`[${where}] biz=${businessId}: what is already held could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
