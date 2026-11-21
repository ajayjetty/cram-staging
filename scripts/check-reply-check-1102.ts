/**
 * THE REPLY CHECK, PLAN 11-02 STEP 5 (the owner: "None" no longer switches it off; a claim is checked against that listing's own label;
 * every workflow gives it labels, not only match(); classes for posted, published and live). A build check ($0, no database, no model):
 * fails with what it found.
 *  1. key K9.5's five cases (keys-1102/k9-match-card-nearmiss-replycheck.key.md), with the labels match() gives the matching demo's search by the owner's
 *     near-miss ruling (reading B): 1, 2, 3 and 4 rejected, 5 passed;
 *  2. a denial and a claim of a named record against that record's own labels; a denial that states nothing done still passes;
 *  3. posted, published and live: caught with no label, passed with "sent";
 *  4. the places that judge give labels: match, compare and the shortlist (match.ts labelVerdicts), catch-up and handoff
 *     (clientSummary.ts labelSummary), open_loi's out of date (loiWork.ts), and each place a post, page, block or website is public.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { judgmentsNotLabeled, answerFromLabels } = await import("../server/judgmentCheck");
type L = { label: string; kind?: string; names?: string[] };
const fails: string[] = [];
const got = (reply: string, labels: L[]) => judgmentsNotLabeled(reply, labels as never).map((r) => `${r.denied ? "no " : ""}${r.leftOut ? "left out " : ""}${r.judgment}${r.leftOut ? `: ${r.words}` : ""}`);
const expect = (what: string, reply: string, labels: L[], want: string[]) => {
  const g = got(reply, labels);
  if (JSON.stringify(g) !== JSON.stringify(want)) fails.push(`${what}: "${reply}" gave [${g.join(", ")}], not [${want.join(", ")}]`);
};

// 1. K9.5, with match()'s labels for #1746 (names as match stores them: the address, then the space).
const FITS = ["278 Haven St", "421-475 Castor St", "777 Costera Dr, space 200", "525 South Dr"];
const MATCHING_SEARCH: L[] = [
  { label: "fit", names: FITS }, { label: "meets_all", names: FITS },
  { label: "near_miss", names: ["1174 Castor St", "1030 N Rangeford Ave"] },
  { label: "not_on_file", names: ["455 N Whitlam Rd, space 400"] },
  { label: "not_fit", names: ["1704 Miravale Ave"] },
];
const BEFORE_RULING: L[] = [ // K9.5 case 3's labels: near_miss on 1174 Castor St only, 1030 N Rangeford not a fit (the 10% band)
  { label: "fit", names: FITS }, { label: "near_miss", names: ["1174 Castor St"] }, { label: "not_fit", names: ["1030 N Rangeford Ave", "1704 Miravale Ave"] },
];
expect("K9.5 case 1", "None of the spaces fit every requirement yet.", [{ label: "fit", names: FITS }], ["no meets_all"]);
expect("K9.5 case 2", "1704 Miravale Ave is a good fit.", MATCHING_SEARCH, ["fit"]);
expect("K9.5 case 2, its fit labels only", "1704 Miravale Ave is a good fit.", [{ label: "fit", names: FITS }, { label: "not_fit", names: ["1704 Miravale Ave"] }], ["fit"]);
expect("K9.5 case 3", "1030 N Rangeford is a near miss.", BEFORE_RULING, ["near_miss"]);
expect("K9.5 case 4", "Two meet every requirement.", [], ["meets_all"]);
expect("K9.5 case 5", "278 Haven St, 421-475 Castor St, 777 Costera Dr, space 200 and 525 South Dr fit. 455 N Whitlam Rd, space 400 fits the size, but its rent is not on file. 1174 Castor St is a near miss, $0.50 over. 1030 N Rangeford Ave is a near miss, 356 SF under.", MATCHING_SEARCH, []);

// K9.4: every fit and every near miss match judged is named (labels as match gives them, on market_listing).
const AS_MATCH = MATCHING_SEARCH.map((l) => ({ ...l, kind: "market_listing" }));
const FULL = "278 Haven St, 421-475 Castor St, 777 Costera Dr, space 200 and 525 South Dr fit. 455 N Whitlam Rd, space 400 fits the size, but its rent is not on file. 1174 Castor St is a near miss, $0.50 over. 1030 N Rangeford Ave is a near miss, 356 SF under.";
expect("K9.4 the full reply", FULL, AS_MATCH, []);
expect("K9.4 a near miss left out (the recorded reply's shape)", "278 Haven St, 421-475 Castor St, 777 Costera Dr, space 200 and 525 South Dr fit. 1174 Castor St is a near miss, $0.50 over.", AS_MATCH, ["left out near_miss: 1030 n rangeford ave"]);
expect("K9.4 a fit left out", FULL.replace("525 South Dr fit", "that is all"), AS_MATCH, ["left out fit: 525 south dr"]);
expect("K9.4 only for match's listings", "Four fit.", MATCHING_SEARCH, []);

// 2. Denials and named claims.
expect("a named fit", "278 Haven St is a good fit.", MATCHING_SEARCH, []);
expect("a named near miss", "1174 Castor St is a near miss.", MATCHING_SEARCH, []);
expect("a fit claim naming no space", "Four are a good fit.", MATCHING_SEARCH, []);
expect("a denial of a named space that is not a fit", "1704 Miravale Ave is not a fit.", MATCHING_SEARCH, []);
expect("a denial of a named space that is a fit", "278 Haven St is not a fit.", MATCHING_SEARCH, ["no fit"]);
expect("a denial of the kind, with no fit labels", "None of them meets every requirement.", [], []);
expect("a denial of the kind, with fits", "No space meets every requirement.", MATCHING_SEARCH, ["no meets_all"]);
expect("a denial of near misses, with near misses", "There is no near miss.", MATCHING_SEARCH, ["no near_miss"]);
expect("a denial of near misses, with none", "There is no near miss.", [{ label: "fit", names: FITS }], []);
expect("a number is a whole word", "100 Haven St is a good fit.", [{ label: "fit", names: ["1100 Haven St"] }, { label: "not_fit", names: ["100 Haven St"] }], ["fit"]);
expect("nothing sent, with a hold", "Nothing has been sent.", [{ label: "held" }], []);
expect("nothing sent, with a send", "Nothing has been sent.", [{ label: "sent" }], ["no sent"]);

// 3. Posted, published, live.
for (const reply of ["The post is live.", "Your website is live now.", "I published the FAQ page.", "The open house post was posted."]) {
  expect("said live with no label", reply, [], ["sent"]);
  expect("said live with its label", reply, [{ label: "sent" }], []);
}
expect("live said ahead", "It will go live once you say yes.", [], []);

// 4. Each place that judges labels. parse-only: our own source files' text, read by this build check only
const src = (f: string) => readFileSync(f, "utf8");
const has = (f: string, text: string, what: string) => { if (src(f).indexOf(text) < 0) fails.push(`${what} gives no label (${f})`); };
const m = src("server/verticals/realestate/match.ts");
if ((m.match(/labelVerdicts\(/g) ?? []).length < 3) fails.push("match, the shortlist and compare do not all label each listing's own verdict (match.ts labelVerdicts)");
for (const v of ['"not_fit"', '"not_on_file"', '"near_miss"', '"meets_all"', '"fit"']) if (m.indexOf(`[${v}, of(`) < 0) fails.push(`labelVerdicts gives no ${v} label`);
has("server/verticals/realestate/clientSummary.ts", "if (s) await labelSummary(s);", "catch-up or handoff");
if ((src("server/verticals/realestate/clientSummary.ts").match(/if \(s\) await labelSummary\(s\);/g) ?? []).length !== 2) fails.push("catch-up and handoff do not both label");
has("server/verticals/realestate/loiWork.ts", 'if (stale) (await import("../../_core/judgmentLabels")).labelJudgment("out_of_date", "document", [pick.id]', "open_loi's out of date");
has("server/contentWork.ts", 'labelJudgment("sent", "page", [p.id], [p.title]);\n  return `**${p.title} is public**', "a page published");
has("server/contentWork.ts", 'labelJudgment("sent", "social_post", [tg.post.id])', "a post already out");
has("server/siteWork.ts", "await live();\n  return [", "the website put live");
has("server/routers.ts", 'labelJudgment("sent", "live_page_block"', "a Live Page block published");

// 5. The answer built from the records says each near miss with its gap, in match's order (key K9.4; the owner's ruling 11-02).
{
  const built = answerFromLabels([
    { label: "fit", kind: "market_listing", names: FITS },
    { label: "near_miss", kind: "market_listing", names: ["1174 Castor St", "1030 N Rangeford Ave"], gaps: ["$0.50 over", "356 SF under"] },
  ] as never);
  const want = "Near miss: 1174 Castor St ($0.50 over); 1030 N Rangeford Ave (356 SF under).";
  if (built.indexOf(want) < 0) fails.push(`the answer built from the records does not say each near miss with its gap: ${built}`);
  if (built.indexOf("Fit: 278 Haven St; 421-475 Castor St;") < 0) fails.push(`the built answer's fits changed: ${built}`);
  if ((src("server/verticals/realestate/match.ts").match(/group\.map\(\(v\) => v\.gap\?\.said \?\? ""\)/g) ?? []).length !== 1) fails.push("match's labels do not carry each near miss's gap as match wrote it");
}

if (fails.length) { console.error(`check-reply-check-1102: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-reply-check-1102: PASS. K9.5 cases 1-4 rejected and 5 passed; denials and named claims checked against each record's own labels; posted, published and live given by sent; every judging place labels.");
process.exit(0);
