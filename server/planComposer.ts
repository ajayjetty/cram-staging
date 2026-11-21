/**
 * The monthly plan composer, P4 of the Playbook Catalog build.
 *
 * The human-in-the-loop picks tactics from the catalog (shared/playbooks) and composes
 * months: "execute these four this month, these five next month". The output is not a
 * new machine, it is the EXISTING goals machinery: one mission per month, created
 * `proposed` so the approve-to-run gate (§2.6) stays the only way anything runs.
 *
 * Only MONTH 1 exists as a mission when a plan is composed. Months 2+ live in that
 * mission's own plan (its composed* columns and goalPlanMonths), so a plan of many months is ONE goal on his list,
 * not one per month. When a month's mission settles (missions.ts calls
 * `proposeNextComposedMonth` from its completion paths), the next month proposes
 * itself, proposed, never active. Nothing here auto-runs.
 *
 * Pure parts (validateComposition, monthMissionSeed, compositionOf, nextMonthSeed)
 * are exported for tests, per the fastAnswers/accountState contract: derivation takes
 * plain data, the DB lives only in the two async entry points.
 */

import { SUBGOALS, workOf, isComposable, isRunnable, needsOwnerInput, ownerInputHint, tacticByKey, tacticsFor, type GoalKey, type SubgoalKey, type Tactic } from "../shared/playbooks";
import { goalTitle, planMonthsOf, startMission, type MissionState, type MoveSeed } from "./missions";
import { doneWithin, WEBSITE_AUDIT_LOW, type AccountFlags } from "./accountState";
import { plainOwnerAsk } from "./ownerSteps";

/** One month of the composed plan: which catalog tactics run in it. */
export type ComposedMonth = { tacticKeys: string[] };

/**
 * The whole plan, as it travels on a mission (its composed* columns and goalPlanMonths; step 6). `monthIndex` is
 * 1-based and names which month THIS mission is, the later months exist only here.
 */
export type Composition = {
  goal: GoalKey;
  vertical?: string;
  months: ComposedMonth[];
  monthIndex: number;
};

/*
 * NO COUNT OF MONTHS OR TACTICS (the owner's rule 1, 10-19). A plan ran at most six months and a month at most 24
 * tactics; both are gone. A month still names each catalog tactic once, and only real ones (validateComposition).
 */

const SUBGOAL_GOAL = new Map(SUBGOALS.map((s) => [s.key, s.goal] as const));
const SUBGOAL_ORDER = new Map(SUBGOALS.map((s, i) => [s.key, i] as const));

/**
 * Everything wrong with a composition, in owner-readable lines, [] when sound.
 * Pure. The router mirrors the shape in zod and joins these into its BAD_REQUEST;
 * composeGoalPlan re-checks so no future caller can skip the gate.
 */
export function validateComposition(goal: GoalKey, months: ComposedMonth[], vertical?: string): string[] {
  const errors: string[] = [];
  if (!months.length) errors.push("The plan has no months. Pick at least one tactic.");
  const seenIn = new Map<string, number>();
  months.forEach((m, i) => {
    const monthN = i + 1;
    if (!m.tacticKeys.length) errors.push(`Month ${monthN} has no tactics.`);
    for (const key of m.tacticKeys) {
      const t = tacticByKey(key);
      if (!t) {
        errors.push(`Unknown tactic "${key}".`);
        continue;
      }
      if (SUBGOAL_GOAL.get(t.subgoal) !== goal) {
        errors.push(`"${t.title}" belongs to the ${SUBGOAL_GOAL.get(t.subgoal)} goal, not ${goal}.`);
      }
      if (vertical && t.verticals && !t.verticals.includes(vertical)) { // parse-only: membership in a typed list, our own keys or ids
        errors.push(`"${t.title}" serves ${t.verticals.join("/")} businesses, not ${vertical}.`);
      }
      // The honesty gate (shared/playbooks/runnable.ts). A tactic with no handler the crew can
      // run, and that isn't the owner's own step, cannot go in a plan, because the only thing
      // it would do is fall back to a generic artifact and report itself done.
      if (needsOwnerInput(t)) {
        errors.push(`"${t.title}" needs something only you can supply, ${ownerInputHint(t)}.`);
      } else if (t.notAvailable === "another_trade") {
        errors.push(`"${t.title}" is work for another kind of business, so it is not available here.`);
      } else if (!isComposable(t)) {
        errors.push(`"${t.title}" isn't something the crew can run yet. It's on the roadmap, not in a plan.`);
      }
      const first = seenIn.get(key);
      if (first !== undefined) {
        errors.push(`"${t.title}" appears twice (month ${first} and month ${monthN}). A tactic runs in one month.`);
      } else {
        seenIn.set(key, monthN);
      }
    }
  });
  return errors;
}

