/**
 * HIS PARTNERS, THE PARTNER CONTRACT'S DOOR (New feature 20; G3.15). query_records lists his partnerships with
 * their #id, the other business's name, where it stands (proposed, agreed, declined), whether
 * an email is on file and the last step taken; query_records counts them; change_record marks
 * one declined or adds a note (green, applied with undo). The #id is what the chat's partner
 * tools take (send_partner_pitch, record_partner_deal).
 *
 * Declined runs the engine's own ending (endPartnershipFor): the offer the receptionist quotes
 * is archived and a joint send not yet gone is stood down, so nothing false outlives it.
 */
import { z } from "zod";
import type { Fact, RecordRow } from "./types";
import type { DoorOverlay } from "./doors";
import { PARTNER, PARTNER_STORE } from "../entities/horizontal/partner";
import { RefusedWrite, registerDomainUndo } from "../entities/store";
import {
  getBusinessById, getBusinessesByIds, getCoMarketingCampaignsForBusiness, getPartnershipsForBusiness,
} from "../db";

type PartnershipRow = Awaited<ReturnType<typeof getPartnershipsForBusiness>>[number];
type JointRow = Awaited<ReturnType<typeof getCoMarketingCampaignsForBusiness>>[number];

/**
 * The last step taken with this partner, in a word a list can be narrowed by: his half of a
 * joint offer shared, scheduled or drafted; agreed; the pitch sent; an invite sent; the pitch
 * drafted. Which joint offer it is goes on the label (`#7`), not here.
 */
export function lastStepOf(p: PartnershipRow, joint: JointRow[], nowMs = Date.now()): string {
  if (p.status === "declined") return "declined";
  const newest = newestOffer(joint);
  if (newest) {
    if (newest.status !== "active") return "offer drafted";
    const launch = newest.launchAt ? new Date(newest.launchAt).getTime() : null;
    return launch && launch > nowMs ? "offer scheduled" : "offer shared";
  }
  if (p.status === "active") return "agreed";
  if (p.proposalSentAt) return "pitch sent";
  if (p.inviteSentAt) return "invite sent";
  if (p.proposalMessage) return "pitch drafted";
  return "added";
}

/** The newest joint offer with this partner, the one share_partner_offer takes by #id. */
export const newestOffer = (joint: JointRow[]): JointRow | undefined => [...joint].sort((a, b) => b.id - a.id)[0];

type PartnerView = { p: PartnershipRow; name: string; email: string; joint: JointRow[] };

/**
 * His partnerships, each with the other business's name and its joint offers. A proposal the
 * other business drafted but never sent is theirs alone, so it is not here (as on the page). A read that fails is
 * thrown, never "no partners" (G8).
 */
export async function partnerViews(businessId: number): Promise<PartnerView[]> {
  const rows = (await getPartnershipsForBusiness(businessId)) as PartnershipRow[];
  const mine = rows.filter((p) => p.initiatedBy === businessId || !!p.proposalSentAt);
  const otherIdOf = (p: PartnershipRow) => (p.businessId === businessId ? p.partnerBusinessId : p.businessId);
  const ids = mine.map(otherIdOf).filter((n): n is number => n != null);
  const others = new Map(((ids.length ? await getBusinessesByIds(ids) : []) as Array<{ id: number; name: string }>).map((b) => [b.id, b]));
  const joint = (await getCoMarketingCampaignsForBusiness(businessId)) as JointRow[];
  return mine.map((p) => {
    const otherId = otherIdOf(p);
    const name = (otherId ? others.get(otherId)?.name : null) ?? (p.partnerName ?? "").trim();
    // Its joint offers by the partnership's #id, or by the business on Cram's id (G3.15: never by a name).
    const theirs = joint.filter((c) => c.partnershipId === p.id || (otherId != null && c.partnerBusinessId === otherId));
    const email = otherId ? "on Cram" : p.partnerEmail ? "email on file" : "no email";
    return { p, name: name || `partner ${p.id}`, email, joint: theirs };
  });
}

const row = (v: PartnerView): RecordRow => ({
  id: v.p.id, label: v.name,
  fields: {
    // Where it stands as the partner contract keeps it (proposed, active, declined): the typed filter searches the same values.
    name: v.name, status: v.p.status, note: v.p.note ?? null,
    email: v.p.partnerEmail ?? null, step: lastStepOf(v.p, v.joint),
  },
});

