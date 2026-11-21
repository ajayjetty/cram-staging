/**
 * OUTSIDE CONTENT REACHES HIS WEBSITE ONLY ON HIS WORD (tracker 21-25 W1; TRACE-1103 items 1 and 3: a test account's profile named another
 * firm's website, and its text, photos and links went on his draft). A build check ($0: no network, no paid lookup, no database):
 *  1. a profile website he has not listed is found, never his (resolveOwnWebsite { his, found });
 *  2. with nothing said, gathering the site's sources reads nothing outside: no site text, no web lookup, no photos copied; what was
 *     found is named (found.site, webLookup not_asked);
 *  3. an earlier read that holds a site he has not listed, or photos without his yes, is not reused;
 *  4. build_website takes only the three fields DECISIONS 1ck 1 allows (ownSources, webContent, foundPhotos) beside `about`;
 *  5. a rebuild drops a photo copied from an outside site without his yes (siteWork.ts outsidePhotosOff).
 * Red on f2b1423fe (resolveOwnWebsite returns the profile's site as his; the build has no answer); green on the tracker branch.
 * Not covered: his site read once he lists it, and the lookup on his yes (network and paid engines; the gate's run covers the first).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const assets = await import("../server/businessAssets");
const sources = await import("../server/siteSources");

// 1. His site is the one he lists.
const r = await (assets.resolveOwnWebsite as unknown as (b: Record<string, unknown>) => Promise<unknown>)({ id: 1, name: "Gate Firm", website: "https://namesake.invalid/" });
if (typeof r === "string" || !r || (r as { his?: string }).his !== "" || (r as { found?: string }).found !== "https://namesake.invalid/") fails.push(`1: a profile website he has not listed is read as his (${JSON.stringify(r)})`);
const listed = await (assets.resolveOwnWebsite as unknown as (b: Record<string, unknown>) => Promise<{ his: string; found: string }>)({ id: 1, name: "Gate Firm", website: "https://www.namesake.invalid", siteSourcesHis: ["namesake.invalid"] });
if (listed?.his !== "namesake.invalid" || listed?.found !== "") fails.push(`1: a site he listed is not his (${JSON.stringify(listed)})`);

// 2. Nothing said: nothing outside is read (no network here: a read would fail the check by time or error).
const g = await sources.gatherSources({ id: 1, name: "Gate Firm", address: "1 Test Way, Testville, CA", website: "https://namesake.invalid/" } as never, null);
if (g.site || g.text || g.publicText || g.photos?.length || Object.keys(g.social ?? {}).length) fails.push(`2: with nothing said, outside content was read (${JSON.stringify(g).slice(0, 200)})`);
if (g.found?.site !== "https://namesake.invalid/" || g.found?.webLookup !== "not_asked") fails.push(`2: what was found is not named (${JSON.stringify(g.found)})`);

// 3. An earlier read that does not fit his answer is not reused.
const earlier = { at: new Date().toISOString(), site: "https://namesake.invalid/", text: "another firm's words", photos: ["https://store.invalid/p.jpg"] };
const again = await sources.gatherSources({ id: 1, name: "Gate Firm", website: "https://namesake.invalid/" } as never, earlier as never);
if (again.text === "another firm's words" || again.photos?.length) fails.push("3: an earlier read of a site he has not listed was reused");

// 4. build_website's inputs: about and the three fields only.
const web = src("server/capabilities/horizontal/web.ts");
const build = web.slice(web.indexOf("const BUILD_WEBSITE = defineCapability({"), web.indexOf("const EDIT_WEBSITE = defineCapability({"));
const inputs = (build.slice(build.indexOf("input: {"), build.indexOf("},", build.indexOf("input: {"))).match(/^\s{4}([a-zA-Z]+):/gm) ?? []).map((x) => x.trim().replace(":", "")); // parse-only: our own source
if (JSON.stringify(inputs.sort()) !== JSON.stringify(["about", "foundPhotos", "ownSources", "webContent"])) fails.push(`4: build_website's inputs are ${JSON.stringify(inputs)}, not about plus the three fields of 1ck`);

// 5. A rebuild drops outside photos without his yes.
const work = src("server/siteWork.ts");
if (work.indexOf("const content = outsidePhotosOff(site, kept);") < 0 || work.indexOf("if ((biz as { siteFoundPhotosYes?: boolean | null }).siteFoundPhotosYes === true) return content;") < 0) fails.push("5: a rebuild keeps photos from an outside site without his yes");

if (fails.length) { console.error(`check-site-sources-1104: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-site-sources-1104: a site is his only when he lists it; with nothing said nothing outside is read and what was found is named; an earlier read that does not fit is not reused; build_website takes only his three answers; outside photos leave a rebuild without his yes");
process.exit(0);