/** What startMission needs for one month, before it touches the database. */
export type MonthSeed = { title: string; goal: string; moves: MoveSeed[]; omitted?: Omission[] };

/**
 * A playbook row the starter did NOT propose, and why, shown under the goal's steps so
 * "3 tactics, chosen for this account" never reads as "the crew only has three ideas".
 *   done     , finished for this account inside its window; `goalId` opens the goal that did it
 *   scheduled, already on a recurring job
 *   state    , the account's own state says there is nothing to do (the rule's own words)
 *   same     , the same piece of work as another row that IS in the plan
 *   owner-cap, the owner's step, held for the next goal so this one is not mostly errands
 */
export type Omission = {
  key: string;
  title: string;
  reason: "done" | "scheduled" | "state" | "same" | "owner-cap";
  /** Plain words, never invented: "done 11 Sep", "on a weekly job", the rule's own reason. */
  detail: string;
  at?: string;
  goalId?: number;
};

/**
 * The marker that says a step is the OWNER's.
 *
 * Composed missions cannot ride the preset path: `ownerOnly` is learned from the written plan's
 * own step (the goal's presetKey and the step's planStep), and a composed month has neither. The
 * autopilot leaves a step so marked out of its queue (autopilot.ts isDeclaredOwnerStep), and
 * the one tool loop that runs a step reads its own text. So an owner-class tactic says so in
 * its detail, plainly enough that no model can misread whose job it is.
 */
export const OWNER_DETAIL_PREFIX = "You do this one: ";

const GOAL_LABEL: Record<GoalKey, string> = {
  grow: "Grow customers",
  manage: "Manage and keep customers",
};

/**
 * Build one month's mission seed. Pure; returns null when the month doesn't exist or
 * none of its keys resolve (a validated composition never hits either).
 *
 * Title is "Month N: <dominant subgoal name>", the subgoal with the most tactics that
 * month, ties broken by catalog order, and is passed through goalTitle here so the
 * name that comes back from startMission (which applies goalTitle again, idempotent)
 * is exactly the name we composed.
 *
 * `vertical` is carried for parity with the composition (the keys were already picked
 * and validated against it); it does not change the seed today.
 */
export function monthMissionSeed(
  goal: GoalKey,
  months: ComposedMonth[],
  monthIndex: number,
  _vertical?: string,
): MonthSeed | null {
  const month = months[monthIndex - 1];
  if (!month) return null;
  const tactics = month.tacticKeys.map((k) => tacticByKey(k)).filter((t): t is Tactic => !!t);
  if (!tactics.length) return null;

  // The dominant subgoal names the month. Count per subgoal, most tactics wins,
  // catalog order breaks ties, deterministic, so recomposing never renames a month.
  const counts = new Map<SubgoalKey, number>();
  for (const t of tactics) counts.set(t.subgoal, (counts.get(t.subgoal) ?? 0) + 1);
  const ranked = Array.from(counts.entries()).sort(
    (a, b) => b[1] - a[1] || (SUBGOAL_ORDER.get(a[0]) ?? 99) - (SUBGOAL_ORDER.get(b[0]) ?? 99),
  );
  const dominant = SUBGOALS.find((s) => s.key === ranked[0][0]);

  const title = goalTitle(`Month ${monthIndex}: ${dominant?.name ?? "Playbook plan"}`) || `Month ${monthIndex}`;
  const names = ranked
    .map(([key]) => SUBGOALS.find((s) => s.key === key)?.name)
    .filter((n): n is string => !!n);
  const goalText =
    `Month ${monthIndex} of ${months.length} in the ${GOAL_LABEL[goal]} plan you composed: ` +
    `${tactics.length} playbook ${tactics.length === 1 ? "tactic" : "tactics"} covering ${names.join(", ")}.`;

  return { title, goal: goalText, moves: tacticMoves(tactics) };
}

/** A tactic list as mission moves, owner-class tactics carry the OWNER_DETAIL_PREFIX so
 *  the goal executor (and the autopilot queue) can tell whose job each step is. Shared by
 *  monthMissionSeed and the auto-proposed starter goal, so the two can never drift. */
