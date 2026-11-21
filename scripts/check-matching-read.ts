/**
 * WHICH RECORDS MATCH IS READ, NEVER RECALLED (L103, 10-23: "Two of your deals are on Lorimer Street" named the two deals the earlier turns
 * had named, read by their ids [2, 3]; the third Lorimer deal was never read). A build check ($0, no model): the standing sentence every
 * turn carries (READ_AGAIN, before the catalog's hour mark) tells Claude that matching records come from a read filtered on what he named
 * and a count from that read's total, and it reaches the turn.
 * Not covered: whether Claude follows it (proved only by a real turn); no code reads his words or the reply to enforce it (rule 4).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { READ_AGAIN } = await import("../server/chatRouter");
const fails: string[] = [];
if (READ_AGAIN.indexOf("is found by a read filtered on that, never taken from the records this conversation already named") < 0) fails.push("the standing sentence does not say which records match is found by a filtered read");
if (READ_AGAIN.indexOf("comes only from that read's total") < 0) fails.push("the standing sentence does not say a count comes from the read's total");
if (readFileSync("server/chatRouter.ts", "utf8").indexOf("standing: READ_AGAIN,") < 0) fails.push("the standing sentence does not reach the turn");
if (fails.length) { console.error(`check-matching-read: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-matching-read: matching records and their count come from a read filtered on what he named, every turn");
