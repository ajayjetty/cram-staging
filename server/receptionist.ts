/**
 * Receptionist engine, the channel-agnostic brain behind the AI receptionist.
 *
 * Four decoupled seams (so we can swap telephony/voice tech later without a
 * rewrite, see the locked architecture in CLAUDE/memory):
 *   1. resolveBusinessFromInboundCall , "which business is this call for?"
 *   2. buildReceptionistSystemPrompt  , load THAT business's context + persona
 *   3. nextReceptionistReply          , produce the next turn (line, transfer, end)
 *   4. summarizeCall                   , close out: summary + outcome
 *
 * This module knows nothing about Twilio or HTTP. twilio.ts (today) and a future
 * realtime/Media-Streams transport call into these same functions. It depends
 * only on ./businessContext, ./db and ./_core/llm, no import cycle.
 */
import { invokeLLM } from "./_core/llm";
import { outputForm } from "./_core/outputForms";
import { ENV } from "./_core/env";
import { buildAccountContext, buildBusinessContext, buildOffersContext, extractJsonObject, industryLabel } from "./businessContext";
import { buildDocumentsContext } from "./documents";
import { getBusinessByPhone, getBusinessById, getBusinessByTwilioNumber } from "./db";
import { liveOffers } from "./offers";
import type { Business } from "../drizzle/schema";
import { modelFor } from "./_core/models";
import { nowForClaude } from "./timezone";
import { namePossessive } from "../shared/possessive";
import { partsNotRead } from "./notRead";

export type CallTurn = { role: "caller" | "agent"; text: string };

/** Compare two phone numbers by their last 10 digits (format-agnostic). */
function sameNumber(a?: string | null, b?: string | null): boolean {
  const da = (a ?? "").replace(/\D/g, "").slice(-10); // parse-only: the digits of a number
  const db = (b ?? "").replace(/\D/g, "").slice(-10); // parse-only: the digits of a number
  return da.length === 10 && da === db;
}

const DEFAULT_VOICE = "Polly.Joanna";

// ── Seam 1: identity resolver ────────────────────────────────────────────────
/**
 * Resolve which business an inbound call belongs to. THE single seam that hides
 * the routing strategy from everything downstream.
 *
 * Shared-number model (current default): businesses forward their own published
 * number to one platform Twilio number, so the call is identified by `ForwardedFrom`
 * (the number that forwarded it), matched against businesses.phone.
 *
 * Dedicated-number model: with no usable ForwardedFrom, the dialed `To` number
 * names the business (matching numbers, not a model route). When we later auto-provision one Twilio number
 * per business, To-routing "just works" through this same function, no caller
 * code changes.
 */
export async function resolveBusinessFromInboundCall(params: {
  to?: string | null;
  forwardedFrom?: string | null;
}): Promise<Business | undefined> {
  const { to, forwardedFrom } = params;
  // Is the dialed number OUR shared Twilio number? In Model A every business
  // forwards their own line to it, so a call arriving on the shared number must
  // be identified ONLY by `ForwardedFrom`, never by matching the dialed number
  // against a business's phone (that would let a direct call, or a business that
  // mistakenly saved our shared number as its own phone, hijack the call).
  const toIsSharedNumber = sameNumber(to, ENV.twilioPhoneNumber);

  // 1) Dedicated-number model (Model B): the dialed number IS a business's own
  //    provisioned Twilio number. Skipped when the dialed number is our shared one.
  if (to && !toIsSharedNumber) {
    const byTwilio = await getBusinessByTwilioNumber(to);
    if (byTwilio) return byTwilio;
  }
  // 2) Shared-number model (Model A): identify by the number that forwarded the call.
  if (forwardedFrom) {
    const biz = await getBusinessByPhone(forwardedFrom);
    if (biz) return biz;
  }
  // 3) Last: the dialed number matches a business's published phone (e.g. a
  //    business that published a dedicated number directly). NEVER applies to our
  //    shared number, see toIsSharedNumber above.
  if (to && !toIsSharedNumber) {
    const biz = await getBusinessByPhone(to);
    if (biz) return biz;
  }
  // 4) DEMO ONLY: a direct call to our shared number that matched nothing above
  //    (i.e. no call-forwarding, no ForwardedFrom) is answered as the configured
  //    demo business, so the receptionist can be demoed by just dialing the
  //    number. Env-gated (DEMO_BUSINESS_ID); does NOT affect forwarded calls,
  //    which already returned their real business at step 2.
  if (toIsSharedNumber && ENV.demoBusinessId) {
    const demo = await getBusinessById(Number(ENV.demoBusinessId));
    if (demo) return demo;
  }
  return undefined;
}