function tacticMoves(tactics: Tactic[]): MoveSeed[] {
  return tactics.map((t) => ({
    title: t.title,
    // An owner step's detail IS the instruction the owner reads on the blocked card. It
    // used to be the catalog row's own shorthand ("You do this one, hours, photos,
    // services, description": four nouns and no verb). The plain ask (server/ownerSteps)
    // now leads where one is written, the favour-shaped instruction with the crew's half
    // offered in it, and a row without one reads as its own title + detail.
    detail:
      t.execution === "owner"
        ? OWNER_DETAIL_PREFIX +
          (plainOwnerAsk(t.key) ??
            `${t.title}${t.detail?.trim() ? `: ${t.detail.trim()}` : ", it needs your own account or presence; the crew will prep what it can"}`)
        : t.detail,
    agent: t.agent,
    // ⚠️ The key travels with the move. Before this, a composed move carried only its title and
    // detail, so at run time the goal executor re-guessed the action from the WORDING and
    // usually landed on the old landing page maker, "Publish-by-chat" became a generic landing page.
    // With the key stored, the step pins the tactic's real handler (goalStepTurn.ts
    // pinnedActionForMove) and the step can only do what its row says.
    tacticKey: t.key,
  }));
}

/**
 * A mission's composition, from its typed columns and its months' rows (step 6, 10-19). A goal that is no composed month
 * (no goal of grow or manage, no month, no month index) is null, never a throw in a completion path. Pure.
 */
export function compositionOf(
  mission: { composedGoal: string | null; composedVertical: string | null; composedMonthIndex: number | null },
  months: string[][],
): Composition | null {
  const goal = mission.composedGoal;
  if (goal !== "grow" && goal !== "manage") return null;
  if (!months.length || mission.composedMonthIndex == null || mission.composedMonthIndex < 1) return null;
  return {
    goal,
    vertical: mission.composedVertical || undefined,
    months: months.map((tacticKeys) => ({ tacticKeys })),
    monthIndex: mission.composedMonthIndex,
  };
}

/**
 * The pure half of the rollover: given a finished month's composition, the seed and
 * carried-forward composition for the next month, or null when that WAS the last one.
 */
export function nextMonthSeed(comp: Composition): { seed: MonthSeed; composition: Composition } | null {
  if (comp.monthIndex >= comp.months.length) return null;
  const monthIndex = comp.monthIndex + 1;
  const seed = monthMissionSeed(comp.goal, comp.months, monthIndex, comp.vertical);
  if (!seed) return null;
  return { seed, composition: { ...comp, monthIndex } };
}

/**
 * Create the composed plan: validate, then start MONTH 1 as a `proposed` mission with
 * the whole composition on it. Returns null when the goal cap is full, the
 * caller owns the message, same as createGoal.
 *
 * `proposed` + the approve-to-run gate means composing a plan runs nothing; the owner
 * still says yes to every month, one card at a time.
 */
export async function composeGoalPlan(
  businessId: number,
  input: { goal: GoalKey; months: ComposedMonth[]; vertical?: string },
): Promise<MissionState | null> {
  const errors = validateComposition(input.goal, input.months, input.vertical);
  if (errors.length) throw new Error(errors.join(" "));
  const seed = monthMissionSeed(input.goal, input.months, 1, input.vertical);
  if (!seed) throw new Error("The plan's first month is empty.");

  const composition: Composition = {
    goal: input.goal,
    vertical: input.vertical,
    months: input.months,
    monthIndex: 1,
  };
  const state = await startMission(businessId, {
    title: seed.title,
    goal: seed.goal,
    moves: seed.moves,
    source: "strategy",
    status: "proposed",
    // Composed plans default to AUTOPILOT ON, letting the crew work through the months
    // is the composer's whole point. The approve flow's toggle can override it, and the
    // approve-to-run gate still stands: `proposed` executes nothing either way.
    composition, autopilot: true,
  });
  if (state) {
    console.log(
      `[Composer] composed "${state.mission.title}" for business ${businessId}: ${input.months.length} month(s), month 1 proposed`,
    );
  }
  return state;
}

/**
 * The monthly rollover: a composed month's mission settled, so propose the next month
 *, `proposed`, occupying the slot the finished month just freed, waiting for the
 * owner's yes exactly like the first one did.
 *
 * Cap-full is a LOG AND NULL, not a queue. If the owner filled the freed slot before
 * the rollover ran (or the finished month was itself past the cap somehow), the honest
 * story is "free a slot and re-compose the remaining months", a retry queue would be
 * a second scheduler with its own failure modes, guarding a case the owner can fix in
 * two clicks. Deliberately not built.
 */
