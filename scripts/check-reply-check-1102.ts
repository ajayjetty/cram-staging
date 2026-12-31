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
const { rejectionsFromClaims, answerFromLabels } = await import("../server/judgmentCheck");
type L = { label: string; kind?: string; names?: string[] };
type C = [judgment: string, stance: "stated" | "denied", records?: string[]];
const fails: string[] = [];
// The model's reading is handed in as typed claims: this check proves what code does with them, and reads no words.
const expect = (what: string, reply: string, claims: C[], labels: L[], want: string[]) => {
  const typed = claims.map(([judgment, stance, records]) => ({ judgment, stance, sentence: reply, records: records ?? [] }));
  const g = rejectionsFromClaims(reply, typed as never, labels as never).map((r) => `${r.denied ? "no " : ""}${r.leftOut ? "left out " : ""}${r.judgment}${r.leftOut ? `: ${r.words}` : ""}`);
  if (JSON.stringify(g) !== JSON.stringify(want)) fails.push(`${what}: gave [${g.join(", ")}], not [${want.join(", ")}]`);
};

const FITS = ["278 Haven St", "421-475 Castor St", "777 Costera Dr, space 200", "525 South Dr"];
const SEARCH: L[] = [
  { label: "fit", names: FITS }, { label: "meets_all", names: FITS },
  { label: "near_miss", names: ["1174 Castor St", "1030 N Rangeford Ave"] },
  { label: "not_on_file", names: ["455 N Whitlam Rd, space 400"] },
  { label: "not_fit", names: ["1704 Miravale Ave"] },
];
expect("a denial of the kind, with fits", "None fit.", [["meets_all", "denied"]], [{ label: "fit", names: FITS }], ["no meets_all"]);
expect("a named fit its label does not give", "1704 Miravale Ave is a fit.", [["fit", "stated", ["1704 Miravale Ave"]]], SEARCH, ["fit"]);
expect("a named fit", "278 Haven St is a fit.", [["fit", "stated", ["278 Haven St"]]], SEARCH, []);
expect("a named near miss", "1174 Castor St is a near miss.", [["near_miss", "stated", ["1174 Castor St"]]], SEARCH, []);
expect("a claim with no label", "Two meet every requirement.", [["meets_all", "stated"]], [], ["meets_all"]);
expect("a fit naming no space", "Four fit.", [["fit", "stated"]], SEARCH, []);
expect("a denial of a space that is not a fit", "1704 Miravale Ave is not a fit.", [["fit", "denied", ["1704 Miravale Ave"]]], SEARCH, []);
expect("a denial of a space that is a fit", "278 Haven St is not a fit.", [["fit", "denied", ["278 Haven St"]]], SEARCH, ["no fit"]);
expect("a denial of the kind, with no labels", "None meets every requirement.", [["meets_all", "denied"]], [], []);
expect("a number is a whole word", "100 Haven St is a fit.", [["fit", "stated", ["100 Haven St"]]], [{ label: "fit", names: ["1100 Haven St"] }, { label: "not_fit", names: ["100 Haven St"] }], ["fit"]);
expect("nothing sent, with a hold", "Nothing has been sent.", [["sent", "denied"]], [{ label: "held" }], []);
expect("nothing sent, with a send", "Nothing has been sent.", [["sent", "denied"]], [{ label: "sent" }], ["no sent"]);
expect("said live with no label", "The post is live.", [["sent", "stated"]], [], ["sent"]);
expect("said live with its label", "The post is live.", [["sent", "stated"]], [{ label: "sent" }], []);
expect("ready to send, held", "Ready to send once you say yes.", [["ready", "stated"]], [{ label: "held" }], []);
const AS_MATCH = SEARCH.map((l) => ({ ...l, kind: "market_listing" }));
const ALL = "278 Haven St, 421-475 Castor St, 777 Costera Dr, space 200 and 525 South Dr fit. 1174 Castor St and 1030 N Rangeford Ave are near misses.";
expect("every fit and near miss named", ALL, [], AS_MATCH, []);
expect("a near miss left out", ALL.replace(" and 1030 N Rangeford Ave are near misses", " is a near miss"), [], AS_MATCH, ["left out near_miss: 1030 n rangeford ave"]);
expect("a fit left out", ALL.replace("525 South Dr fit", "that is all"), [], AS_MATCH, ["left out fit: 525 south dr"]);

// 4. Each place that judges labels. parse-only: our own source files' text, read by this build check only
const src = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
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
console.log("check-reply-check-1102: PASS. Typed claims are checked against each record's own labels; posted, published and live given by sent; every judging place labels.");
process.exit(0);
