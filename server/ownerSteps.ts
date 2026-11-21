/**
 * Owner steps with a per-business instruction.
 *
 * An owner-class catalog row blocks with its `detail` as the instruction. For most rows
 * that is right, "claim your Google listing" is the same for everyone. For a few, a
 * generic line is a step the owner cannot take: row 92 ("every call answered") is really
 * "forward your calls to THIS number", and the number is the business's own. This module
 * writes those instructions from the business's record; a row it does not know keeps the
 * catalog's detail.
 *
 * PLAIN ASKS (2026-09-16). The catalog's own wording is pinned to the doc
 * (shared/playbooks/drift.test.ts), and some of it is trade shorthand, "Backlink
 * outreach: local news, chambers, suppliers" reads as four nouns to an owner. What the
 * owner SEES for an owner-class row now comes from PLAIN_OWNER_ASKS below: the same step,
 * written as a favour asked of a person, with the crew's half of the work offered in the
 * same breath. The register to match is runnable.ts NEEDS_OWNER_INPUT: say what to do and
 * why it's theirs, zero technique vocabulary (shared/playbooks isPlainAsk holds this in
 * tests).
 */

export type OwnerStepBiz = { name: string; phone?: string | null; twilioNumber?: string | null };

/**
 * The owner-class catalog rows, each as a plain ask. Keyed by tactic key; a row absent
 * here reads as the catalog's own title + detail (planComposer composes that line).
 */
const PLAIN_OWNER_ASKS: Record<string, string> = {
  "claim-gbp":
    "Claim your Google listing at business.google.com. It needs your Google sign-in, which is why it's yours. Once it's claimed, connect it here and I can post updates, answer questions and keep your hours right for you.",
  "backlink-outreach":
    "Ask the local people who already know you, the chamber, your suppliers, the businesses you partner with, the local paper, to mention your business on their websites with a link to yours. I can draft the note to send them, to whoever you have in mind.",
  "sponsorship-links":
    "Sponsor something local you'd be proud of: a team, an event, a charity. Ask them to name you on their website. I can draft the ask for the one you choose.",
  "association-listings":
    "Join your industry's association and get your business into their member directory. It needs your own membership. I can research which of the trade bodies that fit you list members publicly.",
  "social-booking-buttons":
    "Turn on the booking button on your Instagram and Facebook profiles so people can book without calling. It's a few taps in each app under your own login, and I'll talk you through it whenever you're in the app.",
  "helpful-answer-cadence":
    "Spend ten minutes a week answering two or three local threads where people ask for recommendations, as yourself. I'll find the threads and draft the answers; you post them in your own name.",
  "ama-intro-post":
    "Introduce yourself in the local groups that allow it, as the owner, in your own words. I'll draft the introduction; posting it has to come from your own account.",
  "local-facebook-groups":
    "Join the local Facebook groups where your customers ask for recommendations and answer as yourself. I'll find the groups and draft the replies; you post them from your own account.",
  "review-response-sla":
    "Decide how quickly reviews get answered, within 48 hours is the rule of thumb. I draft every reply for you; your part is a quick yes on each one.",
  "pricing-clarity-pass":
    "Read your prices the way a stranger would and note where they'd hesitate: what it costs, what's included, what to do next. Give me the answers and I'll rewrite the copy on your hosted pages to match.",
};

/** The plain ask for an owner-class tactic, or null when the catalog's own words serve. */
export function plainOwnerAsk(tacticKey: string): string | null {
  return PLAIN_OWNER_ASKS[tacticKey] ?? null;
}

/** The dialled-forwarding codes the big US carriers publish. Unconditional forwarding
 *  sends every call; "when unanswered" keeps the owner's phone ringing first. */
const FORWARDING_LINES = [
  "AT&T / Verizon: dial *72 then the number (every call); *71 then the number (only when you don't answer). *73 turns it off.",
  "T-Mobile: dial **21*<number># (every call); **61*<number># (only when you don't answer). ##21# turns it off.",
];

export function ownerInstructionFor(tacticKey: string, biz: OwnerStepBiz, platformNumber?: string | null): string | null {
  switch (tacticKey) {
    case "every-call-answered": {
      const target = (biz.twilioNumber ?? "").trim() || (platformNumber ?? "").trim();
      if (!target) {
        return `Forward your calls to your Cram receptionist. You don't have a receptionist number yet. Ask us for one from the Receptionist page, then forward your line to it and the receptionist answers, books, and texts callers back.`;
      }
      const shared = !(biz.twilioNumber ?? "").trim();
      return [
        `Forward your calls to ${target}. That's your Cram receptionist${shared ? ` (a shared line; it recognises calls forwarded from ${biz.phone ? biz.phone : "your business number, which is not on file" /* Rule 4 */})` : ""}. Once forwarded, every call is answered, booked where it can be, and the caller gets a text back.`,
        ...FORWARDING_LINES.map((l) => l.replace(/<number>/g, target)), // parse-only: our own template placeholder
        `Test it: call your own number from another phone and you should hear the receptionist greet you as ${biz.name}.`,
      ].join("\n");
    }
    default:
      // The static plain ask, when the row has one, so the executor and the autopilot
      // block with the favour-shaped instruction rather than the catalog shorthand.
      return plainOwnerAsk(tacticKey);
  }
}
