/**
 * EVERY MIGRATION NOT APPLIED IS SAID MISSING, WHEREVER IT STANDS IN THE JOURNAL (the release lane 10-25: after a merge 0172 sat before
 * 0174, already applied on live; dbVersion counted only the entries after the newest applied one, so the boot check said "up to date" and
 * uploads ran while 0172 had never run). A build check ($0, no database): the pure rule (dbVersion.ts missingOf) on an out-of-order case,
 * a byName entry, and the upload pipeline's own tags; and migrationState uses it.
 * APPLIED BY HASH ONLY (the desk, 10-27): two entries sharing a journal time, one applied and one not, report the unapplied one missing.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { missingOf, appliedByHash, UPLOAD_PIPELINE_TAGS } = await import("../server/dbVersion");
const fails: string[] = [];
const list = [{ tag: "0170_a", byName: false }, { tag: "0171_b", byName: false }, { tag: "0172_c", byName: false }, { tag: "0173_once", byName: true }, { tag: "0174_d", byName: false }];
const applied = new Set(["0170_a", "0171_b", "0174_d"]);
const got = missingOf(list, (e) => applied.has(e.tag));
if (JSON.stringify(got) !== JSON.stringify(["0172_c"])) fails.push(`an entry before the newest applied one, never run, is not said missing: ${JSON.stringify(got)}`);
if (missingOf(list, () => true).length) fails.push("a fully applied journal says something is missing");
const pipe = [{ tag: UPLOAD_PIPELINE_TAGS[0], byName: true }];
if (JSON.stringify(missingOf(pipe, () => false)) !== JSON.stringify([UPLOAD_PIPELINE_TAGS[0]])) fails.push("an upload pipeline tag not applied is not said missing");
// Two migrations at one journal time (as live's 0171 and trust's 0167): the applied one's hash is recorded, the other's is not.
const twins = [{ tag: "0171_a", byName: false, when: 1806700000000, hash: "h-0171" }, { tag: "0167_b", byName: false, when: 1806700000000, hash: "h-0167" }];
const twinsMissing = missingOf(twins, appliedByHash(["h-0171"]));
if (JSON.stringify(twinsMissing) !== JSON.stringify(["0167_b"])) fails.push(`a migration sharing its journal time with an applied one is not said missing: ${JSON.stringify(twinsMissing)}`);
const ver = readFileSync("server/dbVersion.ts", "utf8");
if (ver.indexOf("const has = appliedByHash(applied.map((r) => r.hash));") < 0 || /times\.has\(|\.when\)\s*\|\||\|\|\s*\w+\.has\(e\.when\)/.test(ver)) fails.push("migrationState counts a migration applied by something other than its file's hash"); // parse-only: our own source
if (ver.indexOf("const missing = missingOf(list, has);") < 0) fails.push("migrationState does not use the one rule");
if (fails.length) { console.error(`check-db-version: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-db-version: every journal entry not applied is missing, wherever it stands (an out-of-order 0172 before an applied 0174 is caught); applied by file hash only (two at one journal time, one not run, is caught)");
