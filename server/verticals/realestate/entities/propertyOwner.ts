/**
 * WHO HAS OWNED A BUILDING: ONE CONTRACT (roles-1027, the owner's order 10-27: "setting a new building owner must ask first; on a yes,
 * keep the old owner as history, mark it ended, never overwrite or delete, then set the new one").
 *
 * One row of propertyOwners per owner of a building: the building and the owner by #id, when they were set (none for the owners on file
 * before migration 0181), and when another owner was set in their place (endedAt). properties.ownerContactId is the owner now; the
 * building's op owner (propertyOps.ts) writes both, in one call: the open row ended, the new one opened, the building's owner set.
 */
import { propertyOwners } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { entityStore } from "../../../entities/store";

export const PROPERTY_OWNER = defineEntity({
  name: "property_owner",
  label: "owner of a building", plural: "owners of buildings",
  owner: "realestate",
  table: propertyOwners,
  idColumn: propertyOwners.id,
  tenantColumn: propertyOwners.businessId,
  changeKind: "property_owner",
  labelField: "contactId", identity: [],
  facts: {
    propertyId: fact.ref({ label: "building", column: propertyOwners.propertyId, to: "property", describe: "The building, by #id." }),
    contactId: fact.ref({ label: "owner", column: propertyOwners.contactId, to: "contact", describe: "The owner, by contact #id." }),
    startedAt: fact.datetime({ label: "set as owner", column: propertyOwners.startedAt, describe: "When they were set as its owner; empty for an owner on file before this history was kept." }),
    endedAt: fact.datetime({ label: "owner until", column: propertyOwners.endedAt, describe: "When another owner was set in their place, on his yes; empty for the owner now." }),
  },
  create: { required: ["propertyId", "contactId"] },
  update: {
    forbidden: {
      propertyId: "an owner's row is of one building",
      contactId: "a building's next owner is a new row, set by the building's op owner; the earlier one is kept, ended",
    },
  },
  display: { card: ["contactId", "propertyId", "startedAt", "endedAt"] },
});

/** The owners' history's one write path (propertyOps.ts ownerOn, contactMoves.ts): checked, scoped, each change logged. */
export const PROPERTY_OWNER_STORE = entityStore(PROPERTY_OWNER);
