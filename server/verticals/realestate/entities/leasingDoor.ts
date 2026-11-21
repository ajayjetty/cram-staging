/**
 * THE VACANCY'S, THE PROSPECT'S AND THE SHOWING'S DOORS (the leasing tools rebuilt on the descriptions, 10-18): a vacancy
 * put up with nobody on it, someone who enquired added, moved along, shown the space and written to, each by its own op
 * (leasingOps.ts) through the vacancy's stores; who is on each vacancy, who is hot, quiet or due, and the web enquiries are
 * the vacancy's views (leasingViews.ts). Nothing here routes to a hand-built tool.
 */
import type { DoorOverlay } from "../../../records/doors";
import { LEASING, LEASING_PROSPECT, LEASING_SHOWING } from "./leasing";
import { LEASING_OPS, PROSPECT_OPS } from "./leasingOps";
import { LEASING_VIEWS } from "./leasingViews";

export const LEASING_DOORS: DoorOverlay[] = [
  {
    entities: [LEASING.name],
    synonyms: ["vacant suite", "space for lease", "leasing", "who is on the suite"],
    withhold: { update: "a vacancy's building and suite are kept as it was opened; another suite is another vacancy (op open)" },
    ops: LEASING_OPS,
    views: LEASING_VIEWS,
  },
  {
    entities: [LEASING_PROSPECT.name],
    synonyms: ["enquiry", "someone who asked about the suite", "applicant"],
    display: ["name", "company"],
    ops: PROSPECT_OPS,
  },
  {
    entities: [LEASING_SHOWING.name], madeBy: { by: "parent", parent: "leasingProspect", op: "book" },
    synonyms: ["tour of the suite"],
    withhold: { update: "a showing is booked by op book on its prospect, and its outcome is op update on its prospect (showing, feedback), which keeps its calendar entry and its held confirmation in step" },
  },
];
