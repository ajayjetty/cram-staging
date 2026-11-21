/**
 * A CAMPAIGN'S DOORS (entity contracts, G3.7, 10-17): every write of a campaign, each through CAMPAIGN_STORE.
 *
 * Draft, edit, schedule, move, pause, reject and withdraw are here; what a send did is written only by the one send door
 * (campaignSend.ts). Each door is one store write: checked against the contract, scoped to the business (another
 * business's #id is "not on file"), asked of the campaign as it is under its row lock (a campaign that went is never
 * edited or moved; StoreCtx.onlyIf), and logged with only the facts that moved. Nothing is deleted (rule 5): withdraw
 * marks it, and every list leaves it out.
 *
 * Shared code: it names no trade.
 */
import type { Campaign } from "../drizzle/schema";
import { CAMPAIGN, CAMPAIGN_STORE, type CampaignChannel } from "./entities/horizontal/campaign";
import { registerDomainUndo, RefusedWrite, rowOf, type StoreCtx, type Written } from "./entities/store";
import type { Projection } from "./entities/defineEntity";
import { nullsStated } from "./entities/stated";

/** A campaign that went: its words, its time and its audience stay as they went. */
const went = (p: Projection) => p.facts.status === "sent" || p.facts.sentAt != null;
const unsentOnly = (p: Projection) => (went(p) ? `**${p.label}** already went out, so it cannot change. Nothing was changed.` : null);
const notWithdrawn = (p: Projection) => (p.facts.status === "withdrawn" ? `**${p.label}** was taken away. Nothing was changed.` : null);

/** A campaign of this business by its #id, as its row; undefined when it has none by that id (or it was withdrawn). Throws when it cannot be read. */
export async function campaignOf(businessId: number, id: number): Promise<Campaign | undefined> {
  const row = await rowOf<Campaign>(CAMPAIGN, businessId, id);
  return row && row.status !== "withdrawn" ? row : undefined;
}

export type CampaignDraft = {
  name: string;
  channel: CampaignChannel;
  /** Its words as written; none yet when its copy is written after it is made (a send scheduled from the screen). */
  words?: string;
  goal?: string | null;
  segmentId?: number | null;
  /** Made scheduled, with its send time. */
  scheduledFor?: Date | null;
};

/** The written campaign's #id, or the refusal thrown in his words (RefusedWrite): nothing is written then. */
function idOrThrow(w: Written): number {
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w.id;
}

/** A NEW CAMPAIGN, a draft or scheduled, logged as made. Returns its #id; a refusal is thrown in his words. */
export async function draftCampaign(businessId: number, d: CampaignDraft, ctx: StoreCtx = {}): Promise<number> {
  const words = d.words?.trim() ? d.words : undefined;
  const goal = d.goal?.trim() ? d.goal : undefined;
  return idOrThrow(await CAMPAIGN_STORE.create(businessId, {
    name: d.name.trim(),
    campaignType: d.channel,
    ...(words ? { words } : {}),
    ...(goal ? { goal } : {}),
    ...(d.segmentId != null ? { segmentId: d.segmentId } : {}),
    ...(d.scheduledFor ? { status: "scheduled", scheduledFor: d.scheduledFor.toISOString() } : {}),
  }, { op: "draft", ...ctx }));
}

/** HIS WORDS, ITS NAME, ITS AUDIENCE OR GOAL CHANGED, only while it has not gone. `null` on the audience: his whole list. */
export async function editCampaign(businessId: number, id: number, patch: { name?: string; words?: string; goal?: string | null; segmentId?: number | null }, ctx: StoreCtx = {}): Promise<Written> {
  const p: Record<string, unknown> = {};
  if (patch.name != null) p.name = patch.name.trim();
  if (patch.words != null) p.words = patch.words;
  if (patch.goal !== undefined) p.goal = patch.goal?.trim() ? patch.goal : null;
  if (patch.segmentId !== undefined) p.segmentId = patch.segmentId;
  return CAMPAIGN_STORE.update(businessId, id, p, { op: "edit", ...ctx, clear: nullsStated(p), onlyIf: (c) => notWithdrawn(c) ?? unsentOnly(c) });
}

