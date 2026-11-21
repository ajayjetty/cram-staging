/**
 * What each market opportunity offers the owner, and what runs when they press it.
 *
 * THE RULE: a card gets buttons only when there is someone we can actually reach.
 *
 * That is not a styling decision. A find with no resolved entity has no contact path, so
 * every outreach button on it would be a promise we cannot keep. Those finds render as a
 * plain line under "also worth knowing" instead, which is honest and still useful, the
 * canonical case being a touring band playing 200 yards away.
 *
 * Every offer here names a `capability` from the registry in ./nextMoves, and every entry
 * in that registry is pinned to a real handler with a test that fails if one isn't. So a
 * button can never appear for something the crew cannot do.
 *
 * This module also owns the exact WORDING of the outreach prompt. The old planner read it
 * back with a pattern (OUTREACH_BUTTON_RE); since Improvement 35 every button's sentence
 * goes to the tool loop as the owner's words, so it names who and what about in full.
 */
import { CAPABILITIES, type CapabilityKey } from "./nextMoves";
import { shortSubject } from "./nextMoves";
import type { ScoredMarketFind } from "./marketOpportunity";

export type MarketOffer = {
  /** Button text, a few words, verb first. */
  label: string;
  /** Which registered capability runs it. */
  capability: CapabilityKey;
  /** The exact message the button sends. */
  prompt: string;
};

/**
 * The sentence an outreach button sends. It names who and what about, so the loop reads it
 * like the owner typing it (the pattern the old planner read it with went in Improvement 35).
 *
 * Kept as a builder rather than written at each call site so there is one place to change it.
 */
export function outreachPrompt(partnerName: string, angle: string): string {
  return `Draft an outreach email to ${partnerName} about ${angle}.`;
}

/** Trim an angle to something that reads like a sentence, not a pasted paragraph. */
function angleFor(find: ScoredMarketFind): string {
  // The title is what the owner just read on the card, so echoing it keeps the button and
  // the card obviously about the same thing.
  return shortSubject(find.title);
}

/**
 * Up to three offers for one find, best first, or none.
 *
 * Three rather than two, unlike the end-of-turn offers in ./nextMoves: those interrupt a
 * reply and a third option turns an offer into a decision, whereas these sit ON the thing
 * they act upon, where the owner is already choosing.
 */
export function offersFor(find: ScoredMarketFind): MarketOffer[] {
  // No one to contact, no buttons. The whole gate, in one line.
  if (!find.actionable || !find.entity?.name) return [];

  const who = find.entity.name;
  const angle = angleFor(find);
  const offers: MarketOffer[] = [];

  const add = (label: string, capability: CapabilityKey, prompt: string) => {
    offers.push({ label, capability, prompt });
  };

  if (find.kind === "market_event") {
    // An organiser looking for a venue is the single most valuable thing this feed finds:
    // it is revenue, not exposure. It leads.
    add("Pitch your space", "pitch_space", outreachPrompt(who, `hosting ${angle} at our place`));
    add("Write an intro", "intro_partner", outreachPrompt(who, angle));
    // Only after the outreach, telling your followers about someone else's event is worth
    // less than being paid to host it.
    add("Post about it", "social_post", CAPABILITIES.social_post.prompt.replace("{subject}", angle));
    return offers.slice(0, 3);
  }

  // ⚠️ Business cards read the STORY, not just the kind.
  //
  // Every business got "Write an intro / Save as lead / Offer a perk" whatever had
  // happened, which put "Write an intro" on a card whose headline said the business was
  // CLOSING. Introducing yourself to a business that's shutting down is tone-deaf, and the
  // owner spotted it instantly. The opportunity in a closure isn't the business, it's
  // their CUSTOMERS, suddenly looking for somewhere new, so that card offers to court
  // them instead. The story is the live-search model's own `story` field, the same one the
  // why-line reads; the buttons and the sentence above them must tell one story.
  if (find.story === "closing") {
    add("Win their customers", "offer_perk",
      CAPABILITIES.offer_perk.prompt.replace("{subject}", `people who used to go to ${who}`));
    add("Post a welcome", "social_post",
      CAPABILITIES.social_post.prompt.replace("{subject}", `welcoming ${who} regulars to our place`));
    return offers.slice(0, 3);
  }

  // Moving house is a fresh start next door, the intro is the point, the perk can wait.
  if (find.story === "moving") {
    add("Write an intro", "intro_partner", outreachPrompt(who, angle));
    add("Save as lead", "save_lead", CAPABILITIES.save_lead.prompt.replace("{subject}", who));
    return offers.slice(0, 3);
  }

  // A newly-opened or newly-relevant business. Introduce yourself, keep them on file,
  // then give them a reason to come.
  add("Write an intro", "intro_partner", outreachPrompt(who, angle));
  add("Save as lead", "save_lead", CAPABILITIES.save_lead.prompt.replace("{subject}", who));
  add("Offer a perk", "offer_perk", CAPABILITIES.offer_perk.prompt.replace("{subject}", who));
  return offers.slice(0, 3);
}

