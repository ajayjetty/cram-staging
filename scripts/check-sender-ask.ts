/**
 * WHO HIS EMAILS ARE SIGNED AS IS ASKED ONCE, ON EVERY PATH (L133, the owner's choice 10-23). A build check ($0, no database): the one
 * send door asks before an email on his yes (sendDoor.ts, senderCheck.ts senderAtSend); the holds of an email say it (email_document,
 * a draft's send); and a Settings save confirms it. Fails with what it found.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const has = (f: string, x: string, why: string) => { if (readFileSync(f, "utf8").indexOf(x) < 0) fails.push(why); };
has("server/sendDoor.ts", "senderAtSend(biz.id)", "the send door does not ask who an email is signed as");
has("server/verticals/realestate/emailWork.ts", "senderAtHold(biz.id)", "email_document's hold does not say who it is signed as");
has("server/draftAct.ts", "senderAtHold(businessId)", "a draft's send hold does not say who it is signed as");
has("server/routers.ts", "senderConfirmedBySettings(biz.id)", "a Settings save does not confirm who emails are signed as");
// Which files hand an email to the provider is check-send-door-1104's (the provider call is private to sendDoor.ts, DECISIONS 1di).
if (fails.length) { console.error(`check-sender-ask: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-sender-ask: every email on his yes asks once who it is signed as; holds say it; a Settings save confirms it");