/** TO GO AT A TIME: scheduled, with its send time; never one that went. */
export async function scheduleCampaign(businessId: number, id: number, at: Date, ctx: StoreCtx = {}): Promise<Written> {
  return CAMPAIGN_STORE.update(businessId, id, { status: "scheduled", scheduledFor: at.toISOString() }, { op: "schedule", ...ctx, domain: true, onlyIf: (c) => notWithdrawn(c) ?? unsentOnly(c) });
}

/** A SCHEDULED SEND MOVED to a new time (or its time taken off): only one still scheduled and not gone. `moved` false otherwise. */
export async function moveCampaignSend(businessId: number, id: number, at: Date | null): Promise<{ moved: boolean; campaign: Campaign | null }> {
  const before = await campaignOf(businessId, id);
  const w = await CAMPAIGN_STORE.update(businessId, id, { scheduledFor: at ? at.toISOString() : null }, {
    op: "schedule", domain: true, clear: at ? [] : ["scheduledFor"],
    onlyIf: (c) => unsentOnly(c) ?? (c.facts.status !== "scheduled" ? `**${c.label}** is not scheduled.` : null),
  });
  if (!w.ok && !w.unmet && !w.missing) throw new RefusedWrite(w.refused);
  return { moved: w.ok, campaign: before ?? null };
}

/** PAUSED: a draft again, its send time taken off; never one that went. */
export async function pauseCampaign(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
  return CAMPAIGN_STORE.update(businessId, id, { status: "draft", scheduledFor: null }, { op: "pause", ...ctx, domain: true, clear: ["scheduledFor"], onlyIf: (c) => notWithdrawn(c) ?? unsentOnly(c) });
}

/** HE SAID NO to it: rejected; never one that went. */
export async function rejectCampaign(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
  return CAMPAIGN_STORE.update(businessId, id, { status: "rejected", approvedAt: null }, { op: "reject", ...ctx, domain: true, clear: ["approvedAt"], onlyIf: (c) => notWithdrawn(c) ?? unsentOnly(c) });
}

/** TAKEN AWAY: marked withdrawn, never deleted (rule 5); every list leaves it out. */
export async function withdrawCampaign(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
  return CAMPAIGN_STORE.update(businessId, id, { status: "withdrawn" }, { op: "withdraw", ...ctx, domain: true });
}

/**
 * A CAMPAIGN THAT HAS NOT GONE, CHANGED IN PLACE (co-marketing: approving an offer again edits the send it already made,
 * never a second one): its name and words, and its schedule (scheduled at a time, or a draft). Null when it already went
 * or is not on file: nothing was changed. One change set.
 */
export async function reworkUnsentCampaign(businessId: number, id: number, data: { name?: string; words?: string; scheduledFor?: Date | null; status?: "draft" | "scheduled" }): Promise<Campaign | null> {
  const before = await campaignOf(businessId, id);
  if (!before || before.sentAt || before.status === "sent") return null;
  const { inChangeSet, changeKeyFor } = await import("./entities/store");
  return inChangeSet(businessId, changeKeyFor(null), async () => {
    if (data.name != null || data.words != null) {
      const w = await editCampaign(businessId, id, { name: data.name, words: data.words });
      if (!w.ok) { if (w.unmet || w.missing) return null; throw new RefusedWrite(w.refused); }
    }
    if (data.status === "scheduled" && data.scheduledFor) {
      const w = await scheduleCampaign(businessId, id, data.scheduledFor);
      if (!w.ok) { if (w.unmet || w.missing) return null; throw new RefusedWrite(w.refused); }
    } else if (data.status === "draft") {
      const w = await pauseCampaign(businessId, id);
      if (!w.ok) { if (w.unmet || w.missing) return null; throw new RefusedWrite(w.refused); }
    }
    return before;
  });
}

// A send cannot be called back, and his yes is not taken back: "undo" of either says so and changes nothing.
registerDomainUndo("campaign_facts", ["send", "approve"], async () => ({ said: "A campaign that was sent, or that he said yes to, cannot be called back. Nothing was changed.", undone: false }));