/** The partner contract's door entry (G3.15: its kind is the contract's, entities/horizontal/partner.ts). */
export const partnerDoor: DoorOverlay = {
  entities: [PARTNER.name], madeBy: { by: "tool", tool: "track_partners" },
  synonyms: ["partnership", "co-marketing partner", "collaborator"],
  display: ["name"],
  // Declined is the one status set here; agreeing is record_partner_deal, which records the terms.
  ops: {
    // Held for his yes (the review of 09-30): a decline stands down both sides' offers and
    // unsent sends and tells an on-platform partner, none of which an undo can take back.
    decline: {
      effect: "outside", describe: "mark a partner declined (their offers and unsent sends are stood down)", fields: ["status"],
      form: { status: z.enum(["declined"]).describe("declined") },
      example: { say: "mark partner 12 declined", patch: { status: "declined" } },
    },
    update: {
      effect: "internal", describe: "add a note to a partner", fields: ["note"],
      example: { say: "note on partner 12: call in January", patch: { note: "call in January" } },
    },
  },
  apply: async (biz, id, op, patch, ctx) => {
    if (op !== "update" && op !== "decline") throw new Error(`A partner can't be changed by ${op}.`);
    const before = (await partnerViews(biz)).find((v) => v.p.id === id);
    if (!before) throw new Error("That partner is gone.");
    // A note is his own: the other side's proposal to him has one note column both would see.
    if (typeof patch.note === "string" && before.p.businessId !== biz && before.p.initiatedBy !== biz) {
      throw new Error(`${before.name} proposed this to you, so its note is theirs. Keep your own note on the contact instead.`);
    }
    const b = row(before);
    let said: string | undefined;
    if (op === "decline") {
      // The engine's own ending, so a declined partner leaves nothing armed behind it; its write is the partner's store's,
      // logged as a decline (never undone from chat: what it stood down cannot be put back).
      const owner = await getBusinessById(biz);
      const { endPartnershipFor } = await import("../routers/coMarketing");
      const ended = await endPartnershipFor(owner ?? { id: biz, name: "" }, id);
      if (ended.wasActive) {
        said = `**${before.name}** is marked declined. The partnership is ended for both of you, and any joint offer with them and any send of it not yet gone are stood down. That cannot be undone; to start again, record a new deal with them.`;
      }
    }
    if (typeof patch.note === "string") {
      const w = await PARTNER_STORE.update(before.p.businessId, id, { note: patch.note.trim() || null }, { said: ctx.reason, clear: patch.note.trim() ? [] : ["note"] });
      if (!w.ok) throw new RefusedWrite(w.refused);
    }
    const after = (await partnerViews(biz)).find((v) => v.p.id === id) ?? before;
    const a = row(after);
    return {
      before: b, after: a, 
      changed: Object.keys(patch).map((field) => ({ field, before: String(b.fields[field] ?? ""), after: String(a.fields[field] ?? "") })),
      ...(said ? { said } : {}),
    };
  },
  // parse-only: membership in a typed list of ids, keys or enum values
  read: async (biz, ids) => (await partnerViews(biz)).filter((v) => !ids || ids.includes(v.p.id)).map(row),
  query: {
    facts: async (biz) => (await partnerViews(biz)).map((v): Fact => ({
      id: v.p.id,
      label: `#${v.p.id} ${v.name}${v.p.partnerEmail ? ` (${v.p.partnerEmail})` : ""}${newestOffer(v.joint) ? `, joint offer #${newestOffer(v.joint)!.id}` : ""}`,
      status: v.p.status,
      email: v.email,
      step: lastStepOf(v.p, v.joint),
      createdAt: new Date(v.p.createdAt as unknown as string),
    })),
    dimensions: {
      status: { describe: "proposed, active (both agreed) or declined", field: "status", says: "before" },
      email: { describe: "email on file, no email, or on Cram", field: "email" },
      step: { describe: "the last step taken", field: "step" },
    },
    time: { added: { describe: "date added", field: "createdAt" } },
  },
};

/** A DECLINE IS NOT UNDONE FROM CHAT (New feature 20): what it stood down (offers, unsent sends, the partner told) cannot be put back. */
registerDomainUndo(PARTNER.changeKind, ["decline"], async () =>
  ({ said: "A declined partner cannot be put back: their offers were stood down. To start again, record a new deal with them. Nothing was changed.", undone: false }));
