/**
 * MAIL THAT IS NEVER ANSWERED (server/emailInbox.ts whyNotAnswered).
 *
 * An automatic message, a mailing list, a no-reply sender, a sender that failed its domain check, and the owner's own
 * address get no drafted reply. A plain message from a person does.
 */
import { describe, expect, it } from "vitest";
import { whyNotAnswered } from "../../server/emailInbox";

const base = { ownerAddresses: ["owner@example.com"], domain: "inbound.example.com" };

describe("mail that is never answered", () => {
  it("answers a plain message from a person", () => {
    expect(whyNotAnswered({ ...base, from: "Dana K <dana@example.org>", headers: {} })).toBeNull();
    expect(whyNotAnswered({ ...base, from: "dana@example.org", headers: { "auto-submitted": "no" } })).toBeNull();
  });

  it("never answers automatic mail, bulk mail or a mailing list", () => {
    const never: Array<Record<string, unknown>> = [
      { "auto-submitted": "auto-replied" }, { "auto-submitted": "auto-generated" },
      { precedence: "bulk" }, { precedence: "list" }, { precedence: "auto_reply" },
      { "list-id": "<news.example.org>" }, { "list-unsubscribe": "<mailto:leave@example.org>" },
      { "x-autoreply": "yes" }, { "x-autorespond": "1" },
    ];
    for (const headers of never) expect(whyNotAnswered({ ...base, from: "dana@example.org", headers }), JSON.stringify(headers)).not.toBeNull();
  });

  it("never answers a no-reply sender, a failed domain check, our own address or the owner's own", () => {
    for (const from of ["noreply@example.org", "no-reply@example.org", "mailer-daemon@example.org", "postmaster@example.org", "donotreply+123@example.org"]) {
      expect(whyNotAnswered({ ...base, from, headers: {} }), from).not.toBeNull();
    }
    expect(whyNotAnswered({ ...base, from: "dana@example.org", headers: {}, dmarc: "fail" })).not.toBeNull();
    expect(whyNotAnswered({ ...base, from: "biz-12@inbound.example.com", headers: {} })).not.toBeNull();
    expect(whyNotAnswered({ ...base, from: "Owner <owner@example.com>", headers: {} })).not.toBeNull();
    expect(whyNotAnswered({ ...base, from: "not an address", headers: {} })).not.toBeNull();
  });
});
