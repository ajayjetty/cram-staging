/**
 * THE CLIENT AND DEAL QUESTIONS ARE ONE CALL EACH, EACH A JOB (B6 with F4, the owner's build-1030). A build check ($0, no database, no model):
 *  - catch_up, client_handoff, holding_up and open_letter are brokerage tools, each taking only its typed #id, each a read;
 *  - each is a job the router reaches (server/router/jobs.ts TOOL_AREA);
 *  - the client_search handoff view and client_handoff say item 7's sections from one source (searchViews.ts handoffOfSearch, which the summary
 *    reads too); the view keeps its own text (check-handoff-1029).
 * Not covered: the summaries' content (the key runner's catch-up key, on a copy of 36).
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const { REAL_ESTATE_CAPABILITIES } = await import("../server/verticals/realestate/capabilities");
const { TOOL_AREA } = await import("../server/router/jobs");
for (const [name, key] of [["catch_up", "contactId"], ["client_handoff", "contactId"], ["holding_up", "dealId"], ["open_letter", "dealId"]] as const) {
  const c = REAL_ESTATE_CAPABILITIES.find((x) => x.name === name) as unknown as { input?: Record<string, unknown>; reads?: string } | undefined;
  if (!c) { fails.push(`${name} is not a brokerage tool`); continue; }
  if (!c.input || Object.keys(c.input).join() !== key) fails.push(`${name} takes ${Object.keys(c.input ?? {}).join(", ")}, not only ${key}`);
  if (!c.reads) fails.push(`${name} is not a read`);
  if (!TOOL_AREA[name]) fails.push(`${name} is no job: no area names it`);
}
const cs = (await import("node:fs")).readFileSync("server/verticals/realestate/clientSummary.ts", "utf8");
if (cs.indexOf("handoffOfSearch(businessId, s.id, tz)") < 0) fails.push("the summary does not say the handoff's sections from the one source");
if (fails.length) { console.error(`check-b6f-1030: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-b6f-1030: catch_up, client_handoff, holding_up and open_letter are one typed call each, each a job; the handoff's sections come from one source");
process.exit(0);
