/**
 * Twilio integration for Cram, conversational AI receptionist.
 *
 * Inbound flow (turn-based, works on the current stack, upgradeable to Media
 * Streams later behind the same engine seams in receptionist.ts):
 *   POST /api/twilio/voice       → resolve business, greet, open a <Gather speech>
 *   POST /api/twilio/voice/turn  → each caller utterance: engine replies, re-gather
 *   POST /api/twilio/voice/status→ finalize (summary + outcome) if not already done
 *
 * Routing uses ForwardedFrom (shared-number + call-forwarding model) with a fall
 * back to the dialed number, all hidden inside resolveBusinessFromInboundCall.
 */
import { withBusinessScopeIf } from "./tenant";
import { Request, Response } from "express";
import twilio from "twilio";
import { ENV } from "./_core/env";
import { claimBoth, settleSend, skippedOutcome } from "./sendLedger";
import { toE164 } from "./phoneFormat";
import {
  createCallSession,
  getCallSessionBySid,
  getBusinessById,
  insertCallLog,
  insertFeedItem,
  updateCallLog,
  updateCallSession,
} from "./db";
import {
  buildReceptionistSystemPrompt,
  humanHandoffNumber,
  nextReceptionistReply,
  receptionistGreeting,
  receptionistVoice,
  resolveBusinessFromInboundCall,
  pressedZero,
  summarizeCall,
  type CallTurn,
  type ReceptionistTurn,
} from "./receptionist";
import { bookAppointment } from "./routers/appointments";
import { readDayTime, safeZone, hasZone } from "./timezone";

// Lazy-init Twilio client so the server starts even without credentials
let _client: ReturnType<typeof twilio> | null = null;
function getTwilioClient() {
  if (!_client && ENV.twilioAccountSid && ENV.twilioAuthToken) {
    _client = twilio(ENV.twilioAccountSid, ENV.twilioAuthToken);
  }
  return _client;
}

const DEFAULT_VOICE = "Polly.Joanna";
const MAX_TURNS = 8; // safety cap so a call can't loop forever

/**
 * Public base URL to send Twilio back to for the next turn. We derive it from the
 * request host Twilio ACTUALLY reached us on (via the proxy's forwarded headers),
 * so the multi-turn <Gather action> always points back at THIS server. This makes
 * the conversation robust to a misconfigured PUBLIC_URL, the classic failure
 * where the greeting plays but every turn after it 404s because the action URL
 * pointed at a stale ngrok/host. PUBLIC_URL is used only when the request names no host.
 */
function baseUrlFromReq(req: Request): string {
  const h = (req?.headers ?? {}) as Record<string, string | undefined>;
  const proto = ((h["x-forwarded-proto"] as string) || "").split(",")[0].trim() || (req?.secure ? "https" : "http");
  const host = ((h["x-forwarded-host"] || h["host"] || "") as string).split(",")[0].trim();
  if (host) return `${proto}://${host}`;
  // parse-only: trailing slash on a URL
  return ENV.publicUrl.replace(/\/$/, "");
}
function turnUrl(req: Request): string {
  return `${baseUrlFromReq(req)}/api/twilio/voice/turn`;
}

/**
 * Attach a <Gather> that accepts speech OR a keypad digit (so "press 0 for a
 * person" works) and posts the caller's next turn to /turn.
 */
function gatherSpeech(twiml: InstanceType<typeof twilio.twiml.VoiceResponse>, voice: string, sayText: string, req: Request) {
  const gather = twiml.gather({
    input: ["speech", "dtmf"],
    speechTimeout: "auto",
    action: turnUrl(req),
    method: "POST",
    actionOnEmptyResult: true, // silence still posts to /turn so we can close gracefully
  });
  gather.say({ voice: voice as never }, sayText);
}

function readTranscript(session: { transcript: unknown } | undefined): CallTurn[] {
  const t = session?.transcript;
  return Array.isArray(t) ? (t as CallTurn[]) : [];
}

