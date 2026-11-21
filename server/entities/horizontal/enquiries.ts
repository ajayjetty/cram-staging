/**
 * ENQUIRIES AND THE CONVERSATIONS THEY COME FROM: THREE CONTRACTS (step "every table has a definition", 10-19). Horizontal:
 * every business with a website, a texting line or an inbox gets enquiries.
 *
 *  - ENQUIRY (leads): someone who asked through his website, an audit or a landing page: who they are, how to reach them,
 *    what they said, the page it came from and the website chat it was filed from.
 *  - CUSTOMER_CONVERSATION (customerConversations): one conversation with a visitor or customer on a channel (web, sms,
 *    email): who they are as given, where it stands (open, waiting on him, closed), when it last moved and when he saw it.
 *  - CUSTOMER_MESSAGE (customerMessages): one message in it, who sent it (the visitor, the crew or him) and its words.
 *
 * DESCRIBED, NOT YET THE DOOR (this step): the descriptions exist and load at start (registry.ts DESCRIBED_ENTITIES); every
 * read and write still goes through customerChats.ts and the enquiry code until step 4 moves them onto it. The visitor's key
 * (the widget's random id) is the conversation's bookkeeping, never a fact.
 */
import { customerConversations, customerMessages, leads } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { fact } from "../facts";

const WHOLE = Number.MAX_SAFE_INTEGER;

export const ENQUIRY_SOURCES = ["web_assistant", "audit_tool", "landing_page"] as const;

export const ENQUIRY = defineEntity({
  name: "enquiry",
  label: "enquiry",
  plural: "enquiries",
  owner: "horizontal",
  table: leads,
  idColumn: leads.id,
  tenantColumn: leads.businessId,
  changeKind: "enquiry_facts",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "name", column: leads.name, maxLength: 255, match: "whole", describe: "Their name as given." }),
    email: fact.text({ label: "email", column: leads.email, maxLength: 320, match: "whole", sensitive: true, describe: "Their email as given." }),
    phone: fact.text({ label: "phone", column: leads.phone, maxLength: 32, match: "whole", sensitive: true, describe: "Their number as given." }),
    message: fact.words({ label: "what they said", column: leads.message, maxLength: WHOLE, notFor: [], describe: "What they asked, in their words." }),
    source: fact.enum({ label: "came through", column: leads.source, vocabulary: ENQUIRY_SOURCES, describe: "web_assistant (the website chat), audit_tool or landing_page." }),
    micrositeId: fact.ref({ label: "page", column: leads.micrositeId, to: "page", describe: "The page whose form it came from, by #id." }),
    conversationId: fact.ref({ label: "website chat", column: leads.conversationId, to: "customer_conversation", describe: "The chat it was filed from, by #id." }),
  },
  create: { required: [] },
  update: {},
  display: { card: ["name", "source", "message"] },
});

export const CONVERSATION_CHANNELS = ["web", "sms", "email"] as const;
export const CONVERSATION_STATUSES = ["open", "waiting", "closed"] as const;

export const CUSTOMER_CONVERSATION = defineEntity({
  name: "customer_conversation",
  label: "customer conversation",
  owner: "horizontal",
  table: customerConversations,
  idColumn: customerConversations.id,
  tenantColumn: customerConversations.businessId,
  changeKind: "customer_conversation_facts",
  labelField: "visitorName", identity: ["visitorName"],
  facts: {
    channel: fact.enum({ label: "channel", column: customerConversations.channel, vocabulary: CONVERSATION_CHANNELS, describe: "web, sms or email." }),
    visitorName: fact.text({ label: "name", column: customerConversations.visitorName, maxLength: 255, match: "whole", describe: "Their name as given." }),
    visitorEmail: fact.text({ label: "email", column: customerConversations.visitorEmail, maxLength: 320, match: "whole", sensitive: true, describe: "Their email as given." }),
    visitorPhone: fact.text({ label: "phone", column: customerConversations.visitorPhone, maxLength: 40, match: "whole", sensitive: true, describe: "Their number as given." }),
    status: fact.enum({ label: "where it stands", column: customerConversations.status, vocabulary: CONVERSATION_STATUSES, describe: "open, waiting (it needs him: a booking, a price, a repair) or closed." }),
    lastMessageAt: fact.datetime({ label: "last message", column: customerConversations.lastMessageAt, describe: "When the last message came, ISO with its offset." }),
    ownerSeenAt: fact.datetime({ label: "seen", column: customerConversations.ownerSeenAt, describe: "When he last saw it, ISO with its offset." }),
  },
  // The visitor's own key (the desk 10-30): a credential, never a fact.
  secret: [customerConversations.visitorKey],
  create: { required: ["channel"] },
  update: {},
  display: { card: ["visitorName", "status", "lastMessageAt"] },
});

export const MESSAGE_SENDERS = ["visitor", "agent", "owner"] as const;

export const CUSTOMER_MESSAGE = defineEntity({
  name: "customer_message",
  label: "customer message",
  owner: "horizontal",
  table: customerMessages,
  idColumn: customerMessages.id,
  tenantColumn: customerMessages.businessId,
  changeKind: "customer_message_facts",
  labelField: "body", identity: [],
  parent: { fact: "conversationId", to: () => CUSTOMER_CONVERSATION as unknown as EntityContract, read: "whole" },
  facts: {
    conversationId: fact.ref({ label: "conversation", column: customerMessages.conversationId, to: "customer_conversation", describe: "The conversation it is in, by #id." }),
    sender: fact.enum({ label: "from", column: customerMessages.sender, vocabulary: MESSAGE_SENDERS, describe: "visitor, agent (the crew) or owner." }),
    body: fact.words({ label: "message", column: customerMessages.body, maxLength: WHOLE, notFor: [], describe: "The message as written." }),
  },
  create: { required: ["conversationId", "sender", "body"] },
  update: {},
  display: { card: ["sender", "body"] },
});
