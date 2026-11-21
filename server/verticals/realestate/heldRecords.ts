/**
 * WHAT IS HELD FOR HIS YES ON A RECORD (moved out of approveSend.ts, 10-18: the reading part of the old approve_send, shared by
 * the held messages' view, entities/heldDoor.ts, and the sending that stays in approveSend.ts). Every record on the account with
 * a message still waiting for his yes, each said once; when none is, the steps held elsewhere for his yes are named. A failed
 * read is said, never "nothing is held".
 */
import { backgroundWriteFailed } from "../../notRead";
import { getTasksByBusiness } from "../../db";
import { repairOf } from "./tenantOps";
import { repairRowsFor } from "./repairStore";
import type { HeldDraft } from "./heldSend";
import { byTask, heldRowsOf, latestRoundOf } from "./heldSendStore";
import { rentLinkSaid } from "./rentLink";
import { unitWords } from "./repairTenant";
import { forClaude } from "../../whichOne";
import { logHeldNotRead } from "./heldLookup";
import { notReadWords } from "./notRead";
import { theIssue } from "./repairWords";

export type HeldRecord = {
  taskId: number;
  /** How the owner would refer to it: "the leak at 2200 Alder Ave". */
  label: string;
  /** When the hold was written, for the sent log. */
  at: Date;
  isRepair: boolean;
  /** When the draft that would fire was held (its row's heldAt). */
  heldAt: Date | null;
  fire: HeldDraft[];
  superseded: HeldDraft[];
};

/** Said on the Sent shelf when what is waiting could not be read at a Send press: nothing was sent. */
export const WAITING_NOT_READ = "what is waiting could not be read just now, so nothing was sent; it is still waiting";

/** Every record on the account with something still waiting for a yes. */
export async function heldRecords(businessId: number, /** A failed read is thrown, for a caller that would otherwise state "nothing is waiting" as a fact (as tenantMoveIn.ts moveIns). */ strict = false): Promise<HeldRecord[]> {
  // The rows still held, their tasks and the repairs' rows (which tasks are repairs, and what each is): any read failing is the same failure.
  const read = (async () => {
    const held = byTask(await heldRowsOf(businessId, { status: ["held"] }));
    return [held, await getTasksByBusiness(businessId), await repairRowsFor(businessId)] as const;
  })();
  const [held, rows, repairRows] = strict ? await read : await read.catch(() => [new Map(), [], new Map()] as unknown as Awaited<typeof read>);
  const out: HeldRecord[] = [];
  for (const t of rows as Array<{ id: number; title: string; description: string | null; status: string; recordKind: string | null; rentAmount: number | null; rentPeriodLabel: string | null; propertyLabel: string | null; unit: string | null; updatedAt?: Date | string | null; createdAt?: Date | string | null }>) {
    // A record the owner has already closed is not waiting for anything. A repair marked
    // done still carries the drafts that were held on it, and firing those would text a
    // vendor about a leak that was fixed last week.
    const { fire, superseded, heldAt } = latestRoundOf(held.get(t.id));
    if (!fire.length) continue;
    // ...except the message drafted BECAUSE it was closed ("it is done", to the tenant): that
    // one was held on a record already done, so it could never be sent (review, 10-01).
    if (t.status === "done" && !fire.every((d) => d.afterClose === true)) continue;
    // AN APPOINTMENT'S MESSAGE WHOSE TIME HAS PASSED IS NOT WAITING (Improvement 70, its read): it
    // can never go, and one was left on his list for good for every reminder he did not answer.
    // Retired the first time anything reads what is waiting; never listed, never sent.
    if (fire.every((d) => d.appointment && Date.parse(d.appointment.startsAt) <= Date.now())) {
      void import("./appointmentHold").then((m) => m.withdrawAppointmentMessages(businessId, fire[0].appointment!.id, "the appointment's time has passed.", { startsAt: fire[0].appointment!.startsAt })).catch((e) => backgroundWriteFailed("withdrawing messages for an appointment whose time has passed", e));
      continue;
    }
    const row = repairRows.get(t.id);
    const repair = row ? repairOf(t as never, row, held.get(t.id)) : null;
    // A rent link's own values on its task's typed columns (step 6, 10-19).
    const rentLink = t.recordKind === "rentLink" && t.rentAmount != null && t.propertyLabel
      ? { amount: t.rentAmount, periodLabel: t.rentPeriodLabel, propertyLabel: t.propertyLabel, unit: t.unit }
      : null;
    const label = repair
      ? `${theIssue(repair.issue)} at ${repair.propertyLabel}${repair.unit ? `, ${unitWords(repair.unit)}` : ""}`
      : rentLink
        ? `the ${rentLinkSaid(rentLink)} link`
        : t.title;
    out.push({
      taskId: t.id,
      label,
      at: new Date((t.updatedAt ?? t.createdAt ?? Date.now()) as never),
      isRepair: !!repair,
      heldAt,
      fire,
      superseded,
    });
  }
  return out;
}

