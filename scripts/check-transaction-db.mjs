// INSIDE inOneTransaction, THE DATABASE IS ASKED FOR INSIDE IT. A `db` taken before it is another connection: its writes are not in the
// transaction, and the built-in database, which has one session, waits forever. Fails on a handle named in the block and not taken there.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
const found = [];
let blocks = 0;
for (const f of execSync("git ls-files server", { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter((x) => x.endsWith(".ts"))) {
  const text = readFileSync(f, "utf8");
  for (let at = text.indexOf("inOneTransaction("); at !== -1; at = text.indexOf("inOneTransaction(", at + 1)) {
    let depth = 0, end = at + "inOneTransaction".length;
    for (; end < text.length; end++) { if (text[end] === "(") depth++; else if (text[end] === ")" && --depth === 0) break; }
    const body = text.slice(at, end);
    if (!body.includes("=>")) continue;
    blocks++;
    for (const m of body.matchAll(/\b(d|db\d?|database|sql)\.(select|selectDistinct|insert|update|delete|execute|transaction|unsafe)\(/g)) { // parse-only: code shapes, not words
      if (!new RegExp(`(const|let) ${m[1]}\\b|[(,]\\s*${m[1]}\\b[^()]*\\) =>`).test(body.slice(0, m.index))) { found.push(`${f}:${text.slice(0, at + m.index).split("\n").length}: ${m[1]}.${m[2]}`); } // parse-only: code shapes, not words
    }
  }
}
if (found.length) { console.error(`check-transaction-db: FAIL: a database handle from outside the transaction is used in it. Take it inside: const db = await getDb()\n  ${found.join("\n  ")}`); process.exit(1); }
console.log(`check-transaction-db: ${blocks} transactions, none uses a database handle from outside it`);
