/**
 * HIS BUSINESS'S NAMED VIEWS, RUN BY query_records (the horizontal record tools rebuilt on the descriptions, 10-18). Each is a
 * read over his whole book, so it sits on the business profile's kind (one record per business):
 *  - account (was account_status): what is on file for the account, and where his email goes out from;
 *  - sent (was list_sent): what went out and what waits for his yes, of every kind, narrowed by kind, state, who it went to
 *    and a span of days;
 *  - week (was what_we_did): what was done in the last days, by kind, with what came of it, and his own records' lines;
 *  - changed (was whats_changed): what happened in a window or a past period, from the rows that record it.
 * Every figure is counted from rows read here and every sentence composed beside them. A read that fails is said, never
 * none (G8). Shared code: it names no trade (the trade's own lines come through its module's hook).
 */
import { z } from "zod";
import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import type { ListCard } from "../../../shared/cards";
import { agentTypeFor } from "../../../shared/workOwners";
import type { ViewSpec } from "../../records/types";
import { customers, deliverables, notes, recordChanges, tasks } from "../../../drizzle/schema";
import { getBusinessById, getDb, getSendingDomainForBusiness } from "../../db";
import { ENV } from "../../_core/env";
import { compactHours, noteLines } from "../../hoursEdit";
import { describeTeam, teamIds, type TeamMember } from "../../profileWords";
import { sentLog, type SentKind, type SentState } from "../../sentLog";
import { NOT_TRACKED, opensTracked } from "../../emailTracking";
import { weekByKind, weekText } from "../../weekWork";
import { safeZone, wallClockToUtc } from "../../timezone";
import { forClaude } from "../../whichOne";
import { notDone } from "../../_core/notDone";

const DAY_MS = 86_400_000;

// ── account ───────────────────────────────────────────────────────────────────────

