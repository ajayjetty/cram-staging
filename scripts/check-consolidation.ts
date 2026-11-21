/**
 * THE CONSOLIDATION STAYS DONE (the owner's order 10-21, steps 2 to 6): fails the build when a deleted model-facing tool, its
 * executor or a duplicate path comes back, or when the one path a step made stops being the one. Each step adds its section.
 * No database, no network: the code's text and the registry as the chat builds it.
 *   env -u DATABASE_URL npx tsx scripts/check-consolidation.ts
 */
import { codeGrep } from "./codeGrep.mjs";
import { existsSync, readFileSync } from "node:fs";

const CODE = ["server", "shared", "client/src", "scripts", "tests"];
const grep = (args: string[]): string => {
  // Searched by our own walker, not git: the live build has no .git (scripts/codeGrep.mjs).
  const flags = new Set(args.filter((a) => a === "-E" || a === "-F" || a === "-w"));
  const pattern = args.filter((a) => a !== "-E" && a !== "-F" && a !== "-w").pop() as string;
  return codeGrep(pattern, { E: flags.has("-E"), F: flags.has("-F"), w: flags.has("-w"), dirs: CODE, exclude: ["scripts/check-consolidation.ts", "scripts/codeGrep.mjs"] });
};
const fails: string[] = [];
const gone = (step: string, words: string[]) => {
  for (const w of words) { const hit = grep(["-w", "-F", w]); if (hit) fails.push(`${step}: ${w} is back:\n${hit}`); }
};

