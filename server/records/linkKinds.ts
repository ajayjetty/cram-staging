/**
 * THE LINK KINDS, DECLARED (1fz / 2.10 part B; IMPACT-2.10 section 3 B, checker PASS): every contract that only ties records to one of a
 * registered kind, under that kind (its door): its own ref fact to it (`from`), its area, and, for one that hangs from another link
 * contract, that contract (`through`: goal_step through goal). What it ties to is its contract's other ref facts, read from the registry.
 * `writtenBy`: the door's op that writes its rows, named only where certain. kindsFor attaches each kind's list as its door's `links`, and
 * the generated checks (gate/reliability/generate.ts) reach every one. One place: a link contract is declared here or nowhere.
 * Left out (IMPACT-2.10 B): design_block (2.12's page_section), customer_message and growth_read_news / _idea (their parent is no kind).
 */
import type { LinkKind } from "./types";

export const LINK_KINDS: Record<string, LinkKind[]> = {
  "ad_plan": [
    { contract: "ad_creative", from: "adStrategyId", area: "posts" },
  ],
  "campaign": [
    { contract: "campaign_recipient", from: "campaignId", area: "posts" },
  ],
  "client_search": [
    { contract: "client_search_feature_need", from: "searchId", area: "searches" },
    { contract: "client_search_need_class", from: "searchId", area: "searches" },
    { contract: "client_search_place_rule", from: "searchId", area: "searches" },
    { contract: "client_search_say", from: "searchId", area: "searches" },
    { contract: "client_search_say_feature", from: "sayId", area: "searches", through: "client_search_say" },
    { contract: "client_search_say_place_rule", from: "sayId", area: "searches", through: "client_search_say" },
  ],
  "contact": [
    { contract: "contact_tie", from: "customerId", area: "contacts" },
    { contract: "dealShowingAttendee", from: "contactId", area: "contacts" },
    { contract: "inspection", from: "customerId", area: "contacts" },
    { contract: "inspection_item", from: "inspectionId", area: "contacts", through: "inspection" },
    { contract: "owner_file", from: "contactId", area: "contacts" },
    { contract: "referral", from: "referrerCustomerId", area: "contacts" },
    { contract: "vehicle", from: "customerId", area: "contacts" },
    { contract: "vehicle_service", from: "vehicleId", area: "contacts", through: "vehicle" },
  ],
  "deal": [
    { contract: "dealShowing", from: "dealId", area: "deals", writtenBy: "showing" },
    { contract: "dealStageMove", from: "dealId", area: "deals", writtenBy: "set_stage" },
    { contract: "dealStatusSaid", from: "dealId", area: "deals" },
  ],
  "document": [
    { contract: "documentAcknowledgment", from: "deliverableId", area: "documents" },
    { contract: "documentCapitalWork", from: "deliverableId", area: "documents" },
    { contract: "documentCarryItem", from: "deliverableId", area: "documents" },
    { contract: "documentClientPage", from: "deliverableId", area: "documents" },
    { contract: "documentClientPageCheck", from: "pageRowId", area: "documents", through: "documentClientPageRow" },
    { contract: "documentClientPageRow", from: "deliverableId", area: "documents" },
    { contract: "documentDetail", from: "deliverableId", area: "documents" },
    { contract: "documentField", from: "deliverableId", area: "documents" },
    { contract: "documentFlyer", from: "deliverableId", area: "documents" },
    { contract: "documentFlyerHighlight", from: "deliverableId", area: "documents" },
    { contract: "documentLegalFlag", from: "deliverableId", area: "documents" },
    { contract: "documentLink", from: "deliverableId", area: "documents" },
    { contract: "documentMemorandum", from: "deliverableId", area: "documents" },
    { contract: "documentMemorandumTenant", from: "deliverableId", area: "documents" },
    { contract: "documentOmClaim", from: "deliverableId", area: "documents" },
    { contract: "documentOmReview", from: "deliverableId", area: "documents" },
    { contract: "documentPaper", from: "deliverableId", area: "documents" },
    { contract: "documentPhoto", from: "deliverableId", area: "documents" },
    { contract: "documentRequirement", from: "deliverableId", area: "documents" },
    { contract: "documentRequirementFeature", from: "deliverableId", area: "documents" },
    { contract: "documentRequirementPlaceRule", from: "deliverableId", area: "documents" },
    { contract: "documentStatement", from: "deliverableId", area: "documents" },
    { contract: "documentStatementLine", from: "deliverableId", area: "documents" },
    { contract: "documentStatementMaintenance", from: "deliverableId", area: "documents" },
    { contract: "documentStatementRepair", from: "deliverableId", area: "documents" },
    { contract: "documentStatementUnit", from: "deliverableId", area: "documents" },
    { contract: "documentSurvey", from: "deliverableId", area: "documents" },
    { contract: "documentSurveyRow", from: "deliverableId", area: "documents" },
    { contract: "documentSurveySpace", from: "surveyRowId", area: "documents", through: "documentSurveyRow" },
    { contract: "documentValuation", from: "deliverableId", area: "documents" },
    { contract: "documentValuationComp", from: "deliverableId", area: "documents" },
  ],
  "draft": [
    { contract: "draft_action", from: "draftId", area: "email" },
    { contract: "draft_binding", from: "draftId", area: "email" },
    { contract: "draft_flag", from: "draftId", area: "email" },
    { contract: "draft_link", from: "draftId", area: "email" },
    { contract: "draft_recipient", from: "draftId", area: "email" },
  ],
  "heldSend": [
    { contract: "held_send_recipient", from: "heldSendId", area: "email" },
  ],
  "market_listing": [
    { contract: "listingCell", from: "listingId", area: "listings" },
  ],
  "note": [
    { contract: "note_link", from: "noteId", area: "notes" },
  ],
  "page": [
    { contract: "enquiry", from: "micrositeId", area: "website" },
    { contract: "page_fact_table", from: "micrositeId", area: "website" },
    { contract: "page_fact_table_row", from: "factTableId", area: "website", through: "page_fact_table" },
    { contract: "page_growth_answer", from: "micrositeId", area: "website" },
    { contract: "page_growth_event", from: "micrositeId", area: "website" },
    { contract: "page_key_fact", from: "micrositeId", area: "website" },
  ],
  "partner": [
    { contract: "partner_message", from: "partnershipId", area: "partners" },
  ],
  "play": [
    { contract: "goal", from: "strategyItemId", area: "notes" },
    { contract: "goal_omitted_tactic", from: "missionId", area: "notes", through: "goal" },
    { contract: "goal_plan_month", from: "missionId", area: "notes", through: "goal" },
    { contract: "goal_step", from: "missionId", area: "notes", through: "goal" },
    { contract: "goal_step_brief_line", from: "moveId", area: "notes", through: "goal_step" },
    { contract: "opportunity", from: "strategyItemId", area: "notes" },
  ],
  "property": [
    { contract: "property_owner", from: "propertyId", area: "property" },
  ],
  "repair": [
    { contract: "repairFile", from: "repairId", area: "property" },
    { contract: "repairVendorEvent", from: "repairId", area: "property" },
  ],
  "search_ranking": [
    { contract: "search_ranking_row", from: "rankingId", area: "searches" },
  ],
  "task": [
    { contract: "broker_check_listing", from: "taskId", area: "tasks" },
    { contract: "outreach_person", from: "taskId", area: "tasks" },
    { contract: "press_outlet", from: "taskId", area: "tasks" },
    { contract: "sandbox_file", from: "taskId", area: "tasks" },
    { contract: "task_document", from: "taskId", area: "tasks" },
  ],
  "team_member": [
    { contract: "work_handoff", from: "memberId", area: "contacts" },
  ],
  "template": [
    { contract: "templateBlank", from: "templateId", area: "letters" },
    { contract: "templateProposedBlank", from: "templateId", area: "letters" },
  ],
  "tenancy": [
    { contract: "leaseRead", from: "tenancyId", area: "property" },
    { contract: "leaseReadTerm", from: "leaseReadId", area: "property", through: "leaseRead" },
  ],
  "termsRound": [
    { contract: "termsRoundChange", from: "roundId", area: "deals" },
  ],
  "upload": [
    { contract: "upload_reading", from: "uploadId", area: "listings" },
  ],
};
