/**
 * HIS HOME PAGE IS PUBLIC ONLY ON HIS YES (the owner, 10-25, rule A; server/sitePublic.ts). A free check in the build:
 *   1. the rule itself: closed with no published site and no Live Page block; open with either.
 *   2. /p/<id> and /embed/page/<id> ask the rule before anything is sent (livePagePublic.ts), the draft key the only way past it.
 *   3. the spaces and blog pages link to his home only when it is open (no link to /p/<id> without homeOpen on its line).
 * Fails naming what broke. Parse-only over our own source text (no word of a user is read).
 */
import { readFileSync } from "node:fs";
import { siteOpenOf } from "../server/sitePublic";

const fails: string[] = [];
const cases: Array<[Parameters<typeof siteOpenOf>[0], number, boolean]> = [
  [{ sitePublishedAt: null }, 0, false], [{}, 0, false], [{ sitePublishedAt: null }, 1, true], [{ sitePublishedAt: new Date() }, 0, true],
];
for (const [b, n, want] of cases) if (siteOpenOf(b, n) !== want) fails.push(`siteOpenOf(${JSON.stringify(b)}, ${n}) is ${!want}, not ${want}`);

const live = readFileSync("server/livePagePublic.ts", "utf8");
// The home renderer asks the rule before it renders (his draft link the only way past), and every public route asks it.
const render = live.indexOf("renderWebsite(", live.indexOf("registerLivePageRoutes"));
const gateAt = live.lastIndexOf("await siteOpen(businessId)", render);
if (render < 0 || gateAt < 0) fails.push("server/livePagePublic.ts: the home page renders without asking siteOpen first");
else if (!/!(showDraft|draftAsked|key) && !\(await siteOpen\(businessId\)\)/.test(live.slice(gateAt - 40, gateAt + 30))) fails.push("server/livePagePublic.ts: the home gate is not 'draft link or open, else 404'");
for (const route of ['app.get("/p/:businessId"', 'app.get("/embed/page/:businessId"']) {
  const at = live.indexOf(route);
  if (at < 0) continue;
  const next = live.indexOf("app.get(", at + route.length);
  const section = live.slice(at, next < 0 ? undefined : next);
  if (!/siteOpen\(/.test(section) && !/handler\(/.test(section)) fails.push(`server/livePagePublic.ts: ${route} answers without asking siteOpen`);
}

for (const f of ["server/blogPages.ts", "server/verticals/realestate/sitePages.ts"]) {
  readFileSync(f, "utf8").split("\n").forEach((l, i) => {
    const linksHome = /href="\$\{esc\(homeUrl\(|href="\$\{esc\(`\$\{base\}\/p\/\$\{b\.id\}`\)\}"|href="\$\{esc\(siteHome/.test(l);
    if (linksHome && !/homeOpen|\.open \?|b\.open\b/.test(l)) fails.push(`${f}:${i + 1}: links to his home page without asking homeOpen`);
  });
}

if (fails.length) { console.error(`check-home-gate:\n${fails.join("\n")}`); process.exit(1); }
console.log("check-home-gate: /p/<id> and /embed/page/<id> open only on his yes; spaces and blog link home only when open");
