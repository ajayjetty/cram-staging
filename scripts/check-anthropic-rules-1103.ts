/**
 * ANTHROPIC'S ACCEPTANCE, SIMULATED AT $0 (plan 11-03, Phase 0; the owner 11-03: "you will never get my live API anymore"). A build
 * check: no key, no network, no model. It builds every request the chat loop can send, the way it does (server/router/jobs.ts
 * flatToolNames; chatRouter.ts requestTools; change_record per kind; query_records per area; scripts/router-requests.ts,
 * the one builder); then claudeClient.ts toClaudeRequest, with
 * the code sandbox beside the jobs that send it) and holds what would be sent to every rule Anthropic has refused us on, or documents. Any one broken fails the build, with what it found.
 *
 *  1. Strict schema size: the strict tools' input schemas, as sent, at most 5,445 bytes in all (the size Anthropic took at
 *     stable-2026-11-02-2; at about 53,600 bytes every chat turn was refused, "The compiled grammar is too large", live 11-03 10:44).
 *  2. Strict tools at most 20; optional fields at most 24; fields of more than one type at most 16 (platform.claude.com/docs,
 *     structured outputs, "Explicit limits").
 *  3. No schema keyword strict mode refuses (claudeBrain.ts strictRefusals: numeric bounds, string lengths, open maps, ...).
 *  4. No regex feature Anthropic refuses in any tool's pattern, strict or not: lookahead, lookbehind, non-capturing groups,
 *     backreferences (zod's own email pattern carried lookaheads and every chat turn was refused, 1c5aa0104).
 *  5. At most UP_FRONT_MAX tools in one request (every tool sent is up front: none waits to be found): N, set by the owner (MASTER 0.2,
 *     11-03: 34); it only goes down. Under the router a request carries one tool, two for a job that sends the code sandbox.
 *
 * Each rule is first run on a made-up request that breaks it, so the check is shown to fail where it should before it reads the
 * real one.
 *   env -u DATABASE_URL npx tsx scripts/check-anthropic-rules-1103.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";

/** What Anthropic accepts in one request, as it took it or documents it. */
export const ANTHROPIC = { strictBytes: 5445, strictTools: 20, optional: 24, unions: 16 } as const;

/** The most tools sent in one request. The owner's N (MASTER 0.2, 11-03); lowered only, never raised. */
export const UP_FRONT_MAX = 34;
/**
 * A request shape held above N, as a known finding (desk ruling 1w, 11-03): today's count, never higher; lower fails until written here.
 * Tagged with the item that removes it: 2.2 (routing) sends one job's tool per request, and takes this line off in its merge.
 */
export const UP_FRONT_KNOWN: Record<string, { count: number; item: string }> = {};

type Sent = { name?: string; type?: string; strict?: boolean; input_schema?: Record<string, unknown> };

/**
 * The regex features Anthropic refuses, each found in a pattern. Escapes (`\(`) and character classes (`[(?]`) are read as the literal
 * characters they are, never as a group. Pure.
 */
export function refusedRegex(pattern: string): string[] {
  const out = new Set<string>();
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\") {
      const next = pattern[i + 1] ?? "";
      // parse-only: a backreference, \1 to \9 or \k<name>, outside a character class
      if (!inClass && (/[1-9]/.test(next) || next === "k")) out.add("a backreference");
      i++;
      continue;
    }
    if (inClass) { if (ch === "]") inClass = false; continue; }
    if (ch === "[") { inClass = true; continue; }
    if (ch === "(" && pattern[i + 1] === "?") {
      const a = pattern[i + 2], b = pattern[i + 3];
      if (a === "=" || a === "!") out.add("a lookahead");
      else if (a === "<" && (b === "=" || b === "!")) out.add("a lookbehind");
      else if (a === ":") out.add("a non-capturing group");
    }
  }
  return Array.from(out);
}

/** Every pattern in a schema, by where it is. Pure. */
function patternsOf(node: unknown, at: string, out: Array<{ at: string; pattern: string }>): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach((x, i) => patternsOf(x, `${at}[${i}]`, out)); return; }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === "pattern" && typeof v === "string") out.push({ at, pattern: v });
    else patternsOf(v, at ? `${at}.${k}` : k, out);
  }
}

