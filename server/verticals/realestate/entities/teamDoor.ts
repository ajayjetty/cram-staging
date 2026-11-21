/**
 * THE TEAM MEMBER'S DOOR FOR A BROKERAGE (the team tool rebuilt on the descriptions, 10-18): the horizontal team member's
 * kind (records/team.ts, every business's) with this trade's entry over it: the work its people hold (deals, client
 * searches, tasks) given and handed over, a person taken off only when they hold none, and the read of who has what
 * (teamOps.ts). A new person is put on by the horizontal op itself.
 */
import type { DoorOverlay } from "../../../records/doors";
import { TEAM_MEMBER } from "../../../entities/horizontal/teamMember";
import { TEAM_OPS, TEAM_VIEWS } from "./teamOps";

export const TEAM_DOOR: DoorOverlay = {
  entities: [TEAM_MEMBER.name],
  synonyms: ["team", "who has the deal", "hand-off", "staff"],
  display: ["name"],
  ops: TEAM_OPS,
  views: TEAM_VIEWS,
};