/**
 * POST /api/twilio/voice
 * Twilio calls this when a (forwarded) call reaches the shared number.
 */
export async function handleIncomingCall(req: Request, res: Response) {
  const callSid = req.body?.CallSid as string;
  const callerPhone = req.body?.From as string;
  const toPhone = req.body?.To as string;
  const forwardedFrom = (req.body?.ForwardedFrom as string) || "";

  console.log(`[Twilio Voice] Incoming ${callSid} from ${callerPhone} to ${toPhone} forwardedFrom=${forwardedFrom || "n/a"}`);

  const VoiceResponse = twilio.twiml.VoiceResponse;
  const twiml = new VoiceResponse();

  // Which business the number belongs to, read or the call is refused: a read that failed is never taken as an unknown
  // number, which would take the caller's message where no owner sees it.
  let biz: Awaited<ReturnType<typeof resolveBusinessFromInboundCall>>;
  try { biz = await resolveBusinessFromInboundCall({ to: toPhone, forwardedFrom }); } catch (e) {
    console.error(`[Twilio Voice] ${callSid}: could not read which business ${toPhone} belongs to: ${(e as Error)?.message}`);
    res.status(503).send("could not read the business for this number");
    return;
  }
  const voice = biz ? receptionistVoice(biz) : DEFAULT_VOICE;
  const greeting = biz
    ? receptionistGreeting(biz)
    // say-ok: words to a caller
    : "Thank you for calling. I'm the AI receptionist. May I take a message, please tell me your name, number, and how we can help?";
  return withBusinessScopeIf(biz?.id, async () => {

  // Persist the call session (greeting is the agent's first turn so the model
  // knows it already greeted). businessId may be null for an unknown number.
  try {
    await createCallSession({
      twilioCallSid: callSid,
      businessId: biz?.id ?? null,
      direction: "inbound",
      callerPhone,
      forwardedFrom: forwardedFrom || null,
      toNumber: toPhone || null,
      status: "active",
      transcript: [{ role: "agent", text: greeting }] as CallTurn[],
      turnCount: 0,
    });
    // Mirror into the dashboard-facing call log (needs a real businessId).
    if (biz) {
      await insertCallLog({
        businessId: biz.id,
        callerPhone,
        twilioCallSid: callSid,
        actionTaken: "In progress, AI receptionist on the line",
      });
    }
  } catch (err) {
    console.warn("[Twilio Voice] Could not persist call session:", err);
  }

  gatherSpeech(twiml, voice, greeting, req);
  res.type("text/xml").send(twiml.toString());
  });
}

/**
 * POST /api/twilio/voice/turn
 * One conversational turn: take the caller's speech, produce the receptionist's
 * reply, and either continue (re-gather) or close out the call.
 */