/** What a request as built breaks, each said. */
export async function breaks(sent: Sent[], upFrontMax: number = UP_FRONT_MAX): Promise<string[]> {
  const { strictCost, strictRefusals } = await import("../server/_core/claudeBrain");
  const out: string[] = [];
  const strict = sent.filter((t) => t.strict === true);
  const bytes = strict.reduce((n, t) => n + JSON.stringify(t.input_schema ?? {}).length, 0);
  let optional = 0, unions = 0;
  for (const t of strict) { const c = strictCost(t.input_schema ?? {}); optional += c.optional; unions += c.unions; }
  if (bytes > ANTHROPIC.strictBytes) out.push(`strict schemas are ${bytes.toLocaleString("en-US")} bytes, Anthropic took ${ANTHROPIC.strictBytes.toLocaleString("en-US")}`);
  if (strict.length > ANTHROPIC.strictTools) out.push(`${strict.length} strict tools, the limit is ${ANTHROPIC.strictTools}`);
  if (optional > ANTHROPIC.optional) out.push(`${optional} optional fields across strict tools, the limit is ${ANTHROPIC.optional}`);
  if (unions > ANTHROPIC.unions) out.push(`${unions} fields of more than one type across strict tools, the limit is ${ANTHROPIC.unions}`);
  for (const t of strict) for (const r of strictRefusals(t.input_schema ?? {}, String(t.name ?? ""))) out.push(`strict mode refuses ${r}`);
  const upFront = sent.length;
  if (upFront > upFrontMax) out.push(`${upFront} tools sent up front, ${upFrontMax === UP_FRONT_MAX ? "the owner's N is" : "held at"} ${upFrontMax}`);
  else if (upFrontMax !== UP_FRONT_MAX && upFront < upFrontMax) out.push(`${upFront} tools sent up front, held at ${upFrontMax}: write ${upFront} (or take the line off at ${UP_FRONT_MAX} or under) in UP_FRONT_KNOWN in this change`);
  for (const t of sent) {
    const found: Array<{ at: string; pattern: string }> = [];
    patternsOf(t.input_schema ?? {}, "", found);
    for (const p of found) for (const f of refusedRegex(p.pattern)) out.push(`${t.name}.${p.at}: its pattern has ${f}, which Anthropic refuses: ${p.pattern.slice(0, 80)}`);
  }
  return out;
}

/** The strict size and counts of a request as built, for the build log. Pure but for the import. */
async function measure(sent: Sent[]) {
  const { strictCost } = await import("../server/_core/claudeBrain");
  const strict = sent.filter((t) => t.strict === true);
  let optional = 0, unions = 0;
  for (const t of strict) { const c = strictCost(t.input_schema ?? {}); optional += c.optional; unions += c.unions; }
  return { tools: strict.length, bytes: strict.reduce((n, t) => n + JSON.stringify(t.input_schema ?? {}).length, 0), optional, unions, upFront: sent.length };
}

