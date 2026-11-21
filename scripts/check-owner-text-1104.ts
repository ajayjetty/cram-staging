/**
 * NOTHING INTERNAL REACHES THE OWNER (fix round 4, item 8): what he reads (chatRouter.ts forTheOwner) never carries a result's raw
 * JSON line ({"data":...}) or a kind left with an empty id ("(listing )", "listing #"). A build check ($0, no database, no model):
 * every one of our record kinds, in brackets and inline with its number, and a result with its data line, run through forTheOwner.
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { forTheOwner, OWN_RECORD_KINDS } = await import("../server/chatRouter");
const { resultText } = await import("../server/sendResult");
const fails: string[] = [];
const emptyId = (t: string, k: string) => t.includes(`(${k} )`) || t.includes(`(${k})`) || new RegExp(`\\b${k.replace(/-/g, "\\-")} #(?!\\d)`, "i").test(t);
for (const k of OWN_RECORD_KINDS) {
  const said = forTheOwner(`The first stop is 120 Main St (${k} #12). Then ${k} #7 is next.`);
  if (emptyId(said, k)) fails.push(`"${k}" is left with an empty id: ${said}`);
}
const withData = forTheOwner(resultText("Saved the shortlist.", { kept: [1, 2] }, []));
if (withData.includes('{"data"')) fails.push(`a result's JSON line reaches his screen: ${withData}`);
if (!withData.includes("Saved the shortlist.")) fails.push("the answer above a result's JSON line is lost");
if (fails.length) { console.error(`check-owner-text-1104: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-owner-text-1104: no raw JSON and no empty id reach the owner (${OWN_RECORD_KINDS.length} kinds)`);
