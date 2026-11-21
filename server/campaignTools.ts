/**
 * THE CAMPAIGN TOOLS' FORMS, MADE FROM THE CONTRACT (entity contracts, G3.7, 10-17).
 *
 *  - create_campaign (a capability, server/capabilities/horizontal/campaigns.ts): its channel and goal are the contract's
 *    own fields, with the provenance every contract form states: a fact passed and not stated, or guessed, is not used,
 *    and he is asked (provenanceForm, below; its gate is createCampaignGate).
 * His campaigns as a list are the campaign door's (query_records kind campaign: the contract's typed search, a withdrawn
 * campaign left out unless its status is asked).
 *
 * Shared code: it names no trade. Nothing here reads his words.
 */
import { provenanceForm, type EntityContract } from "./entities/defineEntity";
import { formBut, saidFields } from "./entities/saidFields";
import { CAMPAIGN } from "./entities/horizontal/campaign";
import { heldSaid } from "./entities/store";

/**
 * THE CAMPAIGN FACTS create_campaign TAKES FROM HIM, FROM THE CONTRACT (rule 1): the campaign's create form but what the
 * draft and its own doors write. A fact added to the campaign is taken, and gated, the day it is added.
 */
export const CREATE_CAMPAIGN_FIELDS = formBut(CAMPAIGN.createShape as Record<string, unknown>, {
  name: "the draft names it", words: "the draft writes it", status: "a new campaign is a draft",
  scheduledFor: "set when he schedules it, on his yes", segmentId: "his saved audience comes as audienceId, by its #id",
});
/** The facts create_campaign states provenance for: every one it takes but links (saidFields). */
export const CREATE_CAMPAIGN_PROVENANCE = provenanceForm([[CAMPAIGN as never, saidFields(CAMPAIGN as unknown as EntityContract, CREATE_CAMPAIGN_FIELDS)]]);

/**
 * Claude's own call, gated by what it states: the facts it may draft from, or the words that ask him (nothing is drafted
 * from a channel or a goal he did not say). Pure.
 */
export function createCampaignGate(args: Record<string, unknown>): { args: Record<string, unknown> } | { refused: string } {
  const { args: kept, held } = CREATE_CAMPAIGN_PROVENANCE.gate(args);
  if (!held.length) return { args: kept };
  return { refused: `Not drafted. ${heldSaid(held, [], "call create_campaign again with it in stated.")}` };
}