export async function handleVoiceTurn(req: Request, res: Response) {
  const callSid = req.body?.CallSid as string;
  const speech = ((req.body?.SpeechResult as string) || "").trim();
  const digits = ((req.body?.Digits as string) || "").trim();

  const VoiceResponse = twilio.twiml.VoiceResponse;
  const twiml = new VoiceResponse();

  const session = await getCallSessionBySid(callSid);
  if (!session) {
    twiml.say({ voice: DEFAULT_VOICE as never }, "Sorry, something went wrong on our end. Please call back. Goodbye.");
    twiml.hangup();
    return res.type("text/xml").send(twiml.toString());
  }

  const biz = session.businessId ? await getBusinessById(session.businessId) : undefined;
  return withBusinessScopeIf(session.businessId, async () => {
  const voice = biz ? receptionistVoice(biz) : DEFAULT_VOICE;
  const transcript = readTranscript(session);
  const turnCount = (session.turnCount ?? 0) + 1;

  // Put the caller through to the business's human line: <Say> the line, then <Dial>.
  const putThrough = async (handoff: string, line: string) => {
    twiml.say({ voice: voice as never }, line);
    // callerId = our Twilio number (owned), so the dial is allowed; the human
    // line must differ from the forwarded business number to avoid a loop.
    const dial = twiml.dial({ callerId: ENV.twilioPhoneNumber || undefined, timeout: 25 });
    dial.number(handoff);
    transcript.push({ role: "agent", text: "Transferring the caller to a team member." });
    await updateCallSession(callSid, { transcript, turnCount, status: "completed", outcome: "Transferred to human" });
    if (session.businessId) {
      await updateCallLog(callSid, { summary: "Caller asked for a person; transferred to a team member.", actionTaken: "Transferred to human" });
      await insertFeedItem({
        businessId: session.businessId,
        feedType: "call_summary",
        agentType: "receptionist",
        content: `📞 Call from ${session.callerPhone ? session.callerPhone : "a number not on file"}: transferred to a team member on request.`, // Rule 4
        metadata: { callSid, outcome: "Transferred to human", callerPhone: session.callerPhone },
      });
    }
    return res.type("text/xml").send(twiml.toString());
  };

  // The caller pressed 0, a key press, not words. Whether SPEECH asks for a person is
  // the model's decision on its own turn below (turn.transfer).
  if (pressedZero(digits)) {
    const handoff = biz ? humanHandoffNumber(biz) : null;
    transcript.push({ role: "caller", text: `[pressed ${digits}]` });
    if (handoff) return putThrough(handoff, "Sure, connecting you to a team member now. One moment.");
    // No handoff number configured, take a message instead.
    const msg = "I'm sorry, no one's free to take the call directly right now, but I can take a detailed message and have someone call you back. What's it regarding?";
    transcript.push({ role: "agent", text: msg });
    await updateCallSession(callSid, { transcript, turnCount });
    gatherSpeech(twiml, voice, msg, req);
    return res.type("text/xml").send(twiml.toString());
  }

  // Caller said nothing.
  if (!speech) {
    const hasCallerSpoken = transcript.some((t) => t.role === "caller");
    if (hasCallerSpoken || turnCount >= MAX_TURNS) {
      // They're done (or we've hit the cap), close politely and finalize.
      const bye = "Thanks for calling. I've noted everything and the team will follow up. Have a great day!";
      twiml.say({ voice: voice as never }, bye);
      twiml.hangup();
      res.type("text/xml").send(twiml.toString());
      void finalizeCall(callSid); // background — don't block the TwiML response
      return;
    }
    // First-prompt silence: reprompt once.
    await updateCallSession(callSid, { turnCount });
    gatherSpeech(twiml, voice, "Sorry, I didn't quite catch that. How can I help you today?", req);
    return res.type("text/xml").send(twiml.toString());
  }

  // Record the caller's turn.
  transcript.push({ role: "caller", text: speech });

  // Produce the receptionist's turn using THIS business's context. The model decides the
  // line, whether to put the caller through, and whether this line closes the call.
  let turn: ReceptionistTurn;
  try {
    const systemPrompt = biz
      ? await buildReceptionistSystemPrompt(biz, session.callerPhone)
      : "You are a friendly AI receptionist taking a message because we could not identify the business. Be brief and warm. Collect the caller's name, callback number, and reason for calling, then thank them.";
    turn = await nextReceptionistReply(systemPrompt, transcript);
  } catch (err) {
    console.error("[Twilio Turn] reply generation failed:", err);
    turn = { say: "I'm sorry, I'm having a little trouble. Let me take your name and number and have the team call you back.", transfer: false, end: false };
  }
  const reply = turn.say;
  transcript.push({ role: "agent", text: reply });

  const handoff = turn.transfer && biz ? humanHandoffNumber(biz) : null;
  if (handoff) return putThrough(handoff, reply);

  const ending = turn.end || turnCount >= MAX_TURNS;

  await updateCallSession(callSid, { transcript, turnCount });

  if (ending) {
    twiml.say({ voice: voice as never }, reply);
    twiml.hangup();
    res.type("text/xml").send(twiml.toString());
    void finalizeCall(callSid);
    return;
  }

  gatherSpeech(twiml, voice, reply, req);
  res.type("text/xml").send(twiml.toString());
  });
}

