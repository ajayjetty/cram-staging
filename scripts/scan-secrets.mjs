// SECRETS AND PERSONAL DATA, IN EVERY FILE OF EVERY COMMIT.
//
//   node scripts/scan-secrets.mjs            every blob in the full git history
//   node scripts/scan-secrets.mjs --tree     the files of the current commit only
//
// Looks for provider keys and tokens, private keys, database addresses with a password, hosted service hosts, password
// assignments, email addresses outside the made-up domains, US phone numbers outside 555, and files that look like
// dumps, uploads, transcripts or .env files. It names what it found and where, never the whole value.
// It does not know the owner's private list of real names: run `pnpm run names:check` with that list for those.
import { execFileSync, spawnSync } from "node:child_process";

const tree = process.argv.includes("--tree");
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
const SECRET = {
  "Anthropic key": /sk-ant-[A-Za-z0-9_-]{20,}/, "OpenAI key": /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/, "AWS key": /\bAKIA[0-9A-Z]{16}\b/,
  "GitHub token": /\bgh[pousr]_[A-Za-z0-9]{30,}/, "Slack token": /\bxox[abpr]-[A-Za-z0-9-]{10,}/, "Stripe live key": /\b[sr]k_live_[A-Za-z0-9]{16,}/,
  "Twilio account id": /\bAC[0-9a-f]{32}\b/, "Google key": /\bAIza[0-9A-Za-z_-]{35}\b/, "private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  "SendGrid key": /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, "Resend key": /\bre_[A-Za-z0-9]{24,}\b/,
  "signed token": /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/,
  "database address with a password": /postgres(?:ql)?:\/\/[^:\s/]+:[^@\s]{6,}@(?!localhost|127\.0\.0\.1|db[:/]|postgres[:/])[^\s"']+/,
  "hosted database host": /\b[a-z0-9]{20}\.supabase\.co\b/, "hosted app host": /\b[a-z0-9-]+\.up\.railway\.app\b/,
  "password in code": /\b(?:password|passwd|secret|api_key|apikey)\s*[:=]\s*["'][^"'\s$<{]{8,}["']/i,
};
const PERSONAL = {
  "email outside the made-up domains": /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)\b|[a-z0-9.-]*\.example\b|[a-z0-9-]+\.test\b|yourcompany\.com\b|companyaddress\.co\.uk\b|b\.com\b|izs\.me\b|openjetty\.ai\b|anthropic\.com\b|users\.noreply\.github\.com\b|\d)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/i,
  "US phone number outside 555": /(?<![\d.])\(?\b(?!555|000)[2-9]\d{2}\)?[-. ](?!555|000)\d{3}[-. ]\d{4}\b/,
};
const RISKY_NAME = /(^|\/)\.env($|\.(?!example$))|\.(sql\.gz|dump|sqlite3?|db|csv|tsv|xlsx?|docx?|pdf|jsonl?|har|eml|msg|zip)$|transcript|chat-?log|(^|\/)uploads?\//i; // parse-only: file names
const ALLOWED_NAME = /^(package|tsconfig|components|vercel|tsconfig\.[a-z]+|evals\/(cases|last-run|history|broad-[0-9TZ-]+)|quality\/[a-z-]+|drizzle\/migrations\/meta\/[^/]+|scripts\/[a-z-]+-baseline|client\/public\/[a-z.-]+|drizzle\/schema-live-columns|scripts\/checks-[0-9]+-baseline|server\/emDashes\.frozen)\.jsonl?$|^\.vscode\/|^pnpm-lock/; // parse-only: our own config and record files

const paths = new Map();
for (const line of (tree ? git("ls-tree", "-r", "HEAD") : git("rev-list", "--objects", "--all")).split("\n")) {
  if (!line) continue;
  const [sha, p] = tree ? [line.split(/\s+/)[2], line.split("\t")[1]] : [line.slice(0, 40), line.slice(41)];
  if (p) (paths.get(sha) ?? paths.set(sha, new Set()).get(sha)).add(p);
}
const kinds = spawnSync("git", ["cat-file", "--batch-check"], { input: [...paths.keys()].join("\n"), encoding: "utf8", maxBuffer: 1 << 28 }).stdout.split("\n");
const blobs = kinds.filter((k) => k.split(" ")[1] === "blob").map((k) => k.split(" ")[0]);
const found = [];
for (const sha of blobs) {
  const data = execFileSync("git", ["cat-file", "blob", sha], { maxBuffer: 1 << 28 });
  if (data.subarray(0, 8000).includes(0)) continue;
  const text = data.toString("utf8");
  const where = [...paths.get(sha)][0];
  for (const [what, re] of Object.entries({ ...SECRET, ...PERSONAL })) {
    const m = text.match(re);
    if (m) found.push(`${what}: ${where} (${m[0].slice(0, 6)}...)`);
  }
}
const names = new Set([...paths.values()].flatMap((s) => [...s]));
for (const p of names) if (RISKY_NAME.test(p) && !ALLOWED_NAME.test(p)) found.push(`file that may hold data: ${p}`);
console.log(`scan-secrets: ${blobs.length} file version(s) in ${tree ? "the current commit" : "the full history"}, ${names.size} path(s)`);
if (found.length) { console.error(`scan-secrets: FAIL (${found.length})\n  ${[...new Set(found)].join("\n  ")}`); process.exit(1); }
console.log("scan-secrets: nothing found");
