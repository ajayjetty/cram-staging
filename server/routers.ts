import { safeZone } from "./timezone";
import { isDuplicateRow } from "./_core/dbError";
import { zoneOf } from "./zone";
import { liveNames as liveNamesNow } from "./nameMarkers";
import { DRAFT_LOOKS } from "./entities/horizontal/draft";
import { backgroundWriteFailed, optionalRead } from "./notRead";
import { imagesForTurn, notShownLine } from "./turnImages";
import { sameLine } from "./phoneFormat";
import { backSay, bringBack, heldByRemoved, heldByRemovedSay, optOutsSay, removedNamed } from "./removedContact";
import { cannotSendWords, tellTeamCannotSend } from "./sendTrouble";
import { createHash } from "node:crypto";
import { copyConversationState } from "./conversationState";
import { ownMediaById, ownPhotosLine } from "./records/media";
import { onlyAChatAttachment } from "./entities/horizontal/media";
import { UPLOAD_CAME_BY } from "./entities/horizontal/upload";
// Co-marketing from the chat, start to finish (New feature 20).
// The partner work registers its hold words when it loads (partnerWork.ts registerHoldArgs/registerHoldNote); its runs are capabilities.
import "./partnerWork";
import { closestPick, partnerPickIds, partnerPicks, partnerPicksCard, partnerPicksLines, rememberPartnerPicks } from "./partnerPicks";
import { carrySummary } from "./conversationSummary";
import { OPEN_TYPES } from "../shared/openThing";
import { attachedTurn, holdSentFiles } from "./attachedTurn";
import { answerFooter } from "./answerFooter";
import { importInBackground } from "./fileImport";
import { logDone, plainLine, type TaskKind } from "./today";
import { type ProofCheck } from "./managerWork";
import { claimTaskForProcessing, completeTask, createTask, removeTask, scheduledOf, scheduledValues, setTaskStatus, writeTask } from "./taskStore";
import { TASK } from "./entities/horizontal/task";
import { PROOF_CHECKS } from "./entities/horizontal/taskVocabulary";
import { pickFields } from "./entities/defineEntity";
import { answerOnce, oneToolCall, RefusedWrite } from "./entities/store";
import { outsideScope, withBusinessScope } from "./tenant";
import { claimHeldStep, closeHeldStep, HELD_NOT_MARKED, heldStepOf, releaseHeldStep, saveHeldStep, type HeldStep } from "./heldSteps";
import { receivedLine, stepLabel, stepLine } from "../shared/stepLabels";
import { decideSiteVideoReview, isSiteVideoReviewTask } from "./siteRoutes";
import { currentUsage, enterUsage, withUsage } from "./_core/usageScope";
import { TRPCError } from "@trpc/server";
import { executeVicTask, isVicTask } from "./vicSales";
import { z } from "zod";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { invokeLLM } from "./_core/llm";
import { outputForm, outputFormWith } from "./_core/outputForms";
import { makePicture } from "./pictureMaker";
import { platformName } from "./entities/horizontal/pageViews";
import type { Campaign, Task } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { notifyOwner } from "./_core/notification";
import { getSql, createBusiness, deleteBusinessDocument, getAllBusinesses, getBusinessById, getBusinessByUserId, getBusinessDocumentOf, getBusinessDocumentPreviews, getCallLogsByBusinessId, clearCallLogsByBusinessId, getCampaignsByBusinessId, getCustomersByBusinessId, OptOutsNotRead, optOutsNotRead, OPT_OUT_OF_ADDRESS_NOT_READ, getStrategyItems, getChatHistory, createThread, listThreads, newestThreadId, threadBelongsTo, visibleThreads, getEscalatedTasks, getActivityByBusinessId, getFeedByBusinessId, getGeoAuditReportsByBusinessId, getLeadsByBusinessId, getDeliverablesByBusinessId, getReviewResponsesByBusinessId, getReviewsByBusinessId, getReviewsWithSamples, getTasksByBusinessId, getDueScheduledActionTasks, getTasksByBusiness, getSocialPostsByBusiness, insertAiTask, getSocialConnection, insertCampaignSend, getCampaignSendsByCampaignId, insertActivityLog, insertBusinessDocument, findSameDocument, touchDocument, documentNamed, insertCallLog, insertChatMessage, insertFeedItem, insertFeedItemDirect, insertGeoAuditReport, optOutsHeldByRemoved, markFeedItemRead, markAllFeedItemsRead, updateAiTaskStatus, updateBusiness, getOpportunityById, updateOpportunity, patchFeedPreviewImage, getMediaAssetsByBusinessId } from "./db";
import { makePost, writePost } from "./posts";
import { audienceById, audienceRows, changeAudience, saveAudience } from "./audiences";
import { liveOffers } from "./offers";
import type { ArtifactPreview } from "./_core/turnPayload";
// What email_person holds and says while it waits for his yes (its hold registrations): loaded with the server.
import "./emailPerson";
// Loaded at start: its hold note shows a held text whole before the yes (New feature 92).
import { ONE_TEXT_AT_A_TIME, tooManyToText } from "./customerText";
import { contactsForSending, logOptOutsNotRead, optedOut, OPT_OUTS_NOT_READ } from "./optOuts";
import { BLANK_FORM_NOT_SAVED, isBlankFormOverStored } from "./blankFormSave";
// Its held send says who it reaches in words, not by record number (the h2e round, 10-04).
import "./outreach";
// Its held campaign says how many people it goes to and who, read at the hold (the desk, 10-10).
import "./campaignHold";
import { campaignOf, draftCampaign, editCampaign, pauseCampaign, rejectCampaign, withdrawCampaign } from "./campaigns";
import { contactRecipients, sendCampaign, type SendApproval, type SendResult } from "./campaignSend";
import { sendToContacts } from "./sendDoor";
import { reviewPageUrl } from "./reviewLinks";
import { approveReviewReply, draftReplyFor, reviewById, rewordReviewReply, SAMPLE_REFUSED } from "./reviewReplies";
import { keywordPlanBlockFor } from "./keywordPlan";
import { freezeGeoQueries, geoQueriesOf } from "./geoQueriesStore";
import { saveHours } from "./hoursSave";
import { profileForScreens } from "./profileForScreens";
import { keepGoogleReview, REVIEW_STORE } from "./entities/horizontal/reviewStores";
import { averageStars, reviewWithStars, starred } from "../shared/reviewWords";
import { sentRouter } from "./routers/sent";
import { autoActionFor, buildOpportunityBoard, rankBusinessOpportunities, recordActionOutcome, resolveGoalKey, matchStrategyItem } from "./growthLoop";
import { growthLoopEnabled } from "./growthBrain";
import { fetchGmbReviews } from "./gmb";
import { sendSms } from "./twilio";
import { endOfDay, HOW_TO_TYPE_A_DAY, resolveDueAt, formatInZone, nextWeeklyRun, isValidTimezone } from "./timezone";
import {
  buildReceptionistSystemPrompt,
  nextReceptionistReply,
  summarizeCall,
  type CallTurn,
} from "./receptionist";
import { MAX_DOCUMENT_MB, extractDocumentText, extractDocumentTextAndPages } from "./documents";
import { overLimitWhy } from "../shared/fileSize";
import { storageGetBytes, storagePut } from "./storage";
import { runGeoEngines } from "./geoEngines";
import { websiteAdditions } from "./website";
import { isSendGridConfigured, extractSubject, personalizeEmail, personalizeVisit, emailBrandFromBusiness } from "./sendgrid";
import { composeReviewRequestBody, lastServiceByCustomer } from "./routers/reviewRequests";
import { weekProblem } from "./hoursEdit";
import { reviewRequestsRouter } from "./routers/reviewRequests";
import { segmentsRouter } from "./routers/segments";
import { DEFAULT_LAPSE_DAYS, describeAudienceForCopy, filterBySegment, type SegmentCriteria } from "./segments";

/** His lapse window (Settings), the one rule for "lapsed" (night #26). */
const lapseOf = (biz: unknown): number => (biz as { winbackLapseDays?: number | null }).winbackLapseDays ?? DEFAULT_LAPSE_DAYS;
import { audienceFromArgs, audienceLabel, exclusionNote, partitionEmailable, recentDefaultSaid, selectByAudience } from "./recipientHonesty";
import { carryingTags, matchTags, tagAudience, tagNamesOf } from "./tagAudience";
import { schedulerRouter } from "./routers/scheduler";
import { onboardingRouter } from "./routers/onboarding";
import { retentionRouter } from "./routers/retention";
import { askedRouter } from "./routers/asked";
import { micrositesRouter } from "./routers/microsites";
import { draftsRouter } from "./routers/drafts";
import { voiceRouter } from "./routers/voice";
import { libraryRouter } from "./routers/library";
import { mobileRouter } from "./routers/mobileApp";
import { notesRouter } from "./routers/notes";
import { knowledgeRouter } from "./routers/knowledge";
import { customFieldsRouter } from "./routers/customFields";
import { sendingRouter } from "./routers/sending";
import { paidStrategyRouter, generateAdStrategy } from "./routers/paidStrategy";
import { soft } from "./_core/soft";
import { detectIdentityDrift, describeDrift, phoneDigits, stripDriftingSentences } from "./businessIdentity";
import { coMarketingRouter, draftOutreachToBusiness, findPartnersFor, scheduledSendStopped } from "./routers/coMarketing";
import { checkArgs, composeReply, modelFenceOpen, routerLogLine, routerModel, runToolLoop, stepsThatDidWork } from "./chatRouter";
import { directError, forCustomer } from "./directError";
import { flagTurn, recordTurn, withOwnReads, type TraceCaller } from "./chatTrace";
import { withTurn } from "./_core/turnScope";
import { withTurnTally } from "./_core/otel";
import { AI_CALL_FAILED, failedReason, unansweredBefore, RAISED as UNANSWERED_RAISED } from "./unanswered";
import { turnAllowed } from "./modelCredit";
import { noteClick } from "./nextSteps";
import { describeReading, uploadReading } from "./fileKind";
import { openWork } from "./openWork";
import { moduleForBusiness, moduleReadFor, recordsFor, toolIsAllowed, reviewAudienceFor } from "./verticalModule";
import { hydrateConversation } from "./conversationState";
import { currentThread, enterThread, threadColumn, withThread } from "./_core/threadScope";
import { QUERY_RECORDS, runQueryRecords, type QueryToolArgs } from "./records/queryTool";
import { CHANGE_RECORD, answerHeldById, execChangeRecord, opRun, scheduledChangeChecked, undoLast } from "./records/change";
import { moduleById, MODULE_ROUTERS } from "./verticals/registry";
import { anyCapability, capabilityFor, capabilityReads, onlyOnHisWords, runCapability } from "./capabilities/registry";
import { slowOf, type Capability } from "./capabilities/define";
import { countOpenReviews, markRead, openReviews, resolveReview, reviewLine } from "./reviewQueue";
import { describeScope, grantPermission, listGrants, revokeGrant } from "./standingGrants";
import { grantIsLive } from "../shared/standing";
import { STARTED_AGAIN, recentJobs, runInBackground, startAgainWith, storable, type JobOutcome } from "./jobs";
import { isResumedTurn, noteTurnThread, turnRowOf, turnState, watchTurn } from "./turnRecovery";
import { chatTurnAround, queueTurn, queuedIn, threadOfTurn, turnRunningIn } from "./queuedTurns";
import { durableSteps } from "./turnSteps";
import { liveAdd, liveDone, liveDraft, liveKey, liveMark, liveRead, liveStart, liveStepStart, liveStop, liveStopped, type LiveStep } from "./turnLive";
import { backgroundAck, backgroundLabel, startOrAsk } from "./backgroundWork";
import { carriedInto, keepAsked } from "./carriedRequest";
import { assessAccount } from "./accountState";
import { summarizeActivity } from "./activity";
import { getGrowthIntel, forceRefreshGrowthIntel, type GrowthIntelPayload } from "./growthIntel";
import { cityFromAddress, dismissMarketCard, getMarketFeed, needsRefresh, refreshMarketFeed } from "./marketFeed";
import { newsWasThrottled, resetNewsThrottleFlag } from "./marketSources";
import { resolveEntity } from "./marketEntity";
import { observationsFor } from "./observations";
import { goalShapedTitle } from "./goalShape";
import { rankMoves } from "./stepQuality";
import { composeRunReport, reportSteps } from "./runReport";
import { DEMO_PLANS, planForPreset } from "./demoPlans";
import { researchTopic, formatFindings } from "./webResearch";
import { reportSourcesFrom, briefPayloadFor } from "./researchBrief";
import { GEO_VISIBILITY_SAID } from "./entities/horizontal/readings";

/**
 * The public audit's form, held to by Claude's structured output: a written first look, with no score and no engine
 * standings, because no engine is asked about the business and the model is handed only its name, website address and
 * industry (the owner, 10-22: rule 3).
 */
const PUBLIC_GEO_AUDIT_FORM = outputForm({
  name: "public_geo_audit",
  strict: true,
  schema: {
    type: "object",
    properties: {
      reportContent: { type: "string" },
      topIssues: { type: "array", items: { type: "string" } },
      quickWins: { type: "array", items: { type: "string" } },
    },
    required: ["reportContent", "topIssues", "quickWins"],
    additionalProperties: false,
  },
});

/** The sample reviews' form, for the sites asked for (declared with two of them), held to by Claude's structured output. */
const AGGREGATED_REVIEWS_FORM = outputFormWith("aggregated_reviews", (platforms: readonly string[]) => ({
  type: "object",
  properties: {
    reviews: {
      type: "array",
      items: {
        type: "object",
        properties: {
          reviewerName: { type: "string" },
          rating: { type: "integer" },
          reviewText: { type: "string" },
          // One of the sites asked for, as the review's contract types it (G3.9): never a free word.
          platform: { type: "string", enum: platforms },
          sentiment: { type: "string" },
        },
        required: ["reviewerName", "rating", "reviewText", "platform", "sentiment"],
        additionalProperties: false,
      },
    },
  },
  required: ["reviews"],
  additionalProperties: false,
}), ["yelp", "facebook"], true);
// The cross-book read: what is MISSING across every record at once, ranked, each gap
// carrying the tool that closes it. Horizontal, and it reaches a trade's own gap finders
// through the registry rather than importing any module. See server/whatsOutstanding.ts.
import { peopleRouter } from "./routers/people";
import { refusedFor } from "./people";
import { isGbpTask, executeGbpTask } from "./goalActions/gbp";
import { gmbConnected, postGmbReviewReply, gmbFailureMessage } from "./gmb";
// The essentials pass, keyword map, crawler check, on-page frame, form-lead bridge, weekly post.
import { registerRecurringForHeldMove, registerRecurringJob } from "./recurringJobs";
import { reArm, recurrenceOf, recurrenceValues } from "./recurrence";
import { recommendGoals } from "./goalSuggestions";
import { buildMarketReport } from "./marketReport";
import { textSearchBusinesses } from "./places";
import { planStepsForGoal } from "./goalPlan";
import { SUBGOALS, crewRunnableCount, notAvailableBySavedAction, tacticsFor } from "../shared/playbooks";
import { printedText } from "../shared/printedList";
import { withTurnPayload, collectTurnPayload, readTurnPayload, setTurnMission, setTurnUser, turnUserId, addTurnPreview, addTurnCard, inTurn, takeRequestOpen } from "./_core/turnPayload";

/**
 * A LINE OF OURS ABOUT WORK JUST DONE, ONLY WHERE NO ANSWER OF CLAUDE'S CARRIES IT (the owner's #61, 10-21: a reply, then a second
 * "Drafted ..." message with another summary, then the card). Inside a chat turn or a job's message the tool's own result is
 * Claude's to say, once, and the card shows the work: no row of ours beside it. Outside one (a button on a screen), the row is
 * the only word he gets that it was done, and it is written as before.
 */
export async function feedOutsideTurn(data: Parameters<typeof insertFeedItem>[0]): Promise<Awaited<ReturnType<typeof insertFeedItem>> | null> {
  return inTurn() ? null : insertFeedItem(data);
}
import { goalStepInstruction, goalStepRoute, runGoalStepTurn, unbuiltNote } from "./goalStepTurn";
import { withoutEmDashesIn } from "../shared/noDashes";
import { startMission, getActiveMission, getMission, listMissions, listPastMissions, approveMission, abandonMission, advanceMission, missionCard, abandonActiveMission, skipMove, beginMove, editMove, addMove, removeMove, setMoveDoneByOwner, setMissionAutopilot, blockMove, resetMove, completeMoveById, movePrompt, sameMission, type MissionState } from "./missions";
import { composeGoalPlan, starterCoverage, starterMissionSeed, validateComposition } from "./planComposer";
import { saveBusiness, listSavedBusinesses, updateSavedBusiness, unsaveBusiness } from "./savedBusinesses";
import { geoOptimizations, optimizationsLine } from "./geoOptimizations";
import { canAskForReviews } from "./reviewAsk";
import { analyzeWebsite, seoReadiness } from "./website";
import { marketPositionFor } from "./marketPosition";
import { demographicsFor, nationalBaseline, describeNeighbourhood, CENSUS_ATTRIBUTION } from "./demographics";
import { resolveVertical } from "./verticals";
import { offersRouter } from "./routers/offers";
import { loyaltyRouter } from "./routers/loyalty";
import { reviewAssistRouter } from "./routers/reviewAssist";
import { autoRouter } from "./routers/auto";
import { designRouter, generateDesignAsset, redrawDesignPicture } from "./routers/design";
import { mediaRouter } from "./routers/media";
import { appointmentsRouter } from "./routers/appointments";
import { connectorsRouter } from "./routers/connectors";
import { publishPost } from "./socialPublisher";
import { notPostedHere } from "./socialConnector";
import { DRAFTED_PLATFORMS, isDraftedPlatform } from "./socialPlatforms";
import { superAdminRouter } from "./routers/superAdmin";
import { staffRouter } from "./routers/staff";
import { customerChatsRouter } from "./routers/customerChats";
import { supportChatRouter } from "./routers/supportChat";
import { supportRouter } from "./support";
import { tasksRouter as taskQueueRouter } from "./routers/tasks";
import { socialPostsRouter } from "./routers/socialPosts";
import { activityLogsRouter } from "./routers/activityLogs";
import { firstRunForBusiness } from "./firstRun";
import { streamOn } from "./oneLayer";
import { captureToneLesson } from "./voiceProfile";
import { getReadyAssets, libraryContext } from "./assetLibrary";
import {
  buildAccountContext,
  buildBusinessContext,
  buildOffersContext,
  extractJsonObject,
  industryLabel,
  locationHint,
  completePlayForAction} from "./businessContext";
import { withBrief } from "./turnBrief";
import { tilesFromMarket } from "./replyTiles";
import {
  publishToLivePage, getLivePage, type LivePageBlockKind,
} from "./livePage";
import { ACTION_AGENT, ACTION_ROUTE } from "../shared/actionAgents";
import { buildBriefingPayload, renderBriefingText } from "./briefing";
import { pendingActionsForBusiness } from "./pendingActions";
import { snapshotForBusiness } from "./snapshot";
import { flag } from "./argFlag";
import { FAIR_HOUSING_RULES } from "./fairHousing";
import { forClaude, idOf, passed, whichOne as whichRecord } from "./whichOne";
import { withDaysNotDated } from "./entities/hisDay";

/**
 * A CHAT STEP'S ANSWER NAMES ONCE WHAT IT COULD NOT DATE (the desk's ruling 11-02: with his time zone not on file "the write goes on, the
 * day said stays empty (not on file), and the write's result names it once"): the days its writes left empty, said under its words.
 */
function namingDaysNotDated<A, R extends { text: string }>(step: (a: A) => Promise<R>): (a: A) => Promise<R> {
  return async (a: A) => {
    const { out, notDated } = await withDaysNotDated(() => step(a));
    return notDated.length ? { ...out, text: `${out.text}\n\n${forClaude(notDated.join(" "))}` } : out;
  };
}
import { AUDIENCE_KEYWORDS } from "./audienceKeywords";
import { unknownForOwner, unknownRefusal } from "./unknownArgs";
import type { MicrositeDetails } from "./micrositeDetails";
import { registerHoldArgs, registerHoldNote, registerHoldRefusal } from "./holdNotes";
import { contactsNotRead, contactsRead, logContactsNotRead } from "./contactsRead";
import { namePossessive } from "../shared/possessive";
import { sameValue } from "../shared/sameValue";

// ─── Admin guard ──────────────────────────────────────────────────────────────
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
  return next({ ctx });
});

// ─── Dashboard orchestrator ──────────────────────────────────────────────────
// The shared actions' argument schemas (HORIZONTAL_TOOL_FORMS, server/horizontalForms.ts): what the one door
// (executeGoalActionHeadless) runs for the chat's tool loop, a goal step, the autopilot
// and a held step. Each action produces a visible draft following the existing
// human-in-the-loop model, so the dashboard actually DOES things instead of just claiming to.

/**
 * Canonical action → crew-agent map (source of truth for feed attribution).
 * Lives in shared/actionAgents.ts so missions and the client can attribute work
 * without importing this router. Every exec* handler must tag its feed item with
 * the agent listed there, in sync with the client's AGENT_LABELS/AGENT_ICONS.
 */
export { ACTION_AGENT };


// A risky outward action that is held for explicit UI confirmation (the gateway
// modal), rather than executed immediately. The model can never bypass this.
export type PendingConfirmation = {
  /** The waiting item it came from, when a held step stopped here: the picker closes it once it sends. */
  heldTaskId?: number;
  id: string;
  /** The numbered plan step this send came from, so the client can render the approval
   *  inside that step instead of as a second, disconnected card. */
  step?: number;
  /**
   * Which TURN produced this.
   *
   * ⚠️ Without it an approval is identified by step number alone, and step numbers repeat
   * every turn. An approval the owner never answered then binds itself to a same-numbered
   * step in a LATER plan, so they see a send attached to a step it has nothing to do with,
   * and confirming it dispatches the wrong batch of real emails. Never match a pending to
   * a plan card across different runIds.
   */
  runId?: string;
  kind: "send_campaign" | "send_review_requests" | "schedule_send" | "publish_live_page";
  title: string;
  description: string;
  campaignId?: number;
  platform?: string;
  recipients: Array<{ id: number; name: string; email: string }>;
  // schedule_send only: the context needed to create the scheduled task on confirm.
  schedule?: { goal: string; campaignType: string; dueAtISO: string; title: string; whenLabel: string };
  // publish_live_page only: the CREW-composed block held for the owner's yes. The modal
  // shows exactly this and sends it back verbatim on confirm (dashboard.approveLivePagePublish)
  //, what is read is what goes live, same contract as the review-request preview.
  livePage?: { kind: LivePageBlockKind; title: string; body: string; expiresAt?: string | null };
};
// Each orchestrator handler returns either a human note, or a pending confirmation.
type ExecResult = string | { note?: string; pending?: PendingConfirmation; /** What the model reads: the answer and its data and next steps (result.ts). */ forModel?: string };

// A ready-made prompt the owner can click to autofill the command bar.
type PromptSuggestion = { id: string; label: string; icon: string; prompt: string; category: string; reason?: string };

// The shared tools' forms are one map, HORIZONTAL_TOOL_FORMS (server/horizontalForms.ts, G3.14a).


// EXPLICIT review-request intent. Deterministic on purpose: told in prose to honour an
// instruction alongside an open-ended goal, gpt-4o-mini drops it maybe half the time -
// "ask my patients for reviews and get me more local patients" would draft an ad plan and
// silently skip the reviews. An instruction the owner actually typed is not something a
// small model gets a vote on, so the regex forces the action in when the model omits it.
// Deliberately narrow: it needs BOTH an ask-verb and the review noun, so "reply to my
// review" or "how do reviews work" don't trip it.
/**
 * How to name this business's peers in a sentence, already plural.
 *
 * `industryLabel` returns "business" for a generic industry, so appending an "s" gave
 * "local businesss" on the report card. Prefers the resolved vertical ("event & music
 * venue"), which is both correct and specific.
 */
function peerLabel(biz: { industry: string; vertical?: string | null }): string {
  const v = resolveVertical(biz as never);
  const base = v.key === "generic" ? industryLabel(biz.industry) : v.label;
  // parse-only: plural of a label we print
  return base.endsWith("s") ? base : `${base}s`;
}

// ── Live run progress (the steps and the answer as it is written) ─────
// What a turn is doing while it works is kept by server/turnLive.ts: in memory on the server
// running the turn, and on the turn's own row for any other server (Improvement 38). The
// screen reads it by the id it made for the message (getRunProgress, the stream route).

/**
 * Every tool the model calls in a turn, recorded as a step in plain words while it runs
 * (Improvement 19), and refused once the owner has pressed Stop. A tool already running when
 * Stop is pressed finishes: stopping a write halfway would leave a record half changed. The
 * refusal goes back to the model as the tool's answer, so the turn ends in a line that says so.
 */
function withSteps<A extends { tool: string; args: Record<string, unknown> }, R>(runId: string | undefined, run: (call: A) => Promise<R>): (call: A) => Promise<R | { text: string }> {
  return async (call) => {
    const idx = await liveStepStart(runId, stepLine(call.tool, call.args));
    if (idx === "stopped") {
      return { text: "STOPPED: the owner pressed Stop. Do not call any more tools. Say in one short line that you stopped because they pressed Stop, and what was already done, if anything." };
    }
    try {
      // A tool's own model calls are counted as that tool's ("chat.tool.build_website").
      const out = await withUsage({ purpose: `tool.${call.tool}` }, () => run(call));
      liveMark(runId, idx, "done");
      return out;
    } catch (e) {
      liveMark(runId, idx, "failed");
      throw e;
    }
  };
}

/** Generate campaign copy (subject/body) grounded in the business + account context.
 *  Shared by the immediate draft path and the schedule-ahead draft path so both
 *  produce identical, on-brand copy. Returns { title, content }, no DB write. */
/** His saved audiences could not be read: nothing is drafted for anyone in their place (the sweep, 10-10). */
class AudiencesNotRead extends Error {
  constructor(cause: unknown) { super("his saved audiences could not be read"); console.error(`[campaign] the saved audiences could not be read: ${(cause as Error)?.message?.split("\n")[0] ?? String(cause)}`); }
}
const AUDIENCES_NOT_READ = "Your saved audiences could not be read just now, so nothing was drafted.";

/** Map a free-text audience phrase to a real target: a SAVED segment (→ storable
 *  segmentId + copy brief) when the name matches, else a keyword → ad-hoc criteria
 *  used only to tailor the copy (no stored segment). Returns nulls for "everyone". */
export async function resolveAudience(
  biz: { id: number },
  audience?: string,
  /** A saved audience by its #id (G3.15, rule 4): the only way a saved one is chosen; a name never chooses one. */
  audienceId?: number,
): Promise<{ segmentId: number | null; brief: string | null; label: string | null; unknown?: string[] }> {
  if (audienceId != null) {
    const segs = await audienceRows(biz.id).catch((e: unknown) => { throw new AudiencesNotRead(e); });
    const saved = segs.find((s) => s.id === audienceId);
    if (!saved) return { segmentId: null, brief: null, label: null, unknown: segs.map((sg) => `${sg.name} (#${sg.id})`) };
    return { segmentId: saved.id, brief: describeAudienceForCopy(saved.criteria as SegmentCriteria), label: saved.name };
  }
  if (!audience) return { segmentId: null, brief: null, label: null };
  const a = audience.trim().toLowerCase();
  // The typed value "all" or nothing is everyone (rule 14, 10-16: no list of everyone-words).
  if (!a || a === "all") {
    return { segmentId: null, brief: null, label: null };
  }
  // 0) A keyword is its own audience, by the one rule, before any saved name it is part of ("lapsed" in "Lapsed
  // customers" took the saved audience as first made, at 30 days and never-visited included; night #26).
  const kwFirst = AUDIENCE_KEYWORDS[a];
  // READ STRICTLY (the sweep, the desk, 10-10): failed, a scheduled run drafted the campaign for every customer, and a
  // keyword's audience was saved a second time. Thrown; the caller drafts nothing. A saved audience is never chosen by its
  // name (G3.15): the names go back below with their ids.
  const segs = await audienceRows(biz.id).catch((e: unknown) => { throw new AudiencesNotRead(e); });
  // 2) Keyword → criteria, SAVED as a reusable audience.
  //
  // These used to be ad-hoc: the copy was tailored ("written for your lapsed") but the
  // campaign row kept segmentId NULL, so the send hold later resolved "all customers" -
  // a win-back written for the lapsed, queued to everyone, including the regulars it
  // apologises to for their absence. Persisting the criteria as a named segment makes
  // the audience the campaign claims the audience the send actually gets.
  const kw = AUDIENCE_KEYWORDS[a];
  if (kw) {
    const crit = kw.criteria;
    const name = kw.name;
    // The keyword's own audience, by what it was made for (G3.15): never his audience of the same name.
    const madeFor = `keyword:${a}`;
    const existing = segs.find((s) => s.madeFor === madeFor);
    // The keyword's audience made before the one rule is brought to it, so a campaign held for it goes to whom the rule says (night #26).
    if (existing && !sameValue(existing.criteria, crit)) await changeAudience(biz.id, existing.id, { criteria: crit } as never);
    const segmentId = existing?.id
      // A failed write THROWS (G8): with no segment the campaign would go to everyone.
      ?? await saveAudience(biz.id, { name, criteria: crit, madeFor });
    return { segmentId, brief: describeAudienceForCopy(crit), label: name };
  }
  // An audience that is neither a saved one nor a keyword is NOT everyone (the review of
  // 09-30): "VIPs" or "inactive" matched nothing, and the campaign was drafted for the whole
  // list without a word. The names that exist go back, so Claude picks one or asks.
  return { segmentId: null, brief: null, label: null, unknown: [...segs.map((sg) => `${sg.name} (#${sg.id}, pass audienceId)`), ...Object.keys(AUDIENCE_KEYWORDS)] };
}


/**
 * "a" or "an", for owner-facing copy.
 *
 * The crew was writing "I drafted a email campaign" and "Drafted a instagram post". It is a
 * small thing that reads as carelessness in the one place carelessness is expensive: the
 * owner forwards these lines to staff, and a tool that can't write English is not a tool
 * they trust to write their marketing.
 */
export function article(word: string): string {
  // parse-only: a or an, grammar of a word we print
  return /^[aeiou]/i.test((word || "").trim()) ? "an" : "a";
}

/**
 * Name a campaign after what it's FOR.
 *
 * Every campaign used to be called "EMAIL Campaign, 26/7/2026". Draft three in one session
 *, which the crew routinely does, and the owner is left with three identically-named rows
 * and no way to tell which is the Early Bird promo and which is the jam sessions, short of
 * opening each one. A list you have to open to read is not a list.
 *
 * The goal text comes from the plan, so it is already in the owner's vocabulary. We only
 * tidy it: strip a leading verb ("promote…", "launch…") since the type already says what
 * this is, cap the length, and keep a short date suffix for ordering.
 *
 * ⚠️ THE SUFFIX IS THE EVENT'S DATE WHEN CLAUDE PASSES ONE, not today's.
 *
 * It was written as an ordering aid, but nobody reads it that way. An email about a comedy
 * night on the 27th arrived titled "…Stand-Up Comedy Night, 22 Aug", and 22 August was
 * simply the day it was drafted. Every reader takes the date at the end of an event's name
 * to be the event's date, so the honest fix is to make it one. Ordering is unharmed:
 * upcoming events sort by when they happen, which is the order that matters anyway.
 *
 * The locale is pinned because this server's locale is not the reader's, and an unpinned
 * formatter silently renders a different string in production than it does here.
 */
/** The event's day Claude typed for a campaign, as noon UTC of that day; null when it is not a real day. */
export function eventDayOf(eventDate: string | null | undefined): Date | null {
  // parse-only: a year-month-day's digits, and a real day ("2026-9-18" counts; "2026-02-30" does not).
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(eventDate ?? "").trim());
  const when = ymd ? new Date(Date.UTC(+ymd[1], +ymd[2] - 1, +ymd[3], 12)) : null;
  return when && when.getUTCMonth() === +ymd![2] - 1 && when.getUTCDate() === +ymd![3] ? when : null;
}

/**
 * AN EVENT DAY HE GAVE THAT IS NOT UNDERSTOOD DRAFTS NOTHING (the desk, 10-10): the campaign's title was stamped
 * with TODAY's date in its place, with no word. "" when the day is a real one or none was given (the stamp is
 * then today's date, as before); else what he reads, with the form and the call again for Claude alone.
 */
export function eventDayRefusal(eventDate: string | null | undefined, tool: string): string {
  const said = String(eventDate ?? "").trim();
  if (!said || eventDayOf(said)) return "";
  return `Nothing was drafted: the event's day could not be understood.\n\n`
    + forClaude(`eventDate came as "${said.slice(0, 80)}". Pass the day as YYYY-MM-DD (${HOW_TO_TYPE_A_DAY}); when what he said is not one day, ask him. Then call ${tool} again now with the same arguments and that eventDate; leave eventDate out only when the campaign is for no particular day.`);
}

export function campaignTitle(
  campaignType: string,
  goal: string,
  /** The event's date as Claude typed it (create_campaign `eventDate`, ISO "2026-09-18", its
   *  read as year-month-day digits). No code reads the goal or the drafted copy for a date (the
   *  owner, 10-05): with none passed, the stamp is today's date. */
  eventDate?: string | null,
  /** His time zone: with no event day, the stamp is TODAY IN HIS ZONE (the test lane's night run, 10-13: a campaign made at
   *  9:06 PM Pacific on Oct 13 was named "14 Oct", the server's UTC day). */
  tz?: string | null,
): string {
  // The goal as Claude wrote it (create_campaign's `goal` is the subject: "Open decks night").
  // No word list strips verbs from it (the hardcoding audit, 10-05).
  const cleaned = (goal || "")
    .trim()
    // parse-only: whitespace / typography
    .replace(/\s+/g, " ")
    // parse-only: trailing punctuation of Claude's goal for a title
    .replace(/[.!?]+$/, "");

  const when = eventDayOf(eventDate);
  const day = when
    ? when.toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "UTC" })
    : new Date().toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: safeZone(tz) });
  // The date is a stamp after a middle dot: no em dash in a title the owner reads.
  if (!cleaned) return `${campaignType.toUpperCase()} campaign · ${day}`;

  const subject = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  const trimmed = subject.length > 60 ? `${subject.slice(0, 57).trimEnd()}…` : subject;
  return `${trimmed} · ${day}`;
}

export async function buildCampaignCopy(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  args: { campaignType: "email" | "sms" | "social"; goal: string; audienceBrief?: string | null; eventDate?: string | null },
  /** The turn's shared brief, so this campaign states the same facts as the flyer and the
   *  landing page built alongside it. Optional, this is also called outside a turn. */
  brief = "",
): Promise<{ title: string; content: string }> {
  const typeDescriptions = {
    email: "a professional email campaign (subject line + body, ~150 words)",
    sms: "a concise SMS message (under 160 characters)",
    social: "an engaging social media post (2-3 sentences with a call to action)",
  };
  const [accountContext, activeOffers, kwPlan] = await Promise.all([buildAccountContext(biz), liveOffers(biz.id), keywordPlanBlockFor(biz.id)]);
  const offersBlock = buildOffersContext(activeOffers as any);
  const prompt = `You are a marketing expert for ${biz.name}, a ${industryLabel(biz.industry)} business.
${buildBusinessContext(biz)}

${accountContext}
${offersBlock ? `\n${offersBlock}\nIf this campaign is about a promotion, feature the relevant ACTIVE offer above with its exact terms. Never invent an offer that isn't listed.\n` : ""}
Use the ACCOUNT KNOWLEDGE above when it's relevant: if recent callers or reviewers have been asking about or mentioning a service, concern, or topic that fits this campaign, reflect it naturally (e.g. address a common question, echo positive review themes). Only use what is actually there, never invent calls, reviews, or quotes.
${kwPlan ? `\n${kwPlan}\n` : ""}
Create ${typeDescriptions[args.campaignType]} for the goal: "${args.goal}".
Make it warm, professional, and specific to the ${industryLabel(biz.industry)} industry.
Sign off as ${biz.name}. Use ONLY the real contact details above, never bracketed placeholders.
${args.campaignType === "email" ? "Format: Subject: [subject]\\n\\n[body]. Begin the body with a greeting using the EXACT literal token {customer_name} (e.g. \"Hi {customer_name},\"). It is the ONLY placeholder allowed and is replaced with each recipient's real name at send time. NEVER invent other placeholders like [First Name] or [Recipient Name]." : ""}${args.audienceBrief ? `\n\nAUDIENCE. This goes ONLY to a specific segment: ${args.audienceBrief}. Write the ENTIRE message (subject, hook, tone, call to action) for THEM specifically. It should read noticeably differently than the same message sent to a general list.` : ""}
Write the final copy ready to send.`;
  const response = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You are an expert marketing copywriter." },
      { role: "user", content: withBrief(prompt, brief) },
    ],
  });
  const content = String(response.choices[0]?.message?.content ?? "").trim();
  if (!content) throw new Error("The campaign was not written: the AI returned no text.");
  const title = campaignTitle(args.campaignType, args.goal, args.eventDate, biz.timezone);
  return { title, content };
}

/**
 * Draft a campaign AHEAD of a scheduled send and park it as status="scheduled".
 * The owner can review/edit the copy in the Marketer before `due`; the scheduler
 * then sends/activates THIS exact draft (no regeneration). Returns the new id.
 */
async function draftScheduledCampaign(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  args: { campaignType: "email" | "sms" | "social"; goal: string; audience?: string; audienceId?: number; eventDate?: string },
  due: Date,
): Promise<number> {
  const dayRefused = eventDayRefusal(args.eventDate, "schedule_action");
  if (dayRefused) throw new Error(dayRefused.replace("Nothing was drafted", "Not scheduled"));
  let segmentId: number | null, brief: string | null, textReach: number | null;
  try {
    const resolved = await resolveAudience(biz, args.audience, args.audienceId);
    // An audience asked for that is not his is never everyone (G3.15): nothing is scheduled in its place.
    if (resolved.unknown) throw new Error(`Not scheduled: who it is for is not one of his audiences. His audiences: ${resolved.unknown.join("; ")}. Nothing was drafted.`);
    ({ segmentId, brief } = resolved);
    textReach = args.campaignType === "sms" ? await textAudienceSize(biz, segmentId) : 0;
  } catch (e) {
    if (e instanceof AudiencesNotRead) throw new Error("Not scheduled: your saved audiences could not be read just now. Nothing was drafted.");
    throw e;
  }
  if (textReach == null) throw new Error(`Not scheduled: ${OPT_OUTS_NOT_READ}.`);
  if (tooManyToText(textReach)) throw new Error(`Not scheduled. ${ONE_TEXT_AT_A_TIME}`);
  const { title, content } = await buildCampaignCopy(biz, { ...args, audienceBrief: brief });
  return draftCampaign(biz.id, { name: title, channel: args.campaignType, words: content, segmentId, goal: args.goal, scheduledFor: due });
}

/**
 * How many of his customers a text campaign to this audience would reach: those with a phone who
 * take texts. Null when who takes texts could not be read: that is never counted as nobody (the
 * desk, 10-10), and the caller refuses.
 */
async function textAudienceSize(biz: { id: number; winbackLapseDays?: number | null }, segmentId: number | null): Promise<number | null> {
  const businessId = biz.id;
  let all: Array<{ phone?: string | null; optInSms?: boolean | null }>;
  try { all = await contactsForSending(businessId); } catch (e) { logOptOutsNotRead("a text campaign's reach", businessId, e); return null; }
  const roster = all.filter((c) => (c.phone ?? "").trim() && c.optInSms !== false);
  if (segmentId == null) return roster.length;
  const seg = (await audienceRows(businessId).catch((e: unknown) => { throw new AudiencesNotRead(e); })).find((s) => s.id === segmentId);
  return seg ? filterBySegment(roster as never, seg.criteria as SegmentCriteria, lapseOf(biz)).length : roster.length;
}

/**
 * The saved audience for his own tags (Flow 6, 10-06), found or made, and what it reaches. Refused,
 * with the tags on file, when a tag Claude passed is on no contact: nothing is drafted for everyone
 * in its place.
 */
async function tagSegment(
  biz: { id: number },
  asked: string[],
): Promise<{ refused: string } | { segmentId: number | null; brief: string; label: string; unknown?: undefined; reach: string }> {
  // His contacts unread are never "no contact is tagged" (the sweep, 10-10).
  const read = await getCustomersByBusinessId(biz.id).catch((e: unknown) => { console.error(`[campaign] biz=${biz.id}: his contacts could not be read for the tags: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`); return null; });
  if (!read) return { refused: "Your contacts could not be read just now, so who carries those tags is not known and nothing was drafted." };
  const roster = read as Array<{ tags?: unknown; email?: string | null; optInEmail?: boolean | null; name: string }>;
  const { found, missing, onFile } = matchTags(asked, roster);
  if (missing.length) {
    return { refused: `Not drafted: no contact is tagged ${missing.map((t) => `"${t}"`).join(" or ")}.\n\n`
      + forClaude(onFile.length
        ? `The tags his contacts carry: ${onFile.map((t) => `"${t}"`).join(", ")}. Call create_campaign again with tags set to the ones his words mean, or with audience; if none fits, ask him who it is for.`
        : "None of his contacts carries a tag yet; change_record kind contact, op tag puts one on.") };
  }
  const { name, criteria } = tagAudience(asked, found);
  const segs = await audienceRows(biz.id)
    .catch((e) => { console.error(`[campaign] biz=${biz.id}: the audiences could not be read: ${(e as Error)?.message}`); return null; });
  if (!segs) return { refused: AUDIENCES_NOT_READ };
  // The tags' own audience, by what it was made for (G3.15): the tags it holds, sorted; never his audience of the same name.
  const madeFor = `tags:${[...found].map((t) => t.trim().toLowerCase()).sort().join(",")}`.slice(0, 160);
  const existing = segs.find((sg) => sg.madeFor === madeFor);
  const segmentId = existing
    ? (sameValue(existing.criteria, criteria) ? existing.id : (await changeAudience(biz.id, existing.id, { criteria }).then(() => existing.id)))
    // A failed write THROWS (G8): with no segment, or its old rule, the campaign would go to the wrong people.
    : await saveAudience(biz.id, { name, criteria, madeFor });
  const carrying = carryingTags(roster, found);
  const part = partitionEmailable(carrying as never);
  const reach = `${carrying.length} ${carrying.length === 1 ? "contact carries" : "contacts carry"} that tag; ${part.sendable.length} can be emailed.`;
  return { segmentId, brief: describeAudienceForCopy(criteria), label: `contacts tagged ${asked.map((t) => `"${t}"`).join(" or ")}`, reach };
}

export async function execCreateCampaign(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  args: { campaignType: "email" | "sms" | "social"; goal: string; audience?: string; audienceId?: number; tags?: string[] | string; eventDate?: string },
  /** `brief` is the TURN's shared brief (see server/turnBrief.ts), not to be confused with
   *  the audience brief below, which describes who this goes to rather than what it says. */
  opts?: { silent?: boolean; brief?: string },
): Promise<string> {
  const dayRefused = eventDayRefusal(args.eventDate, "create_campaign");
  if (dayRefused) return dayRefused;
  // Who it is for is Claude's typed `audience`; no pattern reads the owner's words for it (Improvement 34).
  const audience = args.audience ?? undefined;
  const asked = tagNamesOf(args.tags);
  // HIS OWN TAGS (Flow 6, 10-06): the contacts carrying any tag Claude passed, saved as an audience
  // so the send is held for the same people. A tag no contact carries drafts nothing.
  const byTags = asked.length ? await tagSegment(biz, asked) : null;
  if (byTags && "refused" in byTags) return byTags.refused;
  let resolved: Awaited<ReturnType<typeof resolveAudience>> | Exclude<typeof byTags, null | { refused: string }>;
  let textReach: number | null;
  try {
    resolved = byTags ?? await resolveAudience(biz, audience, args.audienceId);
    if (byTags && (args.audienceId != null || (audience && (await resolveAudience(biz, audience)).segmentId != null))) {
      return `Not drafted: it was given both an audience ("${(audience ?? `#${args.audienceId}`).trim()}") and tags (${asked.join(", ")}).\n\n${forClaude("create_campaign takes one of audience or tags; pass the one his words mean.")}`;
    }
    // A text to a crowd is refused here, by how many it would reach (never a blast; ONE_TEXT_AT_A_TIME).
    textReach = args.campaignType === "sms" ? await textAudienceSize(biz, resolved.segmentId) : 0;
  } catch (e) {
    if (e instanceof AudiencesNotRead) return AUDIENCES_NOT_READ;
    throw e;
  }
  const { segmentId, brief, label, unknown } = resolved;
  // Asked for an audience we do not have, in the owner's own turn: nothing is drafted for
  // everyone in its place. (A scheduled run has nobody to ask and keeps its old behaviour.)
  if (textReach == null) return `Not drafted: ${OPT_OUTS_NOT_READ}.`;
  if (tooManyToText(textReach)) {
    console.log(`[Orchestrator] create_campaign refused: an SMS campaign would reach more than one person`);
    return `Not drafted. ${ONE_TEXT_AT_A_TIME} To text one customer, name them.`;
  }
  if (unknown && !opts?.silent) {
    return `Not drafted: there is no audience called "${String(audience).trim()}". The audiences are: ${unknown.join(", ")}. Call create_campaign again with one of those, or with no audience when they mean everyone; if you cannot tell which they mean, ask them.`;
  }

  // Don't draft the same campaign twice in one sitting.
  //
  // The crew drafted "promote bi-weekly jam sessions" on two consecutive turns, leaving the
  // owner two identical unsent drafts to compare and delete. An unsent draft is unfinished
  // work sitting in their queue, so duplicating one actively costs them time, and worse,
  // risks the same message going out to the same people twice.
  //
  // Scoped to drafts from the last hour: re-drafting the same promo next week is a
  // legitimate thing to want, and this must not block it.
  const recent = await getCampaignsByBusinessId(biz.id);
  // parse-only: whole-goal equality, punctuation and case aside (a double draft)
  const key = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const dupe = recent.find(
    (c) =>
      c.status === "draft" &&
      c.campaignType === args.campaignType &&
      key(c.goal ?? "") === key(args.goal) &&
      new Date(c.createdAt as unknown as string).getTime() > hourAgo,
  );
  if (dupe) {
    console.log(`[Orchestrator] create_campaign skipped, an unsent draft for "${args.goal}" already exists (#${dupe.id})`);
    return `You've already got an unsent ${args.campaignType.toUpperCase()} draft for that, "${dupe.title}". I've left it alone rather than making a second one; open the Marketer to review or send it.`
      + `\n\n${forClaude(`that draft is campaign #${dupe.id}; send_campaign takes campaignId: ${dupe.id}.`)}`;
  }

  const { title, content } = await buildCampaignCopy(biz, { ...args, audienceBrief: brief }, opts?.brief);
  const campaignId = await draftCampaign(biz.id, { name: title, channel: args.campaignType, words: content, segmentId, goal: args.goal });
  const forWhom = label ? ` for your ${label}` : "";
  // THE DRAFT IS SHOWN WHERE HE ASKED FOR IT (the test lane's Flow 6, 10-14: its copy was on no screen, and only a reply that
  // pasted it showed it). A draft card with the words as written; nothing has been sent.
  if (!opts?.silent) {
    const said = ({ email: "Email", sms: "Text", social: "Social" } as Record<string, string>)[args.campaignType] ?? "A";
    addTurnCard({ kind: "draft", look: DRAFT_LOOKS.email, title, subtitle: `${said} campaign${forWhom}, a draft`, body: content,
      wordCount: content.split(" ").filter(Boolean).length, note: "Nothing has been sent." });
  }
  if (!opts?.silent) {
    // The draft as stored (rule 5): its name and channel read back from the campaign's store.
    const kept = await campaignOf(biz.id, campaignId);
    // rule4-ok: the campaign's channel: as kept, else as asked in this call (one fact)
    const channel = String((kept as { channel?: string | null } | undefined)?.channel ?? args.campaignType);
    await feedOutsideTurn({
      businessId: biz.id,
      feedType: "campaign_draft",
      agentType: "marketer",
      content: `✍️ Your Marketer drafted ${article(channel)} ${channel.toUpperCase()} campaign${forWhom}: "${(kept as { name?: string | null; title?: string | null } | undefined)?.name ?? (kept as { title?: string | null } | undefined)?.title ?? title}".`,
      // Deep-link opens the draft AND highlights the Audience selector, so changing who
      // it's for (which rewrites the copy) is one click away.
      metadata: { campaignType: args.campaignType, campaignId, link: `/marketer?focus=${campaignId}&audience=1`, cta: "Review & set audience" },
    });
  }
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "campaign_generated", details: `Orchestrator drafted ${args.campaignType} campaign${forWhom}: "${title}"`,
  }).catch((e) => backgroundWriteFailed("the activity log line (campaign_generated)", e));
  // AN AUDIENCE OF NOBODY IS SAID (the test lane on night #26: "your Lapsed customers" drafted with 0 people in it, and
  // nothing said). Who is in it now, by the one rule; the count only when it is nobody, or nobody it can reach.
  const nobodyNote = byTags || segmentId == null ? "" : await (async () => {
    const seg = await audienceById(biz.id, segmentId);
    if (!seg) return "";
    const inIt = filterBySegment(await getCustomersByBusinessId(biz.id) as never, seg.criteria as SegmentCriteria, lapseOf(biz));
    if (!inIt.length) return ` Right now nobody is in your ${label}, so it would go to no one.`;
    if (args.campaignType === "email" && !partitionEmailable(inIt as never).sendable.length) return ` Right now none of the ${inIt.length} in your ${label} can take email, so it would go to no one.`;
    return "";
  })().catch(() => " Who is in that audience could not be read just now.");
  const audienceNote = byTags
    ? ` ${byTags.reach}`
    : label
    ? `${nobodyNote} It's written for your ${label}, want a different audience? Open it and change it at the top (it'll rewrite for them).`
    : ` Want to send it to a specific group? Open it and pick an audience at the top.`;
  return `Done. I drafted ${article(args.campaignType)} ${args.campaignType} campaign${forWhom} for "${args.goal}".${audienceNote}`
    + `\n\n${forClaude(`the draft is campaign #${campaignId}; send_campaign takes campaignId: ${campaignId}.`)}`;
}

/** Generate (or regenerate) an image for an EXISTING post: the orchestrator's
 *  dedicated "add/regenerate an image for the post" action. The post Claude names by
 *  its #id; with none, nothing is drawn and the posts are listed for Claude. */
export async function execGeneratePostImage(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  args: { postId?: number | string },
): Promise<string> {
  const posts = await getSocialPostsByBusiness(biz.id);
  if (posts.length === 0) {
    return "You don't have any social posts yet. Ask me to draft one first, then I can generate an image for it.";
  }
  // The post Claude named by its #id, and no other (the audit, 10-05: it took the newest post).
  const id = idOf(args.postId);
  const post = id != null ? posts.find((p) => p.id === id) : undefined;
  if (!post) {
    return whichRecord({
      tool: "generate_post_image", arg: "postId", what: "post", done: "drawn",
      // parse-only: our own #id format
      unknown: passed(args.postId) ? `There is no post #${String(args.postId).replace(/^#/, "").trim()}.` : undefined,
      // parse-only: whitespace in a line shown
      candidates: [...posts].sort((a, b) => b.id - a.id).map((p) => ({ id: p.id, line: `${p.platform} ${p.status}: "${(p.content ?? "").replace(/\s+/g, " ").slice(0, 60)}"` })),
    });
  }

  // The one picture maker (Improvement 5): the same prompt as a post made. A failure throws its error.
  const { url } = await makePicture(biz as never, { use: "post", theme: post.content, platform: post.platform });
  await writePost(biz.id, post.id, { imageUrl: url }, { op: "picture" });

  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: "social",
    content: `🎨 Generated a fresh image for your ${post.platform} post.`,
    metadata: { platform: post.platform, postId: post.id, link: `/social-media?focus=${post.id}`, cta: "View post" },
  });
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "post_image_generated", details: `Generated image for social post #${post.id}`,
  }).catch((e) => backgroundWriteFailed("the activity log line (post_image_generated)", e));
  // The new picture, shown: on the reply's card and (by the conversation) in the panel.
  // This said "Open the Social Media tab to see it", a page the owner never goes to.
  await writePost(biz.id, post.id, { imagePending: false }).catch((e) => backgroundWriteFailed("clearing the post's picture-pending flag", e));
  addTurnPreview({
    kind: "social_post", id: post.id, title: `${post.platform} post`, text: post.content,
    imageUrl: url, imagePending: false, link: `${ACTION_ROUTE.create_social_post}?focus=${post.id}`,
  });
  return `New picture on your ${post.platform} post. Nothing is posted.\n\n${forClaude(`post_social with postId ${post.id} queues it, now or at the time he names; generate_post_image with postId ${post.id} draws another.`)}`;
}

// Design Studio via the command bar. assetType is guaranteed present by the time we
// get here (the orchestrator either extracts it or asks via the picker first).
export async function execCreateDesign(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  _userId: number,
  args: { assetType?: "flyer" | "poster" | "menu" | "business_card" | "table_tent" | "brochure"; topic: string; mediaIds?: Array<number | string> },
  /** The turn's shared brief, see server/turnBrief.ts. */
  brief = "",
): Promise<string> {
  // The kind is his to say (BUILD-1031 rule 4, the desk's ruling 10-30): none passed is asked, never taken as a flyer.
  if (!args.assetType) return `Which kind should it be: a flyer, a poster, a menu, a business card, a table tent or a brochure? Nothing was made yet.\n\n${forClaude("create_design takes assetType from his words; call again with it.")}`;
  const assetType = args.assetType;
  // His own photos by #id (New feature 23): the design uses them, the first on the cover.
  const asked = (args.mediaIds ?? []).filter((x) => String(x ?? "").trim());
  const found = await Promise.all(asked.map((id) => ownMediaById(biz.id, id)));
  // On a design (public): a private photo by its public copy (photoPublic.ts), made now the first time.
  const { publicUrlsFor } = await import("./photoPublic");
  const pictures = (await publicUrlsFor(biz.id, found.filter((m): m is NonNullable<typeof m> => !!m && m.kind === "photo") as never)).urls;
  // parse-only: our own #id format
  const missing = asked.filter((_, i) => !found[i] || found[i]!.kind !== "photo").map((x) => `#${String(x).replace(/^#/, "")}`);
  const asset: any = await generateDesignAsset(biz, assetType, args.topic, brief, { pictures });
  const label = assetType.replace("_", " ");
  addTurnPreview({
    kind: "design", id: asset?.id, title: asset?.title ?? label,
    imageUrl: asset?.imageUrl ?? null,
    // ⚠️ ACTION_ROUTE, not a hand-typed path. I guessed "/design-studio" from the sidebar
    // label and the button 404'd, the route is "/design". The map is the source of truth
    // precisely so a link cannot be invented.
    link: asset?.id ? `${ACTION_ROUTE.create_design}?focus=${asset.id}` : ACTION_ROUTE.create_design,
  });
  // Say which picture it carries: a newly drawn one, or the brand photo when drawing failed.
  const picture = assetType === "business_card" ? ""
    // A brochure is made from his own pictures and his description (New feature 3).
    : assetType === "brochure" ? (asset?.pictureDrawn ? " with a newly drawn cover picture (you have no photos on file yet)" : asset?.imageUrl ? " from your own pictures and your description" : " from your description")
    : asset?.pictureDrawn ? " with a newly drawn picture" : asset?.imageUrl ? " with your brand photo (a new picture could not be drawn this time)" : "";
  // parse-only: our own #id format
  const own = pictures.length ? ` with your photo${pictures.length === 1 ? "" : "s"} ${asked.filter((_, i) => found[i] && found[i]!.kind === "photo").map((x) => `#${String(x).replace(/^#/, "")}`).join(", ")}` : "";
  const notFound = missing.length ? ` ${missing.join(", ")} ${missing.length === 1 ? "is not a photo" : "are not photos"} in your library, so ${missing.length === 1 ? "it was" : "they were"} left out.` : "";
  return `🎨 Designed a ${label}${asset?.title ? `, "${asset.title}"` : ""}${own || picture}.${notFound}`
    + (asset?.id ? `\n\n${forClaude(`this is design #${asset.id}; change_design_picture with designId ${asset.id} draws a different picture.`)}` : "");
}

export async function execChangeDesignPicture(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  _userId: number,
  args: { designId?: number | string; instruction?: string },
): Promise<string> {
  // The design's #id as Claude typed it, a number or its digits (its form takes both, horizontalForms.ts).
  const designId = Number(args.designId);
  const made = await redrawDesignPicture(biz, Number.isInteger(designId) && designId > 0 ? designId : null, (args.instruction ?? "").trim());
  if (!made) return `There is no flyer or poster on file yet. Nothing was changed.\n\n${forClaude("create_design makes one.")}`;
  const asset: any = made.asset;
  // rule4-ok: the word for a design whose type is not on file, said in a sentence; no value is kept
  const label = String(asset?.assetType ?? "design").replace("_", " ");
  addTurnPreview({
    kind: "design", id: asset?.id, title: asset?.title ?? label,
    imageUrl: asset?.imageUrl ?? null,
    link: asset?.id ? `${ACTION_ROUTE.create_design}?focus=${asset.id}` : ACTION_ROUTE.create_design,
  });
  return made.drawn
    ? `🎨 New picture on your ${label}${asset?.title ? ` "${asset.title}"` : ""}. The earlier version is kept in Design.`
    : `I could not draw a new picture just now, so the ${label} keeps its picture. Try again in a minute.`;
}

// Paid ad plan via the command bar. goal is guaranteed present by the time we get
// here (extracted or asked via the picker first).
export async function execCreateAdPlan(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  _userId: number,
  args: { goal?: "foot_traffic" | "leads" | "event" | "awareness"; focus: string },
  /** The turn's shared brief, see server/turnBrief.ts. */
  brief = "",
): Promise<string> {
  // The goal is his to say (BUILD-1031 rule 4, the desk's ruling 10-30): none passed is asked, never taken as leads.
  if (!args.goal) return `What should the ads do: bring people in, bring in leads, fill an event, or make you known? Nothing was drafted yet.\n\n${forClaude("create_ad_plan takes goal from his words; call again with it.")}`;
  const goal = args.goal;
  const strategy: any = await generateAdStrategy(biz, goal, args.focus, brief);
  return `📣 Drafted a paid-ads plan${strategy?.name ? `, "${strategy.name}"` : ""} (${goal.replace("_", " ")}). Open Paid Ads to review the targeting, creatives, budget & duration, then run it on your ad account.`;
}

export async function execCreateSocialPost(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  args: { platform: string; request: string; mediaId?: number | string },
  /** `brief` is the turn's shared brief, see server/turnBrief.ts. */
  opts?: { silent?: boolean; brief?: string },
): Promise<string> {
  const asked = String(args.platform ?? "").trim().toLowerCase();
  const notHere = notPostedHere(asked);
  if (notHere) return `Nothing was drafted. ${forClaude(notHere)}`;
  if (!isDraftedPlatform(asked)) return `Nothing was drafted. ${forClaude(`platform came as ${JSON.stringify(args.platform ?? null)}; a post is drafted for ${DRAFTED_PLATFORMS.join(", ")}. Ask him which, offering only those.`)}`;
  const platform = asked;
  const [accountContext, kwPlan] = await Promise.all([buildAccountContext(biz), keywordPlanBlockFor(biz.id)]);
  // The Brain's asset library (B2): real footage as context. The post's picture is one of his
  // own only when Claude names it by #id (New feature 23); no word overlap picks one.
  const libraryAssets = await getReadyAssets(biz.id);
  const libraryBlock = libraryContext(libraryAssets);
  const named = args.mediaId != null && String(args.mediaId).trim() !== "";
  const matchedAsset = named ? await ownMediaById(biz.id, args.mediaId) : null;
  // A post is public: its picture is the photo's public copy (photoPublic.ts), made now the first time; none when it cannot be.
  const matchedUrl = matchedAsset ? await (await import("./photoPublic")).publicUrlFor(biz.id, matchedAsset as never) : null;
  // parse-only: our own #id format
  const noSuchMedia = named && !matchedAsset ? `There is no photo or video #${String(args.mediaId).replace(/^#/, "")} in your library, so a picture is being drawn instead.` : "";
  const ownLine = matchedAsset ? "" : await ownPhotosLine(biz.id);
  const prompt = `You are a social media expert for ${biz.name}, a ${industryLabel(biz.industry)} business.
${buildBusinessContext(biz)}

${accountContext}
${libraryBlock ? `\n${libraryBlock}\n` : ""}
Use the ACCOUNT KNOWLEDGE above when relevant, echo themes from recent positive reviews or common caller questions if they fit the post. Only use what is actually there; never invent reviews, calls, or quotes.
${kwPlan ? `\n${kwPlan}\n` : ""}
Write a ${args.platform} post about: "${args.request}".
Make it on-brand and specific. Use ONLY real details above, no placeholders. NEVER write an address, a date, a time, a price or a phone number that is not in the details above or in the owner's request: live, a post announced "our new location at 100 Main St" and "10 AM - 2 PM" that nobody said. Leave a detail out rather than invent it. Write only the final post text.`;
  const response = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You are an expert social media copywriter." },
      { role: "user", content: withBrief(prompt, opts?.brief ?? "") },
    ],
  });
  const content = (response.choices[0]?.message?.content as string) ?? `Check out ${biz.name}!`;
  const post = await makePost(biz.id, {
    platform, content,
    imageUrl: matchedUrl && "url" in matchedUrl ? matchedUrl.url : null,
    imagePending: !matchedAsset,
    status: "draft", requestedBy: "AI Orchestrator",
  });
  // The reply's handle for this post, kept BY REFERENCE. When the picture lands before
  // the reply is persisted, the persisted copy already carries it; when it lands after,
  // patchFeedPreviewImage writes it onto the row, and again at 5, 20 and 60 seconds,
  // because on the live account the one write found no row yet and the conversation
  // said "still drawing the picture" about a picture that existed (bug 27). The feed
  // read fills any handle still pending from the post row itself, as the floor.
  const preview: ArtifactPreview = {
    kind: "social_post", id: post.id, title: `${args.platform} post`, text: content,
    imageUrl: matchedUrl && "url" in matchedUrl ? matchedUrl.url : null,
    imagePending: !matchedAsset, link: `${ACTION_ROUTE.create_social_post}?focus=${post.id}`,
  };
  if (!matchedAsset) {
    // Generate a matching image in the background, update the post once ready.
    // imagePending flips false when done (or on failure) so the card can show a
    // "Generating…" state meanwhile instead of a blank placeholder.
    makePicture(biz as never, { use: "post", theme: args.request || content, platform: args.platform })
      .then(async ({ url }) => {
        preview.imageUrl = url;
        preview.imagePending = false;
        await writePost(biz.id, post.id, { imageUrl: url, imagePending: false }, { op: "picture" });
        await patchPreviewUntilItLands(biz.id, post.id, url);
      })
      // A failed picture is said in his feed with its error (the owner, 10-05); the post keeps no picture.
      .catch(async (e: any) => {
        preview.imagePending = false;
        await writePost(biz.id, post.id, { imagePending: false }).catch((e) => backgroundWriteFailed("clearing the post's picture-pending flag", e));
        await patchPreviewUntilItLands(biz.id, post.id, null);
        await insertFeedItem({ businessId: biz.id, feedType: "task_update", agentType: "social", content: `The picture for your ${args.platform} post was not made: ${String(e?.message ?? e).slice(0, 300)}`, metadata: { link: `/social-media?focus=${post.id}`, cta: "View post" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      });
  }
  if (!opts?.silent) {
    await feedOutsideTurn({
      businessId: biz.id, feedType: "task_update", agentType: "social",
      content: `✍️ Drafted ${article(platformName(args.platform))} ${platformName(args.platform)} post.`,
      metadata: { platform: args.platform, postId: post.id, link: `/social-media?focus=${post.id}`, cta: "Review & approve" },
    });
  }
  // Show it in the reply rather than describing where it lives. The image is still being
  // generated at this point, so the card renders the copy now and the picture when it lands.
  addTurnPreview(preview);
  // The words in the reply, not a sentence about where the words are. "Done, I drafted
  // an instagram post" was the whole answer on the phone, which reads text and nothing
  // else, and on the web the owner opened the card to find "generating" for good.
  return [
    `Drafted ${article(platformName(args.platform))} ${platformName(args.platform)} post:`,
    "",
    content.trim(),
    "",
    matchedAsset
      ? `With your own ${(matchedAsset as { kind?: string }).kind === "video" ? "video" : "photo"} #${(matchedAsset as { id: number }).id}. Nothing is posted.`
      : [noSuchMedia, `The picture is being made and lands on this card in a moment; it is also under Library, Posts. Nothing is posted.`, ownLine].filter(Boolean).join(" "),
    "",
    // The question the owner asked for: a drafted post ends with WHEN, not with "check
    // back". Claude asks it in its own words; both answers go through post_social.
    ...(post?.id ? [forClaude(`the draft is post #${post.id} and nothing posts until he says when; post_social with postId: ${post.id} and when (now, or the time he names) queues it; generate_post_image takes postId: ${post.id}.`)] : []),
  ].join("\n");
}

/**
 * The landed picture, written onto the reply's preview; retried while the reply's row is
 * not there yet. Four tries over a minute and a half, then it is left to the feed read,
 * which fills a pending handle from the post row (db.ts, hydratePendingPreviews).
 */
async function patchPreviewUntilItLands(businessId: number, postId: number, url: string | null): Promise<void> {
  for (const wait of [0, 5_000, 20_000, 60_000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const n = await patchFeedPreviewImage(businessId, "social_post", postId, url)
      .catch((e) => { console.warn(`[social] preview patch failed for post ${postId}`, e); return 0; });
    if (n > 0) return;
  }
  console.warn(`[social] no reply row carried post ${namePossessive(postId)} preview after four tries; the feed read fills it`);
}

// ─── Growth-loop lineage (Phase A) ───────────────────────────────────────────
// Every task the crew creates should trace back to the goal it serves, so the loop
// can attribute outcomes: goals → strategy → opportunity → task → outcome. Which goal
// and which Game Plan play an action serves is its declaration's `goal` and `play`
// (server/capabilities/define.ts); one that declares neither serves "acquire".

/**
 * Resolve `{ goalKey, strategyItemId }` for a task the crew is about to create.
 * Best-effort: lineage is a nice-to-have on every write path here, so a failed
 * strategy read yields null lineage rather than failing the owner's action.
 */
async function lineageFor(
  biz: { id: number; industry?: string | null; vertical?: string | null; name?: string | null; goalKeys?: string[] | null },
  action: string,
): Promise<{ goalKey: string | null; strategyItemId: number | null }> {
  try {
    const cap = anyCapability(action);
    // rule4-ok: a capability's goal from code's own list of capabilities, not a record's value
    const goalKey = resolveGoalKey(biz, cap?.goal ?? "acquire");
    const plays = await getStrategyItems(biz.id);
    return { goalKey, strategyItemId: matchStrategyItem(cap?.play?.tool ?? null, plays) };
  } catch (e) {
    console.error("[lineageFor]", (e as Error)?.message);
    return { goalKey: null, strategyItemId: null };
  }
}

export async function execScheduleAction(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  args: { action: string; args?: Record<string, unknown>; when?: string; dueAt?: string; title: string; sendToAll?: boolean },
  tz?: string,
): Promise<ExecResult> {
  // The time is the ISO day and time Claude typed in `when` (or `dueAt`), in the owner's zone.
  // No code reads his message for a clock time (the hardcoding audit, 10-05).
  // rule4-ok: the tool call's two argument names for one said time, not a stored record field (named alike only since page_section_item.when)
  const whenSaid = String(args.when || args.dueAt || "").trim();
  const due = resolveDueAt(whenSaid, tz);
  if (!due) {
    return `Nothing was scheduled: ${whenSaid ? "the day and time for it could not be understood" : "no day and time was given for it"}.\n\n`
      + forClaude(`${whenSaid ? `when came as "${whenSaid.slice(0, 80)}". ` : ""}Pass the day and time in his zone like 2026-10-12T10:00 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day and time, ask him. Then call schedule_action again now with the same arguments and that when.`);
  }
  if (due.getTime() < Date.now() - 60_000) return `Nothing was scheduled: that time has passed.\n\n${forClaude("schedule_action takes when as a day and time still to come, ISO in his zone.")}`;

  // A CHANGE TO HIS RECORDS, BY RECORD IDS (change_record's own args: kind, targetId, op, patch): checked now by the op's own
  // form, made at its time through the one door that changes a record (runDueScheduledActions).
  if (args.action === CHANGE_RECORD) {
    const checked = await scheduledChangeChecked(biz.id, (args.args ?? {}) as never, await recordsFor(biz.id));
    if ("refusal" in checked) return checked.refusal;
    const whenSet = formatInZone(due, tz);
    const schedLineage = await lineageFor(biz, CHANGE_RECORD);
    await createTask(biz.id, {
      title: args.title, dueAt: due, status: "pending",
      ...scheduledValues({ action: CHANGE_RECORD, args: (args.args ?? {}) as Record<string, unknown> }),
      goalKey: schedLineage.goalKey, strategyItemId: schedLineage.strategyItemId,
    });
    await insertActivityLog({
      businessId: biz.id, actorType: "ai", actorId: userId,
      action: "action_scheduled", details: `Scheduled ${CHANGE_RECORD} "${args.title}" for ${due.toISOString()}`,
    }).catch((e) => backgroundWriteFailed("the activity log line (action_scheduled)", e));
    return `Done. "${args.title}" (${checked.label}) is set for ${whenSet}, and it is made then. It's in the Task Queue.`;
  }
  // A CAPABILITY OF THIS BUSINESS (step 4): schedulable by its own form, run at its time through the one door. One that
  // releases a held message is not: a send goes on his own yes, never at a time set before he read it.
  const cap = capabilityFor(moduleById(await moduleForBusiness(biz.id)), args.action);
  if (cap && onlyOnHisWords(cap)) return `Nothing was scheduled: sending what waits for your yes goes when you say so, not at a set time.`;
  // parse-only: an action name in a typed list
  if (!cap) return `Nothing was scheduled: that is not something I can set for later.\n\n${forClaude("schedule_action takes action change_record (a change to his records, by their #ids) or a capability of his by its name.")}`;
  const what = cap.label.charAt(0).toLowerCase() + cap.label.slice(1);
  const schema = cap.form as z.ZodTypeAny;
  // The inner action's arguments, through the one check against its one form (chatRouter.ts checkArgs, G3.14a).
  const checkedInner = checkArgs(schema, args.args ?? {}, { refuseUnknown: true, label: `schedule_action ${args.action}` });
  // parse-only: our own snake/camel key shown as words; rule4-ok: an error's own text when it has none; not a record's value
  if (!checkedInner.ok) return `I need a bit more detail to schedule that ${args.action.replace(/_/g, " ")}.\n\n${forClaude(`Nothing was scheduled: ${checkedInner.unknown?.length ? `not a field of ${args.action}: ${checkedInner.unknown.join(", ")}` : checkedInner.why ?? "its arguments did not fit its form"}. Call schedule_action again with that put right.`)}`;
  const validated = { data: checkedInner.args };

  const whenPT = formatInZone(due, tz);
  const willSend = args.sendToAll === true && args.action === "create_campaign";

  // Scheduled "send to all" EMAIL → confirm recipients first (HITL), exactly like an
  // immediate send. We DON'T create the task here; the modal's confirm creates it via
  // marketer.scheduleCampaignSend with the chosen recipients. (SMS/social or
  // non-send schedules fall through to the normal "schedule it now" path below.)
  // A channel not given is not email (BUILD-1031 rule 4): only a campaign said as email goes to this confirm-the-recipients path.
  if (willSend && isSendGridConfigured() && (validated.data as { campaignType?: string }).campaignType === "email") {
    const withEmail = (await getCustomersByBusinessId(biz.id)).filter((c) => c.email);
    const customers = withEmail.filter((c) => c.optInEmail);
    if (customers.length === 0) {
      return withEmail.length > 0
        ? "None of your customers are opted in to email, so there's no one to schedule a send to. Flip a few to email opt-in on the Contacts page first."
        : "You have no customers with email addresses yet. Add some in the Contacts tab first, then I can schedule a send.";
    }
    return {
      note: `Ready to schedule "${args.title}" for ${whenPT}, confirm who it goes to in the pop-up, then I'll auto-send at that time.`,
      pending: {
        id: crypto.randomUUID(),
        kind: "schedule_send",
        title: args.title,
        description: `Schedule "${args.title}" and email it at ${whenPT}`,
        recipients: customers.map((c) => ({ id: c.id, name: c.name, email: c.email! })),
        schedule: {
          goal: String((validated.data as { goal?: string }).goal ?? args.title),
          campaignType: "email",
          dueAtISO: due.toISOString(),
          title: args.title,
          whenLabel: whenPT,
        },
      },
    };
  }

  // For a CAMPAIGN, draft the copy NOW and park it as status="scheduled" so the
  // owner can read/edit the exact email or SMS in the Marketer (and from the Task
  // Queue) before it goes out. The task stores the campaignId; at the due time the
  // scheduler sends/activates THIS draft instead of generating a fresh one. Social
  // posts and GEO analyses have nothing useful to pre-generate, so they still run
  // at the due time as before.
  let campaignId: number | undefined;
  if (args.action === "create_campaign") {
    campaignId = await draftScheduledCampaign(biz, validated.data as { campaignType: "email" | "sms" | "social"; goal: string; audience?: string; audienceId?: number; eventDate?: string }, due);
  }

  // Lineage follows the action that will actually run at the due time, not the
  // scheduling gesture, a campaign scheduled for Monday still serves the growth goal.
  const schedLineage = await lineageFor(biz, args.action);
  await createTask(biz.id, {
    title: args.title,
    dueAt: due,
    status: "pending",
    ...scheduledValues({ action: args.action, args: validated.data as Record<string, unknown>, sendToAll: willSend, campaignId }),
    goalKey: schedLineage.goalKey,
    strategyItemId: schedLineage.strategyItemId,
  });
  await insertFeedItem({
    businessId: biz.id,
    feedType: "task_update",
    agentType: "system",
    content: campaignId
      ? `🗓️ Drafted & scheduled: "${args.title}" for ${whenPT}. Review or edit it in the Marketer before then. ${willSend ? "It'll be emailed to all your customers automatically." : "It'll move to your approval queue then, nothing is auto-sent."}`
      : `🗓️ Scheduled: "${args.title}" will run automatically on ${whenPT}. It'll be drafted for your approval, nothing is auto-sent.`,
    metadata: { scheduled: true, action: args.action, dueAt: due.toISOString(), campaignId, link: "/task-queue", cta: "View schedule" },
  });
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "action_scheduled", details: `Scheduled ${args.action} "${args.title}" for ${due.toISOString()}`,
  }).catch((e) => backgroundWriteFailed("the activity log line (action_scheduled)", e));
  return campaignId
    ? (willSend
      ? `Done. I drafted "${args.title}" and scheduled it for ${whenPT}. Review or edit the copy in the Marketer before then; I'll email it to all your customers automatically at that time. It's in the Task Queue.`
      : `Done. I drafted "${args.title}" and scheduled it for ${whenPT}. You can edit the copy in the Marketer now; at that time it moves to your approval queue. It's in the Task Queue.`)
    : `Done. I scheduled "${args.title}" for ${whenPT}. When that time comes I'll prepare it and it'll appear for your approval. It's in the Task Queue.`;
}

function isValidEmail(s: string): boolean {
  // parse-only: email address format
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

/**
 * Execute scheduled-action tasks whose time has arrived. Called by the background
 * scheduler. Each runs the stored action (campaign/social → DRAFT for approval,
 * GEO → analysis), nothing is auto-sent. Lives here so it can reuse the exec*
 * handlers; exported for server/_core/scheduler.ts.
 */
/** The scheduled actions that call the model: held, still due, while the platform's budget is used up. */
const MODEL_SCHEDULED_ACTIONS = new Set(["create_social_post", "run_geo_analysis"]);

export async function runDueScheduledActions(): Promise<number> {
  const due = await getDueScheduledActionTasks();
  if (due.length === 0) return 0;
  // THE PLATFORM'S BUDGET USED UP (MODEL_CAP_SCOPE=platform): an action that needs the model is
  // not claimed, so it stays due and runs when the budget comes back. Sends that need no model go on.
  const { budgetUsedUp } = await import("./modelCredit");
  const usedUp = await budgetUsedUp();
  const heldBack = usedUp ? due.filter((t) => MODEL_SCHEDULED_ACTIONS.has(t.scheduledActionName ?? "")) : [];
  if (heldBack.length) console.log(`[scheduler] the platform's model budget for ${usedUp!.month} is used up: ${heldBack.length} scheduled action(s) held, still due (tasks ${heldBack.map((t) => t.id).join(", ")})`);
  // ONE TRACE ROW PER SCHEDULED RUN (G3.14a): each run is a turn of its own, by its id, with what its model calls cost.
  for (const task of due) await withBusinessScope(task.businessId, () => { const turnId = `scheduled-${task.id}-${Date.now()}`; return withTurn(turnId, () => withTurnTally(async (tally) => {
    // parse-only: a task in a typed list
    if (heldBack.includes(task)) return;
    try {
      // Atomically claim it FIRST. If another scheduler instance already grabbed it
      // (shared DB), we lose the claim and skip, prevents double-execution.
      const claimed = await claimTaskForProcessing(task.businessId, task.id);
      if (!claimed) return;
      // The action and what its run reads, from the task's typed columns (step 6, 10-19); its tool's own arguments whole.
      const sa = scheduledOf(task);
      // How often it runs again: the task's own typed columns (G3.5; recurrence.ts), never the scheduled action's JSON.
      const rec = recurrenceOf(task);
      const biz = await getBusinessById(task.businessId);
      if (!biz || !sa) { await setTaskStatus(task.businessId, task.id, "escalated", { op: "escalate" }); return; }

      // Stored arguments are checked at RUN time, not only when they were scheduled, by the one check against the
      // action's one form (chatRouter.ts checkArgs, inside the door). A week can pass between the two, and in that week
      // the schema can change or the row can be edited. A refusal escalates: a scheduled job that cannot run is the
      // owner's to look at, and a silent skip would have it wait for ever.
      const auto = sa.sendMode === "auto" || sa.sendToAll === true;
      let summary = "";
      let finalStatus: "done" | "escalated" = "done";
      /** The step's own campaign was taken off its schedule (paused): nothing is sent and the step does not come round again. */
      let offItsSchedule = false;
      /**
       * THE ACTION, THROUGH THE ONE DOOR (G3.14a; executeGoalActionHeadless, the same the chat, a goal step and the
       * autopilot use): its form checked, its trade's gate, its handler. Quietly: the handlers skip their own feed lines and
       * this runner posts exactly ONE accurate line below, so a scheduled run doesn't pile up "drafted" + "emailed" + "ran"
       * messages or contradict itself. The scheduler's own switch over actions is deleted; what is left here is only what a
       * schedule itself is: a reminder, and the sends he said yes to by scheduling them.
       */
      const missionId = (task as { missionId?: number | null }).missionId ?? undefined;
      const runScheduledThroughDoor = async () => {
        const { result } = await withTurnPayload(async () => {
          if (missionId) setTurnMission(missionId);
          return executeGoalActionHeadless(biz, biz.userId, { action: sa.action, args: (sa.args ?? {}) as never, note: "" }, { brief: task.title, tz: (rec?.tz ?? biz.timezone) ?? undefined, silent: true });
        });
        return result;
      };
      scheduled: {
        // A CHANGE TO HIS RECORDS SET FOR THIS TIME (schedule_action, on his yes): made through the one door that changes a
        // record, by its op's own rules (one that waits for his yes waits again); its words kept as a fact, one feed line.
        if (sa.action === CHANGE_RECORD) {
          const out = await execChangeRecord(biz.id, (sa.args ?? {}) as never, task.title, await recordsFor(biz.id));
          await (await import("./appFacts")).noteFact(biz.id, "scheduled_step", `Ran "${task.title}" on schedule: ${out.text}`);
          summary = `🔁 Ran "${task.title}" on schedule${out.held ? ", waiting on your approval" : ""}.`;
          break scheduled;
        }
        if (sa.action === "reminder") {
          const text = task.scheduledText ?? "";
          summary = `⏰ Reminder: ${task.title}${text && text !== task.title ? `: ${text}` : ""}.`;
          break scheduled;
        }
        if (sa.action === "send_review_requests") {
          // A scheduled send, on the yes he gave by scheduling it, to the recipients and the review site chosen then (the one
          // send door). A row with no site kept is not sent to one by default (step 6): he is asked.
          if (!task.scheduledPlatform) { finalStatus = "escalated"; summary = `⚠️ Scheduled review requests "${task.title}" need you: no review site was kept with them, so nothing was sent.`; break scheduled; }
          const { sent, failed, refused } = await sendScheduledReviewRequests(biz, task.scheduledPlatform, sa.recipientEmails ?? undefined, { by: "scheduled", taskId: task.id });
          if (sent > 0) summary = `⭐ Scheduled review requests "${task.title}" sent to ${sent} customer${sent !== 1 ? "s" : ""}${failed ? ` (${failed} failed)` : ""}.`;
          else { finalStatus = "escalated"; summary = `⚠️ Scheduled review requests "${task.title}" couldn't be sent.${refused ? ` ${refused}` : ""}`; }
          break scheduled;
        }
        if (sa.action === "create_campaign") {
          // The channel kept when it was scheduled (BUILD-1031 rule 4): none kept is escalated to him, never sent as email.
          if (!task.scheduledCampaignType) { finalStatus = "escalated"; summary = `⚠️ Scheduled campaign "${task.title}" needs you: which channel it goes on was not kept. Nothing was sent.`; break scheduled; }
          const ct = task.scheduledCampaignType;
          // Prefer the campaign drafted at SCHEDULE time (the owner may have edited
          // it). If it's missing (a legacy task scheduled before this redesign, or
          // the draft was taken away), regenerate now so the send still happens.
          let campaign = sa.campaignId ? await campaignOf(biz.id, sa.campaignId) : undefined;
          if (!campaign) {
            // The campaign this run writes, found as the one row it added: never the newest draft
            // of the kind, which can be another campaign (the audit, 10-05).
            const had = new Set((await getCampaignsByBusinessId(biz.id)).map((c) => c.id));
            const drafted = await runScheduledThroughDoor();
            if ("blockedToOwner" in drafted) { finalStatus = "escalated"; summary = `⚠️ Scheduled "${task.title}" needs you: ${drafted.blockedToOwner}`; break scheduled; }
            const added = (await getCampaignsByBusinessId(biz.id)).filter((c) => !had.has(c.id) && c.campaignType === ct);
            campaign = added.length === 1 ? added[0] : undefined;
          } else if (!campaign.content || !campaign.content.trim()) {
            // Pre-drafted at schedule time, but the background copy job hadn't landed yet
            // (a schedule set for very soon), generate the copy now so we don't send blank.
            const { content } = await buildCampaignCopy(biz, { campaignType: ct as "email" | "sms" | "social", goal: task.scheduledGoal ?? campaign.title, eventDate: task.scheduledEventDate ?? undefined });
            const w = await editCampaign(biz.id, campaign.id, { words: content });
            if (!w.ok) throw new Error(`campaign #${campaign.id}'s copy was not written: ${w.refused}`);
            campaign = (await campaignOf(biz.id, campaign.id)) ?? campaign;
          }
          // A JOINT OFFER STOOD DOWN SINCE IT WAS SCHEDULED DOES NOT GO (the review of 09-30).
          // Standing one down is several writes and any can fail quietly; this is asked again
          // at the moment of sending.
          // A CHECK THAT COULD NOT BE MADE STOPS THE SEND TOO (the desk, 10-10): a failed read was taken as
          // "not a joint offer" and the send went. It is a draft again, and he is told why and where it is.
          const stopped = campaign && sa.campaignId ? await scheduledSendStopped(biz.id, campaign) : null;
          if (stopped) {
            if (campaign && campaign.status === "scheduled") await doneOrThrow(pauseCampaign(biz.id, campaign.id));
            if (stopped.notRead) finalStatus = "escalated";
            summary = stopped.notRead
              ? `⚠️ Scheduled "${task.title}" was not sent: ${stopped.why}. It is a draft in the Marketer tab; send it from there.`
              : `Scheduled "${task.title}" was not sent: ${stopped.why}. It is a draft in the Marketer tab.`;
            break scheduled;
          }
          // A CAMPAIGN HE PAUSED IS NOT SENT (the build lane's sweep of 10-10, its fifth; the desk's order). This
          // step sent whatever campaign it named, whatever that campaign's status. A pause sets the campaign back
          // to a draft and removes its step; when the step could not be read or removed it stayed, and at its
          // time the campaign went, after he had been told "Paused ... Nothing was sent." The campaign's own
          // status is asked at the moment of sending: one that is a draft again (or approved by hand) is his to
          // send, never this step's. Scheduled, it goes; already sent by this step on a round before, as it was.
          if (auto && sa.campaignId && campaign && campaign.id === sa.campaignId && campaign.status !== "scheduled" && campaign.status !== "sent") {
            offItsSchedule = true;
            summary = `Scheduled "${task.title}" was not sent: it was taken off its schedule and is a draft in the Marketer tab.`;
            break scheduled;
          }
          if (auto) {
            // THE ONE SEND DOOR (campaignSend.ts), on the yes he gave by scheduling it: the opted-out are left out there.
            const channel = ct === "sms" ? "sms" as const : "email" as const;
            const r = campaign ? await sendScheduledCampaign(biz, campaign, channel, (channel === "sms" ? sa.recipientPhones : sa.recipientEmails) ?? undefined, { by: "scheduled", taskId: task.id }) : null;
            // rule4-ok: a count, time or sort key for ordering; not a record's value
            const sent = r?.sent ?? 0, failed = r?.failed ?? 0;
            if (channel === "sms") {
              if (sent > 0) summary = `💬 Scheduled SMS "${task.title}" was sent to ${sent} recipient${sent !== 1 ? "s" : ""}${failed ? ` (${failed} failed)` : ""}.`;
              else { finalStatus = "escalated"; summary = `⚠️ Scheduled SMS "${task.title}" was not sent. ${r?.refused ?? `${ONE_TEXT_AT_A_TIME} If it was for one person, check their number; if it is right, it is on our side.`}`; }
            } else if (sent > 0) summary = `📧 Scheduled email "${task.title}" was sent to ${sent} customer${sent !== 1 ? "s" : ""}${failed ? ` (${failed} failed)` : ""}.`;
            else { finalStatus = "escalated"; summary = `⚠️ Scheduled email "${task.title}" couldn't be sent.${r?.refused ? ` ${r.refused}` : ""} Send it from the Marketer tab.`; }
          } else {
            // No auto-send: move the parked "scheduled" draft into the normal
            // approval queue so it shows up as a plain draft to review & send.
            if (campaign && campaign.status === "scheduled") await doneOrThrow(pauseCampaign(biz.id, campaign.id));
            summary = `✅ Scheduled ${ct} campaign "${task.title}" is ready, review & approve it in the Marketer tab.`;
          }
          break scheduled;
        }
        // Every other action runs through the one door; a post drafted on schedule is then published where he connected it.
        const hadPosts = sa.action === "create_social_post" ? new Set((await getSocialPostsByBusiness(biz.id)).map((p) => p.id)) : null;
        const r = await runScheduledThroughDoor();
        if ("blockedToOwner" in r) { finalStatus = "escalated"; summary = `⚠️ Scheduled "${task.title}" needs you: ${r.blockedToOwner}`; break scheduled; }
        if (hadPosts) {
          // The platform kept when it was scheduled (BUILD-1031 rule 4): none kept is never Instagram; the post stays ready for him.
          const platform = task.scheduledPlatform;
          // Auto-publish if the channel is connected + approved; otherwise the post
          // stays "ready" in the Content Calendar (the agreed rollout). The post this run drafted,
          // as the one row it added; never the newest draft, which can be another post (the audit, 10-05).
          const addedPosts = (await getSocialPostsByBusiness(biz.id)).filter((p) => !hadPosts.has(p.id) && p.status === "draft");
          const fresh = addedPosts.length === 1 ? addedPosts[0] : undefined;
          let publishedNote = "";
          if (fresh && platform) {
            // Publish through the ONE seam (socialPublisher → socialConnector). This
            // used to call `maybeAutoPublish` from the now-deleted socialPublish.ts,
            // a second publisher abstraction that returned `published:false`
            // unconditionally for every platform, so this branch could never fire.
            const pub = await publishPost({
              businessId: biz.id, platform,
              content: fresh.content, imageUrl: fresh.imageUrl ?? null,
            });
            if (pub.mode === "published") {
              // postedAt too, the scheduler sets it, and a post that says "posted"
              // with no timestamp breaks the Done-recently views.
              await writePost(biz.id, fresh.id, { status: "posted", postedAt: new Date() }, { op: "post" });
              publishedNote = ` and published it to ${platform}`;
            }
          }
          summary = `✅ Scheduled ${platform} post "${task.title}" was generated${publishedNote || ", review & approve it in the Social Media tab"}.`;
          break scheduled;
        }
        // What the step did is kept as a fact Claude mentions when it is relevant (appFacts.ts; the owner 10-05: a
        // scheduled step writes nothing into his chat), and the feed gets the scheduler's one line.
        if (r.note) await (await import("./appFacts")).noteFact(biz.id, "scheduled_step", `Ran "${task.title}" on schedule: ${r.note}`);
        summary = `🔁 Ran "${task.title}" on schedule${r.held ? ", waiting on your approval" : ""}.`;
      }

      // Recurrence: re-arm for the next occurrence instead of marking done. Every cadence
      // goes through server/recurrence.ts, this used to be `rec.freq === "weekly"` only,
      // which is why nothing monthly in the catalog could exist.
      let reArmed = false;
      if (finalStatus === "done" && rec && rec.freq !== "once" && !offItsSchedule) {
        const armed = reArm(rec, new Date());
        if (armed.next) {
          // Its next time, open again, the runs so far counted: the schedule's own typed columns, through the store.
          await writeTask(task.businessId, task.id, {
            dueAt: armed.next,
            remindedAt: null,
            status: "pending",
            ...recurrenceValues({ ...rec, runCount: armed.runCount }),
          }, { op: "rearm" });
          reArmed = true;
          summary += ` (Next run ${formatInZone(armed.next, rec.tz)}.)`;
        } else if (armed.reason === "ended_by_count" || armed.reason === "ended_by_date") {
          summary += ` (That was the last run, the schedule has ended.)`;
        }
      }
      // FINISHED, ONCE (G3.5 one done log): through the task's one door to done, its change line and its Done line together.
      // A run that comes round again is not the task finishing: its run is a Done line of its own, with no task on it.
      if (!reArmed) {
        if (finalStatus === "done") await completeTask(task.businessId, task.id, "crew", { what: plainLine(summary) || task.title, kind: "scheduled" });
        else await setTaskStatus(task.businessId, task.id, "escalated", { op: "escalate" });
      } else {
        await logDone(biz.id, { what: plainLine(summary) || task.title, who: "crew", kind: "scheduled" });
      }

      if (summary) {
        await insertFeedItem({
          businessId: biz.id, feedType: "task_update", agentType: "system",
          content: summary,
          metadata: { scheduled: true, taskId: task.id, action: sa.action },
          missionId: (task as { missionId?: number | null }).missionId ?? undefined,
        } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      }
      await recordTurn({
        businessId: biz.id, caller: "scheduled", message: task.title, outcome: sa.action === "reminder" ? "spoke" : "tools",
        steps: sa.action === "reminder" ? [] : [{ tool: sa.action, args: (sa.args ?? {}) as Record<string, unknown>, text: summary }],
        reason: `unattended: scheduled${finalStatus === "escalated" ? " (escalated to him)" : ""}`,
        turnId, costMicros: tally.micros,
      });
    } catch (err) {
      await setTaskStatus(task.businessId, task.id, "escalated", { op: "escalate" }).catch((e) => backgroundWriteFailed("marking the failed scheduled task escalated", e));
      console.error(`[Scheduler] Scheduled action task #${task.id} failed:`, err);
      await recordTurn({ businessId: task.businessId, caller: "scheduled", message: task.title, outcome: "defer", reason: `unattended: scheduled; failed: ${String((err as Error)?.message ?? err).slice(0, 300)}`, turnId, costMicros: tally.micros });
    }
  })); });
  console.log(`[Scheduler] Ran ${due.length} scheduled action(s).`);
  return due.length;
}

/**
 * A CAMPAIGN HE SCHEDULED, OR SAID YES TO ON A HELD STEP, SENT BY THE ONE DOOR (campaignSend.ts): to the recipients chosen
 * in the confirm pop-up (a list of addresses or numbers), else to every contact who takes that channel. Only the campaign
 * pinned to the schedule goes: with none pinned nothing is sent (the audit, 10-05). The opted-out are left out by the door.
 */
export async function sendScheduledCampaign(biz: Awaited<ReturnType<typeof getBusinessById>> & {}, campaign: Campaign, channel: "email" | "sms", only: string[] | undefined, approval: SendApproval): Promise<SendResult> {
  const r = await sendCampaign(biz, { campaign: { id: campaign.id }, approval, channel, to: await contactRecipients(biz.id, channel, only) });
  if (r.sent > 0) await logDone(biz.id, { what: `${channel === "sms" ? "Texted" : "Sent"} "${campaign.title}" to ${r.sent} customer${r.sent !== 1 ? "s" : ""}`, who: "crew", kind: "send", refType: "campaign", refId: campaign.id });
  return r;
}

/** A store write that must land: its refusal thrown, so a scheduled step that could not move its campaign says so. */
async function doneOrThrow(w: Promise<{ ok: true } | { ok: false; refused: string; unmet?: true }>): Promise<void> {
  const r = await w;
  if (!r.ok && !r.unmet) throw new Error(r.refused);
}

/** Send review-request emails to the scheduled customers (or all), by THE ONE SEND DOOR (sendDoor.ts) on the yes he gave
 *  by scheduling it: whoever asked not to be emailed is left out there. Mirrors the manual reviewRequests flow: one
 *  email per customer with the review link. */
async function sendScheduledReviewRequests(biz: Awaited<ReturnType<typeof getBusinessById>> & {}, platform: string, recipientEmails: string[] | undefined, approval: SendApproval): Promise<{ sent: number; failed: number; refused?: string }> {
  const to = await contactRecipients(biz.id, "email", recipientEmails);
  if (to.length === 0) return { sent: 0, failed: 0 };
  // Route through the friction-free review page (helps them write it, then sends
  // happy customers to Google) rather than straight to the platform.
  const reviewUrl = reviewPageUrl(biz.id, platform);
  // ⚠️ Composed ONCE, with the SAME composer the Reputation page uses. This loop used to
  // write a fresh letter per recipient with a bare prompt, no GEO phrase invitation, no
  // visit, so catalog row 88 ("review keywords") was true on the manual path and false on
  // the scheduled/goal path. One body, then per-recipient name + visit merge.
  const body = await composeReviewRequestBody(biz as never, platform);
  const visits = await lastServiceByCustomer(biz.id);
  const r = await sendToContacts(biz, {
    approval, channel: "email", to,
    compose: {
      subject: `How was your experience with ${biz.name}?`,
      // parse-only: our own template placeholder token
      text: (rcp) => personalizeVisit(personalizeEmail(body.replace(/\[REVIEW_LINK\]/g, reviewUrl), rcp.name), rcp.contactId != null ? visits.get(rcp.contactId) : undefined),
    },
  });
  return { sent: r.sent, failed: r.failed, ...(r.refused ? { refused: r.refused } : {}) };
}

export async function execSendCampaign(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  args: { recipient: string; campaignId?: number | string; audienceId?: number | string; tags?: string[] | string },
  /** His sentence that asked for it: a send to one address goes on it (the one send door's yes). */
  said: string,
): Promise<ExecResult> {
  if (!isSendGridConfigured()) {
    // No setting's or provider's name in his reply (Bug 192): it said "(SendGrid key missing)".
    const told = await tellTeamCannotSend("no-email-provider", "A campaign send was asked for and email is not configured on the server (RESEND_API_KEY, RESEND_FROM_EMAIL).", biz.id);
    return `It could not be sent just now, ${cannotSendWords(told, "nothing went out")}.`;
  }
  const campaigns = await getCampaignsByBusinessId(biz.id);
  // The draft Claude named by its #id, and no other (the audit, 10-05: the newest draft was sent).
  const wantId = idOf(args.campaignId);
  const campaign = wantId != null ? campaigns.find((c) => c.id === wantId) : undefined;
  if (!campaign) {
    return whichRecord({
      tool: "send_campaign", arg: "campaignId", what: "email draft", done: "sent",
      // parse-only: our own #id format
      unknown: passed(args.campaignId) ? `There is no campaign #${String(args.campaignId).replace(/^#/, "").trim()}.` : undefined,
      candidates: campaigns.filter((c) => c.campaignType === "email" && c.status === "draft").sort((a, b) => b.id - a.id)
        .map((c) => ({ id: c.id, line: `"${c.title}"` })),
      none: "There is no email draft on file: draft one with create_campaign first.",
    });
  }
  if (campaign.campaignType !== "email") return "I can only send email campaigns right now (not SMS/social).";

  // His own tags (Flow 6, 10-06): held for the contacts carrying any of them, whatever the draft was written for.
  const askedTags = tagNamesOf(args.tags);
  // Bulk send → HOLD for the confirmation gateway modal.
  if (args.recipient === "all_customers" || askedTags.length || passed(args.audienceId)) {
    const roster = await getCustomersByBusinessId(biz.id);
    // A campaign written FOR a segment goes TO that segment. "all_customers" is the
    // model's only bulk token, so it used to widen a win-back written for the lapsed
    // to the entire list, the audience the campaign claims must be the audience the
    // send gets, and anyone unreachable inside it is named, not vanished.
    // THE AUDIENCE IS SAID TO CLAUDE, AND CLAUDE CAN WIDEN IT (audit category B, 10-06): the
    // stored segment narrowed "all_customers" with nothing Claude could pass. It still goes to
    // the audience it was written for unless Claude passes everyone; either way Claude is told
    // the audience and the whole list's size, and the recipients are held for his Send.
    let matching = roster;
    let audName = "";
    let audienceNote = "";
    if (askedTags.length) {
      const { found, missing, onFile } = matchTags(askedTags, roster as never);
      if (missing.length) {
        return `Nothing was sent: no contact is tagged ${missing.map((t) => `"${t}"`).join(" or ")}.\n\n${forClaude(onFile.length
          ? `The tags his contacts carry: ${onFile.map((t) => `"${t}"`).join(", ")}. send_campaign takes tags set to the ones his words mean.`
          : "None of his contacts carries a tag yet.")}`;
      }
      matching = carryingTags(roster as never, found) as typeof roster;
      audName = tagAudience(askedTags, found).name;
      audienceNote = `\n\n${forClaude(`held for the ${matching.length} of his ${roster.length} customers carrying ${askedTags.map((t) => `"${t}"`).join(" or ")}, as tags asked.`)}`;
    } else if (passed(args.audienceId)) {
      // THE AUDIENCE IS CLAUDE'S, BY ITS #ID (step 6, the owner's order 10-21): the saved audience it passes, never the one the
      // draft was written for by itself. Unread, nothing is held; one that is not his is said.
      const audId = idOf(args.audienceId);
      let seg: Awaited<ReturnType<typeof audienceById>> | null = null;
      try { seg = audId != null ? await audienceById(biz.id, audId) : null; } catch (e) {
        console.error(`[send_campaign] biz=${biz.id} campaign ${campaign.id}: audience #${audId} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        return `Nothing is held: that audience could not be read just now, so who it would go to is not known. Ask again in a moment.`;
      }
      if (!seg || seg.businessId !== biz.id) return `Nothing is held: there is no audience #${String(args.audienceId).replace(/^#/, "").trim()} of his.`; // parse-only: our own #id format
      matching = filterBySegment(roster as never, seg.criteria as SegmentCriteria, lapseOf(biz));
      audName = seg.name;
    }
    if (matching.length === 0) {
      return audName
        ? `"${campaign.title}" is written for your "${audName}" audience, and nobody matches it right now, so there's no one to send to.${audienceNote}`
        : "You have no customers on file yet. Add some in the Contacts tab first, then I can send to them.";
    }
    const part = partitionEmailable(matching);
    if (part.sendable.length === 0) {
      const left = exclusionNote(part);
      return part.optedOut.length
        ? `None of the ${audName ? `"${audName}" ` : ""}customers are opted in to email right now, so there's no one to send to. ${left} Flip a few to email opt-in on the Contacts page first.`
        : `None of the ${audName ? `"${audName}" ` : ""}customers have an email address on file, so there's no one to send to. ${left}`;
    }
    const who = audName
      ? `the ${part.sendable.length} customers in your "${audName}" audience`
      : (part.noEmail.length || part.optedOut.length
          ? `${part.sendable.length} of your ${matching.length} customers`
          : `your ${part.sendable.length} customers`);
    const left = exclusionNote(part);
    return {
      note: `Ready to send "${campaign.title}" to ${who}, check the recipients and press Send when you are ready.${left ? ` ${left}` : ""}${audienceNote}`,
      pending: {
        id: crypto.randomUUID(),
        kind: "send_campaign",
        title: campaign.title,
        description: `Send the email campaign "${campaign.title}" to ${audName ? `your "${audName}" audience` : "your customers"}`,
        campaignId: campaign.id,
        recipients: part.sendable.map((c) => ({ id: c.id, name: c.name, email: c.email! })),
      },
    };
  }

  // Single named recipient.
  const to = args.recipient.trim();
  if (!isValidEmail(to)) {
    return `"${to}" doesn't look like a valid email address. Nothing was sent.\n\n${forClaude('send_campaign takes recipient as one email address, or "all_customers" for the list.')}`;
  }
  // Personalized with the matching customer's name, if we have them on file. THE ONE SEND DOOR (campaignSend.ts), on his
  // own sentence: an address that asked not to be contacted is left out there, whoever named it.
  const knownCustomers = await getCustomersByBusinessId(biz.id);
  const match = knownCustomers.find((c) => c.email?.toLowerCase() === to.toLowerCase());
  const r = await sendCampaign(biz, { campaign: { id: campaign.id }, approval: { by: "said", said }, channel: "email", to: [{ to, name: match?.name, contactId: match?.id ?? null }] });
  if (r.refused) return r.refused;
  if (r.sent > 0) {
    await logDone(biz.id, { what: `Sent "${campaign.title}" to ${to}`, who: "crew", kind: "send", refType: "campaign", refId: campaign.id });
    await insertFeedItem({
      businessId: biz.id, feedType: "task_update", agentType: "marketer",
      content: `📧 Sent "${campaign.title}" to ${to}.`,
      metadata: { campaignId: campaign.id },
    }).catch((e) => backgroundWriteFailed("the note to his feed", e));
    return `Sent "${campaign.title}" to ${to}.${r.notMarked ? " It could not be marked as sent just now, so it may still show as not sent: do not send it again." : ""}`;
  }
  const tried = r.tries[0];
  // Held by the duplicate check: its own reason, without the guess about the sender's domain (Bug 169).
  if (tried?.skipped) return `Not sent to ${to} now. ${tried.error ?? "The same message was tried before."}`;
  // The provider's own reason and nothing guessed after it (Bug 192): it added "(If the SendGrid
  // sender domain isn't verified, delivery fails.)", a provider's name and a setting he cannot see.
  // Not "nothing went out": after a timeout or a gateway error the email may have been accepted (the reader, 10-01).
  return `I couldn't send to ${to}: ${tried?.error ?? "the email did not go"}.`;
}

/**
 * WHO A REVIEW ASK REACHES, OR WHY NOBODY (taken out of execSendReviewRequests so the hold says it too: the test lane's
 * H2 7, 10-13, the held ask said "your recent customers" and named nobody). The same choice the send makes.
 */
async function reviewAskWho(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  args: { platform?: string; audience?: string; customer?: string; customerIds?: unknown; days?: number | string },
  everyone: Awaited<ReturnType<typeof getCustomersByBusinessId>>,
) {
  const no = (say: string): { say: string } => ({ say });
  if (everyone.length === 0) return no("You have no customers on file yet. Add some first, then I can send review requests.");
  // WHO IS ASKED IS CLAUDE'S (step 6, the owner's order 10-21): the customers it passes by id, or the audience it types, on
  // every contact. The trade's own rule no longer narrows it.
  const roster = everyone;

  const picked = audienceFromArgs(roster, args);
  if ("needs" in picked) return no(`Nothing was held: ${picked.needs} was not passed.\n\n${forClaude(`send_review_requests takes ${picked.needs}.`)}`);
  if ("unknown" in picked) return no(`That customer is not on file, so no review request went anywhere.\n\n${forClaude(`there is no contact ${picked.unknown}. Pass customerId from a list of his contacts.`)}`);
  // A NAME ALONE PICKS NOBODY (g9a, rule 14): the customers it could be, each with their id, for Claude to name one.
  if ("could" in picked) {
    return no(picked.could.length
      ? `Nothing was held: I need to know which customer "${picked.said}" is.\n\n${forClaude(`a name does not pick a contact. On file, and could be them:\n${picked.could.map((c) => `- #${c.id} ${c.name}${c.email ? ` (${c.email})` : ""}`).join("\n")}\nsend_review_requests again with customerId <their #id>. Ask him only if you cannot tell.`)}`
      : `No customer called ${picked.said} is on file, so no review request went anywhere. Check the name, or add them first.`);
  }
  const aud = picked;
  const selected = selectByAudience(roster, aud, lapseOf(biz));
  if (selected.length === 0) return no(`None of your customers match "${audienceLabel(aud)}" right now, so there's no one to send review requests to.${recentDefaultSaid(aud) ? ` ${recentDefaultSaid(aud)}` : ""}`);
  const part = partitionEmailable(selected);
  if (part.sendable.length === 0) {
    if (aud.kind === "named") {
      const c = selected[0];
      return no(c.email
        ? `${c.name} has opted out of email, so I won't send them a review request.`
        : `${c.name} has no email on file, so I can't send them a review request${c.phone ? ` by email. I have a phone number if you'd rather text` : ""}.`);
    }
    return no(part.noEmail.length && !part.optedOut.length
      ? `None of the ${audienceLabel(aud)} have an email address on file, so there's no one to send review requests to. ${exclusionNote(part)}`
      : `None of the ${audienceLabel(aud)} can be emailed right now. ${exclusionNote(part)} Flip a few to email opt-in on the Contacts page first.`);
  }
  return { roster, aud, selected, part };
}

/** " (deal closed Sep 18)" for a contact whose day the trade keeps; "" otherwise. In the business's own zone. A fact shown, never a choice. */
async function reviewClosedDayFor(biz: { id: number; timezone?: string | null }): Promise<(id: number) => string> {
  const trade = await reviewAudienceFor(biz.id).catch(() => null);
  return reviewClosedDay(trade, biz);
}
function reviewClosedDay(trade: unknown, biz: { timezone?: string | null }): (id: number) => string {
  const since = (trade && typeof trade === "object" ? (trade as { since?: Map<number, number> }).since : undefined);
  if (!since) return () => "";
  const tz = zoneOf(biz);
  return (id) => { const at = since.get(id); return at == null ? "" : ` (deal closed ${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz })})`; };
}

// A REVIEW ASK THAT WOULD REACH NOBODY IS NEVER HELD (the test lane's Flow 6, 10-14: held with Approve under Waiting for
// you while its own note said there was no one to ask): why is said, and nothing waits for his yes.
registerHoldRefusal("send_review_requests", async (businessId, args) => {
  const biz = await getBusinessById(businessId);
  if (!biz) return null;
  const chose = await reviewAskWho(biz as never, args as never, await getCustomersByBusinessId(businessId));
  return "part" in chose ? null : chose.say;
}, "nobody");

/**
 * THE REVIEW ASKS ALREADY WAITING FOR HIS YES, each with the contacts it would ask (by id, from the same choice the
 * send makes on its saved arguments). For a second ask to the same people (the test lane's Flow 6, 10-15: typed twice,
 * two asks to the same two people waited side by side, each with Approve).
 */
export async function reviewAsksWaiting(businessId: number): Promise<Array<{ id: number; ids: number[] }>> {
  const { heldStepsWaiting } = await import("./heldSteps");
  const waiting = (await heldStepsWaiting(businessId)).filter((w) => w.step.tool === "send_review_requests");
  if (!waiting.length) return [];
  const biz = await getBusinessById(businessId);
  if (!biz) return [];
  const everyone = await getCustomersByBusinessId(businessId);
  const out: Array<{ id: number; ids: number[] }> = [];
  for (const w of waiting) {
    const chose = await reviewAskWho(biz as never, w.step.args as never, everyone);
    if ("part" in chose) out.push({ id: w.id, ids: chose.part.sendable.map((c) => c.id) });
  }
  return out;
}

// ONE ASK TO THE SAME PEOPLE WAITS, NOT TWO (the test lane's Flow 6, 10-15): when everyone this ask would reach is
// already in an ask waiting for his yes, nothing new is held and that is said, with the waiting one's number. Read by
// contact id. `again: true` (Claude's, when he says to ask them again) holds a new one.
registerHoldRefusal("send_review_requests", async (businessId, args) => {
  if (args.again === true || String(args.again ?? "").toLowerCase() === "true") return null;
  const biz = await getBusinessById(businessId);
  if (!biz) return null;
  const chose = await reviewAskWho(biz as never, args as never, await getCustomersByBusinessId(businessId));
  if (!("part" in chose)) return null;
  const want = chose.part.sendable.map((c) => c.id);
  if (!want.length) return null;
  const waiting = await reviewAsksWaiting(businessId);
  // parse-only: ids in a list
  const covering = waiting.filter((w) => want.some((id) => w.ids.includes(id)));
  const covered = new Set(covering.flatMap((w) => w.ids));
  if (!covering.length || !want.every((id) => covered.has(id))) return null;
  const names = chose.part.sendable.map((c) => c.name).filter(Boolean) as string[];
  const listed = names.length <= 1 ? (names[0] ?? "them") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const one = covering.length === 1;
  return `A review ask to ${listed} is already waiting for your yes under Waiting for you on Today, so no second one was held. Nothing was sent.`
    + `\n\n${forClaude(`${one ? `that ask is held action #${covering[0].id}` : `those asks are held actions ${covering.map((w) => `#${w.id}`).join(", ")}`} (a held action's number). If this message is his yes to it, answer_changes {"answer":"yes","change":null,"step":"${covering[0].id}"} runs it. Only if he says to ask them again anyway, send_review_requests with the same arguments and again: true holds a new one.`)}`;
}, "already");

// WHO IS ASKED, SAID AT THE HOLD (the test lane's H2 7, 10-13): by name, from the same choice the send makes, or why
// nobody would be. A failed read leaves the note out (holdNotes.ts), never guessed.
registerHoldNote("send_review_requests", async (businessId, args) => {
  const biz = await getBusinessById(businessId);
  if (!biz) return "";
  const chose = await reviewAskWho(biz as never, args as never, await getCustomersByBusinessId(businessId));
  if (!("part" in chose)) return chose.say;
  // Each with the day their deal closed, when the trade keeps it (the test lane's Flow 6, 10-14: "It would ask Garrick Lund
  // and Odile Fairbairn" said nothing of when; the dates in the reply were the model's own).
  const closedOn = await reviewClosedDayFor(biz as never);
  const names = chose.part.sendable.filter((c) => !!c.name).map((c) => `${c.name}${closedOn(c.id)}`);
  // Everyone it would ask, by name (rule 1: no "and N more").
  const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  // PART OF IT IS ALREADY WAITING, SAID (the desk, 10-15): who is already in an ask waiting for his yes, and who this one
  // asks now. Everyone already waiting holds nothing (the "already" refusal above). A failed read is said, never "none waiting".
  const waiting = await reviewAsksWaiting(businessId)
    .catch((e) => { console.error(`[review ask] biz=${businessId}: the asks waiting could not be read: ${(e as Error)?.message}`); return null; });
  const inWaiting = new Set((waiting ?? []).flatMap((w) => w.ids));
  const already = chose.part.sendable.filter((c) => inWaiting.has(c.id) && !!c.name).map((c) => c.name as string);
  const fresh = chose.part.sendable.filter((c) => !inWaiting.has(c.id) && !!c.name).map((c) => c.name as string);
  const both = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const overlap = already.length && fresh.length
    ? ` ${both(already)} ${already.length === 1 ? "is" : "are"} already in a review ask waiting for your yes; this one is held now for ${both(fresh)}, and approving both asks ${already.length === 1 ? "them" : "those people"} twice.`
    : waiting === null ? " Whether any of them is already in a review ask waiting for your yes could not be read just now." : "";
  // RECENT BY THE DEFAULT IS SAID (the owner's rule: defaults are stated, never silent).
  const byDefault = recentDefaultSaid(chose.aud);
  return `It would ask ${names.length === 1 ? listed : `${names.length} people: ${listed}`}.${byDefault ? ` ${byDefault}` : ""}${exclusionNote(chose.part) ? ` ${exclusionNote(chose.part)}` : ""}${overlap}`;
});

// WHO IS ASKED, ON THE SCREEN'S LINE TOO (the test lane's night run, 10-13, H2 7: the note said "It would ask Bram
// Kettlewell" while the line under Waiting for you read "Review requests to your recent customers"). Read once at the
// hold from the same choice the send makes, kept on the step as the campaign's goesWho is; a failed read keeps the
// arguments as they came, and the line says the audience as before.
registerHoldArgs("send_review_requests", async (businessId, args) => {
  const biz = await getBusinessById(businessId);
  if (!biz) return args;
  const chose = await reviewAskWho(biz as never, args as never, await getCustomersByBusinessId(businessId))
    .catch((e) => optionalRead("who a held review ask goes to, for its line under Waiting for you", e));
  if (!chose || !("part" in chose)) return args;
  // Each with the day their deal closed, when the trade keeps it (the test lane's Flow 6, 10-14: "It would ask Garrick Lund
  // and Odile Fairbairn" said nothing of when; the dates in the reply were the model's own).
  const closedOn = await reviewClosedDayFor(biz as never);
  const names = chose.part.sendable.filter((c) => !!c.name).map((c) => `${c.name}${closedOn(c.id)}`);
  if (!names.length) return args;
  const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return { ...args, asksWho: names.length === 1 ? listed : `${names.length} people: ${listed}` };
});

export async function execSendReviewRequests(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  _userId: number,
  args: { platform?: string; audience?: string; customer?: string; customerIds?: unknown; days?: number | string; again?: boolean },
  /** The owner's sentence; the audience is Claude's typed arguments, never read from it (Improvement 34). */
  _said = "",
): Promise<ExecResult> {
  if (!isSendGridConfigured()) {
    // No setting's or provider's name in his reply (Bug 192): it said "(SendGrid key missing)".
    const told = await tellTeamCannotSend("no-email-provider", "Review requests were asked for and email is not configured on the server (RESEND_API_KEY, RESEND_FROM_EMAIL).", biz.id);
    return `The review requests could not be sent just now, ${cannotSendWords(told, "nothing went out")}.`;
  }
  // The platform is Claude's (step 6): never a default. A play step reaches this through the loop (GOAL_LOOP_ACTIONS).
  const platform = String(args?.platform ?? "").trim();
  if (!platform) return `Nothing was held: which review site was not passed.\n\n${forClaude("send_review_requests takes platform (google, yelp, healthgrades, avvo, zillow, facebook, tripadvisor).")}`;
  const everyone = await getCustomersByBusinessId(biz.id);
  const chose = await reviewAskWho(biz, args, everyone);
  if (!("part" in chose)) return chose.say;
  const { aud, selected, part } = chose;
  const who = aud.kind === "named"
    ? part.sendable[0].name
    : aud.kind === "all"
      ? (part.noEmail.length || part.optedOut.length
          ? `${part.sendable.length} of your ${selected.length} customers`
          : `your ${part.sendable.length} customers`)
      : `the ${part.sendable.length} ${audienceLabel(aud)}`;
  const left = exclusionNote(part);
  return {
    note: `Ready to send ${platform} review requests to ${who}, check the recipients and press Send when you are ready.${recentDefaultSaid(aud) ? ` ${recentDefaultSaid(aud)}` : ""}${left ? ` ${left}` : ""}`,
    pending: {
      id: crypto.randomUUID(),
      kind: "send_review_requests",
      title: `${platform} review requests`,
      description: `Send ${platform} review-request emails to your customers`,
      platform,
      recipients: part.sendable.map((c) => ({ id: c.id, name: c.name, email: c.email! })),
    },
  };
}

export async function execApproveReviewResponse(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  _userId: number,
  args: { responseId?: number | string; all?: boolean | string },
): Promise<ExecResult> {
  const responses = await getReviewResponsesByBusinessId(biz.id);
  // "Post them all." Every draft, one after another, and one line each on how it went.
  if (args.all === true || String(args.all ?? "").toLowerCase() === "true") {
    const drafts = responses.filter((r) => r.status === "draft").sort((a, b) => a.id - b.id);
    if (!drafts.length) return `There are no drafted replies waiting. Nothing was posted.\n\n${forClaude("draft_review_response drafts a reply, one review per call.")}`;
    const notes: string[] = [];
    for (const d of drafts) notes.push(`- ${(await approveReviewReply(biz, _userId, d.id)).note}`);
    return [`**${drafts.length} repl${drafts.length === 1 ? "y" : "ies"} approved:**`, ...notes].join("\n");
  }
  // The drafted reply Claude named by its #id, and no other (the audit, 10-05: the newest draft was posted).
  const wantId = idOf(args.responseId);
  const resp = wantId != null ? responses.find((r) => r.id === wantId) : undefined;
  if (!resp) {
    return whichRecord({
      tool: "approve_review_response", arg: "responseId", what: "drafted reply", done: "approved or posted",
      // parse-only: our own #id format
      unknown: passed(args.responseId) ? `There is no drafted reply #${String(args.responseId).replace(/^#/, "").trim()}.` : undefined,
      candidates: responses.filter((r) => r.status === "draft").sort((a, b) => b.id - a.id)
        // parse-only: whitespace / typography
        .map((r) => ({ id: r.id, line: `"${(r.draftContent ?? "").replace(/\s+/g, " ").slice(0, 60)}"` })),
      none: "There is no drafted review reply waiting: draft one with draft_review_response first.",
    });
  }
  if (resp.status !== "draft") return "That reply was already handled.";
  // ⚠️ "posted" now means posted. This used to set `posted` on our own row and tell the
  // owner the reply was live on Google when nothing had been sent there. There IS a posting
  // path now (priority §4, server/gmb.ts): with the listing connected the reply goes to the
  // review through the v4 reply endpoint, and ONLY a 2xx flips the row to posted. With no
  // listing connected, or with Google's API access still unapproved, the old, honest
  // "ready for you to paste" wording below stands untouched.
  return (await approveReviewReply(biz, _userId, resp.id)).note;
}

// ── GEO probe cache ──────────────────────────────────────────────────────────
// The multi-engine probe (runGeoEngines) is the slow, billed part of a GEO analysis -
// it queries ChatGPT, Perplexity and Google AI live, and the score barely moves within
// a day, yet the model emits run_geo_analysis on nearly every growth turn. So cache the
// probe RESULT per business for 24h. The GEO action still runs in full around it, the
// "where do you stand / who ranks where" competitor analysis and the score card are
// unaffected, only the engines aren't re-hit every question. The GEO/SEO tab's "run
// analysis" button forces a fresh probe (force:true) and repopulates this cache, so a
// score the owner generates themselves is exactly what the chat reuses afterwards.
// In-process for now (a restart re-probes once); the score+report are also persisted, so
// nothing is lost, this only avoids the redundant live call within a session.
type BizRow = NonNullable<Awaited<ReturnType<typeof getBusinessByUserId>>>;
const GEO_PROBE_TTL_MS = 24 * 60 * 60 * 1000;
const geoProbeCache = new Map<number, { at: number; data: Awaited<ReturnType<typeof runGeoEngines>> }>();
async function runGeoEnginesCached(biz: BizRow, opts: { force?: boolean } = {}) {
  if (!opts.force) {
    const hit = geoProbeCache.get(biz.id);
    if (hit && Date.now() - hit.at < GEO_PROBE_TTL_MS) {
      console.error(`[GEO] probe reused from cache (<24h) for business ${biz.id}, skipped the live engines`);
      return hit.data;
    }
  }
  const data = await runGeoEngines({
    businessName: biz.name,
    industryLabel: industryLabel(biz.industry),
    location: biz.address,
    website: biz.website,
    description: biz.knowledgeBase,
    // What we already know about their Google listing, so the report can never advise them
    // to claim a profile we have plainly already read. See buildRecommendations.
    googlePlaceId: biz.googlePlaceId,
    reviewCount: biz.googleReviewCount,
    // A review request is offered only when somebody can be asked (Bug 334, as Bug 260).
    canAskForReviews: await canAskForReviews(biz.id),
    frozenQueries: await geoQueriesOf(biz.id),
  });
  geoProbeCache.set(biz.id, { at: Date.now(), data });
  return data;
}

// Competitor research as its OWN executable step, a focused, cheap version of the market
// report the GEO probe already produces, WITHOUT the multi-engine visibility probe. Reuses the
// same league-table rendering (`buildMarketReport` with `geo: null`), so "see where your
// competitors stand" COMPLETES with the named, ranked table instead of a shrug. Every source is
// real: `marketPositionFor` is a Places lookup cached per business per day, so this costs at most
// one search. The crew can only report what's out there, it doesn't invent rivals.
export async function execRunCompetitorAnalysis(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  args?: { focus?: string },
): Promise<ExecResult> {
  // No address, no "nearby". Both branches below fall back to searching Places for
  // "<thing> near nearby", which searches from nowhere in particular and returns
  // arbitrary businesses that were then presented as the owner's competition, on an
  // address-less account, i.e. usually a brand-new one. Say the honest reason instead.
  if (!locationHint(biz.address)) {
    return `I don't have your address on file yet, so I can't see who you're actually next to, any competitor read I gave you would be invented. Add your address in Settings and I'll map the businesses around you.`;
  }
  // ── A FOCUSED read: who nearby already offers THIS THING ─────────────────────────
  //
  // The research plan's second step. "Where you stand against event venues on reviews" is
  // the right answer to "who are my rivals" and the wrong answer to "is anyone near me
  // already doing paid recording sessions", which is what a research goal asks. So with a
  // `focus`, this is a Places text search for the offering near the business, and the
  // result says who, how far off, and how established they look. Nobody found is a real
  // finding too, either a gap or a warning, and is said as such rather than padded.
  const focus = (args?.focus ?? "").trim();
  if (focus) {
    try {
      const city = cityFromAddress(biz.address) || "nearby";
      const own = String(biz.name ?? "").trim().toLowerCase();
      const found = (await textSearchBusinesses(`${focus} near ${city}`))
        // resolver-ok: a business on Google Places against his own business's name, not a record of his
        .filter((b) => b.name.trim().toLowerCase() !== own);
      await insertActivityLog({
        businessId: biz.id, actorType: "ai", actorId: userId,
        action: "competitor_analysis_completed",
        details: `Who nearby offers "${focus}": ${found.length} found`,
      }).catch((e) => backgroundWriteFailed("the activity log line (competitor_analysis_completed)", e));
      if (!found.length) {
        return [
          `I looked for anyone around ${city} already offering ${focus} and found nobody listed for it.`,
          ``,
          `That cuts both ways: either the ground is open, or there's a reason nobody has taken it. The demand step above is what tells you which.`,
          ``,
          `Searched Google Places for "${focus} near ${city}".`,
        ].join("\n");
      }
      const established = found.filter((b) => b.reviewCount >= 20).length;
      return [
        `Here's who near ${city} already offers ${focus}: ${found.length} listed, ${established} of them established.`,
        ``,
        ...found.map((b) => {
          const rating = b.rating ? `${b.rating}★` : "no rating";
          const reviews = b.reviewCount ? `${b.reviewCount} review${b.reviewCount === 1 ? "" : "s"}` : "no reviews yet";
          const where = b.address.split(",")[0].trim();
          return `• ${b.name}: ${rating}, ${reviews}${where ? ` · ${where}` : ""}`;
        }),
        ``,
        established
          ? `${established} of these have twenty or more reviews, so the field is taken by people who've been at it a while. You'd be competing on something they don't offer, not on being first.`
          : `None of these has twenty reviews yet, so nobody owns this locally, the field is open but the demand is unproven, and the numbers step is what decides it.`,
        ``,
        `Searched Google Places for "${focus} near ${city}"; ratings and review counts are Google's.`,
      ].join("\n");
    } catch (e: any) {
      console.error("[execRunCompetitorAnalysis] focused read failed:", e?.message);
      return `I couldn't check who nearby offers ${focus} just now, worth another go in a moment.`;
    }
  }

  try {
    const v = resolveVertical(biz as any);
    const label = v.key === "generic" ? industryLabel(biz.industry) : v.label;
    // parse-only: plural of a label we print
    const peerLabel = `${label}${label.endsWith("s") ? "" : "s"}`;

    // THE REAL COMPETITOR READ: the businesses the AI engines NAME when a customer searches for
    // a business like this. That is who you actually compete with in search, far more useful
    // than a rating table. It rides on the CACHED GEO probe, so on the SEO plan the "measure"
    // step and this step share ONE probe (no extra cost); run alone, it pays for one probe.
    // A failed read is kept with its error and said below (the owner, 10-05), never swallowed.
    const geoRun = await runGeoEnginesCached(biz).then((g) => ({ g, err: "" }), (e: any) => ({ g: null, err: String(e?.message ?? e).slice(0, 300) }));
    const geo = geoRun.g;
    const rivals = (geo?.searchCompetitors ?? []).filter((r) => r.name && r.mentions > 0);

    // Secondary context: the Places review-standing table (how you stack up on reviews). Still
    // useful, the "close the review gap" step reads it, but no longer the whole story.
    const market = (await marketPositionFor(biz as any).catch((e) => optionalRead("the Places review standing", e))) ?? null;
    const [local, national] = await Promise.all([
      demographicsFor(biz.address).catch((e) => optionalRead("census demographics", e)).then((x) => x ?? null),
      nationalBaseline().catch((e) => optionalRead("the national baseline", e)).then((x) => x ?? null),
    ]);
    const report = buildMarketReport({
      businessName: biz.name,
      address: biz.address ?? null,
      peerLabel,
      table: market?.table ?? null,
      density: market?.density ?? null,
      demographics: local,
      neighbourhood: describeNeighbourhood(local, national),
      geo: null, // the visibility SCORE is run_geo_analysis's job; this card is standing only
      censusAttribution: CENSUS_ATTRIBUTION,
    });

    await insertActivityLog({
      businessId: biz.id, actorType: "ai", actorId: userId,
      action: "competitor_analysis_completed",
      details: `Competitor analysis for ${biz.name}: ${rivals.length} search rival(s)`,
    }).catch((e) => backgroundWriteFailed("the activity log line (competitor_analysis_completed)", e));

    // NOTE: the rivals are named in the RETURN value below (the step's own result line), so a
    // second feed card repeating them was pure duplication, removed. The only card this action
    // posts is the review-standing table, which shows something the reply does not.

    // Card: the review-standing league table (folded into the plan on a mission turn).
    if (report.sections.length || report.table) {
      if (!collectTurnPayload("market", report)) await insertFeedItemDirect({
        businessId: biz.id, feedType: "geo_report", agentType: "geo_seo",
        content: `How ${biz.name} stacks up on reviews nearby.`,
        metadata: { kind: "market_report", report },
      } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
    }

    if (rivals.length) {
      // First line = the green HEADING; everything after the blank line = the black-and-white
      // detail box (bullets). runReport.reportSteps splits on that first newline, so the summary
      // and the detail are never the same text twice. See server/runReport.ts.
      return [
        `Here's where you stand against the ${peerLabel} that come up when a customer searches for one near you.`,
        ``,
        `**Who the AI names when customers search, and you're not on the list:**`,
        ...rivals.map((r) => `• ${r.name}`),
        ``,
        `**What gets them named that you're missing:**`,
        `• A page that states the facts plainly, what you are, the streets you sit between, what you offer`,
        `• An active listing with a recent post, a profile with nothing new reads as closed, to customers and to the ranking`,
        `• Review volume, the single biggest lever for "near me" searches`,
        ``,
        // ⚠️ Do NOT name the steps that follow. This sentence was written for the SEO plan
        // and promised "the page, the post, the listings and the reviews", then the same
        // action ran inside "Win back regulars", which has no listings step and no reviews
        // step, and told the owner it was about to do two things it never would. This
        // action does not know which plan it is in, so it may only describe ITSELF.
        `That gap is what the rest of this plan is aimed at.`,
      ].join("\n");
    }
    if (report.table) {
      return `I mapped the ${peerLabel} nearby and where you stand on rating and review volume; it's on the card. ${geoRun.err ? `The AI search read did not run: ${geoRun.err}.` : "No AI engine named a clear set of rivals this time."}`;
    }
    return `I could not map the ${peerLabel} nearby: ${geoRun.err ? `the AI search read did not run (${geoRun.err}), and ` : ""}the map lookup found no table of them.`;
  } catch (e: any) {
    console.error("[execRunCompetitorAnalysis] failed:", e?.message);
    return `The competitor read stopped with an error: ${String(e?.message ?? e).slice(0, 300)}.`;
  }
}

/**
 * Open-web research as an executable step.
 *
 * The only action that looks OUTSIDE the business and its neighbourhood. Everything else
 * the crew does reads the owner's own records, their site, or the businesses around them;
 * this answers the questions none of that can, demand for a new service, what others
 * charge, what licence it needs, who supplies it.
 *
 * ⚠️ NO drill-through route (see shared/actionAgents.ts): the findings ARE the card. There
 * is no page in the product that holds a one-off answer about teeth whitening, and a link
 * to one that doesn't is worse than no link.
 *
 * ⚠️ Fails LOUDLY and honestly. `researchTopic` returns null when it found nothing it can
 * cite, and this says exactly that. A research action that quietly returns a plausible
 * paragraph is the one failure that would make every other finding untrustworthy too.
 */
export async function execWebResearch(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  args: { topic?: string; mode?: "answer" | "numbers" | "requirements" | "fact" },
): Promise<ExecResult> {
  const topic = (args?.topic ?? "").trim();
  const mode = args?.mode ?? "answer";
  if (!topic) return `Nothing was looked up: no topic was passed.\n\n${forClaude("web_research takes topic, the question in his words.")}`;

  try {
    // Give the search the business's own trade and town, so "what do others charge" comes
    // back about this kind of business in this area rather than the industry in general.
    const v = resolveVertical(biz as any);
    const label = v.key === "generic" ? industryLabel(biz.industry) : v.label;
    const where = cityFromAddress(biz.address);
    const context = [label, where ? `in ${where}` : ""].filter(Boolean).join(" ");

    // ⚠️ The business's own website goes in so it can be kept OUT of the answer. A live run
    // cited the owner's own membership prices as evidence of local rates, see isOwnDomain.
    // A fact about one named place is not about this trade in this town (New feature 24).
    const findings = await researchTopic(topic, mode, mode === "fact" ? undefined : context || undefined, biz.website ?? undefined);

    await insertActivityLog({
      businessId: biz.id, actorType: "ai", actorId: userId,
      action: "web_research_completed",
      details: `Researched "${topic}" (${mode}): ${findings ? `${findings.sources.length} source(s)` : "nothing citable"}`,
    }).catch((e) => backgroundWriteFailed("the activity log line (web_research_completed)", e));

    if (!findings) {
      return `I searched for solid information on ${topic} and couldn't find sources I'd stand behind. Nothing was guessed.\n\n${forClaude("web_research with a narrower topic may find sources; what he already knows can be worked from as he says it.")}`;
    }
    return formatFindings(topic, mode, findings);
  } catch (e: any) {
    console.error("[execWebResearch] failed:", e?.message);
    return `I couldn't reach the web to research ${topic} just now, worth another go in a moment.`;
  }
}

// Website audit as its OWN executable step, the on-page/technical signals search engines read
// (title, meta description, headings, FAQ, schema, reachability), scored, with the specific
// misses named. Reuses `analyzeWebsite` + `seoReadiness` (the same check the enrich flow runs).
// DIAGNOSIS ONLY: the crew cannot edit the owner's live site, so this reports what to fix, the
// honest boundary, and the "page engines can quote" step is what acts on it.
export async function execRunWebsiteAudit(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
): Promise<ExecResult> {
  // HIS WEBSITE IS THE ONE IN SETTINGS, ELSE THE ONE THIS APP HOSTS FOR HIM (the test lane's H1, 10-12: "I don't have your
  // website on file yet" while his site was live at /p/<id>). Only with neither is there nothing to audit.
  const { hostsLiveSite } = await import("./siteBuilder");
  // parse-only: URL / tel link format
  const hostedUrl = hostsLiveSite(biz as never) ? await (await import("./sitePublic")).siteHomeUrlOf(biz.id) : null;
  const site = biz.website || hostedUrl;
  if (!site) {
    return `There is no website to audit yet: none is in Settings and none is published here. Publish the site this app builds for you, or add your own address in Settings.`;
  }
  try {
    const signals = await analyzeWebsite(site);
    if (!signals?.reachable) {
      return `I couldn't reach ${site} to audit it${biz.website ? ", worth checking the address is right" : " just now"}.`;
    }
    const { score, checks } = seoReadiness(signals);
    const misses = checks.filter((c) => !c.pass).map((c) => c.label);
    const passes = checks.length - misses.length;
    const missBlock = misses.length
      ? `\n\n**What to fix:**\n${misses.map((m) => `• ${m}`).join("\n")}`
      : `\n\nEvery signal I check is already in place, nice.`;
    await insertActivityLog({
      businessId: biz.id, actorType: "ai", actorId: userId,
      action: "website_audit_completed", details: `Website audit: ${score}/100`,
    }).catch((e) => backgroundWriteFailed("the activity log line (website_audit_completed)", e));
    await insertFeedItem({
      businessId: biz.id, feedType: "geo_report", agentType: "geo_seo",
      content: `🔍 Website audit for ${biz.name}: **${score}/100**: ${passes} of ${checks.length} on-page signals in place.${missBlock}`,
      metadata: { link: "/geo-seo", cta: "View details" },
    }).catch((e) => backgroundWriteFailed("the note to his feed", e));
    return misses.length
      ? `Audited ${site}: **${score}/100**. What to fix: ${misses.join(", ")}.`
      : `Audited ${site}: **${score}/100**: the on-page basics are all in place.`;
  } catch (e: any) {
    console.error("[execRunWebsiteAudit] failed:", e?.message);
    return `I couldn't finish the website audit just now, worth another go in a moment.`;
  }
}

export async function execRunGeoAnalysis(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
): Promise<ExecResult> {
  // REAL multi-engine probe (ChatGPT/OpenAI, Perplexity, Google-AI/Gemini), each gated on
  // its own API key, cached per business for 24h, see runGeoEnginesCached. No invented
  // numbers; see server/geoEngines.ts.
  const data = await runGeoEnginesCached(biz);
  // Freeze the queries on the FIRST run, so every later run is measured against the same
  // questions and the score means something over time.
  if (data.queries?.length) {
    await freezeGeoQueries(biz.id, data.queries).catch((e) => backgroundWriteFailed("keeping the first GEO questions", e));
  }
  await insertGeoAuditReport({
    businessId: biz.id, businessName: biz.name, websiteUrl: biz.website ?? undefined, industry: biz.industry,
    geoScore: data.geoScore, reportContent: data.reportContent, chatgptStanding: data.chatgptVisibility,
    perplexityStanding: data.perplexityVisibility, googleAiStanding: data.googleAiVisibility,
    topIssueLines: data.topIssues, quickWinLines: data.quickWins,
  });
  await updateBusiness(biz.id, { geoScore: data.geoScore, geoScoreUpdatedAt: new Date() });
  // The audit's own fixes, in the result itself.
  //
  // ⚠️ It used to report "30/100, Not Found, Not Found, Not Found" and stop, a diagnosis
  // with no prescription, which is the least useful place to leave someone. The quick wins
  // were computed, stored, and then never shown unless the owner went hunting in a tab.
  const wins = (Array.isArray(data.quickWins) ? data.quickWins : [])
    .filter((w): w is string => typeof w === "string" && !!w.trim())
    // parse-only: whitespace / typography
    .map((w) => w.replace(/\s+/g, " ").trim());
  const winsBlock = wins.length
    ? `\n\n**What moves it:**\n${wins.map((w) => `• ${w}`).join("\n")}`
    : "";

  await insertFeedItem({
    businessId: biz.id, feedType: "geo_report", agentType: "geo_seo",
    content: `📊 GEO Analysis complete. Visibility score: **${data.geoScore}/100**. ChatGPT: ${GEO_VISIBILITY_SAID[data.chatgptVisibility]} | Perplexity: ${GEO_VISIBILITY_SAID[data.perplexityVisibility]} | Google AI: ${GEO_VISIBILITY_SAID[data.googleAiVisibility]}.${winsBlock}`,
    metadata: { geoScore: data.geoScore, link: "/geo-seo", cta: "View report" },
  }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  await insertActivityLog({ businessId: biz.id, actorType: "ai", actorId: userId, action: "geo_audit_completed", details: `GEO audit, score ${data.geoScore}/100` }).catch((e) => backgroundWriteFailed("the activity log line (geo_audit_completed)", e));
  const engineNote = data.anyConfigured ? " across ChatGPT, Perplexity, and Google AI" : "";
  // Lead with the biggest lever, not the tab. A score with a "view report" link asks the
  // owner to go and work out what to do; naming the first fix means they already know.
  // Lead with the biggest lever, not the tab. A score with a "view report" link asks the
  // owner to go and work out what to do; naming the first fix means they already know.
  //
  // Suppressed when the split below is about to name the same item, the first version
  // printed the identical sentence twice, once as "The biggest lever" and again as "I can
  // start on this now", which reads like the crew lost its place mid-message.
  const willNameActions = data.actions.some((a) => a.who === "crew" && a.prompt) || data.actions.some((a) => a.who === "owner");
  const lead = willNameActions ? "" : wins.length ? ` The biggest lever: ${wins[0]}` : " Open the GEO / SEO tab for the full report.";
  // ── The report, not just the score ─────────────────────────────────────────
  // "Run a geo analysis" should return what a consultant would hand over: where they sit
  // locally, who lives there, the named league table, and one thing to do about it. All
  // the parts already exist, this assembles and posts them as one card.
  //
  // Written with insertFeedItemDirect for the same reason as the partner picks: on a
  // strategy turn an ordinary feed card is folded into the plan summary, which would
  // reduce the whole report to a single line of receipt.
  try {
    const market = await marketPositionFor(biz as any);
    const [local, national] = await Promise.all([
      demographicsFor(biz.address).catch((e) => optionalRead("census demographics", e)).then((x) => x ?? null),
      nationalBaseline().catch((e) => optionalRead("the national baseline", e)).then((x) => x ?? null),
    ]);
    const v = resolveVertical(biz as any);
    const label = v.key === "generic" ? industryLabel(biz.industry) : v.label;

    const report = buildMarketReport({
      businessName: biz.name,
      address: biz.address ?? null,
      // parse-only: plural of a label we print
      peerLabel: `${label}${label.endsWith("s") ? "" : "s"}`,
      table: market?.table ?? null,
      density: market?.density ?? null,
      demographics: local,
      neighbourhood: describeNeighbourhood(local, national),
      geo: {
        score: data.geoScore,
        chatgpt: GEO_VISIBILITY_SAID[data.chatgptVisibility],
        perplexity: GEO_VISIBILITY_SAID[data.perplexityVisibility],
        googleAi: GEO_VISIBILITY_SAID[data.googleAiVisibility],
        quickWins: wins,
      },
      censusAttribution: CENSUS_ATTRIBUTION,
    });

    if (report.sections.length || report.table) {
      if (!collectTurnPayload("market", report)) await insertFeedItemDirect({
        businessId: biz.id,
        feedType: "geo_report",
        agentType: "geo_seo",
        content: `Local market analysis for ${biz.name}.`,
        metadata: { kind: "market_report", report },
      } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
    }
  } catch (e: any) {
    console.error("[execRunGeoAnalysis] market report failed:", e?.message);
  }

  // State the raw evidence next to the score.
  //
  // The score is confidence-adjusted, so a perfect run reads 86 rather than 100 and an owner
  // has every right to ask why. "Named in 12 of 12 checks" is the fact behind it: they can
  // see the measurement was clean and that the number is deliberately cautious, rather than
  // suspecting we marked them down. A score you can't interrogate is a score you don't trust.
  const evidence = data.sampleSize > 0 ? ` Named in ${data.observedHits} of ${data.sampleSize} checks.` : "";

  // Close with one thing I'll do and one thing only they can do.
  //
  // A score plus a list of advice leaves an owner to work out what happens next, and the
  // honest answer is that some of it is ours and some of it isn't. Saying which is which -
  // and offering the exact words that start the work, turns a report into a next step.
  // Close like a consultant who has already done the analysis: the two things that would
  // actually move the number, each specific enough to start today, each with an offer to
  // start it. Not a checklist handed over at the door.
  const [customers, signals] = await Promise.all([
    getCustomersByBusinessId(biz.id),
    biz.website ? analyzeWebsite(biz.website).catch((e) => optionalRead("the website's own signals", e)).then((x) => x ?? null) : Promise.resolve(null),
  ]);
  const opts = geoOptimizations({
    geoScore: data.geoScore,
    reviewCount: biz.googleReviewCount ?? null, // Rule 4: a listing count not on file is not 0
    // Who can be asked for a review, not every contact (Bug 334): none on a brokerage with no closed deal.
    customerCount: (await canAskForReviews(biz.id)) ? customers.length : 0,
    hasFaq: !!signals?.hasFaq,
    hasSchema: !!signals?.hasSchemaOrg,
    siteReachable: !!signals?.reachable,
    queries: data.queries,
  });

  // Handed to the turn instead of glued onto this note. The note becomes a one-line
  // receipt; the offer is emitted once, at the end of the turn, where the owner reads it.
  const closer = optimizationsLine(data.geoScore, opts);
  if (closer) collectTurnPayload("closer", closer);

  return `Done, your GEO visibility score is ${data.geoScore}/100${engineNote}.${evidence}${lead}`;
}

/**
 * Find real nearby businesses and put them IN THE CHAT as cards the owner can act on.
 *
 * The point of routing this through the orchestrator (rather than leaving it on the
 * Co-Marketing page) is that "how do I get more customers?" and "who could I team up
 * with?" are the same question about the same street, the owner shouldn't have to know
 * which tab answers it.
 *
 * The card payload rides in the feed item's `metadata`, not in the chat reply: chat
 * history is text-only (`chatMessages` has no JSON column), so anything richer would
 * vanish on reload. `insertFeedItemDirect` because a strategy turn folds ordinary feed
 * cards into the plan summary, right for a receipt, wrong for the answer itself.
 */
/**
 * Write an introduction to ONE named local business and park it for review.
 *
 * This is what an opportunity card's "Pitch your space" / "Write an intro" button runs.
 * Before it existed those buttons had no handler, and an offer with nothing behind it is
 * precisely what the offers registry exists to make impossible.
 *
 * ⚠️ DRAFTS ONLY. The pitch lands in Co-Marketing with status "proposed" and no sent
 * timestamp. Emailing a real local business who never opted in stays behind the explicit
 * one-per-click confirm on that page, this action cannot send, and must never learn to.
 */
/**
 * Partner pitch as a goal step, catalog row 78. `draft_partner_outreach` needs a NAME: the one
 * Claude typed, else the closest of the partners the discovery step found, read from the stored
 * list on screen (server/partnerPicks.ts), never from the step's result prose (10-05). No
 * discovery yet → no pitch, said plainly.
 */
async function execDraftPartnerPitch(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  args: { partnerName?: string; angle?: string },
): Promise<ExecResult> {
  const typed = (args?.partnerName ?? "").trim();
  const found = typed ? null : closestPick(partnerPicks(biz.id));
  const name = typed || found?.name || "";
  if (!name) {
    return `There is no partner on file to pitch. Nothing was drafted.\n\n${forClaude("find_partners names the closest fits; draft_partner_pitch with partnerName drafts a pitch to the business he names.")}`;
  }
  return execDraftPartnerOutreach(biz, { partnerName: name, angle: args?.angle, ...(found?.placeId ? { placeId: found.placeId } : {}) });
}

export async function execDraftPartnerOutreach(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  args: { partnerName: string; angle?: string; placeId?: string },
): Promise<ExecResult> {
  const name = (args.partnerName ?? "").trim();
  if (!name) return "";

  // Look the business up when the caller didn't hand us a listing.
  //
  // The market tile's button carries only a NAME, so without this the draft was written
  // blind: no listing meant no website, no website meant no published email, and every
  // outreach ended "couldn't find an email, use their contact form". Looking them up is
  // one cached Places call, and it's the difference between a draft the owner can send and
  // a draft that's homework.
  let placeId = args.placeId?.trim() || null;
  if (!placeId) {
    const resolved = await resolveEntity(
      name,
      { lat: null, lng: null, city: cityFromAddress(biz.address) },
      "market_business",
    ).catch((e) => optionalRead("the business's Places match", e));
    if (resolved?.placeId) placeId = resolved.placeId;
  }

  const r = await draftOutreachToBusiness(biz, {
    partnerName: name, angle: args.angle, placeId,
  });
  if (!r.partnershipId) return `I couldn't start an introduction to ${name} just then, try again in a moment.`;

  // The receipt's promise must match reality. "Review & send" on a draft with no email is
  // a button that walks the owner into an error, so the CTA and the copy change with what
  // we actually found. No email but a phone number? Hand the number over: for a small
  // business, "call them" with the draft as a script is a real next step, not a failure.
  const receipt = r.hasEmail
    ? `🤝 Drafted an introduction to ${name}, found their contact address, so it's ready to send once you've read it.`
    : r.phone
      ? `🤝 Drafted an introduction to ${name}. No published email. Call them on ${r.phone}, using the draft as your script.`
      : `🤝 Drafted an introduction to ${name}. No published contact details, keep the draft handy for when you reach them.`;

  // ⚠️ The receipt card, like every other exec handler writes. Without it this turn was
  // INVISIBLE: the note went into the API reply, but the feed, which is what the owner
  // is looking at, got no row at all. They pressed "Write an intro", landed in the
  // assistant, and watched nothing happen. The reply string below still matters (it is
  // next turn's history); this is what actually reaches the screen.
  try {
    await feedOutsideTurn({
      businessId: biz.id, feedType: "briefing", agentType: "co_marketing",
      content: receipt,
      metadata: { link: "/co-marketing", cta: r.hasEmail ? "Review & send" : "Review the draft" },
    } as any);
  } catch (e: any) {
    // Loud, not silent. A swallowed error here IS the "pressed the button, nothing
    // happened" bug, the reply text survives in history while the screen shows nothing.
    console.error("[draft_partner_outreach] receipt insert failed:", e?.message);
  }
  // Say plainly whether we found a way to reach them. "Drafted" reads as done, and an
  // owner who assumes it sent is the worst outcome here.
  // Sending is a sentence in the chat now (New feature 20): send_partner_pitch, by the #id.
  const reach = r.hasEmail
    ? `I found a published contact address on their site.\n\n${forClaude(`send_partner_pitch with partnerId ${r.partnershipId} sends it, only after his yes.`)}`
    : r.phone
      ? `I couldn't find a published email, but their number is ${r.phone}, the draft works as a script for the call.`
      : "I couldn't find published contact details for them, so keep the draft handy for when you reach them.";
  return `Drafted an introduction to ${name}. Nothing has gone out, read it first. ${reach}`;
}

export async function execFindPartners(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  args: { mode?: "partner" | "customer"; focus?: string },
): Promise<ExecResult> {
  const mode = args.mode === "customer" ? "customer" : "partner";
  // `focus` is what the owner is actually promoting when it isn't just "the business" -
  // a new room, service or venture. Without it we'd search on the account's vertical and
  // return partners for the wrong thing entirely.
  const focus = (args.focus ?? "").trim();
  const { businesses, categories } = await findPartnersFor(biz, { limit: 5, mode, focus });

  // No Places key, or nothing nearby: hand back the CATEGORIES rather than nothing, so
  // the owner still knows what to look for. Never invent business names.
  if (!businesses.length) {
    const types = categories.map((c) => c.category).filter(Boolean);
    return types.length
      ? `I couldn't pull live listings nearby, but the ${mode === "customer" ? "kinds of business worth approaching" : "types of partner worth approaching"} are: ${types.join(", ")}.`
      : `I couldn't find nearby businesses to approach automatically, add one by name in Co-Marketing and I'll draft the outreach.`;
  }

  // Outside a turn the picks are on Today, never in his chat (Bug 394).
  if (!collectTurnPayload("partners", { mode, partners: businesses })) await insertFeedItemDirect({
    businessId: biz.id,
    feedType: "task_update",
    agentType: "system",
    content: mode === "customer"
      ? `Found ${businesses.length} nearby businesses that could become customers.`
      : `Found ${businesses.length} nearby businesses worth partnering with.`,
    metadata: { kind: "partner_picks", mode, partners: businesses },
  } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));

  await insertActivityLog({
    businessId: biz.id, actorType: "ai", actorId: userId,
    action: "partners_discovered", details: `${businesses.length} ${mode} candidates near ${biz.name}`,
  }).catch((e) => backgroundWriteFailed("the activity log line (partners_discovered)", e));

  // THE FIVE, SHOWN AND KEPT (New feature 20). The new shell and the phone draw a list card,
  // not the old partner cards, so the five are a list numbered P1 to P5; and what was on
  // screen is kept for this conversation (server/partnerPicks.ts), so "track P1 and P3" in a
  // later turn acts on exactly these without another paid lookup.
  const picks = rememberPartnerPicks(biz.id, mode, focus, businesses);
  addTurnCard(partnerPicksCard(picks));
  const closest = closestPick(picks)!;
  const near = closest.distanceMiles != null ? ` (${closest.distanceMiles} mi)` : "";
  return [
    mode === "customer"
      ? `Found ${picks.picks.length} nearby businesses that could buy from you, best fit first; closest is ${closest.name}${near}.`
      : `Found ${picks.picks.length} nearby businesses worth partnering with, best fit first; closest is ${closest.name}${near}.`,
    partnerPicksLines(picks),
    `Nobody has been contacted.`,
    forClaude(`track_partners with ids (each business's id here, never its number on screen) saves each he picks with a drafted ${mode === "customer" ? "approach" : "pitch"}; nothing is sent without his yes. The ids: ${partnerPickIds(picks)}.`),
  ].join("\n");
}

// Talk-to-edit the AI's knowledge: APPENDS the owner's new facts to the existing
// knowledgeBase (never overwrites, so nothing is ever lost), used across every
// AI feature (marketing copy, review replies, the receptionist).
async function execUpdateKnowledge(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  _userId: number,
  args: { facts?: string },
): Promise<ExecResult> {
  const facts = (args.facts ?? "").trim();
  if (!facts) return `Nothing was kept: no facts were passed.\n\n${forClaude("update_knowledge_base takes facts, what he said about his business.")}`;
  // Learned facts go to crewMemory, SEPARATE from the owner's description
  // (biz.knowledgeBase), so "Enrich from website" (which rewrites the description)
  // can never wipe what the crew has learned.
  const existing = ((biz as any).crewMemory ?? "").trim();
  // The same fact already kept as a line of its own is not kept twice; a fact inside a longer line is kept (rule 14, 10-16: no part-of-text match drops what he said).
  const already = !!existing && existing.split("\n").some((l: string) => l.trim().toLowerCase() === facts.toLowerCase());
  // WHAT HE TOLD IT IS KEPT WHOLE (the owner's order from the limits audit, 10-13): past 8,000 characters every new fact was dropped while the reply said it was kept.
  const merged = already ? existing : existing ? `${existing}\n${facts}` : facts;
  await updateBusiness(biz.id, { crewMemory: merged, knowledgeBaseUpdatedAt: new Date() } as any);
  // WHAT IS ON FILE NOW, READ BACK (rule 5): the knowledge as stored is the knowledge written, or nothing is said as kept; the
  // feed says it was added only when it was new.
  const kept = String(((await getBusinessById(biz.id)) as { crewMemory?: string | null } | undefined)?.crewMemory ?? "").trim() === merged.trim();
  if (!kept) return `It could not be kept just now: your business knowledge does not hold it. Say it again in a moment.`;
  if (!already) await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: "system",
    content: `🧠 Added to your business knowledge: "${facts}"`,
    metadata: { link: "/settings", cta: "View profile" },
  }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return already
    ? "Got it. I already had that noted, so nothing to add."
    : `Done. I'll remember that: "${facts}". I'll use it across your marketing, review replies, and the receptionist.`;
}

// Publish a block onto the business's hosted LIVE PAGE (/p/:businessId), the page the
// owner edits by talking, embeddable on their own website.
//
// CLAUDE DECIDES, THE OWNER SAYS YES (Improvement 34). No pattern reads the owner's sentence
// to refuse the call, to swap in their words for Claude's body, or to decide whether it goes
// live now. Claude's block is HELD as a pending confirmation (the gateway modal), shown
// exactly, and published only on the owner's yes via dashboard.approveLivePagePublish. A
// public page is the one place nothing ships unseen.
export async function execPublishToSite(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  _userId: number,
  args: { kind?: string; title?: string; body?: string; endsOn?: string; endsWhen?: string },
  tz?: string,
  yes: { approved?: boolean; said?: string } = {},
): Promise<ExecResult> {
  // parse-only: a typed block kind checked against the enum
  const kind: LivePageBlockKind = (["offer", "announcement", "update"] as const).includes(args.kind as LivePageBlockKind)
    ? (args.kind as LivePageBlockKind)
    : "update";
  const body = (args.body ?? "").trim();
  const title = (args.title ?? "").trim() || body.split(/[.!?\n]/)[0].trim().slice(0, 80);
  if (!body && !title) {
    return `Nothing was published: no words were passed.\n\n${forClaude("publish_to_site takes body, his words for the page, and title.")}`;
  }
  // The last day it shows is the ISO date Claude typed (the hardcoding audit, 10-05); the block
  // itself is held for the owner's yes below, so he sees the end before anything is public.
  const lastSaid = String(args.endsOn ?? args.endsWhen ?? "").trim();
  const expiresAt = endOfDay(lastSaid, tz)?.toISOString() ?? null;
  // A LAST DAY HE GAVE THAT IS NOT UNDERSTOOD PUBLISHES NOTHING (the desk, 10-10): the block was held, and then
  // shown, with no last day and no word.
  if (lastSaid && !expiresAt) {
    return `Nothing was published: the last day it shows could not be understood.\n\n`
      + forClaude(`endsOn came as "${lastSaid.slice(0, 80)}". Pass the last day like 2026-10-31 (${HOW_TO_TYPE_A_DAY}); when what he said is not one day, ask him. Then call publish_to_site again now with the same arguments and that endsOn; leave endsOn out only when he gave no last day.`);
  }
  // HIS OWN WORDS GO LIVE ON HIS YES (the review of 09-30). "Put this on my page: closed Monday"
  // was held, he said yes, and it then stopped at a second Publish press, which the phone does
  // not have. When the step runs on his yes and the text is what he typed, he has seen every
  // word: it is published. Text Claude composed keeps its second look (the card below).
  // parse-only: whitespace and case, for the verbatim check
  const flat = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  // parse-only: verbatim check: the block is his own typed text, copied, no meaning read
  if (yes.approved && body && flat(yes.said ?? "").includes(flat(body))) {
    const block = await publishToLivePage(biz.id, { kind, title: title || body.slice(0, 80), body, expiresAt });
    const publicUrl = await (await import("./sitePublic")).siteHomeUrlOf(biz.id);
    if (!inTurn()) await insertFeedItemDirect({
      businessId: biz.id, feedType: "task_update", agentType: "web_assistant",
      content: `📣 Published to your Live Page: "${block.title}".`,
      metadata: { link: "/web-assistant", cta: "View your Live Page", url: publicUrl },
    } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
    // PUBLISHED, AS A LABEL (the owner's PLAN 11-02 step 5): the block now public is said so by the label "sent".
    (await import("./_core/judgmentLabels")).labelJudgment("sent", "live_page_block", [], [String(block.title ?? "")]);
    return `Published to your Live Page: "${block.title}". It is public now at ${publicUrl}.`;
  }
  return {
    note: `Here is the block for your Live Page; nothing is public yet. Review it and press Publish.`,
    pending: {
      id: crypto.randomUUID(),
      kind: "publish_live_page",
      title: "Publish to your Live Page",
      description: "It goes on your public page only when you say yes",
      recipients: [],
      livePage: { kind, title: title || body.slice(0, 80), body: body || title, expiresAt },
    },
  };
}

/**
 * A goal step or a task with NOBODY WATCHING (autopilot, Today's "Do it"), through the same
 * Claude turn: no conversation history, no reply written to a conversation, every tool through
 * the unattended door (which refuses anything that reaches a customer or the public without
 * the owner's own sentence, and holds sends for a yes), and no change to a record. It reports
 * what ran, or the step goes back to the owner with Claude's words.
 */
export async function goalStepThroughLoop(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  instruction: string,
  opts: {
    tz?: string | null; said?: string; heldFor?: { missionId: number; moveId: number } | null;
    /**
     * ONLY THESE WRITE: an unattended job's own ops (typed kind and op). Any other write is
     * not done and not held, so no waiting item is made from it.
     */
    onlyRuns?: string[];
    /**
     * EVERY WRITE HELD FOR HIS YES (New feature 96: what a file holds goes into his book "on his yes"; restored 10-19 for the
     * import of a file added without a message, fileImport.ts). A tool that writes is saved as a held step with these words
     * (the file's own, whole), never run here; `runs` names the ops that do run (the file's own naming, upload op name, which
     * starts its import).
     */
    holdWrites?: { said: string; from: string; runs?: string[]; /** The upload it is read from (D2: one writer per upload). */ uploadId?: number };
    /** An unattended job's files in the sandbox from the start, and its own time and money. */
    filesSent?: number[]; budget?: { ms: number; usd: number }; model?: string;
    /** Which unattended job this turn is, on its trace row (the autopilot, Do it now, a file named, a report read). */
    source?: string;
    /** Who the turn is for, on its trace row (chatTrace.ts TraceCaller): the autopilot, or a job in the background. */
    caller: TraceCaller;
  },
): Promise<{ kind: "ran"; actions: string[]; args: Array<Record<string, unknown>>; notes: string[]; held: boolean; heldIds: number[] } | { kind: "owner"; note: string; heldIds: number[] } | { kind: "failed"; note: string }> {
  const mod = moduleById(await moduleForBusiness(biz.id));
  const tz = zoneOf(biz);
  const actions: string[] = [];
  const argsRan: Array<Record<string, unknown>> = [];
  const notes: string[] = [];
  let held = false;
  /** The held steps this turn saved for his yes (holdWrites), by id. */
  const heldIds: number[] = [];
  const headless = async (action: string, args: Record<string, unknown>, /** Claude's own call, not one built by code or saved. */ claudeCall = false): Promise<{ text: string; refused?: boolean }> => {
    // A capability of this business that writes nothing (its `reads`).
    const reads = capabilityReads(mod).has(action);
    // parse-only: tool name in a typed list
    if (opts.onlyRuns && !reads && !opts.onlyRuns.includes(action)) {
      return { text: "Not done: this step runs only its own job's ops; nothing was changed or held.", refused: true };
    }
    // parse-only: tool name in a typed list
    if (opts.holdWrites && !reads && !(opts.holdWrites.runs ?? []).includes(action)) {
      // Not run: saved for his yes with the file's own words (whole), shown with what it does and where it came from.
      const id = await saveHeldStep(biz.id, {
        tool: action, args, said: opts.holdWrites.said, why: `read from ${opts.holdWrites.from}`,
        shown: `${stepLabel(action, args)} (from ${opts.holdWrites.from})`, fromConversation: false, fromFile: opts.holdWrites.from,
        ...(opts.holdWrites.uploadId != null ? { fromUploadId: opts.holdWrites.uploadId } : {}),
      });
      held = held || !!id;
      if (id) heldIds.push(id);
      return { text: id ? `Held for his yes (#${id}); nothing was changed yet.` : "It could not be held for his yes, so nothing was done." };
    }
    const out = await executeGoalActionHeadless(biz, userId, { action, args, note: "" }, { brief: instruction, tz: opts.tz ?? tz, said: opts.said, claudeCall });
    if ("blockedToOwner" in out) return { text: out.forModel ?? out.blockedToOwner, refused: true };
    // A lookup finishes nothing: only what did something is counted for the step or the task.
    if (reads) return { text: out.forModel ?? out.note };
    actions.push(action); argsRan.push(args); notes.push(out.note);
    if (out.held) held = true;
    return { text: out.forModel ?? out.note };
  };
  // Counted against this account (the review of 09-30): an autopilot step or a Do it press ran
  // outside any usage scope, so its model calls were written with no business and feature
  // "other", and the cost per account missed them. A scope already set (the chat's) is kept.
  // ONE TURN, ONE TRACE ROW (G3.14a): an unattended turn is written to chatTraces like the chat's, with the Phase 4
  // columns (its turn id, what its model calls cost, what tool discovery did), and its aiUsage rows carry the same turn id.
  // rule4-ok: the code path that made the write, set by code; not a fact he gave
  const turnId = `${opts.source ?? "unattended"}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const outcome = await withTurn(turnId, () => withUsage({ businessId: biz.id, feature: currentUsage().feature ?? "goalstep" }, () => runToolLoop({
    biz: { id: biz.id, name: biz.name }, module: mod as never, message: instruction, freshThread: true, heldFor: opts.heldFor ?? null,
    tz: opts.tz ?? tz,
    ...(opts.filesSent ? { filesSent: opts.filesSent } : {}), ...(opts.budget ? { budget: opts.budget } : {}), ...(opts.model ? { model: opts.model } : {}),
    run: async ({ tool, args, heldTaskId }) => {
      if (tool === QUERY_RECORDS) return runQueryRecords(biz.id, args as QueryToolArgs, await recordsFor(biz.id), tz);
      if (tool === CHANGE_RECORD) {
        // AN UNATTENDED TURN RUNS ONLY THE OPS IT NAMES (opRun, typed kind and op). Any other change to his records from a step nobody watched is the owner's: with onlyRuns, not done;
        // any other step, held for his yes as a held step, made on his yes; never made here.
        const run = opRun(String(args.kind ?? ""), String(args.op ?? ""));
        // parse-only: a typed run name in a typed list
        if (![...(opts.onlyRuns ?? []), ...(opts.holdWrites?.runs ?? [])].includes(run)) {
          if (opts.onlyRuns || opts.holdWrites) return headless(tool, args, heldTaskId == null);
          const id = await saveHeldStep(biz.id, { tool, args, said: opts.said ?? instruction, why: "a change to your records from a step done on its own", shown: stepLabel(tool, args), fromConversation: false });
          held = held || !!id;
          return { text: id ? `Held for his yes (#${id}); nothing was changed yet. A change to a record is his to make.` : "A change to a record is the owner's to make; it could not be held for his yes, so it was not done on this step." };
        }
        const out = await execChangeRecord(biz.id, args as never, instruction, await recordsFor(biz.id), { againStaysHeld: true });
        actions.push(run); argsRan.push(args); notes.push(out.text);
        if (out.held) held = true;
        return { text: out.text };
      }
      return headless(tool, args, heldTaskId == null);
    },
  })));
  // rule4-ok: the code path that made the write, set by code; not a fact he gave
  await traceUnattended(biz.id, instruction, outcome, { turnId, source: opts.source ?? "unattended", caller: opts.caller, model: opts.model });
  if (outcome.kind === "worked" && actions.length) return { kind: "ran", actions, args: argsRan, notes, held, heldIds };
  // Stopped without a decision: the step or task is left as it was, with why, as it is.
  if (outcome.kind === "defer" && outcome.failed) return { kind: "failed", note: forCustomer(directError("the AI call", "reason" in outcome ? String(outcome.reason) : "")) };
  const said = "reply" in outcome && typeof outcome.reply === "string" ? outcome.reply : "draft" in outcome && typeof outcome.draft === "string" ? outcome.draft : "";
  return { kind: "owner", note: (said || notes.join(" ") || "This step needs you: it could not be done on its own.").trim(), heldIds };
}

/**
 * THE TRACE ROW OF A TURN NOBODY WATCHED (G3.14a): the autopilot, Do it now, a file named in the background, a report
 * read, a scheduled action. The same row the chat writes (chatTrace.ts recordTurn): the steps in the order they ran with
 * the loop's own reads, the model, time, tokens, the checks, and the Phase 4 columns. `reason` says which job it was.
 * Never throws (recordTurn does not).
 */
async function traceUnattended(
  businessId: number, message: string,
  outcome: Record<string, unknown> & { kind: string; notes?: Awaited<ReturnType<typeof runToolLoop>>["notes"] },
  o: { turnId: string; source: string; caller: TraceCaller; model?: string | null },
): Promise<number | null> {
  const kind: "tools" | "spoke" | "defer" = outcome.kind === "worked"
    ? (Array.isArray(outcome.steps) && outcome.steps.length ? "tools" : "spoke")
    : "defer";
  const traced = withOwnReads(kind, outcome.notes?.lookups ?? [], Array.isArray(outcome.steps)
    ? (outcome.steps as Array<Record<string, unknown>>).map((st) => ({
        tool: String(st.tool ?? ""),
        args: st.args as Record<string, unknown> | undefined,
        text: typeof st.text === "string" ? st.text : undefined,
        ms: typeof st.ms === "number" ? st.ms : undefined,
        at: typeof st.at === "number" ? st.at : undefined,
        wrote: typeof st.wrote === "boolean" ? st.wrote : undefined,
        // Its typed judgment labels (FIX4 item A): on the trace, what the reply check read.
        ...(Array.isArray(st.labels) ? { labels: st.labels as never } : {}),
      }))
    : []);
  return recordTurn({
    businessId, caller: o.caller, message, outcome: traced.outcome, steps: traced.steps,
    model: o.model ?? routerModel() ?? null,
    ms: typeof outcome.ms === "number" ? outcome.ms : undefined,
    tokens: (outcome.tokens as never) ?? undefined,
    reason: `unattended: ${o.source}${outcome.kind === "defer" && typeof outcome.reason === "string" ? `; ${outcome.reason}` : ""}`,
    verdicts: outcome.notes?.verdicts,
    turnId: o.turnId,
    costMicros: outcome.notes?.cost?.micros ?? null,
    discovery: outcome.notes?.discovery ?? null,
  });
}

/**
 * A STEP SAVED WHILE IT WAITED FOR THE OWNER'S YES, RUN ON THEIR APPROVE (New feature 32).
 * The same executors as the chat: the trade's own tool, or the shared action. It runs
 * exactly what was saved. A send that stops at its own confirmation (the recipients, for a
 * campaign or review requests) says so, rather than sending to everyone.
 */
export async function runSavedStep(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {}, step: HeldStep, /** The waiting item his tap answered. */ heldTaskId?: number,
): Promise<{ text: string; pending: boolean; refused?: boolean; confirm?: PendingConfirmation }> {
  // A capability's step runs through the one door below with the rest (executeGoalActionHeadless), on his approve.
  // A CHANGE TO HIS RECORDS HELD FOR HIS YES (a step nobody watched, a file read in the background): his approve is his yes,
  // so it is made through the one door that changes a record, by its ops' own rules (one that waits for his yes waits again).
  if (step.tool === CHANGE_RECORD) {
    const out = await execChangeRecord(biz.id, step.args as never, step.said ?? "", await recordsFor(biz.id));
    return { text: out.text, pending: false };
  }
  const out = await executeGoalActionHeadless(biz, biz.userId, { action: step.tool, args: step.args, note: "" }, { brief: step.said, tz: biz.timezone, said: step.said, approved: true, ...(heldTaskId != null ? { heldTaskId } : {}) });
  if ("blockedToOwner" in out) return { text: out.blockedToOwner, pending: false, refused: true };
  return { text: out.note, pending: !!out.pending, ...(out.pending ? { confirm: out.pending } : {}) };
}

/**
 * The one door into the shared exec handlers for everything that is not a trade module's own
 * tool: the chat's tool loop, a goal step (server/goalStepTurn.ts), the Autopilot Queue
 * (server/autopilot.ts), a held step on its approve, and Today's "Do it".
 *
 * The handlers live in this module's scope, so the entry is exported FROM here rather than
 * extracting them. `brief` is the step's own words, standing in for the owner's message;
 * `said` is the owner's own sentence when there is one.
 *
 * Gates are PRESERVED, not bypassed:
 *  - a tool this account's trade does not own is refused, and arguments are checked against
 *    their schema before any handler sees them;
 *  - a paid lookup (find_partners, run_geo_analysis) is band 3 with spendsMoney
 *    (shared/bands.ts), so every caller holds it for the owner's yes before it gets here;
 *  - a held send comes back as `held` so the caller can block the step on the approval;
 *  - an action outside the list is refused, not guessed at: `blockedToOwner` is the truthful
 *    "the crew can't do this one alone" answer.
 *
 * Play completion and outcome capture run on every action that was not held, so work done
 * anywhere feeds the Game Plan and the growth loop's learning the same way.
 */
export async function executeGoalActionHeadless(
  biz: Awaited<ReturnType<typeof getBusinessByUserId>> & {},
  userId: number,
  decision: { action: string; args: Record<string, unknown>; note: string },
  opts: { brief: string; tz?: string | null; said?: string; /** Run on the owner's yes to a step he was shown (a saved, held step). */ approved?: boolean;
    /** The waiting item that yes answered (aiTasks), handed to the capability's run. */
    heldTaskId?: number;
    /** Claude's own call in this turn: an argument its schema does not name is refused before it runs (server/unknownArgs.ts). */
    claudeCall?: boolean;
    /** A scheduled run (runDueScheduledActions): a drafting handler skips its own feed line, the scheduler posts one. */
    silent?: boolean },
): Promise<{ note: string; held: boolean; pending?: PendingConfirmation; forModel?: string } | { blockedToOwner: string; forModel?: string }> {
  const run = async (): Promise<ExecResult | { blockedToOwner: string; forModel?: string }> => {
    /**
     * Validate the arguments before any handler sees them.
     *
     * The old planner always did this. The HEADLESS paths did not: a goal step, a
     * scheduled job and the Do-it-now button all reached a handler with whatever a model
     * produced, cast to `never` so the compiler stopped asking questions.
     *
     * That is the wrong place to save a line. These are the paths that run with nobody
     * watching, so a malformed argument surfaces as a half-made campaign or a silent
     * no-op rather than as an error somebody sees. And an argument that fails its schema
     * is not a small problem: it means the model produced something the handler cannot
     * use, which is exactly when it is inventing.
     *
     * A failure hands the work back to the owner, which is the same honest answer this
     * path already gives for an action the crew cannot do.
     */
    /**
     * Does this account's trade own this tool.
     *
     * Checked before the arguments, because "which trade is this" is a cheaper and more
     * fundamental question than "are these arguments well formed". A real-estate tool
     * reaching a music account is not a malformed request, it is the wrong product, and
     * it must not run even if every argument is perfect.
     */
    if (!(await toolIsAllowed(biz.id, decision.action))) {
      console.warn(`[headless] refused ${decision.action}: not part of this business's module`);
      return {
        blockedToOwner: `That is not something this account does, so I have not run it.`,
      };
    }

    /**
     * A CAPABILITY, THROUGH THE ONE CHECK AND ITS ONE RUN (step 4; server/capabilities/): this business's own (a trade's
     * capability for another trade's business was refused above), its arguments checked against its one form (chatRouter.ts
     * checkArgs: on Claude's own call an argument the form does not have is refused, its fault named to Claude; a saved step,
     * a schedule or a goal step runs the arguments it was saved with), then its run. What releases a held message runs only
     * on his own words (runCapability).
     */
    const cap = capabilityFor(moduleById(await moduleForBusiness(biz.id)), decision.action);
    if (cap) {
      // NULL IS NOT A VALUE THE MODEL HAS: an optional field it had nothing for comes as null, and is an absence.
      const given = Object.fromEntries(Object.entries(decision.args ?? {}).filter(([, v]) => v !== null && v !== undefined));
      const checked = checkArgs(cap.form as never, given, { refuseUnknown: !!opts.claudeCall, label: decision.action });
      if (!checked.ok && checked.unknown?.length) {
        console.warn(`[headless] refused ${decision.action}: not a field here: ${checked.unknown.join(", ")}`);
        return { blockedToOwner: unknownForOwner(checked.unknown), forModel: unknownRefusal(decision.action, checked.unknown, checked.fields ?? []) };
      }
      if (!checked.ok) {
        // Field names are code ("reviewId", "dueAt"); the owner reads words.
        const plain = (p: string) =>
          // parse-only: our own snake/camel key shown as words
          p.replace(/Id$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._]/g, " ").toLowerCase();
        const fields = Array.from(new Set((checked.issues ?? []).map((i) => plain(i.path)).filter(Boolean)));
        // rule4-ok: an error's own text when it has none; not a record's value
        console.warn(`[headless] refused ${decision.action}: ${checked.why ?? "the form refused it"}`);
        return {
          blockedToOwner: fields.length
            ? `I could not work out ${fields.join(", ")} for that one, so I have left it with you rather than guess.`
            : "I could not work out the details for that one, so I have left it with you rather than guess.",
          // For Claude, in the loop: which field and what it may be, so it calls again put right.
          // rule4-ok: an error's own text when it has none; not a record's value
          forModel: `Not run: ${namePossessive(decision.action)} form was refused: ${(checked.why ?? "a field had the wrong shape")}. Nothing ran. Call it again with that put right, every other field as before.`,
        };
      }
      // A SAVED STEP KEEPS WHAT WAS SETTLED AT ITS HOLD: the form's values are taken over the given ones, and a key the form
      // does not have stays as it was saved (on Claude's own call such a key was refused above).
      const out = await runCapability(cap, { biz: biz as never, userId, said: opts.said ?? "", brief: opts.brief, tz: opts.tz ?? null, claudeCall: !!opts.claudeCall, silent: !!opts.silent, approved: !!opts.approved, ...(opts.heldTaskId != null ? { heldTaskId: opts.heldTaskId } : {}) }, { ...given, ...checked.args });
      // THE RESULT'S DATA AND NEXT STEPS REACH THE MODEL (1ee): the run's forModel (answer, then {"data","next"}) is carried on, every tool.
      if (out.refused) return { blockedToOwner: out.text, forModel: out.forModel ?? out.text };
      return { note: out.text, ...(out.pending ? { pending: out.pending } : {}), ...(out.forModel ? { forModel: out.forModel } : {}) };
    }
    const args = decision.args as never;

    switch (decision.action) {
      // Pinned-only handlers (shared/playbooks/runnable.ts): a library row may be one of these
      // even though a free step never picks them. Each needs nothing a step can't supply.
      case "update_knowledge_base": return execUpdateKnowledge(biz, userId, args as never);
      case "draft_partner_pitch": return execDraftPartnerPitch(biz, args);
      // ── Offered to the chat's model and never runnable from its side ────────────────
      // Until 2026-09-25 these fourteen answered "the crew can't run this on its own yet"
      // whenever the MODEL called them (they ran only in the old planner, reached by a
      // hand-back the owner has since removed): adding or merging a customer, "what have
      // I sent", a poster, a new picture, reply-to-all reviews, a booking, a schedule.
      // The ones that reach people or the public run ONLY on the owner's own live
      // sentence (opts.said, the chat), never on an unattended step; and a send still
      // stops at its confirmation (returned as `pending`, shown by the chat).
      default: {
        // A step saved before its row was marked another trade's work: said as the goal step says it (one sentence maker).
        const gone = notAvailableBySavedAction(decision.action);
        if (gone) return { blockedToOwner: unbuiltNote(gone.title, gone.notAvailable) };
        return { blockedToOwner: `The crew can't run "${decision.action}" on its own yet. Open the goal in the Assistant and continue it from there.` };
      }
    }
  };

  // A call sent again answers with the first run's words, nothing run (no draft, no send, no write): the one rule, before
  // any of it runs (entities/store.ts answerOnce); a trade's tool answers the same way at its own door.
  const { out: r, again } = await answerOnce(biz.id, run);
  if (typeof r === "object" && r !== null && "blockedToOwner" in r) return r;
  const note = typeof r === "string" ? r : (r.note ?? "");
  const held = typeof r !== "string" && !!r.pending;
  // A repeat ran nothing: the play and the outcome were counted on the first run.
  if (!held && !again) {
    await completePlayForAction(biz.id, decision.action).catch((e) => backgroundWriteFailed("advancing the game plan play", e));
    void recordActionOutcome(biz.id, decision.action, note).catch((e) => backgroundWriteFailed("recording the action's outcome", e));
  }
  return { note, held, ...(typeof r !== "string" && r.pending ? { pending: r.pending } : {}), ...(typeof r !== "string" && r.forModel ? { forModel: r.forModel } : {}) };
}

/**
 * Assembles a compact, queryable snapshot of the business's ENTIRE account, its
 * "knowledge bank", so the orchestrator can answer questions about the owner's
 * own data (e.g. "what was the last offer we sent?", "how many customers?") and
 * target actions precisely. Everything is capped to keep the prompt lean.
 */
// ─── Business router ──────────────────────────────────────────────────────────

/**
 * Reject a business saving THE PLATFORM'S OWN shared receptionist number as its phone.
 * In Model A the owner enters the number CALLERS dial (their own line) and
 * forwards it to us, saving our shared number here would break call routing.
 * Compared format-agnostically (last 10 digits); auto-tracks TWILIO_PHONE_NUMBER
 * so it "just works" when the founder swaps in a new number.
 */
function phone10(p?: string | null): string {
  // parse-only: digits of a phone / number
  return (p ?? "").replace(/\D/g, "").slice(-10);
}
/** Two phone numbers are the same line (format-agnostic, last 10 digits). */
function samePhone(a?: string | null, b?: string | null): boolean {
  const x = phone10(a);
  return x.length === 10 && x === phone10(b);
}
function isOurReceptionistNumber(phone?: string | null): boolean {
  return samePhone(phone, ENV.twilioPhoneNumber);
}
const SHARED_NUMBER_ERROR =
  "That's our AI receptionist's shared line, not your business number. Enter the number your customers dial (your own line), then forward it to us.";
const HANDOFF_SAME_AS_BUSINESS_ERROR =
  "Your human-handoff number must be a different line than your business number, otherwise pressing 0 transfers the call straight back to the AI in a loop.";

const businessRouter = router({
  getMine: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    // His team is its own rows (G3.15b, server/team.ts): the profile's list is read from them, never from businesses.team.
    // The profile's other lists keep the names the web and the phone read, made from their typed homes (0045).
    // His reports address (plan item d), and his site's address (0174).
    return biz ? { ...profileForScreens(biz), team: await (await import("./team")).teamPeople(biz.id), reportsInbox: (await import("./emailInbox")).reportsAddressFor(biz), ...(await siteFor(biz.id)) } : biz;
  }),

  /**
   * "Your notes disagree with your profile, want me to fix it?"
   *
   * `businesses.knowledgeBase` is prose injected into EVERY AI prompt alongside the
   * structured record. When the two disagree the model receives both and picks one -
   * which is how an account whose record said London N1 kept telling the model it was
   * in San Francisco. We never rewrite the owner's own words unasked, so we ask.
   *
   * Deliberately quiet: at most once every 3 days, only on a CONCRETE contradiction,
   * and permanently silenceable. A notice that nags is worse than the drift.
   */
  identityDrift: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    const none = { show: false, drifts: [] as ReturnType<typeof detectIdentityDrift>, message: "" };
    if (!biz) return none;
    if ((biz as any).identityNoticeDismissedAt) return none; // owner said stop asking

    const drifts = detectIdentityDrift(biz as any);
    if (!drifts.length) return none;

    const askedAt = (biz as any).identityNoticeAskedAt as Date | null | undefined;
    const COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;
    if (askedAt && Date.now() - new Date(askedAt).getTime() < COOLDOWN_MS) return none;

    return { show: true, drifts, message: describeDrift(drifts) };
  }),

  /** The owner's answer to that notice. */
  resolveIdentityDrift: protectedProcedure
    .input(z.object({ action: z.enum(["use_profile", "notes_are_right", "remind_later"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      if (input.action === "use_profile") {
        // Delete ONLY the contradicting sentences; everything else the owner wrote stays.
        const drifts = detectIdentityDrift(biz as any);
        const cleaned = stripDriftingSentences(String(biz.knowledgeBase ?? ""), drifts);
        await updateBusiness(biz.id, {
          knowledgeBase: cleaned,
          knowledgeBaseUpdatedAt: new Date(),
          // Keep the pre-edit copy so a wrong call is one step from being undone.
          knowledgeBasePrev: biz.knowledgeBase ?? null,
          identityNoticeAskedAt: new Date(),
        } as any);
        return { ok: true, removed: drifts.length, notes: cleaned };
      }

      if (input.action === "notes_are_right") {
        // The record is what's wrong. Don't touch their notes; stop asking and point
        // them at Settings, where the structured fields actually live.
        await updateBusiness(biz.id, { identityNoticeDismissedAt: new Date() } as any);
        return { ok: true, removed: 0, notes: biz.knowledgeBase ?? "" };
      }

      await updateBusiness(biz.id, { identityNoticeAskedAt: new Date() } as any);
      return { ok: true, removed: 0, notes: biz.knowledgeBase ?? "" };
    }),

  create: protectedProcedure
    .input(
      z.object({
        // Non-negotiable: every business must provide these up front.
        name: z.string().min(1, "Business name is required"),
        email: z.string().email("A valid business email is required"),
        phone: z.string().min(1, "Business phone is required"),
        website: z.string().min(1, "Website is required"),
        knowledgeBase: z.string().min(1, "A short business description is required"),
        industry: z.enum(["dental", "legal", "medical", "realestate", "restaurant", "retail", "other"]).default("other"),
        address: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const existing = await getBusinessByUserId(ctx.user.id);
      if (existing) throw new TRPCError({ code: "CONFLICT", message: "Business already exists" });
      if (isOurReceptionistNumber(input.phone)) throw new TRPCError({ code: "BAD_REQUEST", message: SHARED_NUMBER_ERROR });
      await createBusiness({ ...input, userId: ctx.user.id });
      return getBusinessByUserId(ctx.user.id);
    }),

  update: protectedProcedure
    .input(
      z.object({
        name: z.string().optional(),
        industry: z.enum(["dental", "legal", "medical", "realestate", "restaurant", "retail", "other"]).optional(),
        website: z.string().optional(),
        phone: z.string().optional(),
        // Required when provided: a business must keep a valid contact email (it's
        // the Reply-To on customer mail). Omitting the field leaves it unchanged;
        // sending "" or an invalid address is rejected so it can't be cleared.
        email: z.string().email("A valid business email is required").optional(),
        address: z.string().optional(),
        knowledgeBase: z.string().optional(),
        // His business's time zone, as he picks it in Settings (Rule 4, BUILD-1031: never guessed; until it is set nothing is scheduled or dated).
        timezone: z.string().trim().min(1).max(64).refine((tz) => isValidTimezone(tz), { message: "That time zone is not one this server knows." }).optional(),
        logoUrl: z.string().optional(), // business logo (URL) shown in the sidebar/workspace
        // Brand Kit, used across designs/posters/menus (see designs generator)
        brandColorPrimary: z.string().max(16).optional(),
        brandColorSecondary: z.string().max(16).optional(),
        brandStyleNotes: z.string().optional(),
        brandPhotos: z.array(z.string()).optional(),
        crewMemory: z.string().optional(), // learned-facts memory (owner-editable)
        // Receptionist persona
        receptionistName: z.string().max(120).optional(),
        receptionistGreeting: z.string().optional(),
        receptionistVoice: z.string().max(64).optional(),
        humanHandoffPhone: z.string().max(32).optional(),
        twilioNumber: z.string().max(32).optional(),
        descriptionEnrichedAt: z.string().optional(), // ISO; set when saving an enriched description
        // Settings, Hours: seven "Day: …" lines plus closure notes. Settings, Team: names and roles.
        hours: z.array(z.string()).optional(),
        team: z.array(z.object({
          // Their #id on the team, kept through a save (G3.15); one new on the screen has none and is given the next.
          id: z.number().int().positive().optional(),
          name: z.string().min(1).max(120), role: z.string().max(80).optional(), phone: z.string().max(32).optional(), email: z.string().max(320).optional(),
        })).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // The blank form a Settings screen sends after its own load failed is not written over what is stored
      // (server/blankFormSave.ts; the desk's decision, 10-10: no phone already installed can be changed tonight).
      if (isBlankFormOverStored(input, biz)) {
        console.error(`[settings] biz=${biz.id} a save was REFUSED: it was the blank form and would have emptied the stored business details`);
        throw new TRPCError({ code: "BAD_REQUEST", message: BLANK_FORM_NOT_SAVED });
      }
      if (input.phone !== undefined && isOurReceptionistNumber(input.phone)) throw new TRPCError({ code: "BAD_REQUEST", message: SHARED_NUMBER_ERROR });
      // The seven day lines must be a week every reader understands; closure notes ride along.
      if (input.hours) {
        // Refused by the line, not the week (09-30): one closure typed as hours blocked the
        // whole Settings save, and "Each day needs a range" pointed at seven good lines.
        const problem = weekProblem(input.hours);
        if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: problem });
      }
      // Human-handoff line must differ from the business's forwarded line, or a
      // press-0 transfer loops back to the AI. Compare the handoff against the
      // EFFECTIVE business phone (the incoming one if it's being changed too,
      // else the stored one).
      const effectivePhone = input.phone ?? biz.phone;
      if (input.humanHandoffPhone && input.humanHandoffPhone.trim() && samePhone(input.humanHandoffPhone, effectivePhone)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: HANDOFF_SAME_AS_BUSINESS_ERROR });
      }
      const { descriptionEnrichedAt, team, hours, brandPhotos, ...rest } = input;
      // His hours through their one writer (0045, server/hoursSave.ts): typed rows, one line on the record of changes.
      if (hours) await saveHours(biz.id, hours, { op: "hours", said: "Settings" });
      await updateBusiness(biz.id, {
        ...rest,
        ...(brandPhotos !== undefined ? { brandPhotoUrls: brandPhotos } : {}),
        ...(descriptionEnrichedAt ? { descriptionEnrichedAt: new Date(descriptionEnrichedAt) } : {}),
      });
      // A save of his Settings with his name and email on it confirms who his emails are signed as (L133, server/senderCheck.ts).
      if (rest.name !== undefined || rest.email !== undefined) await (await import("./senderCheck")).senderConfirmedBySettings(biz.id);
      // His team through its one door (G3.15b, server/team.ts): each person by their #id, never businesses.team.
      const { saveProfileTeam, teamPeople } = await import("./team");
      const people = team ? await saveProfileTeam(biz.id, team) : await teamPeople(biz.id);
      const after = await getBusinessByUserId(ctx.user.id);
      // A NEW NAME AND HIS SITE'S ADDRESS (the owner, 10-25): the address stays until he says; the words the new name makes are offered.
      const site = after ? await siteFor(after.id) : null;
      let siteAddressOffer: string | null = null;
      if (after && rest.name !== undefined && site) {
        const { slugWords, freeSlug } = await import("./sitePublic");
        const words = slugWords(after.name);
        siteAddressOffer = words && words !== site.slug ? await freeSlug(words, after.id) : null;
        if (siteAddressOffer === site.slug) siteAddressOffer = null;
      }
      return after ? { ...profileForScreens(after), team: people, ...site, siteAddressOffer } : after;
    }),

  /** HIS SITE'S ADDRESS CHANGED from Settings (sitePublic.ts changeSiteSlug): the one before keeps answering with a redirect. */
  setSiteAddress: protectedProcedure
    .input(z.object({ slug: z.string().trim().min(1).max(80) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const { changeSiteSlug } = await import("./sitePublic");
      const r = await withBusinessScope(biz.id, () => changeSiteSlug(biz.id, input.slug, "his site address, changed in Settings"));
      if ("refused" in r) return { ok: false as const, said: r.refused };
      return { ok: true as const, ...(await siteFor(biz.id)), said: r.slug === r.before ? "Your site's address is already that." : `Your site is now at /${r.slug}. /${r.before} keeps working and sends visitors here.` };
    }),

  // Enrich the description ON COMMAND from the owner's real public sources
  // (website + uploaded docs + profile). Returns the proposed text for the owner
  // to review in the field and save, never auto-saved, never hallucinated.
  /**
   * "Fill this in from my website" (09-30): the whole site read, and only what the owner's
   * notes do not have yet comes back, as lines to add under their text. Their text is
   * never rewritten. `description` is the notes with the new lines under them, for the
   * older Settings page that still puts the field in whole; `additions` is what was new.
   */
  enrichDescription: protectedProcedure
    .input(z.object({ current: z.string().optional(), force: z.boolean().optional() }).optional())
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      if (!(biz.website ?? "").trim()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Add your website above and save first; this reads from the saved address." });
      }
      // The text on screen, unsaved edits included, so a fact just typed is not offered back.
      // rule4-ok: the knowledge text: unsaved on screen, else saved (one fact)
      const current = (input?.current ?? biz.knowledgeBase ?? "").trim();
      // Counted against the account in ai_usage (it read as "other", no business, before).
      const result = await withUsage({ businessId: biz.id, feature: "website_read" }, () =>
        websiteAdditions({ biz, existingText: current, force: !!input?.force }));
      if (!result.usedWebsite) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: result.blocked
            ? `${biz.website} refuses automated readers (it answers every read with a refusal), so I cannot read it. Nothing was added.`
            : `I could not read anything at ${biz.website}: it did not answer, or its pages have no text I can read. Nothing was added.`,
        });
      }
      if (result.readFailed) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `I read ${result.pagesRead} pages of ${biz.website}, but my answer on them came back unreadable, so I can't say what's new. Nothing was added. Press it again to read it again.` });
      }
      const lines = result.additions.map((a) => a.fact);
      const description = lines.length ? [current, "", ...lines].filter((l, i) => i > 0 || l).join("\n").trim() : current;
      return {
        description,
        additions: result.additions,
        pagesRead: result.pagesRead,
        usedWebsite: result.usedWebsite,
        fromCache: result.fromCache,
        crawledAt: result.crawledAt,
        enrichedAt: new Date().toISOString(),
      };
    }),

  // ── Reference documents (extra AI context: PDFs, price lists, FAQs) ──
  listDocuments: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    // The list view gets a preview, and the database sends only that: every document's whole
    // text was read here to show its first 200 characters (Bug 284).
    return getBusinessDocumentPreviews(biz.id);
  }),

  addDocument: protectedProcedure
    .input(
      z.object({
        fileName: z.string().min(1),
        mimeType: z.string().optional(),
        // base64-encoded file bytes (data URL prefix already stripped by client)
        contentBase64: z.string().min(1),
        /** The chat open on his screen (tracker 21-25 T5): kept on the file as the chat it was sent in, so a read of it started with no
         *  chat in scope lists there. Still nothing is written into a conversation by an upload (Bug 394). "new": a chat not made yet. */
        threadId: z.union([z.number().int().min(0), z.literal("new")]).optional(),
        /**
         * Sent WITH his words (Bug 343): stored and read, and nothing is written to the
         * conversation. The message it goes with (dashboard.chat, attachmentIds) is the turn:
         * it has the file whole, and names it (10-19).
         */
        held: z.boolean().optional(),
        /** How it came (D8): chat (sent with his words: filed in the Library, in Knowledge only on his word), web or app (a screen).
         *  Not given: a screen, as every upload was before 0150. */
        uploadedVia: z.enum(UPLOAD_CAME_BY).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      let buffer: Buffer;
      try {
        buffer = Buffer.from(input.contentBase64, "base64");
      } catch {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Could not read the uploaded file." });
      }
      if (buffer.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "The file is empty." });
      // The limit is checked HERE too, with the file's name and size in the words (Bug 266): a
      // screen that does not check, or checks another number, cannot let a larger one through.
      if (buffer.length > MAX_DOCUMENT_MB * 1024 * 1024) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `${input.fileName} was not added: ${overLimitWhy(buffer.length, MAX_DOCUMENT_MB, "a document")}.` });
      }

      let text: string;
      /** The PDF's own page count (L14), typed on the document; null for a file with no pages of its own. */
      let pageCount: number | null = null;
      // His ChatGPT, Claude or Gemini history (New feature 86): one readable document of his
      // conversations, newest first, filed under its own label. Anything else is read as before.
      const { readChatExport, chatHistoryLabel } = await import("./chatExport");
      // Whole: every conversation the export holds (no character cut, 10-19).
      const chat = await readChatExport(buffer, input.fileName, Number.POSITIVE_INFINITY);
      try {
        if (chat) text = chat.text;
        else ({ text, pages: pageCount } = await extractDocumentTextAndPages(input.fileName, input.mimeType, buffer));
        // A NUL character cannot be stored or indexed (the realtor's PDF reports, 10-04).
        // parse-only: whitespace / typography
        text = text.replace(/\u0000/g, "");
      } catch (err) {
        throw new TRPCError({ code: "BAD_REQUEST", message: err instanceof Error ? err.message : "Could not read this file." });
      }
      if (!text.trim()) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "No readable text found in this file (a scanned PDF without text won't work)." });
      }

      // KEPT WHOLE (the owner, 10-19: no size limit, nothing cut). The text was cut at 600,000 characters (a table at
      // 2,000,000, at the end of a row) and the cut said; both cuts are deleted. Every row and every page is stored.
      const storedText = text;

      /**
       * THE SAME FILE TWICE IS ONE FILE. The flex export uploaded again was saved as a
       * second copy, and "the latest export" then meant whichever copy landed last. Same
       * bytes: nothing new is stored, the one on file becomes the newest (so it is the
       * one scored), and the owner is told. Different bytes under the same name: a new
       * version, and the reply says it replaced the earlier one.
       */
      const contentHash = createHash("sha256").update(buffer).digest("hex");
      // A CHECK THAT CANNOT BE MADE STOPS THE WRITE (the sweep, S6; the desk's choice, his to reverse): a failed look read as
      // "not on file", so the same bytes were stored as a second copy, read again, and "the latest export" could mean either.
      // Nothing is written before this point, so nothing is left behind.
      const same = await findSameDocument(biz.id, contentHash, buffer.length, storedText).catch((e: unknown) => {
        console.error(`[upload] biz=${biz.id} ${input.fileName}: whether it is already on file could not be checked: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Whether this file is already on file could not be checked just now, so it was not saved." });
      });
      if (same) {
        await touchDocument(same.id, biz.id).catch((e) => backgroundWriteFailed("stamping the document as used again", e));
        const renamed = same.fileName !== input.fileName ? ` (on file as ${same.fileName})` : "";
        // A scan sent again is a scan again (Bug 323). Nothing is run again for the same file: what it
        // is, Claude named when it first came (the upload op name), and its listings were read then.
        const readingAgain = uploadReading({ fileName: same.fileName, mimeType: input.mimeType, chars: text.trim().length, bytes: buffer.length });
        // The same file is as long as it was: what was not kept of it is said again.
        // A market report whose last read ended short (the Thornbury run, 10-05: 120 of 1,218 kept, and
        // sent again it was never read further) goes on from its saved rows; one read to its end is left.
        const goingOn = await Promise.resolve(moduleById(await moduleForBusiness(biz.id))?.onSameDocument?.({ businessId: biz.id, documentId: same.id }) ?? null)
          .catch((e) => { console.error(`[documents] biz=${biz.id} #${same.id}: what follows the same file could not be read: ${(e as Error)?.message}`); return "What was left of reading it before could not be checked just now."; });
        const saidAgain = `You already have this one${renamed}. Same content, so I did not save a second copy; the one on file is the one I will use.`
          + (goingOn ? ` ${goingOn}` : "");
        // NOTHING IS WRITTEN INTO HIS CONVERSATION BY CODE (Bug 394, the owner 10-05): the notes an
        // upload wrote there ("You already have this one", "I could not read listings", a survey
        // brought up to date) read as gibberish, repeated per file and per try. The file is stored
        // and its facts returned; sent in the conversation, it is a turn and Claude says it.
        console.log(`[documents] biz=${biz.id} "${input.fileName}" is document ${same.id} again; not stored twice`);
        // One stored before every kind was indexed is indexed now (hashed: an indexed one costs nothing).
        void import("./retrieval/fileIndex").then((m) => m.indexDocumentById(biz.id, same.id)).catch((e) => backgroundWriteFailed("indexing the document for search", e));
        return { id: same.id, fileName: same.fileName, charCount: text.length, reading: readingAgain, said: saidAgain, duplicate: true as const, threadId: undefined };
      }
      const earlier = await documentNamed(biz.id, input.fileName);

      // Store the raw file in the PRIVATE documents bucket (best-effort, if
      // storage isn't configured we still keep the text so the receptionist works).
      let fileKey: string | null = null;
      try {
        ({ key: fileKey } = await storagePut(
          `docs/${biz.id}/${input.fileName}`,
          buffer,
          // rule4-ok: application/octet-stream is the standard name of a type not known; nothing is guessed
          input.mimeType || "application/octet-stream",
          { bucket: ENV.supabaseDocsBucket },
        ));
      } catch (err) {
        console.warn(`[Documents] raw-file upload skipped: ${err instanceof Error ? err.message : String(err)}`);
      }

      const doc = await insertBusinessDocument({
        businessId: biz.id,
        ...(typeof input.threadId === "number" ? { threadId: input.threadId } : {}),
        fileName: input.fileName,
        mimeType: input.mimeType ?? null,
        charCount: text.length,
        extractedText: storedText,
        pageCount,
        fileKey,
        fileSize: buffer.length,
        contentHash,
        // rule4-ok: the code path that made the write, set by code; not a fact he gave
        uploadedVia: input.uploadedVia ?? "web",
        // An imported chat history is marked by its typed source (item 2.8), never known by its label's words.
        ...(chat ? { label: chatHistoryLabel(chat.source), chatSource: chat.source } : {}),
      });

      // Searchable straight away. An uploaded city ordinance is worth nothing until the
      // owner can ask it a question, and asking is the reason they uploaded it.
      // Every kind the same way (search_files): the text read above, whatever the file was.
      if (doc?.id) void import("./retrieval/fileIndex").then((m) => m.indexDocument(biz.id, { id: doc.id, fileName: input.fileName, extractedText: storedText })).catch((e) => backgroundWriteFailed("indexing the document for search", e));

      await insertActivityLog({
        businessId: biz.id,
        actorType: "human",
        actorId: ctx.user.id,
        action: "document_added",
        details: `Added reference document "${input.fileName}" (${text.length} chars)`,
      }).catch((e) => backgroundWriteFailed("the activity log line (document_added)", e));

      // Say what landed, not just that something did. "Added reference document" tells
      // the owner nothing they did not already know; naming it as a customer schedule and
      // offering to flag the expiries is the difference between a filing cabinet and a
      // colleague. The reading is deterministic and recomputable from the stored text,
      // so it is returned rather than persisted and cannot go stale.
      // A scan is said as a scan (Bug 323): a PDF of pictures with a few characters read from it
      // was "filed and searchable". By the rule the file list uses, so the two agree.
      let reading = uploadReading({ fileName: input.fileName, mimeType: input.mimeType, chars: text.trim().length, bytes: buffer.length });
      // WHAT IT IS, CLAUDE SAYS IN THE TURN (the owner, 10-19: no separate naming pass). Sent with his message, that message's
      // turn has its whole text, says what it is, and names it (upload op name), which starts what the trade does with a file
      // of that kind (a market report's listings read, a spreadsheet's listings added). Nothing reads it again to name it.
      // ADDED WITHOUT A MESSAGE (the Library, Knowledge, Settings), it has no turn: its import starts here, on its own
      // (fileImport.ts: one unattended turn names it, which starts its import, and holds its deal and lease facts for his yes).
      // Nothing waits on it; the file is open to every turn now. A chat history export has its own way in (New feature 86).
      if (doc?.id && input.held !== true && !chat) void importInBackground(biz.id, doc.id, doc.fileName, typeof input.threadId === "number" ? input.threadId : null);

      // An application is the one kind we act on immediately, because the owner's next
      // move is always the same: read it, pull out what the decision turns on, and find
      // out what is missing. What is deliberately NOT pulled out, and why, is part of
      // the answer rather than a footnote. See server/intake/application.ts.
      // Whether a document is acted on the moment it lands is the trade's business, not
      // ours. The module decides; a trade with no module gets the generic reading.
      const moduleSaidOrMore = await Promise.resolve(
        moduleById(await moduleForBusiness(biz.id))
          ?.onDocument?.(reading.kind, storedText, { businessId: biz.id, documentId: doc.id, fileName: doc.fileName }) ?? null,
      ).catch((e) => { console.error(`[documents] biz=${biz.id} #${doc.id}: what the trade does with it could not be run: ${(e as Error)?.message}`); return "What this file means for your records could not be read just now; it is stored."; });
      // The trade may say what can really be done with this file, in place of the reading's offers.
      const moduleSaid = typeof moduleSaidOrMore === "string" || moduleSaidOrMore == null ? moduleSaidOrMore : moduleSaidOrMore.said;
      if (moduleSaidOrMore && typeof moduleSaidOrMore === "object" && moduleSaidOrMore.offers) reading = { ...reading, offers: moduleSaidOrMore.offers };

      const replaced = earlier
        ? `\n\nThis replaces the earlier ${doc.fileName} from ${new Date(earlier.createdAt as unknown as string).toLocaleDateString("en-US", { month: "short", day: "numeric" })}; the new one is the one I will use.`
        : "";
      const said = (moduleSaid
        ? `${describeReading(doc.fileName, reading)}\n\n${moduleSaid}`
        : describeReading(doc.fileName, reading)) + replaced
        // A history brought in (New feature 86): what was read, and how he gets at it. Nothing is kept from it without his yes.
        + (chat ? `\n\nThis is your ${chat.source} history: ${chat.conversations.toLocaleString("en-US")} conversation${chat.conversations === 1 ? "" : "s"}${chat.kept < chat.conversations ? `, the newest ${chat.kept.toLocaleString("en-US")} kept in full` : ""}.${chat.cut ? ` The export is larger than the ${chat.cut.readMb} MB that is read, so only the first ${chat.conversations.toLocaleString("en-US")} conversations in the file were read and the rest were left out.` : ""} Ask "what did you learn from my ${chat.source} history?" and I will show you what I found about your business; I keep only what you say yes to.` : "");

      // The upload and its reading go into the CONVERSATION, not only back to the
      // caller. The phone painted the reply locally and the next feed refresh, drawn
      // from a server that had never stored it, wiped both bubbles: the owner watched
      // their own upload vanish. What happened in the conversation belongs to it.
      // feedType is a DB ENUM, and the schema's own comment records two previous cards
      // that died exactly here: a value outside the enum fails the constraint, the
      // non-fatal catch eats it, and the bubble silently never exists. "chat" was not a
      // member. These two are.
      // Held for his words (Bug 343): the message it is sent with is the turn, and says it.
      // Nothing is written into his conversation by code (Bug 394): see the same file above.
      return { id: doc.id, fileName: doc.fileName, charCount: doc.charCount, reading, said, threadId: undefined };
    }),

  deleteDocument: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await deleteBusinessDocument(input.id, biz.id);
      return { success: true };
    }),

  // Upload a brand IMAGE (logo or a brand photo) to the PUBLIC image bucket and
  // return its URL. The client then saves that URL onto the business via `update`
  // (logoUrl) or into brandPhotos[]. Reused for the whole Brand Kit.
  uploadImage: protectedProcedure
    .input(z.object({
      fileName: z.string().min(1),
      mimeType: z.string().optional(),
      contentBase64: z.string().min(1), // data-URL prefix already stripped by the client
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // A file whose type is not sent is no image or video on file: refused below, never taken as a PNG (BUILD-1031 rule 4).
      const mime = input.mimeType ?? "";
      // parse-only: file name / extension / MIME
      const isVid = /^video\//.test(mime);
      // parse-only: file name / extension / MIME
      if (!/^image\//.test(mime) && !isVid) throw new TRPCError({ code: "BAD_REQUEST", message: "Please upload an image or video file." });
      let buffer: Buffer;
      try { buffer = Buffer.from(input.contentBase64, "base64"); }
      catch { throw new TRPCError({ code: "BAD_REQUEST", message: "Could not read the uploaded file." }); }
      if (buffer.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "The file is empty." });
      // ⚠️ These caps only mean anything if the raw HTTP body limit clears them.
      // Uploads arrive here as BASE64 inside a JSON body, and base64 inflates by 4/3
      //, so a 50 MB video is a ~67 MB request. With express.json capped at 50mb the
      // stated 50 MB video limit was unreachable: anything over ~37 MB was rejected
      // with a bare 413 by the body parser BEFORE this validator ran, and the owner
      // saw a generic failure instead of a size message. The body limit is now 75mb
      // (see server/_core/index.ts) so the number below is the one that actually
      // applies. If you raise it, raise that too, MAX_UPLOAD_MB × 4/3 must fit.
      const maxMb = isVid ? 50 : 8;
      if (buffer.length > maxMb * 1024 * 1024) {
        const actualMb = (buffer.length / (1024 * 1024)).toFixed(1);
        throw new TRPCError({ code: "BAD_REQUEST", message: `That ${isVid ? "video" : "image"} is ${actualMb} MB, the limit is ${maxMb} MB. Try a shorter clip or a smaller export.` });
      }
      let url: string;
      try {
        // Videos → the public business-media bucket (owner uploads); images keep the brand path.
        ({ url } = await storagePut(`brand/${biz.id}/${input.fileName}`, buffer, mime, isVid ? { bucket: ENV.supabaseMediaBucket } : {}));
      } catch (err) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: err instanceof Error ? err.message : "Upload failed." });
      }
      return { url };
    }),

  // Admin: list all businesses
  listAll: adminProcedure.query(async () => getAllBusinesses()),
});

// ─── Dashboard / Feed router ──────────────────────────────────────────────────
const dashboardRouter = router({
  /**
   * The owner's Live Page, for the "Your Live Page" card on /web-assistant: the
   * active blocks (expired ones already dropped, newest first), the public link, and
   * a copy-paste iframe snippet. Chat is the editor, this card only shows and shares.
   */
  livePage: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    const blocks = await getLivePage(biz.id);
    const publicUrl = await (await import("./sitePublic")).siteHomeUrlOf(biz.id);
    const embedSnippet = `<iframe src="${ENV.appUrl}/embed/page/${biz.id}" style="width:100%;max-width:680px;height:420px;border:0" loading="lazy" title="Live page"></iframe>`;
    return { blocks, publicUrl, embedSnippet };
  }),

  /**
   * The yes behind a held publish_to_site. The confirmation modal shows the composed
   * block and sends it back VERBATIM here, what was read is what goes live (same
   * contract as approvedBody on review requests). Scoped to the caller's business.
   */
  approveLivePagePublish: protectedProcedure
    .input(z.object({
      kind: z.enum(["offer", "announcement", "update"]),
      title: z.string().min(1).max(200),
      body: z.string().min(1),
      expiresAt: z.string().nullish(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found" });
      const block = await publishToLivePage(biz.id, {
        kind: input.kind, title: input.title, body: input.body, expiresAt: input.expiresAt ?? null,
      });
      const publicUrl = await (await import("./sitePublic")).siteHomeUrlOf(biz.id);
      // Direct on purpose: the approval happens OUTSIDE a turn, so there is no
      // collector to swallow this receipt, and the owner should see it land.
      await insertFeedItemDirect({
        businessId: biz.id, feedType: "task_update", agentType: "web_assistant",
        content: `📣 Published to your Live Page: "${block.title}".`,
        metadata: { link: "/web-assistant", cta: "View your Live Page", url: publicUrl },
      } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return { url: publicUrl, block };
    }),

  /**
   * What's happening near this business, the cockpit tile.
   *
   * Reads the STORED snapshot only, so opening the cockpit costs nothing and, crucially,
   * cannot reorder the list. A refresh is kicked off behind the response when the snapshot
   * is a day old (stale-while-revalidate, same as growthIntel), the owner must never wait
   * on a network sweep, and a page that blocks on Eventbrite hangs when Eventbrite does.
   */
  marketFeed: protectedProcedure
    .input(z.object({ all: z.boolean().optional() }).optional())
    .query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) {
      return {
        actionable: [], alsoWorthKnowing: [], actionableTotal: 0, alsoTotal: 0, checkedAt: null, aimedAt: null,
        stale: false, refreshing: false,
      };
    }

    // Log the failure rather than swallowing it, a silent catch here returned the empty
    // shape and made a working feed look like an empty one for half an hour.
    // `all`: the tile's "N more" tap, every card. Absent, the top five and four as before.
    const feed = await getMarketFeed(biz.id, { all: !!input?.all }).catch((e) => {
      console.error("[MarketFeed] read failed for biz", biz.id, e?.message);
      return null;
    });
    // ⚠️ READING NEVER SPENDS. Opening the cockpit used to kick off a background refresh
    // whenever the snapshot was a day old, every visit by every owner billing Google
    // Places lookups nobody asked for. The pulls are ours to pay for, so they happen only
    // when the owner presses refresh; until then the stored snapshot is served unchanged
    // and `stale` is just a hint the tile shows next to the button.
    const stale = needsRefresh(feed?.checkedAt ?? null);
    return {
      ...(feed ?? { actionable: [], alsoWorthKnowing: [], actionableTotal: 0, alsoTotal: 0, checkedAt: null, aimedAt: null }),
      stale,
      refreshing: false,
    };
  }),

  /**
   * Where this business ranks against the businesses around it.
   *
   * The league table already existed, but only inside a full GEO report, which means the
   * owner had to run an analysis and read a wall of output to learn the one thing they
   * actually wonder about: am I ahead or behind? This serves just that table.
   *
   * ⚠️ `enabled`-gated on the client, so nothing is computed until the owner opens the card.
   * `marketPositionFor` is cached per business for a day and costs one Places search plus a
   * details call, so opening it repeatedly is free after the first.
   *
   * Returns null rather than a thin table: `buildCompetitorTable` refuses to call a
   * two-shop street a market, and "you're 1st of 2" is a boast, not information.
   */
  standing: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    const market = await marketPositionFor(biz as any).catch((e) => {
      console.error("[standing] marketPositionFor", e?.message);
      return null;
    });
    if (!market?.table?.rows?.length) return null;
    const v = resolveVertical(biz as any);
    const label = v.key === "generic" ? industryLabel(biz.industry) : v.label;
    return {
      // parse-only: plural of a label we print
      peerLabel: `${label}${label.endsWith("s") ? "" : "s"}`,
      table: market.table,
      density: market.density ?? null,
    };
  }),

  /** Pull now, ignoring the daily TTL, the tile's refresh button. */
  refreshMarketFeed: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { ok: false, found: 0, shown: 0 };
    // ⚠️ Report what the owner will SEE, not what we fetched.
    //
    // This returned the raw stored count, "Checked, 31 things nearby", and then the tile
    // showed five, because everything after this point filters: expired, dismissed, no
    // contactable entity, corporate press. A number that doesn't match the screen reads as
    // a broken product, or worse, as us hiding 26 things.
    resetNewsThrottleFlag();
    const found = await refreshMarketFeed(biz as any);
    const feed = await getMarketFeed(biz.id);
    /**
     * ⚠️ "Rate-limited" and "nothing happened near you" are opposite facts.
     *
     * Measured against the live endpoint: once Google News blocks this IP it answers 429 to
     * EVERY query for minutes, so a refresh during a block legitimately finds nothing. Saying
     * "nothing new nearby" there is a lie about the town, the honest line is that we could
     * not look, and the tile keeps its previous snapshot rather than emptying.
     */
    return { ok: true, found, shown: feed?.actionable.length ?? 0, throttled: newsWasThrottled() };
  }),

  /** Hide a card for good. Its row survives, so a refresh can't resurrect it. */
  dismissOpportunity: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { ok: false };
      return { ok: await dismissMarketCard(biz.id, input.id) };
    }),

  getFeed: protectedProcedure
    // Optional and backward-compatible: every existing caller passes undefined and gets
    // the whole feed. `missionId` returns ONE goal's lane, the scoped Assistant view.
    .input(z.object({
      missionId: z.number().int().positive().optional(),
      /** One conversation's rows (0: the pre-threads one). Omitted: every conversation. */
      threadId: z.number().int().min(0).optional(),
      /** The newest this many rows. Omitted: all of them, as before (bug 34). */
      limit: z.number().int().min(1).optional(),
    }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      const opts = {
        ...(input?.missionId !== undefined ? { missionId: input.missionId } : {}),
        ...(input?.threadId !== undefined ? { threadId: input.threadId } : {}),
        ...(input?.limit !== undefined ? { limit: input.limit } : {}),
      };
      // Each person reads only their own conversations (New feature 83): a conversation that is
      // someone else's reads as empty, and the whole feed leaves out their messages. What the
      // crew posts outside any conversation stays everyone's.
      const seen = await visibleThreads(biz.id);
      if (seen && input?.threadId !== undefined && !(input.threadId === 0 ? seen.legacy : seen.ids.has(input.threadId))) return [];
      // His private photos (his knowledge's originals, 0131) in the conversation: each through a fresh short-lived signed link.
      const signed = await (await import("./knowledge")).signPrivatePhotos(biz.id, await getFeedByBusinessId(biz.id, Object.keys(opts).length ? opts : undefined));
      // THE CARDS UNDER EACH ANSWER AS BOTH SCREENS SHOW THEM (shared/answerCards.ts, L110): at most two buttons a card, no card of
      // records only read on the way. What the turn stored is kept whole; only what is sent to the screen is chosen.
      const { answerCards } = await import("../shared/answerCards");
      const rows = signed.map((r) => {
        const m = r.metadata as { cards?: unknown } | null | undefined;
        return m && Array.isArray(m.cards) ? { ...r, metadata: { ...m, cards: answerCards(m.cards as Array<Record<string, unknown>>) } } : r;
      });
      if (!seen) return rows;
      return rows.filter((r) => r.threadId != null
        ? seen.ids.has(r.threadId)
        : seen.legacy || (r.feedType !== "user_message" && r.feedType !== "assistant_message"));
    }),

  /**
   * The Activity Log read, dashboardFeed is the ONLY source, `user_message` rows
   * excluded (the log is what the CREW did, not what the owner typed). Range, agent
   * and goal filters run in SQL (getActivityByBusinessId) so the limit keeps the
   * right rows; the summary is a pure aggregate over what came back (activity.ts).
   */
  activity: protectedProcedure
    .input(z.object({
      from: z.string().datetime().optional(),
      to: z.string().datetime().optional(),
      agentType: z.string().max(24).optional(),
      missionId: z.number().int().positive().optional(),
      limit: z.number().int().min(1).optional(),
    }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { entries: [], summary: summarizeActivity([]) };
      const entries = await getActivityByBusinessId(biz.id, {
        from: input.from ? new Date(input.from) : undefined,
        to: input.to ? new Date(input.to) : undefined,
        agentType: input.agentType,
        missionId: input.missionId,
        limit: input.limit,
      });
      return { entries, summary: summarizeActivity(entries) };
    }),

  /**
   * "Start this plan", turn an answer the owner just read into work the crew owns.
   *
   * Until now an answer proposed steps and then sat there: continuing meant pressing a
   * per-step offer, or retyping the request. This makes the plan a MISSION, which is the
   * product's own mechanism for the crew holding a goal across turns, so the steps get an
   * order, a status and a "move 1 done, move 2 next" the owner can see, and the scheduler
   * advances them instead of the conversation having to.
   *
   * ⚠️ It starts nothing that reaches a customer. Missions carry intent, not sends: every
   * outbound action still routes through the same HITL gateway it always did, so pressing
   * Start can never email, text or publish on its own. That is the whole reason this
   * creates a mission rather than executing the steps directly.
   */
  startPlan: protectedProcedure
    .input(z.object({ feedItemId: z.number(), replaceActive: z.boolean().optional(), missionId: z.number().int().positive().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business on this account." });

      // ⚠️ Both lanes. The unscoped feed now excludes goal rows (see getFeedByBusinessId),
      // so a plan card living in a goal's thread was invisible here and Start reported the
      // answer as gone.
      const item = (await getFeedByBusinessId(biz.id)).find((f: { id: number }) => f.id === input.feedItemId)
        // rule4-ok: an id that matches nothing when absent; not a record's value
        ?? (await getFeedByBusinessId(biz.id, { missionId: input.missionId ?? -1 })).find((f: { id: number }) => f.id === input.feedItemId);
      if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "That answer is no longer on your feed." });

      const md = (item.metadata ?? {}) as { steps?: Array<{ title?: string; why?: string; how?: string; state?: string; artifacts?: unknown[] }> };
      const steps = Array.isArray(md.steps) ? md.steps : [];

      // Only what is still outstanding. A step that already produced an artifact is done,
      // and re-listing it as a move would have the crew "start" work it finished, the
      // fastest way to make a tracker untrustworthy.
      const moves = steps
        .filter((st) => (st.artifacts?.length ?? 0) === 0 && st.state !== "now")
        .map((st) => ({ title: String(st.title ?? "").trim(), detail: (st.how ?? st.why ?? undefined) || undefined }))
        .filter((m) => m.title.length > 0);

      if (!moves.length) {
        return { started: false, reason: "nothing-outstanding" as const, moves: 0, mission: null };
      }

      // One mission at a time, on purpose: a crew working three goals finishes none, and
      // the owner cannot tell which one the next reply is about. Say so rather than
      // silently replacing what they already committed to.
      // One mission at a time, but "no" is not an answer on its own. Refusing and stopping
      // left the owner holding a button that does nothing and no way to act on the reason.
      // So: name what is running, and let them say "swap it" in one more click.
      const active = await soft(getActiveMission(biz.id), null, "startPlanActive");
      if (active && !input.replaceActive) {
        return {
          started: false,
          reason: "already-running" as const,
          moves: 0,
          mission: active,
          activeTitle: active.mission?.title ?? "your current plan",
        };
      }
      if (active && input.replaceActive) {
        // Abandoned, not deleted: the moves stay on the record so "what did my agents do"
        // can still account for the work, and a swap is never silent data loss.
        await soft(abandonActiveMission(biz.id), false, "startPlanAbandon");
        console.log(`[Orchestrator] owner swapped out "${active.mission?.title}" for a new plan`);
      }

      // parse-only: markdown marks
      const title = String(item.content ?? "").split(/\r?\n/)[0].replace(/[*_`#]/g, "").trim().slice(0, 120)
        || "The plan we just agreed";

      const mission = await soft(
        startMission(biz.id, { title, moves, source: "owner" }),
        null,
        "startPlanMission",
      );
      if (!mission) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not start the plan just then." });

      await soft(insertFeedItem({
        businessId: biz.id, feedType: "briefing", agentType: "system",
        content: `\u25b6\ufe0f Started "${mission.mission.title}": ${moves.length} move${moves.length === 1 ? "" : "s"}. I'll work through them and tell you what needs you.`,
        // 'Follow along' pointed at /assistant, the page the owner is already on, so the
        // button appeared to do nothing at all. It now opens THIS goal's own lane.
        metadata: { link: `/assistant?goal=${mission.mission.id}`, cta: "Follow along" },
      } as never), null, "startPlanReceipt");

      console.log(`[Orchestrator] owner started a plan from card ${input.feedItemId} - ${moves.length} moves`);
      return { started: true, reason: "started" as const, moves: moves.length, mission };
    }),

  markRead: protectedProcedure
    .input(z.object({ feedItemId: z.number() }))
    .mutation(async ({ input }) => {
      await markFeedItemRead(input.feedItemId);
      return { success: true };
    }),

  markAllRead: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (biz) await markAllFeedItemsRead(biz.id);
    return { success: true };
  }),

  // The manual "Daily Briefing" button. This used to be a prose-only LLM call over
  // aiTasks, the model was free to characterize (or invent) the day's work. It is now
  // a thin wrapper over the DETERMINISTIC payload builder (server/briefing.ts): every
  // fact in the briefing comes from data the product records (feed, approvals queue,
  // scheduler, goals, snapshot), and only the one-line opener is model-written.
  // Same name/signature; still returns `{ content }` (now the
  // plain-text rendering) so the existing client button works unchanged. The scheduler
  // posts the same payload every morning (processDailyBriefings in _core/scheduler.ts).
  generateDailyBriefing: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found. Please set up your business first." });

    const payload = await buildBriefingPayload(biz);
    const content = renderBriefingText(payload);

    await insertFeedItem({
      businessId: biz.id,
      feedType: "briefing",
      agentType: "system",
      content: payload.opener,
      metadata: { kind: "daily_briefing", payload },
    });

    return { content };
  }),

  // Chat with the AI crew
  // What the crew noticed about the business, unprompted. Deterministic, see
  // server/observations.ts. Cheap enough to poll: it's a handful of scoped selects.
  observations: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return observationsFor(biz);
  }),

  // ── The owner's shortlist ────────────────────────────────────────────────────
  // Businesses they want to keep an eye on. See server/savedBusinesses.ts for why these
  // are denormalised copies rather than live Google lookups (short version: rendering the
  // list would otherwise bill per row per view).
  listSavedBusinesses: protectedProcedure
    .input(z.object({ relationship: z.enum(["lead", "partner"]).optional(), includeDropped: z.boolean().optional() }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      return listSavedBusinesses(biz.id, input);
    }),

  saveBusiness: protectedProcedure
    .input(z.object({
      placeId: z.string().min(1).max(255),
      relationship: z.enum(["lead", "partner"]),
      name: z.string().min(1).max(500),
      address: z.string().max(500).optional(),
      category: z.string().max(160).optional(),
      rating: z.number().min(0).max(5).optional(),
      reviewCount: z.number().int().min(0).optional(),
      photoUrl: z.string().max(1000).optional(),
      mapsUrl: z.string().max(1000).optional(),
      distanceMiles: z.number().optional(),
      whyFit: z.string().optional(),
      suggestedOffer: z.string().optional(),
      note: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const saved = await saveBusiness(biz.id, input);
      if (!saved) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Couldn't save that one." });
      // A feed line, so saving is visible work rather than a button that appears to do
      // nothing, and so the owner can find their way back to the shortlist later.
      await soft(insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "system",
        content: `📌 Saved ${saved.name} as a ${saved.relationship === "lead" ? "potential lead" : "possible partner"}.`,
        metadata: { link: `/co-marketing?focus=${saved.id}`, cta: "Open shortlist" },
      } as any), undefined, "saveBusinessFeed");
      return saved;
    }),

  updateSavedBusiness: protectedProcedure
    .input(z.object({
      placeId: z.string().min(1).max(255),
      relationship: z.enum(["lead", "partner"]).optional(),
      status: z.enum(["saved", "contacted", "won", "dropped"]).optional(),
      note: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const { placeId, ...patch } = input;
      return { ok: await updateSavedBusiness(biz.id, placeId, patch) };
    }),

  unsaveBusiness: protectedProcedure
    .input(z.object({ placeId: z.string().min(1).max(255) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      return { ok: await unsaveBusiness(biz.id, input.placeId) };
    }),

  // ── Editing the plan ────────────────────────────────────────────────────────
  // The owner can rewrite what the crew is about to do. This is not cosmetic: a step's
  // title and detail are what the loop is told when the step runs (goalStepInstruction), so
  // an edit here genuinely changes what happens next rather than just what the card says.
  //
  // Finished moves are immutable, see editMove for why rewriting the past would turn the
  // mission log into fiction.
  editMissionMove: protectedProcedure
    .input(z.object({
      moveId: z.number().int().positive(),
      title: z.string().min(1).max(500).optional(),
      detail: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const { moveId, ...patch } = input;
      const ok = await editMove(biz.id, moveId, patch);
      if (!ok) throw new TRPCError({ code: "BAD_REQUEST", message: "That step is already done, it can't be changed." });
      return { ok, mission: missionCard(await getActiveMission(biz.id)) };
    }),

  addMissionMove: protectedProcedure
    .input(z.object({
      title: z.string().min(1).max(500),
      detail: z.string().optional(),
      // Which goal to append to. Optional for the pre-goals client (falls back to the
      // newest active goal); the Goals UI always sends it.
      missionId: z.number().int().positive().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const ok = await addMove(biz.id, { title: input.title, detail: input.detail }, input.missionId);
      if (!ok) throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing in progress to add that to." });
      const state = input.missionId !== undefined ? await getMission(biz.id, input.missionId) : await getActiveMission(biz.id);
      return { ok, mission: missionCard(state) };
    }),

  removeMissionMove: protectedProcedure
    .input(z.object({ moveId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      // ⚠️ Return the goal the step BELONGED to, not "the active one".
      //
      // With several goals running those differ, so removing a step from goal B refreshed
      // the card for goal A, the owner watched the wrong card, and the one they edited
      // kept its stale step list until something else happened to refetch it.
      const missionId = await removeMove(biz.id, input.moveId);
      if (!missionId) throw new TRPCError({ code: "BAD_REQUEST", message: "That step is already done, it can't be removed." });
      return { ok: true, mission: missionCard(await getMission(biz.id, missionId)) };
    }),

  // What the status line shows between turns. Its own query, because the feed only carries
  // the mission on turns that were ABOUT the mission, reading it from the last card meant
  // the status line went blank the moment the owner asked about anything else.
  activeMission: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    return missionCard(await getActiveMission(biz.id));
  }),

  // ── Goals (missions, any number at once: no count of goals, the owner's rule 1) ──
  // The Goals section's primary read: every running goal (active + AI-proposed),
  // each with its moves, per-step agent and computed progress.
  listGoals: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { goals: [] };
    const states = await listMissions(biz.id);
    const cards = states.map((s) => missionCard(s)).filter((c): c is NonNullable<typeof c> => c !== null);
    return { goals: cards };
  }),

  // One goal by id, whatever state it is in.
  //
  // The runner polls the goal between steps to see what moved. It used to poll listGoals -
  // which returns only ACTIVE goals, so the moment a run completed the final step the goal
  // ended, vanished from that list, and the fetch came back empty. The runner read that as
  // "the goal is gone", stopped, and never credited the step that had just succeeded: a
  // summary card reading "2 of 6 done" for a run that had actually done 3. Status is part
  // of the answer here, not a filter on it.
  goalById: protectedProcedure
    .input(z.object({ missionId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { goal: null };
      return { goal: missionCard(await getMission(biz.id, input.missionId)) };
    }),

  // The next step the RUNNER may fire, which is not the same question the goal card asks.
  //
  // missionCard deliberately reports `next: null` while any move is blocked, pointing a
  // card past a block is how approvals ended up buried under later work. Right for the
  // card. Wrong for a run: the owner chose "park it and keep going", and a draft sitting
  // in the approval queue is no reason steps 5 to 7 cannot happen. So this answers the
  // narrower question, the first move that is open and NOT blocked, and hands back the
  // same server-composed prompt the card's own button would send.
  nextRunnableStep: protectedProcedure
    .input(z.object({ missionId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { step: null };
      const state = await getMission(biz.id, input.missionId);
      if (!state) return { step: null };
      const open = state.moves.find((m) => m.status === "todo" || m.status === "doing");
      if (!open) return { step: null };
      return { step: { n: open.n, title: open.title, prompt: movePrompt(state.mission, open) } };
    }),

  // Park one step and move on, without spending a model turn to say so.
  //
  // The owner has always had "Skip this", but it goes through chat, fine for a deliberate
  // press, wrong for the runner, which needs to park a step the crew demonstrably cannot
  // finish and get straight on with the rest of the plan. Buying that with an LLM call
  // would make giving up the most expensive thing a run does.
  skipGoalStep: protectedProcedure
    .input(z.object({ moveId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      // Ownership is enforced inside skipMove (businessId is part of its lookup).
      await skipMove(biz.id, input.moveId);
      return { ok: true };
    }),

  // The archive behind "View past goals". Finished and dropped goals, with the steps they
  // ran, so an owner can answer "what did the crew actually do for me last month?".
  pastGoals: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { goals: [] };
    const states = await listPastMissions(biz.id);
    return {
      goals: states.map((s) => ({
        ...missionCard(s)!,
        startedAt: s.mission.startedAt,
        finishedAt: s.mission.finishedAt,
      })),
    };
  }),

  // Owner-authored goal. Moves optional: without them the planner seeds the plan on the
  // goal's first turn (the existing `chat` mission path, one build path, per the spec).
  /** The goals the picker offers. Written plans, see server/demoPlans.ts. */
  /**
   * The two goals THIS business should start, with the evidence for each.
   *
   * Separate from `goalPresets` on purpose: the presets are a fixed list and cache forever,
   * these are per-business and change as the account does. Fails soft to [], the picker
   * still shows its tiles, it just stops leading with a recommendation.
   */
  recommendedGoals: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    // Don't recommend a goal they're already running, the picker would be telling them to
    // start something that is on screen two inches above it.
    const active = await soft(listMissions(biz.id), [], "recommendedGoals:active");
    // By the plan each running goal was made from, typed (missions.presetKey, G3.15b), never by its title.
    const keys = active.map((m) => m.mission.presetKey ?? null);
    return soft(recommendGoals(biz as never, keys), [], "recommendedGoals");
  }),

  goalPresets: protectedProcedure.query(() =>
    // `composedOf` is additive: the Playbook Catalog tactics (shared/playbooks) each preset
    // composes, so picker v2 can show a preset as a catalog selection. `subgoal` is the
    // taxonomy card the preset files under (null = broad plan, shown as "Curated plans").
    DEMO_PLANS.map((p) => ({ key: p.key, label: p.label, blurb: p.blurb, title: p.title, needsTopic: !!p.needsTopic, composedOf: p.composedOf, subgoal: p.subgoal ?? null })),
  ),

  createGoal: protectedProcedure
    .input(z.object({
      title: z.string().min(1).max(500),
      goal: z.string().optional(),
      moves: z.array(z.object({ title: z.string().min(1).max(500), detail: z.string().optional() })).optional(),
      // The curated plan by its key, and the research topic, typed (Improvement 34): no regex
      // reads the title for which plan it means or what it is about.
      preset: z.string().max(40).optional(),
      topic: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      // ⚠️ A goal with no steps is not a goal. Planning that fails, or comes back with no
      // usable steps, is the direct error to the owner (the owner, 10-05): no stand-in step.
      // ⚠️ A picked goal uses its written plan, in its written order.
      //
      // Generated plans vary every run and routinely contain a step nothing can execute.
      // The two goals on the picker have plans that map to real capabilities, ordered so
      // the crew finishes four things before it asks for anything. See server/demoPlans.ts.
      // G3.15b (rule 4): the plan by its typed key only (the picker passes it); a title equal to a plan's title is not that
      // plan. A goal made with no key is a custom goal, planned from his words.
      const preset = input.preset ? planForPreset(input.preset, input.topic) : undefined;
      // ⚠️ A research plan with no subject is not a plan. Its five steps carry `{topic}`
      // markers, so a null topic renders every one of them around the words "what you asked
      // about", "Search for what is actually required to offer what you asked about", and
      // the owner gets a goal that reads like a template someone forgot to fill in.
      //
      // The picker already asks before it creates, and blocks an empty box in both its submit
      // paths. This is the guard for every OTHER way a goal can be born: the orchestrator, a
      // seeded strategy, a future caller nobody has written yet. Per this repo's own rule,
      // something that must always hold belongs in server code, not in one component.
      if (preset?.needsTopic && !input.topic?.trim()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Nothing was given to look into, so nothing was looked into.",
        });
      }
      if (preset) {
        const state = await startMission(biz.id, {
          title: preset.title,
          goal: preset.summary,
          // NOT rankMoves(), the order is the point, and step 5 is deliberately the send.
          // Each step carries its library row (DemoStep.tactic) as the move's tacticKey, so
          // the curated plan and the catalog are ONE library: the executor pins the same
          // handler a composed tactic would, and the step never re-guesses its action.
          // Each with its place in the plan, typed (G3.15b): how a curated step runs is read by it, never by its title.
          moves: preset.steps.map((s, i) => ({ title: s.title, detail: s.detail, agent: s.agent, tacticKey: s.tactic ?? null, planStep: i + 1 })),
          source: "owner",
          startsIdle: true,
          // The plan it is made from, by its key, and the subject he gave: typed on the goal, never read back from its title (g10c).
          presetKey: preset.key,
          topic: preset.needsTopic ? input.topic!.trim() : null,
        });
        if (!state) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "That goal could not be started; nothing was saved." });
        console.log(`[Goals] used the written plan for "${preset.title}" (${preset.steps.length} steps, from "${input.title}")`);
        return missionCard(state);
      }

      let moves = input.moves?.length ? input.moves : [];
      if (!moves.length) moves = await planStepsForGoal(biz as never, input.title);
      // Same rule as a strategy-seeded goal: the work the crew can finish leads, and steps
      // that cannot start until the owner invents a date or a price wait at the end.
      // `startsIdle`, created, planned, and waiting. The owner reads the plan on the card
      // and presses Start. See the note in startMission.
      const state = await startMission(biz.id, { title: input.title, goal: input.goal, moves: rankMoves(moves), source: "owner", startsIdle: true });
      if (!state) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "That goal could not be started; nothing was saved." });
      return missionCard(state);
    }),

  /**
   * The monthly plan composer (P4 of the playbook catalog): the owner picked tactics
   * from the catalog and assigned them to months. Month 1 becomes a `proposed` mission
   * (one goal for the whole composition, months 2+ ride in its context and propose
   * themselves as each month finishes; see server/planComposer.ts). The card flows
   * through the existing approve-to-run gate untouched: composing runs nothing.
   */
  composeGoalPlan: protectedProcedure
    .input(z.object({
      goal: z.enum(["grow", "manage"]),
      months: z
        .array(z.object({ tacticKeys: z.array(z.string().min(1).max(160)).min(1) }))
        .min(1),
      vertical: z.string().min(1).max(120).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      // Zod above mirrors the shape; this checks the CONTENT (keys resolve, subgoals
      // match the chosen goal, no tactic twice) and hands the owner every reason at once.
      const errors = validateComposition(input.goal, input.months, input.vertical);
      if (errors.length) throw new TRPCError({ code: "BAD_REQUEST", message: errors.join(" ") });
      const state = await composeGoalPlan(biz.id, input);
      if (!state) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "That goal could not be started; nothing was saved." });
      return missionCard(state);
    }),

  /**
   * One click on a strategy card, "let the crew handle it". The crew composes a starter
   * goal from that subgoal's playbook tactics, chosen for THIS account by the assessor's
   * flags (no website → build one first; a fresh GEO scan → don't scan again), and only
   * from tactics it can actually run (shared/playbooks/runnable.ts). `proposed`: nothing
   * runs until the owner approves.
   *
   * This is the path the catalog was for. Before it, the only way to act on 11 of the 14
   * strategies was the manual checklist, the owner picking tactics, which is the crew's
   * job, and the pick then re-guessed its action at run time. Now the owner picks the
   * STRATEGY and the crew picks the tactics; the library decides what runs.
   */
  composeStarterGoal: protectedProcedure
    // `again`: the owner pressed "do it again anyway" on a strategy the account had already
    // covered, waives the done-windows (a fresh audit, a new keyword map), never the state
    // rules (no website is still no website).
    .input(z.object({ subgoal: z.string().min(1).max(64), again: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const sub = SUBGOALS.find((s) => s.key === input.subgoal);
      if (!sub) throw new TRPCError({ code: "BAD_REQUEST", message: "That strategy isn't in the playbook." });
      const { flags, gaps } = await assessAccount(biz.id);
      const gap = gaps.find((g) => g.subgoal === sub.key);
      const why = input.again
        ? `You asked the crew to go through ${sub.name} again, including what it had already done for this account.`
        : gap
          ? `You asked the crew to work on ${sub.name}, and it's an open gap on this account: ${gap.label.toLowerCase()}.`
          : `You asked the crew to work on ${sub.name}.`;
      // ⚠️ The catalog's `verticals` gate holds KEYS ("venue", "auto", "dental"), while
      // `businesses.vertical` holds the owner's own words ("community music venue"). Passing
      // the raw text filtered out every vertical-gated row: live, Sound Urrow's Vertical
      // workflows composed 1 tactic instead of 4, the slow-night engine, the regulars
      // re-invite and the renewal radar were all silently dropped. Resolve first.
      const vertical = resolveVertical(biz).key;
      const seed = starterMissionSeed(sub.key, why, vertical, flags, { ignoreDone: !!input.again });
      if (!seed) {
        // Two different truths behind an empty seed: the playbook has nothing the crew can
        // run (still being built), an error; or it has plenty and this account has already
        // done it all. The second is not an error: hand back WHAT is covered and why, so the
        // picker can show it (with "see it" links) and offer "do it again anyway". A toast
        // that said "come back when things change" left the owner nothing to do.
        const couldRun = crewRunnableCount(tacticsFor(sub.key, vertical)) > 0;
        if (!couldRun) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: `Nothing in the ${sub.name} playbook is something the crew can run on its own yet, those are steps for you, or still being built.`,
          });
        }
        return {
          started: false as const,
          subgoal: sub.key,
          message: `The crew has already done everything in the ${sub.name} playbook this account calls for right now.`,
          omitted: starterCoverage(sub.key, vertical, flags),
        };
      }
      // startMission returns an ALREADY-RUNNING goal with the same title instead of creating
      // one (so a double-pressed Start resumes rather than resets). On this path that meant
      // "Let the crew handle it" on a strategy that already had a goal showed a "Lined up"
      // toast and composed nothing, verified live. Say so instead of pretending.
      const running = await listMissions(biz.id);
      const clash = running.find((s) => sameMission(s.mission.title, seed.title));
      if (clash) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `You already have a "${clash.mission.title}" goal ${clash.mission.status === "proposed" ? "waiting for your approval" : "running"}, open it, or drop it and the crew composes a fresh one.`,
        });
      }
      const state = await startMission(biz.id, {
        title: seed.title,
        goal: seed.goal,
        moves: seed.moves,
        source: "strategy",
        status: "proposed",
        // Crew-composed, so autopilot defaults ON like a composed plan; the approve toggle
        // can still turn it off. `starter` marks where it came from, for the record.
        // `omitted` is what the assessor left out and why, the card shows it under the steps.
        autopilot: true, starter: { subgoal: sub.key, omitted: seed.omitted ?? [] },
      });
      if (!state) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "That goal could not be started; nothing was saved." });
      console.log(`[Goals] starter goal "${state.mission.title}" composed for business ${biz.id} from ${sub.key}: ${seed.moves.length} tactic(s), chosen by account state${input.again ? " (again, done-windows waived)" : ""}`);
      return { started: true as const, goal: missionCard(state) };
    }),

  // Strategy → Goal: promote a Game Plan item into a goal that is VISIBLE but inert -
  // `proposed` executes nothing until approveGoal. The card renders "AI Generated".
  promoteStrategyToGoal: protectedProcedure
    .input(z.object({ strategyItemId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const items = await getStrategyItems(biz.id);
      const item = items.find((i) => i.id === input.strategyItemId);
      if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "That plan item no longer exists." });
      const state = await startMission(biz.id, {
        title: item.title,
        goal: item.description ?? undefined,
        moves: [{ title: item.title, detail: item.description ?? undefined }],
        source: "strategy",
        strategyItemId: item.id,
        status: "proposed",
      });
      if (!state) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "That goal could not be started; nothing was saved." });
      return missionCard(state);
    }),

  // The owner's yes on an AI-proposed goal, the §2.6 whole-goal approval gate.
  // `autopilot` (additive, optional) is the approve flow's "let the crew work through
  // this on its own" toggle: stored into the goal's context, read by the background
  // drain (server/autopilot.ts). Omitted = whatever the goal already carries (composed
  // plans default it ON at creation; everything else has no flag and behaves as today).
  approveGoal: protectedProcedure
    .input(z.object({ missionId: z.number().int().positive(), autopilot: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      // Before the approve, while the goal is still `proposed`, so there is never an
      // instant where the drain sees an active goal wearing the wrong flag.
      if (input.autopilot !== undefined) await setMissionAutopilot(biz.id, input.missionId, input.autopilot);
      const state = await approveMission(biz.id, input.missionId);
      if (!state) throw new TRPCError({ code: "NOT_FOUND", message: "That goal is not awaiting approval." });
      return missionCard(state);
    }),

  // The Autopilot chip's off switch (and a future on switch): flip the flag on a live
  // goal. Turning it off stops the background drain for that goal on the next tick;
  // nothing else about the goal changes.
  setGoalAutopilot: protectedProcedure
    .input(z.object({ missionId: z.number().int().positive(), autopilot: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const ok = await setMissionAutopilot(biz.id, input.missionId, input.autopilot);
      if (!ok) throw new TRPCError({ code: "NOT_FOUND", message: "That goal is no longer running." });
      return missionCard(await getMission(biz.id, input.missionId));
    }),

  /**
   * Tick a goal step off, or put it back.
   *
   * The owner does plenty of these steps themselves, claiming a Google listing, ringing a
   * venue, and until now nothing but the orchestrator could change a step's status. So a
   * step they had already done sat on "Needs your review" indefinitely with no way to clear
   * it. Ticking also clears `blockedReason`, which is what actually retires that badge.
   *
   * `done: false` is supported on purpose: a checkbox you cannot un-tick is a trap, and the
   * owner must be able to correct a mis-click without abandoning the whole goal.
   */
  setGoalStep: protectedProcedure
    .input(z.object({ moveId: z.number().int().positive(), done: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const state = await setMoveDoneByOwner(biz.id, input.moveId, input.done);
      if (!state) throw new TRPCError({ code: "NOT_FOUND", message: "That step no longer exists." });
      return missionCard(state);
    }),

  /**
   * The run's one card.
   *
   * Called by the runner when a goal run finishes. Reads the mission, the authority on
   * what actually happened, composes a short spoken report, and writes ONE feed card whose
   * `steps` the crew panel renders on the right: every move, who owned it, what came of it,
   * and what is waiting on the owner.
   *
   * Idempotent by runId: a re-run or a double-fire replaces nothing and adds nothing.
   */
  writeRunSummary: protectedProcedure
    .input(z.object({ missionId: z.number().int().positive(), runId: z.string().max(80).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const state = await getMission(biz.id, input.missionId);
      if (!state) throw new TRPCError({ code: "NOT_FOUND", message: "That goal no longer exists." });

      // ⚠️ Show the working, not just the conclusion.
      //
      // A report that lists only what the crew DID is a claim, and the owner has no way to
      // test it, which is exactly how a wall of confident prose ends up feeling like
      // marketing. So the card carries three things: what was read and what it said
      // (`sources`), the numbers behind the judgement (`tiles`), and what was done about it
      // (`steps`). "Read your Google listing, 4.9 stars, 55 reviews" is checkable in ten
      // seconds, and once one line checks out the owner extends trust to the rest.
      //
      // Every value comes from a real lookup. Fail-soft per source: a source that could not
      // be reached says so rather than vanishing, because a silent omission reads as "not
      // looked at" and that is worse than an honest failure.
      // A research goal reports differently: its verdict rests on what was READ, not on the
      // rating and review tiles, so the card leads with the brief and lists the sites it
      // consulted where an acting goal lists the Google listing and the customer list.
      // The goal's own typed preset key (g10c): only a goal the research preset created is a research run, never one
      // whose title has the word in it.
      const isResearch = !!planForPreset(state.mission.presetKey)?.needsTopic;
      const [report, market, customers, reviews] = await Promise.all([
        soft(composeRunReport(state, biz.name, { research: isResearch }), null, "runReport"),
        soft(marketPositionFor(biz as never), null, "runReportMarket"),
        soft(getCustomersByBusinessId(biz.id), [], "runReportCustomers"),
        soft(getReviewsByBusinessId(biz.id), [], "runReportReviews"),
      ]);
      const prose = report?.prose ?? "The report could not be written: reading the run failed.";
      const steps = report?.steps ?? reportSteps(state);

      // ⚠️ The SAME numbers the tiles show.
      //
      // These read `biz.googleReviewCount` while the tiles read the market table, and the
      // card printed "186 reviews" beside a tile saying "55". Two numbers for one fact, six
      // inches apart, the precise thing that makes an owner distrust the whole card. The
      // league table is the authority for both, because that is what the standing is
      // measured against.
      const selfRow = market?.table?.rows?.find((r) => r.isSelf);
      // The league table's own row is the one home: marketPosition already reads the profile's figures into it when no
      // place id is kept. Neither is filled from the profile or the synced reviews here (Rule 4, BUILD-1031): unknown is said.
      const rating = selfRow?.rating ?? null;
      const reviewCount = selfRow?.reviewCount ?? null;
      const monthAgo = Date.now() - 30 * 864e5;
      const lapsed = customers.filter((c) => {
        const seen = (c as { lastVisitAt?: Date | string | null }).lastVisitAt;
        return seen ? new Date(seen as string).getTime() < monthAgo : false;
      }).length;

      const sources = [
        rating != null
          ? { name: "Your Google listing", found: `${rating}★ · ${reviewCount != null ? `${reviewCount} review${reviewCount === 1 ? "" : "s"}` : "review count not on file"}`, status: "ok" as const }
          : { name: "Your Google listing", found: "rating not on file", status: "empty" as const },
        // The real trade, pluralised once, `industryLabel` returns "business" for a
        // generic industry, and appending "s" to whatever it gave produced "local businesss".
        market?.sampleSize
          ? { name: `${peerLabel(biz)} near you`, found: `${market.sampleSize} within half a mile`, status: "ok" as const }
          : { name: "Businesses near you", found: "couldn't reach the local lookup", status: "failed" as const },
        biz.website
          // parse-only: URL / tel link format
          ? { name: "Your website", found: String(biz.website).replace(/^https?:\/\//, "").replace(/\/$/, ""), status: "ok" as const }
          : { name: "Your website", found: "none on file", status: "empty" as const },
        { name: "Your customer list", found: lapsed ? `${lapsed} haven't been back in a month` : `${customers.length} on file`, status: "ok" as const },
      ];

      // The three numbers the judgement rests on, the same tiles an ordinary answer shows.
      const tiles = tilesFromMarket(market, typeof rating === "string" ? Number(rating) : rating);

      // ⚠️ Research: NO tiles, and the sources are the sites actually read. "4.9★ your rating"
      // under a verdict about recording sessions is a number that has nothing to do with the
      // question, and it read as the crew padding the card. The owner asked what is true
      // out there; "What I checked" answers with where the crew looked.
      const finalSources = isResearch ? reportSourcesFrom(state.moves) : sources;
      const finalTiles = isResearch ? [] : tiles;
      // The structured brief, when the decide step wrote one, the result card renders it as
      // tiles and one line per step. Absent (older run, model failure) the card falls back to
      // the ordinary run-report body, brief text and all.
      const decideMove = isResearch ? state.moves.find((m) => state.briefs?.[m.id]) : undefined;
      const decideBrief = decideMove ? state.briefs?.[decideMove.id] : undefined;
      const researchBrief = decideMove && decideBrief?.headline
        ? briefPayloadFor(decideBrief, state.moves, decideMove.n, state.mission.topic ?? state.mission.title)
        : undefined;

      await soft(insertFeedItem({
        businessId: biz.id,
        feedType: "assistant_message",
        agentType: "system",
        content: prose,
        metadata: {
          kind: "crew_answer", steps, sources: finalSources, tiles: finalTiles, runId: input.runId, runReport: true,
          ...(researchBrief ? { researchBrief } : {}),
          // The steps' result cards, in step order, the report shows what each step found,
          // not just that it ran. See missionMoves.card.
          ...(steps.some((s) => s.card) ? { cards: steps.map((s) => s.card).filter(Boolean) } : {}),
        },
        // ⚠️ Stamped EXPLICITLY. `insertFeedItem` fills missionId from the turn scope, and
        // this mutation runs outside one, so without this the run's own report card came
        // back with a null lane and landed in the ordinary Assistant instead of the goal
        // thread it describes. The report belongs to the goal.
        missionId: input.missionId,
      } as any), undefined, "runSummaryCard");

      return { ok: true };
    }),

  abandonGoal: protectedProcedure
    .input(z.object({ missionId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      const ok = await abandonMission(biz.id, input.missionId);
      return { ok };
    }),

  // The dashboard "what's new" tile, this week's web-researched news for the business.
  // Cache-on-read, 24h TTL. Deliberately NON-blocking (block:false): it returns the cached
  // snapshot instantly, or, on the very first load, an empty `refreshing:true` while the search
  // warms in the background. That matters because tRPC batches the dashboard's queries into one
  // request; a blocking ~15s live search here would hold up the feed too. The client polls while
  // `refreshing` and swaps the news in when the background refresh lands.
  growthPulse: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    // Return BOTH windows so the client can switch instantly without re-searching: "week" is
    // auto-warmed (block:false), "any" is only ever returned if it's already cached (readOnly).
    const [wk, an] = await Promise.all([
      getGrowthIntel(biz, { block: false, window: "week" }),
      getGrowthIntel(biz, { readOnly: true, window: "any" }),
    ]);
    return {
      week: wk
        ? { news: wk.payload.news, generatedAt: wk.generatedAt, refreshing: wk.stale }
        : { news: [] as GrowthIntelPayload["news"], generatedAt: null as Date | null, refreshing: true },
      any: an ? { news: an.payload.news, generatedAt: an.generatedAt } : null,
    };
  }),

  // The tile's manual "refresh" and its "This week / Any date" toggle when a window isn't cached
  // yet. Forces a fresh Sonar search in the chosen window (bypassing the 24h cache) and merges it
  // into the snapshot. User-initiated, so the extra search cost is intended.
  refreshGrowthPulse: protectedProcedure
    .input(z.object({ window: z.enum(["week", "any"]).default("week") }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { news: [] as GrowthIntelPayload["news"], window: input.window };
      const snap = await forceRefreshGrowthIntel(biz, input.window);
      return { news: snap?.news ?? ([] as GrowthIntelPayload["news"]), window: input.window };
    }),

  /**
   * "That answer was wrong."
   *
   * One call, from the person who just watched it happen. It marks the turn's trace -
   * which tools ran, what arguments they got, what came back, as a real failure with a
   * real transcript attached.
   *
   * This is the honest replacement for a hand-written suite. Cases somebody authors by
   * reading the code can only ever assert what the code already does, which is how a
   * hundred and forty green tests coexisted with an owner unable to ask two questions in
   * a row. Cases collected here are things that actually went wrong, in the owner's own
   * words, on their own data.
   */
  flagTurn: protectedProcedure
    .input(z.object({ traceId: z.number().int().positive(), note: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { ok: false as const };
      // Scoped by business inside flagTurn as well: a trace id from one account must
      // never reach another's row, whatever the caller sends.
      const ok = await flagTurn(input.traceId, biz.id, input.note);
      if (ok) console.log(`[ChatTrace] biz=${biz.id} turn ${input.traceId} flagged by the owner`);
      return { ok };
    }),

  /**
   * THUMBS UP OR DOWN ON AN ANSWER (Improvement 135, the owner 10-04: "get their opinion thumbs up and
   * down, if down is pressed as what's wrong showing dropdowns"). Kept on the turn's own trace: a
   * thumbs down flags it, with what was wrong and his own words; a thumbs up is noted, not flagged.
   */
  rateTurn: protectedProcedure
    .input(z.object({
      traceId: z.number().int().positive(),
      rating: z.enum(["up", "down"]),
      wrong: z.string().max(80).optional(),
      words: z.string().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return { ok: false as const };
      const { rateTurn } = await import("./chatTrace");
      const ok = await rateTurn(input.traceId, biz.id, input.rating, input.wrong, input.words);
      if (ok) console.log(`[ChatTrace] biz=${biz.id} turn ${input.traceId} rated ${input.rating}${input.wrong ? ` (${input.wrong})` : ""}`);
      return { ok };
    }),

  chat: protectedProcedure
    .input(z.object({
      // Deliberately NOT .min(1): a zod failure here surfaces as the RAW issue JSON in the
      // owner's chat ("[{\"code\":\"too_small\"...}]"). An empty or whitespace-only message
      // is answered like a person would answer it, by the guard at the top of the handler.
      message: z.string(), timezone: z.string().optional(), runId: z.string().optional(),
      // Committing to a piece of work, sent alongside the message that starts it.
      //
      // Passed structurally rather than parsed back out of the prompt: the strategy card
      // lives only in feed metadata and is never re-read server-side, so the moves would
      // otherwise have to be recovered by regex from the owner-facing text. That is how
      // "Start phase 1" used to re-trigger a full strategy regeneration.
      mission: z.object({
        title: z.string().min(1).max(500),
        goal: z.string().optional(),
        moves: z.array(z.object({ title: z.string().min(1).max(500), detail: z.string().optional() })).min(1),
      }).optional(),
      // Which move of the active mission this message is executing, sent by the "Do this
      // next" button. Its presence is what licenses the turn to tick a move off.
      //
      // Progress is NOT inferred from "some actions ran": mid-mission the owner can ask for
      // an unrelated post, and that would silently complete a move whose work never
      // happened, hiding it from the owner forever. A missing tick is recoverable; a false
      // one is not.
      missionMove: z.number().int().min(1).optional(),
      // WHICH goal this turn belongs to. With several goals running, a bare move number is
      // ambiguous, every goal has a move 2. Sent by the goal card / scoped Assistant view;
      // a missionMove without it falls back to the newest active goal (the pre-goals client
      // sends exactly that, and single-goal behaviour must stay byte-identical).
      missionId: z.number().int().positive().optional(),
      /**
       * Do the work, don't narrate it.
       *
       * A six-step run wrote six answer cards, each with its own prose, its own offers and
       * its own "want me to carry on?", for work the owner had already said yes to once by
       * pressing Start. The thread became six conversations about one plan, and the actual
       * result was buried somewhere in the middle of it.
       *
       * With this set the turn executes normally, actions run, artifacts are built, sends
       * still stop at the gate, but writes no answer card. The runner calls
       * `writeRunSummary` at the end and the whole run reports once, as one card.
       * (Honoured by a goal step that needs no model, server/goalStepTurn.ts, as the old
       * planner did; a step the tool loop runs still writes its answer.)
       */
      quiet: z.boolean().optional(),
      /**
       * Files sent WITH this message, already uploaded through business.addDocument.
       *
       * Never on their own: the message is what says what the file is for. The composer
       * refuses to send a file with no words, and the schema's min(1) on message holds the
       * same line for any other caller.
       */
      // No limit on how many files go with one message (the owner, 10-05).
      attachmentIds: z.array(z.number().int().positive()).optional(),
      /** Photos and videos sent WITH this message, already in the library (Bug 343). */
      photoIds: z.array(z.number().int().positive()).optional(),
      /** Their file names, in the same order (the library keeps none). */
      photoNames: z.array(z.string().trim().max(200)).optional(),
      /** The words came from his microphone (the knowledge feed keeps how a thing came in: text or voice). */
      spoken: z.boolean().optional(),
      /**
       * THE SAME MESSAGE, CONTINUED AFTER HIS REPORT WAS READ (2.7, the desk's 1eg-f, 1eg-a): set only by a queued turn that waited for a
       * report's reading (queuedTurns.ts). His message is already in the chat; `done` is each write its first part made, typed, so nothing
       * is done twice.
       */
      continued: z.object({ done: z.array(z.object({ tool: z.string(), args: z.unknown() })) }).optional(),
      /**
       * Which conversation (PLAN-threads.md). A number: that thread, if it is this
       * business's. "new": this message starts one, titled by it; New chat creates nothing
       * until the owner says something, so the list never fills with empty threads.
       * Omitted: the newest thread, which is where the pre-threads clients keep landing.
       */
      threadId: z.union([z.number().int().min(0), z.literal("new")]).optional(),
      /**
       * What a new chat brings from the last one, as the owner chose (New feature 44): what was
       * on screen, and what was decided and is still open. Only with threadId "new".
       */
      carry: z.object({ from: z.number().int().min(0), screen: z.boolean().optional(), summary: z.boolean().optional() }).optional(),
      /** What is open on the right as he types (Improvement 4): what "it" means first. */
      open: z.object({
        type: z.enum(OPEN_TYPES), id: z.number().int().positive().optional(),
        slug: z.string().max(80).optional(), label: z.string().max(200),
        // Opened by a reply and not by him since (shared/openThing.ts); absent reads as opened by him.
        byReply: z.boolean().optional(),
      }).optional(),
    // HIS WORDS AS THE DATABASE WILL TAKE THEM, ONCE, AT THE DOOR (Bug 455; the test lane, 10-09: with a NUL character
    // in his message the turn's row was written, and the turn then died writing his message into the conversation,
    // or, as the first message of a new chat, writing its title: one row, no second send, and no answer at all).
    // A NUL, or half of a character pair, as text pasted from a PDF can carry, is taken out of every text of what
    // was sent before anything is written or read; nothing else of it changes (jobs.ts storable).
    }).transform((sent) => storable(sent)))
    // Written down before it starts and marked when it ends, so a restart in the middle
    // is picked up rather than lost (Bug 30, server/turnRecovery.ts).
    // The reply as returned carries no em dash either (Bug 45): the thread's copy was already
    // clean, and the returned one was what a reader of the response saw.
    // Around the turn: when it ends, the next message he sent while it ran goes (queuedTurns.ts).
    .mutation(async ({ ctx, input }) => chatTurnAround(async (began) => withoutEmDashesIn(await watchTurn(ctx.user.id, input, async () => {
      // HIS MESSAGE KEEPS THE TIME HE SENT IT (the test lane, 10-15: sent 10:37, shown 10:42 PM): it is written
      // lazily, once the turn has something to say, so its row is stamped with when it arrived here, not then.
      const sentAt = new Date();
      // THE CONVERSATION THIS TURN BELONGS TO, set before anything reads or writes one:
      // history, what is on screen, a held change, a parked proposal all scope to it.
      {
        const owner = await getBusinessByUserId(ctx.user.id);
        if (owner) {
          let thread = 0;
          if (input.threadId === "new") {
            // A picture sent on its own names its new conversation (the owner, 10-05).
            const opening = input.message.trim() || (input.photoIds?.length ? `Sent ${(input.photoNames?.length ? input.photoNames : ["a picture"]).join(", ")}` : "")
              || (input.attachmentIds?.length ? `Sent ${input.attachmentIds.length === 1 ? "a file" : `${input.attachmentIds.length} files`}` : "");
            thread = opening ? await createThread(owner.id, opening) : await newestThreadId(owner.id);
            // What he chose to bring from the last chat, copied before the first turn reads it.
            const carry = input.carry;
            if (carry && thread && input.message.trim() && (carry.screen || carry.summary) && (await threadBelongsTo(owner.id, carry.from))) {
              // What was on screen (item 2.8): the last list shown, and the partner picks (kept until the partners area's rework).
              if (carry.screen) {
                await (await import("./shownList")).copyShown(owner.id, carry.from, thread);
                await copyConversationState(owner.id, carry.from, thread, ["partnerPicks"]);
              }
              if (carry.summary) await carrySummary(owner.id, carry.from === 0 ? null : carry.from, thread);
              console.log(`[Chat] biz=${owner.id} new chat #${thread} carried ${[carry.screen ? "what was on screen" : "", carry.summary ? "the summary" : ""].filter(Boolean).join(" and ")} from #${carry.from}`);
            }
          } else if (typeof input.threadId === "number") {
            if (await threadBelongsTo(owner.id, input.threadId)) thread = input.threadId;
            else {
              // A CONVERSATION THAT IS NOT THIS ACCOUNT'S (the owner's live test, 10-07: his screen was on
              // /app/t/3, a number a test account has no conversation under; the turn and both replies were
              // written to the main conversation, and his screen, still on 3, showed none of them). The
              // turn starts a conversation of its own in this account, and the reply says which, so the
              // screen moves to it (reply.thread). Never written silently into another conversation.
              const opening = input.message.trim() || (input.attachmentIds?.length ? `Sent ${input.attachmentIds.length === 1 ? "a file" : `${input.attachmentIds.length} files`}` : "")
                || (input.photoIds?.length ? `Sent ${(input.photoNames?.length ? input.photoNames : ["a picture"]).join(", ")}` : "");
              thread = opening ? await createThread(owner.id, opening) : await newestThreadId(owner.id);
              console.log(`[Chat] biz=${owner.id} conversation #${input.threadId} is not this account's; this turn started #${thread}`);
            }
          } else {
            thread = await newestThreadId(owner.id, input.message);
          }
          enterThread(thread);
          // The conversation is known: a message he sends while this runs waits behind it (queuedTurns.ts).
          began(owner.id, thread);
          void noteTurnThread(owner.id, input.runId, thread);
          // Every model call beneath this turn is counted against this business (ai_usage).
          enterUsage({ businessId: owner.id, feature: "chat" });
        }
      }
      // The files this turn holds while it runs (attachedTurn.ts holdSentFiles), let go when it ends.
      let letGoOfFiles = () => {};
      // Collect every rich card this turn produces so the answer ships as ONE card,
      // in a fixed order, instead of five racing inserts. See _core/turnPayload.ts.
      return await withTurnPayload(async () => {
      // Who is typing, for what only the signed-in owner may do (Bug 58, releasing a held document).
      setTurnUser(ctx.user.id);
      // WHERE THE SECONDS GO, outside the loop. The loop logs its own split; live, a turn
      // the loop finished in 25s reached the screen at 55s, and nothing said whether the
      // other thirty were before it or after it.
      const turnStart = Date.now();
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      // This turn's live state (its steps, its draft, its Stop) is kept under the account and
      // the screen's id together, so one account's id is never another's (server/turnLive.ts).
      const liveId = input.runId ? liveKey(biz.id, input.runId) : undefined;
      /** When this turn began: a Stop also stops the background jobs it started since (Bug 403). */
      const turnBegan = new Date();

      // ── Nothing was said ────────────────────────────────────────────────────────
      // An empty message used to throw the zod issue array into the chat verbatim, and a
      // whitespace-only one wandered into the planner and came back asking about whatever
      // was discussed last. Neither is an answer to what actually happened: they said
      // nothing. Say so, gently, and touch nothing. (This also holds the "no file without
      // words" line the composer enforces, an attachment with no message lands here.)
      // A picture sent on its own is something said: Claude looks at it (the owner, 10-05).
      // So is a file sent on its own (Bug 394): Claude says what it is, in its own words.
      if (!input.message.trim() && !input.photoIds?.length && !input.attachmentIds?.length) {
        return {
          reply: "That message was empty, so nothing was done.",
          actions: [], pendingConfirmations: [], clarification: null, proposal: null,
        };
      }

      // ── Files sent with the message ─────────────────────────────────────────────
      // Scoped by the lookup: another business's document id finds nothing. A trade can
      // claim the turn outright (a spreadsheet sent with "make the report" goes to the form
      // that makes it); otherwise the file names ride on the message into the loop. (The
      // file's text used to go in front of the old planner only; Improvement 35.)
      // What the owner sees of his own message (Bug 343): his words and the files' names, never
      // a record number. What Claude reads, here and in the history, carries the ids.
      let shownMessage = input.message;
      let turnPhotos: number[] = [];
      const asked = input.message;
      const photosSent = input.photoIds?.length
        // parse-only: ids in a list
        ? (await soft(getMediaAssetsByBusinessId(biz.id), [], "attachPhotos")).filter((a) => input.photoIds!.includes(a.id))
          .map((a) => ({ id: a.id, kind: a.kind, name: input.photoNames?.[input.photoIds!.indexOf(a.id)] ?? null, storageKey: (a as { storageKey?: string | null }).storageKey ?? null, url: String((a as { url?: string | null }).url ?? "") }))
        : [];
      // The pictures themselves, shown in his own message (the owner's screen, 10-12: only their names showed). A field
      // ADDED beside `photos` (ids, which other readers keep reading); the phone was checked at its remote.
      // parse-only: URL scheme
      const photoUrls = photosSent.filter((p) => p.url.startsWith("https://")).map((p) => ({ id: p.id, url: p.url, kind: p.kind === "video" ? "video" : "photo" }));
      turnPhotos = photosSent.map((p) => p.id);
      // Only the files attached, each by its id: every document's whole text was read to find them (Bug 284).
      const files = input.attachmentIds?.length
        ? (await soft(Promise.all(Array.from(new Set(input.attachmentIds)).map((id) => getBusinessDocumentOf(biz.id, id))), [], "attachments"))
          .filter((d): d is NonNullable<typeof d> => !!d)
        : [];
      // The same file sent again while the turn it came with is still reading it: not handled twice.
      const held = holdSentFiles(biz.id, currentThread(), files.map((f) => f.id));
      letGoOfFiles = held.release;
      if (held.already.length) console.log(`[Chat] biz=${biz.id} file(s) ${held.already.join(", ")} sent again while still in hand; Claude is told`);
      if (photosSent.length || files.length) {
        // Whether this trade names its files (its kinds of file): files not named yet are named by this turn (attachedTurn).
        const namesFiles = files.length ? !!moduleById((await moduleForBusiness(biz.id).catch((e) => optionalRead("the account's trade, for whether the turn names the files sent", e))) ?? null)?.fileKinds : false;
        // parse-only: ids in a list
        const both = attachedTurn(asked, photosSent, files.map((f) => ({ id: f.id, fileName: f.fileName, onFileSince: (f as { createdAt?: Date | string | null }).createdAt ?? null, beingHandled: held.already.includes(f.id), kind: (f as { kind?: string | null }).kind ?? null })), new Date(), namesFiles);
        input.message = both.forClaude;
        shownMessage = both.shown;
        // WHAT WAS RECEIVED, ON SCREEN FROM THE FIRST SECOND (the owner's Flow 1 run, 10-06: six
        // reports and nothing on screen for half a minute). A step typed by code from the request
        // itself (the files' names and the pictures' count), never from his words.
        liveStart(liveId, biz.id);
        liveMark(liveId, liveAdd(liveId, receivedLine({ words: !!asked.trim(), files: files.map((f) => f.fileName), pictures: photosSent.length })), "done");
      }
      // The pictures he sent, seen by Claude, not only named (server/turnImages.ts); one that cannot be
      // shown is named back to Claude with what he can do.
      const pictures = photosSent.length
        ? await soft(imagesForTurn(photosSent, storageGetBytes), { images: [], notShown: [] }, "turnImages")
        : { images: [], notShown: [] };
      input.message += notShownLine(pictures.notShown);
      // SPOKEN, SAID TO CLAUDE AS A FACT OF THE REQUEST (the knowledge feed, 10-22): what he keeps by voice is kept as voice.
      // say-ok: a note to Claude, not words to him
      if (input.spoken) input.message += "\n\n[For you, not the owner: he spoke this message; it was not typed.]";
      // WHAT THE FIRST PART OF THIS MESSAGE ALREADY DID, AS DATA (2.7, 1eg-a): continued after his report was read, so nothing is done twice.
      if (input.continued) input.message += `\n\nTHIS MESSAGE, CONTINUED AFTER YOUR REPORT WAS READ (data): ${JSON.stringify({ done: input.continued.done })}`;
      if (input.attachmentIds?.length) {
        // parse-only: ids in a list
        const fresh = files.filter((f) => !held.already.includes(f.id));
        if (fresh.length) {
          const claimed = moduleById(await moduleForBusiness(biz.id))?.onAttachment?.(
            asked, fresh.map((f) => ({ id: f.id, fileName: f.fileName, text: f.extractedText ?? "" })), biz.id,
          ) ?? null;
          if (claimed) {
            // WHAT THE TRADE DID WITH THE FILE IS SAID BY CLAUDE (the owner, 10-05: a file's answer
            // writes nothing into his chat by code). The work is done; the turn goes on with what was
            // done as a fact, and Claude says it in its own words, with the link.
            console.log(`[Orchestrator] attachment claimed by the trade module → ${claimed.link}`);
            await (await import("./appFacts")).noteFact(biz.id, "file_answer", `${claimed.text}${claimed.link ? ` (${claimed.link})` : ""}`);
            // say-ok: a note to Claude, not words to him ("Say what was done" is Claude's own reply).
            input.message += `\n\n[For you, not the owner: with the file he sent, the app already did this, so do not do it again: ${claimed.text}${claimed.link ? ` It is at ${claimed.link}.` : ""} Say what was done, in your own words.]`;
          }
        }
      }

      const tz = input.timezone; // the owner's IANA timezone, from their browser

      // THE BUSINESS'S ZONE IS HIS TO SET (BUILD-1031 rule 4, the desk's ruling 10-30): set at sign-up or in Settings, never written
      // from the browser a chat came from; none on file is said (zone.ts zoneOf), and the repair lists every account with none.

      // ── The goal lane ────────────────────────────────────────────────────────────
      // Resolved before the FIRST feed write, so the user message, the answer card and
      // every receipt of a goal turn land in that goal's lane, insertFeedItem stamps
      // rows from the turn scope (see _core/turnPayload.ts). Three ways in:
      //   1. the turn SEEDS a goal (input.mission), the owner pressed Start on a plan;
      //   2. it names one (input.missionId), the goal card / scoped Assistant view;
      //   3. legacy: a bare missionMove from the pre-goals client → newest active goal.
      // Ad-hoc chat matches none of these, stays unstamped (missionId null), and can
      // never touch a goal, that is §2.5 of the goals spec, enforced structurally.
      let turnMission: MissionState | null = null;
      if (input.mission) {
        // ⚠️ Repair the goal's NAME before it is written.
        //
        // The client seeds this from the strategy's first phase title, and the model
        // sometimes names a phase after an observation instead of an objective, which put
        // "Goal: You're rated 4.9★  2/4 done" on screen: a compliment with a progress bar
        // under it. `goalShapedTitle` keeps a real objective untouched and otherwise falls
        // back to the owner's own words for what they asked for, which is the one name
        // certain to mean something to them. It invents nothing. See server/goalShape.ts.
        const seedTitle = goalShapedTitle(
          input.mission.title,
          input.message,
          input.mission.moves?.[0]?.title ?? null,
        );
        if (seedTitle !== input.mission.title) {
          console.log(`[Orchestrator] goal title was not a goal, "${input.mission.title}" -> "${seedTitle}"`);
        }
        // ⚠️ And order the steps by what the crew can actually finish.
        //
        // A four-step goal ran and parked two. One was "Build something for Labor Day",
        // which on starting asked the owner for a date, a start time and a price for an
        // event they had never mentioned, "why is it even coming?". It came from a
        // calendar, and could never have completed without facts only they could invent.
        //
        // Nothing is dropped; those steps move to the end. The run then spends its turns on
        // work it can finish, which is the difference between a run that looks thin and one
        // that looks like a crew. See server/stepQuality.ts.
        const seedMoves = rankMoves(input.mission.moves ?? []);
        turnMission = await soft(
          startMission(biz.id, { ...input.mission, title: seedTitle, moves: seedMoves, source: "strategy" }),
          null,
          "startMission",
        );
        if (!turnMission) {
          // It could not be written (there is no count of goals: the owner's rule 1, 10-19). Claude says so, in its own
          // words: the turn goes on as an ordinary message, with no goal started and that as a fact.
          input.mission = undefined;
          input.message += `\n\n[For you, not the owner: this goal was NOT started; it could not be saved just now. Tell him so in your own words, and do nothing else of the goal.]`;
        }
      } else if (input.missionId !== undefined) {
        turnMission = await soft(getMission(biz.id, input.missionId), null, "missionById");
        if (!turnMission) throw new TRPCError({ code: "NOT_FOUND", message: "That goal no longer exists." });
      } else if (input.missionMove !== undefined) {
        turnMission = await soft(getActiveMission(biz.id), null, "missionForMove");
      }
      if (turnMission) setTurnMission(turnMission.mission.id);

      /**
       * ⚠️ THE LANE IS NOT AN INSTRUCTION. `missionId` says which conversation this
       * message belongs to; `missionMove` (or a Start) says to RUN a step. Only the second
       * is a command, and only it runs a goal step.
       *
       * Every message composed inside a goal-scoped view carries `missionId` (see "The lane"
       * in Dashboard.tsx's sendChat). Treating that as a step meant every message the owner
       * typed inside a goal re-ran the current step: live, a venue pressed "Set up my booking
       * funnel", then "Publish this on my page", and got move 1's call-forwarding instruction
       * both times.
       */
      const runsAMove = input.mission !== undefined || input.missionMove !== undefined;

      // No scripted event interview (Improvement 34): Claude asks what an event needs.

      /**
       * EVERY TURN THROUGH THE ONE LOOP (Improvement 35).
       *
       * The old planner (a routing call and some seventy word patterns) is gone, so a turn is
       * one of three things:
       *  - a typed sentence or a card press: the owner's own words, read by the tool loop below
       *    like typing them (the two dead press flags the input once took are deleted, G3.14a).
       *  - a goal step the loop can do: its instruction is handed to the same loop, and the
       *    step is credited below only if work ran (server/goalStepTurn.ts, goalStepRoute).
       *  - a goal step that needs no model (pinned with its arguments, the owner's, not built
       *    yet, the research brief, or no step left): run here by its own row, exactly as the
       *    planner used to, and nothing reads the words (runGoalStepTurn).
       */
      let oneBrainMove: { missionId: number; moveId: number; n: number; title: string; tacticKey: string | null; begin: boolean } | null = null;
      if (runsAMove) {
        const move = turnMission
          ? ((input.missionMove !== undefined ? turnMission.moves.find((m) => m.n === input.missionMove) : undefined) ?? turnMission.current ?? undefined)
          : undefined;
        const route = move && turnMission ? goalStepRoute(turnMission.mission, move) : null;
        if (move && turnMission && route?.via === "loop") {
          oneBrainMove = {
            missionId: turnMission.mission.id, moveId: move.id, n: move.n, title: move.title,
            tacticKey: (move as { tacticKey?: string | null }).tacticKey ?? null, begin: move.status === "todo",
          };
          (input as { message: string }).message = goalStepInstruction(turnMission.mission.title, move, route.useTool);
          console.log(`[OneBrain] biz=${biz.id} goal step ${move.n} "${move.title}" handed to the loop`);
        } else {
          const turnId = input.runId ?? `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          liveStart(liveId, biz.id);
          const stepTz = tz ?? biz.timezone;
          const out = await runGoalStepTurn<PendingConfirmation>({
            biz, mission: turnMission, move, route: route && route.via !== "loop" ? route : null,
            message: input.message, runId: turnId, quiet: input.quiet,
            startedMissionId: input.mission && turnMission ? turnMission.mission.id : null,
            ownerTurn: turnUserId() !== undefined,
            platformNumber: ENV.twilioPhoneNumber,
            // The same door the loop's shared tools use, with the same progress row.
            run: async (action, args) => {
              const idx = liveAdd(liveId, stepLabel(action, args));
              try {
                const ran = await withUsage({ purpose: `tool.${action}` }, () => executeGoalActionHeadless(
                  biz, ctx.user.id, { action, args, note: "" },
                  { brief: input.message.trim(), tz: stepTz, said: input.message },
                ));
                // parse-only: markdown marks
                const firstLine = "note" in ran ? ran.note.split("\n")[0].replace(/\*\*/g, "").trim().slice(0, 160) : "";
                liveMark(liveId, idx, "done", firstLine || undefined, ACTION_ROUTE[action]);
                return ran;
              } catch (e) {
                liveMark(liveId, idx, "failed");
                throw e;
              }
            },
          });
          void liveDone(liveId);
          console.log(`[Chat] biz=${biz.id} goal step with no model, turn total=${Date.now() - turnStart}ms`);
          return out;
        }
      }

        // ── The turn: a press, then Claude ─────────────────────────────────────────
        // A card press or a slash command names its own work and runs with no model call.
        // Every typed sentence goes to Claude's tool loop, "hi" and "ok" included: no
        // greeting list, no module intent and no fast answer reads it first (Improvement 34).
        {
          const mod = moduleById(await moduleForBusiness(biz.id));
          // What this conversation had on screen, loaded before anything reads it: a restart
          // or another server instance answers "the second one" from the stored copy.
          await hydrateConversation(biz.id).catch((e) => optionalRead("what this conversation had on screen", e));
          // iPhones type CURLY punctuation by default: "it’s" is not "it's" to a regex,
          // and the owner's correction missed every lane for exactly that character.
          // Normalized for MATCHING and for the module's own parsing; the verbatim
          // message still lands in the thread and history untouched.
          const plainSaid = input.message
            // parse-only: whitespace / typography
            .replace(/[‘’ʼ]/g, "'")
            // parse-only: whitespace / typography
            .replace(/[“”]/g, '"')
            // parse-only: whitespace / typography
            .replace(/[–—]/g, "-");
          const modTurnId = input.runId ?? `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          // The turn a fact kept in it came from (server/facts.ts), for the rest of this request.
          (await import("./_core/turnScope")).enterTurn(modTurnId);
          // The owner's own message lands ONCE per turn, before any answer. Lazy on
          // purpose, and written once however many paths below reach for it.
          // A turn resumed after a restart (Improvement 122) already has its message in the conversation.
          // A message continued after its report was read (2.7, 1eg-f) is in the conversation already, from its first part.
          let turnStarted = isResumedTurn(input.runId) || !!input.continued;
          /** The feed row of his message for this turn, once written: work let go in the background answers it (L37). */
          let turnFeedId: number | null = null;
          const startTurn = async () => {
            if (turnStarted) return;
            turnStarted = true;
            await Promise.all([
              // The files that came with this message, by id (t5a): "the latest upload" is this message's files.
              insertChatMessage({ businessId: biz.id, role: "user", content: input.message, createdAt: sentAt, ...(turnPhotos.length || files.length ? { metadata: { ...(turnPhotos.length ? { photos: turnPhotos } : {}), ...(files.length ? { files: files.map((f) => f.id) } : {}) } } : {}) } as never),
              soft(insertFeedItem({
                businessId: biz.id, feedType: "user_message", agentType: "user", content: shownMessage, createdAt: sentAt,
                ...(turnPhotos.length ? { metadata: { photos: turnPhotos, ...(photoUrls.length ? { photoUrls } : {}) } } : {}),
              } as never), undefined, "moduleIntentUserFeedItem").then((row) => { turnFeedId = (row as { id?: number } | undefined)?.id ?? null; }),
            ]);
          };
          // Slow work is started AFTER the turn's reply is written, never before: the
          // feed sorts by id, and a job that finished early would otherwise be able to
          // post its result above the acknowledgment that says it is running.
          const pendingJobs: Array<() => Promise<void>> = [];
          /** What each queued job is, in the words its own acknowledgment used: said when Stop keeps it from starting. */
          const pendingLabels: string[] = [];

          // ── A SLOW CAPABILITY, ASKED FIRST, THEN BEHIND THE CONVERSATION ───────────────────
          // Every other call goes through the one door below (executeGoalActionHeadless), a capability's included. One the
          // capability declares slow does NOT hold the turn: what it would only have said is asked in the turn (askFirst:
          // which deal, which form; a question asked inside a job reached a writer with no tools, Flow 1 bridge, 10-05), and
          // otherwise the owner gets an immediate acknowledgment and keeps his chat while it runs as a job that posts its
          // result into this same thread. Its arguments were checked at the loop's door against its one form.
          const executeSlowCapability = async (
            cap: Capability, args: Record<string, unknown>, saidFor?: string,
          ): Promise<{ text: string; async?: boolean }> => {
            // A saved step runs against the sentence it was held on (New feature 32).
            const saidNow = saidFor ?? plainSaid;
            await startTurn();
            const ctx = { biz: { id: biz.id, name: biz.name }, userId: biz.userId, said: saidNow };
            const first = await startOrAsk(cap, ctx, args);
            if ("ask" in first) {
              // Kept, as made, for the call that answers the ask (FIX4 C): its every part is carried into that call (carriedRequest.ts).
              keepAsked(biz.id, cap.name, args);
              console.log(`[Orchestrator] capability ${cap.name}: answered in the turn before the background`);
              return { text: first.ask };
            }
            const label = backgroundLabel(cap);
            const ack = backgroundAck(label, { cardWithLinks: !!slowOf(cap, args)?.card });
            // THE WORK BEING MADE, ON THE RIGHT WHILE IT RUNS (the owner's LOI test 10-26: the panel kept "4 forms on file", a list read
            // on the way, until the letter came): a card of the work started, which the panel opens before any read; the document's own
            // card replaces it when its message comes.
            addTurnCard({ kind: "work", title: `${cap.label.charAt(0).toUpperCase()}${cap.label.slice(1)}`, state: "started", line: "Being made now. It opens here when it is done, with Open and Download." });
            // Everything the detached work needs, captured NOW. The request context (ctx, the turn scope) is gone by the
            // time this runs, so nothing inside may reach for it. The conversation it was asked in, and everything else it
            // takes to run it again if a restart cuts it (Improvement 87): plain values, kept on the job's own row.
            const jobBiz = { id: biz.id, name: biz.name };
            const thread = currentThread();
            // THE MESSAGE IT ANSWERS (L37, 10-22: a packet's "ready" message showed under the next turn): his message's feed row,
            // kept on the result so both screens show it under the turn that asked for it.
            const answersFeedId = turnFeedId;
            // WHAT THE DOCUMENT JOB MAKES ITS DOCUMENT FOR, TYPED (2.7 G1): kept on the turn, so a send asked in a later round of this message
            // is kept with it (sendWaits.ts), and on the job's row, so one asked while it runs is too. The job reads the send when it starts.
            const { documentTargetOf } = await import("./jobs");
            const target = await documentTargetOf(biz.id, cap.name, args as Record<string, unknown>).catch((e) => { optionalRead("what the document job makes its document for", e); return null; });
            const { noteDocumentJobQueued } = await import("./_core/turnPayload");
            const queued = target ? noteDocumentJobQueued({ ...target }) : null;
            pendingLabels.push(label);
            pendingJobs.push(async () => {
              // Started again by itself only when the capability says a second run is safe (it writes nothing twice: a letter
              // with terms records a round before its slow part, and a second run recorded a second round).
              await runInBackground(jobBiz.id, "document", label, (job) => capabilityJob(jobBiz, { action: cap.name, args, said: saidNow, label, answersFeedId, jobId: job.id }),
                slowOf(cap, args)?.again ? { name: CAPABILITY_JOB, args: { action: cap.name, args, said: saidNow, answersFeedId } } : undefined,
                { thread, keyedByChat: true, ...(queued?.send ? { send: queued.send } : {}), ...(target ? { target } : {}) });
            });
            console.log(`[Orchestrator] capability ${cap.name}: acknowledged, running in background`);
            return { text: ack, async: true };
          };

          /** One assistant message for the turn, then the slow work is let go. */
          /**
           * `traceId` rides out with the reply so the person who WATCHED a turn go wrong
           * can say so in the moment, on the turn itself. Reconstructing which turn was
           * bad from a timestamp afterwards is exactly the friction that stops anyone
           * reporting anything, and a regression set nobody feeds is not a regression set.
           */
          const modelPendings: PendingConfirmation[] = [];
          const finishTurn = async (replyText: string, traceId: number | null = null) => {
            // A failed AI call reads to him as the line the owner set (10-07); the error itself is in the log.
            replyText = forCustomer(replyText);
            // EVERY LIST OF HIS RECORDS IS PRINTED BY CODE UNDER CLAUDE'S WORDS (plan 11-03, 2.3; the 11:17 turn of 11-03): the lists the
            // turn's reads printed (renderRecords.ts printFound, queryTool.ts runView), each as built, in the order first printed.
            const modPrinted = (readTurnPayload().printed ?? []).filter((l) => l.lines.length);
            if (modPrinted.length) replyText = [replyText.trim(), ...modPrinted.map(printedText)].filter(Boolean).join("\n\n");
            // THE FILES HE SENT ARE SAID KEPT, EVERY TIME, from their stored rows read back now (the one footer, answerFooter.ts; the owner,
            // 10-20: "both files are in your library" was said once, by the model's choice).
            if (files.length || photosSent.length) {
              const storedDocs = (await soft(Promise.all(files.map((f) => getBusinessDocumentOf(biz.id, f.id))), [], "keptDocuments")).filter((d): d is NonNullable<typeof d> => !!d);
              const sentPhotos = new Set(photosSent.map((p) => p.id));
              // A picture is said kept in Knowledge only once it is (kept by the knowledge tool on his word); else it stays in this chat.
              const storedPhotos = photosSent.length ? (await soft(getMediaAssetsByBusinessId(biz.id), [], "keptPictures")).filter((a) => sentPhotos.has(a.id) && !onlyAChatAttachment(a)).length : 0;
              const kept = answerFooter({ sent: storedDocs, pictures: storedPhotos });
              if (kept) replyText = `${replyText}\n\n${kept}`;
            }
            // The owner's message goes in before the reply, always. A turn that only
            // remembered something or only handed off to a person never passed through
            // startTurn (those are answered inside the loop, not by a tool run), so the
            // thread held a reply to nothing and the next turn's history lost the fact
            // the owner had just stated. startTurn writes once, so this is safe twice.
            await startTurn();
            // Cards the executor handed to the turn (addTurnCard) ride on this answer.
            // Without this, a card was collected by the open turn scope and then dropped
            // on the floor.
            const modCards = readTurnPayload().cards ?? [];
            // Previews too: a post or a page made on this path was persisted without its
            // preview, so the conversation showed a line of text where the web and the
            // phone both draw a card.
            const modPreviews = readTurnPayload().previews ?? [];
            // What he can do once the work this answer started lands (the note's `ahead`), for the panel's WHILE YOU WAIT.
            const modAhead = readTurnPayload().ahead ?? [];
            // The records each printed list holds, by kind and #id, kept on the message (the phone shows such a message whole).
            const printedIds = modPrinted.map((l) => ({ kind: l.kind, ids: l.ids }));
            await Promise.all([
              // The cards ride on the thread's own row too: the chat-first shell renders
              // from chatMessages, and a card only on the feed never reached it.
              insertChatMessage({ businessId: biz.id, role: "assistant", content: replyText, ...(modCards.length || traceId || modAhead.length || printedIds.length ? { metadata: { ...(modCards.length ? { cards: modCards } : {}), ...(traceId ? { traceId } : {}), ...(modAhead.length ? { ahead: modAhead } : {}), ...(printedIds.length ? { printed: printedIds } : {}) } } : {}) }),
              // The turn's trace id rides on the answer, so a thumbs up or down lands on its trace (Improvement 135).
              soft(insertFeedItem({
                businessId: biz.id, feedType: "assistant_message", agentType: "system",
                content: replyText, metadata: { kind: "crew_answer", runId: modTurnId, ...(traceId ? { traceId } : {}), ...(modCards.length ? { cards: modCards } : {}), ...(modPreviews.length ? { previews: modPreviews } : {}), ...(printedIds.length ? { printed: printedIds } : {}) },
              } as any), undefined, "moduleIntentCard"),
            ]);
            for (const start of pendingJobs.splice(0)) await start().catch((e) => backgroundWriteFailed("starting the background work the turn acknowledged", e));
            // No background memory capture here (Improvement 35): facts said in passing come in
            // the answer's own note (server/oneLayer.ts), and the word test that picked which
            // sentences to read (shouldTryExtract) went with the old planner.

            void liveDone(liveId);
            console.log(`[Chat] biz=${biz.id} turn total=${Date.now() - turnStart}ms (to reply written)`);
            // A send the model reached (all customers, review requests) stops at its
            // confirmation: the pop-up rides back with the reply, as on the old path.
            // `startedMissionId` on the Start press that seeded a goal: the client runs the rest
            // of the goal from it (see "START MUST ACTUALLY START" in Dashboard.tsx). The old
            // planner returned it and this path did not, so a Start whose first step went to
            // the loop ran that step and stopped (Improvement 35).
            return {
              reply: replyText, actions: [], pendingConfirmations: modelPendings.splice(0), clarification: null, proposal: null, traceId,
              // The conversation this turn was written in: the screen moves to it when it is not the one it asked for.
              thread: currentThread(),
              startedMissionId: input.mission && turnMission ? turnMission.mission.id : null,
            };
          };

          // ── THE ANSWER TO A QUESTION WE ASKED ───────────────────────────────────
          // A change that matters waits for the owner's yes (server/records/change.ts).
          // A bare yes or no, with that question the last thing asked, is read here in
          // code: nothing is interpreted, and a model that re-derived it could apply the
          // wrong change or none. Anything longer than a yes is prose and goes on.
          {
            // "Undo", "yes" and "no" typed are Claude's to read (answer_changes, server/noRegex.ts);
            // no word list answers a held change (Improvement 34).
          }
          // ── Phase 1 of the chat rebuild: the model's TOOL LOOP ─────────────────
          // IF A HUMAN TYPED PROSE, THE MODEL READS IT. Every time, however obvious the
          // phrasing looks. That is the whole correction: the regex lanes were the same
          // mistake in smaller form, guessing at typed natural language, and a lane
          // that "already works" for one phrasing is still a lane that leaves infinity
          // uncovered. They are gone (Improvement 34).
          //
          // The loop hands each tool to the one door (executeGoalActionHeadless), the SAME door, and
          // feeds each result back, so a turn can run two tools ("score them and then
          // make the survey") and resolve a reference out of the thread ("pull up that
          // one"). When tools ran, the owner sees their own words, joined and
          // unparaphrased: the next-step line and the card text live in that output.
          // When none ran, composeReply validates the model's prose and reads recorded
          // state back instead if it invents, pitches, or claims work.
          //
          // modelFenceOpen is one string compare; only CHAT_ROUTER=off (an outage switch)
          // or an account off CHAT_ROUTER_BIZ closes it.
          if (modelFenceOpen(biz.id, mod)) {
            // THIS PERIOD'S MODEL SPEND AGAINST THE CAP (Cost 10; a day or a month, MODEL_CAP_PERIOD), before anything is spent: at the
            // cap the turn says so plainly and runs nothing, and our team is told. Read from our
            // own usage rows, at most once a minute; a read that fails stops nobody.
            // A press of a next-step button is the sentence we showed, word for word: counted
            // here, for the web and the phone alike (Improvement 46). Never waited on.
            void noteClick(biz.id, plainSaid).catch((e) => backgroundWriteFailed("counting a next-step press", e));
            const cap = await turnAllowed({ id: biz.id, name: biz.name });
            if (!cap.allowed) {
              console.log(`[Chat] biz=${biz.id} at its model cap for this period: answered honestly, nothing run`);
              const capTrace = await recordTurn({ businessId: biz.id, caller: "owner", message: plainSaid, outcome: "defer", reason: "the model spend cap for this period (day or month) is reached (Cost 10)" });
              return await finishTurn(cap.reply, capTrace);
            }
            console.log(`[Chat] biz=${biz.id} pre-loop=${Date.now() - turnStart}ms`);
            // The steps shown while it works (Improvement 19). Kept if Stop came before the loop.
            liveStart(liveId, biz.id);
            // A goal step handed to the loop is picked up here, not before: with the model
            // switched off it is left exactly as it was (Improvement 35).
            if (oneBrainMove?.begin) await soft(beginMove(biz.id, oneBrainMove.moveId), undefined, "oneBrainBeginMove");
            const outcome = await runToolLoop({
              biz: { id: biz.id, name: biz.name },
              // The date and time Claude is told, in his zone: every date a tool takes is ISO it types.
              tz: tz ?? biz.timezone ?? null,
              // A goal step's held send completes that step when it runs (New feature 32).
              heldFor: oneBrainMove ? { missionId: oneBrainMove.missionId, moveId: oneBrainMove.moveId } : null,
              beforeHold: startTurn,
              module: mod,
              message: plainSaid,
              images: pictures.images,
              open: input.open ?? null,
              // Files sent with his words (Improvement 134): Claude may open them in its sandbox, which takes longer than a plain call.
              // A file sent again while the turn it came with still handles it is named in the fact note
              // only: not put in this turn's sandbox, not attached, not opened again (the realtor's hour, 10-07).
              // parse-only: ids in a list
              filesSent: files.filter((f) => !held.already.includes(f.id)).map((f) => f.id),
              // The photos he sent, every one, for the sandbox too (the realtor's second try, 10-11).
              ...(photosSent.length ? { photosSent: photosSent.map((p) => ({ id: p.id, name: p.name, storageKey: p.storageKey })) } : {}),
              filesInHand: held.already,
              // The messages just before this one whose AI call failed, for Claude to tell him and offer (Bug 435).
              // HIS ZONE FIRST, THE BROWSER'S ONLY WITH NONE ON FILE (the tester's account, 10-13, #3556: his missed messages were
              // listed at UTC clock times, "'hi' at 3:36 PM", from a browser in UTC; the same order bookings use).
              unanswered: await unansweredBefore(biz.id, zoneOf(biz), { message: input.message, threadId: threadColumn() }),
              onProgress: (label: string) => { const idx = liveAdd(liveId, label); return () => liveMark(liveId, idx, "done"); },
              // Stop gives up the model call in flight and ends the turn (Bug 403).
              stopped: () => liveStopped(liveId),
              /**
               * One door per layer, and the model reaches both.
               *
               * Every capability, horizontal or the trade's own, goes through
               * executeGoalActionHeadless, the door the rest of the product uses: it checks
               * the arguments against the capability's one form and refuses a capability
               * the account's trade does not own. A slow one is asked first and then runs
               * behind the conversation (executeSlowCapability).
               *
               * Before this the model could only call the trade's tools. A sentence wanting
               * a campaign, a review request or a site audit was handed back to the planner,
               * which is why the product answered a brokerage and not a plumber.
               */
              // L57: a name marker is shown as the name, never as itself, while the answer streams (nameMarkers.ts liveNames).
              onDraft: input.runId && streamOn(biz.id) ? (text: string) => liveDraft(liveId, liveNamesNow(biz.id, text)) : undefined,
              // Each step saved on the turn's row as it finishes, with a key per write; a turn
              // resumed after a restart replays its finished writes instead of running them (Improvement 122).
              run: durableSteps(
                () => (input.runId ? turnRowOf(liveKey(biz.id, input.runId)) : undefined),
                (t) => capabilityReads(mod).has(t) || t === QUERY_RECORDS,
                withSteps(liveId, namingDaysNotDated(async function oneStep({ tool, args, said: saidFor, heldTaskId }: { tool: string; args: Record<string, unknown>; said?: string; heldTaskId?: number }): Promise<{ text: string; async?: boolean; held?: boolean; onCard?: boolean; refused?: boolean; pending?: boolean; pendingKind?: string }> {
                const saidNow = saidFor ?? plainSaid;
                // The generated door. The registry decides what may change and how
                // carefully; an op a hand-built tool owns is handed to that tool.
                // The one read of his records (records/queryTool.ts): typed conditions, his zone, the card, a kind's views.
                if (tool === QUERY_RECORDS) return runQueryRecords(biz.id, args as QueryToolArgs, await recordsFor(biz.id), zoneOf(biz));
                if (tool === CHANGE_RECORD) {
                  await startTurn();
                  const out = await execChangeRecord(biz.id, args, plainSaid, await recordsFor(biz.id));
                  // Nothing done (turned back, a question, a store's refusal) is said so, typed: the turn's saved step is then
                  // never replayed as done, and the call runs again once Claude has corrected it (T-9; F5).
                  return { text: out.text, ...(out.held ? { held: true } : {}), ...(out.onCard ? { onCard: true } : {}), ...(out.refused ? { refused: true } : {}) };
                }
                const slow = capabilityFor(mod, tool);
                // A REQUEST THAT PAUSED FOR AN ASK, CARRIED WHOLE (FIX4 C, the owner's yes 11-01): the call that answers it gets back, by
                // code, every part of the kept call it leaves out (carriedRequest.ts), e.g. the send asked with a fill.
                if (slow && heldTaskId == null) {
                  const c = carriedInto(biz.id, tool, args, slow.carries ?? []);
                  if (c.carried.length) console.log(`[carried] biz=${biz.id} ${tool}: carried from the call that asked: ${c.carried.join(", ")}`);
                  args = c.args;
                }
                if (slow && slowOf(slow, args)) return executeSlowCapability(slow, args, saidFor);
                await startTurn();
                takeRequestOpen();
                const out = await executeGoalActionHeadless(
                  biz, biz.userId,
                  { action: tool, args, note: "" },
                  { brief: saidNow, tz: biz.timezone, said: saidNow, approved: heldTaskId != null, claudeCall: heldTaskId == null, ...(heldTaskId != null ? { heldTaskId } : {}) },
                );
                // Answered with an ask, its request not done (the capability said so: noteRequestOpen): kept for the call that answers it.
                if (takeRequestOpen() && slow && heldTaskId == null) keepAsked(biz.id, tool, args);
                // A refusal is an ANSWER, not a failure: it goes back to the model as the
                // tool's result so the turn can say why, rather than dying silently.
                if (!("blockedToOwner" in out) && out.pending) modelPendings.push(heldTaskId ? { ...out.pending, heldTaskId } : out.pending);
                // A form refused by its schema goes back to Claude with what each field may be
                // (forModel); the owner's wording is for the paths that show it to him.
                return "blockedToOwner" in out
                  ? { text: out.forModel ?? out.blockedToOwner, refused: true }
                  : { text: out.forModel ?? out.note, ...(out.pending ? { pending: true, pendingKind: out.pending.kind } : {}) };
              }))),
            });
            void liveDone(liveId);
            // ONE WRITER PER UPLOAD (D2, the owner's yes 10-21): a turn of his that wrote with an upload of his opened in it is that
            // upload's writer. What the upload's background import holds from it is set aside, and an import still running sets its
            // own aside when it ends (fileImport.ts). Said on the log; a failure to set them aside is logged, the turn stands.
            const wroteFrom = "steps" in outcome && (outcome.steps as Array<{ wrote?: boolean }>).some((st) => st.wrote === true) ? outcome.notes?.filesOpened ?? [] : [];
            if (wroteFrom.length) {
              await (await import("./heldSteps")).conversationWroteFrom(biz.id, wroteFrom)
                .then((ids) => { if (ids.length) console.log(`[held steps] biz=${biz.id} file(s) ${wroteFrom.join(", ")} written from in this conversation: held step(s) ${ids.map((i) => `#${i}`).join(", ")} set aside`); })
                .catch((e: unknown) => console.error(`[held steps] biz=${biz.id} what the import of file(s) ${wroteFrom.join(", ")} holds could not be set aside: ${(e as Error)?.message}`));
            }
            // THE TRACE. Durable, one row per turn, never blocking, the console line
            // above says the same thing and is gone on the next restart, which is why an
            // entire class of failure survived for weeks looking like "it declined".
            let traceId: number | null = null;
            const trace = async (
              kind: "tools" | "spoke" | "defer",
              extra: { reason?: string | null } = {},
            ) => {
              // The loop's own reads ran too (#2904: a file read in three parts was traced "no tool
              // ran", outcome spoke, as if the answer were made up): steps on the trace, and the turn is tools.
              const traced = withOwnReads(kind, outcome.notes?.lookups ?? [], "steps" in outcome
                ? (outcome.steps as never[]).map((st: Record<string, unknown>) => ({
                    tool: String(st.tool ?? ""),
                    args: st.args as Record<string, unknown> | undefined,
                    text: typeof st.text === "string" ? st.text : undefined,
                    ms: typeof st.ms === "number" ? st.ms : undefined,
                    at: typeof st.at === "number" ? st.at : undefined,
                    wrote: typeof st.wrote === "boolean" ? st.wrote : undefined,
                    async: typeof st.async === "boolean" ? st.async : undefined,
                    dropped: Array.isArray(st.dropped) ? (st.dropped as string[]) : undefined,
                    // Its typed judgment labels (FIX4 item A): on the trace, what the reply check read.
                    ...(Array.isArray(st.labels) ? { labels: st.labels as never } : {}),
                  }))
                : []);
              traceId = await recordTurn({
                businessId: biz.id,
                caller: "owner",
                message: plainSaid,
                outcome: traced.outcome,
                steps: traced.steps,
                model: routerModel() ?? null,
                ms: "ms" in outcome ? (outcome.ms as number) : undefined,
                tokens: "tokens" in outcome ? (outcome.tokens as never) : undefined,
                rewrite: outcome.notes?.rewrite ?? undefined,
                shortlist: outcome.notes?.shortlist,
                resolved: outcome.notes?.resolved,
                // A turn whose own AI call failed told him nothing: the unanswered messages it was given are given again.
                // parse-only: our own error constant
                verdicts: (extra.reason ?? "").startsWith(AI_CALL_FAILED) ? outcome.notes?.verdicts?.filter((v) => v.check !== UNANSWERED_RAISED) : outcome.notes?.verdicts,
                // The turn's id (its aiUsage rows carry it too), its cost and what tool discovery did (Phase 4).
                turnId: modTurnId,
                costMicros: outcome.notes?.cost?.micros ?? null,
                discovery: outcome.notes?.discovery ?? null,
                // RULE 7, MEASURED (BUILD-1031): the facts the reply stated that neither the turn's tool results nor his message held.
                unreadFacts: (await import("./replyFacts")).unreadFacts(
                  outcome.kind === "worked" ? String(outcome.reply ?? "") : outcome.kind === "spoke" ? String(outcome.draft ?? "") : "",
                  traced.steps.map((st) => String(st.text ?? "")), plainSaid),
                ...extra,
              });
            };

            if (oneBrainMove) {
              // The step is credited on what ran, never on "something happened": a turn that only
              // talked hands the step back to the owner with its words (the chat's rule, unchanged).
              // Only a step that DID something: a lookup, a refused call, a note or a hand-off
              // finishes nothing (stepsThatDidWork, the review of 09-30).
              const did = outcome.kind === "worked" ? stepsThatDidWork(outcome.steps) : [];
              const ran = did.map((st) => st.tool);
              if (ran.length) {
                const adv = await soft(advanceMission(biz.id, {
                  actions: ran, notes: [outcome.kind === "worked" ? outcome.reply : ""],
                  held: modelPendings.length > 0, card: (readTurnPayload().cards ?? [])[0],
                }, oneBrainMove.missionId, oneBrainMove.n), null, "oneBrainAdvance");
                // On repeat only when the step was credited, with the tool that did the work: it
                // was armed with the first tool called, a lookup included, and the next run
                // then stopped on "an action the crew doesn't have".
                if (adv?.advanced) await registerRecurringJob({
                  biz: { id: biz.id, name: biz.name, timezone: biz.timezone }, tz: biz.timezone ?? undefined,
                  mission: { id: oneBrainMove.missionId, title: turnMission?.mission.title ?? "" },
                  move: { n: oneBrainMove.n, title: oneBrainMove.title, tacticKey: oneBrainMove.tacticKey },
                  action: ran[0], args: (did[0]?.args ?? {}) as Record<string, unknown>,
                } as never).catch((e: unknown) => console.error("[OneBrain] registerRecurringJob failed:", (e as { message?: string })?.message));
                console.log(`[OneBrain] biz=${biz.id} goal step ${oneBrainMove.n} ran ${ran.join(", ")}`);
              } else if (outcome.kind === "defer" && outcome.failed) {
                // The model could not be reached. The step is left as it was, to be asked again:
                // it was marked "needs you" while the reply said "say it again in a minute".
                if (oneBrainMove.begin) await soft(resetMove(biz.id, oneBrainMove.moveId), undefined, "oneBrainReset");
                console.log(`[OneBrain] biz=${biz.id} goal step ${oneBrainMove.n} left as it was: the model could not be reached`);
              } else {
                const note = outcome.kind === "spoke" ? outcome.draft : outcome.kind === "worked" ? outcome.reply : "This step needs you: it could not be done on its own.";
                await soft(blockMove(biz.id, oneBrainMove.moveId, "owner", String(note ?? "")), undefined, "oneBrainBlock");
                console.log(`[OneBrain] biz=${biz.id} goal step ${oneBrainMove.n} handed back to the owner`);
              }
            }
            if (outcome.kind === "worked") {
              console.log(routerLogLine(biz.id, outcome));
              // A turn the AI call ended keeps its reason on the trace (Bug 435): #3204 and #3205 kept none.
              await trace("tools", outcome.aiFailed ? { reason: failedReason(outcome.aiFailed) } : {});
              // HE PRESSED STOP: the background jobs this turn started, and the reads of the files sent with
              // it, are asked to stop too, and the reply says which end and which finish (Bug 403).
              if (outcome.stopped) {
                // WORK THE STOPPED TURN ASKED FOR AND THAT HAS NOT STARTED DOES NOT START (the test lane, 10-09: "send me
                // a survey of the fits", Stop two seconds later: the survey's job was only queued, to start after the
                // reply; nothing existed to be asked to stop, and writing the reply then started it, so he pressed Stop
                // and got the survey anyway). The queue is emptied before the reply is written.
                const notStarted = pendingJobs.splice(0).length;
                // And he is told it was not started (the owner, 10-09), by the name its own acknowledgment gave it.
                const asked = Array.from(new Set(pendingLabels.splice(0)));
                const unstarted = notStarted ? `Not started, because you stopped: ${asked.length ? asked.join("; ") : "the background work this had asked for"}.` : "";
                if (notStarted) console.log(`[Orchestrator] biz=${biz.id} stopped by the owner: ${notStarted} background job(s) the turn had asked for were not started`);
                const jobsApi = await import("./jobs");
                const marked = await jobsApi.stopJobsOf(biz.id, { since: turnBegan, documentIds: files.map((f) => f.id) })
                  .catch((e) => { console.error(`[Orchestrator] biz=${biz.id}: the background work could not be stopped: ${(e as Error)?.message}`); return null; });
                const also = marked === null ? "Whether the background work it started was stopped could not be read just now." : jobsApi.stoppedJobsLine(marked);
                return await finishTurn([outcome.reply, unstarted, also].filter(Boolean).join("\n\n"), traceId);
              }
              return await finishTurn(outcome.reply, traceId);
            }
            if (outcome.kind === "spoke") {
              const composed = composeReply(
                outcome.draft, outcome.state, mod, plainSaid, outcome.turns, outcome.read,
              );
              console.log(routerLogLine(biz.id, outcome, composed.source, composed.why));
              await trace("spoke", { reason: composed.why ?? null });
              await startTurn();
              return await finishTurn(composed.text, traceId);
            }
            // A DELIBERATE hand-back (an appointment, a task, a count) means the model
            // read the message and decided it is not this trade's work: the rest of the
            // product answers it, and the retired lanes must not second-guess that.
            // A FAILURE means it never got to decide, and that is the one case the old
            // lanes still fire, a provider outage degrades this account to yesterday's
            // behaviour instead of to nothing.
            console.log(routerLogLine(biz.id, outcome));
            await trace("defer", { reason: "reason" in outcome ? (outcome.kind === "defer" && outcome.failed ? failedReason(String(outcome.reason)) : String(outcome.reason)) : null });
            // NO BACKUP. The owner, 2026-09-25: "remove the backup completely". On the
            // evening of the 25th the model failed on every turn and the old keyword
            // pipeline answered all of them in its place, rigidly and silently: it forgot
            // the property, ignored "Dear Jack", asked which of fourteen deals. An answer
            // from the wrong machine is worse than an honest "not now". So a turn the model
            // could not finish says so, changes nothing, and (on an outage) the support
            // inbox is emailed (reportRouterFailure in chatRouter.ts).
            // The direct reason, as it is (the owner, 10-05): no canned line in its place.
            return await finishTurn(directError("the AI call", "reason" in outcome && outcome.reason ? String(outcome.reason) : ""), traceId);
          }

          // ── The outage switch ──────────────────────────────────────────────────
          // Improvement 35: no planner waits behind the model any more. With the model switched
          // off (CHAT_ROUTER=off, an outage switch) or an account outside CHAT_ROUTER_BIZ, the
          // turn says so honestly, is saved like any other, and runs nothing: an answer from a
          // different machine is worse than an honest "not now" (the owner, 2026-09-25).
          console.log(`[Chat] biz=${biz.id} the model is switched off: answered honestly, nothing run`);
          const offTrace = await recordTurn({ businessId: biz.id, caller: "owner", message: plainSaid, outcome: "defer", reason: "the model is switched off (CHAT_ROUTER)" });
          return await finishTurn("The AI is switched off on this server (CHAT_ROUTER=off), so nothing ran.", offTrace);
        }
      }).then((r) => r.result).finally(() => letGoOfFiles());
    })))),

  /**
   * A MESSAGE SENT WHILE A REPLY IS BEING WRITTEN (the owner, 10-15: "we should be able to send multiple
   * messages, in a queue"). Kept at once on the server, and answered as his own turn, in order, the moment
   * the turn running in that conversation ends (server/queuedTurns.ts). `behind`: the id of the turn on
   * his screen, which says the conversation when a new chat has no number yet. Returns the id the
   * message's own turn will run under, so the screen follows it like any turn.
   */
  queueMessage: protectedProcedure
    .input(z.object({
      message: z.string(), timezone: z.string().optional(),
      threadId: z.union([z.number().int().min(0), z.literal("new")]).optional(),
      behind: z.string().max(100).optional(),
      open: z.object({
        type: z.enum(OPEN_TYPES), id: z.number().int().positive().optional(),
        slug: z.string().max(80).optional(), label: z.string().max(200),
        byReply: z.boolean().optional(),
      }).optional(),
    }).transform((sent) => storable(sent)))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      if (!input.message.trim()) throw new TRPCError({ code: "BAD_REQUEST", message: "That message was empty, so nothing was kept." });
      let thread: number | null = null;
      if (typeof input.threadId === "number") {
        if (!(await threadBelongsTo(biz.id, input.threadId))) throw new TRPCError({ code: "NOT_FOUND", message: "That conversation is not in this account. Open it again and send the message." });
        thread = input.threadId;
      } else if (input.behind) {
        thread = await threadOfTurn(biz.id, input.behind);
      }
      if (thread === null) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "That message could not be kept yet. Send it again in a moment." });
      return queueTurn(biz.id, ctx.user.id, { message: input.message, timezone: input.timezone, threadId: thread, ...(input.open ? { open: input.open } : {}) });
    }),

  /** The messages waiting in a conversation, in order: his words, when he sent each, and the one answering now. */
  queuedMessages: protectedProcedure
    .input(z.object({ threadId: z.number().int().min(0) }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz || !(await threadBelongsTo(biz.id, input.threadId))) return [];
      // The turn answering now comes first, so a screen opened again mid-reply shows it (turnRunningIn); a waiting
      // message being answered is one row, by its id.
      const [now, waiting] = await Promise.all([turnRunningIn(biz.id, input.threadId), queuedIn(biz.id, input.threadId)]);
      return [...now.filter((t) => !waiting.some((w) => w.runId === t.runId)), ...waiting];
    }),

  /**
   * Where one message stands, by the id its screen sent with it (Bug 30). Asked when the
   * connection broke or a reply is slow: "running" (keep waiting), "finished" (the reply
   * is in the conversation), "unknown" (it never arrived, so it is safe to send again).
   */
  turnStatus: protectedProcedure
    .input(z.object({ runId: z.string().min(1).max(100) }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      return { state: biz ? await turnState(biz.id, input.runId) : ("unknown" as const) };
    }),

  // Live progress for the assistant "thinking" panel, the client polls this while a
  // chat message is pending, to show what the crew is doing, step by step.
  /**
   * The first run, the four things that turn an empty account into a working one.
   * Deterministic (server/firstRun.ts): every step is a row that exists or does not, so
   * the checklist can never claim somebody is set up when they are not.
   */
  firstRun: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { steps: [], complete: true, next: null, doneCount: 0 };
    return firstRunForBusiness(biz.id);
  }),

  getRunProgress: protectedProcedure.input(z.object({ runId: z.string().max(100) })).query(async ({ ctx, input }) => {
    // Only the business the turn belongs to reads its steps.
    const bizId = (await getBusinessByUserId(ctx.user.id))?.id;
    // `streaming`: the screen opens the live stream (word by word) only when this is true.
    const streaming = bizId !== undefined && streamOn(bizId);
    const r = await liveRead(input.runId, bizId);
    return { ...(r ?? { steps: [] as LiveStep[], done: false, stopping: false, draft: "" }), streaming };
  }),

  /**
   * The Stop button (Improvement 19). Nothing new starts after it: the next tool the model
   * asks for is refused and the turn ends saying so. A step already running finishes. Pressed
   * before the turn reached its first step, the stop waits for it there. It is written on the
   * turn's own row too, for a turn another server is running (Improvement 38).
   */
  stopTurn: protectedProcedure.input(z.object({ runId: z.string().min(1).max(100) })).mutation(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    // By the account and the id together: another account's id finds nothing to stop.
    await liveStop(input.runId, biz.id);
    console.log(`[Chat] biz=${biz.id} stop pressed run=${input.runId}`);
    return { ok: true };
  }),

  getChatHistory: protectedProcedure
    .input(z.object({
      limit: z.number().int().min(1).optional(),
      /** Which conversation. Omitted: the newest, which is what an owner opening the app expects. */
      threadId: z.number().int().min(0).optional(),
    }).optional())
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      const asked = input?.threadId;
      const thread = asked !== undefined && (await threadBelongsTo(biz.id, asked)) ? asked : await newestThreadId(biz.id);
      enterThread(thread);
      // rule4-ok: a page size when none is asked; not a record's value
      return getChatHistory(biz.id, input?.limit ?? 30);
    }),

  /**
   * Every conversation, newest first: { id, title, lastAt, count }. The title is the
   * owner's first message in it, never a summary a model wrote (PLAN-threads.md).
   */
  /** Google Drive's picker settings (New feature 85): public values only (the browser key is limited to our site). */
  driveConfig: protectedProcedure.query(() => {
    const clientId = ENV.googleClientId, apiKey = process.env.GOOGLE_PICKER_API_KEY ?? "", appId = process.env.GOOGLE_CLOUD_PROJECT_NUMBER ?? "";
    return clientId && apiKey && appId ? { ready: true as const, clientId, apiKey, appId } : { ready: false as const };
  }),

  /** What the app can bring in from what he already has, and where each stands (New feature 84). Read only. */
  connections: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return (await import("./connections")).connectionsFor(biz.id);
  }),

  /**
   * Cram inside ChatGPT, Claude or Gemini (New feature 87): the address to add there, and
   * each assistant he has let read the account, with Disconnect.
   */
  assistants: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    const mcp = await import("./mcp");
    return { address: mcp.resourceUrl().href, grants: biz ? await mcp.grantsOf(biz.id) : [] };
  }),
  endAssistant: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business on this sign-in." });
      return { ended: await (await import("./mcp")).endGrant(biz.id, input.id) };
    }),

  /** His past chats, searched (New feature 90): the conversations where the words were said. */
  searchChats: protectedProcedure
    .input(z.object({ q: z.string().trim().min(2).max(120) }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return [];
      return (await import("./db")).searchThreads(biz.id, input.q);
    }),

  listThreads: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return listThreads(biz.id);
  }),

  // Weekly analytics summary for business owner dashboard
  /** The human-in-the-loop queue: things the crew prepared that are waiting on the
   *  OWNER to act, drafts to approve, replies to review, unhappy reviews needing a
   *  response. Powers the Cockpit "Needs you" card so nothing gets stuck silently. */
  // The queue itself is a plain function now (server/pendingActions.ts) so the Daily
  // Briefing's "needs your yes" section is the SAME list this card shows, same items,
  // same order, same links. Behaviour here is unchanged.
  /**
   * What the crew is doing right now. Work runs in the background since jobs landed,
   * which means the owner gets an immediate "started" and then nothing, and silence
   * after a request reads as failure. This is the answer to "did that actually work?".
   */
  /**
   * Band 2: what has been produced and is waiting to be read.
   *
   * Deliberately separate from getPendingActions. An approval stops the line; a review
   * does not, and conflating them is how the owner learns to clear a queue without
   * reading it.
   */
  /**
   * The standing permissions ledger: what the owner allowed, and the ability to take it
   * back. A permission whose consequences you cannot see is one you cannot meaningfully
   * give, so this is part of the feature and not an admin screen.
   */
  getStandingPermissions: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { items: [] };
    const grants = await listGrants(biz.id);
    const now = Date.now();
    return {
      items: grants.map(g => ({
        id: g.id,
        action: g.action,
        says: describeScope(g.action, g.scope),
        live: grantIsLive(g, now),
        grantedAt: g.grantedAt,
        expiresAt: g.expiresAt ?? null,
        revokedAt: g.revokedAt ?? null,
      })),
    };
  }),

  grantStandingPermission: protectedProcedure
    .input(z.object({
      action: z.string().min(1),
      scope: z.object({
        audience: z.enum(["past_customers", "own_listings", "named_segment", "one_deal"]).optional(),
        segmentId: z.number().optional(),
        dealId: z.number().optional(),
        maxRecipients: z.number().int().positive().optional(),
      }),
      expiresAt: z.string().datetime().optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      try {
        const row = await grantPermission({
          businessId: biz.id, userId: ctx.user.id,
          action: input.action, scope: input.scope,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        });
        return { id: row.id, says: describeScope(input.action, input.scope) };
      } catch (e: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "Could not grant that." });
      }
    }),

  revokeStandingPermission: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await revokeGrant(biz.id, input.id);
      return { ok: true };
    }),

  getReviewQueue: protectedProcedure
    .input(z.object({ all: z.boolean().optional() }).optional())
    .query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { items: [], count: 0, total: 0 };
    // The newest 50 by default, every one on the screen's "N more" tap. `total` is the real count (bug 5: it said 50).
    const [rows, total] = await Promise.all([openReviews(biz.id, input?.all ? null : 50), countOpenReviews(biz.id)]);
    // ⚠️ Where each item OPENS, decided here. The card used to guess from subjectType: a
    // document went to /deliverables (a page that was never built, a 404) and a filled
    // contract went to its deal, so nothing under "To read" could actually be read.
    // A document opens its own share page; an item carrying a stored file opens that file.
    const hasDocs = rows.some((r) => r.subjectType === "deliverable" && r.subjectId);
    const slugById = new Map<number, string>();
    if (hasDocs) {
      (await getDeliverablesByBusinessId(biz.id)).forEach((d) => slugById.set(d.id, d.slug));
    }
    return {
      items: rows.map(r => {
        const slug = r.subjectType === "deliverable" && r.subjectId ? slugById.get(r.subjectId) : undefined;
        const fileKey = r.fileKey;
        return {
          id: r.id, kind: r.kind, title: r.title,
          summary: r.summary ?? reviewLine(r.kind as never, { decision: r.decision === "approve" || r.decision === "changes" ? r.decision : null, comment: r.comment }),
          subjectType: r.subjectType, subjectId: r.subjectId,
          unread: r.status === "open",
          createdAt: r.createdAt,
          documentUrl: slug ? `/d/${slug}` : null,
          // The stable route, never a signed link: this list refetches every 30 seconds and a
          // signed link would be minted for files nobody opens. See server/reviewFileRoute.ts.
          fileUrl: typeof fileKey === "string" && fileKey ? `/api/review-file/${r.id}` : null,
        };
      }),
      count: rows.length,
      total,
    };
  }),

  markReviewRead: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await markRead(biz.id, input.id);
      return { ok: true };
    }),

  resolveReview: protectedProcedure
    .input(z.object({ id: z.number(), outcome: z.enum(["done", "dismissed"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await resolveReview(biz.id, input.id, input.outcome);
      return { ok: true };
    }),

  /**
   * Which vertical module this account has, if any.
   *
   * The client asks once and hides every vertical surface when the answer is null. There
   * is deliberately no list of features here: the client should not be deciding what a
   * trade has, it should be asking.
   */
  getVerticalModule: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { module: null as string | null, attachInChat: false };
    // NEVER ANOTHER TRADE'S SCREENS, AND NEVER SILENCE (the desk, 10-10): a trade that could not be read is still
    // answered as none, and the answer now says it was not read, so the side list says so where its screens were.
    // Only a field is added: the installed phone reads `module` alone from this route (checked in its code).
    const { mod: module, read } = await moduleReadFor(biz.id);
    // A capability, not a trade name: the composer shows the paperclip wherever the
    // account's module knows what to do with a file sent in chat.
    return { module, attachInChat: !!moduleById(module)?.onAttachment, ...(read ? {} : { notRead: true }) };
  }),

  getOpenWork: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { items: [], needsYou: 0 };
    const rows = await recentJobs(biz.id, 30);
    const items = openWork(rows as never, Date.now());
    return { items, needsYou: items.filter(i => i.needsYou).length };
  }),

  /**
   * Who is working right now, for the background-agent strip above the composer.
   *
   * A background job runs in its own lane, so this is how the owner sees it is still going
   * while they keep chatting, the Claude Code model.
   */
  getRunningAgents: protectedProcedure.query(async ({ ctx }) => {
    const empty = { agents: [] as Array<{ id: number; label: string; agentType: string; elapsedSeconds: number; thread: number }> };
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return empty;
    const sql = await getSql();
    if (!sql) return empty;
    // Elapsed and staleness are computed on the DATABASE clock, in SQL, never by diffing a
    // stored timestamp against the node process's Date.now(). The two clocks are not the
    // same instant here (postgres.js reads the `timestamp` column with a timezone shift),
    // so a JS diff made every fresh job look hours old and the stale filter dropped them
    // all. now() - "startedAt" uses one clock, so a 2-second-old job reads as 2 seconds.
    // The conversation each was asked in (the row's own thread, kept to its end: jobs.ts), so a chat names only its own work; a job with no
    // chat (threadId null) is in no chat's list.
    const rows = await sql<Array<{ id: number; label: string; elapsed: number; thread: number }>>`
      select id, label, extract(epoch from (now() - "startedAt"))::int as elapsed, "threadId" as thread
      from jobs
      where "businessId" = ${biz.id} and status = 'running' and kind not in ('turn', 'queued_turn') and "threadId" is not null
        and (now() - "startedAt" < interval '15 minutes'
          or extract(epoch from now())::bigint - coalesce((result->>'beat')::bigint, 0) <= 45)
      order by "startedAt" desc`;
    // No crew face is read out of a job's label words: every background job shows as the account
    // manager, and its label says what it is doing.
    const agents = rows.map((r) => ({
      id: r.id,
      label: r.label,
      agentType: "account_manager",
      elapsedSeconds: Math.max(0, r.elapsed ?? 0),
      thread: r.thread,
    }));
    return { agents };
  }),

  /**
   * THE WORKSPACE OF ONE CHAT (the right panel, the owner's priority 10-21; server/workspace.ts): what this chat made or changed,
   * what of it waits for his yes, the next steps of its newest answer, and what he can do once its running work lands. Read
   * only; never another chat's. A read that fails says so; the panel keeps what it had.
   */
  chatWorkspace: protectedProcedure.input(z.object({ thread: z.number().int().min(0) })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { done: [], summary: "", next: [], ahead: [] };
    const { withBusinessScope } = await import("./tenant");
    try {
      return await withBusinessScope(biz.id, async () => (await import("./workspace")).chatWorkspace(biz.id, input.thread, await recordsFor(biz.id), zoneOf(biz)));
    } catch (e) {
      console.error(`[workspace] biz=${biz.id} thread=${input.thread} not read: ${(e as Error)?.message ?? e}`);
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "What this chat did could not be read just now." });
    }
  }),

  /**
   * THE QUICK QUESTIONS (1fy item 2; server/quickQuestions.ts): the buttons, and one answer, read by code from his records through the
   * registry's own engine. No model call. A read that fails says so.
   */
  quickQuestions: protectedProcedure.query(async () => (await import("./quickQuestions")).QUICK_QUESTIONS.map((q) => ({ id: q.id, label: q.label, ...(q.subject ? { subject: q.subject } : {}),
    ...(q.group ? { group: q.group } : {}), ...(q.kind ? { kind: q.kind } : {}), ...(q.on ? { on: q.on } : {}), ...(q.fields ? { fields: q.fields.map(({ from: _f, ...x }) => x) } : {}) }))),
  /** The groups as his account stands: each with its Get started checklist (v6). A read; no model call. */
  quickGroups: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const { withBusinessScope } = await import("./tenant");
    return withBusinessScope(biz.id, async () => (await import("./quickQuestions")).quickGroups(biz.id, await recordsFor(biz.id), zoneOf(biz)));
  }),
  /** A fill-in field's choices: the values his records carry there (never typed and guessed). */
  quickPick: protectedProcedure.input(z.object({ id: z.string().min(1).max(40), field: z.string().min(1).max(40) })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const { withBusinessScope } = await import("./tenant");
    return withBusinessScope(biz.id, async () => (await import("./quickQuestions")).quickPick(biz.id, input.id, input.field, await recordsFor(biz.id), zoneOf(biz)));
  }),
  /** What he picks a quick question's subject from: his open clients or deals, by name (never typed). */
  quickSubjects: protectedProcedure.input(z.object({ of: z.enum(["client", "deal", "space", "document"]) })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
    const { withBusinessScope } = await import("./tenant");
    return withBusinessScope(biz.id, async () => (await import("./quickQuestions")).quickSubjects(biz.id, input.of, await recordsFor(biz.id), zoneOf(biz)));
  }),
  /** THE SEARCH AND REASON BUTTONS (R3, catalog v6; server/quickReasons.ts). */
  quickButtons: protectedProcedure.query(async () => (await import("./quickReasons")).QUICK_BUTTONS),
  /** His uploaded files, by name, for a button whose subject is a file. */
  quickFiles: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
    const { withBusinessScope } = await import("./tenant");
    return withBusinessScope(biz.id, async () => (await import("./quickReasons")).fileSubjects(biz.id));
  }),
  /** A search button: every hit a passage of one of his records. */
  quickSearch: protectedProcedure.input(z.object({ id: z.string().min(1).max(40), blanks: z.record(z.string(), z.string().max(500)) })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
    const { withBusinessScope } = await import("./tenant");
    try {
      const a = await withBusinessScope(biz.id, async () => (await import("./quickReasons")).answerSearch(biz.id, input.id, input.blanks));
      if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "That search is not one of the buttons." });
      return a;
    } catch (e) {
      if (e instanceof TRPCError) throw e;
      console.error(`[quick-search] biz=${biz.id} ${input.id}: ${(e as Error)?.message ?? e}`);
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "That search could not run just now." });
    }
  }),
  /** A reason button: facts printed by code, one model call for the judgment. Saves nothing, sends nothing. */
  quickReason: protectedProcedure.input(z.object({ id: z.string().min(1).max(40), subject: z.number().int().positive().optional(), blanks: z.record(z.string(), z.string().max(2000)).optional() })).mutation(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
    const { withBusinessScope } = await import("./tenant");
    try {
      const a = await withBusinessScope(biz.id, async () => (await import("./quickReasons")).answerReason(biz.id, input.id, await recordsFor(biz.id), zoneOf(biz), input.subject, input.blanks ?? {}));
      if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "That question is not one of the buttons." });
      return a;
    } catch (e) {
      if (e instanceof TRPCError) throw e;
      console.error(`[quick-reason] biz=${biz.id} ${input.id}: ${(e as Error)?.message ?? e}`);
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "That answer could not be made just now." });
    }
  }),
  quickAnswer: protectedProcedure.input(z.object({ id: z.string().min(1).max(40), subject: z.number().int().positive().optional(),
    /** A fill-in question's values: numbers and months he typed, words he picked from his own. */
    fill: z.record(z.string().max(40), z.union([z.string().max(200), z.number(), z.array(z.string().max(200)).max(50)])).optional() })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
    const { withBusinessScope } = await import("./tenant");
    try {
      const a = await withBusinessScope(biz.id, async () => (await import("./quickQuestions")).answerQuick(biz.id, input.id, await recordsFor(biz.id), zoneOf(biz), input.subject, input.fill));
      if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "That question is not one of the buttons." });
      return a;
    } catch (e) {
      if (e instanceof TRPCError) throw e;
      console.error(`[quick] biz=${biz.id} ${input.id} not read: ${(e as Error)?.message ?? e}`);
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "That answer could not be read just now." });
    }
  }),

  /**
   * THE USAGE METER (R2 panel, design spec A6): this account's model spend this period against its budget, from our own usage rows
   * (modelCredit.ts capState). A read only; no model call. None when it cannot be read.
   */
  usageMeter: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    const s = await (await import("./modelCredit")).capState(biz.id);
    return s ? { spentUsd: s.spentUsd, capUsd: s.capUsd, period: s.period } : null;
  }),

  getPendingActions: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    const empty = { items: [] as Array<{ key: string; icon: string; label: string; link: string }>, count: 0, topPick: null, restCount: 0 };
    if (!biz) return empty;
    return pendingActionsForBusiness(biz.id);
  }),

  /**
   * The OWNER VIEW data: everything the business could/should do, as OPPORTUNITIES
   * grouped by state (needs your yes → in motion → done → what's next). Works for
   * ANY account/vertical, derived read-only from real account state (reviews,
   * campaigns, posts, retention, offers, co-marketing, appointments, the Game Plan).
   * See docs/OPPORTUNITIES-OWNER-VIEW-SPEC.md.
   */
  getOpportunities: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    const empty = { hero: null as null | Record<string, unknown>, needs: [], motion: [], done: [], next: [] };
    if (!biz) return empty;
    // The derivation itself moved to server/growthLoop.ts so the background
    // scheduler can run the SAME logic (scheduler.ts already imports this module,
    // so importing the derivation from here would close a cycle). With GROWTH_LOOP
    // off this is byte-for-byte the old derive-on-read behaviour; with it on, the
    // derived set is persisted, ranked, and read back, and still falls back to
    // derive-on-read if any of that fails.
    const board = await buildOpportunityBoard(biz);

    // Ranking is triggered by someone LOOKING at the page, not by a timer.
    //
    // On a schedule we'd pay an LLM call per active account per day whether or not
    // anyone ever opened this page, including overnight. Here the spend is exactly
    // proportional to use: no visit, no cost.
    //
    // FIRE-AND-FORGET on purpose. A rank takes ~13s; awaiting it would put that in
    // front of the page. The board above already renders in a sensible order (stored
    // scores, or the deterministic baseline for anything new), and the refreshed
    // ranking lands on the next load. `shouldRank` inside means a page opened twice
    // in a minute still only pays once.
    if (growthLoopEnabled()) {
      void rankBusinessOpportunities(biz, {
        // Same analytics snapshot the scheduler used to pass, it costs ~15 reads, which
        // is fine off the request path but must never block this response.
        analytics: null,
      }).catch((e) => console.error("[getOpportunities] background rank failed:", (e as Error)?.message));
    }
    return board;
  }),

  /**
   * Approve an opportunity, the growth loop's human-in-the-loop gate.
   *
   * The Opportunities page used to be pure navigation: every button was a link, so
   * "approving" left no trace and nothing downstream could learn from it. This turns
   * the gesture into a real event: it spawns a TASK carrying full lineage
   * (opportunityId + strategyItemId + goalKey), moves the opportunity to in_progress,
   * and records it in the feed. When that task finishes, the loop stamps the outcome
   * back onto the opportunity (see captureOpportunityOutcomes) and the brain re-ranks
   * with that history in hand.
   *
   * It does NOT send anything. Bulk outreach still goes through the existing
   * confirmation gateway on the tool's own page, approving here says "yes, this is
   * worth doing", not "yes, email 200 people".
   */
  approveOpportunity: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business found." });
      if (!growthLoopEnabled()) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The growth loop is turned off for this account." });
      }
      // Scoped fetch, an id alone must never reach another tenant's row.
      const opp = await getOpportunityById(input.id, biz.id);
      if (!opp) throw new TRPCError({ code: "NOT_FOUND", message: "That opportunity is no longer available." });

      // Idempotent: a double-click (or an approve on something already in motion)
      // returns the existing task instead of spawning a duplicate.
      if (opp.taskId && opp.state !== "available" && opp.state !== "next") {
        // rule4-ok: a link to open when the item names none; navigation, not a record's value
        return { taskId: opp.taskId, link: opp.link ?? "/assistant", alreadyApproved: true };
      }

      // Can the crew actually DO this one, or is approving just "take me to the tool"?
      // Only DRAFTING/REPORTING actions are listed, nothing that reaches a customer.
      // Each is a capability's declared `forOpportunity` (growthLoop.ts autoActionFor says why so few).
      const auto = await autoActionFor(opp.type, { id: opp.refId });

      const task = await createTask(biz.id, {
        title: opp.title,
        description: opp.description ?? null,
        platform: opp.tool ?? null,
        // A task is only picked up by `runDueScheduledActions` when it has BOTH a
        // scheduled action (scheduledActionName) and a due time, without them it sat pending forever, which
        // is exactly why approving never finished anything. `dueAt: now` means "run on
        // the next tick". This does NOT cause a reminder email: the reminder query
        // deliberately selects only tasks WITHOUT a scheduled action.
        dueAt: auto ? new Date() : null,
        ...(auto ? scheduledValues({ action: auto.action, args: auto.args, sendMode: "draft" }) : {}),
        status: "pending",
        opportunityId: opp.id,
        strategyItemId: opp.strategyItemId ?? null,
        goalKey: opp.goalKey ?? null,
      });

      await updateOpportunity(opp.id, biz.id, {
        state: "in_progress",
        actedAt: new Date(),
        taskId: task?.id ?? null,
      });

      await insertFeedItem({
        businessId: biz.id,
        feedType: "task_update",
        agentType: "system",
        content: auto
          ? `✅ You approved "${opp.title}", your crew is preparing it now${opp.goalKey ? ` (goal: ${opp.goalKey})` : ""}. You'll review before anything goes out.`
          : `✅ You approved "${opp.title}". It's on your crew's list${opp.goalKey ? ` (goal: ${opp.goalKey})` : ""}.`,
        // rule4-ok: a link to open when the item names none; navigation, not a record's value
        metadata: { link: opp.link ?? "/task-queue", cta: "Open it", opportunityId: opp.id, taskId: task?.id },
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      await insertActivityLog({
        businessId: biz.id,
        actorType: "human",
        actorId: ctx.user.id,
        action: "opportunity_approved",
        // rule4-ok: words said in a sentence when it is not on file; no value is kept
        details: `Approved opportunity #${opp.id} "${opp.title}" (type ${opp.type}, goal ${opp.goalKey ?? "none"}) → task #${task?.id}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (opportunity_approved)", e));

      // rule4-ok: a link to open when the item names none; navigation, not a record's value
      return { taskId: task?.id ?? null, link: opp.link ?? "/assistant", alreadyApproved: false };
    }),

  getWeeklySummary: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;

    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const twoWeeksAgo = now - 14 * 24 * 60 * 60 * 1000;

    // Reviews this week vs last week
    const allReviews = await getReviewsByBusinessId(biz.id);
    const reviewsThisWeek = allReviews.filter(r => r.createdAt && new Date(r.createdAt).getTime() >= weekAgo).length;
    const reviewsLastWeek = allReviews.filter(r => r.createdAt && new Date(r.createdAt).getTime() >= twoWeeksAgo && new Date(r.createdAt).getTime() < weekAgo).length;

    // Campaigns this week vs last week
    const allCampaigns = await getCampaignsByBusinessId(biz.id);
    const campaignsThisWeek = allCampaigns.filter(c => c.createdAt && new Date(c.createdAt).getTime() >= weekAgo).length;
    const campaignsLastWeek = allCampaigns.filter(c => c.createdAt && new Date(c.createdAt).getTime() >= twoWeeksAgo && new Date(c.createdAt).getTime() < weekAgo).length;

    // Social posts this week
    const allPosts = await getSocialPostsByBusiness(biz.id);
    const postsThisWeek = allPosts.filter(p => p.createdAt && new Date(p.createdAt).getTime() >= weekAgo).length;
    const postsLastWeek = allPosts.filter(p => p.createdAt && new Date(p.createdAt).getTime() >= twoWeeksAgo && new Date(p.createdAt).getTime() < weekAgo).length;
    const pendingPosts = allPosts.filter(p => p.status === "draft" || p.status === "manual_required").length;

    // Tasks (human queue)
    const allHumanTasks = await getTasksByBusiness(biz.id);
    const pendingTasks = allHumanTasks.filter(t => t.status === "pending" || t.status === "in_progress").length;
    const completedTasksThisWeek = allHumanTasks.filter(t => t.status === "done" && t.updatedAt && new Date(t.updatedAt).getTime() >= weekAgo).length;

    // Call simulations this week
    const callLogs = await getCallLogsByBusinessId(biz.id);
    const callsThisWeek = callLogs.filter(c => c.createdAt && new Date(c.createdAt).getTime() >= weekAgo).length;
    const callsLastWeek = callLogs.filter(c => c.createdAt && new Date(c.createdAt).getTime() >= twoWeeksAgo && new Date(c.createdAt).getTime() < weekAgo).length;

    // Average rating
    // Reviews given no stars are left out of the average (rule 3).
    const avgStars = averageStars(allReviews);
    const avgRating = avgStars == null ? null : Math.round(avgStars * 10) / 10;

    const trend = (current: number, prev: number) => {
      if (prev === 0 && current === 0) return "same";
      if (current > prev) return "up";
      if (current < prev) return "down";
      return "same";
    };

    return {
      reviews: { thisWeek: reviewsThisWeek, lastWeek: reviewsLastWeek, trend: trend(reviewsThisWeek, reviewsLastWeek), total: allReviews.length, avgRating },
      campaigns: { thisWeek: campaignsThisWeek, lastWeek: campaignsLastWeek, trend: trend(campaignsThisWeek, campaignsLastWeek), total: allCampaigns.length },
      posts: { thisWeek: postsThisWeek, lastWeek: postsLastWeek, trend: trend(postsThisWeek, postsLastWeek), pending: pendingPosts },
      tasks: { pending: pendingTasks, completedThisWeek: completedTasksThisWeek },
      calls: { thisWeek: callsThisWeek, lastWeek: callsLastWeek, trend: trend(callsThisWeek, callsLastWeek) },
    };
  }),

  /**
   * Personalized analytics snapshot for the dashboard card. Returns the raw metric
   * values for a chosen window (7d / 30d / all); the client maps them onto
   * industry-specific labels + icons (see client/src/lib/industryProfile.ts). All
   * counts are windowed except avgRating, which is a lifetime rate. Read-only.
   */
  // The computation lives in server/snapshot.ts now so the Daily Briefing's week strip
  // quotes the SAME numbers this card renders. Behaviour here is unchanged.
  getSnapshot: protectedProcedure
    .input(z.object({ range: z.enum(["7d", "30d", "all"]).default("7d") }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) return null;
      return snapshotForBusiness(biz.id, input.range);
    }),

  /**
   * The account assessor (P2 of the playbook catalog): a deterministic scorecard
   * plus the ranked "biggest gaps" list the picker ranks subgoals by. Shape is
   * `{ flags, gaps: [{key,label,severity,subgoal}] }`, the P3 contract. No LLM,
   * no billed APIs, read-only; see server/accountState.ts.
   */
  accountState: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    return assessAccount(biz.id);
  }),

  /**
   * Ready-made prompt suggestions for the command bar, so owners click instead
   * of typing from a blank box. Grounded suggestions (from real account state)
   * are mixed in ahead of a curated baseline that always covers each capability.
   * Deterministic, no AI. Click → autofills the chat input.
   */
  getPromptSuggestions: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [] as PromptSuggestion[];

    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const ageDays = (d: unknown) => d ? Math.round((now - new Date(d as string).getTime()) / DAY) : null;
    const [reviews, responses, campaigns, customers, calls, posts] = await Promise.all([
      soft(getReviewsByBusinessId(biz.id), [], "reviews"),
      soft(getReviewResponsesByBusinessId(biz.id), [], "reviewResponses"),
      soft(getCampaignsByBusinessId(biz.id), [], "campaigns"),
      soft(getCustomersByBusinessId(biz.id), [], "customers"),
      soft(getCallLogsByBusinessId(biz.id), [], "calls"),
      soft(getSocialPostsByBusiness(biz.id), [], "posts"),
    ]);
    const label = industryLabel(biz.industry);
    const out: (PromptSuggestion & { score: number })[] = [];

    // ── Grounded in CURRENT state, the more urgent/relevant, the higher the score ──
    const respondedIds = new Set(responses.map((r) => r.reviewId));
    const unanswered = reviews.filter((r) => !respondedIds.has(r.id));
    // A review given no stars is neither unhappy nor happy by its stars: it is not counted as either (rule 3).
    const badUnanswered = starred(unanswered).filter((r) => r.rating <= 3);
    const goodUnanswered = starred(unanswered).filter((r) => r.rating >= 4);
    if (badUnanswered.length) {
      out.push({ id: "g-reply-bad", score: 98, category: "Reputation", icon: "star", label: `Reply to a ${badUnanswered[0].rating}★ review`, reason: `${badUnanswered.length} unhappy review${badUnanswered.length > 1 ? "s need" : " needs"} a response`, prompt: `Draft a reply to my most recent ${badUnanswered[0].rating}-star review.` });
    } else if (goodUnanswered.length) {
      out.push({ id: "g-reply-good", score: 74, category: "Reputation", icon: "thumbsUp", label: "Thank a happy reviewer", reason: `${goodUnanswered.length} positive review${goodUnanswered.length > 1 ? "s" : ""} to thank`, prompt: `Draft a warm thank-you reply to my most recent ${goodUnanswered[0].rating}-star review.` });
    }

    // Unsent drafts sitting in the Marketer / Social tabs.
    const emailDraft = campaigns.find((c) => c.campaignType === "email" && c.status === "draft");
    if (emailDraft) {
      out.push({ id: "g-send-draft", score: 88, category: "Marketing", icon: "send", label: "Send my draft email", reason: `"${(emailDraft.title ?? "Draft").slice(0, 28)}" is ready to send`, prompt: "Send my latest draft email campaign to all my customers." });
    }
    const socialDraft = posts.find((p) => p.status === "draft");
    if (socialDraft) {
      const plat = socialDraft.platform ? socialDraft.platform[0].toUpperCase() + socialDraft.platform.slice(1) : "Social";
      out.push({ id: "g-social-draft", score: 63, category: "Social", icon: "share", label: "Review my pending post", reason: `Your ${plat} post awaits approval`, prompt: `Show me my pending ${socialDraft.platform} post so I can approve it.` });
    }

    // Receptionist calls, recent activity to follow up on.
    const recentCalls = calls.filter((c) => ageDays(c.createdAt) !== null && (ageDays(c.createdAt) as number) <= 7);
    if (recentCalls.length) {
      out.push({ id: "g-calls", score: 82, category: "Receptionist", icon: "phone", label: "Follow up on recent calls", reason: `${recentCalls.length} call${recentCalls.length > 1 ? "s" : ""} in the last 7 days`, prompt: "Summarize the calls my receptionist handled this week and flag anyone I should follow up with." });
    }

    // Marketing cadence, quiet too long, or never sent.
    const lastSent = campaigns.filter((c) => c.sentAt).sort((a, b) => new Date(b.sentAt as unknown as string).getTime() - new Date(a.sentAt as unknown as string).getTime())[0]?.sentAt;
    const daysSinceSent = ageDays(lastSent);
    if (customers.length > 0 && (lastSent == null || (daysSinceSent ?? 0) >= 30)) {
      out.push({ id: "g-winback", score: 78, category: "Marketing", icon: "mail", label: "Draft a win-back email", reason: lastSent ? `No campaign sent in ${daysSinceSent} days` : "You haven't sent a campaign yet", prompt: "Draft an email campaign to re-engage my past customers with a friendly offer." });
    }

    // CRM / reviews funnel.
    if (customers.length === 0) {
      out.push({ id: "g-add-cust", score: 80, category: "CRM", icon: "users", label: "Add my customers", reason: "Add customers to unlock campaigns & reviews", prompt: "How do I add my customers so I can send campaigns and review requests?" });
    } else if (reviews.length < Math.min(5, customers.length)) {
      out.push({ id: "g-ask-reviews", score: 73, category: "Reputation", icon: "send", label: "Ask customers for reviews", reason: `${customers.length} customers, only ${reviews.length} reviews`, prompt: "Send Google review requests to all my customers." });
    }

    // GEO visibility, never run / low / stale.
    // A score not on file is no score: never "low" (BUILD-1031 rule 4).
    const geo = biz.geoScore;
    const geoAge = ageDays(biz.geoScoreUpdatedAt);
    if (geoAge == null) {
      out.push({ id: "g-geo-new", score: 70, category: "GEO", icon: "globe", label: "Check my AI visibility", reason: "See how AI assistants rank you", prompt: "Run a GEO analysis on my business and show me the top quick wins." });
    } else if (geo != null && geo > 0 && geo < 50) {
      out.push({ id: "g-geo-low", score: 67, category: "GEO", icon: "globe", label: "Improve my GEO score", reason: `Your visibility score is ${geo}/100`, prompt: "My GEO score is low, run a fresh analysis and give me the top 3 fixes." });
    } else if ((geoAge ?? 0) >= 30) {
      // say-ok: a suggestion chip's own sentence, which is his tap, as a Next button's is.
      out.push({ id: "g-geo-stale", score: 52, category: "GEO", icon: "refresh", label: "Refresh my GEO check", reason: `Last run ${geoAge} days ago`, prompt: "Re-run my GEO analysis and tell me what changed." });
    }

    // Profile completeness, better grounding = better output.
    if (!biz.knowledgeBase && biz.website) {
      out.push({ id: "g-enrich", score: 56, category: "Profile", icon: "fileText", label: "Enrich my profile", reason: "Help your crew write more accurately", prompt: "Enrich my business description from my website." });
    }

    // ── Curated baseline, always available, fills any gaps ─────────────────────
    out.push({ id: "c-promo", score: 40, category: "Marketing", icon: "megaphone", label: "Create a promo email", reason: "Drum up bookings", prompt: `Draft an email campaign promoting our most popular ${label} service.` });
    out.push({ id: "c-social", score: 38, category: "Social", icon: "share", label: "Make a social post", reason: "Stay active online", prompt: `Create a social media post highlighting what makes my ${label} business stand out.` });
    out.push({ id: "c-schedule", score: 36, category: "Scheduler", icon: "calendar", label: "Schedule a weekly post", reason: "Put your marketing on autopilot", prompt: "Schedule a social media post every Monday at 9am about a helpful tip." });
    out.push({ id: "c-know", score: 34, category: "Knowledge", icon: "inbox", label: "What was my last campaign?", reason: "Recap recent activity", prompt: "What was the last campaign we created, and did it get sent?" });

    // Dedupe by category (keep the highest-scoring per category) so the list stays varied.
    out.sort((a, b) => b.score - a.score);
    const seenCat = new Set<string>();
    const varied = out.filter((s) => (seenCat.has(s.category) ? false : (seenCat.add(s.category), true)));
    return varied.slice(0, 7).map(({ score, ...s }) => s);
  }),
});

// ─── Tasks router ─────────────────────────────────────────────────────────────
const tasksRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getTasksByBusinessId(biz.id);
  }),

  approve: protectedProcedure
    .input(z.object({ taskId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // This account's own task, found first: the status used to be written for any id, so one
      // account could approve or clear another's.
      const approvedTask = (await getTasksByBusinessId(biz.id)).find(t => t.id === input.taskId);
      if (!approvedTask) throw new TRPCError({ code: "NOT_FOUND", message: "That is not waiting on this account." });
      // MADE FROM AN EVENT THAT NO LONGER STANDS (the owner, 10-24): re-checked before anything runs; withdrawn (marked), the reason said.
      const stale = await (await import("./heldSteps")).withdrawIfStale(biz.id, approvedTask.id);
      if (stale) return { success: false, text: stale };
      const step = heldStepOf(approvedTask.payload);
      // An email still waiting for its address (a letdown held at a signing): it stays waiting, and nothing goes to nobody.
      if (step?.tool === "email_person" && String(step.args.toProblem ?? "").trim()) {
        return { success: false, text: `${String(step.args.toProblem).trim()} Nothing was sent; it is still waiting.` };
      }
      if (step) {
        // A step held in the conversation for this yes (New feature 32). Claimed first, so a
        // second tap, or a "yes" in chat at the same moment, cannot run it again.
        if (!(await claimHeldStep(biz.id, approvedTask.id))) {
          return { success: false, text: "That one was already answered, so nothing ran again." };
        }
        let r: { text: string; pending: boolean; refused?: boolean; failed?: boolean; confirm?: PendingConfirmation };
        // In the conversation it was held in, so what it keeps on screen (a partner search's
        // P1 to P5) lands there and not in the default one (the review of 09-30).
        try { r = await withThread(step.thread != null && step.thread >= 0 ? step.thread : 0, () => runSavedStep(biz, step, approvedTask.id)); }
        catch (e) { r = { text: `It could not run: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`, pending: false, failed: true }; }
        let text = r.text;
        if (r.pending) {
          // It stops at choosing its recipients: nothing has gone, it stays waiting, and nothing is
          // marked done. The web opens the picker with it (`confirm`); heldSent closes it after.
          const back = await releaseHeldStep(approvedTask.id);
          text = r.confirm?.kind === "publish_live_page"
            ? `${plainLine(r.text) || approvedTask.title}`
            : `${plainLine(r.text) || approvedTask.title} Choose who it goes to and it sends; nothing has been sent yet.`;
          if (!back) text = `${text} ${HELD_NOT_MARKED}`;
        } else if (r.failed || r.refused) {
          if (!(await closeHeldStep(approvedTask.id, "escalated", r.text))) text = `${text} ${HELD_NOT_MARKED}`;
        } else {
          if (!(await closeHeldStep(approvedTask.id, "completed", r.text))) text = `${text} ${HELD_NOT_MARKED}`;
          // Held on a goal step: that step is done now, and no other.
          // A step that ran credits its goal step, as any goal step that ran is credited. No Done
          // line here: the send or publish it ran writes its own when it truly finishes.
          if (step.move) {
            await completeMoveById(biz.id, step.move.moveId, r.text).catch((e) => backgroundWriteFailed("crediting the goal step", e));
            // A repeating step held before it ran goes on repeat from his yes (recurringJobs.ts).
            await registerRecurringForHeldMove(biz.id, step.move, step.tool, step.args).catch((e) => backgroundWriteFailed("putting the approved step on repeat", e));
          }
        }
        await insertFeedItem({ businessId: biz.id, taskId: input.taskId, feedType: "task_update", agentType: "system", content: text });
        await insertActivityLog({
          businessId: biz.id, actorType: "human", actorId: ctx.user.id, action: "task_approved",
          details: `Held step #${approvedTask.id} (${step.tool}) approved: ${r.failed ? "failed" : r.refused ? "refused" : r.pending ? "stopped at its confirmation" : "ran"}`,
        }).catch((e) => backgroundWriteFailed("the activity log line (task_approved)", e));
        console.log(`[Approve] biz=${biz.id} waiting item #${approvedTask.id} (${step.tool}): ${r.failed ? "failed" : r.refused ? "refused" : r.pending ? "stopped at its confirmation" : "ran"}`);
        return { success: !r.failed && !r.refused && !r.pending, text, ...(r.confirm ? { confirm: r.confirm } : {}) };
      }
      await updateAiTaskStatus(input.taskId, "approved");
      // Vic's drafts are the one task type where approval IS the execution: the
      // approved follow-up sends right now (email/SMS), logs a contactEvent, and
      // completes itself. Everything else keeps today's behaviour.
      if (approvedTask && isVicTask(approvedTask.payload)) {
        await executeVicTask(approvedTask.id, biz.id, approvedTask.payload, biz.name);
      } else if (approvedTask && isSiteVideoReviewTask(approvedTask.payload)) {
        // A visitor's video review goes on the website only on this yes.
        await decideSiteVideoReview(biz.id, approvedTask.payload, true);
      } else if (approvedTask && isGbpTask(approvedTask.payload)) {
        // Same contract as Vic: approval IS the posting. Only a 2xx from Google completes
        // the task - every other outcome leaves the draft pending and tells the owner why.
        await executeGbpTask(approvedTask.id, biz as never, approvedTask.payload);
      } else {
        await insertFeedItem({
          businessId: biz.id,
          taskId: input.taskId,
          feedType: "task_update",
          agentType: "system",
          content: "Task approved by owner. Your crew will execute this now.",
        });
      }
      await insertActivityLog({
        businessId: biz.id,
        actorType: "human",
        actorId: ctx.user.id,
        action: "task_approved",
        details: `Task #${input.taskId} approved by owner`,
      }).catch((e) => backgroundWriteFailed("the activity log line (task_approved)", e));
      return { success: true };
    }),

  /**
   * A held send finished in the recipients picker (New feature 32): the waiting item closes and
   * its goal step completes. Called by the web after the picker's own send succeeded.
   */
  heldSent: protectedProcedure
    .input(z.object({ taskId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const task = (await getTasksByBusinessId(biz.id)).find(t => t.id === input.taskId);
      const step = task ? heldStepOf(task.payload) : null;
      if (!task || !step) throw new TRPCError({ code: "NOT_FOUND", message: "That is not waiting on this account." });
      if (!(await claimHeldStep(biz.id, task.id))) return { success: false };
      // Sent, but not marked: said (the web shows it), never a quiet success (G8b).
      if (!(await closeHeldStep(task.id, "completed", "Sent after choosing who it goes to."))) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `It went. ${HELD_NOT_MARKED}` });
      }
      if (step.move) await completeMoveById(biz.id, step.move.moveId, "Sent after choosing who it goes to.").catch((e) => backgroundWriteFailed("crediting the goal step", e));
      await insertActivityLog({
        businessId: biz.id, actorType: "human", actorId: ctx.user.id, action: "task_approved",
        details: `Held step #${task.id} (${step.tool}) sent after choosing its recipients`,
      }).catch((e) => backgroundWriteFailed("the activity log line (task_approved)", e));
      return { success: true };
    }),

  reject: protectedProcedure
    .input(z.object({ taskId: z.number(), note: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // This account's own task, found first (the status was written for any id before).
      const rejectedTask = (await getTasksByBusinessId(biz.id)).find(t => t.id === input.taskId);
      if (!rejectedTask) throw new TRPCError({ code: "NOT_FOUND", message: "That is not waiting on this account." });
      if (heldStepOf(rejectedTask.payload)) {
        // A held step is claimed first: Not now cannot overwrite one a yes is running.
        if (!(await claimHeldStep(biz.id, rejectedTask.id))) return { success: false };
        if (!(await closeHeldStep(rejectedTask.id, "rejected", input.note ? `Set aside: ${input.note}` : "Set aside."))) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `It was not sent. ${HELD_NOT_MARKED}` });
        }
      } else {
        await updateAiTaskStatus(input.taskId, "rejected");
      }
      if (rejectedTask && isSiteVideoReviewTask(rejectedTask.payload)) await decideSiteVideoReview(biz.id, rejectedTask.payload, false);
      await insertFeedItem({
        businessId: biz.id,
        taskId: input.taskId,
        feedType: "task_update",
        agentType: "system",
        content: `Task declined by owner. ${input.note ? `Note: ${input.note}` : ""}`,
      });
      await insertActivityLog({
        businessId: biz.id,
        actorType: "human",
        actorId: ctx.user.id,
        action: "task_rejected",
        details: `Task #${input.taskId} rejected by owner${input.note ? `: ${input.note}` : ""}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (task_rejected)", e));
      return { success: true };
    }),

  // Admin: resolve escalated task
  resolve: adminProcedure
    .input(z.object({ taskId: z.number(), note: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const task = await (async () => {
        const db_module = await import("./db");
        const tasks = await db_module.getTasksByBusinessId(0);
        return null; // We'll fetch directly
      })();
      await updateAiTaskStatus(input.taskId, "completed", ctx.user.id, input.note);
      return { success: true };
    }),

  // Admin: get all escalated tasks
  getEscalated: adminProcedure.query(async () => getEscalatedTasks()),
});

// ─── Reputation Manager router ────────────────────────────────────────────────
const reputationRouter = router({
  // Every review on file, samples with them (each says which, by its typed column): the page shows a sample with its badge.
  getReviews: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getReviewsWithSamples(biz.id);
  }),

  getResponses: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getReviewResponsesByBusinessId(biz.id);
  }),

  // Seed mock reviews for demo
  seedMockReviews: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

    const mockReviews = [
      { reviewerName: "Sarah M.", rating: 5, reviewText: "Absolutely fantastic service! The team was professional and caring. Highly recommend to anyone looking for quality care.", reviewedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) },
      { reviewerName: "James K.", rating: 3, reviewText: "Wait time was longer than expected but the service itself was good. Would appreciate better scheduling.", reviewedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000) },
      { reviewerName: "Maria L.", rating: 1, reviewText: "Very disappointed. Had to wait over an hour past my appointment time with no explanation. Staff seemed disorganized.", reviewedAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    ];

    // MARKED AS SAMPLES, TYPED (G3.9): the review's own sample fact, as aggregateReviews writes it and the screen shows as
    // "Sample", so a demo review is never taken for a real customer's and no count, average or draft reads it (rule 3).
    // All three through the review's store, as one change.
    const made = await oneToolCall(biz.id, async () => {
      for (const rev of mockReviews) {
        const w = await REVIEW_STORE.create(biz.id, { author: rev.reviewerName, rating: rev.rating, text: rev.reviewText, source: "google", postedAt: rev.reviewedAt.toISOString(), sample: true }, { op: "sample" });
        if (!w.ok) throw new RefusedWrite(w.refused);
      }
      return "";
    });
    if (made) throw new TRPCError({ code: "BAD_REQUEST", message: made });
    return { success: true, count: mockReviews.length };
  }),

  // Generate AI response for a review
  generateResponse: protectedProcedure
    .input(z.object({ reviewId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      // The one drafting path (reviewReplies.ts): the review of this business, never a sample, kept through the reply's store.
      const review = await reviewById(biz.id, input.reviewId);
      if (!review) throw new TRPCError({ code: "NOT_FOUND", message: "That review is no longer there." });
      if (review.sample) throw new TRPCError({ code: "BAD_REQUEST", message: SAMPLE_REFUSED });
      let draftContent: string;
      try { draftContent = (await draftReplyFor(biz, review)).text; }
      catch (e) { if (e instanceof RefusedWrite) throw new TRPCError({ code: "BAD_REQUEST", message: e.words }); throw e; }
      const reviewerName = review.author;

      await insertFeedItem({
        businessId: biz.id,
        feedType: "review_draft",
        agentType: "reputation",
        content: `📝 Your Reputation Manager drafted a response to ${namePossessive(reviewerName ?? "a customer")} ${reviewWithStars(review.rating)}. Tap to review and approve before posting.`,
        metadata: { reviewId: review.id, rating: review.rating },
      });

      await insertActivityLog({
        businessId: biz.id,
        actorType: "ai",
        actorId: ctx.user.id,
        action: "review_response_drafted",
        details: `AI Reputation Manager drafted response to ${namePossessive(reviewerName ?? "customer")} ${reviewWithStars(review.rating)}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (review_response_drafted)", e));

      return { draftContent };
    }),

  // Edit an AI-drafted response before approving (U4)
  editResponse: protectedProcedure
    .input(z.object({ responseId: z.number(), draftContent: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // Through the reply's store: this business's reply only, and only while it waits for his yes (its contract's rule).
      const r = await rewordReviewReply(biz.id, input.responseId, input.draftContent);
      if (!r.ok) throw new TRPCError({ code: r.missing ? "NOT_FOUND" : "BAD_REQUEST", message: r.missing ? "That reply is no longer there." : r.refused });
      return { success: true };
    }),

  // Aggregate reviews from Yelp and other platforms via AI simulation
  aggregateReviews: protectedProcedure
    .input(z.object({
      platforms: z.array(z.enum(["yelp", "facebook", "tripadvisor", "healthgrades", "bbb"])).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      const platforms = input.platforms ?? ["yelp", "facebook"];

      const prompt = `You are a reputation research assistant. Simulate realistic reviews for "${biz.name}", a ${industryLabel(biz.industry)} business, as if they were pulled from ${platforms.join(" and ")}.

Generate 3-5 realistic reviews per platform with:
- reviewerName: realistic first name + last initial
- rating: 1-5 (mix of ratings, mostly 4-5 but include some 3 and occasional 1-2)
- reviewText: 1-3 sentences, specific to ${industryLabel(biz.industry)} industry, realistic tone
- platform: one of ${JSON.stringify(platforms)}
- sentiment: "positive" | "neutral" | "negative"

Return JSON array of review objects.`;

      const response = await invokeLLM({
        messages: [
          { role: "system", content: "You are a reputation research assistant. Return only valid JSON array." },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_schema", json_schema: AGGREGATED_REVIEWS_FORM(platforms) },
      });

      const raw = String(response.choices[0]?.message?.content ?? "");
      const data = extractJsonObject(raw) as { reviews: Array<{ reviewerName: string; rating: number; reviewText: string; platform: string; sentiment: string }> } | null;
      // An empty or unreadable answer is an error he sees, never "Generated 0 sample reviews".
      if (!data || !Array.isArray(data.reviews) || !data.reviews.length) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: raw.trim()
            ? `No sample reviews were made: the AI's answer held no reviews (${raw.trim().slice(0, 200)}).`
            : `No sample reviews were made: the AI returned no text (stop reason: ${response.choices[0]?.finish_reason ?? "none"}).`,
        });
      }

      // Deduplicate by reviewerName+platform, samples on file included.
      const existing = await getReviewsWithSamples(biz.id);
      const existingKeys = new Set(existing.map(r => `${r.reviewerName}|${r.platform}`));

      // Each through the review's store, typed as a sample so it is never mistaken for a real review (#7), all as one change.
      let inserted = 0;
      const refused = await oneToolCall(biz.id, async () => {
        for (const r of data.reviews) {
          const key = `${r.reviewerName}|${r.platform}`;
          if (existingKeys.has(key)) continue;
          const w = await REVIEW_STORE.create(biz.id, {
            source: r.platform, author: r.reviewerName, rating: r.rating, text: r.reviewText, sample: true,
            postedAt: new Date(Date.now() - Math.random() * 90 * 24 * 60 * 60 * 1000).toISOString(),
          }, { op: "sample" });
          if (!w.ok) throw new RefusedWrite(w.refused);
          existingKeys.add(key);
          inserted++;
        }
        return "";
      });
      if (refused) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `No sample reviews were made: ${refused}` });

      await insertFeedItem({
        businessId: biz.id,
        feedType: "review_draft",
        agentType: "reputation",
        content: `🧪 Generated ${inserted} AI sample review${inserted !== 1 ? "s" : ""} for ${platforms.join(", ")}, these are demonstration examples, not real reviews, and are labelled "Sample" in your Reputation tab.`,
        metadata: { platforms, inserted, isDemo: true },
      });

      await insertActivityLog({
        businessId: biz.id,
        actorType: "ai",
        actorId: ctx.user.id,
        action: "reviews_sample_generated",
        details: `Generated ${inserted} AI sample reviews (demo) for ${platforms.join(", ")}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (reviews_sample_generated)", e));

      return { success: true, inserted, platforms, isDemo: true };
    }),

  // Get reputation summary (star breakdown + sentiment)
  getReputationReport: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    const allReviews = await getReviewsByBusinessId(biz.id);
    if (allReviews.length === 0) return null;

    const total = allReviews.length;
    // A review given no stars is counted as a review, said as "no stars given", and left out of every average and star
    // count (rule 3: never a figure in its place). avgRating is null when no review gave stars.
    const withStars = starred(allReviews);
    const noStars = total - withStars.length;
    const avg = averageStars(allReviews);
    const avgRating = avg == null ? null : Math.round(avg * 10) / 10;
    const starBreakdown = [5, 4, 3, 2, 1].map(star => ({
      star,
      count: withStars.filter(r => r.rating === star).length,
      pct: withStars.length ? Math.round((withStars.filter(r => r.rating === star).length / withStars.length) * 100) : 0,
    }));
    const byPlatform = Object.entries(
      allReviews.reduce((acc, r) => {
        const p = r.platform ?? "google";
        (acc[p] ??= []).push(r);
        return acc;
      }, {} as Record<string, typeof allReviews>)
    ).map(([platform, rs]) => {
      const a = averageStars(rs);
      return { platform, count: rs.length, avg: a == null ? null : Math.round(a * 10) / 10 };
    });

    // Recent trend: last 30 days vs previous 30 days
    const now = Date.now();
    const recent = allReviews.filter(r => r.createdAt && now - new Date(r.createdAt).getTime() < 30 * 24 * 60 * 60 * 1000);
    const prev = allReviews.filter(r => r.createdAt && now - new Date(r.createdAt).getTime() >= 30 * 24 * 60 * 60 * 1000 && now - new Date(r.createdAt).getTime() < 60 * 24 * 60 * 60 * 1000);
    const recentAvg = averageStars(recent);
    const prevAvg = averageStars(prev);

    return { total, noStars, avgRating, starBreakdown, byPlatform, recentAvg, prevAvg };
  }),

  // GMB: check connection status
  getGmbStatus: protectedProcedure.query(async ({ ctx }) => {
    // `configured`: the platform's Google OAuth keys are set. Without them the connect
    // button sent owners to Google's "Missing required parameter: client_id" page, seen
    // live on 2026-09-11. The page now says so instead of offering a broken button.
    const configured = !!ENV.googleClientId && !!ENV.googleClientSecret;
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return { connected: false, configured, accountId: null, locationId: null, connectedAt: null };
    return {
      connected: !!biz.gmbAccessToken,
      configured,
      accountId: biz.gmbAccountId ?? null,
      locationId: biz.gmbLocationId ?? null,
      connectedAt: biz.gmbConnectedAt ?? null,
    };
  }),

  // GMB: sync reviews from Google Business Profile
  syncGmbReviews: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    if (!biz.gmbAccessToken || !biz.gmbLocationId) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Google Business Profile not connected" });
    }

    const gmbReviews = await fetchGmbReviews(
      biz.gmbAccessToken,
      biz.gmbRefreshToken ?? null,
      biz.gmbLocationId,
      biz.id
    );

    // Upsert reviews, skip duplicates by externalId
    const existingReviews = await getReviewsByBusinessId(biz.id);
    const existingExternalIds = new Set(existingReviews.map((r) => r.externalId).filter(Boolean));

    let newCount = 0;
    for (const r of gmbReviews) {
      if (existingExternalIds.has(r.reviewId)) continue;
      if (await keepGoogleReview(biz.id, r)) newCount++;
    }

    if (newCount > 0) {
      await insertFeedItem({
        businessId: biz.id,
        feedType: "review_draft",
        agentType: "reputation",
        content: `🔄 Synced ${newCount} new review${newCount > 1 ? "s" : ""} from Google Business Profile.`,
        metadata: { newCount },
      });
    }

    return { success: true, synced: newCount, total: gmbReviews.length };
  }),
});

/** A store write a screen asked for: its refusal said to him as the screen's error, in his words. */
function storeWritten(w: { ok: true } | { ok: false; refused: string; missing?: true }): void {
  if (!w.ok) throw new TRPCError({ code: w.missing ? "NOT_FOUND" : "BAD_REQUEST", message: w.refused });
}

// ─── Marketer router ──────────────────────────────────────────────────────────
const marketerRouter = router({
  getCampaigns: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const camps = await getCampaignsByBusinessId(biz.id);
    // For SCHEDULED campaigns, attach the recipient list from the linked task's typed
    // columns so the Marketer can show + edit who the send goes to. (An
    // undefined list means "all customers", the client treats it as select-all.)
    const hasScheduled = camps.some((c) => c.status === "scheduled");
    if (!hasScheduled) return camps;
    const tasks = await getTasksByBusiness(biz.id);
    const byCampaign = new Map<number, { recipientEmails?: string[]; recipientPhones?: string[]; taskId: number; dueAtISO: string | null }>();
    for (const t of tasks) {
      if (t.scheduledCampaignId) byCampaign.set(t.scheduledCampaignId, { recipientEmails: t.scheduledRecipientEmails ?? undefined, recipientPhones: t.scheduledRecipientPhones ?? undefined, taskId: t.id, dueAtISO: t.dueAt?.toISOString() ?? null });
    }
    return camps.map((c) => (c.status === "scheduled" && byCampaign.has(c.id)) ? { ...c, scheduled: byCampaign.get(c.id) } : c);
  }),

  // Change WHO a scheduled campaign goes to (writes back to the linked task's
  // recipient columns). The copy is edited via updateCampaign; this edits recipients.
  updateScheduledRecipients: protectedProcedure
    .input(z.object({
      campaignId: z.number(),
      recipientEmails: z.array(z.string().email()).optional(),
      recipientPhones: z.array(z.string()).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const campaign = (await getCampaignsByBusinessId(biz.id)).find((c) => c.id === input.campaignId);
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "That campaign is no longer there." });
      if (campaign.status !== "scheduled") throw new TRPCError({ code: "BAD_REQUEST", message: "Only scheduled campaigns have an editable recipient list." });
      const tasks = await getTasksByBusiness(biz.id);
      const task = tasks.find((t) => t.scheduledCampaignId === input.campaignId);
      if (!task) throw new TRPCError({ code: "NOT_FOUND", message: "No schedule is linked to this campaign." });
      if (campaign.campaignType === "sms") {
        const phones = Array.from(new Set((input.recipientPhones ?? []).map((p) => p.trim()).filter(Boolean)));
        if (phones.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Select at least one recipient." });
        if (tooManyToText(phones.length)) throw new TRPCError({ code: "BAD_REQUEST", message: ONE_TEXT_AT_A_TIME });
        await writeTask(biz.id, task.id, { scheduledRecipientPhones: phones }, { op: "recipients" });
        return { ok: true, count: phones.length };
      }
      const emails = Array.from(new Set((input.recipientEmails ?? []).map((e) => e.toLowerCase())));
      if (emails.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Select at least one recipient." });
      await writeTask(biz.id, task.id, { scheduledRecipientEmails: emails }, { op: "recipients" });
      return { ok: true, count: emails.length };
    }),

  // Confirm of the scheduled "send to all" modal: create the scheduled task with the
  // chosen recipients. At the due time the scheduler generates the campaign and emails
  // exactly these recipients (see runDueScheduledActions → sendScheduledCampaign, the one send door).
  scheduleCampaignSend: protectedProcedure
    .input(z.object({
      goal: z.string().min(1),
      campaignType: z.enum(["email", "sms", "social"]).catch("email"),
      dueAtISO: z.string(),
      title: z.string().min(1),
      whenLabel: z.string().optional(),
      recipientEmails: z.array(z.string().email()).min(1),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const due = new Date(input.dueAtISO);
      if (isNaN(due.getTime())) throw new TRPCError({ code: "BAD_REQUEST", message: "That time could not be read. Pick it again." });
      const recipients = Array.from(new Set(input.recipientEmails.map((e) => e.toLowerCase())));
      const whenLabel = input.whenLabel || formatInZone(due);

      // Draft the campaign NOW (status="scheduled") so the owner can review/edit the
      // exact copy in the Marketer before it auto-sends at the due time.
      const campaignId = await draftScheduledCampaign(
        biz,
        { campaignType: input.campaignType, goal: input.goal },
        due,
      );

      await createTask(biz.id, {
        title: input.title,
        description: `Scheduled email campaign → ${recipients.length} customer${recipients.length !== 1 ? "s" : ""}`,
        dueAt: due,
        status: "pending",
        ...scheduledValues({
          action: "create_campaign",
          args: { campaignType: input.campaignType, goal: input.goal },
          sendToAll: true,
          recipientEmails: recipients,
          campaignId,
        }),
      });
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "system",
        content: `🗓️ Drafted & scheduled: "${input.title}" will be emailed to ${recipients.length} customer${recipients.length !== 1 ? "s" : ""} on ${whenLabel}. Review or edit it in the Marketer before then.`,
        metadata: { scheduled: true, action: "create_campaign", dueAt: due.toISOString(), recipientCount: recipients.length, campaignId },
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      await insertActivityLog({
        businessId: biz.id, actorType: "ai", actorId: ctx.user.id,
        action: "action_scheduled", details: `Scheduled send "${input.title}" to ${recipients.length} for ${due.toISOString()}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (action_scheduled)", e));
      return { ok: true, count: recipients.length, dueAtISO: due.toISOString() };
    }),

  generateCampaign: protectedProcedure
    .input(
      z.object({
        campaignType: z.enum(["email", "sms", "social"]),
        goal: z.string().optional(),
        segmentId: z.number().optional(), // targeted email: write for a specific audience
      })
    )
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      // Personalization: if an audience was chosen, resolve it and tell the copywriter
      // who they're writing for, so the message fits that group's tastes/relationship.
      let audienceClause = "";
      let segmentId: number | null = null;
      if (input.segmentId) {
        const seg = await audienceById(biz.id, input.segmentId);
        if (seg && seg.businessId === biz.id) {
          segmentId = seg.id;
          audienceClause = `\n\nAUDIENCE. This email is sent ONLY to a specific segment: ${describeAudienceForCopy(seg.criteria as SegmentCriteria)}. Write the ENTIRE message for THEM specifically, the subject line, the opening hook, the tone, and the call to action must clearly fit this group and should read noticeably differently than the same email sent to a general list. Keep the {customer_name} greeting.`;
        }
      }

      const typeDescriptions = {
        email: "a professional email campaign (subject line + body, ~150 words)",
        sms: "a concise SMS message (under 160 characters)",
        social: "an engaging social media post for Facebook/Instagram (2-3 sentences with a call to action)",
      };

      const accountContext = await buildAccountContext(biz);
      const prompt = `You are a marketing expert for ${biz.name}, a ${industryLabel(biz.industry)} business.
${buildBusinessContext(biz)}

${accountContext}

Use the ACCOUNT KNOWLEDGE above when relevant: if recent callers or reviewers have raised a topic, service, or concern that fits this campaign, reflect it naturally. Only use what is actually there, never invent calls, reviews, or quotes.

Create ${typeDescriptions[input.campaignType]} ${input.goal ? `for the goal: "${input.goal}"` : "with no goal given: write for the business as it is, and invent no goal"}.
Make it warm, professional, and specific to the ${industryLabel(biz.industry)} industry.
Sign off as ${biz.name}. If you reference contact info, use ONLY the real details above, never bracketed placeholders.
${input.campaignType === "email" ? "Format: Subject: [subject]\n\n[body]. Begin the body with a greeting using the EXACT literal token {customer_name} (e.g. \"Hi {customer_name},\"). It is the ONLY placeholder allowed and is replaced with each recipient's real name at send time. NEVER invent other placeholders like [First Name] or [Recipient Name]." : ""}${audienceClause}
Write the final copy ready to send.`;

      const response = await invokeLLM({ factsOnly: true,
        messages: [
          { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You are an expert marketing copywriter." },
          { role: "user", content: prompt },
        ],
      });

      const content = String(response.choices[0]?.message?.content ?? "").trim();
      if (!content) throw new Error("The campaign was not written: the AI returned no text.");
      const title = campaignTitle(input.campaignType, input.goal || "", null, biz.timezone);

      const campaignId = await draftCampaign(biz.id, { name: title, channel: input.campaignType, words: content, segmentId, goal: input.goal || null });

      await insertFeedItem({
        businessId: biz.id,
        feedType: "campaign_draft",
        agentType: "marketer",
        content: `✍️ Your Marketer drafted a new ${input.campaignType.toUpperCase()} campaign: "${title}". Review and approve before sending.`,
        metadata: { campaignType: input.campaignType, campaignId, link: `/marketer?focus=${campaignId}`, cta: "Review campaign" },
      });

      await insertActivityLog({
        businessId: biz.id,
        actorType: "ai",
        actorId: ctx.user.id,
        action: "campaign_generated",
        details: `AI Marketer generated ${input.campaignType} campaign: "${title}"`,
      }).catch((e) => backgroundWriteFailed("the activity log line (campaign_generated)", e));

      return { title, content };
    }),

  // Owner edits a draft's copy before sending.
  updateCampaign: protectedProcedure
    .input(z.object({ campaignId: z.number(), content: z.string().min(1), title: z.string().min(1).optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const campaign = (await getCampaignsByBusinessId(biz.id)).find((c) => c.id === input.campaignId);
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "That campaign is no longer there." });
      if (campaign.status !== "draft" && campaign.status !== "scheduled") throw new TRPCError({ code: "BAD_REQUEST", message: "Only draft or scheduled campaigns can be edited." });
      storeWritten(await editCampaign(biz.id, input.campaignId, { words: input.content, name: input.title }));
      // The owner hand-fixing the crew's copy is the most honest voice signal there
      // is, harvest one lesson, fire-and-forget (never blocks or fails the edit).
      void captureToneLesson(biz, campaign.content, input.content).catch((e) => backgroundWriteFailed("learning from his edit of the campaign", e));
      return { ok: true };
    }),

  // Rewrite a draft/scheduled campaign's copy per a plain-English tweak ("make it
  // tighter", "make it cheerful"), for the inline regenerate chips in the send modal.
  regenerateCampaign: protectedProcedure
    .input(z.object({ campaignId: z.number(), instruction: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const campaign = (await getCampaignsByBusinessId(biz.id)).find((c) => c.id === input.campaignId);
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "That campaign is no longer there." });
      if (campaign.status !== "draft" && campaign.status !== "scheduled") throw new TRPCError({ code: "BAD_REQUEST", message: "Only draft or scheduled campaigns can be edited." });
      const prompt = `You are an expert marketing copywriter for ${biz.name}, a ${industryLabel(biz.industry)} business.
${buildBusinessContext(biz)}

Here is an existing ${campaign.campaignType} campaign:
"""
${campaign.content}
"""

Rewrite it applying this change: "${input.instruction}". Keep it on-brand and specific to the business; use ONLY the real details above (never bracketed placeholders).${campaign.campaignType === "email" ? " Keep the format 'Subject: <subject>' then a blank line then the body, and keep the exact {customer_name} token in the greeting." : ""} Return ONLY the rewritten ${campaign.campaignType} copy, nothing else.`;
      const response = await invokeLLM({ factsOnly: true,
        messages: [
          { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You are an expert marketing copywriter. You rewrite copy precisely per the instruction, keeping it ready to send." },
          { role: "user", content: prompt },
        ],
      });
      const content = String(response.choices[0]?.message?.content ?? "").trim();
      if (!content) throw new Error(`The rewrite was not written: the AI returned no text (stop reason: ${response.choices[0]?.finish_reason ?? "none"}). The campaign is unchanged.`);
      storeWritten(await editCampaign(biz.id, input.campaignId, { words: content }));
      return { content };
    }),

  // Follow up on a SENT campaign using real engagement (docs/email-tracking §3.5).
  // Builds a DRAFT aimed at exactly the people who opened-but-didn't-click, or who
  // never opened. Deliberately does NOT send, the owner still goes through the normal
  // review + confirmation-modal path, so bulk outreach always needs a human yes.
  followUpCampaign: protectedProcedure
    .input(z.object({ campaignId: z.number(), audience: z.enum(["opened", "not_opened"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const campaign = (await getCampaignsByBusinessId(biz.id)).find((c) => c.id === input.campaignId);
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "That campaign is no longer there." });

      const rows = (await getCampaignSendsByCampaignId(campaign.id)).filter((r) => r.status === "sent");
      const picked = input.audience === "opened"
        ? rows.filter((r) => r.openedAt && !r.clickedAt)
        : rows.filter((r) => !r.openedAt);
      // Respect opt-outs + bounces, never re-approach someone who bounced or complained.
      // Read strictly, and those he took off his list count too (the desk, 10-10): a failed read is never "nobody has".
      const stopped = await optedOut(biz.id).catch((e) => {
        logOptOutsNotRead("a follow-up draft", biz.id, e);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `Not drafted: ${OPT_OUTS_NOT_READ}.` });
      });
      const emails = Array.from(new Set(
        picked.filter((r) => !r.bouncedAt && !r.complainedAt && !stopped.hasEmail(r.email)).map((r) => r.email),
      ));
      if (!emails.length) throw new TRPCError({ code: "BAD_REQUEST", message: "No one left to follow up with on that campaign." });

      const brief = input.audience === "opened"
        ? `These people OPENED the original email but never clicked. They're interested but didn't act. Write a SHORT, low-pressure nudge that references the same offer, adds one concrete reason to act now, and makes the next step obvious. Do NOT repeat the original email wholesale.`
        : `These people NEVER OPENED the original email. The subject line failed, not the offer. Write a fresh take with a NOTICEABLY different subject line and a shorter, punchier opening. Same offer, new angle.`;
      const response = await invokeLLM({ factsOnly: true,
        messages: [
          { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You write short, warm marketing emails. Output the email only, a 'Subject:' line, then the body." },
          { role: "user", content: `${buildBusinessContext(biz)}\n\nORIGINAL EMAIL (for context, the follow-up must not duplicate it):\n"""${campaign.content}"""\n\n${brief}\n\nUse the single token {customer_name} where the recipient's first name goes. No placeholders in brackets.` },
        ],
      });
      const content = ((response.choices[0]?.message?.content as string) ?? "").trim();
      if (!content) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Couldn't draft the follow-up, try again." });

      const label = input.audience === "opened" ? "Follow-up" : "Retry";
      const createdId = await draftCampaign(biz.id, {
        name: `${label}: ${campaign.title}`, channel: "email", words: content,
        goal: input.audience === "opened" ? "Nudge people who opened but didn't act" : "Re-approach people who never opened",
      });
      const who = input.audience === "opened" ? "opened but didn't click" : "never opened it";
      await insertFeedItem({
        businessId: biz.id, feedType: "task_update", agentType: "marketer",
        content: `📧 Drafted a follow-up to "${campaign.title}" for the ${emails.length} ${emails.length === 1 ? "person who" : "people who"} ${who}. Review and send when you're happy.`,
        metadata: { campaignId: createdId, link: `/marketer?focus=${createdId}`, cta: "Review draft" },
      }).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return { campaignId: createdId, recipients: emails, count: emails.length };
    }),

  // Change WHO a draft is written for, re-target it to a saved audience (or back to
  // "all") and REWRITE the copy for that group, keeping the same offer/topic.
  retargetCampaign: protectedProcedure
    .input(z.object({ campaignId: z.number(), segmentId: z.number().nullable() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const campaign = (await getCampaignsByBusinessId(biz.id)).find((c) => c.id === input.campaignId);
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "That campaign is no longer there." });
      if (campaign.status !== "draft" && campaign.status !== "scheduled") throw new TRPCError({ code: "BAD_REQUEST", message: "Only draft or scheduled campaigns can be re-targeted." });

      // Resolve the new audience → a copy brief (null = general/all customers).
      let segmentId: number | null = null;
      let brief: string | null = null;
      let label = "all customers";
      if (input.segmentId) {
        const seg = await audienceById(biz.id, input.segmentId);
        if (seg && seg.businessId === biz.id) {
          segmentId = seg.id;
          brief = describeAudienceForCopy(seg.criteria as SegmentCriteria);
          label = seg.name;
        }
      }

      const prompt = `You are an expert marketing copywriter for ${biz.name}, a ${industryLabel(biz.industry)} business.
${buildBusinessContext(biz)}

Rewrite this ${campaign.campaignType} campaign so it speaks specifically to a NEW audience, keeping the SAME offer/topic.
CURRENT COPY:
"""
${campaign.content}
"""

NEW AUDIENCE: ${brief ?? "the general customer base, no specific segment"}.
${brief
  ? "Tailor the subject, opening hook, tone, and call to action to THIS audience; it should read noticeably differently than a general version."
  : "Make it general, remove any audience-specific slant so it fits everyone."}
Sign off as ${biz.name}; use ONLY the real details above (never bracketed placeholders).${campaign.campaignType === "email" ? " Keep the format 'Subject: <subject>' then a blank line then the body, and start the body with the exact {customer_name} token (the ONLY placeholder allowed)." : ""} Return ONLY the rewritten ${campaign.campaignType} copy.`;
      const response = await invokeLLM({ factsOnly: true,
        messages: [
          { role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: "You rewrite marketing copy to fit a specific audience precisely, keeping it ready to send." },
          { role: "user", content: prompt },
        ],
      });
      const content = String(response.choices[0]?.message?.content ?? "").trim();
      if (!content) throw new Error(`The rewrite for ${label} was not written: the AI returned no text (stop reason: ${response.choices[0]?.finish_reason ?? "none"}). The campaign is unchanged.`);
      storeWritten(await editCampaign(biz.id, input.campaignId, { words: content, segmentId }));
      return { content, segmentId, label };
    }),

  approveCampaign: protectedProcedure
    .input(z.object({
      campaignId: z.number(),
      recipientPhone: z.string().optional(),
      recipientPhones: z.array(z.string()).optional(),
      recipientEmail: z.string().email().optional(),
      recipientEmails: z.array(z.string().email()).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      // Fetch campaign details first so we can validate a recipient BEFORE approving.
      const campaign = await campaignOf(biz.id, input.campaignId);
      if (!campaign) throw new TRPCError({ code: "NOT_FOUND", message: "That campaign is no longer there." });
      if (campaign.campaignType === "social") throw new TRPCError({ code: "BAD_REQUEST", message: "A social post is posted from the Social Media tab, not sent." });

      // Effective email recipients: the multi-select list, or the single field, deduped.
      // Supports one / multiple / all-customers. Those who opted out are left out by the send door.
      const emailRecipients = Array.from(new Set(
        (input.recipientEmails && input.recipientEmails.length > 0)
          ? input.recipientEmails
          : (input.recipientEmail ? [input.recipientEmail] : []),
      ));

      // Effective SMS recipients: the multi-select list, or the single field, deduped.
      // Falls back to the business's own phone (quick self-test).
      const explicitPhones = Array.from(new Set(
        ((input.recipientPhones && input.recipientPhones.length > 0)
          ? input.recipientPhones
          : (input.recipientPhone ? [input.recipientPhone] : []))
          .map((p) => p.trim()).filter(Boolean),
      ));
      const phoneRecipients = explicitPhones.length > 0
        ? explicitPhones
        : (biz.phone ? [biz.phone] : []);

      // Guard against the "approved but undeliverable" dead end (#10): require a
      // recipient for the channel that needs one before marking anything approved.
      if (campaign.campaignType === "email" && emailRecipients.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Select at least one recipient before approving this email campaign." });
      }
      if (campaign.campaignType === "sms" && phoneRecipients.length === 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Select at least one recipient phone before approving this SMS campaign." });
      }
      // Never a blast (ONE_TEXT_AT_A_TIME): decided by how many phones it would reach.
      if (campaign.campaignType === "sms" && tooManyToText(phoneRecipients.length)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: ONE_TEXT_AT_A_TIME });
      }

      // Each recipient mapped back to a contact where one is on file, so the greeting has their name and engagement is
      // attributed to them; an address or a number not on file still goes (his own pick).
      const custList = await getCustomersByBusinessId(biz.id);
      const channel = campaign.campaignType === "sms" ? "sms" as const : "email" as const;
      const to = channel === "email"
        // resolver-ok: an email address, case aside (the contact identity rule, 10-23), not a name
        ? emailRecipients.map((e) => { const c = custList.find((x) => x.email && x.email.toLowerCase() === e.toLowerCase()); return { to: e, name: c?.name ?? null, contactId: c?.id ?? null }; })
        : phoneRecipients.map((p) => { const c = custList.find((x) => x.phone && sameLine(x.phone, p)); return { to: p, name: c?.name ?? null, contactId: c?.id ?? null }; });
      // THE ONE SEND DOOR (campaignSend.ts), on his press of Send: the opted-out are left out there, and a send that
      // reached nobody keeps his yes (approved, so he can try again).
      const r = await sendCampaign(biz, { campaign: { id: campaign.id }, approval: { by: "pressed", userId: ctx.user.id }, channel, to, keepYesWhenNothingWent: true });
      if (r.refused) throw new TRPCError({ code: r.notRead ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST", message: `${r.refused} The campaign is as it was.` });
      const lastError = [...r.tries].reverse().find((t) => !t.success)?.error ?? "";
      const left = r.leftOut ? `; ${r.leftOut} left out because they asked not to be contacted` : "";
      const finalStatus: "sent" | "approved" = r.sent > 0 ? "sent" : "approved";
      const deliveryNote = r.notConfigured
        // No provider's name in what he reads (Bug 192): it said "Twilio not configured".
        ? `not sent: ${channel === "sms" ? "texts" : "email"} cannot be sent just now, for a reason on our side`
        : r.sent > 0
          ? `sent via ${channel === "sms" ? "SMS" : "email"} to ${r.sent} recipient${r.sent !== 1 ? "s" : ""}${r.failed ? `, ${r.failed} failed` : ""}${left}`
          : `${channel === "sms" ? "SMS" : "Email"} send failed${lastError ? `: ${lastError}` : ""}${left}`;

      await insertFeedItem({
        businessId: biz.id,
        feedType: "task_update",
        agentType: "marketer",
        content: `✅ Campaign approved and ${deliveryNote}.`,
        metadata: { campaignId: input.campaignId, campaignType: campaign.campaignType },
      });
      await insertActivityLog({
        businessId: biz.id,
        actorType: "human",
        actorId: ctx.user.id,
        action: "campaign_approved",
        details: `Campaign #${input.campaignId} approved by owner: ${deliveryNote}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (campaign_approved)", e));
      // A confirmed send advances the matching "campaigns" Game Plan play, and
      // closes the "send this campaign" opportunity with what actually happened.
      if (finalStatus === "sent") {
        await completePlayForAction(biz.id, "send_campaign");
        void recordActionOutcome(biz.id, "send_campaign", deliveryNote).catch((e) => backgroundWriteFailed("recording the campaign's outcome", e));
      }
      return { success: true, deliveryNote };
    }),

  rejectCampaign: protectedProcedure
    .input(z.object({ campaignId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      // His own campaign only (the store's scope): another business's #id is not on file.
      storeWritten(await rejectCampaign(biz.id, input.campaignId));
      await insertActivityLog({
        businessId: biz.id,
        actorType: "human",
        actorId: ctx.user.id,
        action: "campaign_rejected",
        details: `Campaign #${input.campaignId} rejected by owner`,
      }).catch((e) => backgroundWriteFailed("the activity log line (campaign_rejected)", e));
      return { success: true };
    }),

  /** Take a campaign away AND cancel any schedule that would fire it (so a scheduled email taken away can't come back
   *  at its send time). Marked withdrawn, never deleted (rule 5); every list leaves it out. */
  deleteCampaign: protectedProcedure
    .input(z.object({ campaignId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      const tasks = await getTasksByBusiness(biz.id);
      for (const t of tasks) {
        // NOT SOFTENED (G8b): a schedule that could not be cancelled stops the delete, so a deleted campaign never sends.
        // Taken off his list, kept (rule 5; taskStore.ts removeTask): a removed task never runs.
        if (t.scheduledCampaignId === input.campaignId) await removeTask(biz.id, t.id);
      }
      storeWritten(await withdrawCampaign(biz.id, input.campaignId));
      await insertActivityLog({
        businessId: biz.id, actorType: "human", actorId: ctx.user.id,
        action: "campaign_deleted", details: `Campaign #${input.campaignId} taken away by owner (marked withdrawn)`,
      }).catch((e) => backgroundWriteFailed("the activity log line (campaign_deleted)", e));
      return { success: true };
    }),
});

// ─── GEO/SEO Specialist router ────────────────────────────────────────────────
const geoRouter = router({
  getScore: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return null;
    return { geoScore: biz.geoScore, updatedAt: biz.geoScoreUpdatedAt };
  }),

  getReports: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getGeoAuditReportsByBusinessId(biz.id);
  }),

  runAnalysis: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

    // The owner explicitly asked for a fresh reading, so force a live probe (bypass the
    // 24h cache), and repopulate the cache so the chat reuses THIS score afterwards.
    const data = await runGeoEnginesCached(biz, { force: true });
    if (data.queries?.length) {
      await freezeGeoQueries(biz.id, data.queries).catch((e) => backgroundWriteFailed("keeping the first GEO questions", e));
    }

    await insertGeoAuditReport({
      businessId: biz.id,
      businessName: biz.name,
      websiteUrl: biz.website ?? undefined,
      industry: biz.industry,
      geoScore: data.geoScore,
      reportContent: data.reportContent,
      chatgptStanding: data.chatgptVisibility,
      perplexityStanding: data.perplexityVisibility,
      googleAiStanding: data.googleAiVisibility,
      topIssueLines: data.topIssues,
      quickWinLines: data.quickWins,
    });

    await updateBusiness(biz.id, { geoScore: data.geoScore, geoScoreUpdatedAt: new Date() });

    await insertFeedItem({
      businessId: biz.id,
      feedType: "geo_report",
      agentType: "geo_seo",
      content: `📊 GEO Analysis complete. Your visibility score: **${data.geoScore}/100**. ChatGPT: ${GEO_VISIBILITY_SAID[data.chatgptVisibility]} | Perplexity: ${GEO_VISIBILITY_SAID[data.perplexityVisibility]} | Google AI: ${GEO_VISIBILITY_SAID[data.googleAiVisibility]}.${data.topIssues[0] ? ` Top issue: ${data.topIssues[0]}` : ""}`,
      metadata: { geoScore: data.geoScore, topIssues: data.topIssues },
    });

    await insertActivityLog({
      businessId: biz.id,
      actorType: "ai",
      actorId: ctx.user.id,
      action: "geo_audit_completed",
      details: `GEO/SEO audit completed, score: ${data.geoScore}/100`,
    }).catch((e) => backgroundWriteFailed("the activity log line (geo_audit_completed)", e));

    // The same shape the screens and the phone have always read: each engine's standing as it is said.
    return {
      ...data,
      chatgptVisibility: GEO_VISIBILITY_SAID[data.chatgptVisibility], perplexityVisibility: GEO_VISIBILITY_SAID[data.perplexityVisibility],
      googleAiVisibility: GEO_VISIBILITY_SAID[data.googleAiVisibility], engines: data.engines.map((e) => ({ ...e, visibility: GEO_VISIBILITY_SAID[e.visibility] })),
    };
  }),

  // Public audit tool (no auth required)
  publicAudit: publicProcedure
    .input(
      z.object({
        businessName: z.string().min(1),
        websiteUrl: z.string().optional(),
        industry: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      // rule4-ok: words said in a sentence when it is not on file; no value is kept
      const prompt = `You are a GEO/SEO specialist writing a first look at how "${input.businessName}", a ${input.industry || "local"} business, can show up in AI search.
${input.websiteUrl ? `Their website address: ${input.websiteUrl}` : "No website was given."}

You are given only the name, the website address and the industry above. No AI engine (ChatGPT, Perplexity, Google AI) was asked about this business, and the website itself was not read.

Write (JSON):
1. reportContent: a 3-paragraph markdown first look with specific, actionable recommendations for a business of this kind. Say plainly that no AI engine was asked about the business in this first look. State nothing about this business beyond what is given above: no finding about its website, listings, reviews or what any engine says about it, and no score, figure, statistic or result.
2. topIssues: 3 things a business of this kind should check, each said as a thing to check, never as a finding about this business
3. quickWins: 3 specific quick wins for a business of this kind`;

      const response = await invokeLLM({ factsOnly: true,
        messages: [
          { role: "system", content: "You are a GEO/SEO specialist. Respond only with valid JSON." },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_schema", json_schema: PUBLIC_GEO_AUDIT_FORM },
      });

      const raw = String(response.choices[0]?.message?.content ?? "");
      const data = extractJsonObject(raw) as { reportContent?: unknown; topIssues?: unknown; quickWins?: unknown } | null;
      // Nothing is shown when the first look came back unreadable; the caller gets the error.
      if (!data || typeof data.reportContent !== "string" || !data.reportContent.trim()) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: raw.trim()
            ? `The audit was not written: the AI's answer was not a complete audit (${raw.trim().slice(0, 200)}).`
            : `The audit was not written: the AI returned no text (stop reason: ${response.choices[0]?.finish_reason ?? "none"}).`,
        });
      }

      // Not stored: the audit row's score is a required column (geoAuditReports.geoScore), and this first look has no
      // score to store. The row comes back when that column takes no score (a migration, the owner's to run).
      const lines = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      return { reportContent: data.reportContent, topIssues: lines(data.topIssues), quickWins: lines(data.quickWins) };
    }),
});

// ─── Receptionist router ──────────────────────────────────────────────────────
const receptionistRouter = router({
  getCallLogs: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getCallLogsByBusinessId(biz.id);
  }),

  // The number the owner should forward their business line TO (Model A). A
  // dedicated number wins if assigned; otherwise the shared platform Twilio number.
  getForwardingInfo: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    const dedicated = biz?.twilioNumber?.trim() || "";
    const shared = ENV.twilioPhoneNumber || "";
    return { forwardTo: dedicated || shared, isDedicated: !!dedicated };
  }),

  // Owner: wipe their call history (start fresh). Scoped to their own business.
  clearCallLogs: protectedProcedure.mutation(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
    const removed = await clearCallLogsByBusinessId(biz.id);
    await insertActivityLog({
      businessId: biz.id, actorType: "human", actorId: ctx.user.id,
      action: "call_logs_cleared", details: `Cleared ${removed} call log(s)`,
    }).catch((e) => backgroundWriteFailed("the activity log line (call_logs_cleared)", e));
    return { ok: true, removed };
  }),

  // Simulate a call for demo purposes
  simulateCall: protectedProcedure
    .input(
      z.object({
        callerName: z.string().optional(),
        callerPhone: z.string().optional(),
        callReason: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });

      // Exercise the REAL receptionist engine (same code path Twilio uses): build
      // this business's brief, take one caller turn, then summarize. No telephony
      // needed, this is the in-app test harness for the live phone agent.
      const callerLine = input.callReason?.trim() || "Hi, I had a question about your services.";
      const transcript: CallTurn[] = [
        { role: "agent", text: `Thank you for calling ${biz.name}. How can I help you today?` },
        { role: "caller", text: callerLine },
      ];

      const systemPrompt = await buildReceptionistSystemPrompt(biz, input.callerPhone);
      const { say: reply } = await nextReceptionistReply(systemPrompt, transcript);
      transcript.push({ role: "agent", text: reply });

      const { summary, outcome, headline } = await summarizeCall(biz, transcript, input.callerPhone);

      await insertCallLog({
        businessId: biz.id,
        callerName: input.callerName,
        callerPhone: input.callerPhone,
        duration: Math.floor(Math.random() * 180) + 30,
        summary,
        actionTaken: outcome,
      });

      await insertFeedItem({
        businessId: biz.id,
        feedType: "call_summary",
        agentType: "receptionist",
        // rule4-ok: words said in a sentence when it is not on file; no value is kept
        content: `📞 Call from ${input.callerName || "a caller"}: ${headline} (${outcome})`,
        metadata: { callerName: input.callerName, actionTaken: outcome },
      });

      await insertActivityLog({
        businessId: biz.id,
        actorType: "ai",
        actorId: ctx.user.id,
        action: "call_handled",
        // rule4-ok: words said in a sentence when it is not on file; no value is kept
        details: `AI Receptionist handled call from ${input.callerName || "a caller"}: ${outcome}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (call_handled)", e));

      return { summary, actionTaken: outcome, reply };
    }),
});

// ─── Web Assistant router ─────────────────────────────────────────────────────
const webAssistantRouter = router({
  getLeads: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getLeadsByBusinessId(biz.id);
  }),

  // The website visitors' chat is the ONE visitor chat (server/samChat.ts, POST /api/sam/:businessId/chat; G3.14a):
  // the embeddable widget (client/public/widget.js) talks to it. The single-call chat procedure here is deleted.
});

// ─── HITL / Account Manager router ───────────────────────────────────────────
const hitlRouter = router({
  getEscalated: adminProcedure.query(async () => getEscalatedTasks()),

  resolve: adminProcedure
    .input(
      z.object({
        taskId: z.number(),
        businessId: z.number(),
        note: z.string().min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
            await updateAiTaskStatus(input.taskId, "completed", ctx.user.id, input.note);
      await insertFeedItem({
        businessId: input.businessId,
        taskId: input.taskId,
        feedType: "am_resolution",
        agentType: "account_manager",
        content: `👤 Your dedicated account manager resolved an escalated issue: "${input.note}"`,
        metadata: { resolvedBy: ctx.user.id },
      });
      await insertActivityLog({
        businessId: input.businessId,
        actorType: "human",
        actorId: ctx.user.id,
        action: "task_resolved_by_admin",
        details: `Task #${input.taskId} resolved by account manager: ${input.note}`,
      }).catch((e) => backgroundWriteFailed("the activity log line (task_resolved_by_admin)", e));

      return { success: true };
    }),

  escalate: protectedProcedure
    .input(z.object({ taskId: z.number(), reason: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND" });
      await updateAiTaskStatus(input.taskId, "escalated");
      await insertFeedItem({
        businessId: biz.id,
        taskId: input.taskId,
        feedType: "task_update",
        agentType: "account_manager",
        content: `🔔 This task has been escalated to your dedicated human engineer. They will review and resolve it shortly.`,
      });
      // Notify owner (account manager) of new escalation
      notifyOwner({
        title: `Task Escalated: ${biz.name}`,
        content: `Task #${input.taskId} for ${biz.name} has been escalated.${input.reason ? `\nReason: ${input.reason}` : ""}`
      }).catch((e) => backgroundWriteFailed("the note to the staff", e)); // fire-and-forget
      return { success: true };
    }),

  getAllBusinesses: adminProcedure.query(async () => getAllBusinesses()),
});

// ─── App Router ───────────────────────────────────────────────────────────────
// ── A slow capability, run behind the chat ────────────────────────────────────

/** The job's stored name (kept as it was, so a row written before this change is still read by it). */
const CAPABILITY_JOB = "module_tool";

/**
 * The work of one slow capability, detached from the turn that asked for it: this business's capability by its name is
 * run (capabilities/registry.ts runCapability, its rules inside its own run), and the result arrives IN THE THREAD as if
 * the crew had just answered. The same work on the first run and on a run started again after a restart cut the first
 * (Improvement 87): the second says so in its first line, and every rule of the run applies again, against the sentence
 * it was said with.
 */
export async function capabilityJob(
  jobBiz: { id: number; name: string },
  o: { action: string; args: Record<string, unknown>; said: string; label: string; /** His message's feed row of the turn that asked (L37). */ answersFeedId?: number | null;
    /** Its own row (jobs.id): a send asked with the document is read back from it (0217). */ jobId?: number },
  again = false,
): Promise<JobOutcome> {
  let text: string;
  /** What the work itself returned, whole, before Claude writes his message from it: kept on the job (D13). */
  let workSaid = "";
  let bgCards: unknown[] = [];
  let bgPreviews: ArtifactPreview[] = [];
  let bgStated: string[] = [];
  /** The judgments the work's code made (judgmentLabels.ts): what its message may state (the owner's general rule, 10-31). */
  let bgLabels: import("./_core/judgmentLabels").JudgmentLabel[] = [];
  /** The send asked with the document (0217), once held or not: its result in the facts (sendSaid), and his line under the message (sendLine). */
  let sendSaid = "";
  let sendLine = "";
  try {
    // A turn scope around the detached work so a document handler's card
    // (addTurnCard) is collected here and rides the delivered message -
    // the survey and the LOI come back as a card with a Download button,
    // not a raw URL, exactly as the synchronous lanes do.
    // Its judgments collected as a tool call's are (chatRouter.ts): the work runs behind the conversation, outside any call's labels.
    const { withJudgmentLabels } = await import("./_core/judgmentLabels");
    const { result: out, payload } = await withTurnPayload(async () => {
      const cap = capabilityFor(moduleById(await moduleForBusiness(jobBiz.id)), o.action);
      if (!cap) return null;
      const ran = await withJudgmentLabels(async () => {
        const out = await runCapability(cap, { biz: jobBiz, said: o.said }, o.args);
        // THE SEND ASKED WITH IT (0217, FIX3 10-31: "fill it ... and send it to <their contact>"), read back from this job's row, typed: the email
        // carrying the document this work filed (the last one filed, by #id) is drafted and held for his yes. Nothing is sent.
        // With no row of its own (it could not be written), the send it asked was not kept: said, never quiet.
        // A SEND KEPT ON THIS JOB (2.7 G1: asked in the same message, or while it ran), held when its document is filed, by that document's #id.
        const holdAfter = moduleById(await moduleForBusiness(jobBiz.id))?.holdSendAfter;
        if (o.jobId && holdAfter) {
          const { sendAfterOf, keepSendOutcome } = await import("./jobs");
          const send = await sendAfterOf(jobBiz.id, o.jobId);
          if (send) {
            const { documentsMadeThisTurn } = await import("./_core/turnPayload");
            const documentId = documentsMadeThisTurn().at(-1);
            if (documentId == null) {
              await keepSendOutcome(jobBiz.id, o.jobId, { status: "no_document" });
              sendSaid = sendLine = "No document was made, so no email was drafted or held. Nothing was sent.";
              // The work asked instead (FIX4 C): the request, its send with it, is kept for the call that answers, in this conversation.
              keepAsked(jobBiz.id, o.action, o.args);
            } else {
              const held = await holdAfter({ biz: jobBiz, said: o.said, claudeCall: true }, send, documentId);
              await keepSendOutcome(jobBiz.id, o.jobId, held);
              sendSaid = held.said;
              sendLine = held.line;
            }
          }
        }
        return out;
      });
      bgLabels = ran.labels;
      return ran.result.text;
    });
    text = out ?? "That is not something I can run right now.";
    workSaid = text;
    // WHAT IT RETURNED IS THE FACT, WHOLE (the desk, 10-07, Flow 1 step 11): a drafted LOI whose text
    // offered "call the letter again with dealId 1 ..." was matched by a pattern for an id ask and told
    // to him as "stopped before doing anything". No wording is read here: Claude writes the message
    // from the tool's own words (jobMessage.ts), which say what was done and what was not.
    bgCards = payload.cards ?? [];
    bgPreviews = payload.previews ?? [];
    bgStated = payload.stated ?? [];
  } catch (e: unknown) {
    const reason = e instanceof Error ? e.message : "something went wrong";
    // Why it stopped, written by Claude from the facts (jobMessage.ts; the owner 10-05). When that
    // message cannot be written, its own error rides with the work's error into the job's failure.
    const { writeJobMessage } = await import("./jobMessage");
    // The error as it came, and nothing of ours beside it: a line of advice in the facts was told as done (10-05).
    let failText: string;
    try {
      failText = await writeJobMessage({ asked: o.label, done: false, facts: `The error: ${reason}` });
    } catch (we: unknown) {
      throw new Error(`${reason}. The message about it was not written: ${we instanceof Error ? we.message : String(we)}`);
    }
    await insertChatMessage({ businessId: jobBiz.id, role: "assistant", content: failText }).catch((e) => backgroundWriteFailed("the could-not-finish line in his conversation", e));
    await insertFeedItem({
      businessId: jobBiz.id, feedType: "assistant_message", agentType: "system",
      content: failText, metadata: { kind: "crew_answer", ...(o.answersFeedId ? { answersFeedId: o.answersFeedId } : {}) },
    } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
    // Rethrown so the job row records failed, the open-work strip must
    // never say "done" about work that died.
    throw e;
  }
  // parse-only: markdown marks
  const firstLine = text.split("\n")[0].replace(/\*\*/g, "").slice(0, 240);
  // What the work returned, said by Claude from the facts (jobMessage.ts; the owner 10-05). When it
  // cannot be written, the direct error goes to his feed as the job's line (jobs.ts), never the
  // tool's raw text, and nothing code-written enters his conversation (Bug 394).
  const { writeJobMessage } = await import("./jobMessage");
  try {
    // WHAT THE WORK COUNTED, AS DATA FOR CLAUDE (the owner's #61, 10-21): the lines it handed over (turnPayload.ts stated: a
    // draft's filled and blank fields, a packet's link) go to the writer with the facts, said once in its words; the card shows
    // the document. Nothing of ours is put before Claude's message.
    const counted = bgStated.length ? `\n\nWhat the work counted, to say once in your own words (the document itself is on the card under your message): ${bgStated.join(" ")}` : "";
    // The send he asked with it (0217): its result is a fact; the line saying where it stands is put under the message by code.
    // As data (2.7 G1, DECISIONS 1ar): where the email stands is a fact, and its line is put under the message by code; it was never sent.
    const sendFact = sendSaid ? `\n${JSON.stringify({ data: { emailAfterTheWork: sendSaid, sent: false, lineUnderTheMessage: "printed_by_code" }, next: [] })}` : "";
    const facts = `${again ? `${STARTED_AGAIN}\n\n` : ""}${text}${counted}${sendFact}`;
    text = await writeJobMessage({ asked: o.label, done: true, facts });
    // ITS JUDGMENTS ARE THE WORK'S LABELS (the owner's general rule, 10-31), checked as a chat answer is (chatRouter.ts judgmentGate):
    // a judgment no label gives is written again once from the facts; still there, the message is the labels' own lines.
    const { judgmentsNotLabeled, rewriteAsk } = await import("./judgmentCheck");
    const rejected = judgmentsNotLabeled(text, bgLabels);
    if (rejected.length) {
      console.log(`[jobs] ${o.action}: its message stated ${rejected.length} judgment(s) no label of the work gave; it is written again: ${rejected.map((r) => `${r.judgment}: ${r.words}`).join("; ").slice(0, 400)}`);
      text = await writeJobMessage({ asked: o.label, done: true, facts: `${facts}\n\n${rewriteAsk(rejected, bgLabels)}` });
      const still = judgmentsNotLabeled(text, bgLabels);
      if (still.length) {
        // ITEM 2.13: those sentences are left out alone and named; the message is never replaced.
        console.log(`[jobs] ${o.action}: its message still stated ${still.length} judgment(s) no label gave; those sentences are left out`);
        const { sentencesLeftOutLine, withoutSentences } = await import("./replyFacts");
        const left = withoutSentences(text, still.filter((r) => !r.leftOut).map((r) => r.words));
        // What was left out goes to the log, never his screen (R1 round 2 item 6, as chatRouter.ts does for a reply).
        if (left.n) console.log(`[jobs] ${o.action}: ${sentencesLeftOutLine(left.n)}`);
        text = left.text;
      }
    }
  } catch (we: unknown) {
    const notWritten = `"${o.label}" finished, but the message about it was not written: ${we instanceof Error ? we.message : String(we)}`;
    return { message: notWritten, result: { deliveredToChat: false, action: o.action, workSaid }, notify: true };
  }
  // WHERE THE EMAIL HE ASKED FOR STANDS, UNDER THE MESSAGE BY CODE (0217, the desk 10-31: the "ready" message says "held for your yes"):
  // made from the hold's typed outcome, never by the writer, as the files-kept line is under a turn's reply.
  if (sendLine) text = `${text}\n\n${sendLine}`;
  // ITS OWN TRACE, SO IT CAN BE RATED AS EVERY ANSWER IS (the screen pass, 10-13: the finished letter's message had
  // no thumbs under it). What ran and what it said, kept as a turn's are; a trace that cannot be written leaves the
  // message as it was, with no thumbs.
  const { recordTurn } = await import("./chatTrace");
  const jobTrace = await recordTurn({ businessId: jobBiz.id, caller: "owner", message: o.said, outcome: "tools", steps: [{ tool: o.action, args: o.args, text: workSaid, ...(bgLabels.length ? { labels: bgLabels } : {}) }], reason: "finished behind the conversation" });
  // The result arrives IN THE THREAD, as if the crew had just answered: Claude's words and the work's cards.
  await insertChatMessage({ businessId: jobBiz.id, role: "assistant", content: text, ...(bgCards.length || jobTrace || bgLabels.length ? { metadata: { ...(bgCards.length ? { cards: bgCards } : {}), ...(jobTrace ? { traceId: jobTrace } : {}), ...(bgLabels.length ? { labels: bgLabels } : {}) } } : {}) });
  await insertFeedItem({
    businessId: jobBiz.id, feedType: "assistant_message", agentType: "system",
    content: text, metadata: { kind: "crew_answer", ...(o.answersFeedId ? { answersFeedId: o.answersFeedId } : {}), ...(jobTrace ? { traceId: jobTrace } : {}), ...(bgCards.length ? { cards: bgCards } : {}), ...(bgPreviews.length ? { previews: bgPreviews } : {}) },
  } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
  // WHAT THE WORK SAID, KEPT ON THE JOB (D13, the owner's yes 10-21: a listing agreement fill ended "I wasn't able to complete" and
  // the job kept no reason): the work's own words whole, and the trace of its message.
  return { message: firstLine, result: { deliveredToChat: true, action: o.action, workSaid, ...(jobTrace ? { traceId: jobTrace } : {}) }, notify: true };
}

// Started again after a restart: the module and the business are read again (nothing of the
// request that asked for it is left), and it is delivered into the conversation it was asked in.
startAgainWith(CAPABILITY_JOB, async (businessId, a, job) => {
  const biz = await getBusinessById(businessId);
  const action = typeof a.action === "string" ? a.action : "";
  // Only a capability that says it may be started again, checked here too: a row written before it came off that list must
  // not run it (a letter run twice records a second round).
  const cap = biz && action ? capabilityFor(moduleById(await moduleForBusiness(businessId)), action) : null;
  const args = (a.args && typeof a.args === "object" ? a.args : {}) as Record<string, unknown>;
  if (!biz || !cap || !slowOf(cap, args)?.again) throw new Error("it could not be started again after the restart");
  // What the conversation holds in memory (the list on screen a survey is made from) is loaded
  // as the first run's turn loaded it: a new process has none of it (the read, 10-02: "make a
  // survey of these", started again, answered that nothing was on screen).
  await hydrateConversation(biz.id).catch((e) => optionalRead("what this conversation had on screen", e));
  return capabilityJob({ id: biz.id, name: biz.name }, { action, args, said: typeof a.said === "string" ? a.said : "", label: job.label, answersFeedId: typeof a.answersFeedId === "number" ? a.answersFeedId : null, jobId: job.id }, true);
});

/** His site's address and whether his home is public now (sitePublic.ts), for his screens: the Library's tile and Settings. */
async function siteFor(businessId: number): Promise<{ slug: string; siteAddress: string; siteOpen: boolean }> {
  const { siteSlugOf, siteHomeUrlOf, siteOpen } = await import("./sitePublic");
  return { slug: await siteSlugOf(businessId), siteAddress: await siteHomeUrlOf(businessId), siteOpen: await siteOpen(businessId) };
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      // Clear the JWT session cookie. Match its attributes so the browser drops it,
      // but do NOT pass maxAge, Express expires clearCookie automatically and
      // passing the option is deprecated (ignored in Express 5).
      ctx.res.clearCookie("app_session_id", {
        httpOnly: true,
        secure: ctx.req.protocol === "https",
        sameSite: "none",
        path: "/",
      });
      return { success: true } as const;
    }),

    /**
     * Delete the account, and everything under it.
     *
     * Apple requires an in-app path to this (guideline 5.1.1(v)) and it is right on the
     * merits: an account you can create in the app but only destroy by emailing support
     * is not really the owner's. Confirmation is the typed word "DELETE", a switch or a
     * second tap is too easy to hit while scrolling.
     *
     * Every businessId-scoped table is swept dynamically, so a table added next month is
     * covered without anyone remembering this endpoint exists. The user row goes last.
     */
    deleteAccount: protectedProcedure
      .input(z.object({ confirm: z.literal("DELETE") }))
      .mutation(async ({ ctx }) => {
        const biz = await getBusinessByUserId(ctx.user.id);
        // A person added to the account works in it but does not own it (New feature 83): closing
        // the account is the owner's alone (server/access.ts), and a refusal deletes nothing.
        const refused = await refusedFor(ctx.user.id, "account.close");
        if (refused) {
          console.log(`[auth] user ${ctx.user.id} asked to close business ${biz?.id} and may not; nothing deleted`);
          throw new TRPCError({ code: "FORBIDDEN", message: refused });
        }
        const sql = await getSql();
        if (!sql) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Try again in a moment." });
        if (biz) {
          // The people added to it lose their logins with it: a login left with no account would
          // land in onboarding and make a new one (New feature 83). Read before the sweep below
          // deletes their rows. Before migration 0018 there is no such table and nobody to remove.
          const added = await sql<Array<{ userId: number }>>`
            SELECT "userId" FROM "accountMembers" WHERE "businessId" = ${biz.id} AND "userId" <> ${ctx.user.id}`;
          if (added.length) {
            await outsideScope(async () => {
              const real = await getSql();
              if (real) await real`DELETE FROM users WHERE id IN ${real(added.map((a) => a.userId))}`;
            });
          }
          const tables = await sql<Array<{ table_name: string }>>`
            SELECT t.table_name FROM information_schema.tables t
            WHERE t.table_schema='public' AND t.table_type='BASE TABLE'
              AND EXISTS (SELECT 1 FROM information_schema.columns c
                          WHERE c.table_name=t.table_name AND c.column_name='businessId')`;
          for (const { table_name } of tables) {
            await sql`DELETE FROM ${sql(table_name)} WHERE "businessId" = ${biz.id}`;
          }
          await sql`DELETE FROM businesses WHERE id = ${biz.id}`;
        }
        // The login goes last, and outside the account's scope (Improvement 36): the wall finds
        // an account's login through its business row, which was just deleted, so inside the
        // scope this matched nothing and the login was left behind, able to sign in again.
        await outsideScope(async () => { const real = await getSql(); if (real) await real`DELETE FROM users WHERE id = ${ctx.user.id}`; });
        ctx.res.clearCookie("app_session_id", {
          httpOnly: true, secure: ctx.req.protocol === "https", sameSite: "none", path: "/",
        });
        console.log(`[auth] account ${ctx.user.id} (business ${biz?.id ?? "none"}) deleted at the owner's request`);
        return { deleted: true } as const;
      }),
  }),
  business: businessRouter,
  onboarding: onboardingRouter,
  retention: retentionRouter,
  asked: askedRouter,
  sent: sentRouter,
  microsites: micrositesRouter,
  drafts: draftsRouter,
  voice: voiceRouter,
  library: libraryRouter,
  mobile: mobileRouter,
  notes: notesRouter,
  knowledge: knowledgeRouter,
  customFields: customFieldsRouter,
  // Every vertical module's routers, mounted under their own keys. Adding a trade adds
  // its routers here without this file naming any of them.
  ...MODULE_ROUTERS,
  sending: sendingRouter,
  paidStrategy: paidStrategyRouter,
  coMarketing: coMarketingRouter,
  offers: offersRouter,
  loyalty: loyaltyRouter,
  reviewAssist: reviewAssistRouter,
  auto: autoRouter,
  design: designRouter,
  media: mediaRouter,
  appointments: appointmentsRouter,
  dashboard: dashboardRouter,
  tasks: tasksRouter,
  // Several people on one account, and the Team view (New feature 83).
  people: peopleRouter,
  reputation: reputationRouter,
  marketer: marketerRouter,
  geo: geoRouter,
  receptionist: receptionistRouter,
  webAssistant: webAssistantRouter,
  hitl: hitlRouter,
  reviewRequests: reviewRequestsRouter,
  segments: segmentsRouter,
  scheduler: schedulerRouter,
  connectors: connectorsRouter,
  superAdmin: superAdminRouter,
  staff: staffRouter,
  customerChats: customerChatsRouter,
  supportChat: supportChatRouter,
  support: supportRouter,
  taskQueue: taskQueueRouter,
  socialPosts: socialPostsRouter,
  activityLogs: activityLogsRouter,
});
export type AppRouter = typeof appRouter;