/**
 * ONE HELD RECORD ON THE LIST, EACH THING SAID ONCE (Bug 191). The line was the record's name,
 * then each message's title, then "to" its recipient: for a message held on a record of its
 * own (a showing confirmation, a rent reminder) all three are the same words, and he read
 * "#2 Showing confirmation, Thu, Oct 8, to Dr. Sam Patel: Showing confirmation, Thu, Oct 8, to
 * Dr. Sam Patel to Dr. Sam Patel". A message's title is left out when it is the record's own
 * name, and its recipient is added only when the words so far do not already name them. Pure.
 */
export function heldLine(r: Pick<HeldRecord, "taskId" | "label" | "fire">): string {
  // Whole words, with the marks around them off: "Lee" is not named by "12 Leeward St" (the reader, 10-01).
  const MARKS = new Set([",", ".", ":", ";", "(", ")", "\"", "'"]);
  const words = (v: string): string[] => v.toLowerCase().split(" ").map((w) => {
    let a = 0, b = w.length;
    while (a < b && MARKS.has(w[a])) a++;
    while (b > a && MARKS.has(w[b - 1])) b--;
    return w.slice(a, b);
  }).filter(Boolean);
  const key = (v: string) => words(v).join(" ");
  // parse-only: display: the recipient is not printed twice; nothing is decided
  const namesIt = (text: string, who: string) => ` ${key(text)} `.includes(` ${key(who)} `);
  const label = key(r.label);
  const pieces: Array<{ text: string; how: string }> = [];
  for (const d of r.fire) {
    // A recipient with no name on file is said by the number or address it goes to.
    const who = (d.recipients[0]?.name || d.to || "").trim();
    const title = d.title.trim();
    const named = !who || namesIt(title, who) || namesIt(r.label, who);
    const text = key(title) === label ? (named ? "" : `to ${who}`) : named ? title : `${title} to ${who}`;
    // Two messages that read the same but go to another number, or by another channel, are two:
    // one yes sends both, so both are on the line.
    const how = `${d.channel} ${d.to}`;
    if (!pieces.some((x) => key(x.text) === key(text) && x.how === how)) pieces.push({ text, how });
  }
  const shown = pieces.filter((x) => x.text || pieces.length > 1).map((x) => {
    const twin = pieces.filter((y) => key(y.text) === key(x.text)).length > 1;
    const via = `${x.how.startsWith("sms") ? "text" : "email"} ${x.how.slice(x.how.indexOf(" ") + 1)}`;
    return twin ? `${x.text ? `${x.text} ` : ""}(${via})` : x.text;
  });
  return `- #${r.taskId} ${r.label}${shown.length ? `: ${shown.join("; ")}` : ""}`;
}

const NOTHING_HELD =
  `Nothing is held waiting for his yes right now.\n\n` +
  forClaude("nothing was sent. dispatch_repair with the repair's #id drafts a vendor dispatch, and draft_rent_link with " +
    "propertyId, contactId and amount drafts a rent link; each is held for him to read before anything goes.");

/** Said in place of "nothing is held" when what is waiting for his yes could not be read (the desk, 10-10). */
export const HELD_NOT_READ = `What is waiting for your yes could not be read just now, so nothing was sent.\n\n${forClaude(notReadWords(["what is waiting for his yes"]))}`;

/**
 * NEVER "NOTHING IS HELD" WHILE A STEP WAITS FOR HIS YES (a tester's live turn, 10-08: an email held the turn
 * before, "send it", and this answered that nothing was held; nothing went, and the email was held again). This
 * tool sends messages held on a record. A step held for his yes (an email, a publish) waits elsewhere, and his
 * yes runs it through answer_changes: said to Claude with each one's id and line, so the same turn sends it.
 */
export async function nothingHeld(businessId: number): Promise<string> {
  const { heldStepsWaiting } = await import("../../heldSteps");
  // Unreadable is not "nothing is held" (the desk, 10-10): softened, an email or a publish waiting for his yes was answered as none.
  let steps: Awaited<ReturnType<typeof heldStepsWaiting>>;
  try { steps = await heldStepsWaiting(businessId); }
  catch (e) { logHeldNotRead("approve_send", businessId, e); return HELD_NOT_READ; }
  if (!steps.length) return NOTHING_HELD;
  // Each number is said with its kind: a held action's number is not a record's (the owner's number one, 10-10).
  // Each whole (the bridge run of 10-22, F2/08): a held email is said with its subject and its whole body, never its first line only.
  const list = steps.map((w) => `held action #${w.id}: ${w.whole}`).join("\n");
  return `No message held on a record is waiting, and nothing was sent by this.\n\n${forClaude(
    `approve_send sends only messages held on a record, and none is. Held earlier for his yes and still waiting under Waiting for you on Today, where his tap on Approve runs each:\n${list}\nA yes in chat runs only what was held in his last message; these are older, so tell him where they wait and what each is, named in plain words (who it goes to and what it does or says, from its line above); never "details on its card". Do not hold any of them again. Never tell him nothing is held.`)}`;
}

