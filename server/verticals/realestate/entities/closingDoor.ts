/**
 * THE CLOSING'S, WHAT MOVED BETWEEN THE PARTIES' AND A CLIENT'S FOLLOW-UP'S DOORS (rebuilt on the descriptions, 10-18): a closing started and moved by
 * its ops (closingOps.ts), an item between the parties added or come back by its ops (exchangeOps.ts), each through its own
 * stores with its task; their reads are their views (closingViews.ts). Nothing here routes to a hand-built tool.
 */
import type { DoorOverlay } from "../../../records/doors";
import { turnActedOnDeal } from "../lastList";
import { closingOfDealSaid } from "./closingOps";
import { CLOSING, CLOSING_STEP } from "./closing";
import { EXCHANGE, EXCHANGE_ITEM } from "./exchange";
import { CLOSING_OPS } from "./closingOps";
import { EXCHANGE_ITEM_OPS } from "./exchangeOps";
import { CLOSING_VIEWS, EXCHANGE_VIEWS } from "./closingViews";
import { FOLLOW_UP } from "./followUpRecord";
import { FOLLOW_UP_OPS } from "./followUpOps";

export const CLOSING_DOORS: DoorOverlay[] = [
  {
    entities: [CLOSING.name],
    synonyms: ["escrow", "from agreed terms to keys", "the steps to close"],
    display: ["dealTitle"],
    withhold: { update: "a closing is moved by op update (its steps, its end), which keeps its task and its steps in step" },
    ops: CLOSING_OPS,
    views: CLOSING_VIEWS,
    // A change to a closing is the turn's work on its deal (lastList.ts), as the old closing tool's writes were.
    worked: (businessId, row, how) => turnActedOnDeal(businessId, Number(row.fields.dealId), how === "changed"),
    // A deal's #id passed for its closing: no closing open is said plainly, and starting one offered (never kept as notes).
    notFound: closingOfDealSaid,
  },
  {
    entities: [CLOSING_STEP.name],
    synonyms: ["closing step"],
    // 2.10 A: made by its closing's op start (closingOps.ts:409 -> closingStore.ts:130).
    madeBy: { by: "parent", parent: "closing", op: "start" },
    withhold: { update: "a step is done, dated, noted or dropped by op update on its closing, which keeps the closing and its task in step" },
  },
  {
    entities: [EXCHANGE.name],
    synonyms: ["between the parties", "who owes what on the deal"],
    // 2.10 A: made with its first item, by exchangeItem's op add.
    madeBy: { by: "parent", parent: "exchangeItem", op: "add" },
    withhold: { update: "what moved is changed by its items' ops (add, came_back)" },
    views: EXCHANGE_VIEWS,
  },
  {
    entities: [EXCHANGE_ITEM.name],
    synonyms: ["sent", "owed", "came back", "discussed"],
    withhold: { update: "an item is added by op add and done by op came_back, which keep the deal's record and its task in step" },
    ops: EXCHANGE_ITEM_OPS,
  },
  {
    entities: [FOLLOW_UP.name],
    synonyms: ["after the close", "check in with a past client", "review ask", "referral ask"],
    withhold: { update: "a follow-up's timing is changed by op change, which keeps its place on his list and its days in step", remove: "a follow-up is ended by op stop, which ends its place on his list with it" },
    ops: FOLLOW_UP_OPS,
  },
];
