/**
 * The plans the Goals picker offers, written out rather than generated.
 *
 * WHY THESE ARE FIXED
 *
 * A generated plan is a different plan every time, and most of the time it contains a step
 * nothing can execute, "reach out to directories for verified lists of planners" reads fine
 * and cannot be done by software. Live, that produced a six-step run where one step did real
 * work and five asked the owner to do it themselves.
 *
 * Every step here maps to a capability that exists, in an order chosen for how it reads to
 * someone watching:
 *
 *   1-2  RESEARCH, look before prescribing, so the plan targets the real gap;
 *   3-5  things the crew finishes on its own, so the owner SEES work before being asked;
 *   last the one thing that reaches their customers, which stops at the approval gate.
 *
 * ⚠️ The ORDER is an argument, not a list. The owner asked, fairly, how a landing page gets
 * them customers, and on its own it doesn't: a page with no traffic is a leaflet in a
 * drawer. So the page comes after the thing that sends people to it. Every step's detail
 * opens with the reason, in the owner's own numbers, because a step that cannot justify
 * itself should not be in the plan.
 *
 * That order is deliberate. Put the send first and the owner's first experience is a demand
 * for a decision from a crew that has not yet shown them anything. Put it last and the run
 * ends on "here is everything I did, and here is the one thing I won't do without you" -
 * which is the honest shape of the product as well as the better demo.
 *
 * ⚠️ RESEARCH FIRST is the rule the later plans were rewritten around. "Fill my quiet days"
 * used to open by discounting, before anyone had asked who is actually free at 2pm, or
 * whether the place down the road already runs a day rate. A discount decided without that
 * is a guess that costs margin. Diagnosis earns the prescription.
 *
 * ⚠️ Exactly ONE owner-only step per plan. A crew that claims it did all six is less
 * believable, not more, and the steps that genuinely need the owner's own account or their
 * own relationship are real. Saying so is what makes the other five credible.
 *
 * Everything downstream stays real. The page is genuinely built and published, the partners
 * genuinely come from a Places lookup, the visibility score is genuinely measured, and the
 * review email is genuinely written. Only the PLAN is fixed.
 */

import type { SubgoalKey } from "../shared/playbooks";

export type DemoStep = {
  title: string;
  detail?: string;
  /**
   * The catalog tactic this step IS (a shared/playbooks key), set only where the mapping
   * is honest AND the tactic has a real handler. The move is seeded with it, and the goal
   * executor pins that tactic's action (the model still fills the arguments from the
   * step's own words), so a curated step runs the same handler every run instead of
   * re-guessing it from the wording. A step with its own `action` pin ignores this, the
   * explicit pin wins. Steps whose catalog row has no handler (a GBP post, a directory
   * listing) carry no key and behave exactly as before.
   */
  tactic?: string;
  agent?: string;
  /**
   * This step is the OWNER's to do, it needs their account, their signature or their
   * relationship, and the crew cannot finish it.
   *
   * WARNING: not the same as "waits for approval". Every send step ends with "nothing sends
   * until the owner approves the recipients", and that is an approval gate on work the crew
   * DID do. Inferring owner-only from the word "owner" in the prose conflated the two and
   * counted the send as owner-only in every plan. Hence a flag rather than a guess.
   */
  ownerOnly?: boolean;
  /**
   * The action this step ALWAYS resolves to, with its arguments, no model call.
   *
   * WHY A PLAN PINS ITS OWN STEPS. The Goals brain picks one action per step, and for
   * most plans that judgement is the point: "build a page engines can quote" genuinely
   * needs a decision about template and copy. The research plan is different, its steps
   * are a fixed method (what's true → who nearby does it → the numbers → what it takes →
   * decide), and the method does not change with the topic. Asking a model to rediscover
   * it each time cost four calls per run and, live, turned "see who near you is already
   * doing it" into the generic review-rank read, because the model had no argument to
   * express "…doing THIS THING". A pinned step carries that argument.
   *
   * Values may hold `{topic}` markers; `fillPlanTopic` substitutes them.
   */
  action?: string;
  args?: Record<string, string>;
  /**
   * The step is a SYNTHESIS of the steps before it, produced in code from their stored
   * results rather than by choosing an action. `research_brief` reads moves 1–4 and writes
   * the decision brief the owner acts on. Pairs with `ownerOnly`: the crew writes the brief,
   * the decision stays theirs.
   */
  synthesis?: "research_brief";
};
export type DemoPlan = {
  key: string;
  /** What the tile says. */
  label: string;
  /** One line under the tile. */
  blurb: string;
  /** The goal's stored title. */
  title: string;
  /** Titles this plan was stored under before a rename, so a running goal is still known. */
  formerTitles?: string[];
  /** The line the plan card opens with, before the steps. */
  summary: string;
  /**
   * True when the plan is meaningless until the owner names a subject, the research goal
   * is "research WHAT?". The picker asks for it before creating the goal, and
   * `fillPlanTopic` writes it into every step.
   */
  needsTopic?: boolean;
  /**
   * Which Playbook Catalog tactics this plan composes, keys into shared/playbooks
   * (`tacticByKey`). The catalog is the ONE source of tactic truth (PLAYBOOK-CATALOG.md
   * → shared/playbooks/), and these presets are compositions of it, not a parallel
   * system. Best-effort step↔tactic mapping; purely additive, nothing reads it to
   * decide behaviour, and the steps below stay exactly as written. A drift test asserts
   * every key resolves.
   */
  composedOf: string[];
  /**
   * The taxonomy subgoal this preset serves, the taxonomy-aware picker (P3) files the
   * preset under that subgoal's card. Set ONLY where the mapping is honest: "Improve SEO"
   * genuinely is the improve-seo strategy, "Win back regulars" is retain-winback, the
   * research plan is insights. The broad Grow plans (`more_customers`, `quiet_days`) span
   * several subgoals and claim none, the picker shows them under a "Curated plans"
   * divider instead of pretending they live in one lane. Additive: nothing that executes
   * plans reads it.
   */
  subgoal?: SubgoalKey;
  steps: DemoStep[];
};