async function main() {
  const fails: string[] = [];

  // ── 1. Each rule fails on a made-up request that breaks it ─────────────────────────────────────────────────
  const obj = (props: Record<string, unknown>, required: string[]) => ({ type: "object", properties: props, required, additionalProperties: false });
  const big = "x".repeat(ANTHROPIC.strictBytes);
  const cases: Array<{ what: string; sent: Sent[] }> = [
    { what: "strict schemas over 5,445 bytes", sent: [{ name: "big", strict: true, input_schema: obj({ a: { type: "string", description: big } }, ["a"]) }] },
    { what: "21 strict tools", sent: Array.from({ length: 21 }, (_, i) => ({ name: `t${i}`, strict: true, input_schema: obj({ a: { type: "string" } }, ["a"]) })) },
    { what: "25 optional fields", sent: [{ name: "o", strict: true, input_schema: obj(Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`f${i}`, { type: "string" }])), []) }] },
    { what: "17 fields of more than one type", sent: [{ name: "u", strict: true, input_schema: obj(Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`f${i}`, { type: ["string", "number"] }])), Array.from({ length: 17 }, (_, i) => `f${i}`)) }] },
    { what: "a numeric bound in a strict schema", sent: [{ name: "b", strict: true, input_schema: obj({ n: { type: "number", minimum: 0 } }, ["n"]) }] },
    // zod's own email pattern (before 1c5aa0104), as it was sent: lookaheads.
    { what: "zod's email pattern (lookahead)", sent: [{ name: "e", strict: false, input_schema: obj({ email: { type: "string", pattern: "^(?!\\.)(?!.*\\.\\.)([A-Za-z0-9_'+\\-\\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\\-]*\\.)+[A-Za-z]{2,}$" } }, ["email"]) }] },
    { what: "a lookbehind", sent: [{ name: "lb", input_schema: obj({ s: { type: "string", pattern: "(?<=a)b" } }, ["s"]) }] },
    { what: "a non-capturing group", sent: [{ name: "nc", input_schema: obj({ s: { type: "string", pattern: "^(?:ab)+$" } }, ["s"]) }] },
    { what: "a backreference", sent: [{ name: "br", input_schema: obj({ s: { type: "string", pattern: "^(a)\\1$" } }, ["s"]) }] },
    { what: `${UP_FRONT_MAX + 1} tools up front`, sent: Array.from({ length: UP_FRONT_MAX + 1 }, (_, i) => ({ name: `u${i}`, input_schema: obj({ a: { type: "string" } }, ["a"]) })) },
  ];
  for (const k of cases) if (!(await breaks(k.sent)).length) fails.push(`the check passed ${k.what}`);
  // And passes what Anthropic takes: an escaped paren, a class holding "(?", a plain group, at the limits.
  const fine: Sent[] = [{ name: "ok", strict: true, input_schema: obj({ s: { type: "string", pattern: "^\\(?[0-9]{3}[(?=]*(ab)+$" } }, ["s"]) }];
  const atN: Sent[] = Array.from({ length: UP_FRONT_MAX }, (_, i) => ({ name: `n${i}`, input_schema: obj({ a: { type: "string" } }, ["a"]) }));
  const ups = (n: number): Sent[] => Array.from({ length: n }, (_, i) => ({ name: `h${i}`, input_schema: obj({ a: { type: "string" } }, ["a"]) }));
  if (!(await breaks(ups(36), 35)).length) fails.push("the check passed 36 up front on a shape held at 35");
  if (!(await breaks(ups(34), 35)).length) fails.push("the check passed 34 up front on a shape held at 35 without the lower count written down");
  if ((await breaks(ups(35), 35)).length) fails.push("the check failed 35 up front on a shape held at 35");
  if ((await breaks(atN)).length) fails.push(`the check failed ${UP_FRONT_MAX} tools up front, the owner's N: ${(await breaks(atN)).join("; ")}`);
  if ((await breaks(fine)).length) fails.push(`the check failed a request Anthropic takes: ${(await breaks(fine)).join("; ")}`);

  // ── 2. Every request the router sends, as built ─────────────────────────────────────────────────────────────
  const { moduleById } = await import("../server/verticals/registry");
  const { routerRequests } = await import("./router-requests");
  const brokerage = moduleById("realestate");
  if (!brokerage) throw new Error("no real estate module");
  for (const [label, mod] of [["a brokerage", brokerage], ["a business with no trade", null]] as const) {
    const requests = await routerRequests(mod);
    let most = 0, mostStrict = 0;
    for (const r of requests) {
      for (const b of await breaks(r.sent)) fails.push(`${label}, ${r.what}: ${b}`);
      most = Math.max(most, r.sent.length); mostStrict = Math.max(mostStrict, (await measure(r.sent)).bytes);
    }
    console.log(`${label}: ${requests.length} requests the router can send; at most ${most}/${UP_FRONT_MAX} tools in one; strict schemas at most ${mostStrict.toLocaleString("en-US")}/${ANTHROPIC.strictBytes.toLocaleString("en-US")} bytes in one`);
  }

  if (fails.length) {
    console.error(`check-anthropic-rules-1103: FAIL (what Anthropic would refuse)\n${fails.map((f) => `  - ${f}`).join("\n")}`);
    process.exit(1);
  }
  console.log("check-anthropic-rules-1103: pass (every request the router sends holds to every rule Anthropic has refused us on; no key, no network)");
  process.exit(0);
}

await main();
