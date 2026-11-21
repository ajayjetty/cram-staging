/**
 * EVERY EMAIL GOES OUT BY THE ONE DOOR (MASTER "11-03 night, 7" item 2; DECISIONS 1di, 1dj). A build check ($0, no database, no network):
 *  1. the provider call `sendEmail` is defined only in server/sendDoor.ts, unexported, and called only there;
 *  2. no file imports a `sendEmail` from sendgrid, statically or by a dynamic import;
 *  3. outreach's own copies are gone: its opt-out reader (stoppedEmails, stopsReader) and its mailer hook (OutreachMailer, mailer);
 *  4. co-marketing's own sender check (senderAsked) is gone; its sends and outreach's are the door's sendToContacts;
 *  5. our own mail (the team, the owner about his own account) is the door's sendOwnMail, its address typed, never passed in.
 * Red on 9da38fc2d: 10 calls outside the door, 7 static imports and 1 dynamic, the copies present. Green on the branch.
 */
import { readFileSync } from "node:fs";
import { codeGrep } from "./codeGrep.mjs";
const fails: string[] = [];
const hits = (re: string) => codeGrep(re, { E: true, dirs: ["server"] }).split("\n").filter(Boolean);
const fileOf = (h: string) => h.split(":")[0];

// 1. The provider call: defined and called only in the door, and not exported.
const calls = hits("\\bsendEmail\\(").filter((h) => fileOf(h) !== "server/sendDoor.ts");
if (calls.length) fails.push(`1: sendEmail is called outside the door (${calls.length}): ${calls.map((h) => h.split(":").slice(0, 2).join(":")).join(", ")}`);
const door = readFileSync("server/sendDoor.ts", "utf8");
if (door.indexOf("\nasync function sendEmail(") < 0 || door.indexOf("export async function sendEmail(") >= 0) fails.push("1: the door's sendEmail is missing, or exported");
if (readFileSync("server/sendgrid.ts", "utf8").indexOf("function sendEmail(") >= 0) fails.push("1: sendgrid.ts still holds a sendEmail of its own");

// 2. Imports of a sendEmail from sendgrid, static or dynamic.
const staticImports = hits("import[^;]*\\bsendEmail\\b[^;]*from \"[./]*sendgrid\"");
const dynamicImports = hits("sendgrid\"\\)\\)?\\.sendEmail|\\{[^}]*\\bsendEmail\\b[^}]*\\}\\s*=\\s*await import\\(\"[./]*sendgrid\"\\)");
for (const h of [...staticImports, ...dynamicImports]) fails.push(`2: ${h.split(":").slice(0, 2).join(":")} imports sendEmail from sendgrid`);

// 3. Outreach's own copies.
const outreach = readFileSync("server/outreach.ts", "utf8");
for (const name of ["stoppedEmails", "stopsReader", "OutreachMailer", "let mailer"]) if (outreach.indexOf(name) >= 0) fails.push(`3: outreach.ts still holds ${name}`);
if (outreach.indexOf("sendToContacts(") < 0) fails.push("3: outreach does not send by the door");

// 4. Co-marketing's copy, and its sends by the door.
const co = readFileSync("server/routers/coMarketing.ts", "utf8");
if (co.indexOf("senderAsked") >= 0) fails.push("4: coMarketing.ts still holds its own sender check");
if ((co.match(/sendToContacts\(/g) ?? []).length < 3) fails.push("4: co-marketing's three sends are not all by the door"); // parse-only: our own source

// 5. Our own mail: typed recipients, the address read in the door.
if (door.indexOf("export async function sendOwnMail(to: OwnMailTo") < 0) fails.push("5: the door has no sendOwnMail for our own mail");
for (const [f, kind] of [["server/chatRouter.ts", "team"], ["server/modelCredit.ts", "team"], ["server/routers/supportChat.ts", "team_escalation"], ["server/_core/scheduler.ts", "owner"], ["server/support.ts", "staff"], ["server/siteEnquiry.ts", "team_support_email"]] as const) {
  if (readFileSync(f, "utf8").indexOf(`kind: "${kind}"`) < 0) fails.push(`5: ${f} does not send its mail as ${kind}`);
}

if (fails.length) { console.error(`check-send-door-1104: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-send-door-1104: sendEmail lives only in the door, unexported; no file imports it; outreach and co-marketing send by sendToContacts with their own copies gone; our own mail goes by sendOwnMail");
process.exit(0);