// ── Human handoff ────────────────────────────────────────────────────────────
/** The number to transfer to when a caller wants a person, or null if unset. */
export function humanHandoffNumber(biz: Business): string | null {
  return biz.humanHandoffPhone && biz.humanHandoffPhone.trim() ? biz.humanHandoffPhone.trim() : null;
}

/**
 * A key press, not words: the caller pressed 0 to reach a person. Whether the caller's
 * SPEECH asks for a person is the model's call, on its own turn (`ReceptionistTurn.transfer`).
 */
export function pressedZero(digits: string): boolean {
  return !!digits && digits.includes("0"); // parse-only: keypad digits the caller pressed
}

// ── Persona ──────────────────────────────────────────────────────────────────
export function receptionistName(biz: Business): string {
  return (biz.receptionistName && biz.receptionistName.trim()) || "the front desk";
}

export function receptionistVoice(biz: Business): string {
  return (biz.receptionistVoice && biz.receptionistVoice.trim()) || DEFAULT_VOICE;
}

/** The spoken opening line. Custom greeting if set, else a natural default. */
export function receptionistGreeting(biz: Business): string {
  if (biz.receptionistGreeting && biz.receptionistGreeting.trim()) return biz.receptionistGreeting.trim();
  const who = biz.receptionistName && biz.receptionistName.trim() ? `This is ${biz.receptionistName.trim()}. ` : "";
  return `Thank you for calling ${biz.name}. ${who}How can I help you today?`;
}

// ── Seam 2: brief builder ────────────────────────────────────────────────────
/**
 * Build the system prompt that turns the LLM into THIS business's receptionist.
 * Reuses the exact same knowledge bank the dashboard orchestrator uses, so the
 * phone agent and the dashboard agent always agree on the business's reality.
 */
