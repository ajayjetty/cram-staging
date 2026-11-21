/**
 * HIS EVENTS' DOOR (was event_status; the horizontal record tools rebuilt, 10-18). The event contract's kind: query_records
 * lists his events with their #ids; its view `status` reads one event by its #id: its day, its page (live, a draft, none
 * linked, or not readable), who signed up on it, and its four messages with what has gone of each. A read, nothing moves.
 *
 * The event's messages and guests are read here, once, for this view and for the send of one of them (eventRun.ts
 * event_send, real work): its messages are the campaigns titled after it, its guests the sign-ups on its page.
 */
import type { DoorOverlay } from "../../records/doors";
import type { ViewSpec } from "../../records/types";
import { EVENT } from "./event";
import { getCampaignsByBusinessId, getLeadsByMicrosite, getMicrositeById } from "../../db";
import { ENV } from "../../_core/env";
import { notDone } from "../../_core/notDone";

/** The labels the pack writes after the event's name (retention.ts, and the follow-up). */
export const MESSAGES = ["Announcement", "Reminder", "Day-of", "Follow-up"] as const;

type EventLike = { id: number; name: string; eventDate: Date | string | null; micrositeId: number | null };

/** The event's four messages, by the title the pack gives each ("<event>: Reminder"). */
export async function messagesOf(businessId: number, event: EventLike) {
  const all = await getCampaignsByBusinessId(businessId);
  // Titles written before 10-01 carry a dash ("<event>, Reminder"); both forms are read.
  // dash-ok: reads titles written before 10-01, never written
  return MESSAGES.map((label) => ({ label, campaign: all.find((c) => c.title === `${event.name}: ${label}` || c.title === `${event.name} — ${label}`) ?? null }));
}

/** Who signed up on the event's page, one per address. */
export async function guestsOf(businessId: number, event: EventLike): Promise<Array<{ name: string | null; email: string }>> {
  if (!event.micrositeId) return [];
  const leads = await getLeadsByMicrosite(businessId, event.micrositeId);
  const seen = new Set<string>();
  const out: Array<{ name: string | null; email: string }> = [];
  for (const l of leads) {
    const e = (l.email ?? "").trim().toLowerCase();
    // parse-only: an address has an @
    if (!e.includes("@") || seen.has(e)) continue;
    seen.add(e);
    out.push({ name: l.name ?? null, email: e });
  }
  return out;
}

const day = (d: Date | string, tz: string) => new Date(d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: tz });

/** One event, as it stands (the old event_status, every line kept; every guest named, rule 1). */
const status: ViewSpec = {
  describe: "one event as it stands: its day, its page and whether it is live, who signed up, and its messages with what has gone",
  one: true,
  example: { say: "how's the open mic night looking?" },
  run: async (businessId, row, _args, ctx) => {
    const event: EventLike = { id: row!.id, name: String(row!.fields.name ?? row!.label), eventDate: (row!.fields.eventDate as string | null) ?? null, micrositeId: (row!.fields.micrositeId as number | null) ?? null };
    // A page that cannot be read is said, never "none linked" (G8, 10-17).
    let pageUnread = false;
    const page = event.micrositeId ? await getMicrositeById(businessId, event.micrositeId).catch((e: unknown) => {
      console.error(`[event status] biz=${businessId} page #${event.micrositeId} could not be read: ${(e as Error)?.message ?? e}`);
      pageUnread = true;
      return null;
    }) : null;
    const [guests, messages] = await Promise.all([guestsOf(businessId, event), messagesOf(businessId, event)]);
    // parse-only: trailing slash on a URL
    const url = page?.slug ? `${(ENV.appUrl || "").replace(/\/$/, "")}/s/${page.slug}` : "";
    return {
      text: [
        `**${event.name}** (event #${event.id})${event.eventDate ? `, ${day(event.eventDate, ctx.tz)}` : ", no date yet"}.`,
        pageUnread ? notDone("Page: could not be read just now.") : page ? `Page: ${page.status === "published" ? "live" : "a draft, not live yet"}${url ? ` at ${url}` : ""}.` : "Page: none linked yet. A landing page made for it (with its event #) takes sign-ups.",
        guests.length ? `Signed up (${guests.length}):\n${guests.map((g) => `- ${g.name ?? g.email} (${g.email})`).join("\n")}` : "Signed up: nobody yet.",
        `Messages:\n${messages.map((m) => `- ${m.label}: ${m.campaign ? `#${m.campaign.id}, ${m.campaign.status === "sent" ? "sent" : m.campaign.status === "scheduled" ? "scheduled" : "a draft"}` : "not drafted"}`).join("\n")}`,
      ].join("\n"),
    };
  },
};

/** The event contract's door entry (records/horizontal.ts registers it): read here, made and changed by its pack. */
export const eventDoor: DoorOverlay = {
  entities: [EVENT.name], madeBy: { by: "tool", tool: "event_promotion_pack" },
  synonyms: ["party", "open house", "launch", "workshop"],
  display: ["name"],
  withhold: { update: "an event is planned, and its day and words changed, by its promotion pack" },
  views: { status },
};
