/**
 * AN OFFER, ONE CONTRACT (entity contracts, G3.14c, 10-18). Horizontal: every business runs offers.
 *
 * A deal he runs for his customers: its name, its fine print, what kind of deal it is, the deal as he says it ("20% off",
 * "free topping"), who it is for, when it starts and ends, and where it stands. The website assistant, the receptionist,
 * his campaigns and his pages quote it while it is live.
 *
 * Every write goes through OFFER_STORE, by way of server/offers.ts (the one door: made by him on the Offers screen or by the
 * chat's change_record kind offer, op create, changed there and by a co-marketing launch, expired by the scheduler when its end has passed).
 * Nothing is deleted (rule 5): an offer he takes away is marked withdrawn (withdrawnAt) and every read leaves it out. Who
 * made it (createdBy: him or the crew) is the row's bookkeeping, never a fact he states.
 */
import { offers } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

export const OFFER_DEAL_TYPES = ["percent_off", "bogo", "freebie", "bundle", "event", "other"] as const;
export const OFFER_AUDIENCES = ["all", "new", "lapsed", "vip", "loyalty"] as const;
export const OFFER_STATUSES = ["draft", "scheduled", "active", "expired", "archived"] as const;

/** No length is put on his fine print (rule 1: nothing cuts what he wrote); the column is text. */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const OFFER = defineEntity({
  name: "offer",
  label: "offer",
  owner: "horizontal",
  table: offers,
  idColumn: offers.id,
  tenantColumn: offers.businessId,
  changeKind: "offer",
  labelField: "title", identity: ["title"],
  facts: {
    title: fact.text({ label: "name", column: offers.title, maxLength: 255, describe: "The offer's name, e.g. Weekend BOGO Sundae." }),
    description: fact.words({ label: "details", column: offers.description, maxLength: WHOLE, notFor: ["startsAt", "endsAt", "value", "audience"], describe: "The deal's details and fine print, in his words. Never its days, its deal or who it is for: each has its own field." }),
    dealType: fact.enum({ label: "kind of deal", column: offers.dealType, vocabulary: OFFER_DEAL_TYPES, describe: "percent_off, bogo, freebie, bundle, event or other." }),
    value: fact.text({ label: "deal", column: offers.value, maxLength: 64, describe: "The deal as he says it, e.g. 20% off, free topping." }),
    audience: fact.enum({ label: "for", column: offers.audience, vocabulary: OFFER_AUDIENCES, describe: "Who it is for: all, new, lapsed, vip or loyalty." }),
    startsAt: fact.datetime({ label: "starts", column: offers.startsAt, describe: "When it starts, ISO with its offset; none: live at once." }),
    endsAt: fact.datetime({ label: "ends", column: offers.endsAt, describe: "When it ends, ISO with its offset; none: no end." }),
    status: fact.enum({ label: "status", column: offers.status, vocabulary: OFFER_STATUSES, describe: "draft, scheduled, active, expired or archived." }),
    createdBy: fact.text({ label: "made by", column: offers.createdBy, maxLength: 16, describe: "owner or ai: who made the offer." }),
  },
  keptByDoors: Object.fromEntries(["createdBy"].map((k) => [k, "kept by the offer's own doors, never passed"])),
  create: { required: ["title"] },
  update: {},
  search: {
    exclude: {
      startsAt: "an offer is found by where it stands and who it is for; its days are said on it",
      endsAt: "an offer is found by where it stands and who it is for; its days are said on it",
    },
  },
  rules: [
    (f, { touched }) => (touched("startsAt", "endsAt") && typeof f.startsAt === "string" && typeof f.endsAt === "string" && Date.parse(f.endsAt) < Date.parse(f.startsAt) ? "it ends before it starts" : null),
  ],
  removable: { column: offers.withdrawnAt, why: "an offer he takes away is withdrawn: nothing quotes it any more and it leaves every list; nothing is deleted (rule 5)" },
});

export const OFFER_STORE = entityStore(OFFER);
