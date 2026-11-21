/**
 * PRESS RELEASES (New feature 25).
 *
 * Claude writes the release from what happened (an event, an opening, a milestone), in its own
 * words from what the owner said and what is on file. Code adds what must be exact: the
 * dateline, the business's own "About" from its profile, and the press contact from the account.
 * A quote is kept only when it is the owner's own words (the quote guard); a release never puts
 * words in their mouth.
 *
 * The draft goes on the owner's Today as a to-do, with the outlets it would go to, on the web and
 * the phone. NOTHING IS SENT. "Send the press release" names the draft by its #id and is held for
 * the owner's yes (band 3); on the yes it becomes our team's task (an account manager's, New
 * feature 33), who sends it. No cold email to newsrooms goes from our sending domain.
 */
import { forClaude } from "./whichOne";
import { briefValues, pressReleaseBrief } from "./managerWork";
import { pressOutlets } from "../drizzle/schema";
import { inOneTransaction } from "./tenant";
import { createTask, tasksOfKind, writeTask } from "./taskStore";

/** The title a press-release draft is shown under (display only; the send finds its drafts by kind "pressRelease"). */
export const PR_TITLE = "Press release: ";
/** The title once he said send (display only; the row's kind becomes "pressReleaseSend"). */
const SENT_TITLE = "Send the press release: ";

export type Outlet = { name: string; email?: string | null };
export type PressReleaseArgs = {
  headline?: unknown;
  body?: unknown;
  quote?: unknown;
  quoteBy?: unknown;
  outlets?: unknown;
};
type Biz = { id: number; name: string; address?: string | null; email?: string | null; phone?: string | null; knowledgeBase?: string | null; timezone?: string | null };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The outlets Claude named, as {name, email}; strings are names. Every one, no blanks. */
export function outletsFrom(v: unknown): Outlet[] {
  if (!Array.isArray(v)) return [];
  const out: Outlet[] = [];
  for (const o of v) {
    if (typeof o === "string" && o.trim()) out.push({ name: o.trim().slice(0, 120) });
    else if (o && typeof o === "object" && text((o as Outlet).name)) {
      const email = text((o as Outlet).email);
      // parse-only: an address has an @
      out.push({ name: text((o as Outlet).name).slice(0, 120), ...(email.includes("@") ? { email: email.slice(0, 320) } : {}) });
    }
  }
  return out;
}

