/**
 * The first run, the four things that turn an empty account into a working one,
 * plus one thing the account gives BACK: the AI-drafted website, which appears as a
 * fifth step the moment a draft exists and asks only for the owner's yes.
 *
 * Onboarding already collects who the business IS (name, place, goals, tone words).
 * What it cannot collect is what the crew needs to actually WORK: how the owner sounds
 * in their own writing, the photographs and documents their output is built from, an
 * address that is really theirs to send from, and one goal to point at. Without those
 * four, a new account produces generic marketing from a blank brain, which is exactly
 * the impression a first week must not leave.
 *
 * Deterministic on purpose, like accountState.ts: every step is answered by a row that
 * either exists or does not. No model decides whether the owner is set up, so the
 * checklist can never tell somebody they are done when they are not, or nag them about
 * something they already did.
 */
import { getBusinessById, getMediaAssetsByBusinessId, getSendingDomainForBusiness } from "./db";
import { pageRows } from "./pages";
import { listMissions } from "./missions";
import { parseVoiceProfile, voiceProfileOf } from "./voiceProfile";
import { findHomeSite } from "./siteGrowth";
import { soft } from "./_core/soft";

export type FirstRunStep = {
  key: "voice" | "assets" | "domain" | "goal" | "site";
  title: string;
  /** Why it matters, in the owner's terms. Not a feature description. */
  why: string;
  done: boolean;
  cta: string;
  link: string;
};

/** One photograph proves the pipe works; the library fills up on its own after that. */
export const ASSETS_ENOUGH = 1;

export type FirstRunFacts = {
  /** His voice as kept (voiceProfile.ts voiceProfileOf), or none. */
  voiceProfile: unknown;
  assetCount: number;
  domainVerified: boolean;
  activeGoals: number;
  /**
   * The AI-drafted website, once one exists (server/siteGrowth.ts drafts it as soon as
   * the account has a name, a trade and an area). Null/absent = no site yet, and the
   * step simply isn't shown, the checklist never nags about something that doesn't
   * exist. Once drafted, the step asks for the one thing only the owner can give:
   * the yes that publishes it (the existing publish gate; nothing goes live without it).
   */
  site?: { published: boolean; link: string } | null;
};

/** Pure, so the whole checklist is testable without a database. */
export function firstRunSteps(facts: FirstRunFacts): FirstRunStep[] {
  const steps: FirstRunStep[] = [
    {
      key: "voice",
      title: "Teach us how you sound",
      why: "Paste something you have already written and everything the crew writes comes back in your words instead of marketing English.",
      done: parseVoiceProfile(facts.voiceProfile) !== null,
      cta: "Set your voice",
      link: "/settings#voice",
    },
    {
      key: "assets",
      title: "Add your photos and files",
      why: "Everything the crew makes is built from your own photos and material. Without them it can only describe things it has never seen.",
      done: facts.assetCount >= ASSETS_ENOUGH,
      cta: "Add files",
      link: "/library",
    },
    {
      key: "domain",
      // Every trade sees this card, so the copy names no trade: "firm", "client" and
      // "document" read as a broker's or a lawyer's checklist to a dentist or a venue.
      title: "Send from your own address",
      why: "Emails to your customers should come from your business, not from us. Add three DNS records once and everything goes out from your own address.",
      done: facts.domainVerified,
      cta: "Verify your domain",
      link: "/settings#sending",
    },
    {
      key: "goal",
      title: "Pick the first goal",
      why: "The crew works toward something or it works at random. One goal is enough to start.",
      done: facts.activeGoals > 0,
      cta: "Choose a goal",
      link: "/dashboard",
    },
  ];
  // The fifth step appears only once a draft EXISTS, before that there is nothing to
  // look over, and a step about a site that isn't there yet is a nag, not a checklist.
  if (facts.site) {
    steps.push({
      key: "site",
      title: "Your site is drafted: look it over and say yes",
      why: "Built from your real details, nothing invented. With your yes it goes live on its own address, then keeps growing as your reviews and answers come in.",
      done: facts.site.published,
      cta: "Review your site",
      link: facts.site.link,
    });
  }
  return steps;
}

/** True once every step is done, the card stops appearing and never comes back. */
export function firstRunComplete(steps: FirstRunStep[]): boolean {
  return steps.every((s) => s.done);
}

/**
 * The step to press NEXT: the first one not done. Ordered deliberately, voice before
 * assets before domain before goal, because each one makes the next one's output
 * better, and a goal approved by a blank brain produces work the owner will not keep.
 */
export function nextStep(steps: FirstRunStep[]): FirstRunStep | null {
  return steps.find((s) => !s.done) ?? null;
}

export async function firstRunForBusiness(businessId: number): Promise<{
  steps: FirstRunStep[]; complete: boolean; next: FirstRunStep | null; doneCount: number;
}> {
  const [biz, assets, domain, goals, sites] = await Promise.all([
    soft(getBusinessById(businessId), undefined, "firstRun:business"),
    soft(getMediaAssetsByBusinessId(businessId), [], "firstRun:assets"),
    soft(getSendingDomainForBusiness(businessId), undefined, "firstRun:domain"),
    soft(listMissions(businessId), [], "firstRun:goals"),
    soft(pageRows(businessId), [], "firstRun:sites"),
  ]);

  const home = findHomeSite(sites as Array<{ templateType?: string | null; id: number; status: string }>);
  const steps = firstRunSteps({
    voiceProfile: biz ? voiceProfileOf(biz) : null,
    assetCount: (assets as unknown[]).length,
    domainVerified: (domain as { status?: string } | undefined)?.status === "verified",
    activeGoals: (goals as Array<{ mission: { status: string } }>).filter((g) => g.mission.status === "active").length,
    site: home ? { published: home.status === "published", link: `/microsites?focus=${home.id}&edit=1` } : null,
  });

  return {
    steps,
    complete: firstRunComplete(steps),
    next: nextStep(steps),
    doneCount: steps.filter((s) => s.done).length,
  };
}
