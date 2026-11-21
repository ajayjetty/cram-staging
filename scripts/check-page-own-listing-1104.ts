/**
 * A PAGE ADVERTISES ONLY WHAT HE MAY ADVERTISE, AT EVERY PAGE DOOR (tracker 21-25 W2; TRACE-1103 item 7: page #292 advertised his
 * client's target space, a market listing, "for lease", though the own-listing rule refused the same at another door). A build check
 * ($0, no database): fails with what it found.
 *  1. every page store door (pages.ts makePage, changePage, keepGrowthState) asks the one rule (notOnSite) before it writes;
 *  2. the rule is the trade's own (verticals' notOnSiteWhy; a brokerage's is sitePages.ts notForSite, no copy);
 *  3. the draft tool's page refuses a market listing or a deal kept off his site, as data (refused "not_his_listing");
 *  4. a page tied to no deal is not stopped (notOnSite with none is null).
 * Red on f2b1423fe (no page store door asked the rule; the draft tool's page took a market listing); green on the tracker branch.
 * Not covered: a page about a space with no typed link to it (code reads no words, rule 4); the gate's run covers a real refusal.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const pages = src("server/pages.ts");
for (const door of ["export async function makePage(", "export async function changePage(", "export async function keepGrowthState("]) {
  const at = pages.indexOf(door);
  const body = at < 0 ? "" : pages.slice(at, pages.indexOf("\n}\n", at));
  if (at < 0 || body.indexOf("await notOnSite(businessId,") < 0) fails.push(`1: ${door.replace("export async function ", "").replace("(", "")} writes a page without asking the own-listing rule`);
}
const re = src("server/verticals/realestate/index.ts");
if (re.indexOf("notOnSiteWhy: async (businessId, dealId) =>") < 0 || re.indexOf('return (await import("./sitePages")).notForSite(deal as never);') < 0) fails.push("2: the trade's rule for a page is not notForSite itself");
const drafts = src("server/drafts.ts");
if (drafts.indexOf('refused: "not_his_listing"') < 0 || drafts.indexOf('const market = linked.filter((l) => l.kind === "listing")') < 0) fails.push("3: the draft tool's page takes a market listing or a deal kept off his site");
const mod = await import("../server/pages") as { notOnSite?: (b: number, d: unknown) => Promise<string | null> };
if (!mod.notOnSite) fails.push("4: there is no notOnSite rule");
else if ((await mod.notOnSite(1, null)) !== null) fails.push("4: a page tied to no deal is stopped");
if (fails.length) { console.error(`check-page-own-listing-1104: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-page-own-listing-1104: every page door asks the trade's own-listing rule (notForSite); the draft tool's page refuses a market listing or a deal kept off his site, as data");
process.exit(0);
