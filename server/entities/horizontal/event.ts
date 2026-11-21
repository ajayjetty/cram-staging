/**
 * HIS EVENT, ONE CONTRACT (the horizontal record tools rebuilt, 10-18). Horizontal: every business can hold events.
 *
 * An event: its name, its day and time, his words about it, and, by #id, the campaign made for it and the landing page that
 * takes its sign-ups. Made by its promotion pack (goalActions/eventPack.ts); its messages are campaigns titled after it, its
 * guests the page's sign-ups. Read here through EVENT_STORE (entities/horizontal/eventViews.ts is its door from chat).
 */
import { businessEvents } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { entityStore } from "../store";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const EVENT = defineEntity({
  name: "event",
  label: "event",
  owner: "horizontal",
  table: businessEvents,
  idColumn: businessEvents.id,
  tenantColumn: businessEvents.businessId,
  changeKind: "event_facts",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "event", column: businessEvents.name, maxLength: 255, describe: "The event's name as he gave it." }),
    eventDate: fact.datetime({ label: "when", short: "on", column: businessEvents.eventDate, describe: "When it is: a date and time with its offset." }),
    description: fact.words({ label: "about", column: businessEvents.description, maxLength: WHOLE, notFor: ["eventDate"], describe: "What it is, in his words." }),
    autoCampaignId: fact.ref({ label: "its campaign", column: businessEvents.autoCampaignId, to: "campaign", describe: "The campaign made for it, by #id." }),
    micrositeId: fact.ref({ label: "its page", column: businessEvents.micrositeId, to: "page", describe: "The landing page that takes its sign-ups, by #id." }),
  },
  create: { required: ["name"] },
  update: {},
});