/**
 * Summarize the call and write the owner-facing records. Idempotent: safe to call
 * from both the closing turn and the status callback (whichever happens first).
 */
/** Last 10 digits, for comparing phone numbers regardless of formatting. */
function phoneDigits(s?: string | null): string {
  // parse-only: phone digits
  return (s ?? "").replace(/\D/g, "").slice(-10);
}

async function finalizeCall(callSid: string) {
  try {
    const session = await getCallSessionBySid(callSid);
    if (!session || session.status === "completed") return;
    return withBusinessScopeIf(session.businessId, async () => {

    const transcript = readTranscript(session);
    const biz = session.businessId ? await getBusinessById(session.businessId) : undefined;

    // Zero conversation turns = the caller hung up during the greeting (or it was an
    // after-hours / abandoned call) → treat as a MISSED call and text them back so
    // the lead isn't lost. (The dedup guard above means this fires at most once.)
    if (session.turnCount === 0) {
      const callerPhone = session.callerPhone?.trim();
      const ownNumber = !!biz?.phone && !!callerPhone && phoneDigits(biz.phone) === phoneDigits(callerPhone);
      let note = `📞 Missed call${callerPhone ? ` from ${callerPhone}` : ""}.`;
      if (biz && callerPhone && !ownNumber && isTwilioConfigured()) {
        const text = `Hi! This is ${biz.name}, sorry we missed your call. How can we help? Reply here and we'll get right back to you.`;
        // THROUGH THE ONE SEND DOOR (G3.14c, rule 6): the yes is the call itself (his line, connected to us, rang and was
        // not answered), typed; the door leaves out a caller who asked not to be texted. ONE TEXT PER CALL (Bug 170): the
        // text is claimed under the call itself, so the second of two status callbacks for one call stands down. A ledger
        // that could not be checked sends nothing (the door's rule for every text): said on Today, never sent unchecked.
        const { sendToContacts } = await import("./sendDoor");
        const out = await sendToContacts({ id: biz.id, name: biz.name, email: biz.email }, {
          approval: { by: "called_in", callSid }, channel: "sms", to: [{ to: callerPhone }],
          compose: { text: () => text, plain: true }, occasion: missedCallOccasion(callSid),
        });
        const r = out.tries[0];
        // The other callback for this same call has it: one text, one line on Today.
        if (r?.skipped) return;
        note = r?.success
          ? `📲 Missed call from ${callerPhone}, texted them an auto-reply to follow up.`
          : `📞 Missed call from ${callerPhone}, couldn't auto-text (${out.refused ?? (out.notConfigured ? TEXT_CANNOT_GO : r?.unchecked ? "whether it had already gone could not be checked, so it was not sent" : r?.error ?? "may be a landline")}).`;
      }
      await updateCallSession(callSid, { status: "completed", summary: "Missed call, no conversation.", outcome: "Missed call" });
      if (session.businessId) {
        await updateCallLog(callSid, { summary: "Missed call", actionTaken: "Missed, auto-texted" });
        await insertFeedItem({
          businessId: session.businessId, feedType: "call_summary", agentType: "receptionist",
          content: note, metadata: { callSid, outcome: "missed", callerPhone },
        });
      }
      console.log(`[Twilio] Finalized ${callSid}: missed call`);
      return;
    }

    const { summary, outcome, headline, callerName, appointment = { requested: false, service: "", when: "" } } = biz
      ? await summarizeCall(biz, transcript, session.callerPhone)
      : (() => { const s = transcript.map((t) => `${t.role}: ${t.text}`).join(" | ").slice(0, 240); return { summary: s, outcome: "Message taken", headline: s, callerName: "", appointment: { requested: false, service: "", when: "" } }; })();

    await updateCallSession(callSid, { status: "completed", summary, outcome });

    if (session.businessId) {
      // Store the FULL bulleted record on the call log (shown on the Receptionist
      // page); the feed entry stays scannable with just the one-line headline.
      // Persist the name the caller gave so the log shows it instead of "Unknown".
      await updateCallLog(callSid, { summary, actionTaken: outcome, ...(callerName ? { callerName } : {}) });
      await insertFeedItem({
        businessId: session.businessId,
        feedType: "call_summary",
        agentType: "receptionist",
        content: `📞 Call from ${session.callerPhone ? session.callerPhone : "a number not on file"}: ${headline} (${outcome})`, // Rule 4
        metadata: { callSid, outcome, callerPhone: session.callerPhone },
      });
      // Auto-create a PENDING appointment when the caller asked to book AND gave a day and time: the
      // ISO day and time the call record carries (the summary model types it in the business zone).
      // No day and time given → we DO NOT guess; the request stays in the call summary.
      // No zone on file: the request stays in the call summary, never booked on a default zone (BUILD-1031 rule 4).
      if (biz && hasZone((biz as { timezone?: string | null }).timezone) && appointment.requested && appointment.when) {
        // "Tuesday at 2" on a call is 2 in the BUSINESS's zone (Bug 161): read in Pacific, a business
        // elsewhere had the request filed hours off, and the confirmation then said that hour.
        const callTz = safeZone((biz as { timezone?: string | null }).timezone);
        // Only a real day WITH its time (timezone.ts readDayTime): anything else stays in the call summary, as above.
        const asked = readDayTime(appointment.when, callTz);
        const startsAt = asked?.timeGiven ? asked.at : null;
        if (startsAt) {
          try {
            const { appt } = await bookAppointment(biz, {
              customerName: callerName || "Caller",
              customerPhone: session.callerPhone ?? null,
              service: appointment.service || null,
              startsAt,
              status: "requested",
              sendConfirmation: false, // nothing reaches the customer until the owner approves
              notes: `Requested on a call, caller said "${appointment.when}". Approve to confirm & notify them.`,
              tz: callTz,
            });
            await insertFeedItem({
              businessId: session.businessId, feedType: "call_summary", agentType: "receptionist",
              content: `📅 ${callerName || "A caller"} asked to book${appointment.service ? ` a ${appointment.service}` : " an appointment"} for ${appointment.when}, needs your approval.`,
              metadata: { link: appt?.id ? `/appointments?focus=${appt.id}` : "/appointments", cta: "Review appointment" },
            });
          } catch (e) { console.error("[Twilio] auto-create appointment failed:", e); }
        }
      }
    }
    console.log(`[Twilio] Finalized ${callSid}: ${outcome}`);
    });
  } catch (err) {
    console.error("[Twilio] finalizeCall error:", err);
  }
}