export const DEMO_PLANS: DemoPlan[] = [
  {
    key: "more_customers",
    label: "Get me more customers",
    blurb: "New faces through the door",
    title: "Get me more customers",
    summary:
      "The cheapest customer is one who already liked you. I'll start with the people who've stopped coming, then the businesses next door who share your crowd, and finish with reviews, which is the one that needs your yes.",
    // Steps 1-5 in order: win-back email, partner lookup, social post, landing page, review ask.
    composedOf: ["win-back-campaigns", "partner-discovery", "weekly-social-calendar", "location-landing-pages", "timed-review-requests"],
    steps: [
      {
        title: "Win back the regulars who stopped coming",
        agent: "marketer",
        tactic: "win-back-campaigns",
        detail:
          "These people already chose you once, which makes them the cheapest booking you will get this month. Write a win-back email campaign for the customers who have not been back in over a month. Draft only. It is not sent.",
      },
      {
        title: "Find the businesses next door who share your crowd",
        agent: "co_marketing",
        tactic: "partner-discovery",
        detail:
          "Their customers already walk past the door, and a swap costs neither side anything. Look up local businesses within a mile whose customers overlap, and say what a joint offer could look like.",
      },
      {
        // say-ok: a play's name, advice for a post, not words for him to type
        title: "Say the thing nobody else on your street can say",
        agent: "social",
        tactic: "weekly-social-calendar",
        detail:
          "The venue is rated well above the ones around it and that claim appears on none of its posts. Draft a social post built around the rating and what the rooms actually offer.",
      },
      {
        title: "Give all of that somewhere to land",
        agent: "microsites",
        tactic: "location-landing-pages",
        detail:
          "The email and the post both need a destination, and the homepage does not mention any of this. Build a page that leads with the rating and the offering, so the people those steps reach arrive somewhere that answers them.",
      },
      {
        title: "Ask your recent guests for a Google review",
        agent: "reputation",
        tactic: "timed-review-requests",
        detail:
          "Review volume is what decides who appears when someone searches for a place like this nearby, and it is the biggest gap in the account. Write the review-request email for recent guests. Nothing sends until the owner approves the recipients.",
      },
    ],
  },
  {
    key: "rank_seo",
    label: "Improve SEO",
    blurb: "Get found on Google and AI search",
    title: "Improve SEO",
    formerTitles: ["Rank on SEO"],
    summary:
      "Local ranking is decided by three things: whether engines can read your page, whether your listing looks alive, and how many people have reviewed you. I'll measure first so we're fixing what's actually broken, and the review request is last, because it's the one that needs your yes.",
    // Steps 1-6 in order: GEO scan, competitor read, quotable page, listing-activity post,
    // directory listings (the owner-done citations tactic), review-gap ask.
    composedOf: ["ai-visibility-scan", "competitor-analysis", "location-landing-pages", "gbp-posts-weekly", "citations-top-directories", "timed-review-requests"],
    subgoal: "improve-seo",
    steps: [
      {
        title: "Measure where you show up on Google and AI search",
        agent: "geo_seo",
        tactic: "ai-visibility-scan",
        detail:
          "Guessing at SEO is how money gets spent on the wrong thing. Ask ChatGPT, Perplexity and Google's AI the questions a real customer would ask when looking for a business like this nearby, count how many name it, and report the score with the specific reason it isn't higher.",
      },
      {
        title: "See where your competitors stand",
        agent: "geo_seo",
        tactic: "competitor-analysis",
        detail:
          "You can't out-rank businesses you haven't looked at. Map the real ones nearby that show up for the same searches, and where you sit against them on rating and review volume, so the rest of this plan targets the gap that actually moves you, not a guess.",
      },
      {
        title: "Build a page search engines can quote",
        agent: "microsites",
        tactic: "location-landing-pages",
        detail:
          "An engine can only quote a page that states the facts plainly, what this business is, which streets it sits between, what it is rated and what it actually offers. Most homepages bury all four behind a photo. Publish a neighbourhood page that leads with them, using the real rating and the real offering read from their own site.",
      },
      {
        title: "Write a post so the listing looks alive",
        agent: "social",
        detail:
          "A listing with nothing posted in months reads as closed, to a customer scrolling and to the ranking that watches for activity. Draft a post about something real and current at this business, so the profile has a recent date on it.",
      },
      {
        title: "Add your venue to local listing sites",
        agent: "geo_seo",
        ownerOnly: true,
        detail:
          "Every directory that names this business is another independent source an engine can cross-check it against, which is what separates a business it will recommend from one it merely knows. These need an account in the owner's own name, so this one is theirs. I'll say which ones are worth the ten minutes.",
      },
      {
        title: "Close the review gap on the busiest venue nearby",
        agent: "reputation",
        tactic: "timed-review-requests",
        detail:
          "Of everything on this list, review volume is the one that moves the ranking most, and it's the one furthest behind, the busiest place nearby has roughly ten times as many. A great rating on a handful of reviews does not outrank a good rating on hundreds. Write the review-request email for recent guests. Nothing sends until the owner approves the recipients.",
      },
    ],
  },
  {
    key: "quiet_days",
    label: "Fill my quiet days",
    blurb: "Put people in empty hours",
    title: "Fill my quiet days",
    summary:
      "An empty hour can't be sold twice, but a discount given to someone who'd have paid full price is money burnt. I'll find out who's actually free in those hours and what the places nearby already charge for them, then price against that, and the email to your regulars is last, because it needs your yes.",
    // Steps 1-6 in order: off-peak competitor read, daytime-crowd partner lookup, the rate
    // as an offer, the offer's page, walking it next door (owner), the announcement email.
    composedOf: ["competitor-analysis", "partner-discovery", "offer-campaigns", "offer-deal-pages", "partner-pitch-outreach", "event-announcement-blasts"],
    steps: [
      {
        title: "See who else is already selling your quiet hours",
        agent: "geo_seo",
        tactic: "competitor-analysis",
        detail:
          "A daytime rate set without looking is either too generous or invisible. Map the real businesses nearby competing for the same off-peak crowd and where this business sits against them on rating and review volume, so the rate that comes next is pitched against what people can already get.",
      },
      {
        title: "Find the daytime crowd on the doorstep",
        agent: "co_marketing",
        tactic: "partner-discovery",
        detail:
          "The people free at two in the afternoon are mostly the staff and customers of other businesses within walking distance, offices, gyms, salons, co-working floors. Look up the real ones within a mile whose people could fill these hours, and say what would bring them in.",
      },
      {
        title: "Draft a daytime rate that fills without cutting into the busy nights",
        agent: "marketer",
        tactic: "offer-campaigns",
        detail:
          "The whole risk of an off-peak rate is that it discounts people who would have come anyway. Create the offer itself, a weekday-daytime rate aimed at the off-peak audience found above, worded so it plainly does not apply to peak hours, ready for the owner to price-check. Build it from what the first two steps already found; this step is the offer, not more looking.",
      },
      {
        title: "Give the rate a page that answers the obvious questions",
        agent: "microsites",
        tactic: "offer-deal-pages",
        detail:
          "Someone hearing about a daytime rate immediately wants to know which hours, what is included and what it costs. Publish a page that states those plainly, so the post and the email have somewhere to send people that actually answers them.",
      },
      {
        title: "Take the rate to the businesses next door",
        agent: "co_marketing",
        ownerOnly: true,
        detail:
          "The crew can find the neighbours and draft what to say, but walking in and asking is the owner's. It runs on a relationship the software does not have. I'll name the specific businesses worth approaching and what to offer their staff, so this is a ten-minute errand rather than a project.",
      },
      {
        title: "Email your regulars about the daytime rate",
        agent: "marketer",
        tactic: "event-announcement-blasts",
        detail:
          "The people most likely to book a quiet hour are the ones who already come and simply have never been given a reason to come earlier. Write the email telling existing customers about the new rate and which hours it covers. Nothing sends until the owner approves the recipients.",
      },
    ],
  },
  {
    key: "win_back",
    label: "Win back regulars",
    blurb: "People who stopped coming",
    title: "Win back regulars",
    summary:
      "Someone who already liked you is the cheapest customer there is, but a comeback offer has to beat whatever pulled them away, so I'll look at that first. The email to them is the last step, because it needs your yes.",
    // Steps 1-6: competitor check, comeback offer, what's-changed post, the offer's page,
    // the owner's personal calls (radar = knowing who lapsed), the win-back email itself.
    composedOf: ["competitor-analysis", "offer-campaigns", "weekly-social-calendar", "offer-deal-pages", "lapsed-customer-radar", "win-back-campaigns"],
    subgoal: "retain-winback",
    steps: [
      {
        title: "Check whether somewhere nearby pulled them away",
        agent: "geo_seo",
        tactic: "competitor-analysis",
        detail:
          "People rarely stop coming for no reason, and an offer that ignores where they went is a discount with nothing behind it. Map the real businesses nearby competing for the same customers and where this one stands against them, so the comeback has something specific to answer.",
      },
      {
        title: "Build a comeback offer worth the trip back",
        agent: "marketer",
        tactic: "offer-campaigns",
        detail:
          "A lapsed customer needs a reason to return, not a reminder that they left. Draft an offer aimed specifically at customers who have not been back, strong enough to beat the inertia of wherever they have been going instead, ready for the owner to approve.",
      },
      {
        // say-ok: a play's name, advice for a post, not words for him to type
        title: "Say what has changed since they were last in",
        agent: "social",
        tactic: "weekly-social-calendar",
        detail:
          "People who drifted away are working from an out-of-date picture of the place, and most of them are not on the mailing list. Draft a social post about what this business offers now, aimed at someone who has not been in for a while.",
      },
      {
        title: "Give the comeback offer somewhere to land",
        agent: "microsites",
        tactic: "offer-deal-pages",
        detail:
          "The email needs a destination that explains the offer in full rather than making them guess. Publish a page describing the comeback offer, what is included and who it is for.",
      },
      {
        title: "Take the offer to the handful you'd greet by name",
        agent: "marketer",
        ownerOnly: true,
        detail:
          "A campaign reaches everyone equally, which is exactly wrong for the ten or twenty best customers who drifted. A message from the owner personally converts where a mailshot will not, so this one is theirs. I'll say who is worth the call and what to say.",
      },
      {
        title: "Email the regulars who stopped coming",
        agent: "marketer",
        tactic: "win-back-campaigns",
        detail:
          "This is the step that actually reaches them, and the only one that leaves the building. Write the win-back email for the customers who have not returned, built around the offer above. Nothing sends until the owner approves the recipients.",
      },
    ],
  },
  {
    key: "research",
    label: "Help me research…",
    blurb: "Find out before you commit",
    title: "Help me research something",
    needsTopic: true,
    summary:
      "You asked about {topic}. I'll search the open web for what's actually true, check it against your own patch and the businesses already doing it near you, then pull the numbers that decide it, and every claim comes back with the source it came from, so you can check my working.",
    // The feasibility method: open-web research (three of the five steps), the local field,
    // and the market read that frames the decision brief.
    composedOf: ["research-on-demand", "competitor-analysis", "local-market-analysis"],
    subgoal: "insights",
    // ⚠️ THE METHOD IS FIXED; ONLY THE TOPIC CHANGES. This is a feasibility study in five
    // moves, demand, the local field, the economics, the requirements, the decision, and
    // every step is pinned to its action so the run is the same method every time. The
    // shape follows what a decision brief is supposed to be: analysed bottom-up (four
    // evidence steps), communicated top-down (step 5 leads with the answer).
    steps: [
      {
        title: "Find out what's actually true about it",
        agent: "geo_seo",
        action: "web_research",
        args: { topic: "{topic}", mode: "answer" },
        detail:
          "Start with the open web rather than an opinion. Search for current, cited information about {topic}, what it involves, whether there is real demand for it, and what people who have done it report. Report only what a source actually says, and say plainly if the sources are thin.",
      },
      {
        title: "See who near you is already doing it",
        agent: "geo_seo",
        // `focus` is the whole point of pinning this one. Without it the action maps the
        // generic review-rank field, "where you stand against event venues", which is a
        // fine answer to a question nobody asked. With it, it looks for the businesses
        // nearby that already offer THIS.
        action: "run_competitor_analysis",
        args: { focus: "{topic}" },
        detail:
          "A national answer is worth little if the business two streets away already owns this locally. Find the real businesses nearby that already offer {topic}, how they present and price it, and whether that means the ground is taken or wide open.",
      },
      {
        title: "Get the numbers that decide it",
        agent: "geo_seo",
        action: "web_research",
        args: { topic: "{topic}", mode: "numbers" },
        detail:
          "A decision about {topic} turns on money, not on whether it sounds good. Search for what it costs to start, what others charge for it, and how many a month would cover the setup, laid out so the figures can be compared, each one attributed to where it came from.",
      },
      {
        title: "Work out what it would take to start",
        agent: "geo_seo",
        action: "web_research",
        args: { topic: "{topic}", mode: "requirements" },
        detail:
          "The gap between a good idea and a live one is usually equipment, a licence, a supplier or a qualification. Search for what is actually required to offer {topic}, the kit, the permissions, the training and the lead times, so the owner learns about the blocker now rather than halfway in.",
      },
      {
        title: "Decide what to do with it",
        agent: "geo_seo",
        ownerOnly: true,
        synthesis: "research_brief",
        detail:
          "The four steps above are the evidence; this is the brief. It leads with the answer, worth doing, not yet, or worth doing if, then the three reasons that carry it, the numbers it turns on, what stands in the way, what would change the answer, and the exact moves the crew would make next. The decision stays the owner's, yours, because it turns on your appetite for risk and what you want the business to be.",
      },
    ],
  },
];

