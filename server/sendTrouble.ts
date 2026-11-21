/**
 * A MESSAGE THAT COULD NOT GO FOR A REASON ON OUR SIDE (Bug 192).
 *
 * With sending switched off on the server, his yes was answered with "TENANT_OPS_LIVE_SEND is
 * not set on this server ... configure TWILIO_ACCOUNT_SID ...". A setting's name is ours to
 * read, never his: he can do nothing with it, and it reads as a fault he caused. He is told
 * what is true and no more: it could not go, it is still held (or nothing went out), and that
 * our team has been told. The setting's name goes to OUR team and to the log, which is who can
 * act on it.
 *
 * "Our team has been told" is said only when the telling reached someone (modelCredit.ts,
 * tellTeam: an email accepted, or a phone that took the push), now or within the last hour.
 * Outside production nobody is told (live.ts) and the sentence is left out; a telling that is
 * still on its way when the reply must go is left out too. Never a claim that is not so.
 */
import { tellTeam } from "./modelCredit";
import { tellsLive } from "./live";

const HOUR_MS = 60 * 60_000;
/** How long his reply waits for the telling before it goes on without the claim. */
const WAIT_MS = 4_000;
/** When our team was last reached about each kind, by this process. */
const reachedAt = new Map<string, number>();

/**
 * Tell our team why nothing could be sent, once an hour for one kind. True when they were
 * reached, now or within the hour. `detail` is for us: it may name a setting. Never throws.
 */
export async function tellTeamCannotSend(kind: string, detail: string, businessId?: number): Promise<boolean> {
  console.error(`[Send] nothing could be sent (${kind})${businessId ? `, account ${businessId}` : ""}: ${detail}`);
  if (!tellsLive()) return false;
  const key = `cannot-send:${kind}`;
  if (Date.now() - (reachedAt.get(key) ?? 0) < HOUR_MS) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const telling = tellTeam(key, "A message could not be sent", `${detail}${businessId ? ` (account ${businessId})` : ""}`, HOUR_MS)
    .then((ok) => { if (ok) reachedAt.set(key, Date.now()); return ok; })
    .catch((e: unknown) => { console.error(`[Send] the team could not be told (${kind}): ${(e as Error)?.message ?? e}`); return false; });
  const told = await Promise.race([telling, new Promise<boolean>((done) => { timer = setTimeout(() => done(false), WAIT_MS); })]);
  if (timer) clearTimeout(timer);
  return told;
}

/**
 * What he is told, after "it could not be sent just now, ": whose fault, what stands now, and
 * that we know (only when we do). No setting's name and no provider's name. No full stop: the
 * caller ends the sentence. Pure.
 */
export function cannotSendWords(told: boolean, after: "held" | "nothing went out"): string {
  return `for a reason on our side, not yours. ${after === "held" ? "It is still held" : "Nothing went out"}${told ? ", and our team has been told" : ""}`;
}

