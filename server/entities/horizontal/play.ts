/**
 * A STEP OF HIS GAME PLAN, ONE CONTRACT (the horizontal record tools rebuilt, 10-18). Horizontal: every business has a plan.
 *
 * A play: what it is (its title and his words about it), the capability it uses, how pressing it is (urgent, high, medium,
 * low) and where it stands (suggested, active, done, dismissed). The plan it belongs to, who added it (ai, owner, engineer)
 * and its place in the list are facts its own doors keep (keptByDoors), set when it is made. Nothing is deleted (rule 5): a play he takes
 * off is marked dismissed, and every list leaves it out until asked.
 *
 * Every write goes through PLAY_STORE (entities/horizontal/playOps.ts is its door from chat): one transaction, one line on
 * the record of changes, undone like any change.
 */
import { strategyItems } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

export const PLAY_PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export const PLAY_STATUSES = ["suggested", "active", "done", "dismissed"] as const;
/** Who added a step (drizzle/schema.ts strategyItems.addedBy). */
export const PLAY_ADDED_BY = ["ai", "owner", "engineer"] as const;
const WHOLE = Number.MAX_SAFE_INTEGER;

export const PLAY = defineEntity({
  name: "play",
  label: "Game Plan step",
  owner: "horizontal",
  table: strategyItems,
  idColumn: strategyItems.id,
  tenantColumn: strategyItems.businessId,
  changeKind: "play_facts",
  labelField: "title", identity: ["title"],
  facts: {
    title: fact.text({ label: "step", column: strategyItems.title, maxLength: 255, describe: "The step in a few words, as he said it (\"Get 10 new Google reviews\")." }),
    description: fact.words({ label: "detail", column: strategyItems.description, maxLength: WHOLE, notFor: ["priority", "status"], describe: "More about it, in his words." }),
    tool: fact.text({ label: "capability", column: strategyItems.tool, maxLength: 48, describe: "The capability it uses, when one does (campaigns, reviews, reviewRequests, social, geo, microsite, ads, receptionist)." }),
    priority: fact.enum({ label: "priority", column: strategyItems.priority, vocabulary: PLAY_PRIORITIES, describe: "urgent, high, medium or low, as he said; none is medium." }),
    status: fact.enum({ label: "where it stands", column: strategyItems.status, vocabulary: PLAY_STATUSES, describe: "suggested, active, done or dismissed." }),
    // Set when it is made, by its own doors (playOps.ts addPlay, onboarding, coMarketing): Claude reads them and never sets one.
    strategyId: fact.ref({ label: "Game Plan", column: strategyItems.strategyId, to: "strategy", describe: "The Game Plan it is a step of, by #id." }),
    addedBy: fact.enum({ label: "added by", column: strategyItems.addedBy, vocabulary: PLAY_ADDED_BY, describe: "Who added it: ai (the crew), owner or engineer." }),
    sortOrder: fact.integer({ label: "place", column: strategyItems.sortOrder, unit: "count", describe: "Its place in the list, set when it is made (next after the last)." }),
  },
  keptByDoors: Object.fromEntries(["strategyId", "addedBy", "sortOrder"].map((k) => [k, "set when it is made by its own doors (playOps.ts, onboarding, coMarketing), never passed"])),
  display: { hide: { strategyId: "the Game Plan's own #id, ours", sortOrder: "its place is the list's order" } },
  create: { required: ["title"], forbidden: { status: "a new step is suggested; it is done, dismissed or reopened by its own ops" } },
  update: { forbidden: { status: "done, dismissed and reopened are its own ops" } },
});

export const PLAY_STORE = entityStore(PLAY);