export async function proposeNextComposedMonth(
  businessId: number,
  mission: { id: number; composedGoal: string | null; composedVertical: string | null; composedMonthIndex: number | null },
): Promise<MissionState | null> {
  const comp = compositionOf(mission, await planMonthsOf(businessId, mission.id));
  if (!comp) return null;
  const next = nextMonthSeed(comp);
  if (!next) {
    console.log(`[Composer] month ${comp.monthIndex} of ${comp.months.length} was the plan's last, nothing more to propose.`);
    return null;
  }
  const state = await startMission(businessId, {
    title: next.seed.title,
    goal: next.seed.goal,
    moves: next.seed.moves,
    source: "strategy",
    status: "proposed",
    // Same autopilot default as month 1, each month is approved on its own card, so the
    // owner re-decides (or re-accepts) the toggle every month.
    composition: next.composition, autopilot: true,
  });
  if (!state) {
    console.log(
      `[Composer] could not propose month ${next.composition.monthIndex} of ${comp.months.length} (goal cap full), the owner frees a slot and re-composes the remaining months.`,
    );
    return null;
  }
  console.log(
    `[Composer] proposed "${state.mission.title}" (month ${next.composition.monthIndex} of ${comp.months.length}), waiting for approval`,
  );
  return state;
}

// ─── Auto-propose on a free slot, the pure half (PLAN-autopilot-queue.md §4) ─────────
//
// When a goal completes and nothing else is waiting, the loop refills itself: the account
// assessor's top gap names a subgoal, and that subgoal's leading catalog tactics become a
// STARTER goal, status `proposed`, source "strategy", the "AI Generated · approve to
// run" label flowing from the status exactly like every other proposed goal. It never
// runs by itself. The async orchestration (DB reads, startMission) lives beside
// rolloverComposedPlan in missions.ts; everything here takes plain data, per the
// fastAnswers/accountState contract.

/** How long an abandoned subgoal stays off the auto-propose menu. A "not now" means not
 *  now, re-proposing the same theme a week later is nagging, not initiative. */
export const ABANDON_COOLDOWN_DAYS = 30;

/**
 * ⚠️ THERE IS NO FIXED NUMBER OF STEPS. The count is a RESULT, not a setting.
 *
 * This was a flat 4, so every starter looked identical whatever it drew from. For the small
 * strategies 4 happened to be the whole list, which is why it looked natural, but Improve
 * SEO has seventeen distinct handlers, and a flat 4 withheld thirteen of them from the
 * one-click path while the composer beside it let an owner tick eight by hand.
 *
 * What decides the count now is the account. `rankTacticsForAccount` returns "skip" for a
 * tactic this business does not need, no website, no website audit; no reviews, no review
 * replies; a fresh GEO score, no re-scan; pages already built, nothing to "build a website"
 * about, and the dedupe below collapses rows that share one handler. So a first run on a
 * bare account proposes a lot, and the same goal run again once those gaps are closed
 * proposes fewer, because fewer are still true. That is the behaviour a fixed cap hid.
 *
 * ⚠️ Known limit, worth reading before trusting the number: only about 20 of the 74
 * runnable tactics carry an account rule at all (TACTIC_RULES). The rest are neither
 * skipped nor scored, so they are always proposed and the count is "everything that
 * applies" more than "everything that is needed". Closing that gap is adding rules, not
 * restoring a cap.
 */

/**
 * Subgoals the owner said no to recently: any mission ABANDONED within the cooldown
 * that carries the auto-propose marker (its typed subgoal, missions.proposedSubgoal). A title is never read
 * for a subgoal's name (the owner's rule 14, 10-16).
 */
export function recentlyAbandonedSubgoals(
  recent: Array<{ status: string; finishedAt: Date | string | null; title: string; proposedSubgoal: string | null }>,
  now: Date = new Date(),
): Set<string> {
  const blocked = new Set<string>();
  const maxAge = ABANDON_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
  for (const m of recent) {
    if (m.status !== "abandoned" || !m.finishedAt) continue;
    const age = now.getTime() - new Date(m.finishedAt).getTime();
    if (Number.isNaN(age) || age < 0 || age > maxAge) continue;
    if (m.proposedSubgoal) blocked.add(m.proposedSubgoal);
  }
  return blocked;
}

// ─── State-aware tactic selection, "for THIS business", not "the first four" ────────
//
// The starter goal used to take a subgoal's first four tactics in catalog order, the
// same four for every business. The per-business intelligence lived one level up (the
// assessor picks WHICH subgoal), not in which tactics. So an account with no website was
// handed "audit your website", and an account with a fresh GEO scan was handed "measure
// your AI visibility" again. This table is the missing level: the assessor's flags decide
// which tactics lead, which wait, and which are skipped outright because the account's
// state makes them pointless. Deterministic and pure, the same account always gets the
// same plan, and a rule can be read, argued with and tested.

/** A rule: given the flags, nudge one tactic up (+), down (−), or drop it ("skip"). A rule that
 *  can skip says WHY in the owner's words, the goal card shows it, so never a guess. */
