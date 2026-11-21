/**
 * THE FACTS EVERY KIND OF DEAL HAS, DECLARED ONCE (G3.1, 10-17).
 *
 * A deal is one row of deals whatever its kind. A listing (listing.ts) and every other deal (deal.ts: tenant rep, buyer
 * rep, management) are two contracts because their facts differ (an asking, an available-from day, agreement days and
 * specs are a listing's alone), but the building it is on, the suite and the space's size, the day both sides consented,
 * and where the deal came from are the same facts on every kind. They are declared here once and each contract takes
 * the same objects, so a form that takes one of them (the deal's open op, its update op) reads one field and one validator
 * whichever kind the deal is.
 */
import { deals } from "../../../../drizzle/schema";
import { fact } from "../../../entities/facts";
import { DEAL_SOURCES } from "./vocabularies";

export const DEAL_SHARED_FACTS = {
  propertyId: fact.ref({ label: "building", column: deals.propertyId, to: "property", describe: "The building's #id." }),
  suite: fact.text({ label: "suite", column: deals.suite, maxLength: 60, describe: "The suite, unit, floor or space, as the address writes it (\"Suite 200\"). None for a whole building." }),
  spaceSf: fact.integer({ label: "space size", column: deals.spaceSf, unit: "sq_ft", describe: "The size of the space this deal is on, in SF, a number (\"Suite A, 2,350 sf\" is 2350). The building's own size is buildingSf, only when he gives it." }),
  consentedOn: fact.date({ label: "dual agency consent", column: deals.consentedOn, precision: deals.consentedOnPrecision, describe: "The day both sides consented in writing to the firm on both sides, YYYY-MM-DD." }),
  offMarketOn: fact.date({ label: "off-market since", column: deals.offMarketOn, precision: deals.offMarketOnPrecision, describe: "The day the deal was marked off-market, YYYY-MM-DD: its document links ask for a typed acknowledgment." }),
  // THE DAY THE LEASE SIGNED ON IT STARTS, TYPED (Flow 11, 0148): passed with the close that wins it, or stated later; never a note.
  leaseStartsOn: fact.date({ label: "lease starts", short: "starts", column: deals.leaseStartsOn, precision: deals.leaseStartsOnPrecision, describe: "The day the lease (or purchase) signed on this deal starts, YYYY-MM-DD, as he said it (\"the lease starts December 1\")." }),
  sourceKind: fact.enum({ label: "where it came from", column: deals.sourceKind, vocabulary: DEAL_SOURCES, describe: "How the deal arrived: referral, relationship, sign, inbound, prospecting or repeat." }),
  sourceContactId: fact.ref({ label: "referred by", column: deals.sourceContactId, to: "contact", describe: "The contact #id who referred it." }),
};
