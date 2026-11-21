/**
 * A NEXT STEP'S BUTTON IS BUILT BY CODE (the owner 10-25: "code builds each label from a fixed action list + the record's name"). A build
 * check ($0, no database, no model): fails with what it found.
 *  1. Claude's note gives a typed action of the list and the record; its own label, sentence and reason are never kept;
 *  2. a step with no action of the list, or an action that needs a record and names none, is not shown;
 *  3. the button and its sentence are the list's words with the record's name (whole words in the button);
 *  4. every place a step shows builds its words again the same way: the reply (withRecordReasons), Today and the start screen (the
 *     same, over the steps kept), the panel (workspace.ts), the phone (the same server lists and cards); a Next card kept before 10-25,
 *     its buttons in Claude's words, is not shown;
 *  5. the note's rule asks Claude for the action and the record only, and lists the actions.
 * Not covered: which action Claude picks (a real turn shows it); a record's name as stored is what prints, whatever it says.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const { readNext, checkSteps } = await import("../server/nextSteps");
const { stepWords, STEP_ACTION_NAMES, nameInButton } = await import("../server/stepActions");
const { answerCards } = await import("../shared/answerCards");
const { NOTE_RULES } = await import("../server/oneLayer");

const read = readNext([{ action: "email", label: "Send Maya the confirmation, she still has the old Tuesday time", say: "Send it", tool: "act", on: { type: "contact", id: 9 } }]);
if (read[0]?.label || read[0]?.say || read[0]?.action !== "email" || read[0]?.tool !== "draft") fails.push(`Claude's own words for a step are kept, or its tool is not its action's: ${JSON.stringify(read[0])}`);
const checked = checkSteps([...read, ...readNext([{ label: "x", say: "x", tool: "draft" }, { action: "launch_rocket", on: { type: "deal", id: 1 } }, { action: "email" }, { action: "continue" }])], { available: ["draft", "act", "change_record", "query_records", "fill_document"] });
if (checked.kept.map((s) => s.action).join(",") !== "email,continue") fails.push(`the steps kept are ${JSON.stringify(checked.kept.map((s) => s.action))}; a step with no action, an action not on the list, or a record action naming no record is shown`);
const w = stepWords("email", "Maya Lin");
if (w?.label !== "Email Maya Lin" || w?.say !== "Draft an email to Maya Lin" || w?.tool !== "draft") fails.push(`an email step reads ${JSON.stringify(w)}`);
// The letter is fill_letter's (plan 11-02, step 6): the step names that tool.
if (stepWords("fill_loi", "Northwind Dental")?.tool !== "fill_letter") fails.push("a fill step does not name the letter's tool");
if (stepWords("email", null) !== null || stepWords("nonsense", "x") !== null) fails.push("a record action with no record, or an unknown action, still makes a button");
// A record's name is never cut (the owner 10-25: "Send Letter of intent: Northwind Dental – 910"): its short name, whole, from one function.
if (nameInButton("Kestrel Robotics – 679 Lorimer Street Suite 210B, Menlo Park") !== "Kestrel Robotics – 679 Lorimer Street Suite 210B, Menlo Park") fails.push("a record's name is cut in a button");
{
  const sa = src("server/stepActions.ts"), re = src("server/verticals/realestate/index.ts"), steps0 = src("server/nextSteps.ts"), panel0 = src("server/workspace.ts");
  if (sa.indexOf("const short = await shortNameFor(businessId, on.type, on.id, opts)") < 0) fails.push("a button's record name is not the trade's short name from the one function");
  if (re.indexOf("shortName: async (businessId, type, id, opts) => {") < 0 || re.indexOf("if (personIds.size === 1) return nameOf(Array.from(personIds)[0]);") < 0 || re.indexOf("return client ? `the ${kindSaid} for ${client}` : `the ${kindSaid}`;") < 0) fails.push("the brokerage gives no short name for a deal or a letter, or no person for a message");
  const { actionNamesPerson } = await import("../server/stepActions");
  if (!actionNamesPerson("email") || !actionNamesPerson("follow_up") || !actionNamesPerson("confirm") || actionNamesPerson("send")) fails.push("an email action does not name the person it goes to");
  if (steps0.indexOf("recordName(businessId, s.on, { person: actionNamesPerson(s.action) })") < 0 || panel0.indexOf("recordName(businessId, on, { person: actionNamesPerson(a.action) })") < 0) fails.push("a message's button on the reply or the panel does not name its person");
}
const kept = answerCards([{ kind: "list", title: "Next", oneTap: true, next: true, rows: [{ name: "old" }, { name: "new" }], actions: [{ label: "Send Maya the confirmation", prompt: "x" }, { label: "Email Maya Lin", prompt: "Draft an email to Maya Lin", action: "email" }] }] as never[]) as Array<{ actions: Array<{ label: string }>; rows: unknown[] }>;
if (kept[0]?.actions.length !== 1 || kept[0]?.actions[0].label !== "Email Maya Lin" || kept[0]?.rows.length !== 1) fails.push("a Next card's button in Claude's words (kept before 10-25) is still shown");
const steps = src("server/nextSteps.ts"), panel = src("server/workspace.ts"), router = src("server/chatRouter.ts");
if (steps.indexOf("if (!s.action) return null;") < 0 || steps.indexOf("const words0 = stepWords(s.action, name);") < 0) fails.push("the reply's and Today's steps are not built from their action and record name");
if (steps.indexOf("const recent = await withRecordReasons(businessId, (await stepsShown(") < 0) fails.push("Today and the start screen show the steps kept with their old words");
if (panel.indexOf("if (!a.action) return null;") < 0 || panel.indexOf("const words = stepWords(a.action, on ? await recordName(businessId, on, { person: actionNamesPerson(a.action) })") < 0) fails.push("the panel shows a step's kept words, not words built again");
if (router.indexOf("const shown = await withRecordReasons(") < 0) fails.push("the reply's steps are not built by code");
const rule = (NOTE_RULES as string).split("\n").find((l) => l.startsWith("- next:")) ?? "";
if (rule.indexOf('"action"') < 0 || STEP_ACTION_NAMES.some((a) => rule.indexOf(a) < 0) || rule.indexOf('"label"') >= 0 || rule.indexOf('"say"') >= 0) fails.push("the note's rule does not ask for the action and record only, with the list");
if ((NOTE_RULES as string).indexOf('"next":[{"label"') >= 0) fails.push("an example in the note's rules still gives a step's label");
// "You ask this often" is off on Today and the start screen until each turn keeps the records it read (the owner 10-25); one flag.
const { ASKED_OFTEN_SHOWN } = await import("../server/nextSteps");
if (ASKED_OFTEN_SHOWN !== false || steps.indexOf("ASKED_OFTEN_SHOWN ? hist.own : []") < 0) fails.push("his frequent questions are offered on Today and the start screen");
// What he tells as knowledge that changes a record is offered as its button, by code (the owner 10-25: a signing kept as knowledge offered no
// "Mark leased"): the keep takes the changes it states, typed (proposes: an action of the list and the record); the turn notes them; the
// reply's Next card takes them first, built from the action and the record's name, their records counted as worked on.
{
  const cap = src("server/capabilities/horizontal/knowledge.ts"), kt = src("server/knowledgeTool.ts"), tpay = src("server/_core/turnPayload.ts");
  if (cap.indexOf("proposes: z.array(z.object({") < 0 || cap.indexOf("action: z.enum(STEP_ACTION_NAMES") < 0) fails.push("the knowledge keep takes no typed change to offer");
  if (kt.indexOf("noteProposedStep({ action: p.action") < 0) fails.push("the knowledge keep does not note the changes it states");
  if (tpay.indexOf("export function proposedStepsThisTurn()") < 0) fails.push("the turn does not keep the steps its tools named");
  if (router.indexOf("const fromTools = proposedStepsThisTurn().map(") < 0 || router.indexOf("const proposed = [...fromTools, ...readNext(note?.next)]") < 0 || router.indexOf("for (const p of fromTools) touched.add(") < 0) fails.push("the reply's Next card does not take the steps the turn's tools named");
}
// A send is said as emailing its person (L154: "Send Daniel Rowe"); a step's line is at most two plain facts (L151).
{
  const sa2 = src("server/stepActions.ts"), sr = src("server/stepReason.ts");
  if (sa2.indexOf("return name ? { label: `Email ${name}`, say: `Send the email to ${name}` } : null;") < 0 || steps.indexOf("const sendW = s.action === \"send\" && s.on ? await sendWordsOf(") < 0 || panel.indexOf("sendWordsOf(businessId, on)") < 0) fails.push("L154: a send to a person is not said as emailing them");
  if (sr.indexOf("return [...values.slice(0, 2 - state.length), ...state].join(\" · \");") < 0 || sr.indexOf("displayLine(") >= 0) fails.push("L151: a step's line holds field names or more than two facts");
}
if (fails.length) { console.error(`check-step-labels: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-step-labels: every next-step button is built by code from a fixed action (${STEP_ACTION_NAMES.length}) and the record's name; Claude's words for a step are never shown`);
