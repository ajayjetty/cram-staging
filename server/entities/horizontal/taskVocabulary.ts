/**
 * THE TASK'S LISTS OF VALUES, DEFINED ONCE (G3.5, 10-17). Every form, contract, reader and screen of a task takes its
 * choices from here: no second spelling anywhere. Pure: no database, no imports of the product.
 */

/** Where a task stands. "merged": folded into another task, its history kept there (#3551). */
export const TASK_STATUSES = ["pending", "in_progress", "done", "escalated", "merged", "cancelled"] as const;

/** Who does it: the crew, the owner, or the account manager. */
export const TASK_KINDS = ["we_do", "needs_you", "manager_only"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const TASK_PRIORITIES = ["high", "medium", "low"] as const;

/** Who finished it. */
export const TASK_DONE_BY = ["crew", "owner", "manager"] as const;
export type TaskDoneBy = (typeof TASK_DONE_BY)[number];

/** How a task got on the list when nobody filed it by hand: heard the owner commit to it, or the crew. */
export const TASK_CAPTURED_FROM = ["owner_said", "crew_said"] as const;

/** What a task waits on: it closes itself when that record's thing happens (taskTies.ts). */
export const TASK_WAITS_ON = ["rent", "repair"] as const;
export type TaskWaitsOn = (typeof TASK_WAITS_ON)[number];

/** What code checks on the link our team gives as proof (managerWork.ts). */
export const PROOF_CHECKS = ["none", "link_loads", "page_has_schema"] as const;
export type ProofCheck = (typeof PROOF_CHECKS)[number];

/** How often a scheduled task runs again (recurrence.ts). */
export const RECURRENCE_FREQS = ["once", "daily", "weekly", "monthly", "quarterly"] as const;

/** When a recurring task stops: never, after a count of runs, or on a day. */
export const RECURRENCE_ENDS = ["never", "after", "on"] as const;

/** What a piece of work came to, as kept on its task (tasks.outcomeStatus): the growth loop credits completed or escalated; a
 *  kept draft closed by the one that replaced it is done; a reminder made again by a lease change is replaced. */
export const TASK_OUTCOME_STATUSES = ["completed", "escalated", "done", "replaced"] as const;

/** How a scheduled send goes: drafted for his yes, or on its own (he said yes when he scheduled it). */
export const SEND_MODES = ["draft", "auto"] as const;

/** A campaign's kind (tasks.scheduledCampaignType). */
export const CAMPAIGN_TYPES = ["email", "sms", "social"] as const;

/**
 * THE KIND OF RECORD A TASK ROW KEEPS (g10a): one of these on `tasks.recordKind`, set when the row is made. Readers find
 * their rows by it, never by the title.
 */
export const RECORD_KINDS = [
  // Horizontal
  "outreach", "sandbox", "pressRelease", "pressReleaseSend", "customerTexts", "emailDraft",
  // Real estate
  "lead", "leasing", "vacancyNotice", "exchange", "documentEmail", "signatures", "carry", "clientTalk", "followUp",
  "brokerCheck", "offerFromFile", "ourCommission", "columnMap", "appfolioImport", "offerReplies", "taken",
  "repeatJob", "closing", "intake", "moveIn", "unitTurn", "keptRentLink", "rentLink",
  // appfolioImport: no row is made of it any more (G3.14b, 10-17: what an import made is kept on each building and tenancy,
  // importedFromDocumentId); kept so the rows made before read as they were (rule 5).
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** Kinds kept in confidence: never in a list of tasks (Improvement 80). */
export const PRIVATE_RECORD_KINDS: ReadonlySet<string> = new Set<RecordKind>(["sandbox", "ourCommission", "columnMap"]);