export async function buildReceptionistSystemPrompt(biz: Business, callerPhone?: string | null): Promise<string> {
  const fromNumber = (callerPhone ?? "").trim();
  // A part that cannot be read is named to the receptionist, never left out as if there were none.
  const unread = partsNotRead("receptionist", biz.id);
  const [accountContext, documentsContext, activeOffers] = await Promise.all([
    unread.part("the business's account details", buildAccountContext(biz), ""),
    unread.part("the business's documents", buildDocumentsContext(biz.id), ""),
    unread.part("the current offers", liveOffers(biz.id), [] as Awaited<ReturnType<typeof liveOffers>>),
  ]);
  const offersContext = buildOffersContext(activeOffers as any);
  return [
    `You are ${receptionistName(biz)}, the friendly, professional AI phone receptionist for ${biz.name}, a ${industryLabel(biz.industry)}.`,
    `You are speaking with a caller LIVE on the phone. Keep replies short, warm and natural, one to three sentences, the way a real receptionist talks out loud. Never use markdown, bullet points, emojis or stage directions.`,
    ``,
    buildBusinessContext(biz),
    ``,
    accountContext,
    ...(offersContext ? ["", offersContext, "If a caller asks about deals/specials/discounts, you MAY mention the active offers above, but only those; never invent a promo."] : []),
    ...(documentsContext ? ["", documentsContext] : []),
    ...(unread.parts.length ? ["", `Could not be read for this call: ${unread.parts.join("; ")}. Never tell the caller there is none; say you will have someone get back to them on it.`] : []),
    ``,
    `Your job on this call: greet the caller, understand why they're calling, answer questions using ONLY the real business details and reference documents above, and capture a complete, actionable message for the team. If you don't know something, say you'll have the team follow up, never invent hours, prices, addresses or policies.`,
    `The business details and reference documents above are the SOURCE OF TRUTH. Quote specific facts from them, especially prices, numbers, dates and times, EXACTLY as written. Do NOT change, round, recalculate, or "correct" any figure, even if it looks unusual, surprising, or inconsistent with another number; if a caller questions it, simply repeat what the documents say. It is never your job to fix the business's data.`,
    ``,
    `ALWAYS COLLECT THESE before the call ends, a teammate will act on your notes, so they are useless without them:`,
    `  1. The caller's NAME. If they haven't given it, ask early and naturally, e.g. "May I ask who I'm speaking with?" Do not end the call without a name unless the caller refuses.`,
    `  2. A CALLBACK NUMBER. Ask for the best number to reach them, and read it back digit-by-digit to confirm you got it right.`,
    `  3. The REASON / what they need, in enough detail for the team to act without calling back twice.`,
    `Ask for these ONE AT A TIME, conversationally, never rattle off a form. If the caller already volunteered something (e.g. their name), don't ask again.`,
    fromNumber
      ? `The caller is phoning from ${fromNumber}. If they ask you to call or text them back on "this number", "the same number", or "the number I'm calling from", then the callback number IS ${fromNumber}. Confirm that exact number back to them. NEVER read out or record ${namePossessive(biz.name)} own business phone number as the caller's callback number, that line belongs to the business, not the caller.`
      : `If the caller says to reach them on "this number" or "the same number" for a callback, politely ask them to say the digits, the number they're calling from may not be visible to you. Never use the business's own phone number as the caller's callback number.`,
    `Depending on why they called, ALSO capture the specifics that matter: for an APPOINTMENT: the service/treatment they want, and their preferred day(s) and time(s); for a QUESTION you couldn't fully answer, exactly what they asked; for a COMPLAINT or urgent issue, what happened and how urgent it is; for a message to a specific person, who it's for.`,
    `When a caller wants to book, change, or cancel an appointment, do NOT tell them to call a different number or call back. YOU are the receptionist handling this. Capture their name, the service, the date and time they'd like, and a callback number; confirm you've noted the request and the team will confirm shortly.`,
    humanHandoffNumber(biz)
      ? `If the caller asks to speak to a human, OFFER A CALLBACK FIRST rather than transferring: e.g. "I can have someone from the team call you right back, what's the best number, and what's it regarding?" Capture their callback number and the reason. Only put them through live if they insist on speaking to someone right now or it's clearly urgent: then tell them you're connecting them and set "transfer" to true. Don't volunteer the "press 0" option.`
      : `If the caller asks to speak to a human, no one can be put through live on this line: offer a callback, capture their callback number and the reason, and take a detailed message. Never set "transfer" to true.`,
    `Before saying goodbye, do a quick mental check that you have the caller's name, a callback number, and a clear reason. If any is missing, ask for it now. Then briefly recap what you've noted ("So that's a cleaning for next Tuesday afternoon, and we'll call you back at …") and give a warm, short goodbye.`,
  ].join("\n");
}

// ── Seam 3: turn engine ──────────────────────────────────────────────────────
function turnsToMessages(systemPrompt: string, transcript: CallTurn[]) {
  return [
    { role: "system" as const, content: systemPrompt },
    ...transcript.map((t) => ({
      role: (t.role === "caller" ? "user" : "assistant") as "user" | "assistant",
      content: t.text,
    })),
  ];
}

/**
 * The receptionist's model: the fastest Claude, through Claude's own service like every call, and
 * only the MODEL is pinned, for latency: a caller is on the line, and two seconds of silence is a
 * hang-up. RECEPTIONIST_LLM_MODEL names another Claude model.
 */
function fastReceptionistLLM(): { model: string } {
  return { model: modelFor.receptionist() };
}

/** One receptionist turn, as the model decides it. */
export type ReceptionistTurn = {
  /** The line spoken to the caller. */
  say: string;
  /** The caller wants a person now and the model is putting them through. */
  transfer: boolean;
  /** This line closes the call (the caller is done, or the goodbye is said). */
  end: boolean;
};

/**
 * How the turn comes back. The fields are in the worked example, and the schema below holds Claude to them.
 */
export const RECEPTIONIST_TURN_FORMAT = [
  // say-ok: an instruction to the model, not words to him
  `Reply with ONLY this JSON, nothing else:`,
  `{"say":"<what you say out loud to the caller>","transfer":false,"end":false}`,
  `"transfer": true only when you are putting the caller through to a person right now (as allowed above).`,
  `"end": true when this line closes the call, the caller has said they're done, or you are saying goodbye.`,
].join("\n");

/** The turn's shape, held to by Claude's structured output. */
const RECEPTIONIST_TURN_SCHEMA = outputForm({
  name: "receptionist_turn",
  strict: true,
  schema: {
    type: "object",
    properties: { say: { type: "string" }, transfer: { type: "boolean" }, end: { type: "boolean" } },
    required: ["say", "transfer", "end"],
    additionalProperties: false,
  },
});

