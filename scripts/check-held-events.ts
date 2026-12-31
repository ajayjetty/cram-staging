/**
 * CHECK (build, free): A HELD ITEM MADE FROM AN EVENT RE-CHECKS IT BEFORE IT RUNS (the owner, 10-24). Reads the code only:
 *   1. tasks.approve (web and phone) asks heldSteps.ts withdrawIfStale before it claims or runs anything (a held step, a Google post).
 *   2. A yes in chat (chatRouter.ts answerWaiting) asks it before it claims a held step.
 *   3. Every held item listingPosts.ts makes carries its event: the post's publish and the social post marked (markHeldEvent), the
 *      Google post written with madeFromKind and madeFromId.
 *   4. Every write of a deal tells the held items after it is on file (dealTrackStore.ts: withdrawStaleFor inside afterCommit).
 */
import { readFileSync } from "node:fs";

const fails: string[] = [];
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const before = (text: string, first: string, then: string, what: string) => {
  const a = text.indexOf(first), b = text.indexOf(then);
  if (a < 0) fails.push(`${what}: ${first} is not called`);
  else if (b >= 0 && a > b) fails.push(`${what}: ${first} comes after ${then}`);
};

const routers = read("server/routers.ts");
const approveAt = routers.indexOf("  approve: protectedProcedure");
const approve = routers.slice(approveAt, routers.indexOf("\n  }),", approveAt));
before(approve, "withdrawIfStale(", "claimHeldStep(", "tasks.approve");
before(approve, "withdrawIfStale(", "executeGbpTask(", "tasks.approve");

const chat = read("server/chatRouter.ts");
const waitingAt = chat.indexOf("const answerWaiting = async");
const yes = chat.slice(chat.indexOf('if (answer === "no")', waitingAt));
const yesPart = yes.slice(yes.indexOf("continue;\n        }") + 1);
before(yesPart, "withdrawIfStale(", "claimHeldStep(", "answerWaiting (a yes in chat)");

const posts = read("server/verticals/realestate/listingPosts.ts");
if ((posts.match(/markHeldEvent\(/g) ?? []).length < 2) fails.push("listingPosts.ts: the post's publish and the social post must each be marked with their event (markHeldEvent)");
if (!/insertAiTask\(\{[^]*?madeFromKind: e, madeFromId: dealId/.test(posts)) fails.push("listingPosts.ts: the Google post must be written with madeFromKind and madeFromId");

const funnel = read("server/verticals/realestate/dealTrackStore.ts");
const after = funnel.slice(funnel.indexOf("afterCommit(() =>"));
if (funnel.indexOf("afterCommit(() =>") < 0 || after.indexOf("withdrawStaleFor(") < 0) fails.push("dealTrackStore.ts: every deal write must re-check its held posts after it is on file (withdrawStaleFor in afterCommit)");

// 5. EVERY HELD ITEM (the owner, 10-24): withdrawIfStale reads what the step was drafted from and its trade's own check.
const held = read("server/heldSteps.ts");
const wis = held.slice(held.indexOf("export async function withdrawIfStale"), held.indexOf("export async function recheckWaiting"));
for (const f of ["dependsOn(", "changedSince(", "heldStepStands("]) if (wis.indexOf(f) < 0) fails.push(`heldSteps.ts withdrawIfStale: ${f} is not asked`);
// 6. A held change re-checks its record against the copy kept when it was held, before it applies on his yes.
const change = read("server/records/change.ts");
const ah = change.slice(change.indexOf("export async function answerHeld("), change.indexOf("export function heldDrift"));
before(ah.slice(ah.indexOf("if (!row) return")), "heldDrift(", "applyNow(", "answerHeld (a held change)");
// 7. Every line the store writes on the record of changes re-checks the waiting items once on file.
const store = read("server/entities/store.ts");
const inserts = (store.match(/insert\(recordChanges\)/g) ?? []).length;
const answered = (store.match(/\n\s*waitingRecheck\([^)]*\);/g) ?? []).length + (store.match(/\/\/ no re-check: /g) ?? []).length;
if (inserts !== answered) fails.push(`entities/store.ts: ${inserts} writes of the record of changes, ${answered} followed by a re-check of the waiting items or the reason none is needed`);

if (fails.length) { console.error(`held events: FAIL (${fails.length})\n${fails.map((f) => `  ${f}`).join("\n")}`); process.exit(1); }
console.log("held events: every approval re-checks a held item (its event, the records it was drafted from, its trade's own check) before it runs; a held change re-checks its record before it applies; every logged change re-checks the waiting items once on file. PASS");
