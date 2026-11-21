/**
 * THE CLIENT SEARCH'S DOOR, AND THE DOORS OF WHAT A SEARCH IS WORKED WITH (client searches rebuilt on the descriptions, 10-18):
 * the general tools' kinds with their own ops and views. query_records lists and filters each by its contract's typed search
 * form and runs its views; query_records counts them; change_record makes and changes them by their ops. Nothing here
 * routes to a hand-built tool.
 */
import type { DoorOverlay } from "../../../records/doors";
import { SEARCH } from "./search";
import { SEARCH_OPS } from "./searchOps";
import { SEARCH_VIEWS } from "./searchViews";

export const SEARCH_DOOR: DoorOverlay = {
  entities: [SEARCH.name],
  plural: "client searches",
  synonyms: ["requirement", "brief", "what the client needs", "client"],
  display: ["label"],
  withhold: { update: "a search's needs are worked out from what he said: op add puts a say on it, never a figure set field by field" },
  ops: SEARCH_OPS,
  views: SEARCH_VIEWS,
  // A search set down is left out of a list until asked for (includeClosed, or a status filter), as the old book did.
  hiddenUnlessAsked: { hide: [{ fact: "status", in: ["archived"] }], unless: ["status"], said: "archived" },
};
