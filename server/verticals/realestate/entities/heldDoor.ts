/**
 * WHAT IS HELD FOR HIS YES, AS A VIEW OF THE HELD MESSAGES (the record part of the old approve_send, 10-18; the held message
 * contract is horizontal, entities/horizontal/heldSend.ts, and this trade's entry stands over it). query_records kind heldSend
 * lists the held rows by their facts; view waiting says each record with a message still waiting for his yes, by the record's
 * #id (the one his yes names), each thing said once (Bug 191); with none, the steps held elsewhere for his yes are named,
 * never "nothing is held" while one waits; a read that fails is said. Sending is not done here: a held message goes only on
 * his yes. Read only: a held message leaves "held" only by a yes, a newer round or a withdrawal (the contract's rule).
 */
import type { DoorOverlay } from "../../../records/doors";
import type { ViewSpec } from "../../../records/types";
import { HELD_SEND } from "../../../entities/horizontal/heldSend";
import { HELD_NOT_READ, heldLine, heldRecords, nothingHeld } from "../heldRecords";
import { logHeldNotRead } from "../heldLookup";
import { workedOnDeal } from "../lastList";

const HELD_VIEWS: Record<string, ViewSpec> = {
  waiting: {
    one: false,
    describe: "every record with a message still waiting for his yes, by the record's #id (what his yes names), and what each would send; with none, the steps held elsewhere for his yes",
    example: { say: "what's waiting for my yes?" },
    run: async (biz) => {
      let records: Awaited<ReturnType<typeof heldRecords>>;
      try { records = await heldRecords(biz, true); }
      catch (e) { logHeldNotRead("held messages view", biz, e); return { text: HELD_NOT_READ }; }
      if (!records.length) return { text: await nothingHeld(biz) };
      // A message held for a deal's paper is this turn's work on that deal (lastList.ts), as the old send's read was.
      for (const r of records) for (const d of r.fire) if (d.attachedFor) workedOnDeal(biz, d.attachedFor.dealId);
      return { text: [`${records.length} ${records.length === 1 ? "record has a message" : "records have messages"} waiting for your yes. Nothing goes until you say so:`, ...records.map(heldLine)].join("\n") };
    },
  },
};

export const HELD_DOOR: DoorOverlay = {
  entities: [HELD_SEND.name], madeBy: { by: "tool", tool: "remind_late_rent" },
  plural: "held messages",
  synonyms: ["waiting for my yes", "drafts held", "what is waiting"],
  display: ["recipient"],
  ops: {},
  views: HELD_VIEWS,
  // Only what still waits is listed unless asked: sent, superseded and withdrawn ones with includeClosed or a status filter.
  hiddenUnlessAsked: { hide: [{ fact: "status", notIn: ["held"] }], unless: ["status"], said: "sent, replaced by a newer round, or withdrawn" },
};
