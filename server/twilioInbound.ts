/**
 * Inbound SMS webhook, POST /api/twilio/sms/inbound (mounted in _core/index.ts,
 * next to the other Twilio routes).
 *
 * A second inbound-SMS door on purpose. /api/twilio/sms is the review wall: texts to
 * the shared marketing number become feedback cards. THIS route is for numbers that
 * belong to a specific thing a business runs (a property's tenant line, later a job
 * site's line), where the To number decides whose thread the message lands in.
 *
 * DELIBERATELY TRADE-NEUTRAL. This file knows nothing about any vertical, the
 * isolation tests forbid it (server/verticals/isolation.test.ts). A module that wants
 * inbound texts registers a handler from its own registerRoutes hook; handlers are
 * tried in order and the first to claim the message wins. Unclaimed messages are
 * logged and dropped with an empty TwiML response, honestly: we do not know whose
 * text it was, so nothing is invented.
 *
 * NOTHING AUTO-REPLIES FROM HERE. The TwiML response is always empty. Any reply to
 * the sender is a DRAFT a handler holds for the owner's approval, an outbound text
 * is an approval-gated act everywhere else in this product, and a webhook does not
 * get to be the exception.
 *
 * SIGNATURE VALIDATION, and what staging needs. Twilio signs every webhook with
 * X-Twilio-Signature over the exact public URL + form params, verified here with the
 * twilio package's own validateRequest helper against TWILIO_AUTH_TOKEN.
 *   - TWILIO_AUTH_TOKEN set + NODE_ENV=production: an invalid or missing signature
 *     is rejected with 403. This is the live posture.
 *   - Outside production: a failed/missing signature is ALLOWED but logged loudly,
 *     so local simulation (curl/fetch POSTs with no signature) works while the gap
 *     stays visible in the log. The log line is the verifiable stub.
 *   - TWILIO_AUTH_TOKEN unset: validation is impossible; skipped and logged. Staging
 *     MUST set TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN and point the Twilio number's
 *     Messaging webhook at  {PUBLIC_URL}/api/twilio/sms/inbound  (HTTP POST).
 */
import type { Request, Response } from "express";
import twilio from "twilio";
import { ENV } from "./_core/env";

export type InboundSms = { from: string; to: string; body: string };

/** Return true to claim the message; false lets the next handler try. */
export type InboundSmsHandler = (msg: InboundSms) => Promise<boolean>;

const handlers: InboundSmsHandler[] = [];

/** Called by a module's registerRoutes hook, once, at startup. */
export function registerInboundSmsHandler(h: InboundSmsHandler): void {
  handlers.push(h);
}

/**
 * The URL Twilio actually signed: the host it reached us on (via the proxy's
 * forwarded headers), same derivation server/twilio.ts uses for its <Gather action>,
 * plus the original path. A PUBLIC_URL mismatch must not break validation.
 */
function requestUrl(req: Request): string {
  const h = (req.headers ?? {}) as Record<string, string | undefined>;
  const proto = ((h["x-forwarded-proto"] as string) || "").split(",")[0].trim() || (req.secure ? "https" : "http");
  const host = ((h["x-forwarded-host"] || h["host"] || "") as string).split(",")[0].trim();
  // parse-only: URL / tel link format
  const base = host ? `${proto}://${host}` : ENV.publicUrl.replace(/\/$/, "");
  return `${base}${req.originalUrl}`;
}

export function verifyTwilioSignature(req: Request): { ok: boolean; reason?: string } {
  if (!ENV.twilioAuthToken) {
    return { ok: false, reason: "TWILIO_AUTH_TOKEN is not set, so the signature cannot be checked" };
  }
  const sig = req.headers["x-twilio-signature"];
  if (typeof sig !== "string" || !sig) {
    return { ok: false, reason: "no X-Twilio-Signature header on the request" };
  }
  const ok = twilio.validateRequest(
    ENV.twilioAuthToken,
    sig,
    requestUrl(req),
    (req.body ?? {}) as Record<string, string>,
  );
  return ok ? { ok: true } : { ok: false, reason: "the X-Twilio-Signature did not validate" };
}

const EMPTY_TWIML = "<Response></Response>";

/** POST /api/twilio/sms/inbound, Twilio sends application/x-www-form-urlencoded. */
export async function handleInboundSms(req: Request, res: Response) {
  res.set("Content-Type", "text/xml");
  try {
    const sig = verifyTwilioSignature(req);
    if (!sig.ok) {
      if (process.env.NODE_ENV === "production" && ENV.twilioAuthToken) {
        console.warn(`[twilio-inbound] REJECTED: ${sig.reason}`);
        return res.status(403).send(EMPTY_TWIML);
      }
      // The verifiable stub: simulation is allowed outside production, and the log
      // says exactly what staging still has to configure before this goes live.
      console.warn(`[twilio-inbound] signature not verified (${sig.reason}), allowed outside production so local simulation works; live staging needs TWILIO_AUTH_TOKEN and the Twilio webhook pointed at /api/twilio/sms/inbound`);
    }

    const from = String(req.body?.From ?? "").trim();
    const to = String(req.body?.To ?? "").trim();
    const body = String(req.body?.Body ?? "").trim();
    if (!from || !to || !body) return res.send(EMPTY_TWIML);

    let claimed = false;
    for (const h of handlers) {
      try {
        if (await h({ from, to, body })) { claimed = true; break; }
      } catch (e) {
        console.error("[twilio-inbound] handler failed:", (e as Error)?.message);
      }
    }
    if (!claimed) {
      console.log(`[twilio-inbound] no handler claimed a text to ${to}, dropped (the To number is not mapped to anything)`);
    }
    // Always empty: replies to the sender are drafted and HELD by the claiming
    // module, never fired from a webhook.
    return res.send(EMPTY_TWIML);
  } catch (e) {
    console.error("[twilio-inbound]", (e as Error)?.message);
    return res.send(EMPTY_TWIML);
  }
}
