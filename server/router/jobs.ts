/**
 * THE TOOLS, ONE FLAT LIST (the owner, DECISIONS 1fv, 1fx; replaces the area-then-job router of batch A, 2.2).
 *
 * Each round offers one list: the core jobs (CORE_TOOLS, the owner's 33), each its existing tool. The list is byte for byte the same
 * every round of a turn, so it caches. Parallel calls are taken.
 *
 * The areas are the owner's (1ag). Each tool's area is declared here, once, by its name. A tool a business has that no area names is not
 * reachable (the build check, check-registry-1103 part B, fails on one).
 */

/** The areas, in the owner's order (1ag), each with his words for it. */
export const AREAS = [
  { key: "contacts", said: "contacts" },
  { key: "searches", said: "searches and matching" },
  { key: "listings", said: "listings and uploads" },
  { key: "deals", said: "deals and terms" },
  { key: "letters", said: "letters and forms" },
  { key: "email", said: "email" },
  { key: "tasks", said: "tasks and bookings" },
  { key: "documents", said: "surveys and documents" },
  { key: "notes", said: "notes, files and his answers" },
  { key: "website", said: "website" },
  { key: "posts", said: "posts and marketing" },
  { key: "reviews", said: "reviews" },
  { key: "property", said: "property management" },
  { key: "partners", said: "partners and loyalty" },
  { key: "growth", said: "growth and numbers" },
] as const;
export type AreaKey = (typeof AREAS)[number]["key"];

/** The two record jobs every area has: a change to a record of a kind, and a read of a kind's records (their existing tools). */
export const RECORD_JOBS = { change_a_record: "change_record", read_records: "query_records" } as const;
/** The job that finds a record he named, by its name (today's resolve_entity; 1h as revised by 1be). */
export const FIND_A_RECORD = { job: "find_a_record", tool: "resolve_entity" } as const;

/** EACH TOOL'S AREA, DECLARED ONCE (1ag): its job is the tool itself, by its own name. */
export const TOOL_AREA: Record<string, AreaKey> = Object.fromEntries(Object.entries({
  contacts: ["new_client", "client_handoff", "catch_up", "text_customer"],
  searches: ["save_search", "match", "compare", "plan_tour"],
  listings: ["save_listing", "make_market_snapshot", "listing_report", "check_listings", "broker_check_status", "ask_listing_owner", "read_om", "compare_buildings", "open_files", "read_file", "search_files"],
  deals: ["open_deal", "save_round", "holding_up", "compare_offers", "calculate"],
  letters: ["fill_letter", "link_form_blanks", "open_letter", "fill_document", "read_redline"],
  email: ["email_letter", "email_document", "act", "approve_send", "draft", "email_person"],
  tasks: ["add_task", "book_appointment", "schedule_action", "missed_inquiry_digest", "enable_booking_funnel", "no_show_ladder", "recall_engine"],
  documents: ["survey_for_search", "edit_survey", "find_document"],
  notes: ["remember", "recall", "knowledge", "answer_changes", "hand_to_operator", "what_you_can_do", "query_sql", FIND_A_RECORD.tool],
  website: ["build_website", "edit_website", "add_website_photos", "create_live_page", "edit_content", "undo_edit", "replace_everywhere", "publish_content", "unpublish_content", "publish_to_site", "site_changes", "site_growth", "draft_blog_post", "publish_blog_post", "build_faq_hub", "build_qa_pages", "refresh_stale_pages", "run_website_audit", "run_geo_analysis", "run_competitor_analysis", "keyword_research", "rewrite_on_page", "generate_schema_markup", "check_crawler_readiness", "keyword_plan"],
  posts: ["post_social", "hold_social", "generate_post_image", "make_flyer", "create_design", "change_design_picture", "edit_photo", "create_campaign", "send_campaign", "resend_to_non_openers", "create_sequence", "enrol_sequence", "event_promotion_pack", "event_send", "create_ad_plan", "draft_press_release", "send_press_release", "outreach", "send_outreach", "reach_by_role", "create_social_post"],
  reviews: ["draft_review_response", "reply_to_reviews", "approve_review_response", "review_velocity_check", "build_review_wall", "harvest_testimonial", "connect_google_business", "gbp_post", "gbp_seed_qa", "directories", "list_on_directories"],
  property: ["remind_late_rent", "renewal_offer", "draft_rent_link", "text_tenant", "lease_terms", "import_appfolio", "tenant_notice", "dispatch_repair", "vendor_link", "repair_tenant_text", "draft_prospect_message"],
  partners: ["find_partners", "track_partners", "draft_partner_outreach", "send_partner_pitch", "record_partner_deal", "share_partner_offer", "create_loyalty_program", "create_referral_program"],
  growth: ["speed_to_lead", "refresh_customer_segments", "enquiry_path", "web_research"],
} as Record<AreaKey, string[]>).flatMap(([area, tools]) => tools.map((t) => [t, area as AreaKey])));

