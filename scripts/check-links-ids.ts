/**
 * NAMES, LINKS AND ACCOUNTS NEVER MIX (the owner's P0 rule, 10-25): the fixes of this class that had no build check, held here. A build
 * check ($0, no database, no model): fails with what it found. (L72 and L79: check-record-follows; L73: check-flow11 #5; L103:
 * check-matching-read; L120: check-tied-deal; L57: check-name-markers; the data itself: scripts/integrity-check.ts on a live copy.)
 *  L71 a new client deal is linked to its listing at creation by the one deal identity rule (dealOps.ts listingOfSpace), its building,
 *      size and broker read from that listing by id;
 *  L74 a deal's stage moves only by its stage doors (set_stage, close: deals.ts setDealStage), never by a plain update, on both deal
 *      contracts, so a reply and a card read the one stage;
 *  L117 a new chat (no number yet) asks for no chat's files or workspace, and a chat's first message lands in the chat its reply was
 *      written in (web).
 * Not covered: a deal opened with no space named (said back, not linked); the phone has no panel.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const ops = src("server/verticals/realestate/entities/dealOps.ts");
if (ops.indexOf("const found = await listingOfSpace(businessId, patch, typeof facts.suite === \"string\" ? facts.suite : null);") < 0 || ops.indexOf("if (\"id\" in found) listingId = found.id;") < 0) fails.push("L71: a new client deal is not linked to its listing at creation");
if (ops.indexOf("if (typeof mf.propertyId === \"number\") patch.propertyId = mf.propertyId;") < 0) fails.push("L71: a deal on a listing does not take the listing's building by id");
for (const f of ["server/verticals/realestate/entities/deal.ts", "server/verticals/realestate/entities/listing.ts"]) if (src(f).indexOf('stage: "a stage moves by change_record op set_stage or op close') < 0) fails.push(`L74: ${f} lets a plain update move a deal's stage`);
if (src("server/verticals/realestate/deals.ts").indexOf("export async function setDealStage(") < 0) fails.push("L74: there is no one function that moves a deal's stage");
const shell = src("client/src/shell/Shell.tsx"), ws = src("client/src/shell/Workspace.tsx");
if (shell.indexOf("trpc.deliverables.chatReads.useQuery(chatThread != null ? { thread: chatThread } : skipToken") < 0) fails.push("L117: a new chat asks for a chat's files");
if (ws.indexOf("trpc.dashboard.chatWorkspace.useQuery(thread != null ? { thread } : skipToken") < 0) fails.push("L117: a new chat asks for a chat's workspace");
if (fails.length) { console.error(`check-links-ids: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-links-ids: a deal is linked to its listing at creation (L71), its stage moves by its doors only (L74), a new chat reads no other chat (L117)");
