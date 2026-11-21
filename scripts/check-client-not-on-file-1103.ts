/**
 * A CLIENT NOT ON FILE IS SAID AS DATA, AND THE TURN GOES ON TO MAKE IT (DECISIONS 1dh). A build check, $0, no database, no model: the
 * capability door (registry.ts runCapability) on every tool whose input takes its client by clientRef (define.ts).
 *  1. Handed only clientSaid, the tool does not run: data {notOnFile: {kind: "client", said}}, its area, next [new_client, the name].
 *  2. Handed neither, the form's refusal names both fields.
 *  4. The client door's lookup (1ee, registry.ts clientDoor): one contact of the said name gives its #id and the tool runs; several come
 *     back as data and it does not; none is not on file. Shown on made-up contacts with the door's own compare (resolver.ts sameClientName, DECISIONS 1ga: case and spacing folded, then exact).
 *  3. The tools that take their client by clientRef are save_search and open_deal (a third is a new reshape: it is named here).
 *   env -u DATABASE_URL npx tsx scripts/check-client-not-on-file-1103.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { capabilitiesFor, runCapability } = await import("../server/capabilities/registry");
const { clientFieldsOf } = await import("../server/capabilities/define");
const { moduleById } = await import("../server/verticals/registry");
const fails: string[] = [];
const caps = capabilitiesFor(moduleById("realestate") as never);
const withClient = caps.filter((c) => clientFieldsOf(c.input as never).length).map((c) => c.name).sort();
if (withClient.join(",") !== "open_deal,save_search") fails.push(`the tools with clientRef are ${withClient.join(", ") || "none"}, not open_deal and save_search`);
// The run must never be reached: a capability whose run fails the check if it is called.
for (const name of withClient) {
  const cap = { ...caps.find((c) => c.name === name)!, run: async () => { fails.push(`${name} ran with no client on file`); return ""; } };
  const ctx = { biz: { id: 0 }, said: "Ridgeline needs 2,000 to 5,500 SF" } as never;
  // With no contact of that name on file (the door's lookup, read by runCapability from his contacts, given here as none).
  const { clientDoor } = await import("../server/capabilities/registry");
  const d = clientDoor(name, clientFieldsOf(cap.input as never), { clientId: [], clientSaid: ["Ridgeline"] }, [], () => false);
  const a = "result" in d ? d.result : { text: "", forModel: "" };
  const line = JSON.parse((a.forModel ?? "").split("\n").pop() ?? "{}") as { data?: Record<string, unknown>; next?: Array<{ job: string; args?: { name?: string } }> };
  if (JSON.stringify(line.data?.notOnFile) !== JSON.stringify({ kind: "client", said: "Ridgeline" })) fails.push(`${name}: no notOnFile for the client said (${a.forModel ?? a.text})`);
  if (line.data?.area !== "contacts" || line.next?.[0]?.job !== "new_client" || line.next?.[0]?.args?.name !== "Ridgeline") fails.push(`${name}: the next step is not new_client in contacts with the name`);
  const b = await runCapability(cap as never, ctx, { clientId: [], clientSaid: [] });
  if (!b.refused || !(b.forModel ?? "").includes("clientSaid")) fails.push(`${name}: neither field given was not refused by the form`);
}
{
  const { clientDoor } = await import("../server/capabilities/registry");
  const { sameClientName } = await import("../server/resolver");
  const fields = [{ id: "clientId", said: "clientSaid" }];
  const contacts = [{ id: 2270, name: "Ravenwood Pottery" }, { id: 11, name: "Pine Studio" }, { id: 12, name: "pine  studio" }, { id: 13, name: "Ravenwood" }];
  const one = clientDoor("save_search", fields, { clientId: [], clientSaid: ["ravenwood pottery"], searchIds: [1735] }, contacts, sameClientName);
  if (!("input" in one) || JSON.stringify(one.input.clientId) !== "[2270]" || JSON.stringify(one.input.searchIds) !== "[1735]") fails.push(`the door: a client on file by name is not given its #id (${JSON.stringify(one)})`);
  const two = clientDoor("save_search", fields, { clientId: [], clientSaid: ["Pine Studio"] }, contacts, sameClientName);
  const twoLine = "result" in two ? JSON.parse(two.result.forModel.split("\n").pop() ?? "{}") as { data?: { severalOnFile?: { ids?: number[] } } } : {};
  if (JSON.stringify(twoLine.data?.severalOnFile?.ids) !== "[11,12]") fails.push(`the door: two contacts of one name are not given back to choose (${JSON.stringify(two)})`);
  const none = clientDoor("save_search", fields, { clientId: [], clientSaid: ["Ravenwood Pot"] }, contacts, sameClientName);
  if (!("result" in none) || !none.result.forModel.includes("notOnFile")) fails.push(`the door: a part of a name was matched (${JSON.stringify(none)})`);
  const given = clientDoor("save_search", fields, { clientId: [13], clientSaid: [] }, contacts, sameClientName);
  if (!("input" in given)) fails.push("the door: a client given by #id did not run");
}
if (fails.length) { console.error(`check-client-not-on-file-1103: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-client-not-on-file-1103: pass (${withClient.join(", ")}: a client said and not on file is data, new_client next; neither field is the form's refusal)`);
process.exit(0);
