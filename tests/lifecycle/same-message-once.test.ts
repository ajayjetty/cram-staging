/**
 * THE SAME MESSAGE CANNOT GO TWICE (quality check F5).
 *
 * The right to send one exact message to one person is claimed in the database before anything is sent. A second claim
 * for the same message, by a retry or by a second caller at the same moment, is refused. A different message, a
 * different person and a different account each get their own claim. A claim whose send failed frees the message to be
 * tried again; one whose send went does not.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, rawSql } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("the same message is sent once", () => {
  it("a second claim for the same message is refused, also when two callers race", async () => {
    const { claimSend, settleSend } = await import("../../server/sendLedger");
    const { withBusinessScope } = await import("../../server/tenant");
    const a = await newBusiness("once-a"), b = await newBusiness("once-b");
    const claim = (bizId: number, to: string, body: string) => withBusinessScope(bizId, () => claimSend(bizId, "email", to, body));

    const first = await claim(a.bizId, "dana@example.com", "Your tour is confirmed for Friday.");
    expect(first.ok).toBe(true);
    const again = await claim(a.bizId, "dana@example.com", "Your tour is confirmed for Friday.");
    expect(again.ok).toBe(false);
    expect((again as { reason: string }).reason).toBe("already-sent");

    // Once it has gone, it stays claimed.
    await withBusinessScope(a.bizId, () => settleSend((first as { id: number }).id, { sent: true, providerId: "stand-in" }));
    const afterSent = await claim(a.bizId, "dana@example.com", "Your tour is confirmed for Friday.");
    expect(afterSent.ok).toBe(false);
    expect((afterSent as { went: boolean }).went).toBe(true);

    // A different message, a different person, another account: each is its own send.
    expect((await claim(a.bizId, "dana@example.com", "Your tour moved to Monday.")).ok).toBe(true);
    expect((await claim(a.bizId, "lee@example.com", "Your tour is confirmed for Friday.")).ok).toBe(true);
    expect((await claim(b.bizId, "dana@example.com", "Your tour is confirmed for Friday.")).ok).toBe(true);

    // Two callers at the same moment: exactly one wins.
    const race = await Promise.all(Array.from({ length: 6 }, () => claim(a.bizId, "race@example.com", "Only one of these may go.")));
    expect(race.filter((r) => r.ok)).toHaveLength(1);
  });
});