type TacticRule = { key: string; when: (f: AccountFlags, now: Date) => number | "skip" | 0; why?: string | ((f: AccountFlags) => string) };

const TACTIC_RULES: TacticRule[] = [
  // The website itself: build it when there isn't one; never "build" one that exists, and
  // a hosted page WE already built counts, or an account with no URL would be told to build
  // its site again on every starter, and get a second page each time.
  { key: "build-website", when: (f) => (f.hasWebsite || f.micrositesCount > 0 ? "skip" : 30), why: (f) => (f.hasWebsite ? "you already have a website" : "you already have a hosted page") },
  // An audit needs a site to audit, and matters most when one has never been read.
  { key: "website-audit", when: (f) => (!f.hasWebsite ? "skip" : f.websiteAuditScore == null ? 20 : 0), why: "no website on file to audit" },
  // A landing page supports a main site; with no site, the build IS the page, don't do both.
  { key: "location-landing-pages", when: (f) => (!f.hasWebsite ? "skip" : f.micrositesCount === 0 ? 10 : 0), why: "the site build is the page until there is a website to support" },
  // A deal page needs a deal. With no live offer the model invents one to fill the page -
  // the same blank-filling that made up a research topic. Only when an offer is live.
  { key: "offer-deal-pages", when: (f) => (f.offersActive ? 0 : "skip"), why: "needs a live offer first, a deal page without a deal would be invented" },
  // A campaign landing page needs a campaign to match. Nothing planned → nothing to match.
  { key: "campaign-landing-pages", when: (f) => (f.adsPlanned ? 0 : "skip"), why: "needs an ad plan to match first" },
  // Measure AI visibility first when it never was, or when the reading is stale.
  { key: "ai-visibility-scan", when: (f) => (f.geoScore == null ? 25 : f.geoStale ? 15 : 0) },
  // A re-scan of a fresh scan is a paid no-op.
  { key: "geo-monthly-rescan", when: (f) => (f.geoScore != null && !f.geoStale ? "skip" : f.geoStale ? 10 : 0), why: "the AI visibility scan is less than a month old" },
  // Review velocity is the fix for a thin listing, but asking needs someone to ask. With
  // no contacts at all the step can only report "no customers", which reads as a failure
  // the owner did not cause. (The handler is honest; the plan just shouldn't promise it.)
  { key: "timed-review-requests", when: (f) => (f.listSize === 0 ? "skip" : f.reviewsThin ? 20 : 0), why: "no contacts on file to ask yet" },
  // Replying to reviews needs reviews.
  { key: "reply-every-review", when: (f) => (f.reviewCount === 0 ? "skip" : 0), why: "no reviews to reply to yet" },
  { key: "unhappy-review-rescue", when: (f) => (f.reviewCount === 0 ? "skip" : 0), why: "no reviews to reply to yet" },
  // A campaign to a list too small to market to is a weak first move, not wrong, just late.
  // To NO list it is nothing at all: skip rather than draft an email to nobody.
  { key: "win-back-campaigns", when: (f) => (f.listSize === 0 ? "skip" : f.listThin ? -10 : 0), why: "no contacts on file to write to yet" },
  { key: "event-announcement-blasts", when: (f) => (f.listSize === 0 ? "skip" : f.listThin ? -10 : 0), why: "no contacts on file to write to yet" },
  // An offer is the incentive the other channels run on; lead with one when none is live.
  { key: "offer-campaigns", when: (f) => (f.offersActive ? 0 : 10) },
  // One ad plan is enough; a second is noise.
  { key: "ad-plan", when: (f) => (f.adsPlanned ? "skip" : 5), why: "an ad plan already exists" },
  // A dark feed is the reason to post.
  { key: "weekly-social-calendar", when: (f) => (f.socialActive ? 0 : 15) },
  // A bare "make a task" is never the reason a plan starts.
  { key: "task-queue-escalation", when: () => -20 },
  // ── The essentials pass ──
  // The keyword map is what the on-page and blog steps read: it goes first, and matters
  // most before any page exists to point at a phrase.
  { key: "keyword-research", when: (f) => (f.micrositesCount === 0 ? 18 : 12) },
  // A rewrite needs a hosted page to rewrite. None → skip, not "no page to work on".
  { key: "on-page-fixes", when: (f) => (f.micrositesCount === 0 ? "skip" : 8), why: "no hosted page to rewrite yet" },
  // The crawler check reads hosted pages too; with none it can only say "nothing to list".
  { key: "llms-txt", when: (f) => (f.micrositesCount === 0 ? "skip" : 6), why: "no hosted page for crawlers to find yet" },
  // The post writes from customer records; it is worth more once the account has some.
  { key: "weekly-blog", when: (f) => (f.listSize === 0 && f.reviewCount === 0 ? 2 : 8) },
  // ── Saturation, "still worth doing", from the account's own state ──
  // A keyword map built inside a quarter is the map; rebuilding it is a paid no-op.
  { key: "keyword-research", when: (f, now) => (doneWithin(f.keywordMapAt, 90, now) ? "skip" : 0), why: "your keyword map is less than a quarter old" },
  // No published page is missing a meta / H1 / phrase → there is no frame left to rewrite.
  { key: "on-page-fixes", when: (f) => (f.micrositesCount > 0 && f.pagesWithOnPageGaps === 0 ? "skip" : 0), why: "every hosted page already has its meta description, H1 and target phrase" },
  // The Live Page is set up once; a second "set it up" step is noise.
  { key: "living-page", when: (f) => (f.hasLivePage ? "skip" : 0), why: "your Live Page is already up" },
  // A fresh scan already answers "how visible are we", see geo-monthly-rescan.
  { key: "ai-visibility-scan", when: (f) => (f.geoScore != null && !f.geoStale ? "skip" : 0), why: "the AI visibility scan is less than a month old" },
  // An audit inside a month with a passing score has nothing new to say.
  { key: "website-audit", when: (f, now) => (doneWithin(f.websiteAuditAt, 30, now) && (f.websiteAuditScore ?? 0) >= WEBSITE_AUDIT_LOW ? "skip" : 0), why: "the website passed its audit this month" },
  // Listing writes need the listing connected; until then the step can only say "connect it",
  // and the owner row (13) already says that.
  { key: "gbp-posts-weekly", when: (f) => (f.gmbConnected ? 0 : "skip"), why: "waiting on you: connect your Google Business Profile first" },
  { key: "gbp-qa-seeding", when: (f) => (f.gmbConnected ? 0 : "skip"), why: "waiting on you: connect your Google Business Profile first" },
];

