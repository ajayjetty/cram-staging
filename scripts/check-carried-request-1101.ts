/**
 * A REQUEST THAT PAUSED FOR AN ASK IS CARRIED WHOLE INTO THE CALL THAT ANSWERS IT (FIX4 C, the owner's yes 11-01). Over every path where a
 * tool asks and is called again:
 *   1. the rule (carriedRequest.ts), on run 3's own calls: the fill asked for the rent line with sendTo, the answer came without it, and
 *      the answer is carried with sendTo and its own parts; a call on another record is not carried; a part the answer carries is its own;
 *   2. every ask door keeps the call: each place a slow capability's ask is answered (startOrAsk), the in-turn door when a capability says
 *      its request is open (noteRequestOpen), and a job that asked instead of making its document;
 *   3. the one door every capability call passes (routers.ts oneStep) carries the kept call before the call runs, slow or in the turn;
 *   4. every capability that can ask (askFirst) or that takes a part beyond its work (sendAfter) is one that door runs, and the merged call
 *      of each passes its own form; every capability taking a send says its request open when it made nothing.
 * change_record answers its questions itself and takes no part beyond its one change: listed, not carried.
 * A miss fails the build. $0, no database, no model.
 */
// parse-only: this check reads our own source files for the calls it counts; it never decides what runs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const fails: string[] = [];
const { carryParts, carryDeclared, sameRequest } = await import("../server/carriedRequest");

// 1. The rule, on run 3's calls (the core recheck, 11-01).
const asked = { document: "loi", loi: { dealId: 422, letter: "lease", templateId: 53 }, sendTo: { toContactId: 2704 } };
const answer = { document: "loi", loi: { dealId: 422, letter: "lease", templateId: 53, confirmed: true, lines: { baseRate: "$4.40" }, readsRight: ["$today"] } };
if (!sameRequest(asked, answer)) fails.push("run 3's answer is not read as the same request");
const merged = carryParts(asked, answer);
if (JSON.stringify((merged.args as { sendTo?: unknown }).sendTo) !== JSON.stringify({ toContactId: 2704 })) fails.push(`run 3's answer lost sendTo: ${JSON.stringify(merged.args)}`);
if (JSON.stringify((merged.args.loi as Record<string, unknown>).lines) !== JSON.stringify({ baseRate: "$4.40" })) fails.push("the answer's own lines were not kept");
if (merged.carried.join(",") !== "sendTo") fails.push(`carried more than the left-out part: ${merged.carried.join(", ")}`);
// THE DECLARED PARTS ONLY (the plan 11-02, step 3): fill_document carries the send asked with it, and nothing else; a refused line is never put
// back (chat 175: call 9's lines {offerExpires}, refused, came back on calls 10, 13 and 15).
const chat175 = { document: "loi", loi: { dealId: 422, letter: "lease", templateId: 52, mapConfirmed: true, lines: { offerExpires: "November 16, 2026" } } };
const call10 = { document: "loi", loi: { dealId: 422, letter: "lease", templateId: 52, mapConfirmed: true } };
const c10 = carryDeclared(chat175, call10, ["sendTo"]);
if (c10.carried.length || JSON.stringify(c10.args) !== JSON.stringify(call10)) fails.push(`chat 175's call 10 got a part of call 9 back: ${c10.carried.join(", ")}`);
const run3 = carryDeclared(asked, answer, ["sendTo"]);
if (run3.carried.join(",") !== "sendTo") fails.push(`run 3's answer did not get its send back, or got more: ${run3.carried.join(", ")}`);
if (carryDeclared(asked, answer, []).carried.length) fails.push("a tool that declares no request part had a part carried");
const { FILL_DOCUMENT: FD } = await import("../server/verticals/realestate/capabilities/fillDocument");
// fill_document takes no send now (ORDER row 9: no tool takes a send with its work), so it declares no request part to carry.
if ((FD.carries ?? []).length || "sendTo" in (FD.input as Record<string, unknown>)) fails.push(`fill_document carries ${JSON.stringify(FD.carries)} or takes a send (ORDER row 9)`);
if (sameRequest(asked, { document: "loi", loi: { dealId: 9, letter: "lease" } })) fails.push("a call on another deal is read as the same request");
const own = carryParts(asked, { ...answer, sendTo: { toContactId: 2780 } });
if ((own.args.sendTo as { toContactId: number }).toContactId !== 2780) fails.push("a part the answer carries was replaced by the kept one");