// ── Step 2: writing ───────────────────────────────────────────────────────────────────────────────────────────────────
// An offer is made by change_record kind offer, op create (doors.ts generated create); the tool that made one beside it is gone.
gone("step 2", ["create_offer", "execCreateOffer", "CREATE_OFFER"]);
// A file is saved whole or not at all: no row set aside while the others are written.
const table = readFileSync("server/verticals/realestate/listingsTable.ts", "utf8");
if (!/class FileNotSaved\b/.test(table)) fails.push("step 2: listingsTable.ts has no FileNotSaved: a file's rows are no longer saved all or nothing"); // parse-only: our own source text
if (/\bsetAside\b/.test(table)) fails.push("step 2: listingsTable.ts sets a row aside again: a file must be saved whole or not at all"); // parse-only: our own source text
// A listing belongs to the listing (the owner, 10-21): one write path for his words and his files, and no file takes one off.
if (!/export async function writeListingRows\(/.test(table)) fails.push("step 2: listingsTable.ts has no writeListingRows: chat and files no longer share one write path"); // parse-only: our own source text
if (/kind: "remove"/.test(table)) fails.push("step 2: listingsTable.ts plans to take a listing off again because no file holds it"); // parse-only: our own source text

// ── Step 3: decisions ─────────────────────────────────────────────────────────────────────────────────────────────────
// Ranking, judging and routing tools are gone; Claude judges from query_records rows. Their executors and files with them.
const STEP3_TOOLS = ["compare_rounds", "judge_deals", "lapsed_customer_radar", "at_risk_detection", "renewal_radar", "growth_plan", "whats_outstanding", "plain_language_analytics"];
gone("step 3", [...STEP3_TOOLS, "execCompareRounds", "execJudgeDeals", "execLapsedCustomerRadar", "execAtRiskDetection", "execRenewalRadar", "execGrowthPlan",
  "execWhatsOutstanding", "execPlainLanguageAnalytics", "rankPlanCard", "renderOutstanding", "outstandingNote", "outstandingNoteFor", "alsoDatedNote", "alsoDated", "leadStepsDated"]);
for (const f of ["server/verticals/realestate/judgement.ts", "server/verticals/realestate/bookWork.ts", "server/goalActions/radar.ts", "server/goalActions/atRisk.ts",
  "server/goalActions/venue.ts", "server/growthPlan.ts", "server/goalActions/analytics.ts"]) if (existsSync(f)) fails.push(`step 3: ${f} is back`);
// A play whose work is reading and judging his records goes to the loop with the one read.
{
  const { goalStepRoute } = await import("../server/goalStepTurn");
  for (const key of ["lapsed-customer-radar", "at-risk-detection", "coworking-renewal-radar", "plain-language-analytics"]) {
    const r = goalStepRoute({ id: 0, title: "" } as never, { n: 1, title: key, tacticKey: key } as never) as { via: string; useTool?: string };
    if (r.via !== "loop" || r.useTool !== "query_records") fails.push(`step 3: the play ${key} is not read by query_records (${JSON.stringify(r)})`);
  }
}

// ── Step 4: calculate ─────────────────────────────────────────────────────────────────────────────────────────────────
// calculate is the one model-facing calculation tool; the memorandum re-run and the triple-net reconciliation are its own.
const STEP4_TOOLS = ["rerun_numbers", "reconcile_nnn"];
gone("step 4", [...STEP4_TOOLS, "RERUN_NUMBERS", "RECONCILE_NNN"]);

// ── Step 5: fill_document ─────────────────────────────────────────────────────────────────────────────────────────
// fill_document is the one model-facing tool that makes a document; the eleven tools beside it are gone (owner_statement is
// also a document's stored kind, so it is checked in the registry below, not by its word).
const STEP5_TOOLS = ["draft_loi", "draft_purchase_offer", "draft_addendum", "fill_packet", "build_packet", "fill_agreement", "make_survey",
  "make_listing_package", "make_client_page", "open_document_form"];
// The decision code the document work carried, deleted, not wrapped: terms, clients and prices written by a fill; the conversation's
// client as a gate; the newest letter's addressee, the last packet's forms, the rows on screen, a ranking, a doubted rent left off,
// the same survey given back, the last turn's deal for a flyer, the held which-deal check.
gone("step 5", [...STEP5_TOOLS, "recordSaidTerms", "valuesAsTerms", "namesOnDeal", "agreementTermsSaved", "lastPacketTemplates", "lastAddressee",
  "gateFound", "activeDealsNote", "whichDealHold", "wordAloneAfterSeveralDeals", "rowsOnScreen", "surveyCount", "sameSurveyJustMade", "againNote",
  "flyerDealOf"]);
if (existsSync("server/verticals/realestate/askWhichDeal.ts")) fails.push("step 5: server/verticals/realestate/askWhichDeal.ts is back");
// Each fill reads only what is on file and the records Claude passed by id: no writer of terms, people or prices, no last-turn pick.
const bodyOf = (file: string, fn: string): string => {
  const src = readFileSync(file, "utf8");
  const at = src.indexOf(`export async function ${fn}(`);
  if (at < 0) { fails.push(`step 5: ${fn} is not in ${file}`); return ""; }
  const end = src.indexOf("\nexport ", at + 1);
  return src.slice(at, end < 0 ? undefined : end);
};
const FILLS: Array<[string, string]> = [["server/verticals/realestate/loiWork.ts", "execDraftLoi"], ["server/verticals/realestate/buyWork.ts", "execDraftPurchaseOffer"],
  ["server/verticals/realestate/packetWork.ts", "execFillPacket"], ["server/verticals/realestate/surveyWork.ts", "execMakeSurvey"],
  ["server/verticals/realestate/clientPageWork.ts", "execMakeClientPage"]];
const DECIDES = ["roundAtDoor", "checkRound", "dealOfLastTurn", "clientOfLastTurn", "shortlistAgainstRequirement", "doubtfulRents", "surveyChosen", "pickSearchAnywhere", "lastList("];
for (const [file, fn] of FILLS) {
  const body = bodyOf(file, fn);
  for (const w of DECIDES) if (body.indexOf(w) >= 0) fails.push(`step 5: ${fn} (${file}) calls ${w} again: a document is made from what is on file and the ids passed`);
}

// ── Step 6: who a write is for is Claude's ──────────────────────────────────────────────────────────────────────────
// The conversation-client gate on terms (activeClient.ts clientGate, dealOps.ts roundGate) is gone: Claude passes the deal and
// client ids, and the write takes them (the owner, 10-21).
gone("step 6", ["clientGate", "roundGate", "ROUND_FORM_OTHER_CLIENT"]);
// The send tools keep their holds and take who and what from Claude: no newest campaign, no subject by rule, no trade's own
// choice of who is asked, no default review site.
// Ranking his listings against a client and auditing a survey are Claude's, from query_records rows; the shortlist it judges is
// kept by change_record kind client_search op shortlist.
gone("step 6", ["score_options", "audit_survey", "rankSearch", "scoreOptionsFor", "rulePoints", "rankedWithReasons"]);
for (const f of ["server/verticals/realestate/surveyAudit.ts", "server/verticals/realestate/rulePoints.ts"]) if (existsSync(f)) fails.push(`step 6: ${f} is back`);
gone("step 6", ["pickResend", "resendSubject", "tradeChoosesWho", "pickPostSource", "OTHER_SIDE", "pickPages", "rewritePriority", "phraseFor", "STALE_AFTER_DAYS"]);
{
  const { capabilitiesFor } = await import("../server/capabilities/registry");
  const { allModules: mods } = await import("../server/verticals/registry");
  for (const mod of mods()) {
    const caps = capabilitiesFor(mod as never);
    const shape = (n: string) => (caps.find((c) => c.name === n)?.form as unknown as { shape?: Record<string, { isOptional?: () => boolean }> } | undefined)?.shape ?? {};
    const sc = shape("send_campaign");
    if ("everyone" in sc || !("audienceId" in sc)) fails.push(`step 6 (${mod.id}): send_campaign widens or narrows its audience by itself again (everyone, or no audienceId)`);
    const rr = shape("resend_to_non_openers");
    if (!("campaignId" in rr) || !("subject" in rr)) fails.push(`step 6 (${mod.id}): resend_to_non_openers no longer takes the campaign and subject from Claude`);
    const rq = shape("send_review_requests");
    if (rq.platform?.isOptional?.() !== false || !("customerIds" in rq)) fails.push(`step 6 (${mod.id}): send_review_requests defaults its review site or cannot take the customers chosen`);
    if (!("pages" in shape("rewrite_on_page"))) fails.push(`step 6 (${mod.id}): rewrite_on_page chooses its own pages and phrases again`);
    if (!("offerId" in shape("gbp_post"))) fails.push(`step 6 (${mod.id}): gbp_post picks what it posts again (no offerId, pageId or blockId)`);
    if (mod.id === "realestate") {
      if (!(await import("../server/records/registry")).kindsFor(mod as never).find((k) => k.kind === "client_search")?.ops?.shortlist) fails.push(`step 6 (${mod.id}): change_record kind client_search has no op shortlist: the client's shortlist has no write path`);
      if ("count" in shape("check_listings")) fails.push(`step 6 (${mod.id}): check_listings takes a top N of a shortlist again`);
      if (!("toContactId" in shape("ask_listing_owner"))) fails.push(`step 6 (${mod.id}): ask_listing_owner picks the owner again`);
    }
  }
}

// ── The right panel (the owner's top priority, 10-21) ───────────────────────────────────────────────────────────────
// The web reads this chat's files (deliverables.chatReads), never the account's newest batch; a file's card follows its read.
{
  const hit = grep(["-F", "deliverables.reportReads.useQuery"]);
  if (hit) fails.push(`panel: the web reads the account's newest batch again, not this chat's files:\n${hit}`);
  const change = readFileSync("server/records/change.ts", "utf8");
  if (!/readsFiles\?\.\(/.test(change)) fails.push("panel: change.ts no longer marks a file's card as Reading while its read runs (OpSpec.readsFiles)"); // parse-only: our own source text
}

const { allModules } = await import("../server/verticals/registry");
const { kindsFor } = await import("../server/records/registry");
const { requestTools } = await import("../server/chatRouter");
for (const mod of allModules()) {
  const kinds = kindsFor(mod as never);
  const opsOf = (k: string) => kinds.find((x) => x.kind === k)?.ops ?? {};
  if (!opsOf("offer").create?.creates) fails.push(`step 2 (${mod.id}): change_record kind offer has no create`);
  // A market listing he states is made and changed through the one write path (its ops run writeListingRows), never a bare store create.
  if (mod.id === "realestate") {
    const ml = opsOf("market_listing");
    // Plan 11-02 S3: chat's listing writes are save_listing's alone; change_record has no create or update on a market listing (their
    // redirect was deleted in batch A, IMPACT-2.2 section 3), and save_listing's one write is saveStatedListing, through writeListingRows.
    if (ml.create || ml.update) fails.push(`step 2 (${mod.id}): change_record still offers market_listing ${ml.create ? "create" : "update"}: save_listing is its one write`);
    const ops = readFileSync("server/verticals/realestate/entities/marketOps.ts", "utf8");
    if (!/export async function saveStatedListing\([\s\S]*?writeListingRows\(/.test(ops)) fails.push(`step 2 (${mod.id}): saveStatedListing no longer writes through writeListingRows`); // parse-only: our own source text
    if (!readFileSync("server/verticals/realestate/capabilities/saveListing.ts", "utf8").includes("saveStatedListing(")) fails.push(`step 2 (${mod.id}): save_listing no longer saves through saveStatedListing`);
    if (Object.values(opsOf("listing_snapshot")).some((o) => o.creates)) fails.push(`step 2 (${mod.id}): a listing's reading is created outside the write path`);
    // #69/#68: a question about listings covers every saved listing; one file's listings by its upload, offered by describe.
    const mk = kinds.find((x) => x.kind === "market_listing");
    if (!mk?.readSaid) fails.push(`#69 (${mod.id}): query_records no longer says a question about listings covers all his listings`);
    if (!mk?.paths?.some((p) => p.field === "listing_snapshot:listingId.documentId")) fails.push(`#68 (${mod.id}): describe no longer offers a listing's upload filter`);
  }
  const offered = (requestTools(mod as never) as Array<{ function?: { name?: string }; name?: string }>).map((t) => String(t.function?.name ?? t.name ?? ""));
  for (const n of ["create_offer", ...STEP3_TOOLS, ...STEP4_TOOLS, ...STEP5_TOOLS, "owner_statement"]) if (offered.includes(n)) fails.push(`(${mod.id}): the chat offers ${n}, a deleted tool`);
  if (mod.id === "realestate" && offered.filter((n) => n === "calculate").length !== 1) fails.push(`step 4 (${mod.id}): calculate is offered ${offered.filter((n) => n === "calculate").length} times`);
  if (mod.id === "realestate" && offered.filter((n) => n === "fill_document").length !== 1) fails.push(`step 5 (${mod.id}): fill_document is offered ${offered.filter((n) => n === "fill_document").length} times`);
}

// #73: a figure from chat is never kept as a new text field; only words marked text by nature are (customFields.ts addedValueOf).
{
  const { addedValueOf } = await import("../server/entities/customFields");
  const unmarked = addedValueOf("electricalService", { type: "text", label: "Electrical Service", value: "450A 208V three-phase" });
  if (!("why" in unmarked) || !unmarked.onFile) fails.push("#73: change_record keeps a new text field not marked textByNature again: a figure from chat goes in as words");
  if (!("added" in addedValueOf("signage", { type: "text", label: "Signage", textByNature: true, value: "Monument sign" }))) fails.push("#73: a text field marked textByNature is turned back");
}

// ── The one way of working (the owner's spec 10-22, HORIZONTAL-ONE-WAY) ───────────────────────────────────────────────────
// Kind 1: a landing page is written with draft and shown from its bound figures; the old landing page maker and fact-changer stay gone.
gone("one way, kind 1", ["create_microsite", "update_page", "execCreateMicrosite", "execUpdatePage", "CREATE_MICROSITE_FORM", "UPDATE_PAGE_FORM", "listingPageFacts", "pageFactsFor", "mergeKeyFacts"]);

// ── L108 (the owner's go 10-23): a file a read under way is reading is never opened by the turn ─────────────────────────────
// What saved so far answers, the read said as still going (marketReportReader.ts whileBeingRead, in every note of a read under way);
// open_files opens no file whose typed state is being read (chatRouter.ts notOpenedWhileRead, in its handler).
{
  const router = readFileSync("server/chatRouter.ts", "utf8");
  const reader = readFileSync("server/verticals/realestate/marketReportReader.ts", "utf8");
  if (!router.includes("notOpenedWhileRead(ids, reading?.files)")) fails.push("L108: open_files no longer keeps a file being read closed (notOpenedWhileRead)");
  for (const back of ["THE FILE ITSELF ANSWERS", "open_files to run code over", "answered from the file itself, read_file"]) if (reader.includes(back)) fails.push(`L108: the note of a read under way sends the turn to the file itself again ("${back}")`);
  if (reader.split("whileBeingRead(").length - 1 < 4) fails.push("L108: a note of a read under way (heldNote, its read-again note, readsInProgressLine) no longer carries whileBeingRead");
  const { notOpenedWhileRead } = await import("../server/chatRouter");
  const { whileBeingRead } = await import("../server/verticals/realestate/marketReportReader");
  const r = notOpenedWhileRead([1, 2], [{ id: 1, name: "a.pdf", state: "being_read" }, { id: 2, name: "b.pdf", state: "saved" }]);
  if (r.open.join() !== "2" || !r.words) fails.push(`L108: notOpenedWhileRead opens ${r.open.join(", ") || "none"} of a file being read (#1) and a saved one (#2)`);
  if (!whileBeingRead(true).includes("Never open or read")) fails.push("L108: whileBeingRead no longer says the file is never opened or read for it");
}

// ── L109 (the owner's go 10-23): every place a form leaves for a value is named, and a date in the header is filled ───────────────
// A form built here (no file of anyone's): a "Date" line also printed in its header, an empty "Use:" line, and a broker line "– of –".
// Named with none of the three, each is a place to name (docx.ts placesToName) that the letter counts as still blank and the turn is
// asked about; named (the header's Date with everyPlace true), all three are filled, the header too.
{
  const PizZip = (await import("pizzip")).default;
  const { placesToName, fillDocx, textOf, letterheadText } = await import("../server/templates/docx");
  const para = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const zip = new PizZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
  zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${[para("Date"), para("Dear (Name)"), para("Use:"), para("Commissions: The parties acknowledge that \u2013 of \u2013 and (Other Agency) are the only Brokers.")].join("")}</w:body></w:document>`);
  zip.file("word/header1.xml", `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${para("Page 2\tDate")}</w:hdr>`);
  const form = zip.generate({ type: "nodebuffer" }) as Buffer;
  const named = [{ token: "(Name)", field: "$recipientName" }, { token: "(Other Agency)", field: "$otherAgency" }];
  const left = placesToName(form, named, "optional").map((x) => x.mark).sort().join(" | ");
  if (left !== ["Date", "Use:", "\u2013"].sort().join(" | ")) fails.push(`L109: a form's unnamed places are not all found (found: ${left || "none"})`);
  const all = [...named, { token: "Date", field: "$today", everyPlace: true }, { token: "Use:", field: "use" }, { token: "\u2013 of \u2013", field: "$agentOfBusiness" }];
  if (placesToName(form, all, "optional").length) fails.push("L109: a form with every place named still has places to name");
  const out = fillDocx(form, { "(Name)": "Pat", "(Other Agency)": "Other Co", Date: "October 23, 2026", "Use:": "Industrial", "\u2013 of \u2013": "A of B Realty" }, [], all.map((p) => p.token), undefined,
    Object.fromEntries(all.map((p) => [p.token, { everyPlace: (p as { everyPlace?: boolean }).everyPlace }])));
  const body = textOf(out.buffer), head = letterheadText(out.buffer);
  if (!body.includes("Use:\tIndustrial") && !body.includes("Use: Industrial")) fails.push("L109: an empty label line named as a blank is not filled");
  if (!body.includes("that A of B Realty and")) fails.push("L109: the broker line's dashes named as a blank are not filled");
  if (!head.includes("October 23, 2026") || head.includes("Date")) fails.push("L109: a date named everyPlace true is not filled in the header");
  const kept = fillDocx(form, { Date: "October 23, 2026" }, [], ["Date"], undefined, { Date: { everyPlace: false } });
  if (!letterheadText(kept.buffer).includes("Date")) fails.push("L109: a header word named everyPlace false was written into the letterhead");
}

if (fails.length) { console.error(`consolidation: FAIL\n${fails.join("\n\n")}`); process.exit(1); }
console.log("consolidation: PASS (step 2: offers made by change_record, files saved whole, a listing's one write path for chat and files; step 3: judging tools gone, their plays read by query_records; step 4: calculate the one calculation tool; step 5: fill_document the one document tool, its fills deciding nothing; step 6: no client gate on terms, the send tools take Claude's choices; #73: a figure from chat never a new text field; L108: a file being read never opened by the turn; L109: every place a form leaves for a value is named, a header date filled)");
process.exit(0);