/** "11 Sep", the way a person says a date, for the omission rows. */
function shortDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const CADENCE_WORD: Record<string, string> = { daily: "daily", weekly: "weekly", monthly: "monthly", quarterly: "quarterly" };

/**
 * Pure: for every composable row of a subgoal the starter did NOT propose, the reason in the
 * owner's words. Reads the same flags and the same rules as rankTacticsForAccount, so the
 * card can never claim a reason the ranking did not use. Exported for tests.
 */
export function explainOmissions(
  tactics: Tactic[],
  flags: AccountFlags | null | undefined,
  now: Date = new Date(),
  opts: { ignoreDone?: boolean } = {},
): Omission[] {
  if (!flags) return [];
  const out: Omission[] = [];
  for (const t of tactics) {
    // Saturation first, it is what rankTacticsForAccount checks first.
    const scheduledBy = opts.ignoreDone ? undefined : (flags.scheduledTactics ?? []).find((k) => k === t.key || (!!t.exists && workOf(tacticByKey(k)) === workOf(t)));
    if (scheduledBy) {
      const cad = tacticByKey(scheduledBy)?.cadence ?? t.cadence;
      out.push({ key: t.key, title: t.title, reason: "scheduled", detail: `already on a ${cad ? CADENCE_WORD[cad] + " " : ""}job` });
      continue;
    }
    const stateRule = TACTIC_RULES.find((r) => r.key === t.key && r.when(flags, now) === "skip");
    const stateWhy = stateRule ? (typeof stateRule.why === "function" ? stateRule.why(flags) : stateRule.why) ?? "not needed for this account right now" : null;
    if (!opts.ignoreDone && isSaturated(t, flags, now)) {
      // The row itself, else the row that shares its handler, whichever finished last.
      const candidates = Object.entries(flags.completedTactics ?? {}).filter(([k]) => k === t.key || (!!t.exists && workOf(tacticByKey(k)) === workOf(t)));
      const [doneKey, at] = candidates.sort((a, b) => (a[1] < b[1] ? 1 : -1))[0] ?? [t.key, undefined];
      // Done only "as" a twin row, and the account's state has its own reason? The state
      // reason is the clearer one: "you already have a website" beats 'done (as "Offer and
      // deal pages…")' for the build-a-website row.
      if (doneKey !== t.key && stateWhy) {
        out.push({ key: t.key, title: t.title, reason: "state", detail: stateWhy });
        continue;
      }
      const goalId = flags.completedTacticGoals?.[doneKey];
      const via = doneKey !== t.key ? ` (as "${tacticByKey(doneKey)?.title ?? doneKey}")` : "";
      out.push({ key: t.key, title: t.title, reason: "done", detail: `done ${at ? shortDay(at) : "recently"}${via}`, at, goalId });
      continue;
    }
    if (stateWhy) out.push({ key: t.key, title: t.title, reason: "state", detail: stateWhy });
  }
  return out;
}

