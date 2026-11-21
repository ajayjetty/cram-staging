/**
 * A SAVED AUDIENCE, ONE CONTRACT (entity contracts, G3.14c, 10-18). Horizontal: every business writes to groups of its
 * contacts.
 *
 * A group of his contacts he saved by its rules: its name and its rules, each rule a typed fact in its own column (step 6,
 * 10-19; they were one JSON object): the groups, his tags, the visits, within or not for some days, lapsed, never visited,
 * an explicit set of contacts by #id (segments.ts SegmentCriteria is the same rules, assembled by audiences.ts). Resolved to
 * the people it holds at the moment a campaign goes. A campaign keeps the audience it was written for by #id.
 *
 * Every write goes through SEGMENT_STORE, by way of server/audiences.ts (the one door: saved on the Segments screen, by the
 * crew's suggestions and by a campaign written for a group). Nothing is deleted (rule 5): an audience he takes away is
 * marked removed (removedAt) and leaves every list and every read, as a deleted one did.
 */
import { customerSegments } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";
import { z } from "zod";

export const SEGMENT = defineEntity({
  name: "segment",
  label: "audience",
  owner: "horizontal",
  table: customerSegments,
  idColumn: customerSegments.id,
  tenantColumn: customerSegments.businessId,
  changeKind: "segment",
  labelField: "name", identity: ["name"],
  // OUR OWN KEYS AND IDS, NEVER ON HIS SCREEN (L110, rule 9): Claude still reads them.
  display: { hide: { customerIds: "the contacts' own #ids; the contacts are said by name", madeFor: "what the crew made it for, a key, ours" } },
  // Kept on file and read by nothing (BUILD-1031 rule 1B): the old JSON rules (column "criteria"), copied to the typed rules (step 6, migration 0058).
  unread: [customerSegments.oldCriteria],
  facts: {
    name: fact.text({ label: "name", column: customerSegments.name, maxLength: 120, describe: "The audience's name on his lists, e.g. Lapsed regulars." }),
    personas: fact.list({ label: "groups", column: customerSegments.personas, item: z.string().trim().min(1), describe: "Who is in it by group: any of new, regular, occasional, lapsed, lost." }),
    tags: fact.list({ label: "tags", column: customerSegments.tags, item: z.string().trim().min(1), describe: "Who is in it by his tags: carrying any of these, each as he wrote it." }),
    minVisits: fact.integer({ label: "at least visits", column: customerSegments.minVisits, unit: "count", min: 0, describe: "Who is in it by visits: at least this many." }),
    visitedWithinDays: fact.integer({ label: "visited within", column: customerSegments.visitedWithinDays, unit: "days", min: 1, describe: "Who is in it: visited within this many days." }),
    notVisitedForDays: fact.integer({ label: "not visited for", column: customerSegments.notVisitedForDays, unit: "days", min: 1, describe: "Who is in it: not visited for this many days, or never." }),
    lapsed: fact.boolean({ label: "lapsed", column: customerSegments.lapsed, describe: "True: past his lapse window with a visit on file." }),
    neverVisited: fact.boolean({ label: "never visited", column: customerSegments.neverVisited, describe: "True: no visit on file and no group he set by hand." }),
    customerIds: fact.list({ label: "contacts", column: customerSegments.customerIds, item: z.number().int().positive(), describe: "An explicit set of contacts, by #id." }),
    // What the crew made it for (audiences.ts saveAudience; routers.ts finds the same one again by it, never by its name).
    madeFor: fact.text({ label: "made for", column: customerSegments.madeFor, maxLength: 160, describe: "What the crew made it for: keyword:<regulars|lapsed|...> or tags:<his tags, sorted>; none: his own." }),
  },
  keptByDoors: { madeFor: "kept by the audience's own door (audiences.ts saveAudience), never passed" },
  create: { required: ["name"] },
  update: {},
  search: { exclude: {
    personas: "an audience is found by its name; its rules are read whole",
    tags: "an audience is found by its name; its rules are read whole",
    minVisits: "an audience is found by its name; its rules are read whole",
    visitedWithinDays: "an audience is found by its name; its rules are read whole",
    notVisitedForDays: "an audience is found by its name; its rules are read whole",
    lapsed: "an audience is found by its name; its rules are read whole",
    neverVisited: "an audience is found by its name; its rules are read whole",
    customerIds: "an audience is found by its name; its rules are read whole",
  } },
  removable: { column: customerSegments.removedAt, why: "an audience he takes away leaves every list and every read; nothing is deleted (rule 5)" },
});

export const SEGMENT_STORE = entityStore(SEGMENT);

/** The rules of an audience, by the contract's fact names (each a rule of segments.ts SegmentCriteria). */
export const SEGMENT_RULES = ["personas", "tags", "minVisits", "visitedWithinDays", "notVisitedForDays", "lapsed", "neverVisited", "customerIds"] as const;
