/**
 * THE SYSTEM TABLES, LISTED IN ONE PLACE (spec 4.6, 10-19): every table in drizzle/schema.ts is either a record kind with a
 * definition (a contract in the registry) or one of these, the tables the platform itself owns: sign-in and who may act,
 * its connections' credentials, the turns of a conversation and their steps, its jobs, the passages a search reads, the
 * approvals, the ledger of what was sent, the change log, the store of fields he adds, what the model cost, caches, and
 * our own tables that hold nothing of any business. The startup check (tableCheck.ts) fails on a table that is neither.
 *
 * Each by the name the schema exports, with its family and why it is the platform's. Adding a table here is a decision:
 * a table that holds a business's own records gets a contract instead. Pure data.
 */
export type SystemFamily =
  | "sign-in and access"
  | "connections"
  | "turns"
  | "steps"
  | "jobs"
  | "passages"
  | "approvals"
  | "sends"
  | "change log"
  | "field definitions and values"
  | "usage and cost"
  | "caches"
  | "platform's own";

export const SYSTEM_TABLES: Record<string, { family: SystemFamily; why: string }> = {
  // Sign-in and who may act.
  users: { family: "sign-in and access", why: "the logins: email, password hash, plan and payment ids; no business's records" },
  accountMembers: { family: "sign-in and access", why: "who may sign in to a business and their role" },
  accountInvites: { family: "sign-in and access", why: "invitation codes to join a business, used once" },
  mcpClients: { family: "sign-in and access", why: "apps registered to connect to the product (OAuth clients); no business" },
  mcpGrants: { family: "sign-in and access", why: "which connected app a person allowed into a business, and its revoke" },
  pushTokens: { family: "sign-in and access", why: "a signed-in phone's push address" },
  // The connections' credentials.
  sendingDomains: { family: "connections", why: "a mail domain's verification with the mail provider (its DNS rows and state)" },
  socialConnections: { family: "connections", why: "social accounts connected for posting: provider tokens and account references" },
  adAccountConnections: { family: "connections", why: "ad accounts connected: encrypted tokens and the network's account id" },
  // A conversation's turns and their steps.
  chatThreads: { family: "turns", why: "his conversations with the crew: their titles and order" },
  chatMessages: { family: "turns", why: "the turns of his conversation with the crew, as said" },
  shownListRows: { family: "turns", why: "the last list shown in each conversation, by place and record id, read by the one resolver (item 2.8)" },
  summaryMentions: { family: "turns", why: "the records a conversation summary names, by id, and what it said of one not on file (item 2.8)" },
  conversationState: { family: "turns", why: "a conversation's working state between turns (what was last listed, what is pending)" },
  dashboardFeed: { family: "turns", why: "the conversation's feed lines and receipts the crew writes as it works" },
  callSessions: { family: "turns", why: "a live phone call's turns with the voice agent while it runs; the call he keeps is the call record (callLogs)" },
  chatTraces: { family: "steps", why: "what each turn ran: its tools, steps, model, tokens and cost" },
  // Jobs.
  jobs: { family: "jobs", why: "background work queued and run (a file read, an import) and its state" },
  extractionRuns: { family: "jobs", why: "one upload's extraction run (0096): each phase's time, the loop's reports and the checks after the save; flags only, no record" },
  aiTasks: { family: "jobs", why: "the crew's queue of work for the account manager, resolved by staff" },
  // Passages.
  sourcePages: { family: "passages", why: "each page's text of an upload (0096), so a value's page is read again and the per-page fallback reads only its page" },
  pageBuildings: { family: "passages", why: "the buildings each page of an upload prints, from its readings (0216), so a page read names whose text is whose and the model's SQL never reads the listings" },
  documentChunks: { family: "passages", why: "the passages of his notes and files that search reads, with their hashes" },
  // Approvals.
  standingPermissions: { family: "approvals", why: "a standing yes for a band 3 action, its scope and its revoke" },
  // Sends.
  campaignSends: { family: "sends", why: "each email a campaign sent and what the provider reported back (opens, clicks, bounces)" },
  sentMessages: { family: "sends", why: "the ledger that stops a text or email going twice" },
  contactEvents: { family: "sends", why: "what the provider reported of a send to a contact (sent, delivered, opened, clicked, replied, opted out)" },
  textedPhones: { family: "sends", why: "when a number was last texted and last replied, for the texting rules" },
  // The change log.
  noteTurns: { family: "turns", why: "which conversation turns kept, changed, listed or used an entry of his knowledge, by ids only: his delete erases those turns' words" },
  recordChanges: { family: "change log", why: "every change made to a record: before, after, who and the sentence; undo reads it" },
  doneLog: { family: "change log", why: "the lines of what the crew and his people did, shown as done" },
  activityLogs: { family: "change log", why: "the audit lines of who did what, staff and crew" },
  // The fields he adds.
  entityAttributeDefs: { family: "field definitions and values", why: "the fields he added to a kind of record, typed" },
  entityAttributeValues: { family: "field definitions and values", why: "the values of the fields he added, one typed row each" },
  facts: { family: "field definitions and values", why: "the earlier labelled-value store, superseded by typed columns (rule 14); kept, never wiped (rule 5), until step 6 moves its values" },
  // Usage and cost.
  aiUsage: { family: "usage and cost", why: "each model call's tokens and cost" },
  chatRounds: { family: "usage and cost", why: "what each model call of a chat turn was sent and gave back, part by part" },
  // Caches.
  parserCache: { family: "caches", why: "the programs Claude wrote for a report layout, by its fingerprint (0096); no account's data, the same for every account" },
  placesCache: { family: "caches", why: "map search answers kept for a while; the same for every account" },
  marketPlacesSeen: { family: "caches", why: "which map places were already put in front of a business, so none is suggested twice" },
  businessBriefs: { family: "caches", why: "the brief of a business the model reads, rebuilt when it expires" },
  // Our own tables, holding nothing of any business.
  supportChatSessions: { family: "platform's own", why: "our website's visitor support chats; no business" },
  supportChatMessages: { family: "platform's own", why: "the messages of our support chats; no business" },
  publishedFeatures: { family: "platform's own", why: "our product's feature list every account reads; no business" },
  storageQuarantine: { family: "platform's own", why: "files no record claimed, moved out of the public buckets (0183): where each was and is, never his records" },
};
