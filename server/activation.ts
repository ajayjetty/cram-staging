/**
 * GETTING STARTED: CONNECT FIRST, THEN THREE QUICK WINS (New feature 88; the owner, 10-03: "I don't
 * want them to be blind when they launch ... something that makes them feel like they got work
 * done"). Step one is Connections (New feature 84), so the wins run on his own business. Then three
 * wins, each one press that says a sentence and ends in something he can see. A trade gives its
 * own three (`activation` on its module). Each step is ticked from the records, never by a press;
 * the card goes when all are done. Nothing is stored here; no model call.
 *
 * The review request goes to customers only on his yes, as every outside send does. A first one
 * goes to HIS OWN phone on a press, so he sees what a customer gets (the owner's yes, 10-04):
 * textReviewToMe below, his own number only.
 */
import { and, count, eq } from "drizzle-orm";
import { activityLogs, reviewRequests, socialPosts } from "../drizzle/schema";
import type { Activation, ActivationStep } from "../shared/activation";
import { getDb } from "./db";
import { backgroundWriteFailed, optionalRead } from "./notRead";

async function rows(table: typeof reviewRequests | typeof socialPosts, businessId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  return Number((await db.select({ n: count() }).from(table).where(eq(table.businessId, businessId)))[0]?.n ?? 0);
}

/** He has seen the review request on his own phone (New feature 88): the step is done. */
async function previewed(businessId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const [r] = await db.select({ n: count() }).from(activityLogs)
    .where(and(eq(activityLogs.businessId, businessId), eq(activityLogs.action, REVIEW_PREVIEWED)));
  return Number(r?.n ?? 0) > 0;
}

/** Every business's three quick wins. */
export async function sharedWins(businessId: number): Promise<ActivationStep[]> {
  const { assessAccount } = await import("./accountState");
  const flags = (await assessAccount(businessId)).flags;
  return [
    { key: "website", label: "Your website", why: "Built from what it knows about your business; then say one thing to change.", say: "Build my website from what you know about my business", done: !!flags?.hasWebsite },
    { key: "review", label: "Ask for a Google review", why: "See exactly what a customer gets before anyone is asked: text it to your own phone.", say: "Draft a Google review request to my recent customers and show me what they would get", toMe: true, done: (await rows(reviewRequests, businessId)) > 0 || await previewed(businessId) },
    { key: "post", label: "Your first social post", why: "Drafted from your business; change it in your own words.", say: "Draft my first Instagram post about my business", done: (await rows(socialPosts, businessId)) > 0 },
  ];
}

/** Connect first, then the trade's three wins (or every business's). Null once every step is done. Pure apart from the reads handed in. */
export function activationOf(connected: boolean, wins: ActivationStep[]): Activation | null {
  const steps: ActivationStep[] = [
    { key: "connect", label: "Bring in what you already have", why: "Your Google profile, your customer list, your files, your history from another assistant.", go: "/app/settings#set-connections", done: connected },
    ...wins,
  ];
  const doneCount = steps.filter((s) => s.done).length;
  return doneCount === steps.length ? null : { steps, doneCount, total: steps.length };
}

export async function activationFor(businessId: number): Promise<Activation | null> {
  const { connectionsFor } = await import("./connections");
  const connected = (await connectionsFor(businessId)).some((c) => c.state === "connected" || c.state === "some");
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  const mod = moduleById(await moduleForBusiness(businessId) as never);
  const wins = mod?.activation ? await mod.activation(businessId) : await sharedWins(businessId);
  const start = activationOf(connected, wins);
  if (start) return { ...start, phase: "start", title: "Getting started" };
  // THEN THE TRADE'S CORE FLOWS (New feature 93): shown after getting started, until all are finished.
  if (!mod?.coreFlows) return null;
  const flows = await mod.coreFlows(businessId);
  return flowsCard(flows, async () => { await recordActivated(businessId); });
}

/** The core flows as the card, or null when there are none or all are finished (then `whenDone` runs). Pure but for it. */
export async function flowsCard(flows: ActivationStep[], whenDone: () => Promise<void>): Promise<Activation | null> {
  if (!flows.length) return null;
  const doneCount = flows.filter((f) => f.done).length;
  if (doneCount === flows.length) { await whenDone().catch((e) => backgroundWriteFailed("the activation record", e)); return null; }
  return { steps: flows, doneCount, total: flows.length, phase: "flows", title: "Your core work" };
}

export const ACTIVATED = "account_activated";