/**
 * POST /api/twilio/voice/status
 * Fires when the call ends. Finalize if the conversation didn't close cleanly
 * (e.g. the caller hung up mid-call), and record the call duration.
 */
export async function handleCallStatus(req: Request, res: Response) {
  const callSid = req.body?.CallSid as string;
  const callStatus = req.body?.CallStatus as string;
  const callDuration = parseInt(req.body?.CallDuration ?? "0", 10);

  console.log(`[Twilio Status] ${callSid}: ${callStatus}, ${callDuration}s`);
  res.sendStatus(200);

  if (callStatus === "completed" || callStatus === "no-answer" || callStatus === "busy" || callStatus === "failed") {
    try {
      if (callDuration > 0) await updateCallLog(callSid, { duration: callDuration });
      await finalizeCall(callSid);
    } catch (err) {
      console.warn("[Twilio Status] finalize error:", err);
    }
  }
}

/**
 * POST /api/twilio/voice/recording, legacy no-op. The conversational flow no
 * longer records voicemail; kept so an old webhook config doesn't 404.
 */
export async function handleRecordingComplete(_req: Request, res: Response) {
  const twiml = new twilio.twiml.VoiceResponse();
  res.type("text/xml").send(twiml.toString());
}

/**
 * POST /api/twilio/voice/transcription, legacy no-op (no voicemail recordings).
 */
