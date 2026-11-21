/**
 * A CUSTOMER'S VEHICLE, ONE CONTRACT (G3.15, 10-18). Horizontal: a shop that services cars keeps them with their owners.
 *
 * Its year, make, model, trim, VIN, plate and color; the owner (a contact, by #id); the last odometer reading and its day;
 * the last service and its reading; his notes. Every write goes through VEHICLE_STORE (db.ts createVehicle, updateVehicle,
 * deleteVehicle are its door). Nothing is deleted (rule 5): one he takes off is marked removed and every read leaves it out.
 */
import { vehicles } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const VEHICLE = defineEntity({
  name: "vehicle",
  label: "vehicle",
  owner: "horizontal",
  table: vehicles,
  idColumn: vehicles.id,
  tenantColumn: vehicles.businessId,
  changeKind: "vehicle_facts",
  labelField: "model", identity: ["model"],
  facts: {
    customerId: fact.ref({ label: "owner", column: vehicles.customerId, to: "contact", describe: "The contact who owns it, by #id." }),
    year: fact.integer({ label: "year", column: vehicles.year, unit: "year", min: 1900, max: 2100, describe: "Model year, e.g. 2019." }),
    make: fact.text({ label: "make", column: vehicles.make, maxLength: 64, describe: "e.g. Toyota." }),
    model: fact.text({ label: "model", column: vehicles.model, maxLength: 64, describe: "e.g. Camry." }),
    trim: fact.text({ label: "trim", column: vehicles.trim, maxLength: 64, describe: "e.g. LE." }),
    vin: fact.text({ label: "VIN", column: vehicles.vin, maxLength: 24, describe: "The vehicle identification number as given." }),
    plate: fact.text({ label: "plate", column: vehicles.plate, maxLength: 16, describe: "The license plate as given." }),
    color: fact.text({ label: "color", column: vehicles.color, maxLength: 32, describe: "e.g. silver." }),
    mileage: { ...fact.integer({ label: "odometer", column: vehicles.mileage, unit: "count", min: 0, describe: "The latest odometer reading, in miles." }), ownOf: "its own record's fact (vehicle: The latest odometer reading, in miles)" },
    mileageUpdatedAt: fact.datetime({ label: "odometer read", column: vehicles.mileageUpdatedAt, describe: "When the odometer was read, ISO with its offset." }),
    lastServiceAt: fact.datetime({ label: "last service", column: vehicles.lastServiceAt, describe: "When it was last serviced, ISO with its offset." }),
    lastServiceMileage: fact.integer({ label: "odometer at last service", column: vehicles.lastServiceMileage, unit: "count", min: 0, describe: "The odometer at its last service, in miles." }),
    notes: fact.words({ label: "notes", column: vehicles.notes, maxLength: WHOLE, notFor: ["mileage", "lastServiceAt"], describe: "His notes on it, in his words." }),
  },
  create: { required: [] },
  update: {},
  removable: { column: vehicles.removedAt, why: "a vehicle he takes off leaves every list; nothing is deleted (rule 5)" },
});

export const VEHICLE_STORE = entityStore(VEHICLE);
