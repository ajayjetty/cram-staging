/**
 * THE STAFF VIEWS (New feature 33, with New feature 30; Next Phase - Planning Phase/PLAN-staff.md).
 *
 * Our team's own tool, on the web. A superadmin sees every account; an account manager (the
 * `admin` role, not a superadmin) sees only the accounts assigned to it
 * (`businesses.accountManagerId`). Both see:
 *   - the managers' queue: tasks of the kind "account manager only" across those accounts,
 *     which a manager marks done with a note, and which then show on the owner's Done tab
 *   - one account at a time: its four Today tabs (what the owner sees), recent chat and turns
 *
 * Every Done a manager marks is logged under the manager's name. Shared code: no trade.
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { and, desc, eq, gte, isNull, ne } from "drizzle-orm";
import { inList } from "../inList";
import { protectedProcedure, router } from "../_core/trpc";
import { chatMessages, chatTraces, tasks } from "../../drizzle/schema";
import { getAllBusinesses, getBusinessById, getDb } from "../db";
import { taskKindOf } from "../today";
import { completeTask, taskById, writeTask, type TaskValues } from "../taskStore";
import { todayFor } from "./mobileApp";
import { publishAsk, staffAsks } from "../capabilityGaps";
import { costByAccount, costByDay, costOfMessages } from "../turnCost";
import { correctionCounts, correctionsIn, correctionsOf } from "../corrections";
import { visitorChatDailyUsd, visitorChatSpentToday } from "../supportChatGuard";
import { capPeriod, capScope, capsFor, capUsd, creditLeft, creditLevel, creditNow, liftCap, liftPlatformCap, LiftTooLow, lowUsd, platformCapFor, stops, type CapState } from "../modelCredit";
import { NO_FACTS, rowFacts, type RowFacts } from "../staffRows";
import { briefOf, checkProof, proofOf, proofValues, publicLink, verifiedOf, type Proof } from "../managerWork";
import { listEnquiries, setEnquiryDone, takeEnquiry } from "../siteEnquiry";
import { partsNotRead, optionalRead } from "../notRead";

type Staff = { id: number; email?: string | null; role?: string | null; isSuperAdmin?: boolean | null };

/** Superadmin, or an account manager. Everyone else is refused. */
export function isStaff(u: Staff | null | undefined): boolean {
  return !!u && (u.isSuperAdmin === true || u.role === "admin");
}

/** The accounts this person may see: every one for a superadmin, the assigned ones for a manager. */
export function visibleTo<B extends { id: number; accountManagerId?: number | null }>(u: Staff, all: B[]): B[] {
  return u.isSuperAdmin ? all : all.filter((b) => b.accountManagerId === u.id);
}

const staffProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!isStaff(ctx.user as Staff)) throw new TRPCError({ code: "FORBIDDEN", message: "Staff only." });
  return next({ ctx });
});

/** Superadmins only: what belongs to no account (a website enquiry carries a stranger's details). */
const superProcedure = staffProcedure.use(({ ctx, next }) => {
  if ((ctx.user as Staff).isSuperAdmin !== true) throw new TRPCError({ code: "FORBIDDEN", message: "Superadmins only." });
  return next({ ctx });
});

async function mine(u: Staff) {
  return visibleTo(u, (await getAllBusinesses()) as Array<{ id: number; name: string; accountManagerId?: number | null; userId: number }>);
}

async function oneOf(u: Staff, businessId: number) {
  const biz = (await mine(u)).find((b) => b.id === businessId);
  if (!biz) throw new TRPCError({ code: "FORBIDDEN", message: "That account is not one of yours." });
  return biz;
}

/** The manager-only tasks still open on these accounts, oldest first. */
async function queueFor(accounts: Array<{ id: number; name: string }>) {
  const db = await getDb();
  if (!db || !accounts.length) return [];
  const rows = await db.select().from(tasks)
    .where(and(inList(tasks.businessId, accounts.map((a) => a.id)), eq(tasks.kind, "manager_only"), ne(tasks.status, "done"), ne(tasks.status, "merged"), ne(tasks.status, "cancelled"), isNull(tasks.removedAt)))
    .orderBy(tasks.createdAt);
  const name = new Map(accounts.map((a) => [a.id, a.name] as const));
  return rows.map((t) => ({
    taskId: t.id, businessId: t.businessId, business: name.get(t.businessId) ?? `Account ${t.businessId}`,
    title: t.title, detail: t.description ?? "", due: t.dueAt ? new Date(t.dueAt).toISOString() : null,
    createdAt: new Date(t.createdAt).toISOString(),
    // The brief our team works from (New feature 61). Null: filed before briefs, or handed over
    // by a change to an existing task.
    brief: briefOf(t),
  }));
}