/**
 * How long a finished tactic stays "done" before it is worth proposing again. A recurring
 * row is carried by its job after the first run (see `scheduledTactics`), so its window is
 * its own cadence; an owner's step is not nagged for a quarter; anything else, a month.
 * Overrides for rows whose result genuinely lasts.
 */
const SATURATION_DAYS: Record<string, number> = {
  "schema-markup": 180,
  "living-page": 365,
  "build-website": 365,
  "rewards-program-setup": 365,
  "referral-program": 365,
};
const CADENCE_DAYS: Record<string, number> = { daily: 1, weekly: 7, monthly: 30, quarterly: 90 };

/** Pure: has this tactic been done for this account recently enough that proposing it again
 *  would be repeating work? Exported for tests. */
export function isSaturated(t: Pick<Tactic, "key" | "execution" | "cadence" | "exists">, flags: AccountFlags, now: Date = new Date()): boolean {
  const days = SATURATION_DAYS[t.key] ?? (t.cadence ? CADENCE_DAYS[t.cadence] : t.execution === "owner" ? 90 : 30);
  // By ROW, and by HANDLER: two rows that run the same action are one piece of work (the
  // starter already seeds them as one step), so "Review velocity as ranking signal" is done
  // when "Review velocity monitoring" ran, and a job carrying either carries both.
  const sameWork = (key: string) => key === t.key || (!!t.exists && workOf(tacticByKey(key)) === workOf(t));
  if ((flags.scheduledTactics ?? []).some(sameWork)) return true;
  for (const [key, at] of Object.entries(flags.completedTactics ?? {})) {
    if (sameWork(key) && doneWithin(at, days, now)) return true;
  }
  return false;
}

/** How many of the OWNER's own steps one starter carries. The rest are real, but a plan
 *  that is mostly errands for the owner is not the crew handling anything; they come back
 *  in the next goal once these are done or skipped. */
export const OWNER_STEPS_PER_STARTER = 2;

/**
 * Order a subgoal's tactics for THIS account. Without flags, catalog order (today's
 * behaviour). With them: each rule's nudge is summed per tactic, "skip" removes it, and
 * the result is sorted by score desc with catalog order as the stable tiebreak.
 * Exported pure so the rules are testable on plain flags.
 */
