/**
 * GOAL 1 · GROW CUSTOMERS, tactics 1-99, transcribed 1:1 from
 * "Next Phase - Planning Phase/PLAYBOOK-CATALOG.md". Wording is the doc's, not ours;
 * drift.test.ts holds the two together. [A]→action, [O]→owner, [R]→recurring, with
 * exactly two overrides to "ops" (16, 17, flagged inline, per the cost model).
 */

import type { Tactic } from "./types";

export const GROW_TACTICS: Tactic[] = [
  // ── 1. Improve SEO (Theo · geo_seo) ── The website is part of the deal
  { key: "build-website", subgoal: "improve-seo", n: 1, title: "Build the business a website when they have none", detail: "every account gets one", agent: "microsites", execution: "action", exists: "draft" },
  { key: "publish-by-chat", subgoal: "improve-seo", n: 2, title: "Publish-by-chat", detail: "the owner says \"publish this offer on my site\" and it is live, approval-gated (THE hook)", agent: "web_assistant", execution: "action", exists: "publish_to_site" },
  { key: "living-page", subgoal: "improve-seo", n: 3, title: "The living page", detail: "an Cram-hosted page embedded into an existing website, so even businesses with a site get content they can change by talking", agent: "microsites", execution: "action", exists: "create_live_page" },
  { key: "offer-deal-pages", subgoal: "improve-seo", n: 4, title: "Offer and deal pages spun up on demand, retired when the deal ends", agent: "microsites", execution: "action", exists: "draft" },
  { key: "site-updates-by-voice", subgoal: "improve-seo", n: 5, title: "Menu / price / hours updates by voice, reflected on your hosted pages same-day", agent: "web_assistant", execution: "action", exists: "change_record", op: { kind: "business", op: "update" } },
  // Foundation
  { key: "website-audit", subgoal: "improve-seo", n: 6, title: "Website audit", detail: "speed, mobile, indexability, broken links", agent: "geo_seo", execution: "action", exists: "run_website_audit" },
  { key: "keyword-research", subgoal: "improve-seo", n: 7, title: "Keyword research", detail: "services x neighborhoods map", agent: "geo_seo", execution: "action", exists: "keyword_research" },
  { key: "competitor-analysis", subgoal: "improve-seo", n: 8, title: "Competitor analysis", detail: "who ranks, for what, why", agent: "geo_seo", execution: "action", exists: "run_competitor_analysis" },
  { key: "on-page-fixes", subgoal: "improve-seo", n: 9, title: "On-page fixes", detail: "titles, metas, headings per service page", agent: "geo_seo", execution: "action", exists: "rewrite_on_page" },
  { key: "service-pages", subgoal: "improve-seo", n: 10, title: "Service page per offering", detail: "one page, one intent", agent: "geo_seo", execution: "action", exists: "draft" },
  { key: "location-landing-pages", subgoal: "improve-seo", n: 11, title: "Location/neighborhood landing pages", detail: "microsites", agent: "microsites", execution: "action", exists: "draft" },
  { key: "schema-markup", subgoal: "improve-seo", n: 12, title: "Schema markup", detail: "LocalBusiness, service, FAQ, reviews (generated from profile, never invented)", agent: "geo_seo", execution: "action", exists: "generate_schema_markup" },
  { key: "claim-gbp", subgoal: "improve-seo", n: 13, title: "Claim + complete Google Business Profile", detail: "hours, photos, services, description", agent: "geo_seo", execution: "owner" },
  { key: "gbp-posts-weekly", subgoal: "improve-seo", n: 14, title: "GBP posts", detail: "weekly offers/updates", agent: "reputation", execution: "recurring", exists: "gbp_post", cadence: "weekly" },
  { key: "gbp-qa-seeding", subgoal: "improve-seo", n: 15, title: "GBP Q&A seeding", detail: "answer the questions customers actually ask", agent: "geo_seo", execution: "action", exists: "gbp_seed_qa" },
  // ⚠️ OPS OVERRIDE (doc says [O]): NAP consistency is portal work the HITL ops team
  // batches, humans beat browser agents on cost and reliability today. One of exactly two.
  { key: "nap-consistency", subgoal: "improve-seo", n: 16, title: "Fix NAP consistency (name/address/phone) everywhere", agent: "geo_seo", execution: "ops" },
  // ⚠️ OPS OVERRIDE (doc says [A]): directory citations are batched by the HITL ops team,
  // per the cost model. The second of exactly two.
  { key: "citations-top-directories", subgoal: "improve-seo", n: 17, title: "Citations", detail: "top 20 directories for the vertical (Yelp, BBB, industry-specific)", agent: "geo_seo", execution: "ops" },
  // Content engine
  { key: "weekly-blog", subgoal: "improve-seo", n: 18, title: "Blog", detail: "one post per week answering a real customer question", agent: "geo_seo", execution: "recurring", exists: "publish_blog_post", cadence: "weekly" },
  { key: "faq-hub", subgoal: "improve-seo", n: 19, title: "FAQ hub from calls + reviews", detail: "questions we actually hear", agent: "geo_seo", execution: "action", exists: "build_faq_hub" },
  { key: "case-study-pages", subgoal: "improve-seo", n: 20, title: "Before/after and case-study pages", detail: "Content Library remix", agent: "geo_seo", execution: "action", exists: "draft" },
  { key: "seasonal-content-calendar", subgoal: "improve-seo", n: 21, title: "Seasonal content calendar", detail: "tax season, summer slump, holidays per vertical", agent: "geo_seo", execution: "action" },
  { key: "refresh-old-pages", subgoal: "improve-seo", n: 22, title: "Refresh old pages", detail: "update dates, prices, photos quarterly", agent: "geo_seo", execution: "recurring", exists: "refresh_stale_pages", cadence: "quarterly" },
  // Authority
  { key: "backlink-outreach", subgoal: "improve-seo", n: 23, title: "Backlink outreach", detail: "local news, chambers, suppliers, partner sites", agent: "geo_seo", execution: "owner" },
  { key: "press-release", subgoal: "improve-seo", n: 24, title: "Press release for openings/events/milestones + local distribution list", agent: "geo_seo", execution: "action" },
  { key: "guest-posts", subgoal: "improve-seo", n: 25, title: "Guest posts on local/vertical blogs", detail: "drafted, owner approves", agent: "geo_seo", execution: "action" },
  { key: "sponsorship-links", subgoal: "improve-seo", n: 26, title: "Sponsorships that carry links", detail: "teams, events, charities", agent: "geo_seo", execution: "owner" },
  { key: "partner-cross-links", subgoal: "improve-seo", n: 27, title: "Co-marketing cross-links with partner businesses", detail: "ties to subgoal 7", agent: "co_marketing", execution: "action" },
  { key: "association-listings", subgoal: "improve-seo", n: 28, title: "Industry association listings and profiles", agent: "geo_seo", execution: "owner" },
  // Media
  { key: "youtube-explainers", subgoal: "improve-seo", n: 29, title: "YouTube", detail: "service explainers and tour videos (scripts + shot lists; owner films, we edit direction)", agent: "social", execution: "action" },
  { key: "image-seo", subgoal: "improve-seo", n: 30, title: "Image SEO", detail: "filenames, alt text, geotagged photos", agent: "geo_seo", execution: "action" },
  { key: "review-velocity-signal", subgoal: "improve-seo", n: 31, title: "Review velocity as ranking signal", detail: "ties to subgoal 8", agent: "reputation", execution: "recurring", exists: "review_velocity_check", cadence: "weekly" },
  // Tracking
  { key: "rank-tracking", subgoal: "improve-seo", n: 32, title: "Rank tracking", detail: "target keywords, weekly snapshot into the briefing", agent: "geo_seo", execution: "action" },
  { key: "search-console-wiring", subgoal: "improve-seo", n: 33, title: "Search Console wiring + monthly crawl-health check", agent: "geo_seo", execution: "action" },

  // ── 2. Win AI search / GEO (Theo · geo_seo) ──
  { key: "ai-visibility-scan", subgoal: "win-ai-search", n: 34, title: "AI visibility scan", detail: "ChatGPT, Perplexity, Google AI", agent: "geo_seo", execution: "action", exists: "run_geo_analysis" },
  { key: "entity-cleanup", subgoal: "win-ai-search", n: 35, title: "Entity cleanup", detail: "consistent naming so engines know who you are", agent: "geo_seo", execution: "action" },
  { key: "best-x-listicles", subgoal: "win-ai-search", n: 36, title: "\"Best X in Y\" listicle presence", detail: "get onto the lists engines cite", agent: "geo_seo", execution: "action" },
  { key: "geo-forum-presence", subgoal: "win-ai-search", n: 37, title: "Reddit/forum presence where engines pull answers", detail: "see subgoal 4", agent: "geo_seo", execution: "action" },
  { key: "qa-shaped-content", subgoal: "win-ai-search", n: 38, title: "Q&A-shaped content", detail: "pages that answer the exact question asked to the engine", agent: "geo_seo", execution: "action", exists: "build_qa_pages" },
  { key: "wikipedia-adjacent-citations", subgoal: "win-ai-search", n: 39, title: "Wikipedia-adjacent citations where legitimate", detail: "chamber, news, data sources", agent: "geo_seo", execution: "action" },
  { key: "geo-monthly-rescan", subgoal: "win-ai-search", n: 40, title: "Re-scan monthly", detail: "briefing reports found/not-found per engine", agent: "geo_seo", execution: "recurring", exists: "run_geo_analysis", cadence: "monthly" },
  { key: "llms-txt", subgoal: "win-ai-search", n: 41, title: "llms.txt + clean structured data so crawlers parse the site", agent: "geo_seo", execution: "action", exists: "check_crawler_readiness" },

  // ── 3. Content & social presence (Maya · social) ──
  { key: "weekly-social-calendar", subgoal: "content-social", n: 42, title: "Weekly social calendar", detail: "3-5 posts across FB/IG from the Content Library", agent: "social", execution: "recurring", exists: "draft", cadence: "weekly" },
  { key: "content-library-ingestion", subgoal: "content-social", n: 43, title: "Content Library ingestion", detail: "owner's photos/footage remixed, never stock-average", agent: "social", execution: "action" },
  { key: "customer-spotlights", subgoal: "content-social", n: 44, title: "Member/customer spotlight post", detail: "permission-gated; one spotlight per run", agent: "social", execution: "action", exists: "draft" },
  { key: "behind-the-scenes", subgoal: "content-social", n: 45, title: "Behind-the-scenes and team content", detail: "trust content", agent: "social", execution: "action", exists: "draft" },
  { key: "event-promotion-packs", subgoal: "content-social", n: 46, title: "Event promotion packs", detail: "announce, countdown, recap", agent: "marketer", execution: "action", exists: "event_promotion_pack" },
  { key: "short-form-video-scripts", subgoal: "content-social", n: 47, title: "Short-form video scripts (Reels/TikTok/Shorts) with shot lists", agent: "social", execution: "action", exists: "draft" },
  { key: "platform-native-formats", subgoal: "content-social", n: 48, title: "Platform-native formatting", detail: "stories, carousels, polls", agent: "social", execution: "action" },
  { key: "comment-dm-drafts", subgoal: "content-social", n: 49, title: "Comment/DM response drafts in the owner's voice", agent: "social", execution: "recurring" },
  { key: "hashtag-local-tags", subgoal: "content-social", n: 50, title: "Hashtag + local tag strategy per platform", agent: "social", execution: "action" },
  { key: "social-booking-buttons", subgoal: "content-social", n: 51, title: "Instagram/Facebook shop or booking buttons wired", agent: "social", execution: "owner" },

  // ── 4. Community visibility, Reddit, forums, groups (Theo + Maya) ──
  { key: "subreddit-map", subgoal: "community", n: 52, title: "Subreddit map", detail: "local subs + vertical subs where customers actually ask", agent: "geo_seo", execution: "action" },
  { key: "helpful-answer-cadence", subgoal: "community", n: 53, title: "Helpful-answer cadence", detail: "owner answers 2-3 relevant threads/week (we find threads, draft answers, owner posts as themselves; never astroturf)", agent: "geo_seo", execution: "owner" },
  { key: "thread-monitoring", subgoal: "community", n: 54, title: "Thread monitoring", detail: "alert when someone asks \"anyone know a good X in Y\"", agent: "geo_seo", execution: "action" },
  { key: "ama-intro-post", subgoal: "community", n: 55, title: "AMA or intro post where sub rules allow", agent: "geo_seo", execution: "owner" },
  { key: "nextdoor-presence", subgoal: "community", n: 56, title: "Nextdoor presence", detail: "business page + neighborhood recommendations plays", agent: "geo_seo", execution: "action" },
  { key: "local-facebook-groups", subgoal: "community", n: 57, title: "Local Facebook groups", detail: "same helpful-answer cadence, drafted by the crew", agent: "social", execution: "owner" },
  { key: "quora-answers", subgoal: "community", n: 58, title: "Quora/StackExchange-style answers for vertical questions", agent: "geo_seo", execution: "action" },
  { key: "ai-cited-thread-tracking", subgoal: "community", n: 59, title: "Track which threads get cited by AI engines", detail: "ties to GEO scans", agent: "geo_seo", execution: "action" },

  // ── 5. Email & SMS marketing (Maya · marketer) ──
  { key: "list-build-segment", subgoal: "email-sms", n: 60, title: "List build", detail: "import, dedupe, segment (regulars, lapsed, VIPs, prospects)", agent: "sales", execution: "action", exists: "refresh_customer_segments" },
  { key: "welcome-sequence", subgoal: "email-sms", n: 61, title: "Welcome sequence for new contacts", detail: "three touches over a week, stopping the moment they book", agent: "marketer", execution: "action", exists: "create_sequence" },
  { key: "monthly-newsletter", subgoal: "email-sms", n: 62, title: "Monthly newsletter in the owner's voice", agent: "marketer", execution: "recurring", exists: "create_campaign", cadence: "monthly" },
  { key: "offer-campaigns", subgoal: "email-sms", n: 63, title: "Offer campaigns", detail: "the shared promo layer, approval-gated", agent: "marketer", execution: "action", exists: "change_record", op: { kind: "offer", op: "create" } },
  { key: "event-announcement-blasts", subgoal: "email-sms", n: 64, title: "Event/announcement blasts", agent: "marketer", execution: "action", exists: "create_campaign" },
  { key: "non-opener-resend", subgoal: "email-sms", n: 65, title: "Per-recipient open/click tracking", detail: "non-opener subject rewrite + resend", agent: "marketer", execution: "action", exists: "resend_to_non_openers" },
  { key: "sms-campaigns", subgoal: "email-sms", n: 66, title: "SMS campaigns where consented", detail: "quiet-hours aware", agent: "marketer", execution: "action", exists: "create_campaign" },
  { key: "abandoned-inquiry-followup", subgoal: "email-sms", n: 67, title: "Abandoned-inquiry follow-up sequences", agent: "marketer", execution: "action", exists: "enrol_sequence" },
  { key: "birthday-anniversary-touches", subgoal: "email-sms", n: 68, title: "Birthday/anniversary touches where data exists", agent: "marketer", execution: "recurring" },

  // ── 6. Paid ads (Maya · paid_ads) ──
  { key: "ad-plan", subgoal: "paid-ads", n: 69, title: "Ad plan", detail: "goal, audience, budget, creatives", agent: "paid_ads", execution: "action", exists: "create_ad_plan" },
  { key: "google-search-campaigns", subgoal: "paid-ads", n: 70, title: "Google Search campaigns", detail: "service + area keywords, paste-ready", agent: "paid_ads", execution: "action" },
  { key: "meta-local-campaigns", subgoal: "paid-ads", n: 71, title: "Meta local awareness + lead campaigns", agent: "paid_ads", execution: "action" },
  { key: "retargeting-plan", subgoal: "paid-ads", n: 72, title: "Retargeting plan for site visitors", agent: "paid_ads", execution: "action" },
  { key: "campaign-landing-pages", subgoal: "paid-ads", n: 73, title: "Landing page per campaign (microsite)", detail: "message-matched", agent: "microsites", execution: "action", exists: "draft" },
  { key: "budget-guardrails", subgoal: "paid-ads", n: 74, title: "Budget guardrails", detail: "one budget across platforms, real console limits", agent: "paid_ads", execution: "action" },
  { key: "monthly-ads-readout", subgoal: "paid-ads", n: 75, title: "Monthly performance readout in plain words", detail: "what ran, what it cost, what came in", agent: "paid_ads", execution: "recurring" },
  { key: "creative-refresh-cycle", subgoal: "paid-ads", n: 76, title: "Creative refresh cycle", detail: "new hooks when frequency climbs", agent: "paid_ads", execution: "action" },

  // ── 7. Co-marketing (Theo · co_marketing), the wedge ──
  { key: "partner-discovery", subgoal: "co-marketing", n: 77, title: "Partner discovery", detail: "real neighboring businesses, non-competing", agent: "co_marketing", execution: "action", exists: "find_partners" },
  { key: "partner-pitch-outreach", subgoal: "co-marketing", n: 78, title: "Partner pitch drafts + outreach", agent: "co_marketing", execution: "action", exists: "draft_partner_pitch" },
  { key: "joint-campaign-design", subgoal: "co-marketing", n: 79, title: "Joint campaign design", detail: "cross-promo to each other's customers without sharing lists", agent: "co_marketing", execution: "action" },
  { key: "joint-events", subgoal: "co-marketing", n: 80, title: "Joint events", detail: "co-hosted nights, workshops, pop-ups", agent: "co_marketing", execution: "action" },
  { key: "reciprocal-content", subgoal: "co-marketing", n: 81, title: "Reciprocal content", detail: "feature each other, swap links (ties to SEO authority)", agent: "co_marketing", execution: "action" },
  { key: "partner-referral-tracking", subgoal: "co-marketing", n: 82, title: "Referral tracking between partners", agent: "co_marketing", execution: "action" },
  { key: "rotating-partner-calendar", subgoal: "co-marketing", n: 83, title: "Rotating partner calendar", detail: "a fresh cross-promo each month", agent: "co_marketing", execution: "recurring" },

  // ── 8. Reputation & reviews (Rio · reputation) ──
  { key: "timed-review-requests", subgoal: "reputation", n: 84, title: "Review requests at the right moment, per-customer", agent: "reputation", execution: "action", exists: "draft" },
  { key: "reply-every-review", subgoal: "reputation", n: 85, title: "Reply to every review in the owner's voice", detail: "approval-gated", agent: "reputation", execution: "action", exists: "draft_review_response" },
  { key: "unhappy-review-rescue", subgoal: "reputation", n: 86, title: "Unhappy-review rescue", detail: "draft the recovery, flag for the owner same-day", agent: "reputation", execution: "action", exists: "draft_review_response" },
  { key: "review-wall", subgoal: "reputation", n: 87, title: "Review Wall", detail: "the multimodal aggregated review page", agent: "reputation", execution: "action", exists: "build_review_wall" },
  { key: "review-keywords", subgoal: "reputation", n: 88, title: "Review keywords", detail: "nudge phrasing that AI search rewards, never scripted words in mouths", agent: "reputation", execution: "action", exists: "draft" },
  { key: "review-velocity-monitoring", subgoal: "reputation", n: 89, title: "Review velocity monitoring vs market median", agent: "reputation", execution: "recurring", exists: "review_velocity_check", cadence: "weekly" },
  { key: "testimonial-harvesting", subgoal: "reputation", n: 90, title: "Testimonial harvesting into site/social content", detail: "Content Library", agent: "reputation", execution: "action", exists: "harvest_testimonial" },
  { key: "review-response-sla", subgoal: "reputation", n: 91, title: "Respond-to-review SLAs", detail: "nothing unanswered past 48h", agent: "reputation", execution: "owner" },

  // ── 9. Convert every lead (Ana · receptionist) ──
  { key: "every-call-answered", subgoal: "convert-leads", n: 92, title: "Every call answered, booked, texted-back", detail: "forward your calls to your Cram number, the receptionist and Sam take it from there", agent: "receptionist", execution: "owner" },
  { key: "speed-to-lead", subgoal: "convert-leads", n: 93, title: "Speed-to-lead", detail: "instant response to web inquiries", agent: "receptionist", execution: "action", exists: "speed_to_lead" },
  { key: "booking-funnel-reminders", subgoal: "convert-leads", n: 94, title: "Tour/consult booking funnel with reminders", agent: "receptionist", execution: "action", exists: "enable_booking_funnel" },
  { key: "no-show-reduction", subgoal: "convert-leads", n: 95, title: "No-show reduction", detail: "reminder cadence + reschedule paths", agent: "receptionist", execution: "action", exists: "no_show_ladder" },
  { key: "quote-followup-sequences", subgoal: "convert-leads", n: 96, title: "Quote/estimate follow-up sequences", agent: "receptionist", execution: "action" },
  { key: "missed-inquiry-digest", subgoal: "convert-leads", n: 97, title: "Missed-inquiry daily digest to the owner", agent: "receptionist", execution: "recurring", exists: "missed_inquiry_digest", cadence: "daily" },
  { key: "pricing-clarity-pass", subgoal: "convert-leads", n: 98, title: "Pricing page / offer clarity pass", detail: "conversion audit", agent: "geo_seo", execution: "owner" },
  { key: "after-hours-callback", subgoal: "convert-leads", n: 99, title: "Win the callback", detail: "after-hours capture with next-morning follow-up", agent: "receptionist", execution: "action", exists: "missed_inquiry_digest" },
];
