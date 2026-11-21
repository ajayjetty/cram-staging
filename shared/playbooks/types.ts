/**
 * The Playbook Catalog, typed, P1 of the catalog build.
 *
 * The human-readable source of truth is "Next Phase - Planning Phase/PLAYBOOK-CATALOG.md"
 * (142 tactics under 14 subgoals across GROW/MANAGE). These files are its 1:1
 * transcription into data the goal picker, presets and goal executor read; drift.test.ts
 * parses the doc and fails if the two ever disagree. Edit the DOC first, then the data.
 */

export type GoalKey = "grow" | "manage";

/**
 * EXACTLY the 14 subgoal keys the account assessor (feat/account-assessor, PR #27)
 * ranks against. A renamed key here silently breaks that join, the assessor's gap
 * list carries these strings in its `subgoal` field. Change only in lockstep.
 */
export type SubgoalKey =
  | "improve-seo"
  | "win-ai-search"
  | "content-social"
  | "community"
  | "email-sms"
  | "paid-ads"
  | "co-marketing"
  | "reputation"
  | "convert-leads"
  | "retain-winback"
  | "loyalty"
  | "vertical-workflows"
  | "insights"
  | "operations";

/**
 * How a tactic gets done, the cost model:
 * - `action`: the crew runs it via an orchestrator action (cents).
 * - `owner`: we prep, the owner does the human step (Reddit posting, GBP claim -
 *   platform-rules and authenticity, never automated).
 * - `ops`: the HITL ops team batches it (citations, portal work, humans beat
 *   browser agents on cost and reliability today).
 * - `recurring`: scheduler-tied template.
 */
export type ExecutionClass = "action" | "owner" | "ops" | "recurring";

export interface Subgoal {
  key: SubgoalKey;
  goal: GoalKey;
  /** The name as the catalog doc's section header gives it. */
  name: string;
  /** The owning agent, a `feed_agent_type` value (shared/crew.ts resolves it to a person). */
  agent: string;
  /** One line, in the catalog's own words where it has them. */
  description: string;
}

export interface Tactic {
  /** Stable kebab-case slug, referenced by presets (`composedOf`) and, later, missions. */
  key: string;
  subgoal: SubgoalKey;
  /** The tactic's number in PLAYBOOK-CATALOG.md, the drift test joins doc↔data on it. */
  n: number;
  /** The doc line's text up to its first colon/dash, kept verbatim, transcription, not rewriting. */
  title: string;
  /** The remainder of the doc line, when the split leaves one. */
  detail?: string;
  /** A `feed_agent_type` value; defaults to the subgoal's owner, overridden where a line clearly belongs elsewhere. */
  agent: string;
  execution: ExecutionClass;
  /** The live orchestrator action (a key of ACTION_AGENT) when the doc says "(exists: X)" or the mapping is unambiguous. */
  exists?: string;
  /**
   * WHEN `exists` IS THE GENERAL CHANGE DOOR (change_record): the record kind and the op the row is pinned to (a task added,
   * his business profile updated). The step goes to the loop told that op; the change it makes is held for his yes there
   * (routers.ts goalStepThroughLoop).
   */
  op?: { kind: string; op: string };
  /**
   * NOT AVAILABLE, AND WHY (typed): "another_trade" is work of a trade that has no module here, so no business is offered
   * its tool (a business never gets another trade's tools). The row has no `exists`; it is shown and said as not
   * available here (the plan picker, the plan check, a goal step), never run and never skipped silently.
   */
  notAvailable?: "another_trade";
  /**
   * The action a step saved before the row was marked not available still names (a held step, a schedule, a goal step's
   * pin): such a step is answered with this row's words (goalStepTurn.ts unbuiltNote), never run. Only with notAvailable.
   */
  savedAs?: string;
  /** For vertical-workflows entries: which verticals the tactic serves. Absent = not vertical-gated. */
  verticals?: string[];
  /**
   * For `recurring` rows with a handler: how often the job re-arms after its first run as a
   * goal step (server/recurringJobs.ts). Absent on a recurring row = the job is not built.
   */
  cadence?: "daily" | "weekly" | "monthly" | "quarterly";
}
