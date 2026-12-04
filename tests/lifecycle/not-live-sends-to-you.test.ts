/**
 * A SERVER NOT MARKED LIVE SENDS EMAIL ONLY TO ITS OWN INBOX AND TEXTS NOBODY, with a yes given and the providers set up.
 * The email provider is a stand-in that records each request. The same email on a live server reaches the person, so "only to
 * the inbox" means something.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newBusiness, rawSql } from "./helpers";

const INBOX = "me@example.com";
const at = vi.hoisted(() => ({ place: "local-test" }));
vi.mock("../../server/_core/place", async (real) => {
  const place = await real<object>();
  return Object.defineProperty({ ...place }, "PLACE", { get: () => at.place, enumerable: true });
});
Object.assign(process.env, {
  RESEND_API_KEY: "made-up", RESEND_FROM_EMAIL: "cram@example.com", SUPPORT_EMAIL: INBOX,
  TWILIO_ACCOUNT_SID: "made-up", TWILIO_AUTH_TOKEN: "made-up", TWILIO_PHONE_NUMBER: "+16505550100", CUSTOMER_TEXT_LIVE: "on",
});

const mails: Array<{ to: string; subject: string }> = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
  mails.length = 0;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    if (String(url) !== "https://api.resend.com/emails") return realFetch(url as never, init);
    mails.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ id: "stand-in" }), { status: 200 });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; at.place = "local-test"; });
afterAll(async () => { await rawSql().end({ timeout: 2 }); });

async function send(channel: "email" | "sms", to: string) {
  const { sendToContacts } = await import("../../server/sendDoor");
  const { withBusinessScope } = await import("../../server/tenant");
  const { bizId, name } = await newBusiness("not-live");
  return withBusinessScope(bizId, () => sendToContacts({ id: bizId, name }, {
    approval: { by: "scheduled", taskId: 1 }, channel, to: [{ to }], compose: { subject: "Your tour", text: () => "Friday at 3.", plain: true },
  } as never));
}

describe("a server not marked live", () => {
  it("sends an email to its own inbox, naming who it was for; a live one sends it to them", async () => {
    await send("email", "dana@example.org");
    expect(mails).toMatchObject([{ to: INBOX, subject: "[not live, for dana@example.org] Your tour" }]);
    at.place = "production";
    await send("email", "dana@example.org");
    expect(mails[1]).toMatchObject({ to: "dana@example.org", subject: "Your tour" });
  });

  it("texts nobody, and says so", async () => {
    const outside = (globalThis as { __lifecycleOutside?: string[] }).__lifecycleOutside!;
    const before = outside.length;
    const out = await send("sms", "+16505550111");
    expect(out.notConfigured).toBeFalsy();
    expect(out.sent).toBe(0);
    expect(JSON.stringify(out.tries)).toContain("Nothing was texted: this app is not the live app");
    expect(outside.length).toBe(before);
  });
});