export async function handleTranscription(_req: Request, res: Response) {
  res.sendStatus(200);
}

/**
 * Send an SMS message via Twilio.
 */
/** The occasion of a missed call's own text: the call. Pure. */
export const missedCallOccasion = (callSid: string): string => `missed call ${callSid}`;

/** What a text's duplicate check is made on: its words, and the occasion when one is named. Pure. With none it is the words alone, as it always was. */
export function claimedText(body: string, occasion?: string): string {
  const o = (occasion ?? "").trim();
  return o ? `${body}\n[occasion: ${o}]` : body;
}

/**
 * True when the error is Twilio's own answer REFUSING the text: a 4xx it returned (an invalid
 * number, a number that opted out). A 5xx, a 408, or no answer at all is not an answer about
 * the message: it may have gone. Pure.
 */
export function providerRefused(err: unknown): boolean {
  const status = Number((err as { status?: unknown } | null)?.status);
  return Number.isInteger(status) && status >= 400 && status < 500 && status !== 408;
}

/**
 * `businessId` is what puts a text through the duplicate check; a send without it is
 * explicitly NOT deduplicated, which is stated here rather than discovered later. Passed by
 * campaigns, sequences, scheduled actions, the reminder ladder, the missed-call text (keyed
 * to its call) and a held message he approves (keyed to the business's day when the words are
 * ours, to the draft itself when they are his: Bug 170). NOT passed, on purpose, for a
 * reminder he sends by hand or a booking's confirmation: his second ask sends again (Bug 168);
 * nor for the paths with no business behind them (a spoken reply during an inbound call).
 */