/**
 * THE ACTIVATION MOMENT, RECORDED FOR US (New feature 93): the first time every core flow of his
 * trade is finished, one activity row (kept for our counts) and a line to our team. Once.
 */
export async function recordActivated(businessId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const [r] = await db.select({ n: count() }).from(activityLogs)
    .where(and(eq(activityLogs.businessId, businessId), eq(activityLogs.action, ACTIVATED)));
  if (Number(r?.n ?? 1) > 0) return false;
  const { insertActivityLog, getBusinessById } = await import("./db");
  await insertActivityLog({ businessId, actorType: "system", action: ACTIVATED, details: "Every core flow of the trade finished: the account is activated" } as never);
  const biz = (await getBusinessById(businessId).catch((e) => optionalRead("the business name for the team note", e))) as { name?: string } | null | undefined;
  const { tellTeam } = await import("./modelCredit");
  await tellTeam(`activated:${businessId}`, `${biz?.name ?? `Account ${businessId}`} is activated`, `${biz?.name ?? `Account ${businessId}`} (account ${businessId}) has finished every core flow of its trade.`, 365 * 86_400_000, { email: false }).catch((e) => backgroundWriteFailed("the activation note to our team", e));
  console.log(`[activation] biz=${businessId} activated: every core flow finished`);
  return true;
}

/** What a preview text to his own phone came to: one plain sentence for him either way. */
export type ToMe = { sent: boolean; say: string };

/**
 * HIS OWN NUMBER, AND NO OTHER (New feature 88's last piece, the owner's yes 10-04). The number a
 * caller is passed to when they want a person (his own line), else the business's phone on file.
 * Read from the business row here and nowhere else: no number from a message reaches this send.
 */
export function ownNumberOf(biz: { humanHandoffPhone?: string | null; phone?: string | null }): string | null {
  const n = (biz.humanHandoffPhone ?? "").trim() || (biz.phone ?? "").trim();
  return n || null;
}

/**
 * THE REVIEW REQUEST, TEXTED TO HIM (New feature 88): the same words and the same review link a
 * customer's email carries, so he sees exactly what they get, on his own phone, before anyone is
 * asked. It goes to his own number only; outside sending is unchanged (customers still only on his
 * yes, by email). Said plainly when there is no number of his, or no texting, or it did not go.
 * Marked on the activity log, so the getting-started step is ticked by it.
 */
export async function textReviewToMe(businessId: number): Promise<ToMe> {
  const { getBusinessById, insertActivityLog } = await import("./db");
  const biz = await getBusinessById(businessId);
  if (!biz) return { sent: false, say: "I could not read your account just now. Nothing was sent." };
  const to = ownNumberOf(biz as never);
  if (!to) return { sent: false, say: "There is no number of yours on file to text. Add the number calls are passed to in Settings, then press again. Nothing was sent." };
  const { composeReviewRequestBody } = await import("./routers/reviewRequests");
  const { personalizeEmail, personalizeVisit } = await import("./sendgrid");
  const { reviewPageUrl } = await import("./reviewLinks");
  const link = reviewPageUrl(biz.id, "google");
  const words = personalizeVisit(personalizeEmail((await composeReviewRequestBody(biz as never, "google")).replace("[REVIEW_LINK]", link), null), undefined);
  // The customer's email always carries the link (its button): so does the preview, whatever the words.
  // parse-only: our own review link (a URL) already in the text
  const body = words.includes(link) ? words : `${words}\n\nLeave a review: ${link}`;
  const { sendSms } = await import("./twilio");
  // Our own claim on it: a press twice in a minute is one text.
  const r = await sendSms(to, `What your customers get (a preview, sent only to you):\n\n${body}`, biz.id, `review-preview-${new Date().toISOString().slice(0, 16)}`);
  if (r.skipped) return { sent: r.already === true, say: r.already ? `It was just texted to ${to}.` : "It is being texted to you now." };
  if (!r.success) return { sent: false, say: `The preview did not go to ${to}: ${r.ourSide ? "texting is not working on our side just now, and our team is told" : r.error ?? "the provider did not take it"}. Nothing went to any customer.` };
  await insertActivityLog({ businessId: biz.id, actorType: "human", action: REVIEW_PREVIEWED, details: `Review request previewed by text to the owner's own number` } as never).catch((e) => backgroundWriteFailed("the review preview log", e));
  return { sent: true, say: `Texted to your number, ${to}: the review request exactly as your customers would get it. Nothing went to any customer.` };
}

/** The activity-log action that ticks the review step when the preview went to him. */
export const REVIEW_PREVIEWED = "review_request_previewed";
