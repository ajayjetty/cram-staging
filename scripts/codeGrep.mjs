// THE BUILD CHECKS' SEARCH OF THE CODE, without git (the live build has no .git: every Railway build from 10-21 failed on
// `git grep`, "fatal: not a git repository"). Walks the given folders and returns "path:line:text" lines, as git grep -n did.
// Options as git grep's: E (a regular expression; POSIX [[:space:]] read as \s), F (fixed text), w (whole word).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SKIP = new Set(["node_modules", "dist", ".git", "browsers"]);
const TEXT = /\.(ts|tsx|js|mjs|cjs|jsx|json|md|sql|py|html|css)$/;

function filesOf(dir) {
  let out = [];
  let names = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    if (SKIP.has(n)) continue;
    const p = join(dir, n);
    const s = statSync(p);
    if (s.isDirectory()) out = out.concat(filesOf(p));
    else if (TEXT.test(n)) out.push(p);
  }
  return out;
}

/** git grep -n, over `dirs`, leaving out the paths in `exclude`. */
export function codeGrep(pattern, { E = false, F = false, w = false, dirs, exclude = [] }) {
  const src = F ? pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : E ? pattern.replace(/\[\[:space:\]\]/g, "\\s") : pattern;
  const re = new RegExp(w ? `(?<![A-Za-z0-9_])(?:${src})(?![A-Za-z0-9_])` : src);
  const hits = [];
  for (const d of dirs) for (const f of filesOf(d)) {
    if (exclude.includes(f)) continue;
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((l, i) => { if (re.test(l)) hits.push(`${f}:${i + 1}:${l}`); });
  }
  return hits.join("\n");
}
