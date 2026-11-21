/**
 * SOMETHING HE ASKED FOR THAT THE PRODUCT DOES NOT DO, ONE CONTRACT (the horizontal record tools rebuilt, 10-18). Horizontal:
 * every business has its Asked for list.
 *
 * One ask per topic per business: the ask in a short phrase (its topic, the same ask matched across accounts), exactly what
 * he said the first time, what ran instead, how many times he asked, his vote, and where it stands on our side (open,
 * planned, built). Our published list is its own table (capabilityGaps.ts); an account's ask stays its own row here. Asked
 * from chat through FEATURE_REQUEST_STORE (featureRequestOps.ts): one line on the record of changes per ask.
 */
import { capabilityGaps } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

export const FEATURE_REQUEST_STATUSES = ["open", "planned", "built"] as const;
const WHOLE = Number.MAX_SAFE_INTEGER;
const OURS = "moved by our team and the Asked for screen";

export const FEATURE_REQUEST = defineEntity({
  name: "feature_request",
  label: "feature asked for",
  plural: "features asked for",
  owner: "horizontal",
  table: capabilityGaps,
  idColumn: capabilityGaps.id,
  tenantColumn: capabilityGaps.businessId,
  changeKind: "feature_request",
  labelField: "topic", identity: ["topic"],
  facts: {
    topic: fact.text({ label: "what he asked for", column: capabilityGaps.topic, maxLength: 200, describe: "What he wants it to do, in a short phrase." }),
    asked: fact.words({ label: "as he said it", column: capabilityGaps.asked, maxLength: WHOLE, notFor: [], describe: "Exactly what he said, the first time." }),
    ran: fact.words({ label: "what ran instead", column: capabilityGaps.ran, maxLength: WHOLE, notFor: [], describe: "What ran instead, for whoever builds it." }),
    timesAsked: fact.integer({ label: "times asked", column: capabilityGaps.timesAsked, unit: "count", min: 0, describe: "How many times he asked." }),
    votes: fact.integer({ label: "your vote", column: capabilityGaps.votes, unit: "count", min: 0, describe: "1 when he voted for it." }),
    status: fact.enum({ label: "where it stands", column: capabilityGaps.status, vocabulary: FEATURE_REQUEST_STATUSES, describe: "open, planned or built, on our side." }),
  },
  create: { required: ["topic", "asked"], forbidden: { timesAsked: "counted as he asks again", votes: OURS, status: OURS } },
  update: { forbidden: { topic: "an ask keeps its topic", asked: "his first words are kept", timesAsked: "counted as he asks again", votes: OURS, status: OURS } },
});

export const FEATURE_REQUEST_STORE = entityStore(FEATURE_REQUEST);
