/**
 * WHAT TO CARRY INTO THE LEASE, AS THE OLD "Lease carry" ROWS KEPT IT (G3.5 R3, 10-17): read only. Writing a negotiation
 * history keeps the list on its page now (negotiationHistory.ts); before that, a "Lease carry: <deal>" task kept it as JSON
 * (`tasks.record` -> "carry"). Those rows are copied once into these typed tables (drizzle/pending/g3-5-carry-copy.ts) and
 * read through this store when a deal has no history page (carryList.ts carryOf). Nothing writes them any more but the copy.
 */
import { carryItems, carryRecords } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { dealTitleNow } from "../../../entities/follows";

/** Where an item to carry came from: the deal's records, its notes, or his sentence. */
export const CARRY_SOURCES = ["records", "notes", "said"] as const;

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const CARRY = defineEntity({
  name: "carry",
  label: "list to carry into the lease", plural: "lists to carry into the lease",
  owner: "realestate",
  table: carryRecords,
  // RC1, the owner 10-23: no copies. The deal's title as the deal holds it now, by its #id.
  follows: { dealTitle: dealTitleNow(carryRecords.dealId, carryRecords.businessId, carryRecords.dealTitle) },
  idColumn: carryRecords.id,
  tenantColumn: carryRecords.businessId,
  changeKind: "carry_facts",
  labelField: "dealTitle", identity: ["dealTitle"],
  version: carryRecords.version,
  facts: {
    taskId: fact.ref({ label: "list", column: carryRecords.taskId, to: "task", describe: "The old row's task #id." }),
    dealId: fact.ref({ label: "deal", column: carryRecords.dealId, to: "deal", describe: "The deal it is for, by #id." }),
    dealTitle: { ...fact.text({ label: "deal (title then)", column: carryRecords.dealTitle, maxLength: 512, describe: "The deal's title when the list was kept." }), copyOf: "deal.title" },
  },
  create: { required: ["taskId", "dealId", "dealTitle"] },
  update: { forbidden: { taskId: "a list stays on its task", dealId: "a list stays on its deal", dealTitle: "the deal's title when the list was kept" } },
});

export const CARRY_ITEM = defineEntity({
  name: "carryItem",
  label: "item to carry into the lease", plural: "items to carry into the lease",
  owner: "realestate",
  table: carryItems,
  idColumn: carryItems.id,
  tenantColumn: carryItems.businessId,
  changeKind: "carry_item",
  labelField: "item", identity: [],
  parent: { fact: "carryId", to: () => CARRY as unknown as EntityContract, read: "whole" },
  facts: {
    carryId: fact.ref({ label: "list", column: carryItems.carryId, to: "carry", describe: "The list it is on, by #id." }),
    item: fact.words({ label: "to carry", column: carryItems.item, maxLength: WHOLE, notFor: [], describe: "The thing to carry into the lease, in the words it was kept in." }),
    source: fact.enum({ label: "from", column: carryItems.source, vocabulary: CARRY_SOURCES, describe: "records, notes or said." }),
    notice: fact.boolean({ label: "a line about the list", column: carryItems.notice, describe: "true when it is a line about the list, not an item to carry." }),
    removedAt: fact.datetime({ label: "taken off", column: carryItems.removedAt, describe: "When it was taken off (kept, never deleted)." }),
    position: fact.integer({ label: "place", column: carryItems.position, unit: "count", min: 0, describe: "Its place in the list, in order." }),
  },
  keptByDoors: Object.fromEntries(["position"].map((k) => [k, "kept in order by its own store, never passed"])),
  create: { required: ["carryId", "item", "source"], forbidden: { removedAt: "an item is taken off after it is kept" } },
  update: { forbidden: { carryId: "an item stays on its list", item: "another item is another item" } },
  search: { exclude: { removedAt: "when it was taken off; a list never shows it" } },
});
