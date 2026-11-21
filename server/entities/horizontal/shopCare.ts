/**
 * A VEHICLE'S SERVICES AND INSPECTIONS: THREE CONTRACTS (step "every table has a definition", 10-19). Horizontal: a shop
 * that services cars keeps what it did and what it found, beside the vehicle (VEHICLE).
 *
 *  - VEHICLE_SERVICE (vehicleServices): one service on a vehicle: what it was, whether it was done, declined or recommended,
 *    the odometer, the price in whole dollars and the day it was done.
 *  - INSPECTION (inspections): an inspection of a vehicle for its owner: where it stands (draft, sent, viewed, approved), the
 *    odometer and the summary written for the customer. Its share link's token is bookkeeping, never a fact.
 *  - INSPECTION_ITEM (inspectionItems): one thing looked at: the area, its condition (good, attention, urgent), the tech's
 *    note, the explanation for the customer, the repair's price in whole dollars, a photo, and the customer's decision.
 *    Its business is its own column since migration 0044 (it was found through its inspection only).
 *
 * DESCRIBED, NOT YET THE DOOR (this step): the descriptions exist and load at start (registry.ts DESCRIBED_ENTITIES); every
 * read and write still goes through db.ts and routers/auto.ts until step 4 moves them onto it.
 */
import { inspectionItems, inspections, vehicleServices } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const SERVICE_STATUSES = ["completed", "declined", "recommended"] as const;

export const VEHICLE_SERVICE = defineEntity({
  name: "vehicle_service",
  label: "service",
  owner: "horizontal",
  table: vehicleServices,
  idColumn: vehicleServices.id,
  tenantColumn: vehicleServices.businessId,
  changeKind: "vehicle_service_facts",
  labelField: "service", identity: ["service"],
  facts: {
    vehicleId: fact.ref({ label: "vehicle", column: vehicleServices.vehicleId, to: "vehicle", describe: "The vehicle, by #id." }),
    service: fact.text({ label: "service", column: vehicleServices.service, maxLength: 160, describe: "What was done, e.g. Front brake pads." }),
    status: fact.enum({ label: "where it stands", column: vehicleServices.status, vocabulary: SERVICE_STATUSES, describe: "completed, declined or recommended." }),
    mileage: { ...fact.integer({ label: "odometer", column: vehicleServices.mileage, unit: "count", min: 0, describe: "The odometer at the service, in miles." }), ownOf: "its own record's fact (service: The odometer at the service, in miles)" },
    price: fact.integer({ label: "price", column: vehicleServices.price, unit: "usd", min: 0, describe: "What it cost, in whole dollars." }),
    performedAt: fact.datetime({ label: "done on", column: vehicleServices.performedAt, describe: "When it was done, ISO with its offset." }),
  },
  create: { required: ["vehicleId", "service"] },
  update: {},
  display: { card: ["price", "service", "status", "performedAt"] },
});

export const INSPECTION_STATUSES = ["draft", "sent", "viewed", "approved"] as const;

export const INSPECTION = defineEntity({
  name: "inspection",
  label: "inspection",
  owner: "horizontal",
  table: inspections,
  idColumn: inspections.id,
  tenantColumn: inspections.businessId,
  changeKind: "inspection_facts",
  labelField: "summary", identity: [],
  facts: {
    vehicleId: fact.ref({ label: "vehicle", column: inspections.vehicleId, to: "vehicle", describe: "The vehicle inspected, by #id." }),
    customerId: fact.ref({ label: "customer", column: inspections.customerId, to: "contact", describe: "Its owner, by #id." }),
    status: fact.enum({ label: "where it stands", column: inspections.status, vocabulary: INSPECTION_STATUSES, describe: "draft, sent, viewed or approved." }),
    mileage: { ...fact.integer({ label: "odometer", column: inspections.mileage, unit: "count", min: 0, describe: "The odometer at the inspection, in miles." }), ownOf: "its own record's fact (inspection: The odometer at the inspection, in miles)" },
    summary: fact.words({ label: "summary", column: inspections.summary, maxLength: WHOLE, notFor: ["mileage"], describe: "The overall summary written for the customer." }),
  },
  // The share link's token (the desk 10-30): a credential, never a fact.
  secret: [inspections.shareToken],
  create: { required: ["vehicleId"] },
  update: {},
  display: { card: ["status", "mileage", "summary"] },
});

export const ITEM_CONDITIONS = ["good", "attention", "urgent"] as const;
export const ITEM_DECISIONS = ["approved", "declined"] as const;

export const INSPECTION_ITEM = defineEntity({
  name: "inspection_item",
  label: "inspection item",
  owner: "horizontal",
  table: inspectionItems,
  idColumn: inspectionItems.id,
  tenantColumn: inspectionItems.businessId,
  changeKind: "inspection_item_facts",
  labelField: "area", identity: ["area"],
  parent: { fact: "inspectionId", to: () => INSPECTION as unknown as EntityContract, read: "whole" },
  facts: {
    inspectionId: fact.ref({ label: "inspection", column: inspectionItems.inspectionId, to: "inspection", describe: "The inspection it is on, by #id." }),
    area: fact.text({ label: "area", column: inspectionItems.area, maxLength: 120, describe: "What was looked at, e.g. Front brakes." }),
    condition: fact.enum({ label: "condition", column: inspectionItems.condition, vocabulary: ITEM_CONDITIONS, describe: "good, attention or urgent." }),
    techNote: fact.words({ label: "tech's note", column: inspectionItems.techNote, maxLength: WHOLE, notFor: ["price"], describe: "What the tech saw, as written." }),
    explanation: fact.words({ label: "for the customer", column: inspectionItems.explanation, maxLength: WHOLE, notFor: ["price"], describe: "The plain explanation for the customer." }),
    price: fact.integer({ label: "repair price", column: inspectionItems.price, unit: "usd", min: 0, describe: "The repair recommended, in whole dollars." }),
    photoUrl: fact.text({ label: "photo", column: inspectionItems.photoUrl, maxLength: WHOLE, describe: "Where its photo is kept." }),
    decision: fact.enum({ label: "customer's decision", column: inspectionItems.decision, vocabulary: ITEM_DECISIONS, describe: "approved or declined; none while waiting." }),
    sortOrder: fact.integer({ label: "place", column: inspectionItems.sortOrder, unit: "count", min: 0, describe: "Its place in the list." }),
  },
  create: { required: ["inspectionId", "area"] },
  update: {},
  display: { hide: { sortOrder: "its place in the list is the list's order" }, card: ["price", "area", "condition", "decision"] },
});
