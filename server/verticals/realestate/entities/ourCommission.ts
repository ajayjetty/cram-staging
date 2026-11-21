/**
 * THE BROKER'S OWN COMMISSION AND SPLIT ON A DEAL, ONE CONTRACT (G3.5 R5, 10-17; ourCommission.ts).
 *
 * One row per deal: the deal, his words for his fee and how he splits it, and when he said them. Private: it is no term
 * of the offer and no letter, packet, lease check or list of tasks reads it; the deal's status view says it when he asks.
 *
 * THE FIGURES ARE HIS WORDS ONLY: "6%, 50/50 with the listing broker" is kept as he said it. No typed percent or split is
 * kept yet (the model would type them; code never parses words, rule 4): a new typed fact is a new column, the owner's
 * call. Until G3.5 every deal's lived in one JSON map on a private task (`tasks.record.ourCommission`); that JSON is no
 * longer read or written (drizzle/pending/g3-5-our-commission-copy.ts copies it once).
 */
import { ourCommissionRecords } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";

/** His words, kept whole: no length stops what he said (rule 1). */
const WHOLE = Number.MAX_SAFE_INTEGER;

export const OUR_COMMISSION = defineEntity({
  name: "ourCommission",
  label: "your own commission",
  owner: "realestate",
  table: ourCommissionRecords,
  idColumn: ourCommissionRecords.id,
  tenantColumn: ourCommissionRecords.businessId,
  changeKind: "our_commission",
  labelField: "said", identity: [],
  version: ourCommissionRecords.version,
  facts: {
    dealId: fact.ref({ label: "deal", column: ourCommissionRecords.dealId, to: "deal", describe: "The deal it is on, by #id." }),
    said: fact.words({ label: "your commission", column: ourCommissionRecords.said, maxLength: WHOLE, notFor: ["dealId"], describe: "His own fee and split on the deal, exactly as he said it (\"6%, 50/50 with the listing broker\")." }),
    at: { ...fact.datetime({ label: "said", column: ourCommissionRecords.saidAt, describe: "When he said it." }), ownOf: "its own record's fact (your own commission: When he said it)" },
  },
  create: { required: ["dealId", "said", "at"] },
  update: { forbidden: { dealId: "his commission on another deal is that deal's" } },
  search: { exclude: { at: "when he said it, not a value" } },
});
