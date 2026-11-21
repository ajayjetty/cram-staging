/**
 * PRINT THE MODEL-FACING TOOLS (step 1, 10-21): every tool name each place offers, for every module, with no database
 * and no network, and a check that the old read tools are offered nowhere and query_records once where it is offered.
 *   chat:       requestTools(module), as sent to Claude (toClaudeRequest), the boot check's own path
 *   background: the actions a goal step may run (shared/playbooks/runnable.ts GOAL_RUNNABLE_ACTIONS) and the reads a
 *               turn's durable steps replay (routers.ts: capabilityReads + QUERY_RECORDS)
 *   outside:    mcp.ts outsideTools' own filter (OUTSIDE_TOOLS or a capability read open outside, and a read)
 * Run: env -u DATABASE_URL npx tsx scripts/print-tools.ts
 */
const { allModules } = await import("../server/verticals/registry");
const { requestTools, toolSpecsFor } = await import("../server/chatRouter");
const { toClaudeRequest } = await import("../server/_core/claudeClient");
const { capabilityReads, capabilityReadsOutside } = await import("../server/capabilities/registry");
const { OUTSIDE_TOOLS } = await import("../server/mcp");
const { QUERY_RECORDS } = await import("../server/records/queryTool");
const { GOAL_RUNNABLE_ACTIONS } = await import("../shared/playbooks/runnable");

const OLD = ["find_records", "list_deals", "list_documents", "list_searches", "search_market", "query_listings"];
const fails: string[] = [];
const check = (where: string, names: string[], mustHaveQuery: boolean) => {
  for (const o of OLD) if (names.includes(o)) fails.push(`${where}: offers ${o}`);
  const q = names.filter((n) => n === QUERY_RECORDS).length;
  if (q > 1) fails.push(`${where}: query_records offered ${q} times`);
  if (mustHaveQuery && q !== 1) fails.push(`${where}: query_records offered ${q} times, expected 1`);
};
for (const mod of allModules()) {
  const tools = requestTools(mod as never);
  const params = { messages: [{ role: "system", content: "." }, { role: "user", content: "." }], tools, toolChoice: "auto", maxTokens: 300, reuseTtl: "1h", codeExecution: true };
  const chat = ((toClaudeRequest(params as never, "claude-opus-5-5").tools ?? []) as Array<{ name?: string }>).map((t) => String(t.name ?? "")).filter(Boolean);
  check(`chat (${mod.id})`, chat, true);
  console.log(`CHAT ${mod.id} (${chat.length}): ${chat.join(", ")}`);
  const capReads = capabilityReadsOutside(mod as never);
  const reads = new Set<string>([...Array.from(capReads), QUERY_RECORDS]);
  const outside = toolSpecsFor(mod as never).map((s) => s.function.name)
    .filter((n) => (OUTSIDE_TOOLS.includes(n) || capReads.has(n)) && reads.has(n));
  check(`outside (${mod.id})`, outside, true);
  console.log(`OUTSIDE ${mod.id} (${outside.length}): ${outside.join(", ")}`);
  const replayed = [...Array.from(capabilityReads(mod as never).keys()), QUERY_RECORDS];
  check(`background reads (${mod.id})`, replayed, true);
  console.log(`BACKGROUND READS ${mod.id} (${replayed.length}): ${replayed.join(", ")}`);
}
const goal = [...GOAL_RUNNABLE_ACTIONS] as string[];
check("background goal steps", goal, false);
console.log(`BACKGROUND GOAL STEPS (${goal.length}): ${goal.join(", ")}`);
if (fails.length) { console.error(`tool registrations: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("tool registrations: PASS (no old read tool offered anywhere; query_records once in chat, outside and background reads of every module)");
process.exit(0);
