// Lists every installed package by licence and fails on one that is not allowed.
import { execSync } from "node:child_process";

const BAD = /GPL|SSPL|BUSL|NC\b|UNLICENSED|PROPRIETARY/i;
// Dual licences where a permissive choice exists, and packages checked by hand (see LICENSES.md).
const FINE = new Set(["(MIT OR GPL-3.0)", "(MIT OR GPL-3.0-or-later)"]);
const CHECKED_BY_HAND = new Set(["buffers", "khroma"]);

const byLicence = JSON.parse(execSync("pnpm licenses list --json", { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
const bad = [];
let total = 0;
for (const [licence, packages] of Object.entries(byLicence).sort((a, b) => b[1].length - a[1].length)) {
  total += packages.length;
  console.log(String(packages.length).padStart(5), licence);
  if (FINE.has(licence)) continue;
  for (const p of packages) {
    if (/unknown/i.test(licence) ? !CHECKED_BY_HAND.has(p.name) : BAD.test(licence)) bad.push(`${p.name} (${licence})`);
  }
}
console.log(`${total} packages`);
if (bad.length) {
  console.error(`licences-check: FAIL\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
console.log("licences-check: no GPL, AGPL, LGPL, non-commercial or unlicensed package");
