/**
 * WHAT HE AND HIS OWN CLIENT SAID ON A DEAL, ONE CONTRACT PER LIST (entity contracts, G3.5 R1, 10-17; Improvement 91).
 *
 * Kept apart from the other side: one record per deal (`clientTalkRecords`, keyed to the task that carries it), each
 * exchange a row of its own (`clientTalkEntries`: what passed, in his words, and when it was kept), and each term an
 * exchange was about a row of its own (`clientTalkTerms`: the term's key and the value said). Until G3.5 it lived as one
 * JSON value on its task (`tasks.record.clientTalk`); that JSON is no longer read or written
 * (drizzle/pending/g3-5-clientTalk-copy.ts moves the old values once). Only two readers read it: its own door (entities/clientTalkOps.ts) and his
 * negotiation history (clientTalk.ts). Nothing is deleted: an entry taken off is marked removedAt (rule 5).
 *
 * Named clientTalkRecord, not clientTalk: clientTalk.pg.test.ts holds that no file but the tool's door and the history
 * imports the clientTalk module.
 */
import { clientTalkEntries, clientTalkRecords, clientTalkTerms } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;
const ORDER = "its place in the list, kept by the store";
const TAKEN_OFF = "when it was taken off the list, kept by the store";

export const CLIENT_TALK = defineEntity({
  name: "clientTalk",
  label: "talk with the client", plural: "talks with the client",
  owner: "realestate",
  table: clientTalkRecords,
  idColumn: clientTalkRecords.id,
  tenantColumn: clientTalkRecords.businessId,
  changeKind: "client_talk",
  labelField: "dealId", identity: [],
  version: clientTalkRecords.version,
  facts: {
    taskId: fact.ref({ label: "talk with the client", column: clientTalkRecords.taskId, to: "task", describe: "The #id of the task that carries it." }),
    dealId: fact.ref({ label: "deal", column: clientTalkRecords.dealId, to: "deal", describe: "The deal it is about, by #id." }),
  },
  create: { required: ["taskId", "dealId"] },
  update: { forbidden: { taskId: "it stays on its own task", dealId: "another deal's talk is another record" } },
});

/** ONE EXCHANGE BETWEEN HIM AND HIS CLIENT (clientTalkEntries): what passed and when it was kept. Never deleted. */
export const CLIENT_TALK_ENTRY = defineEntity({
  name: "clientTalkEntry", label: "exchange with the client", plural: "exchanges with the client", owner: "realestate",
  table: clientTalkEntries, idColumn: clientTalkEntries.id, tenantColumn: clientTalkEntries.businessId,
  changeKind: "client_talk_entry", labelField: "said", identity: [],
  parent: { fact: "clientTalkId", to: () => CLIENT_TALK as unknown as EntityContract, read: "whole" },
  facts: {
    clientTalkId: fact.ref({ label: "talk with the client", column: clientTalkEntries.clientTalkId, to: "clientTalk", describe: "The record's #id." }),
    position: fact.integer({ label: "order", column: clientTalkEntries.position, unit: "count", min: 0, describe: "Its place in the exchanges, from 0." }),
    said: fact.words({ label: "said", column: clientTalkEntries.said, maxLength: WHOLE, notFor: [], describe: "What passed between him and his client, in his words." }),
    keptAt: fact.datetime({ label: "kept", column: clientTalkEntries.keptAt, describe: "When it was kept." }),
    removedAt: fact.datetime({ label: "taken off", column: clientTalkEntries.removedAt, describe: "When it was taken off the list (kept, never deleted)." }),
  },
  create: { required: ["clientTalkId", "position", "said", "keptAt"], forbidden: { removedAt: "an exchange is taken off after it is kept" } },
  update: { forbidden: { clientTalkId: "an exchange stays on its record", position: "its place is kept", said: "what passed is kept as it was said", keptAt: "when it was kept is kept" } },
  search: { exclude: { position: ORDER, removedAt: TAKEN_OFF, keptAt: "when it was kept, read in order" } },
});

/** A TERM AN EXCHANGE WAS ABOUT (clientTalkTerms): the term's key and the value said. Never deleted. */
export const CLIENT_TALK_TERM = defineEntity({
  name: "clientTalkTerm", label: "term talked about", plural: "terms talked about", owner: "realestate",
  table: clientTalkTerms, idColumn: clientTalkTerms.id, tenantColumn: clientTalkTerms.businessId,
  changeKind: "client_talk_term", labelField: "term", identity: ["term"],
  parent: { fact: "entryId", to: () => CLIENT_TALK_ENTRY as unknown as EntityContract, read: "whole" },
  facts: {
    entryId: fact.ref({ label: "exchange", column: clientTalkTerms.entryId, to: "clientTalkEntry", describe: "The exchange's #id." }),
    position: fact.integer({ label: "order", column: clientTalkTerms.position, unit: "count", min: 0, describe: "Its place among the exchange's terms, from 0." }),
    term: fact.text({ label: "term", column: clientTalkTerms.term, maxLength: 120, describe: "The term's key, as Claude passed it (security)." }),
    value: fact.text({ label: "said", column: clientTalkTerms.value, maxLength: WHOLE, describe: "The value said for it (\"a letter of credit\")." }),
    removedAt: fact.datetime({ label: "taken off", column: clientTalkTerms.removedAt, describe: "When it was taken off the list (kept, never deleted)." }),
  },
  create: { required: ["entryId", "position", "term", "value"], forbidden: { removedAt: "a term is taken off after it is kept" } },
  update: { forbidden: { entryId: "a term stays on its exchange", position: "its place is kept", term: "another term is another row", value: "what was said is kept as it was said" } },
  search: { exclude: { position: ORDER, removedAt: TAKEN_OFF } },
});
