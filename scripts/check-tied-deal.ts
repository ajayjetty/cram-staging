/**
 * deals.tiedListingId IS A DEAL'S #id (L120, 10-23): the listing's own deal a signing ties to (dealSigning.ts tieSigning; a real
 * foreign key to deals, 0076). It was compared with a listing on the market's #id in three readers. A build check over the source
 * ($0): every read of it outside its own store must go through the deal it names (that deal's own listing), in one of the forms
 * below. A new reader in another form fails until it is checked and its form named here.
 */
import { codeGrep } from "./codeGrep.mjs";

const OWN = [
  /inArray\(deals\.tiedListingId, ownDeals\)/, // the deals tied to the listing's own deals (spaceGone.ts, documentRecords.ts)
  /eq\(own\.id, deals\.tiedListingId\)/, // the deal it is tied to, joined as "own" (documentRecords.ts)
  /"tiedListingId" in \(select o\.id from deals o /, // the same in SQL (scripts)
];
// Its own store, and its declaration in the deal's contract (build-1031 keptByDoors: declared, read whole, never a comparison).
const STORE = ["drizzle/", "server/verticals/realestate/dealTrackStore.ts", "server/verticals/realestate/entities/dealTrack.ts", "server/verticals/realestate/entities/deal.ts", "scripts/check-tied-deal.ts"];
const hits = codeGrep("tiedListingId", { F: true, dirs: ["server", "scripts", "shared"] }).split("\n").filter(Boolean)
  .filter((h) => !STORE.some((s) => h.startsWith(s)))
  .filter((h) => { const code = h.split(":").slice(2).join(":").trim(); return !(code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")); });
const bad = hits.filter((h) => !OWN.some((r) => r.test(h)));
if (bad.length) { console.error(`check-tied-deal: FAIL: deals.tiedListingId read not as a deal's #id:\n  ${bad.join("\n  ")}`); process.exit(1); }
console.log(`check-tied-deal: ${hits.length} read(s) of deals.tiedListingId, each through the deal it names`);