export function rankTacticsForAccount(
  tactics: Tactic[],
  flags?: AccountFlags | null,
  now: Date = new Date(),
  opts: { ignoreDone?: boolean } = {},
): Tactic[] {
  if (!flags) return [...tactics];
  const scored: Array<{ t: Tactic; score: number; i: number }> = [];
  tactics.forEach((t, i) => {
    let score = 0;
    // Done recently, or already on a job: not a step, however runnable, unless the owner
    // pressed "do it again anyway", which waives the done-windows but never the state rules
    // (a website that isn't there is still not there).
    let skipped = !opts.ignoreDone && isSaturated(t, flags, now);
    for (const r of TACTIC_RULES) {
      if (r.key !== t.key) continue;
      const v = r.when(flags, now);
      if (v === "skip") { skipped = true; break; }
      score += v;
    }
    if (!skipped) scored.push({ t, score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.t);
}

/**
 * One subgoal's starter seed: its top catalog tactics as a proposed goal, chosen for THIS
 * account when `flags` are given. Only tactics the crew can honestly run, or the owner's
 * own steps, are ever seeded (shared/playbooks/runnable.ts), and at least ONE must be the
 * crew's: a starter made of nothing but owner errands is not the crew handling anything.
 * Null when the subgoal is unknown or has nothing that qualifies.
 */
export function starterMissionSeed(
  subgoalKey: string,
  gapLabel: string,
  vertical?: string,
  flags?: AccountFlags | null,
  opts: { ignoreDone?: boolean } = {},
): MonthSeed | null {
  const sub = SUBGOALS.find((s) => s.key === subgoalKey);
  if (!sub) return null;
  const composable = tacticsFor(sub.key, vertical).filter(isComposable);
  const candidates = rankTacticsForAccount(composable, flags, new Date(), opts);
  // ⚠️ One step per HANDLER. Two catalog rows can name the same action, "Local market
  // analysis" and "Competitor watch" both run run_competitor_analysis; two review-reply
  // rows both run draft_review_response, and a starter that seeded both ran the same
  // handler twice and showed the owner the same rival list twice. The higher-ranked row
  // keeps the slot; the duplicate is not a second thing the crew can do.
  const seenAction = new Set<string>();
  const deduped = candidates.filter((t) => {
    if (!t.exists) return true; // owner rows have no handler to collide on
    if (seenAction.has(workOf(t)!)) return false;
    seenAction.add(workOf(t)!);
    return true;
  });
  // Everything the account still needs, no truncation of the CREW's steps. The owner's
  // own steps are capped (OWNER_STEPS_PER_STARTER): four "claim / outreach / listing"
  // errands in one goal read as homework, and the ones not taken wait for the next goal.
  let ownerSeen = 0;
  const tactics = deduped.filter((t) => t.execution !== "owner" || ownerSeen++ < OWNER_STEPS_PER_STARTER);

  // Everything composable that is NOT in the plan, with the reason, the goal card shows
  // this list, so "3 tactics, chosen for this account" is never mistaken for "only 3 ideas".
  const chosen = new Set(tactics.map((t) => t.key));
  const omitted: Omission[] = explainOmissions(composable, flags, new Date(), opts).filter((o) => !chosen.has(o.key));
  const explained = new Set(omitted.map((o) => o.key));
  for (const t of candidates) {
    if (chosen.has(t.key) || explained.has(t.key)) continue;
    if (t.execution === "owner") omitted.push({ key: t.key, title: t.title, reason: "owner-cap", detail: "your own step, held for the next goal so this one is not mostly errands" });
    else {
      const twin = tactics.find((c) => c.exists && workOf(c) === workOf(t));
      omitted.push({ key: t.key, title: t.title, reason: "same", detail: twin ? `the same work as "${twin.title}", which is in the plan` : "covered by another step in the plan" });
    }
  }
  // isComposable already excluded owner-input rows, so any runnable row here is one the
  // crew can start unprompted.
  if (!tactics.some(isRunnable)) return null;
  const title = goalTitle(sub.name) || sub.name;
  // `why` is the opening sentence, the auto-propose loop says which gap it's closing, the
  // one-click path says the owner asked. Both end the same way: what's in it, and that it
  // waits for a yes. A bare gap label (the older call shape) still reads as a sentence.
  const why = /[.!?]$/.test(gapLabel.trim()) ? gapLabel.trim() : `Proposed from your account's biggest open gap: ${gapLabel}.`; // parse-only: sentence punctuation of our own gap label
  const goalText =
    `${why} ` +
    `${tactics.length} ${tactics.length === 1 ? "tactic" : "tactics"} from the ${sub.name} playbook, chosen for this account` +
    (omitted.length ? `; ${omitted.length} more ${omitted.length === 1 ? "is" : "are"} already done, on a schedule, or not needed right now, listed under the steps. ` : ". ") +
    `Nothing runs until you approve.`;
  return { title, goal: goalText, moves: tacticMoves(tactics), omitted };
}

/**
 * When there is NOTHING to start: every composable row of the subgoal with the reason it is
 * covered, the picker shows this instead of a dead-end toast, with "do it again anyway".
 */
export function starterCoverage(subgoalKey: string, vertical?: string, flags?: AccountFlags | null): Omission[] {
  const sub = SUBGOALS.find((s) => s.key === subgoalKey);
  if (!sub) return [];
  const composable = tacticsFor(sub.key, vertical).filter(isComposable);
  const explained = explainOmissions(composable, flags);
  const seen = new Set(explained.map((o) => o.key));
  // Owner rows survive every rule; if nothing else is left they are what "waiting on you" means.
  for (const t of composable) {
    if (!seen.has(t.key) && t.execution === "owner") explained.push({ key: t.key, title: t.title, reason: "owner-cap", detail: "your own step. It will lead the next goal" });
  }
  return explained;
}

/**
 * Pick the starter goal to propose: the first ranked gap whose subgoal the owner hasn't
 * recently abandoned AND that yields a real seed. Null = nothing worth proposing, which
 * is a fine answer, an empty slot beats an invented goal.
 */
export function starterProposal(
  gaps: Array<{ key: string; label: string; subgoal: string }>,
  blocked: Set<string>,
  vertical?: string,
  flags?: AccountFlags | null,
): { subgoal: string; gapKey: string; seed: MonthSeed } | null {
  for (const gap of gaps) {
    if (blocked.has(gap.subgoal)) continue;
    const seed = starterMissionSeed(gap.subgoal, gap.label, vertical, flags);
    if (seed) return { subgoal: gap.subgoal, gapKey: gap.key, seed };
  }
  return null;
}