export async function sendSms(
  to: string, body: string, businessId?: number,
  /**
   * What this send IS, when the same words go to the same number more than once on purpose
   * (the reminder three days before and the one the day before read the same). Part of the
   * duplicate check, never of the text. Only read when `businessId` is passed (Bug 168).
   */
  occasion?: string,
  /**
   * A second thing this send is, claimed FIRST and beside `occasion` (Bug 199): the held draft's
   * own id, so the same draft never goes twice on any day. Only read when `businessId` is passed.
   */
  also?: string,
): Promise<{
  success: boolean; sid?: string; error?: string;
  /** It did not go for a reason on OUR side (our credentials, our account, our rate): the detail, for our team and never for the owner. */
  ourSide?: string;
  /** With `skipped`: the provider has refused this same text so often that it is not tried again (never "it got no answer"). */
  refusedOut?: boolean;
  /** With `skipped`: which claim stopped it. "also" is the send's own key (this very draft was tried before); "occasion" the other. */
  heldBy?: "also" | "occasion";
  /** Nothing was sent NOW: the ledger already holds this exact send. `success` is true only when the one it holds went, or is going right now (Bug 169). */
  skipped?: boolean;
  /** With `skipped`: the send the ledger holds did go out. */
  already?: boolean;
  /** Nothing was TRIED: the ledger could not be checked, so whether this went before is unknown. */
  unchecked?: boolean;
}> {
  const client = getTwilioClient();
  // No provider's or setting's name in an error a caller may show (Bug 192): it read "Twilio not
  // configured" and "TWILIO_PHONE_NUMBER not set" in the owner's reply.
  if (!client || !ENV.twilioPhoneNumber) {
    const which = !client ? "the Twilio credentials are not set" : "TWILIO_PHONE_NUMBER is not set";
    if (!saidUnset) { saidUnset = true; console.error(`[Twilio SMS] texts cannot be sent: ${which}`); }
    return { success: false, error: TEXT_CANNOT_GO, ourSide: which };
  }

  // THE NUMBER AS TWILIO TAKES IT (server/phoneFormat.ts). People write "408 555 0142"; the API
  // wants +14085550142 and calls the first invalid. Every text passes here, so here is where it
  // is made whole, before the ledger: two spellings of one number are one recipient.
  const written = to;
  to = toE164(to, ENV.twilioPhoneNumber);
  if (to !== written) console.log(`[Twilio SMS] the number was written "${written}"; sending to ${to}`);

  // CLAIM BEFORE SENDING. A retried tool loop, a retried job, or a timed-out request that
  // is tried again would each otherwise put a second copy of this text in front of a real
  // person. The claim is a unique-index insert, so two racing callers cannot both win.
  // One claim, or two when the send has a key of its own beside its occasion (Bug 199; sendLedger.ts, claimBoth).
  const claimed = businessId === undefined ? null : await claimBoth(businessId, "sms", to, also?.trim() ? claimedText(body, also) : null, claimedText(body, occasion));
  if (claimed && !claimed.ok) {
    const claim = claimed.claim;
    if (claim.reason === "already-sent") {
      // Said as sent only when the one the ledger holds went, or is going right now (Bug 169).
      const told = skippedOutcome(claim, "sms");
      console.log(`[Twilio SMS] Skipped a duplicate to ${to}: ${told.ok ? "this exact message already went out, or is going" : "the earlier try did not go or never heard back"}`);
      return { success: told.ok, error: told.why, skipped: true, already: claim.went, heldBy: claimed.heldBy === "first" ? "also" : "occasion", ...(claim.refusedOut ? { refusedOut: true } : {}) };
    }
    // Could not reach the ledger. "I cannot tell whether this already went out" is not a
    // reason to send it again; on an irreversible action the safe answer is to stop.
    console.error(`[Twilio SMS] No ledger, refusing to send to ${to} rather than risk a duplicate`);
    return { success: false, error: "could not check whether this was already sent", unchecked: true };
  }

  try {
    const message = await client.messages.create({ body, from: ENV.twilioPhoneNumber, to });
    console.log(`[Twilio SMS] Sent to ${to}, SID: ${message.sid}`);
    if (claimed?.ok) for (const id of claimed.ids) await settleSend(id, { sent: true, providerId: message.sid });
    return { success: true, sid: message.sid };
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[Twilio SMS] Failed to send to ${to}:`, error);
    // Marked failed only when Twilio ANSWERED and refused it (its errors carry the HTTP status):
    // that key may be claimed again (Bug 166). With no answer (a timeout, a dropped
    // connection) the text may have gone, so the row stays claimed and is not sent again.
    // A 401, a 403 or a 429 is about us, not about this text: not counted toward the cap of refusals.
    // parse-only: HTTP status codes
    const aboutUs = [401, 403, 429].includes(Number((err as { status?: unknown } | null)?.status));
    if (claimed?.ok && providerRefused(err)) for (const id of claimed.ids) await settleSend(id, { sent: false, countIt: !aboutUs });
    // A refusal about us (our credentials, our account's permissions, our rate) is not shown to
    // him in the provider's words (Bug 192's reader): he reads what it is to him.
    if (aboutUs) return { success: false, error: TEXT_CANNOT_GO, ourSide: `the text provider answered ${Number((err as { status?: unknown }).status)}: ${error}` };
    // No answer at all (a timeout, a dropped connection): said in his words, the library's stay in the log (Bug 272).
    if (!providerRefused(err)) return { success: false, error: TEXT_NO_ANSWER };
    return { success: false, error };
  }
}

/** Check if Twilio is configured (all three credentials present) */
let saidUnset = false;
/** Said when a text cannot be sent because of our own server's settings: never a setting's name (Bug 192). */
export const TEXT_CANNOT_GO = "Texts cannot be sent just now, for a reason on our side, not yours";
/** Said when the text service gave no answer at all (Bug 272): it may have gone, so it is not tried again by itself. */
export const TEXT_NO_ANSWER = "it could not be sent just now: the text service did not answer, so it may or may not have gone, and it will not be sent twice";

export function isTwilioConfigured(): boolean {
  return !!(ENV.twilioAccountSid && ENV.twilioAuthToken && ENV.twilioPhoneNumber);
}