/** "What email do you send from?" and every other question about the account itself, answered from the record in one card. */
const account: ViewSpec = {
  describe: "what is on file for his account: where his email goes out from, where replies land, phone, address, website, hours, closures, colours, team, time zone",
  one: false,
  example: { say: "what email do you send from?" },
  run: async (businessId) => {
    const biz = (await getBusinessById(businessId)) as Record<string, unknown> & { id: number; email?: string | null; phone?: string | null; address?: string | null; website?: string | null; openingHours: string[]; brandColorPrimary?: string | null; brandColorSecondary?: string | null; timezone?: string | null } | null;
    if (!biz) return { text: notDone("Your account could not be read just now. Ask me again in a moment.") };
    let domain: Awaited<ReturnType<typeof getSendingDomainForBusiness>>;
    try { domain = await getSendingDomainForBusiness(businessId); } catch (e) {
      console.error(`[account view] biz=${businessId}: the sending domain could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return { text: notDone("Which address your email goes out from could not be read just now. Ask me again in a moment.") };
    }
    const shared = ENV.resendFromEmail || "no sending address is set up yet (that is on our side)";
    const verified = domain?.status === "verified" && !!domain.fromEmail;
    const sendsFrom = verified ? String(domain!.fromEmail) : shared;
    const sendNote = verified ? `your own domain, ${domain!.domain}` : domain ? `${domain.domain} is ${domain.status}; until it verifies, mail goes from our sender` : "our sender; a domain of your own is a change for later";
    const replyTo = (biz.email ?? "").trim();
    const hours = compactHours(biz.openingHours) || "not on file";
    const closures = noteLines(biz.openingHours);
    // His team from its rows (server/team.ts); unread, it is said, never "just you".
    let team: TeamMember[] | null = null;
    try { team = await (await import("../../team")).teamPeople(businessId); } catch (e) {
      console.error(`[account view] biz=${businessId}: the team could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    }
    const colours = [biz.brandColorPrimary, biz.brandColorSecondary].filter(Boolean).join(" and ") || "not set";
    const card: ListCard = {
      kind: "list",
      title: "Your account, as it is on file",
      rows: [
        { name: "Sends from", meta: sendNote, right: sendsFrom },
        { name: "Replies land at", meta: replyTo ? "the email on your profile" : "no email on file; add one under Settings", right: replyTo || "none", tone: replyTo ? undefined : "gap" },
        { name: "Phone", right: biz.phone || "not on file", tone: biz.phone ? undefined : "gap" }, // rule4-ok: the empty field printed as not on file
        { name: "Address", right: biz.address || "not on file", tone: biz.address ? undefined : "gap" }, // rule4-ok: the empty field printed as not on file
        { name: "Website", right: biz.website || "not on file" }, // rule4-ok: the empty field printed as not on file
        { name: "Hours", right: hours, tone: hours === "not on file" ? "gap" : undefined },
        // parse-only: our own "Closed " prefix written by closureLine
        ...(closures.length ? [{ name: "Closed on", right: closures.map((c) => c.replace(/^Closed\s+/i, "")).join("; ") }] : []),
        { name: "Brand colours", right: colours },
        { name: "Team", right: team ? describeTeam(team) : notDone("could not be read just now"), ...(team ? {} : { tone: "gap" as const }) },
        { name: "Timezone", right: biz.timezone || "not on file" }, // rule4-ok: the empty field printed as not on file
      ],
      rightLabel: "on file",
      links: [{ label: "Settings", link: "/app/settings", primary: true }],
      note: "Any of these can be changed from the chat or under Settings.",
      agent: "system",
    };
    return {
      card,
      text: [
        "**Your account, as it is on file**",
        ...card.rows.map((r) => `- ${r.name}: ${r.right}${r.meta ? ` (${r.meta})` : ""}`),
        "",
        card.note!,
      ].join("\n"),
    };
  },
};

// ── sent ──────────────────────────────────────────────────────────────────────────

const when = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const STATE_SAID: Record<SentState, string> = { held: "waiting for your yes", sent: "sent", opened: "opened", failed: "failed" };
const SENT_KINDS = ["campaign", "review request", "review reply", "text", "email", "held"] as const satisfies readonly SentKind[];
const SENT_STATES = ["held", "sent", "opened", "failed"] as const satisfies readonly SentState[];

/** What went out and what waits for his yes (the old list_sent, every rule kept). A read, nothing moves. */
const sent: ViewSpec = {
  describe: "what went out and what waits for his yes, of every kind (campaigns, review requests, texts, emails, held messages)",
  one: false,
  form: {
    kind: z.enum(SENT_KINDS).optional().describe("campaign, review request, review reply, text, email, or held (what waits for his yes)."),
    state: z.enum(SENT_STATES).optional().describe("held (waiting for his yes), sent, opened or failed."),
    to: z.string().trim().min(1).optional().describe("Who it went to, WHOLE: their name, address or number exactly as on file."),
    sinceDays: z.number().int().positive().optional().describe("How many days back (7 a week, 30 a month); none is 30. What waits for his yes is never narrowed by days."),
    countOnly: z.boolean().optional().describe("true for HOW MANY."),
  },
  example: { say: "what have I sent this week?", args: { sinceDays: 7 } },
  run: async (businessId, _row, args) => {
    const a = args as { kind?: SentKind; state?: SentState; to?: string; sinceDays?: number; countOnly?: boolean };
    const kind = a.kind ?? null, state = a.state ?? null;
    // WHO IT WENT TO, WHOLE: the name or the address or number exactly as on file, case and spacing aside (rule 14).
    const sameAs = (v: string) => v.trim().toLowerCase().split(" ").filter(Boolean).join(" ");
    const to = sameAs(a.to ?? "");
    const days = a.sinceDays ?? 30;
    // A part that could not be read is said, never shown as nothing sent (G8).
    const unread: string[] = [];
    const all = await sentLog(businessId, { sinceDays: kind === "held" || state === "held" ? null : days, notRead: (w) => unread.push(w) });
    const unreadNote = unread.length ? notDone(`\n\n${Array.from(new Set(unread)).join(", ")} could not be read just now, so ${unread.length === 1 ? "it is" : "they are"} not in this answer.`) : "";
    const rows = all.filter((r) => (!kind || r.kind === kind) && (!state || r.state === state) && (!to || sameAs(r.to.name) === to || sameAs(r.to.detail ?? "") === to));
    const asked = [
      kind ? (kind === "held" ? "waiting for your yes" : `${kind}s`) : "",
      state && state !== "held" ? STATE_SAID[state] : state === "held" && kind !== "held" ? "waiting for your yes" : "",
      to ? `to ${a.to}` : "",
      kind !== "held" && state !== "held" ? `in the last ${days} days` : "",
    ].filter(Boolean).join(", ");
    if (!rows.length && to) {
      const names = Array.from(new Set(all.map((r) => r.to.name).filter(Boolean)));
      return { text: `Nothing on file went to "${a.to}" by that whole name, address or number.${unreadNote}` };
    }
    if (!rows.length) {
      return { text: (kind === "held" || state === "held"
        ? `Nothing is waiting for your yes.${all.length ? ` ${all.length} thing${all.length === 1 ? "" : "s"} went out in the last ${days} days.` : ""}`
        : `${kind ? `No ${kind}s` : "Nothing"}${state ? ` ${STATE_SAID[state]}` : kind ? "" : " sent"}${to ? ` to ${a.to}` : ""} in the last ${days} days. Campaigns, review requests, texts and emails all count.`) + unreadNote };
    }
    if (a.countOnly) return { text: `**${rows.length}** ${asked || `sent in the last ${days} days`}.${unreadNote}` };
    // Every row asked for is given (rule 1); the count is always said.
    const caveat = opensTracked() ? "Opens are known for campaign emails only; a text or a plain email says sent, never read." : `${NOT_TRACKED} A text or a plain email says sent, never read.`;
    const card: ListCard = {
      kind: "list",
      title: `${rows.length} ${asked || `sent in the last ${days} days`}`,
      rows: rows.map((r) => ({
        // A step held for his yes says who or where it goes in its own title.
        name: r.heldStep ? r.what : `${r.what} · ${r.to.name}`,
        meta: [when(r.at), r.to.detail, r.note].filter(Boolean).join(" · "),
        right: STATE_SAID[r.state],
        tone: r.state === "held" || r.state === "failed" ? ("gap" as const) : undefined,
      })),
      total: rows.length,
      rightLabel: "state",
      note: caveat,
      agent: agentTypeFor("deal_opened"),
    };
    return {
      card,
      text: [
        `**${card.title}:**`,
        "",
        // parse-only: display only: our own label already carries the name, so it is not said twice; picks nothing
        ...rows.map((r) => `- **${r.what}**${r.heldStep || r.what.includes(r.to.name) ? "" : ` to ${r.to.name}${r.to.detail ? ` (${r.to.detail})` : ""}`} · ${when(r.at)} · ${STATE_SAID[r.state]}${r.note ? ` · ${r.note}` : ""}`),
        "",
        caveat,
      ].join("\n") + unreadNote,
    };
  },
};

// ── week ──────────────────────────────────────────────────────────────────────────

/** The most days the week reads back: a year (as before; said when more was asked). */
const WEEK_MAX_DAYS = 366;

/** What was done in the last days, by kind (the old what_we_did; weekWork.ts is the one reader the Today tab uses too). */
const week: ViewSpec = {
  describe: "what was done for him in the last days, by kind (campaigns, emails, texts, reviews, social, search) with what came of it, and his own records' lines",
  one: false,
  form: { days: z.number().int().positive().optional().describe("How many days back: 7 a week (the default), 30 a month.") },
  example: { say: "how did this week go?", args: { days: 7 } },
  run: async (businessId, _row, args) => {
    const asked = (args as { days?: number }).days ?? 7; // rule4-ok: the model's view argument, a window length not a record value
    const days = Math.min(asked, WEEK_MAX_DAYS);
    // HIS OWN RECORDS BESIDE WHAT WENT OUT (the owner's #3724): what changed in them these days, from the one reader the changed
    // view reads (changedLines: every kind by its own made or changed time, and the trade's lines). It read the trade's lines alone,
    // so "how did this week go?" said "nothing new" with seven contacts added (L90, the RC gate's Flow 6 step 6, 10-23). Unread: said.
    let trade = "";
    try {
      const lines = await changedLines(businessId, new Date(Date.now() - days * DAY_MS), null);
      trade = lines.length ? `\n\nIn your own records these ${days} days:\n${lines.map((l) => `- ${l}`).join("\n")}` : `\n\nIn your own records these ${days} days: nothing new.`;
    } catch (e) {
      console.error(`[week view] biz=${businessId}: the trade's days could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      trade = notDone("\n\nWhat happened in your own records these days could not be read just now.");
    }
    const text = weekText(await weekByKind(businessId, days)) + trade;
    return { text: asked > WEEK_MAX_DAYS ? `${text}\n\n${WEEK_MAX_DAYS} days is the most this reads back, so the last ${WEEK_MAX_DAYS} were read.` : text };
  },
};

// ── changed ───────────────────────────────────────────────────────────────────────

/**
 * The window Claude typed, as days back from now, and the words to say it in (the people screen and the trade's team read
 * it too). Claude passes 1 for today or yesterday, 7 for this week, 30 for this month; none is the last 7 days; at most a
 * year. Forgiving (parse-only): a number, its digits as a string ("7"), or digits with a unit word after them ("7 days").
 */
export function windowFrom(days: unknown): { days: number; label: string } {
  const n = typeof days === "number" ? days : parseInt(String(days ?? "").trim(), 10);
  const d = Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), 366) : 7;
  return { days: d, label: d === 1 ? "the last 24 hours" : `the last ${d} days` };
}

/**
 * A PAST PERIOD, BY ITS DAYS (the test lane's H2 23, 10-13: "what happened in September"): from and to as YYYY-MM-DD, days
 * in his zone, the first from its start and the last to its end. Null when from is not a day, or to is before it. Pure.
 */
export function rangeFrom(from: unknown, to: unknown, tz: string, nowMs = Date.now()): { since: Date; until: Date; label: string } | null {
  const day = (v: unknown) => { const t = String(v ?? "").trim(); const [y, m, d] = t.split("-").map(Number); return t.length === 10 && y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { y, m, d } : null; };
  const a = day(from);
  if (!a) return null;
  const b = String(to ?? "").trim() ? day(to) : null;
  if (String(to ?? "").trim() && !b) return null;
  const since = wallClockToUtc(a.y, a.m, a.d, 0, 0, tz);
  const until = b ? new Date(wallClockToUtc(b.y, b.m, b.d + 1, 0, 0, tz).getTime() - 1) : new Date(nowMs);
  if (until.getTime() < since.getTime()) return null;
  const say = (x: { y: number; m: number; d: number }) => new Date(Date.UTC(x.y, x.m - 1, x.d, 12)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const oneDay = !!b && a.y === b.y && a.m === b.m && a.d === b.d;
  return { since, until, label: oneDay ? `on ${say(a)}` : b ? `from ${say(a)} to ${say(b)}` : `since ${say(a)}` };
}

/** Every name, each once with how many times it came up (rule 1: no name is left out). Pure. */
function named(names: string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return Array.from(counts.entries()).map(([n, c]) => (c > 1 ? `${n} (${c})` : n)).join(", ");
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * WHAT CHANGED IN HIS RECORDS IN A WINDOW, THE ONE READER (L90, 10-23): the changed view and the week view both read it, so
 * "what changed this week" and "how did this week go" say the same records. SQL over each kind's own made or changed time in the
 * window: records changed from chat (recordChanges by kind), documents drafted, campaigns sent, review replies posted, tasks
 * finished, reminders set, contacts added, things remembered, and the trade's own lines (money owed, deals, tenants, repairs).
 * A read that fails throws, so the caller says it could not be read, never "nothing new" (the trade's read was swallowed into
 * none here before).
 */
export async function changedLines(businessId: number, since: Date, until: Date | null): Promise<string[]> {
  const upTo = <T,>(col: T) => (until ? [lte(col as never, until)] : []);
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { moduleRecentStrict } = await import("../../verticalModule");
  // His records read through their contracts: a moment's window by the fact's own range (inclusive at both ends, as before),
  // a bookkeeping moment (when it was made) by its column on the same table.
  const { rowsOf } = await import("../store");
  const [{ CAMPAIGN }, { REVIEW_REPLY }, { TASK }, { CONTACT }, { NOTE }, { TASK_STATUSES }, { DOCUMENT }] = await Promise.all([import("./campaign"), import("./reviews"), import("./task"), import("./contact"), import("./note"), import("./taskVocabulary"), import("./document")]);
  const inWindow = (fact: string) => ({ [`${fact}Min`]: since.toISOString(), ...(until ? { [`${fact}Max`]: until.toISOString() } : {}) });
  const madeInWindow = <T,>(col: T) => [gte(col as never, since), ...upTo(col)];
  const [changes, docs, sentRows, replies, done, added, remembered, trade, reminders] = await Promise.all([
    db.select({ kind: recordChanges.kind }).from(recordChanges)
      .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.status, "applied"), gte(recordChanges.appliedAt, since), ...upTo(recordChanges.appliedAt), isNull(recordChanges.undoneAt))),
    // Documents drafted, read through their contract (the Today tab reads this reader too, L93).
    rowsOf<{ title: string }>(DOCUMENT, businessId, {}, { where: madeInWindow(deliverables.createdAt) }),
    rowsOf<{ title: string }>(CAMPAIGN, businessId, { status: ["sent"], ...inWindow("sentAt") }),
    rowsOf<{ id: number }>(REVIEW_REPLY, businessId, inWindow("postedAt")),
    // Finished in the window, by when it was done; none taken off his list, none kept in confidence.
    rowsOf<{ title: string }>(TASK, businessId, { status: ["done"], ...inWindow("completedAt"), notStated: ["removedAt"] }, { where: [or(isNull(tasks.keptPrivate), eq(tasks.keptPrivate, false))!] }),
    // One added and then taken off the list is not "added" (Bug 261).
    rowsOf<{ id: number }>(CONTACT, businessId, { notStated: ["removedAt"] }, { where: madeInWindow(customers.createdAt) }),
    rowsOf<{ id: number }>(NOTE, businessId, { status: ["active"] }, { where: madeInWindow(notes.createdAt) }),
    moduleRecentStrict(businessId, since.getTime(), until?.getTime()).then((l) => l ?? []),
    // Reminders he set in the window (the test lane's Flow 3, 10-15): every status but merged.
    rowsOf<{ title: string }>(TASK, businessId, { reminder: true, status: TASK_STATUSES.filter((x) => x !== "merged"), notStated: ["removedAt"] }, { where: madeInWindow(tasks.createdAt) }),
  ]);
  const lines: string[] = [...trade];
  if (docs.length) lines.push(`Drafted ${plural(docs.length, "document", "documents")}: ${named(docs.map((d) => d.title))}.`);
  if (sentRows.length) lines.push(`Sent ${plural(sentRows.length, "campaign", "campaigns")}: ${named(sentRows.map((c) => c.title))}.`);
  if (replies.length) lines.push(`Posted ${plural(replies.length, "review reply", "review replies")}.`);
  if (reminders.length) lines.push(`Set ${plural(reminders.length, "reminder", "reminders")}: ${named(reminders.map((t) => t.title))}.`);
  if (done.length) lines.push(`Finished ${plural(done.length, "task", "tasks")}: ${named(done.map((t) => t.title))}.`);
  if (changes.length) {
    const byKind = new Map<string, number>();
    for (const c of changes) byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + 1);
    const { contractOfChangeKind, entityChangeLabel } = await import("../store");
    // Each kind of record in his words (the store's label for it, and its contract's own word for several), never our stored
    // word: "12 listings on the market", "2 tenancies" (the Today tab shows these lines as they are, L93).
    const parts = Array.from(byKind.entries()).map(([k, n]) => {
      const one = entityChangeLabel(k) ?? "other record";
      return `${n} ${n === 1 ? one : contractOfChangeKind(k)?.plural ?? `${one}s`}`;
    });
    lines.push(`Changed ${plural(changes.length, "record", "records")} from chat (${parts.join(", ")}).`);
  }
  if (added.length) lines.push(`Added ${plural(added.length, "contact", "contacts")}.`);
  if (remembered.length) lines.push(`Remembered ${plural(remembered.length, "thing", "things")} you told me.`);
  return lines;
}

/** What happened in a window or a past period (the old whats_changed), from the rows that record it. */
const changed: ViewSpec = {
  describe: "what happened in a window (days back) or a past period (from, to): records changed, documents drafted, campaigns sent, review replies, tasks finished, reminders set, contacts added, things remembered, and his own records' lines",
  one: false,
  form: {
    days: z.number().int().positive().optional().describe("Days back from now: 1 today, 7 this week (the default), 30 this month, up to 366."),
    from: z.string().trim().length(10).optional().describe("A past period's first day, YYYY-MM-DD, in his zone."),
    to: z.string().trim().length(10).optional().describe("Its last day, YYYY-MM-DD; leave out for up to now."),
  },
  example: { say: "what happened in September?", args: { from: "2026-09-01", to: "2026-09-30" } },
  run: async (businessId, _row, args, ctx) => {
    const a = args as { days?: number; from?: string; to?: string };
    let since: Date, until: Date | null = null, label: string;
    if (a.from || a.to) { // rule4-ok: tests whether the model passed a period argument, no value substituted
      const range = rangeFrom(a.from, a.to, safeZone(ctx.tz), ctx.nowMs);
      if (!range) return { text: `Nothing was counted: the period did not come through.` };
      ({ since, until, label } = range);
    } else {
      const w = windowFrom(a.days);
      since = new Date(ctx.nowMs - w.days * DAY_MS);
      label = `in ${w.label}`;
    }
    let lines: string[];
    try { lines = await changedLines(businessId, since, until); }
    catch (e) {
      console.error(`[changed view] biz=${businessId}: his records could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return { text: notDone("I could not read your records just now, so I do not know what changed. Ask me again in a moment.") };
    }
    if (!lines.length) return { text: `Nothing was recorded, drafted, sent or changed ${label}.` };
    return { text: [`**${label.charAt(0).toUpperCase()}${label.slice(1)}:**`, "", ...lines.map((l) => `- ${l}`)].join("\n") };
  },
};

/** The business profile door's named views (businessOps.ts puts them on the door). */
export const BUSINESS_VIEWS: Record<string, ViewSpec> = { account, sent, week, changed };
