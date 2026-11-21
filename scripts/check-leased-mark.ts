/**
 * A SPACE MARKED NO LONGER AVAILABLE IS NEVER SAID FREE (the owner 10-23: Kestrel's status said "available Jan 2027" after Halcyon
 * signed). A build check of the shared roots every reader goes through ($0, no database): the listing's reading carries the mark
 * (marketListing.ts readingOf), an option made from it has no available day and carries the mark (listingsTable.ts optionOfListing),
 * a client page's row says it as his (clientPage.ts propertyFrom), and a shortlist row keeps a mark set later (rankingKept.ts). Fails
 * with what it found.
 */
import { readingOf } from "../server/verticals/realestate/entities/marketListing";
import { optionOfListing, goneOfMark } from "../server/verticals/realestate/listingsTable";
import { propertyFrom } from "../server/verticals/realestate/clientPage";
import { readFileSync } from "node:fs";

const fails: string[] = [];
const facts = { address: "1 Check Way", space: "100", availableBy: "2027-01-01", availability: "Jan 2027", offMarketAs: "leased", offMarketOn: "2026-10-23" };
const fields = readingOf(facts as never, undefined) as Record<string, unknown>;
if (fields.offMarketAs !== "leased" || fields.offMarketOn !== "2026-10-23") fails.push("readingOf does not carry the listing's leased mark");
const o = optionOfListing({ id: "1", fileName: "check", fields: fields as never });
if (o.attributes.availableBy != null) fails.push("optionOfListing gives a leased space an available day to meet a move-in by");
if (o.attributes._offMarketAs !== "leased") fails.push("optionOfListing does not carry the leased mark");
const page = propertyFrom(o, {}) as { gone?: string | null; confirmed?: { gone?: boolean } | null };
if (!page.gone || page.confirmed?.gone !== true) fails.push("a client page's row does not say the space is leased, as his mark");
if (goneOfMark(null, null) !== null) fails.push("goneOfMark marks a space with no mark");
// A shortlist row's mark set later by markSpaceGone is never cleared by writing the shortlist again (keepRows clears every none given).
const kept = readFileSync("server/verticals/realestate/rankingKept.ts", "utf8");
if (/goneAs: r\.goneAs \?\? null/.test(kept)) fails.push("rankingKept.ts rowFacts hands keepRows a none for goneAs, which clears a row's mark"); // parse-only: our own source
// A WON DEAL'S SPACE STILL READING AVAILABLE IS OFFERED ITS MARK (L126): the close of a deal already won and its status both say the
// space's typed state (dealOps.ts wonSpaceSaid), and op space_leased marks it by the signing's rule.
const ops = readFileSync("server/verticals/realestate/entities/dealOps.ts", "utf8"), views = readFileSync("server/verticals/realestate/entities/dealViews.ts", "utf8");
if (ops.indexOf("const space = await wonSpaceSaid(businessId, d);") < 0) fails.push("a close of a deal already won does not say its space's state"); // parse-only: our own source
if (ops.indexOf("space_leased: {") < 0 || ops.indexOf("spaceTakenBySigning(businessId, d, closed") < 0) fails.push("no op marks a won deal's space as its win does"); // parse-only: our own source
if (views.indexOf("wonSpaceSaid(businessId, d)") < 0) fails.push("a won deal's status does not say its space's state"); // parse-only: our own source
// A LEASED SPACE IS NEVER LABELLED AS ON THE MARKET, AND A DEAL'S CARD SAYS ITS SPACE WAS LEASED (the owner 10-24: "listing on the
// market" on leased suites read as available; Copperleaf's deal on 610B showed only "negotiating"). The listing's and the deal's labels
// say "listing"; the deal's typed flag is on its card line (the one display path), its page (web and phone) and the board.
{
  const { MARKET_LISTING } = await import("../server/verticals/realestate/entities/marketListing");
  const { DEAL } = await import("../server/verticals/realestate/entities/deal");
  const { displayLine, displayOf } = await import("../server/entities/display");
  const label = (x: unknown) => String((x as { label?: string; plural?: string }).label ?? "") + " " + String((x as { plural?: string }).plural ?? "");
  if (label(MARKET_LISTING).indexOf("on the market") >= 0) fails.push("a listing is labelled as on the market");
  // L145: every listing card says leased, first, in words (the owner 10-24: 610B's card read "Upon negotiation" with no mark).
  const disp = (MARKET_LISTING as unknown as { display?: { card?: string[] }; facts: Record<string, { said?: Record<string, string> }> });
  if (disp.display?.card?.[0] !== "offMarketAs" || disp.facts.offMarketAs?.said?.leased !== "leased") fails.push("a listing card does not say leased first, in words");
  const dealFacts = (DEAL as unknown as { facts: Record<string, { label?: string }> }).facts;
  if (String(dealFacts.marketListingId?.label ?? "").indexOf("on the market") >= 0) fails.push("a deal's listing is labelled as on the market");
  const line = displayLine(displayOf(DEAL as never, { facts: { id: 1, title: "x", kind: "tenant_rep", stage: "negotiating", spaceGoneAs: "leased" } } as never));
  if (line.indexOf("leased") < 0) fails.push(`a deal whose space was leased reads "${line}" on its card`);
  const router = readFileSync("server/verticals/realestate/router.ts", "utf8"), panel = readFileSync("client/src/shell/dealPanel.tsx", "utf8"), page = readFileSync("client/src/pages/DealDetail.tsx", "utf8");
  if (router.indexOf("spaceGone: (deal as { spaceGoneAs?: string | null }).spaceGoneAs ?") < 0) fails.push("the deal's page is sent without its space's flag");
  if (panel.indexOf("spaceGone ? [{ name: `Flag: ") < 0 || page.indexOf("spaceGone && <span") < 0) fails.push("the web deal page does not show its space's flag");
}
if (fails.length) { console.error(`check-leased-mark: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-leased-mark: a leased space's mark reaches its reading, its option, a client page and a shortlist row; it is never given an available day");