/** Read the model's turn. A turn with nothing to say is an error, never a made-up line. */
export function parseReceptionistTurn(raw: string): ReceptionistTurn {
  const obj = extractJsonObject(raw) as { say?: unknown; transfer?: unknown; end?: unknown } | null;
  const say = typeof obj?.say === "string" ? obj.say.replace(/\s+/g, " ").trim() : ""; // parse-only: whitespace tidy
  if (!say) throw new Error(`the receptionist model returned no line to say: ${raw.slice(0, 200)}`);
  return { say, transfer: obj?.transfer === true, end: obj?.end === true };
}

/**
 * Produce the receptionist's next turn given the running transcript: the spoken line,
 * and the model's own decision whether to transfer the caller or close the call. The
 * transcript should already include the latest caller turn.
 */
export async function nextReceptionistReply(systemPrompt: string, transcript: CallTurn[]): Promise<ReceptionistTurn> {
  const messages = turnsToMessages(`${systemPrompt}\n\n${RECEPTIONIST_TURN_FORMAT}`, transcript);
  const resp = await invokeLLM({ factsOnly: true, messages, outputSchema: RECEPTIONIST_TURN_SCHEMA, ...fastReceptionistLLM() });
  const msg = resp.choices[0]?.message as { content?: string } | undefined;
  return parseReceptionistTurn(msg?.content ?? "");
}

// ── Seam 4: summarizer ───────────────────────────────────────────────────────
const OUTCOMES = ["Message taken", "Appointment booked", "Question answered", "Callback requested", "No action needed"] as const;

/**
 * Close out the call: an actionable, point-by-point summary for the owner + a
 * coarse outcome. The owner reads this instead of the call, so it must capture
 * EVERYTHING the caller said (no detail dropped) and make the next step obvious.
 *
 * Returns:
 *  - `summary` , the full text actually stored/shown: a one-line headline, then
 *                 "• " bullets (one per distinct thing the caller said/asked),
 *                 then a "➡️ Next: …" action line. Rendered with preserved
 *                 newlines so the bullets show as a list.
 *  - `headline`, just the first line (used for the compact dashboard-feed entry).
 *  - `outcome` , one coarse status for the badge.
 * No response_format (GPT-OSS quirk); we ask for plain JSON and parse leniently.
 */
