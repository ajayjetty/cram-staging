/**
 * BOOT CHECK: the server loads, and the chat's tools for a brokerage are made, with no database and no network.
 *
 * Loads every module the server's start file (server/_core/index.ts) imports, read from that file itself, so what loads
 * here is what loads when the server starts (every module, tool definition and form, the tRPC router with its inputs);
 * then builds the full tool list one brokerage turn offers (chatRouter.ts requestTools, the loop's own function) and puts
 * it through the translation to Claude's request (claudeClient.ts toClaudeRequest), which turns every form into its JSON
 * schema. Prints the tool count. Exits 1 on any throw. No model call, no database read.
 *
 *   env -u DATABASE_URL npx tsx scripts/boot-check.ts
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

async function main(): Promise<void> {
  const started = Date.now();
  // No .env is read: the check runs with no database whatever file sits beside it.
  process.env.DOTENV_CONFIG_PATH = "/dev/null";
  // The payments client is made when its module loads and refuses an empty key; a stand-in that is never sent anywhere
  // (nothing here makes a request) lets it load as it does on the server, where the key is set.
  process.env.STRIPE_SECRET_KEY ||= "sk_test_boot_check_never_sent";
  if (process.env.DATABASE_URL) throw new Error("run with DATABASE_URL unset: env -u DATABASE_URL npx tsx scripts/boot-check.ts");
  const coreDir = resolve(dirname(fileURLToPath(import.meta.url)), "../server/_core");
  const source = readFileSync(resolve(coreDir, "index.ts"), "utf8");
  const specifiers = [...source.matchAll(/^import\s+(?:[^"';]*?from\s+)?["']([^"']+)["'];?\s*$/gm)].map((m) => m[1]);
  let loaded = 0;
  for (const s of specifiers) {
    const target = s.startsWith(".") ? pathToFileURL(resolve(coreDir, s.endsWith(".ts") ? s : `${s}.ts`)).href : s;
    try {
      await import(target);
    } catch (e) {
      // A directory module (../verticals/realestate) is its index.
      if (s.startsWith(".") && (e as { code?: string }).code === "ERR_MODULE_NOT_FOUND") await import(pathToFileURL(resolve(coreDir, s, "index.ts")).href);
      else throw e;
    }
    loaded++;
  }
  const { requestTools } = await import("../server/chatRouter");
  const { moduleById } = await import("../server/verticals/registry");
  const { toClaudeRequest } = await import("../server/_core/claudeClient");
  const { allEntities } = await import("../server/entities/registry");
  const brokerage = moduleById("realestate");
  if (!brokerage) throw new Error("no real estate module");
  const entities = await allEntities();
  const tools = requestTools(brokerage as never);
  const params = { messages: [{ role: "system", content: "." }, { role: "user", content: "." }], tools, toolChoice: "auto", maxTokens: 300, reuseTtl: "1h", codeExecution: true };
  const { tools: sent } = toClaudeRequest(params as never, "claude-opus-5-5");
  const names = (sent ?? []).map((t) => String((t as { name?: string }).name ?? ""));
  const twice = names.filter((n, i) => n && names.indexOf(n) !== i);
  if (twice.length) throw new Error(`tools sent twice: ${twice.join(", ")}`);
  // EVERY FIELD OF EVERY TOOL SAYS ITS TYPE, AS SENT (live 10-20: search_files' files went as its description alone when
  // the tool was carried up front and strict, and Claude refused every call). Each tool is built as it goes: in the whole
  // list (above) and alone, as the router sends it (one tool a round, plan 11-03 item 2.2); a property, an array's items or a
  // choice's member with no type (nor anyOf, enum or const) fails the build. An open map's value may be any value ({}).
  const untyped = (node: unknown, at: string, out: string[]): void => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    const n = node as Record<string, unknown>;
    if (!["type", "anyOf", "oneOf", "allOf", "enum", "const", "$ref"].some((k) => k in n)) out.push(`${at} = ${JSON.stringify(n)}`);
    for (const [k, v] of Object.entries((n.properties ?? {}) as Record<string, unknown>)) untyped(v, `${at}.${k}`, out);
    if (n.items) untyped(n.items, `${at}[]`, out);
    for (const c of ["anyOf", "oneOf", "allOf"]) (Array.isArray(n[c]) ? (n[c] as unknown[]) : []).forEach((m, i) => untyped(m, `${at}.${c}[${i}]`, out));
  };
  const sentAs = (list: unknown[]) => (toClaudeRequest({ ...params, tools: list } as never, "claude-opus-5-5").tools ?? []) as Array<{ name?: string; input_schema?: unknown; strict?: boolean }>;
  const noType: string[] = [];
  const requests = [sent ?? [], ...tools.map((t) => sentAs(requestTools(brokerage as never, { onlyTools: [t.function.name] })))];
  for (const req of requests) for (const t of req) if (t.input_schema) untyped(t.input_schema, `${t.name}${t.strict ? " (strict)" : ""}`, noType);
  if (noType.length) throw new Error(`tool fields sent with no type:\n  ${Array.from(new Set(noType)).join("\n  ")}`);
  console.log(`tool schemas: every field typed in ${requests.length} requests (the whole list, and each tool alone)`);
  // EVERY STRICT TOOL USES ONLY WHAT CLAUDE'S STRICT MODE TAKES (live 10-20, turn 3898: "For 'integer' type, properties
  // exclusiveMinimum, maximum are not supported" refused every call while a tool was carried strict). The supported set is
  // Anthropic's documented list, kept beside the converter (claudeBrain.ts STRICT_KEYWORDS, STRICT_FORMATS, strictRefusals).
  const { strictRefusals } = await import("../server/_core/claudeBrain");
  const notStrictReady: string[] = [];
  let strictSent = 0;
  for (const req of requests) for (const t of req) if (t.strict && t.input_schema) { strictSent++; notStrictReady.push(...strictRefusals(t.input_schema, String(t.name))); }
  if (notStrictReady.length) throw new Error(`strict tool fields Claude's strict mode refuses (${new Set(notStrictReady).size}):\n  ${Array.from(new Set(notStrictReady)).join("\n  ")}`);
  console.log(`strict schemas: ${strictSent} strict tool sends in ${requests.length} requests use only Claude's supported keywords`);
  // EVERY ANSWER FORM A CALL ASKS FOR (output_config.format) IS ONE CLAUDE'S STRICT MODE TAKES (live 10-20, the report reader's
  // layout map: "Enum value 'sq_ft' does not match declared type ['string', 'null']" refused the call before the model ran).
  // A call takes only a form declared where its module loads (server/_core/outputForms.ts); each declared form is put through
  // the translation to Claude's request, as a call sends it, and the same check as the strict tools'.
  // Every module that declares one is loaded here (a module the server loads only when it is used, the report reader, too):
  // each server file that imports outputForms.ts, found by its import line.
  const serverDir = resolve(coreDir, "..");
  const declaring = (readdirSync(serverDir, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith("outputForms.ts"))
    .filter((f) => /from\s+["'][./]*(?:_core\/)?outputForms["']/.test(readFileSync(resolve(serverDir, f), "utf8")));
  for (const f of declaring) await import(pathToFileURL(resolve(serverDir, f)).href);
  const { declaredOutputForms } = await import("../server/_core/outputForms");
  const forms = declaredOutputForms();
  const formRefusals: string[] = [];
  for (const f of forms) {
    const sentForm = toClaudeRequest({ messages: params.messages, outputSchema: f, maxTokens: 300 } as never, "claude-opus-5-5").output_config?.format;
    if (!sentForm || sentForm.type !== "json_schema") { formRefusals.push(`${f.name}: not sent as an answer form`); continue; }
    formRefusals.push(...strictRefusals(sentForm.schema, f.name));
  }
  if (!forms.length) throw new Error("no answer form is declared: server/_core/outputForms.ts saw none load");
  if (formRefusals.length) throw new Error(`answer form fields Claude's strict mode refuses (${new Set(formRefusals).size}):\n  ${Array.from(new Set(formRefusals)).join("\n  ")}`);
  console.log(`answer forms: ${forms.length} declared forms (${forms.map((f) => f.name).join(", ")}) use only what Claude's strict mode takes, from ${declaring.length} declaring modules`);
  // THE CLOSED LISTS EQUAL THE DECLARATIONS. What waits for his yes (shared/approvals.ts, made from the declarations' band 3
  // and the two holds that are no capability) is exactly the band 3 rows; every goal step the crew may run headless
  // (shared/playbooks/runnable.ts, read by the web plan picker) is a declared capability or a banded tool, and none that runs
  // only on his own words.
  const { BANDS } = await import("../shared/bands");
  const { terminalApprovals } = await import("../shared/approvals");
  const { GOAL_RUNNABLE_ACTIONS } = await import("../shared/playbooks");
  const { anyCapability, onlyOnHisWords } = await import("../server/capabilities/registry");
  const band3 = new Set(Object.keys(BANDS).filter((k) => BANDS[k].band === 3));
  const terminal = new Set(terminalApprovals());
  const notHeld = Array.from(band3).filter((k) => !terminal.has(k));
  const notBand3 = Array.from(terminal).filter((k) => !band3.has(k));
  if (notHeld.length || notBand3.length) throw new Error(`terminal approvals differ from the band 3 rows: band 3 not in the list: ${notHeld.join(", ") || "none"}; in the list not band 3: ${notBand3.join(", ") || "none"}`);
  const badSteps = (GOAL_RUNNABLE_ACTIONS as readonly string[]).filter((a) => { const c = anyCapability(a); return c ? onlyOnHisWords(c) : !BANDS[a]; });
  if (badSteps.length) throw new Error(`goal-runnable actions that are no declared capability or banded tool, or run only on his words: ${badSteps.join(", ")}`);
  // EVERY TABLE HAS A DEFINITION (spec 4.6): a contract or a listed system table; missing must be 0.
  const { allContracts } = await import("../server/entities/registry");
  const { checkTables, tableCheckFailures, tableCheckLine } = await import("../server/entities/tableCheck");
  const tableCheck = checkTables(await allContracts());
  const tableFailures = tableCheckFailures(tableCheck);
  console.log(`tables: ${tableCheckLine(tableCheck)}`);
  if (tableFailures.length) throw new Error(`every table has a definition:\n  ${tableFailures.join("\n  ")}`);
  // EVERY KIND TAKES A FACT NO FIELD OF IT HAS AS A TYPED FIELD (the owner's rule, 10-20: a new fact becomes a typed field on
  // the fly, on any kind of record; change_record refused "budgetAllIn" on a client search and the model kept terms in a
  // deal's notes). For every kind change_record can change, each op that acts on a record or makes one is given a made-up
  // field with a declared type beside its own example's patch, through change_record's own check (validatePatch) and the
  // store's routing of the fields he adds (routeAdded), with no database: the build fails when a kind refuses the name,
  // puts its value in a notes or words field, or has no such path. Each failing kind is named.
  const { kindsFor } = await import("../server/records/registry");
  const change = await import("../server/records/change");
  const custom = await import("../server/entities/customFields") as Record<string, unknown>;
  const doors = await import("../server/records/doors") as Record<string, unknown>;
  const MADE_UP = "zqBootField";
  const declared = { label: "boot check field", type: "integer", unit: "count", value: 4 };
  const routed = doors.ADDED_ROUTED as WeakSet<object> | undefined;
  const routeAdded = custom.routeAdded as ((defs: unknown[], label: string, entries: unknown) => { define: Array<{ key: string }>; values: Record<string, unknown> } | { refused: string }) | undefined;
  const fieldFails: string[] = [];
  const readOnly: string[] = [];
  let opsChecked = 0;
  for (const k of kindsFor(brokerage as never)) {
    const ops = Object.entries(k.ops).filter(([, s]) => !s.internal && !s.via && !s.general && !s.adds && (s.creates || !s.noTarget));
    if (!k.apply) { readOnly.push(k.kind); continue; }
    const why: string[] = [];
    let passed = 0;
    if (!routed?.has(k.apply)) why.push("its writes have no path for a field he adds");
    if (!routeAdded) why.push("the store has no routing of a field he adds");
    for (const [op, s] of ops) {
      const base = (s.example?.patch ?? {}) as Record<string, unknown>;
      const row = { id: s.creates ? 0 : 1, label: k.label, fields: { ...base } };
      let out: { patch: Record<string, unknown> } | { refusal: string };
      try { out = change.validatePatch(k as never, op, s as never, { ...base, [MADE_UP]: declared } as never, row as never) as never; }
      catch (e) { why.push(`${op}: its form could not be made (${(e as Error).message.split("\n")[0]})`); continue; }
      if ("refusal" in out) {
        // Refused for the made-up name: the failure this check is for. Refused for another fact of its example: not this check's.
        if (out.refusal.includes(MADE_UP) || out.refusal.toLowerCase().includes("zq boot field")) why.push(`${op}: refuses the new field (${out.refusal.split("\n")[0].slice(0, 140)})`);
        continue;
      }
      opsChecked++;
      const p = out.patch;
      const inWords = Object.entries(p).filter(([n, v]) => n !== "custom" && JSON.stringify(v ?? "").includes("boot check field"));
      if (inWords.length) { why.push(`${op}: its value went into ${inWords.map(([n]) => n).join(", ")}`); continue; }
      if (MADE_UP in p) { why.push(`${op}: the new field is passed on as a field of the record's contract`); continue; }
      const entries = (p.custom ?? null) as Record<string, unknown> | null;
      if (!entries || !(MADE_UP in entries)) { why.push(`${op}: the new field was dropped`); continue; }
      const r = routeAdded?.([], k.label, entries);
      if (!r || "refused" in r) { why.push(`${op}: the store refuses it (${r ? r.refused.split("\n")[0] : "no routing"})`); continue; }
      if (!r.define.some((d) => d.key === MADE_UP) || r.values[MADE_UP] !== 4) { why.push(`${op}: the store does not define it and keep its value`); continue; }
      passed++;
    }
    // Its set_field (every kind has it): a field not on file yet, declared beside its value, is made and the value kept.
    const sf = k.ops.set_field;
    if (!sf) why.push("it has no set_field");
    else {
      const out = change.validatePatch(k as never, "set_field", sf as never, { key: MADE_UP, ...declared, provenance: "stated" } as never, { id: 1, label: k.label, fields: {} } as never) as { patch: Record<string, unknown> } | { refusal: string };
      const one = "refusal" in out ? null : (custom.addedValueOf as ((key: string, raw: unknown) => { added: unknown } | { why: string }) | undefined)?.(MADE_UP, { label: out.patch.label, type: out.patch.type, unit: out.patch.unit, value: out.patch.value });
      const r = one && "added" in one ? routeAdded?.([], k.label, { [MADE_UP]: one.added }) : null;
      if ("refusal" in out) why.push(`set_field: refuses a new field (${out.refusal.split("\n")[0].slice(0, 140)})`);
      else if (!r || "refused" in r || !r.define.some((d) => d.key === MADE_UP)) why.push("set_field: a field not on file is not made from its declaration");
      else { passed++; opsChecked++; }
    }
    if (!passed && !why.length) why.push("no op of it could be checked");
    if (why.length) fieldFails.push(`${k.kind}: ${Array.from(new Set(why)).join("; ")}`);
  }
  if (fieldFails.length) throw new Error(`kinds that do not keep a new fact as a typed field (${fieldFails.length}):\n  ${fieldFails.join("\n  ")}`);
  console.log(`new fields: every changeable kind keeps a made-up field as a typed field (${opsChecked} ops checked; read only: ${readOnly.join(", ") || "none"})`);
  console.log(`boot check: ${loaded} start modules loaded, ${entities.size} contracts, ${tools.length} tools for a brokerage (${names.length} in the request), ${terminal.size} terminal approvals = the band 3 rows, ${GOAL_RUNNABLE_ACTIONS.length} goal-runnable actions declared, ${((Date.now() - started) / 1000).toFixed(1)}s. PASS`);
}

main().then(() => process.exit(0), (e) => {
  console.error("boot check FAILED:", e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
