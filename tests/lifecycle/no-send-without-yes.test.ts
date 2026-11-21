/**
 * NOTHING IS SENT WITHOUT A YES, ON ANY PATH.
 *
 *  1. The yes itself: a missing, empty or made-up approval is refused, and an automatic reply (to a missed call, to an
 *     email that arrived) is never a yes.
 *  2. The send door: with a stand-in in place of the text provider, a send with no yes never reaches the stand-in, and
 *     the same send with a yes does (so "never reached" means something).
 *  3. The email side: with no yes, no request leaves the machine.
 *  4. The code itself: the mail and text providers are called from the send door only, and every call into the send door
 *     passes an approval.
 *  5. Modules that are switched off (inbox, phone answering, front of house) post nothing to an outside service.
 */
import { afterAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { newBusiness, rawSql } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const outside = () => (globalThis as { __lifecycleOutside?: string[] }).__lifecycleOutside ?? [];

function serverFiles(dir = "server"): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...serverFiles(p));
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}
/** A file's code with its comments taken out, so a word in a comment is not read as a call. */
const codeOf = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("nothing is sent without a yes", () => {
  it("a missing, empty or automatic approval is refused", async () => {
    const { approvalRefused } = await import("../../server/sendDoor");
    const refused: unknown[] = [
      null, undefined, {}, "yes", { by: "nobody" },
      { by: "pressed", userId: 0 }, { by: "pressed", userId: -4 }, { by: "pressed" },
      { by: "said", said: "" }, { by: "said", said: "   " }, { by: "said" },
      { by: "scheduled", taskId: 0 }, { by: "held_yes", stepId: "" }, { by: "held_yes" },
      { by: "enrolled", enrolmentId: 0 }, { by: "booked", appointmentId: 0 },
      // An automatic reply is not a yes, whatever id it carries.
      { by: "called_in", callSid: "CA0000000000000000000000000000demo" }, { by: "wrote_in", emailId: "an-email-id" },
    ];
    for (const a of refused) expect(approvalRefused(a as never), JSON.stringify(a)).toMatch(/^Nothing was sent/);
    expect(approvalRefused({ by: "pressed", userId: 7 })).toBeNull();
    expect(approvalRefused({ by: "said", said: "yes, send it" })).toBeNull();
    expect(approvalRefused({ by: "held_yes", stepId: 12 })).toBeNull();
  });

  it("a text with no yes never reaches the provider; the same text with a yes does", async () => {
    const { sendToContacts } = await import("../../server/sendDoor");
    const { setCustomerTexterForTests } = await import("../../server/customerText");
    const { withBusinessScope } = await import("../../server/tenant");
    const { bizId, name } = await newBusiness("no-send");
    const handed: string[] = [];
    setCustomerTexterForTests(async (to, body) => { handed.push(`${to}: ${body}`); return { success: true, sid: "stand-in" }; });
    try {
      const send = (approval: unknown) => withBusinessScope(bizId, () => sendToContacts({ id: bizId, name }, {
        approval: approval as never, channel: "sms", to: [{ to: "+16505550111" }], compose: { text: () => "Your tour is confirmed for Friday.", plain: true },
      }));
      for (const approval of [undefined, null, {}, { by: "said", said: " " }, { by: "pressed", userId: 0 },
        { by: "called_in", callSid: "CA0000000000000000000000000000demo" }, { by: "wrote_in", emailId: "an-email-id" }]) {
        const out = await send(approval);
        expect(out.refused, JSON.stringify(approval)).toMatch(/^Nothing was sent/);
        expect(out.sent).toBe(0);
        expect(out.tries).toHaveLength(0);
      }
      expect(handed).toHaveLength(0);
      // With a yes, the very same send reaches the stand-in once.
      const out = await send({ by: "said", said: "yes, text them the confirmation" });
      expect(out.refused).toBeUndefined();
      expect(out.sent).toBe(1);
      expect(handed).toHaveLength(1);
    } finally { setCustomerTexterForTests(null); }
  });

  it("an email with no yes makes no request to any outside service", async () => {
    const { sendToContacts } = await import("../../server/sendDoor");
    const { withBusinessScope } = await import("../../server/tenant");
    const { bizId, name } = await newBusiness("no-mail");
    const before = outside().length;
    for (const approval of [undefined, {}, { by: "said", said: "" }, { by: "wrote_in", emailId: "an-email-id" }]) {
      const out = await withBusinessScope(bizId, () => sendToContacts({ id: bizId, name }, {
        approval: approval as never, channel: "email", to: [{ to: "dana@example.com", name: "Dana" }], compose: { subject: "Hello", text: () => "Hello Dana." },
      }));
      expect(out.refused, JSON.stringify(approval)).toMatch(/^Nothing was sent/);
      expect(out.sent).toBe(0);
    }
    expect(outside().length).toBe(before);
  });

  it("the mail and text providers are called from the send door only", () => {
    // Who may hand a message to the email provider or the text provider. Any other file doing so fails this test.
    const MAY_CALL: Record<string, string[]> = {
      // the email provider's send address (reading a received email is a different address and is not a send)
      'api.resend.com/emails"': ["server/sendDoor.ts"],
      // the text provider's send call (the model library has a call of the same name; it takes no body and from)
      "messages.create({ body": ["server/twilio.ts"],
      // the one function that wraps it: the send door, and the preview a signed-in owner texts to his own phone
      "sendSms(": ["server/twilio.ts", "server/sendDoor.ts", "server/activation.ts"],
    };
    const found: Record<string, string[]> = {};
    for (const p of serverFiles()) {
      const code = codeOf(p);
      for (const needle of Object.keys(MAY_CALL)) if (code.includes(needle)) (found[needle] ??= []).push(p.split("\\").join("/"));
    }
    for (const [needle, allowed] of Object.entries(MAY_CALL)) {
      expect((found[needle] ?? []).filter((f) => !allowed.includes(f)), `${needle} is called outside the send door`).toEqual([]);
    }
  });

  it("every call into the send door passes an approval", () => {
    const missing: string[] = [];
    for (const p of serverFiles()) {
      if (p.endsWith("sendDoor.ts")) continue;
      const code = codeOf(p);
      let at = code.indexOf("sendToContacts(");
      while (at !== -1) {
        // The call's own arguments: from its opening bracket to the matching close.
        let depth = 0, end = at + "sendToContacts".length;
        for (; end < code.length; end++) { if (code[end] === "(") depth++; else if (code[end] === ")" && --depth === 0) break; }
        const call = code.slice(at, end);
        if (!/\bapproval\b/.test(call)) missing.push(`${p}: ${call.slice(0, 80)}`);
        at = code.indexOf("sendToContacts(", end);
      }
    }
    expect(missing).toEqual([]);
  });

  it("modules that are switched off post nothing outside", async () => {
    const before = process.env.CRAM_MODULES;
    try {
      delete process.env.CRAM_MODULES;
      const { moduleOn, moduleOfPath, moduleOff } = await import("../../server/_core/modules");
      // The first release: core, file reading, form filling and the real estate module are on; the rest are off.
      expect(["file-reading", "form-filling", "real-estate", "inbox", "phone-answering", "front-of-house"].map((m) => moduleOn(m as never)))
        .toEqual([true, true, true, false, false, false]);
      expect(moduleOfPath("/api/twilio/voice/turn")).toBe("phone-answering");
      expect(moduleOfPath("/api/email/inbound")).toBe("inbox");
      expect(moduleOfPath("/api/sam/12/chat")).toBe("inbox");
      expect(moduleOfPath("/api/trpc/chat.send")).toBeNull();
      expect(moduleOff("front-of-house")).toMatch(/switched off/);

      const { bizId } = await newBusiness("modules-off");
      const start = outside().length;
      const { publishForBusiness } = await import("../../server/socialConnector");
      const post = await publishForBusiness({ businessId: bizId, platform: "facebook", content: "A post nobody approved." });
      expect(post.mode).toBe("assisted");
      expect((post as { error?: string }).error).toMatch(/switched off/);
      const { createGmbLocalPost, postGmbReviewReply } = await import("../../server/gmb");
      const biz = { id: bizId, gmbAccessToken: "a-token", gmbRefreshToken: "a-refresh", gmbLocationId: "locations/1", gmbAccountId: "accounts/1" };
      const reply = await postGmbReviewReply(biz as never, "review-1", "Thank you.");
      expect(reply.ok).toBe(false);
      const made = await createGmbLocalPost(biz as never, { summary: "An update nobody approved." });
      expect((made as { ok: boolean }).ok).toBe(false);
      expect(outside().length).toBe(start);

      process.env.CRAM_MODULES = "inbox, front-of-house";
      expect(moduleOn("inbox")).toBe(true);
      expect(moduleOn("real-estate")).toBe(false);
    } finally {
      if (before === undefined) delete process.env.CRAM_MODULES; else process.env.CRAM_MODULES = before;
    }
  });
});