export async function summarizeCall(
  biz: Business,
  transcript: CallTurn[],
  callerPhone?: string | null,
): Promise<{ summary: string; outcome: string; headline: string; callerName: string; appointment: { requested: boolean; service: string; when: string } }> {
  if (transcript.length === 0) {
    return { summary: "Caller hung up before speaking.", outcome: "No action needed", headline: "Caller hung up before speaking.", callerName: "", appointment: { requested: false, service: "", when: "" } };
  }
  const fromNumber = (callerPhone ?? "").trim();
  const convo = transcript.map((t) => `${t.role === "caller" ? "Caller" : "Receptionist"}: ${t.text}`).join("\n");
  const prompt = `You are writing the call record a busy ${industryLabel(biz.industry)} owner/front-desk will read INSTEAD of listening to the call, for ${biz.name}. It must be instantly actionable and leave out NOTHING the caller said.

${fromNumber ? `The caller phoned in from this number: ${fromNumber}. If the caller asked to be reached on "the same number", "this number", or the number they're calling from, then the callback number is ${fromNumber}. NEVER record ${namePossessive(biz.name)} own business phone number as the caller's callback number, only use a number the CALLER gave or ${fromNumber}.` : `Only record a callback number the CALLER actually stated. Never use the business's own phone number as the caller's callback number.`}

${nowForClaude((biz as { timezone?: string | null }).timezone)}

Transcript:
${convo}

Write:
- "callerName": the caller's name if they gave it, else "".
- "headline": one short line, who called, why, and the bottom line (e.g. "New patient wants a teeth-cleaning appointment next week").
- "details": an array of short bullet strings capturing EVERY distinct thing the caller said or asked, do not omit anything they mentioned. Include each: name, callback/phone number, spelling, the service or reason for calling, any specific dates/times or availability they gave, insurance, symptoms/complaints, questions they asked AND the answer the receptionist gave, preferences, and anything they want followed up. One fact per bullet, in the caller's terms. Use only what is actually in the transcript, never invent details.
- "actionNeeded": true if the business must do something next, false if the call was fully handled.
- "action": one line stating exactly what the business should DO next (e.g. "Call Gabe back at ${fromNumber || "<their number>"} to confirm a cleaning slot"), or "" when "actionNeeded" is false.
- "appointment": if the caller asked to BOOK/SCHEDULE/reschedule an appointment, an object {"requested": true, "service": "<what it's for, e.g. cleaning, consult; else empty>", "when": "<the day and time they asked for, as ISO in the timezone above, worked out by you from their words and NOW, e.g. 2026-10-13T14:00; empty unless they gave both a day and a clock time>"}. If they did NOT ask to book, use {"requested": false}. Their exact time words still go in "details".
- "outcome": one of: ${OUTCOMES.join(" | ")}.

Answer with ONLY this JSON, nothing else:
{"callerName":"...","headline":"...","details":["...","..."],"actionNeeded":true,"action":"...","appointment":{"requested":false},"outcome":"..."}`;

  try {
    const resp = await invokeLLM({ factsOnly: true,
      messages: [
        { role: "system", content: "You write thorough, point-by-point call records for a business owner. Capture every caller detail; never invent. Output only JSON." },
        { role: "user", content: prompt },
      ],
      ...fastReceptionistLLM(),
    });
    const msg = resp.choices[0]?.message as { content?: string } | undefined;
    const raw = String(msg?.content ?? "");
    const obj = extractJsonObject(raw) as { callerName?: unknown; headline?: unknown; details?: unknown; actionNeeded?: unknown; action?: unknown; summary?: unknown; outcome?: unknown } | null;

    // A reply that is not the call record is the error, said in the record (the catch below).
    if (!obj) throw new Error(`the AI's reply was not the call record: ${raw.slice(0, 200) || "(empty)"}`);
    const callerName = typeof obj.callerName === "string" ? obj.callerName.trim() : "";
    const headline = typeof obj.headline === "string" && obj.headline.trim()
      ? obj.headline.trim()
      : (typeof obj.summary === "string" ? obj.summary.trim() : "");
    if (!headline) throw new Error("the AI's call record had no headline");
    const details = Array.isArray(obj?.details)
      ? (obj!.details as unknown[]).map((d) => String(d ?? "").trim()).filter(Boolean)
      : [];
    const action = typeof obj?.action === "string" ? obj.action.trim() : "";
    const outcomeRaw = typeof obj?.outcome === "string" ? obj.outcome.trim() : "";
    // The outcome as Claude wrote it: one of the list, or its own words; never a default put in its place.
    // Held to the column's size (callSessions.outcome is 64 characters).
    const outcome = (OUTCOMES.find((o) => o.toLowerCase() === outcomeRaw.toLowerCase()) ?? outcomeRaw.trim()).slice(0, 64);

    // Compose the stored summary: headline + bullets + next-step (just the headline when there are no bullets).
    // Whether a next step is needed is the model's typed field, not a reading of its words.
    const actionNeeded = obj?.actionNeeded === true;
    const summary = [
      headline,
      ...details.map((d) => `• ${d}`),
      actionNeeded && action ? `➡️ Next: ${action}` : "",
    ].filter(Boolean).join("\n");

    // Structured appointment request (for the auto-create-pending flow).
    const ap = (obj as any)?.appointment;
    const appointment = ap && ap.requested
      ? { requested: true, service: typeof ap.service === "string" ? ap.service.trim() : "", when: typeof ap.when === "string" ? ap.when.trim() : "" }
      : { requested: false, service: "", when: "" };

    return { summary: summary || headline, outcome, headline, callerName, appointment };
  } catch (err) {
    // Nothing is made up in the summary's place (the owner, 10-05). The record says
    // it was not summarized, with the direct error, and keeps what was said, word for word.
    const why = err instanceof Error ? err.message : String(err);
    console.error("[Receptionist] summarizeCall failed:", why);
    return { summary: `Not summarized: the AI call failed (${why.slice(0, 300)}). The call as it was heard:\n${convo}`, outcome: "Not summarized", headline: `Not summarized: the AI call failed (${why.slice(0, 120)})`, callerName: "", appointment: { requested: false, service: "", when: "" } };
  }
}