const VERIFY_WINDOW_MS = 30 * 86_400_000;

/**
 * What our team finished on these accounts in the last thirty days, newest first, each with its
 * proof, what code found at it, and whether one of us has verified it (New feature 61).
 */
async function finishedFor(accounts: Array<{ id: number; name: string }>, nowMs = Date.now()) {
  const db = await getDb();
  if (!db || !accounts.length) return [];
  const rows = await db.select().from(tasks)
    .where(and(
      inList(tasks.businessId, accounts.map((a) => a.id)), eq(tasks.kind, "manager_only"), eq(tasks.status, "done"),
      gte(tasks.completedAt, new Date(nowMs - VERIFY_WINDOW_MS)), isNull(tasks.removedAt),
    ))
    .orderBy(desc(tasks.completedAt));
  const name = new Map(accounts.map((a) => [a.id, a.name] as const));
  // A task closed another way (by the owner, or by the crew in conversation) has no proof. It is
  // shown as that, so it does not vanish from our sight the moment it leaves the queue.
  return rows.map((t) => ({
    taskId: t.id, businessId: t.businessId, business: name.get(t.businessId) ?? `Account ${t.businessId}`,
    title: t.title, proof: proofOf(t), verified: verifiedOf(t),
    closedBy: t.completedBy ?? null, closedAt: t.completedAt ? new Date(t.completedAt).toISOString() : null,
  }));
}

/**
 * The accounts that need us first: a customer waiting on our support reply, then work only we
 * can do, then turns that did not finish this week; by name after that.
 */
export function byNeedsUs(
  a: { name: string; manager: number; failedWeek: number; support: string | null },
  b: { name: string; manager: number; failedWeek: number; support: string | null },
): number {
  const waiting = (x: { support: string | null }) => (x.support === "waiting" ? 1 : 0);
  return waiting(b) - waiting(a) || b.manager - a.manager || b.failedWeek - a.failedWeek || a.name.localeCompare(b.name);
}

