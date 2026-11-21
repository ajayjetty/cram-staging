/**
 * WHAT MOVED BETWEEN THE PEOPLE ON A DEAL, ONE CONTRACT PER TABLE (G3.5 R3, 10-17): the deal's record (exchangeRecords) and
 * each thing that moved (exchangeItems): what went to whom and when, what each one owes (or he owes them) and since when,
 * what came back and when, and what was discussed (never an offer). Every one of those is a typed column (rule 14); they
 * lived as one JSON value on the task (`tasks.record` -> "exchange") until G3.5 (drizzle/pending/g3-5-exchange-copy.ts
 * moves the old values once).
 *
 * The record's task is its place on his list ("Between parties: <deal>"), open while anything is owed. An item is never
 * deleted (rule 5): what came back is its typed `backOn`; one taken off would be marked `removedAt`.
 */
import { exchangeItems, exchangeRecords } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { dealTitleNow } from "../../../entities/follows";

/** Who owes it: they owe it, or he owes it to them. */
export const EXCHANGE_OWED_BY = ["them", "me"] as const;
export type ExchangeOwedBy = (typeof EXCHANGE_OWED_BY)[number];
/** Whose side a person acts for (an attorney, a lender). */
export const EXCHANGE_SIDES = ["landlord", "tenant", "buyer", "seller"] as const;
export type ExchangeSide = (typeof EXCHANGE_SIDES)[number];

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
const BOOKED = "when it was written, the order within a day; the day is searched";

export const EXCHANGE = defineEntity({
  name: "exchange",
  label: "record of what moved between the parties", plural: "records of what moved between the parties",
  owner: "realestate",
  table: exchangeRecords,
  // RC1, the owner 10-23: no copies. The deal's title as the deal holds it now, by its #id.
  follows: { dealTitle: dealTitleNow(exchangeRecords.dealId, exchangeRecords.businessId, exchangeRecords.dealTitle) },
  idColumn: exchangeRecords.id,
  tenantColumn: exchangeRecords.businessId,
  changeKind: "exchange_facts",
  labelField: "dealTitle", identity: ["dealTitle"],
  version: exchangeRecords.version,
  facts: {
    taskId: fact.ref({ label: "record", column: exchangeRecords.taskId, to: "task", describe: "The record's #id (the #id of the task that carries it on his list)." }),
    dealId: fact.ref({ label: "deal", column: exchangeRecords.dealId, to: "deal", describe: "The deal it is about, by #id." }),
    dealTitle: { ...fact.text({ label: "deal (title then)", column: exchangeRecords.dealTitle, maxLength: 512, describe: "The deal's title as it was last written on the record." }), copyOf: "deal.title" },
  },
  create: { required: ["taskId", "dealId", "dealTitle"] },
  update: { forbidden: { taskId: "a record stays on its own task", dealId: "one record per deal", dealTitle: "follows the deal's name" } },
});