/**
 * EACH RECORD KIND'S AREA, DECLARED ONCE (IMPACT-2.2 1.1): change_a_record and read_records in an area take only its kinds. A kind a
 * business has that no area names is not reachable (the build check, check-router-1103, fails on one).
 */
export const KIND_AREA: Record<string, AreaKey> = Object.fromEntries(Object.entries({
  contacts: ["contact", "call", "texting_line", "clientTalk", "clientTalkEntry", "clientTalkTerm", "team_member", "followUp", "lead", "leadStep", "leadNote", "leadTerm"],
  searches: ["client_search", "search_ranking", "comp"],
  listings: ["market_listing", "listing_snapshot", "listing_check", "upload", "owner_page"],
  deals: ["deal", "deal_party", "termsRound", "ourCommission", "closing", "closingStep", "closingStepFile", "exchange", "exchangeItem", "carry", "carryItem"],
  letters: ["template", "signatures", "signatureBlock", "signatureWord"],
  email: ["heldSend", "draft"],
  tasks: ["task", "appointment", "intake", "intakeItem", "repeatJob", "event"],
  documents: ["document"],
  notes: ["note", "media", "vocabulary_word", "business", "feature_request", "play"],
  website: ["page", "live_page", "website"],
  posts: ["campaign", "social_post", "sequence", "sequence_step", "sequence_enrolment", "ad_plan", "offer"],
  reviews: ["review", "reviewReply", "reviewRequest"],
  property: ["property", "tenancy", "tenancyCharge", "tenancyPromise", "tenancyPayment", "tenancyMessage", "tenancyRenewal", "nnnEntry", "rentPayLink", "repair", "repairLimit", "moveIn", "moveInItem", "moveInDeduction", "leasing", "leasingProspect", "leasingProspectNote", "leasingShowing"],
  partners: ["partner", "loyalty_card", "joint_offer"],
  growth: ["segment"],
} as Record<AreaKey, string[]>).flatMap(([area, kinds]) => kinds.map((k) => [k, area as AreaKey])));

/** The kinds of one area, of this business's kinds. Pure. */
export function kindsOf(area: AreaKey, kinds: readonly string[]): string[] {
  return kinds.filter((k) => KIND_AREA[k] === area);
}

/** The tools a job sends beside its own: code_execution with work on files and calculate (1t). */
export const WITH_CODE = new Set(["open_files", "calculate"]);

/** THE CORE BROKER JOBS, IN THE ORDER OFFERED (the owner's list, DECISIONS 1fw item 1, 1fx): every round of every turn offers these. */
export const CORE_TOOLS = [
  "query_records", "change_record", "resolve_entity", "remember", "recall", "answer_changes", "hand_to_operator",
  "new_client", "client_handoff", "catch_up",
  "match", "compare", "save_search", "plan_tour",
  "read_file", "open_files", "save_listing", "check_listings", "read_om",
  "open_deal", "save_round", "holding_up", "calculate",
  "fill_letter", "fill_document", "open_letter",
  "email_letter", "draft", "act",
  "add_task", "book_appointment",
  "survey_for_search", "find_document",
] as const;

/** THE ROUND'S TOOL NAMES, IN ORDER (1fv, 1fx): the core this business has, the same names every round of a turn. Pure. */
export function flatToolNames(available: ReadonlySet<string>): string[] {
  return CORE_TOOLS.filter((t) => available.has(t));
}
