/**
 * WHO HIS EMAILS ARE SIGNED AS, ASKED ONCE (L133, the owner's choice 10-23: "ask every business once before its first email: show who it
 * is signed as and where to change it in Settings"). The one rule every email send path asks (heldSend.ts sendDraft, sendDoor.ts):
 *  - confirmed (businesses.senderConfirmedAt): it goes;
 *  - shown to him before (senderAskedAt: at a hold, or at a send that waited for it): this yes of his confirms it, and it goes;
 *  - never shown: nothing goes; the name and reply address are said with where to change them, and his next yes sends it.
 * A save of his Settings confirms it too (routers.ts business.update). By typed columns only; nothing is read for its meaning.
 */
import { eq } from "drizzle-orm";
import { businesses } from "../drizzle/schema";
import { getDb } from "./db";

/** Where he changes them, in his words (rule 9: no path on screen): the business fields of Settings, web and phone. */
export const SENDER_SETTINGS = "Settings, under your business name and email (in the menu on the web and on the phone)";

type Sender = { name: string | null; email: string | null; askedAt: Date | null; confirmedAt: Date | null };
async function senderOf(businessId: number): Promise<Sender> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [b] = await db.select({ name: businesses.name, email: businesses.email, askedAt: businesses.senderAskedAt, confirmedAt: businesses.senderConfirmedAt }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!b) throw new Error("the business could not be read");
  return b as Sender;
}

/** His emails' sender in his words, and where to change it. Pure. */
export function senderSaid(s: { name: string | null; email: string | null }): string {
  const name = (s.name ?? "").trim(), email = (s.email ?? "").trim();
  return `Your emails are signed as ${name ? `"${name}"` : "no business name yet"}, and replies go to ${email || "no email yet"}. To change them, open ${SENDER_SETTINGS}.`;
}

/** At a hold: the sender, said once, when not confirmed yet (and marked as shown); "" once confirmed. */
export async function senderAtHold(businessId: number): Promise<string> {
  const s = await senderOf(businessId);
  if (s.confirmedAt) return "";
  if (!s.askedAt) await mark(businessId, { senderAskedAt: new Date() });
  return `Before your first email goes: ${senderSaid(s)} Your yes to send confirms them.`;
}

/** At a send, the one gate: go (confirming, when it was shown before), or not yet, with the sender said. */
export async function senderAtSend(businessId: number): Promise<{ go: true } | { go: false; reason: string }> {
  const s = await senderOf(businessId);
  if (s.confirmedAt) return { go: true };
  if (s.askedAt) { await mark(businessId, { senderConfirmedAt: new Date() }); return { go: true }; }
  await mark(businessId, { senderAskedAt: new Date() });
  return { go: false, reason: `before your first email goes, check who it is from. ${senderSaid(s)} Say send it again and it goes` };
}

/** A save of his Settings confirms them (he looked at them there). */
export async function senderConfirmedBySettings(businessId: number): Promise<void> {
  await mark(businessId, { senderConfirmedAt: new Date() });
}

async function mark(businessId: number, set: { senderAskedAt?: Date; senderConfirmedAt?: Date }): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(businesses).set(set as never).where(eq(businesses.id, businessId));
}
