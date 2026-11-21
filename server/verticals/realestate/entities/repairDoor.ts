/**
 * THE REPAIR DESCRIPTIONS' DOORS (the repair tools rebuilt on the descriptions, 10-18): a repair, a repeat job and his
 * repair approval limit, each the general tools' kind with its own ops (repairOps.ts) and views (repairViews.ts) declared
 * on it. Nothing here routes to a hand-built tool.
 */
import type { DoorOverlay } from "../../../records/doors";
import { REPAIR, REPAIR_LIMIT } from "./repair";
import { REPEAT_JOB } from "./repeatJob";
import { REPAIR_LIMIT_OPS, REPAIR_OPS, REPEAT_JOB_OPS, repairOfTask } from "./repairOps";
import { REPAIR_VIEWS } from "./repairViews";

/**
 * THE REPAIR'S DOOR (G3.13: the repair contract's kind; rebuilt on the descriptions, 10-18): logged, recorded on, closed,
 * dispatched and given its vendor's page by its own ops (entities/repairOps.ts), each through the repair's store; his
 * repair list and its costs are its view (entities/repairViews.ts). A repeat job and his approval limit are doors of
 * their own.
 */
const REPAIR_DOOR: DoorOverlay = {
  entities: [REPAIR.name],
  plural: "repair requests",
  synonyms: ["work order", "maintenance", "fix", "the leak"],
  ops: REPAIR_OPS,
  views: REPAIR_VIEWS,
  notFound: repairOfTask,
};

/** A JOB THAT COMES ROUND ON A SCHEDULE: set up and ended by its ops; listed with whether it still comes round. */
const REPEAT_JOB_DOOR: DoorOverlay = {
  entities: [REPEAT_JOB.name],
  synonyms: ["recurring job", "scheduled maintenance", "every three months"],
  ops: REPEAT_JOB_OPS,
};

/** HIS REPAIR APPROVAL LIMIT, on his account's own row (targetId: his account's #id): set, or back to the standard. */
const REPAIR_LIMIT_DOOR: DoorOverlay = {
  entities: [REPAIR_LIMIT.name], madeBy: { by: "none", why: "the business's own row, made at sign-up" },
  synonyms: ["approval limit", "ask me before any repair over"],
  withhold: { update: "his limit is set by op set (or op standard), which keeps when and how it was set" },
  ops: REPAIR_LIMIT_OPS,
};

export const REPAIR_DOORS: DoorOverlay[] = [REPAIR_DOOR, REPEAT_JOB_DOOR, REPAIR_LIMIT_DOOR];