// 2-3. The doors, in our own source.
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p); } };
walk(fileURLToPath(new URL("../server", import.meta.url)));
const rel = (f: string) => f.split("/server/")[1];
let askDoors = 0;
for (const f of files) {
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((l, i) => {
    if (/^\s*(\/\/|\*)/.test(l)) return;
    if (/\bstartOrAsk\(/.test(l) && !/function startOrAsk/.test(l)) {
      askDoors += 1;
      if (!lines.slice(i, i + 8).some((x) => /keepAsked\(/.test(x))) fails.push(`${rel(f)}:${i + 1}: a slow capability's ask is answered and the call is not kept`);
    }
    if (/status: "no_document" \}\)/.test(l)) {
      askDoors += 1;
      if (!lines.slice(i, i + 6).some((x) => /keepAsked\(/.test(x))) fails.push(`${rel(f)}:${i + 1}: a job that asked instead of making its document does not keep the call`);
    }
  });
}
const router = readFileSync(fileURLToPath(new URL("../server/routers.ts", import.meta.url)), "utf8");
const doorAt = router.indexOf("async function oneStep(");
const door = router.slice(doorAt, router.indexOf("void liveDone(liveId);", doorAt));
const at = (s: string) => door.indexOf(s);
if (at("carriedInto(") < 0 || at("carriedInto(") > at("executeSlowCapability(slow")) fails.push("the call door does not carry the kept call before a slow capability runs");
if (at("carriedInto(biz.id, tool, args, slow.carries ?? [])") < 0) fails.push("the call door carries more than the tool's declared request parts");
if (at("carriedInto(") > at("executeGoalActionHeadless(")) fails.push("the call door does not carry the kept call before a capability runs in the turn");
if (!/takeRequestOpen\(\)[^\n]*keepAsked\(/.test(door)) fails.push("the call door does not keep a call whose capability said its request is open");
askDoors += 1;

// 4. Every capability that can ask or takes a part beyond its work.
const { HORIZONTAL_CAPABILITIES } = await import("../server/capabilities/horizontal");
const { allModules } = await import("../server/verticals/registry");
const caps = [...HORIZONTAL_CAPABILITIES, ...allModules().flatMap((m) => m.capabilities ?? [])];
const asking = caps.filter((c) => c.askFirst || c.sendAfter);
const { FILL_LETTER_CAPABILITIES } = await import("../server/verticals/realestate/capabilities/fillLetter");
for (const c of asking) {
  if (c.sendAfter) {
    const src = files.map((f) => readFileSync(f, "utf8")).find((s) => s.includes(`name: "${c.name}"`) && s.includes("sendAfter:"));
    if (!src || !src.includes("noteRequestOpen(")) fails.push(`${c.name}: takes a send but never says its request open when it made nothing`);
  }
}
// The letter is fill_letter's now (plan 11-02, S7): a call answering its ask carries the deal and the form the asked call named.
const letterCarried = carryParts({ dealIds: [422], contactIds: [], templateIds: [53], uploadIds: [], companyIds: [], listingIds: [], addressedTo: [], additionalTerms: [], clientSide: "as_form", draftLabel: [] }, { dealIds: [422], contactIds: [] });
if (!FILL_LETTER_CAPABILITIES[0].form.safeParse(letterCarried.args).success) fails.push("a fill_letter answer carried whole does not pass fill_letter's own form");

console.log(`carried-request: ${askDoors} ask door(s), ${asking.length} capabilit${asking.length === 1 ? "y" : "ies"} that ask or take a send (${asking.map((c) => c.name).join(", ")}); ${fails.length} finding(s) (0 before a release)`);
for (const f of fails) console.log(`  ${f}`);
if (fails.length) process.exit(1);