export const EXCHANGE_ITEM = defineEntity({
  name: "exchangeItem",
  label: "item between the parties", plural: "items between the parties",
  owner: "realestate",
  table: exchangeItems,
  idColumn: exchangeItems.id,
  tenantColumn: exchangeItems.businessId,
  changeKind: "exchange_item",
  labelField: "who", identity: ["who"],
  // Its role is our code (L-card 10-24: code words on cards): kept and searched, never on a card or a line.
  display: { hide: { role: "our code for it, never on a card (the owner 10-24, rule 9)" } },
  parent: { fact: "exchangeId", to: () => EXCHANGE as unknown as EntityContract, read: "whole" },
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    position: fact.integer({ label: "position", column: exchangeItems.position, unit: "count", describe: "Position: kept by the record's own doors, never passed." }),
    exchangeId: fact.ref({ label: "record", column: exchangeItems.exchangeId, to: "exchange", describe: "The deal's record it is on, by #id." }),
    who: { ...fact.text({ label: "person", column: exchangeItems.who, maxLength: 160, describe: "The person, as the deal lists them." }), copyOf: "contact.name" },
    // ONE HOME (BUILD-1031 rule 5, the desk's ruling 10-30): a person's role on a deal is their party's (deal_party.role); this column keeps
    // the role as it was written with the item (rule 5: never wiped) and is read by nothing (exchangeStore reads the party's).
    role: fact.text({ label: "role", column: exchangeItems.role, maxLength: 30, copyOf: "deal_party.role", describe: "Their role on the deal as written with the item; their role is their party's on the deal." }),
    contactId: fact.ref({ label: "contact", column: exchangeItems.contactId, to: "contact", describe: "The person's contact #id." }),
    sent: fact.words({ label: "sent", column: exchangeItems.sent, maxLength: WHOLE, notFor: ["on", "dueOn"], describe: "What went to them, in his words; never a day." }),
    owes: fact.words({ label: "owed", column: exchangeItems.owes, maxLength: WHOLE, notFor: ["on", "dueOn", "owedBy"], describe: "What is owed, in his words; never a day or who owes it." }),
    owedBy: fact.enum({ label: "owed by", column: exchangeItems.owedBy, vocabulary: EXCHANGE_OWED_BY, describe: "them (they owe it) or me (he owes it to them)." }),
    on: fact.date({ label: "on", short: "on", column: exchangeItems.onDay, precision: exchangeItems.onDayPrecision, describe: "The day it went, or the day the owing began, YYYY-MM-DD." }),
    dueOn: { ...fact.date({ label: "due", short: "due", column: exchangeItems.dueOn, precision: exchangeItems.dueOnPrecision, describe: "The day it is due, YYYY-MM-DD." }), ownOf: "its own record's fact (item between the parties: The day it is due, YYYY-MM-DD)" },
    writtenAt: fact.datetime({ label: "written", column: exchangeItems.writtenAt, describe: "When it was written: the order within one day." }),
    backOn: fact.date({ label: "came back", short: "back", column: exchangeItems.backOn, precision: exchangeItems.backOnPrecision, describe: "The day it came back (or he gave it), YYYY-MM-DD: the item is done." }),
    backAt: fact.datetime({ label: "came back at", column: exchangeItems.backAt, describe: "When it was recorded as come back." }),
    back: fact.words({ label: "what came back", column: exchangeItems.back, maxLength: WHOLE, notFor: ["backOn"], describe: "What came back, in his words; never the day." }),
    forSide: fact.enum({ label: "acts for", column: exchangeItems.forSide, vocabulary: EXCHANGE_SIDES, describe: "Whose side they act for: landlord, tenant, buyer or seller." }),
    discussed: fact.words({ label: "discussed", column: exchangeItems.discussed, maxLength: WHOLE, notFor: ["on"], describe: "What they said or asked, a discussion and never an offer, in his words." }),
    removedAt: fact.datetime({ label: "taken off", column: exchangeItems.removedAt, describe: "When it was taken off (kept, never deleted)." }),
  },
  keptByDoors: { position: "kept by the record's own doors (the code that writes it), never passed" },
  create: { required: ["exchangeId", "who", "role", "on"], forbidden: { removedAt: "an item is taken off after it is kept" } },
  update: {
    forbidden: {
      exchangeId: "an item stays on its deal's record",
      who: "an item for another person is another item",
      role: "follows the person's role on the deal",
      contactId: "an item for another person is another item",
      on: "the day it went or began is kept as it came",
      writtenAt: "when it was written",
    },
  },
  search: { exclude: { writtenAt: BOOKED, backAt: BOOKED, removedAt: "when it was taken off; a list never shows it" } },
  rules: [
    (f, c) => (c.touched("owedBy") && f.owedBy != null && f.owes == null ? "who owes it needs what is owed." : null),
    (f, c) => (c.touched("dueOn") && f.dueOn != null && f.owes == null ? "a day it is due needs what is owed." : null),
  ],
});
