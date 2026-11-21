/**
 * A DOCUMENT HE HANDS A CLIENT, ITS DOOR FOR EVERY BUSINESS (G3.15: the document contract's kind, entities/horizontal/
 * document.ts), read only: a document is made, sent, replaced and withdrawn by the work that made it. A trade's own entry for
 * it takes this one's place (records/registry.ts kindsFor): a brokerage's marks one replaced by a newer one.
 */
import type { DoorOverlay } from "./doors";
import { DOCUMENT } from "../entities/horizontal/document";

export const documentDoor: DoorOverlay = {
  entities: [DOCUMENT.name],
  synonyms: ["letter", "survey", "flyer", "paperwork"],
  display: ["title", "kind"],
  withhold: { update: "a document is changed by the work that made it" },
};