/** The town, for the dateline: the address's last part before a state and ZIP. */
function townOf(address?: string | null): string {
  const parts = (address ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return "";
  // parse-only: ZIP digits in an address part
  return parts[parts.length - 2].replace(/\d+/g, "").trim();
}

/** The release as it would be sent: our dateline, About and contact around Claude's words. */
export function composeRelease(biz: Biz, r: { headline: string; body: string; quote?: string; quoteBy?: string }, nowMs = Date.now()): string {
  // Rule 4: his time zone not on file is not guessed: the date is the UTC date, and says so.
  const zone = biz.timezone || null;
  const date = `${new Date(nowMs).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: zone ?? "UTC" })}${zone ? "" : " (UTC)"}`;
  const town = townOf(biz.address);
  const about = (biz.knowledgeBase ?? "").split(/\n\s*\n/)[0].trim();
  const contact = [biz.name, biz.email, biz.phone].filter(Boolean).join(" · ");
  return [
    `**${r.headline}**`,
    "",
    `${town ? `${town.toUpperCase()}, ` : ""}${date}. ${r.body}`,
    ...(r.quote ? ["", `"${r.quote}," said ${r.quoteBy || `the owner of ${biz.name}`}.`] : []),
    "",
    `**About ${biz.name}**`,
    about || `${biz.name}${biz.address ? `, ${biz.address}` : ""}.`,
    "",
    "**Press contact**",
    contact,
    "",
    "###",
  ].join("\n");
}

const outletLine = (o: Outlet) => `${o.name}${o.email ? ` (${o.email})` : ""}`;

export async function execDraftPressRelease(biz: Biz, args: PressReleaseArgs, said: string): Promise<string> {
  // Whole: what he approves is exactly what goes (the owner's rule 1, 10-13).
  const headline = text(args.headline);
  const body = text(args.body);
  if (!headline || !body) return `No release was written: ${headline ? "no body" : "no headline"} was passed.\n\n${forClaude("draft_press_release takes headline and body: the news he gives (an opening, an event, a milestone), when and where.")}`;
  // The quote and its name as Claude passed them; the release waits for his yes, which shows them.
  const quote = text(args.quote);
  const quoteBy = text(args.quoteBy);
  const release = composeRelease(biz, { headline, body, quote: quote || undefined, quoteBy: quoteBy || undefined });
  const outlets = outletsFrom(args.outlets);
  const goesTo = outlets.length ? `Would go to: ${outlets.map(outletLine).join("; ")}.` : "No outlets named yet.";

  // The draft is work in progress: its headline on the task's typed column and each outlet a row of its own (step 6),
  // made through the task's store in one transaction.
  const row = await inOneTransaction(biz.id, async () => {
    const made = await createTask(biz.id, {
      title: `${PR_TITLE}${headline}`.slice(0, 512),
      description: `${release}\n\n${goesTo}`,
      recordKind: "pressRelease",
      releaseHeadline: headline,
      kind: "needs_you",
      priority: "medium",
      status: "pending",
    });
    // Each outlet a row through its own store (2.10 B, tasks), in the draft's transaction.
    const { madeRow, storeOf } = await import("./entities/store");
    const { PRESS_OUTLET } = await import("./entities/horizontal/task");
    for (let position = 0; position < outlets.length; position++) {
      madeRow(storeOf(PRESS_OUTLET), await storeOf(PRESS_OUTLET).add(biz.id, { taskId: made.id, position, name: outlets[position].name, email: outlets[position].email ?? null }));
    }
    return made;
  });

  return [
    release,
    "",
    goesTo,
    "",
    `It's on your Today as #${row.id}. Nothing is sent.`,
    "",
    forClaude(`send_press_release with taskId ${row.id} has our team send it for him${outlets.length ? "" : ", once there are outlets: draft_press_release with outlets names them, and web_research can find the local papers and news sites"}.`),
  ].join("\n");
}

/** The open press-release drafts, newest first (one taken off his list is none). */
async function drafts(businessId: number) {
  return (await tasksOfKind(businessId, "pressRelease")).filter((t) => t.status !== "done");
}

/**
 * The headline a draft is shown by: its typed headline. A row written before the headline was kept has none, and is
 * shown by its task title as it stands (display only, never to choose).
 */
function shownAs(t: { title: string; releaseHeadline?: string | null }): string {
  return t.releaseHeadline ?? t.title;
}

/** The outlets a draft would go to, in their order (pressOutlets). Throws when unread. */
async function outletsOf(businessId: number, taskId: number): Promise<Outlet[]> {
  // Through the outlet row's own store (2.10 B, tasks), in its order.
  const { rowsOf } = await import("./entities/store");
  const { PRESS_OUTLET } = await import("./entities/horizontal/task");
  const rows = (await rowsOf<typeof pressOutlets.$inferSelect>(PRESS_OUTLET, businessId, { taskId: [taskId] })).sort((a, b) => a.position - b.position);
  return rows.map((r) => ({ name: r.name, ...(r.email ? { email: r.email } : {}) }));
}

/** Held for the owner's yes (band 3). On the yes, the draft becomes our team's task to send. */
export async function execSendPressRelease(biz: { id: number }, args: { taskId?: unknown }): Promise<string> {
  const open = await drafts(biz.id);
  // parse-only: an id with its #
  const id = Number(String(args.taskId ?? "").trim().replace(/^#/, ""));
  const pick = Number.isInteger(id) && id > 0 ? open.find((t) => t.id === id) : undefined;
  if (!pick) {
    if (!open.length) return `There is no press release waiting to go. Nothing was sent.\n\n${forClaude("draft_press_release drafts one from the news he gives.")}`;
    return [
      `${Number.isInteger(id) && id > 0 ? `There is no press release draft #${id}.` : "No draft was named."} Nothing is sent yet. The drafts waiting:`,
      ...open.map((t) => `- #${t.id} ${shownAs(t)}`),
      "",
      forClaude("send_press_release takes taskId, the # of the one he means."),
    ].join("\n");
  }
  const outlets = await outletsOf(biz.id, pick.id);
  // His own day (entities/hisDay.ts daySaidOf; the desk's ruling 11-02); none with no time zone on file, and the line says no day.
  const sentOn = await (await import("./entities/hisDay")).daySaidOf(biz.id);
  if (!(await writeTask(biz.id, pick.id, {
    // A row from before the headline was kept keeps the title it has.
    ...(pick.releaseHeadline ? { title: `${SENT_TITLE}${pick.releaseHeadline}`.slice(0, 512) } : {}),
    kind: "manager_only",
    recordKind: "pressReleaseSend",
    // The brief our team works from (New feature 61), on the task's typed columns.
    ...briefValues(pressReleaseBrief(outlets.map((o) => o.name))),
    description: `${pick.description ?? ""}\n\nThe owner said send it${sentOn ? ` on ${sentOn}` : ""}.`,
  }, { op: "send" }))) return "That draft is no longer on file. Nothing was handed over.";
  return `Handed to our team to send${outlets.length ? ` to ${outlets.map((o) => o.name).join(", ")}` : ", with the outlets agreed with you"}. It stays on your Today, marked for your account manager, until it's out.`;
}