/**
 * Write the owner's topic into a plan.
 *
 * The research plan is the only one whose steps are meaningless without a subject, so its
 * text carries `{topic}` markers. Substituting here, once, when the goal is created, keeps
 * the Goals executor unchanged: it still receives a step whose title and detail say exactly
 * what to do, with no extra plumbing to carry the goal's title down to it.
 *
 * A plan with no markers comes back untouched, so this is safe to call on every plan.
 */
export function fillPlanTopic(plan: DemoPlan, topic: string | null): DemoPlan {
  if (!plan.needsTopic) return plan;
  // No topic is still better served by readable prose than by a literal "{topic}" on screen.
  const t = (topic ?? "").trim() || "what you asked about";
  // The topic as typed: no pattern peels question framing off it (10-05).
  const sub = (s: string) => s.replace(/\{topic\}/g, t); // parse-only: our own template placeholder
  const subArgs = (a?: Record<string, string>) =>
    a ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, sub(v)])) : a;
  return {
    ...plan,
    title: topic ? `Research: ${t}` : plan.title,
    summary: sub(plan.summary),
    steps: plan.steps.map((s) => ({
      ...s,
      title: sub(s.title),
      detail: s.detail ? sub(s.detail) : s.detail,
      args: subArgs(s.args),
    })),
  };
}

/** The goal a step is of, by what is typed on it: the written plan it was made from (its key) and a research goal's subject. */
export type GoalOfStep = { presetKey?: string | null; topic?: string | null };

/**
 * THE WRITTEN PLAN'S STEP A GOAL STEP WAS MADE FROM, BY ITS TYPED PLACE (G3.15b, rule 4): the goal's plan by its key
 * (missions.presetKey) and the step by its number in that plan (missionMoves.planStep). It was found by matching the goal's
 * and the step's titles. A step with no planStep, or a goal with no plan, has none. Pure.
 */
export function planStepOf(goal: GoalOfStep, move: { planStep?: number | null }): DemoStep | undefined {
  if (!goal.presetKey || move.planStep == null) return undefined;
  return planForPreset(goal.presetKey, goal.topic ?? null)?.steps[move.planStep - 1];
}

/** A preset by its key, with the owner's topic written in when it needs one. */
export function planForPreset(key: string | null | undefined, topic?: string | null): DemoPlan | undefined {
  const plan = key ? DEMO_PLANS.find((p) => p.key === key) : undefined;
  return plan ? fillPlanTopic(plan, (topic ?? "").trim() || null) : undefined;
}
