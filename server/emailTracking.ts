/**
 * WHETHER OPENS CAN REACH US (New feature 12).
 *
 * Opens and clicks arrive only as the email provider's events on /api/resend/webhook, verified
 * with RESEND_WEBHOOK_SECRET; without it every event is refused. On 09-30 not one open, click or
 * bounce had ever been recorded against 22 tracked sends, so a send with no open is "not tracked
 * yet" while the events are not connected, never "0 opens".
 */
import { ENV } from "./_core/env";

export const opensTracked = (): boolean => !!ENV.resendWebhookSecret;

export const NOT_TRACKED = "Opens are not tracked yet: the email provider's open and click events are not connected.";
