/**
 * GOAL 2 · MANAGE CUSTOMERS, tactics 100-142, transcribed 1:1 from
 * "Next Phase - Planning Phase/PLAYBOOK-CATALOG.md". The vertical-workflows entries
 * carry `verticals` derived from the doc's per-industry section headers; the
 * integrations-spine pair (131-132) is deliberately unmarked, it serves all verticals.
 */

import type { Tactic } from "./types";

export const MANAGE_TACTICS: Tactic[] = [
  // ── 10. Retain & win back (Maya + Rio) ──
  { key: "lapsed-customer-radar", subgoal: "retain-winback", n: 100, title: "Lapsed-customer radar with owner-set window", agent: "sales", execution: "action", exists: "query_records" },
  { key: "win-back-campaigns", subgoal: "retain-winback", n: 101, title: "Win-back campaigns with incentive, approval-gated", agent: "marketer", execution: "action", exists: "create_campaign" },
  { key: "post-visit-thank-you", subgoal: "retain-winback", n: 102, title: "Post-visit thank-you + next-step touch", agent: "marketer", execution: "action", exists: "create_campaign" },
  { key: "re-engagement-sequence", subgoal: "retain-winback", n: 103, title: "Re-engagement sequence for cooling customers", agent: "marketer", execution: "recurring", exists: "enrol_sequence", cadence: "weekly" },
  { key: "declined-work-followup", subgoal: "retain-winback", n: 104, title: "Declined-work follow-up", detail: "declined jobs win-back", agent: "marketer", execution: "action", verticals: ["auto"] },
  { key: "at-risk-detection", subgoal: "retain-winback", n: 105, title: "At-risk detection", detail: "attendance/visit drop-off alerts", agent: "sales", execution: "action", exists: "query_records" },
  { key: "seasonal-recall", subgoal: "retain-winback", n: 106, title: "Seasonal recall", detail: "due-for-service reminders", agent: "marketer", execution: "recurring", verticals: ["auto", "dental", "home-services"] },

  // ── 11. Loyalty & referrals (Maya) ──
  { key: "rewards-program-setup", subgoal: "loyalty", n: 107, title: "Punch-card/rewards program setup", agent: "co_marketing", execution: "action", exists: "create_loyalty_program" },
  { key: "referral-program", subgoal: "loyalty", n: 108, title: "Referral program", detail: "give/get offer, tracked", agent: "co_marketing", execution: "action", exists: "create_referral_program" },
  { key: "vip-tier", subgoal: "loyalty", n: 109, title: "VIP tier", detail: "early access, member-only offers", agent: "marketer", execution: "action" },
  { key: "milestone-rewards", subgoal: "loyalty", n: 110, title: "Milestone rewards", detail: "10th visit, first anniversary", agent: "marketer", execution: "action" },
  { key: "loyalty-status-emails", subgoal: "loyalty", n: 111, title: "Loyalty status emails", detail: "points, streaks, what's next", agent: "marketer", execution: "recurring" },

  // ── 12. Vertical workflows, where Manage goes DEEP (per industry) ──
  // Auto & auto repair (flagship, Auto OS)
  { key: "auto-service-recalls", subgoal: "vertical-workflows", n: 112, title: "Mileage/factory-schedule service recalls", detail: "\"your Camry is due\" (vehicle CRM + VIN decode)", agent: "marketer", execution: "action", verticals: ["auto"], notAvailable: "another_trade", savedAs: "auto_service_recalls" },
  { key: "auto-declined-job-winback", subgoal: "vertical-workflows", n: 113, title: "Declined-job win-back", detail: "the brake pads they said no to, revisited at the right time", agent: "marketer", execution: "action", verticals: ["auto"], notAvailable: "another_trade", savedAs: "auto_declined_winback" },
  { key: "auto-vehicle-inspection", subgoal: "vertical-workflows", n: 114, title: "AI Digital Vehicle Inspection", detail: "photo/video findings, approved line by line", agent: "receptionist", execution: "action", verticals: ["auto"] },
  { key: "auto-post-service-touch", subgoal: "vertical-workflows", n: 115, title: "Post-service review + referral touch, timed to the pickup", agent: "reputation", execution: "action", verticals: ["auto"] },
  // Dental / medical
  { key: "dental-recall-engine", subgoal: "vertical-workflows", n: 116, title: "Recall engine", detail: "overdue cleanings/checkups by cadence, HIPAA-aware tone", agent: "receptionist", execution: "action", exists: "recall_engine", verticals: ["dental", "medical"] },
  { key: "dental-no-show-killer", subgoal: "vertical-workflows", n: 117, title: "No-show killer", detail: "reminder ladder (text first), easy reschedule paths", agent: "receptionist", execution: "action", exists: "no_show_ladder", verticals: ["dental", "medical"] },
  { key: "dental-benefits-campaigns", subgoal: "vertical-workflows", n: 118, title: "Insurance-year-end \"use your benefits\" campaigns", agent: "marketer", execution: "action", verticals: ["dental", "medical"] },
  // Hospitality / hotels
  { key: "hotel-book-direct", subgoal: "vertical-workflows", n: 119, title: "Book-direct machine", detail: "campaigns + rate-parity messaging against the OTAs", agent: "marketer", execution: "action", verticals: ["hospitality"] },
  { key: "hotel-pre-arrival-upsells", subgoal: "vertical-workflows", n: 120, title: "Pre-arrival upsells", detail: "room upgrades, late checkout, packages", agent: "marketer", execution: "action", verticals: ["hospitality"] },
  { key: "hotel-post-stay-winback", subgoal: "vertical-workflows", n: 121, title: "Post-stay review at checkout + win-back for past guests", agent: "reputation", execution: "action", verticals: ["hospitality"] },
  // Gyms / fitness
  { key: "gym-at-risk-alerts", subgoal: "vertical-workflows", n: 122, title: "Streak + attendance tracking", detail: "at-risk drop-off alerts with a save offer", agent: "marketer", execution: "action", verticals: ["gym"] },
  { key: "gym-conversion-ladder", subgoal: "vertical-workflows", n: 123, title: "Free-class-to-member conversion ladder", detail: "lapsed-member free session", agent: "marketer", execution: "action", verticals: ["gym"] },
  // Restaurants / breweries / venues
  { key: "restaurant-slow-night-engine", subgoal: "vertical-workflows", n: 124, title: "Slow-night engine", detail: "events, trivia, live music promos tied to the calendar", agent: "marketer", execution: "action", notAvailable: "another_trade", savedAs: "slow_night_engine", verticals: ["restaurant", "venue", "music", "fitness", "coworking"] },
  { key: "restaurant-regulars-program", subgoal: "vertical-workflows", n: 125, title: "Mug club / regulars program", detail: "event-goer re-invite loops", agent: "marketer", execution: "action", notAvailable: "another_trade", savedAs: "regulars_reinvite", verticals: ["restaurant", "venue", "music", "fitness"] },
  // Home services (HVAC / plumbing / electrical)
  { key: "home-services-maintenance-plans", subgoal: "vertical-workflows", n: 126, title: "Maintenance-plan conversion", detail: "one-time job → recurring plan", agent: "marketer", execution: "action", verticals: ["home-services"] },
  { key: "home-services-seasonal-tuneups", subgoal: "vertical-workflows", n: 127, title: "Seasonal tune-up campaigns timed to weather/calendar", agent: "marketer", execution: "action", verticals: ["home-services"] },
  // Law firms
  { key: "legal-matter-close-sequence", subgoal: "vertical-workflows", n: 128, title: "Matter-close review + referral sequence", detail: "stay-top-of-mind quarterly touches", agent: "reputation", execution: "action", verticals: ["legal"] },
  // Real estate
  { key: "realestate-post-close-nurture", subgoal: "vertical-workflows", n: 129, title: "Post-close nurture", detail: "anniversaries, market updates, referral asks", agent: "marketer", execution: "action", verticals: ["realestate"] },
  // Coworking / venues
  { key: "coworking-renewal-radar", subgoal: "vertical-workflows", n: 130, title: "Member renewal radar + day-pass-to-member ladder", agent: "marketer", execution: "action", exists: "query_records", verticals: ["coworking", "venue", "music", "fitness"] },
  // Integrations spine (all verticals), no `verticals` on purpose: never vertical-gated.
  { key: "calendar-integration", subgoal: "vertical-workflows", n: 131, title: "Calendar/appointment-system integration", detail: "read their book, write reminders into it", agent: "system", execution: "action" },
  { key: "text-first-reminders", subgoal: "vertical-workflows", n: 132, title: "Text-first reminder rails for every appointment-shaped vertical", agent: "receptionist", execution: "action", exists: "enable_booking_funnel" },

  // ── 13. Insights & research (Jett · system/analyst) ──
  { key: "local-market-analysis", subgoal: "insights", n: 133, title: "Local market analysis", detail: "who ranks where, density, demographics", agent: "system", execution: "action", exists: "run_competitor_analysis" },
  { key: "competitor-watch", subgoal: "insights", n: 134, title: "Competitor watch", detail: "pricing, offers, review momentum", agent: "system", execution: "action", exists: "run_competitor_analysis" },
  { key: "research-on-demand", subgoal: "insights", n: 135, title: "\"Help me research X\" on demand", agent: "system", execution: "action", exists: "web_research" },
  { key: "plain-language-analytics", subgoal: "insights", n: 136, title: "Plain-language analytics", detail: "\"how many lapsed customers\", \"best campaign\"", agent: "analyst", execution: "action", exists: "query_records" },
  { key: "weekly-numbers-briefing", subgoal: "insights", n: 137, title: "Weekly numbers in the briefing", detail: "acquired, retained, ranking moves", agent: "system", execution: "recurring", exists: "query_records", cadence: "weekly" },
  { key: "file-analysis", subgoal: "insights", n: 138, title: "Spreadsheet/file analysis", detail: "upload the excel, the Analyst reads it (the Sintra-parity item; parked for the Analyst upgrade, listed so it is not forgotten)", agent: "system", execution: "action" },
  { key: "six-month-plan-review", subgoal: "insights", n: 139, title: "Six-month plan review", detail: "expected vs actual per executed playbook", agent: "system", execution: "action" },

  // ── 14. Operations support (Ana) ──
  { key: "appointment-book-hygiene", subgoal: "operations", n: 140, title: "Appointment book hygiene", detail: "confirmations, waitlists, gap-fill", agent: "receptionist", execution: "action" },
  { key: "customer-record-upkeep", subgoal: "operations", n: 141, title: "Customer record upkeep", detail: "tags, segments, visit history", agent: "sales", execution: "action", exists: "refresh_customer_segments" },
  { key: "task-queue-escalation", subgoal: "operations", n: 142, title: "Task queue + human escalation for anything the crew cannot finish", agent: "system", execution: "action", exists: "change_record", op: { kind: "task", op: "add" } },
];
