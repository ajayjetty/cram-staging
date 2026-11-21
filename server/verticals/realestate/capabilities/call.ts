/**
 * THE BROKERAGE'S RULES AROUND EVERY CAPABILITY OF ITS OWN (kept from the trade's old single door, its execute and
 * askFirst, 10-18): each run is ONE CALL WITH ITS OWN MARKS (lastList.ts inCall), the deal it was given by its typed id is
 * this turn's work whatever the run does there, the answer to a run that wrote on a deal says which deal (whichDealWritten.ts),
 * every day it reads is in the business's own zone, and a zone that could not be read is said to Claude under the answer
 * (zone.ts). A call sent again is answered once at the shared door (entities/store.ts answerOnce), not here.
 */
import type { CapabilityCtx } from "../../../capabilities/define";
import { inCall, workedOnDeal } from "../lastList";
import { readDealId } from "../dealChoice";
import { withWhichDeal } from "../whichDealWritten";
import { withZone, ZONE_NOT_READ_NOTE } from "../zone";

type Biz = { id: number; name: string };

/** A run of one of the trade's capabilities, inside its rules. `work` is handed the business with its zone. */
export async function brokerageRun(ctx: CapabilityCtx, input: Record<string, unknown>, work: (biz: Biz & { timezone: string }) => Promise<string | null>): Promise<string | null> {
  const biz0: Biz = { id: ctx.biz.id, name: ctx.biz.name };
  let zoneNotRead = false;
  const called = await inCall(biz0.id, async () => {
    const zoned = await withZone(biz0);
    zoneNotRead = zoned.zoneNotRead === true;
    workedOnDeal(biz0.id, readDealId(input.dealId));
    return work(zoned);
  });
  const answer = await withWhichDeal(biz0.id, called.out, called.wrote);
  return zoneNotRead && answer ? `${answer}\n\n${ZONE_NOT_READ_NOTE}` : answer;
}

/** What a slow capability would only have said (which deal, which form), asked in the turn with the same marks as its run. */
export async function brokerageAsk(ctx: CapabilityCtx, input: Record<string, unknown>, ask: (biz: Biz) => Promise<string | null>): Promise<string | null> {
  const biz: Biz = { id: ctx.biz.id, name: ctx.biz.name };
  const called = await inCall(biz.id, async () => {
    workedOnDeal(biz.id, readDealId(input.dealId));
    return ask(biz);
  });
  return withWhichDeal(biz.id, called.out, called.wrote);
}