export const staffRouter = router({
  /**
   * WHAT OWNERS ASKED FOR (New feature 8): every ask on my accounts, grouped by topic, with how
   * many accounts asked and voted, and what we published. The owners' own wording stays here.
   */
  asks: staffProcedure.query(async ({ ctx }) => {
    const u = ctx.user as Staff;
    return staffAsks(u.isSuperAdmin ? "all" : (await mine(u)).map((b) => b.id));
  }),

  /** Put a topic on the list every account sees, mark it built, or take it off. Superadmin only. */
  publishAsk: staffProcedure
    .input(z.object({
      topic: z.string().min(1).max(200),
      title: z.string().min(1).max(120),
      description: z.string().max(200).optional(),
      status: z.enum(["open", "planned", "built"]),
    }))
    .mutation(async ({ ctx, input }) => {
      if (!(ctx.user as Staff).isSuperAdmin) throw new TRPCError({ code: "FORBIDDEN", message: "Only a superadmin changes the list every account sees." });
      const row = await publishAsk(input);
      if (!row) throw new TRPCError({ code: "BAD_REQUEST", message: "Give it a title." });
      return { id: row.id, status: row.status };
    }),

  /**
   * WEBSITE ENQUIRIES (Improvement 48): what the site's contact form sent, newest first. Open
   * ones, and the last twenty done. Nothing is sent to an enquirer from here: Reply opens the
   * staff member's own mail.
   */
  enquiries: superProcedure.query(() => listEnquiries()),
  takeEnquiry: superProcedure.input(z.object({ id: z.number().int().positive(), over: z.boolean().optional() })).mutation(async ({ ctx, input }) => {
    const me = ctx.user as Staff & { name?: string | null };
    const name = (me.name ?? "").trim() || String(me.email ?? "").split("@")[0] || `#${me.id}`;
    const out = await takeEnquiry(input.id, { id: me.id, name }, input.over === true);
    if (out.state === "gone") throw new TRPCError({ code: "NOT_FOUND", message: "That enquiry is done, or is not one." });
    // Two of us pressing at once are not both told "it is yours".
    if (out.state === "has") throw new TRPCError({ code: "CONFLICT", message: `${out.name} took it a moment ago.` });
    return { ok: true };
  }),
  setEnquiryDone: superProcedure.input(z.object({ id: z.number().int().positive(), done: z.boolean() })).mutation(async ({ input }) => {
    if (!(await setEnquiryDone(input.id, input.done))) throw new TRPCError({ code: "NOT_FOUND", message: "That is not an enquiry." });
    return { ok: true };
  }),

  /** Who is asking, and what they may see. The page reads it first. */
  me: protectedProcedure.query(({ ctx }) => {
    const u = ctx.user as Staff;
    return { staff: isStaff(u), superAdmin: !!u.isSuperAdmin };
  }),

  /** The accounts I look after, each with where it stands, and the managers' queue across them. */
  overview: staffProcedure.query(async ({ ctx }) => {
    const u = ctx.user as Staff;
    const accounts = await mine(u);
    const db = await getDb();
    const open = db && accounts.length
      ? await db.select({ businessId: tasks.businessId, kind: tasks.kind, reminder: tasks.reminder, capturedFrom: tasks.capturedFrom })
        .from(tasks).where(and(inList(tasks.businessId, accounts.map((a) => a.id)), ne(tasks.status, "done"), ne(tasks.status, "merged"), ne(tasks.status, "cancelled"), isNull(tasks.removedAt)))
      : [];
    const counts = new Map<number, { tasks: number; reminders: number; manager: number }>();
    for (const t of open) {
      const c = counts.get(t.businessId) ?? { tasks: 0, reminders: 0, manager: 0 };
      if (t.reminder) c.reminders++;
      else { c.tasks++; if (taskKindOf(t) === "manager_only") c.manager++; }
      counts.set(t.businessId, c);
    }
    // What each account's model calls cost, today and this week (Telemetry 1): our margin, so a
    // superadmin's only.
    // A part that cannot be read is named in `unread` and said on the screen, never shown as nothing.
    const pr = partsNotRead("staff overview", 0);
    const cost = u.isSuperAdmin ? await pr.part("each account's model cost", costByAccount(accounts.map((a) => a.id)), new Map()) : new Map();
    // How many corrections each account's turns carried this week (Telemetry 2).
    const corrections = await pr.part("each account's corrections", correctionCounts(accounts.map((a) => a.id)), new Map<number, number>());
    // Each account's model spend this month against its cap (Cost 10), and the key's balance
    // (Bug 124): our margin and our key, so a superadmin's only.
    const caps = u.isSuperAdmin ? await pr.part("each account's spend against its cap", capsFor(accounts.map((a) => a.id)), new Map<number, CapState>()) : new Map<number, CapState>();
    const credit = u.isSuperAdmin ? await pr.part("the model key's credit", creditNow(), null) : null;
    // One row per customer (New feature 60): when the owner last wrote, how much this week, the
    // turns that did not finish, and whether a support thread is open.
    const facts = await pr.part("when each owner last wrote, and the turns that did not finish", rowFacts(accounts.map((a) => a.id)), new Map<number, RowFacts>());
    return {
      accounts: accounts
        .map((a) => ({
          id: a.id, name: a.name, ...(counts.get(a.id) ?? { tasks: 0, reminders: 0, manager: 0 }),
          cost: cost.get(a.id) ?? null, corrections: corrections.get(a.id) ?? 0, cap: caps.get(a.id) ?? null,
          ...(facts.get(a.id) ?? NO_FACTS),
        }))
        .sort(byNeedsUs),
      queue: await queueFor(accounts),
      finished: await pr.part("our team's finished tasks", finishedFor(accounts), []),
      credit: credit
        ? credit.readable
          ? { readable: true as const, provider: credit.provider, keyLimit: credit.keyLimit, keyUsed: credit.keyUsed, keyLeft: credit.keyLeft, accountLeft: credit.accountLeft, left: creditLeft(credit), level: creditLevel(credit), warnUnder: lowUsd(), readAt: new Date(credit.readAt).toISOString() }
          : { readable: false as const, why: credit.why, readAt: new Date(credit.readAt).toISOString() }
        : null,
      capUsd: u.isSuperAdmin ? capUsd() : null,
      // What the cap counts over (MODEL_CAP_PERIOD): a Pacific day or a calendar month.
      capPeriod: capPeriod(),
      // Every account's spend together this period, when the cap counts the whole platform (MODEL_CAP_SCOPE=platform).
      platformCap: u.isSuperAdmin && capScope() === "platform" ? await pr.part("the platform's spend against its cap", platformCapFor(), null) : null,
      // Whether an account at its cap is stopped, or we are only told (MODEL_CAP_MODE=alert):
      // the screen said "stopped" either way.
      capStops: stops(),
      unread: pr.parts,
      // The website visitor chat's model spend today against its own daily limit (Bug 155).
      visitorChat: u.isSuperAdmin ? { spentTodayUsd: await pr.part("the website visitor chat's spend today", visitorChatSpentToday(), null), dailyUsd: visitorChatDailyUsd() } : null,
    };
  }),

  /** Raise one account's model cap for this period, today or this month (Cost 10). A superadmin's only; logged under their name. */
  liftCap: staffProcedure
    .input(z.object({ businessId: z.number(), capUsd: z.number().positive().max(5000) }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user as Staff & { name?: string | null };
      if (!u.isSuperAdmin) throw new TRPCError({ code: "FORBIDDEN", message: "Only a superadmin lifts a cap." });
      await oneOf(u, input.businessId);
      // A figure that would leave the account stopped is refused with the figure to beat.
      const cap = await liftCap(input.businessId, input.capUsd, { id: u.id, name: u.name ?? u.email ?? null }).catch((e) => {
        if (e instanceof LiftTooLow) throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
        throw e;
      });
      return { cap };
    }),

  /** Raise the whole platform's model cap for this period (MODEL_CAP_SCOPE=platform). A superadmin's only; logged under their name. */
  liftPlatformCap: staffProcedure
    .input(z.object({ capUsd: z.number().positive().max(5000) }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user as Staff & { name?: string | null };
      if (!u.isSuperAdmin) throw new TRPCError({ code: "FORBIDDEN", message: "Only a superadmin lifts a cap." });
      const cap = await liftPlatformCap(input.capUsd, { id: u.id, name: u.name ?? u.email ?? null }).catch((e) => {
        if (e instanceof LiftTooLow) throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
        throw e;
      });
      return { cap };
    }),

  /** One account as its owner sees it, with its recent conversation and turns. Read only. */
  account: staffProcedure
    .input(z.object({ businessId: z.number() }))
    .query(async ({ ctx, input }) => {
      const u = ctx.user as Staff;
      const biz = await oneOf(u, input.businessId);
      const db = await getDb();
      const [today, chat, turns] = await Promise.all([
        todayFor(biz),
        db ? db.select({ id: chatMessages.id, role: chatMessages.role, content: chatMessages.content, createdAt: chatMessages.createdAt })
          .from(chatMessages).where(eq(chatMessages.businessId, biz.id)).orderBy(desc(chatMessages.id)).limit(30) : [],
        db ? db.select({ id: chatTraces.id, message: chatTraces.message, outcome: chatTraces.outcome, steps: chatTraces.steps, ms: chatTraces.ms, createdAt: chatTraces.createdAt, verdicts: chatTraces.verdicts })
          .from(chatTraces).where(eq(chatTraces.businessId, biz.id)).orderBy(desc(chatTraces.id)).limit(15) : [],
      ]);
      // What each owner message cost, and the account by day (Telemetry 1). Superadmin only.
      const pr = partsNotRead("staff account", biz.id);
      const owners = chat.filter((m) => m.role === "user").map((m) => ({ id: m.id, at: m.createdAt }));
      const [perMessage, days] = u.isSuperAdmin
        ? await Promise.all([pr.part("what each message cost", costOfMessages(biz.id, owners), new Map()), pr.part("the cost by day", costByDay(biz.id), [])])
        : [new Map(), null];
      return {
        business: { id: biz.id, name: biz.name },
        today,
        costByDay: days,
        corrections: await pr.part("its corrections", correctionsOf(biz.id), []),
        unread: pr.parts,
        chat: chat.reverse().map((m) => ({
          id: m.id, role: m.role, content: String(m.content ?? "").slice(0, 2000), at: new Date(m.createdAt).toISOString(),
          cost: perMessage.get(m.id) ?? null,
        })),
        turns: turns.map((t) => ({
          id: t.id, message: String(t.message ?? "").slice(0, 300), outcome: t.outcome, ms: t.ms,
          tools: (Array.isArray(t.steps) ? (t.steps as Array<{ tool?: string }>) : []).map((s) => s.tool).filter(Boolean) as string[],
          at: new Date(t.createdAt).toISOString(),
          corrections: correctionsIn(t).length,
        })),
      };
    }),

  /**
   * A manager's task done (New features 33 and 61). Done REQUIRES PROOF: a link to the finished
   * work. Code loads the link and keeps what it found beside the proof; a check that fails does
   * not stop Done (a page behind a login cannot be read by us), it is shown until one of us
   * verifies it. The owner's Done line carries the note and links to the proof; the task's change
   * line (ONE DONE LOG, G3.5) names who did it and keeps the proof.
   */
  completeTask: staffProcedure
    .input(z.object({ businessId: z.number(), taskId: z.number(), note: z.string().trim().max(500).optional(), proof: z.string().trim().max(2000) }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user as Staff & { name?: string | null };
      const biz = await oneOf(u, input.businessId);
      const link = publicLink(input.proof);
      if (!link.ok) throw new TRPCError({ code: "BAD_REQUEST", message: `Done needs proof: a link to the finished work (${link.why}).` });
      const task = await taskById(biz.id, input.taskId);
      if (!task || task.removedAt) throw new TRPCError({ code: "NOT_FOUND", message: "That task is gone." });
      // Only our team's own work, and only once (the review, 10-01): this finished any task on
      // the account, and a second press on a stale page replaced the first proof and its Verified.
      if (taskKindOf(task) !== "manager_only") throw new TRPCError({ code: "BAD_REQUEST", message: "That task is not one for our team." });
      if (task.status === "done") throw new TRPCError({ code: "CONFLICT", message: "That task is already done. Its proof is under Finished by our team." });
      const at = new Date();
      const check = await checkProof(link.url.href, briefOf(task)?.check ?? "link_loads", undefined, at);
      const proof: Proof = {
        link: link.url.href, note: input.note || null, check,
        by: { id: u.id, name: u.name || u.email || `User #${u.id}` }, at: at.toISOString(),
      };
      // Done and its proof as ONE change with the owner's Done line (what was done, in our words when we gave some,
      // linking to the proof), in one transaction, and only if nobody finished it while the link was being checked: a
      // task is never done without its proof, and never finished twice (the door reads it under its lock).
      const done = await completeTask(biz.id, task.id, "manager", {
        facts: proofValues(proof) as TaskValues, link: proof.link, what: input.note ? `${task.title}: ${input.note}` : task.title,
      });
      if (!done) throw new TRPCError({ code: "NOT_FOUND", message: "That task is gone." });
      if (done.already) throw new TRPCError({ code: "CONFLICT", message: "That task was finished a moment ago by someone else." });
      const owner = await getBusinessById(biz.id).catch((e) => optionalRead("the account's current name", e));
      return { success: true, business: owner?.name ?? biz.name, check };
    }),

  /** One of us has looked at the proof and it is right: who and when, kept on the task. */
  verifyTask: staffProcedure
    .input(z.object({ businessId: z.number(), taskId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const u = ctx.user as Staff & { name?: string | null };
      const biz = await oneOf(u, input.businessId);
      const task = await taskById(biz.id, input.taskId);
      if (!task || task.removedAt) throw new TRPCError({ code: "NOT_FOUND", message: "That task is gone." });
      if (!proofOf(task)) throw new TRPCError({ code: "BAD_REQUEST", message: "There is no proof on that task to verify." });
      const verified = { by: { id: u.id, name: u.name || u.email || `User #${u.id}` }, at: new Date().toISOString() };
      // Who verified it and when, typed on the task through its store: the change line is the record of it.
      if (!(await writeTask(biz.id, task.id, { verifiedById: verified.by.id, verifiedByName: verified.by.name, verifiedAt: new Date(verified.at) }, { op: "verify" }))) {
        throw new TRPCError({ code: "NOT_FOUND", message: "That task is gone." });
      }
      return { verified };
    }),
});
