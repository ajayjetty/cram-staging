/**
 * The in-app support channel, the owner talks to US (the Cram team), not to
 * their crew. The owner has two moves: send a message, read back their thread. Our
 * side replies from the ops console (/support-ops, admin only), and those replies
 * land in the same thread flagged `fromUs`, plus a heads-up email to the owner.
 *
 * Storage is the existing notes table, zero new tables, but with BOTH discriminators
 * off the beaten path on purpose:
 *
 *   subjectType "support", not in SUBJECT_TYPES, which is exactly why insertNote is
 *     called directly. addNote() coerces an unknown subjectType to "business" (dropping
 *     the label this thread is filed under) and indexes the body into retrieval, and a
 *     support complaint surfacing inside a flyer's "what the owner told you" block is
 *     the leak this design exists to prevent. The DB column is a plain varchar(24), no
 *     enum, verified by inserting and reading back, because this table once silently
 *     ate rows.
 *
 *   status "support", the load-bearing choice. Every consumer of notes
 *     (the notes UI router) reads through the ONE helper getNotesByBusinessId, whose
 *     default filters to status === "active". A support row is therefore invisible to
 *     all of them, current and future, without touching a single read site. Only
 *     this router, which asks for everything and filters to its own subjectType,
 *     ever sees these rows.
 *
 * A REPLY is one more row in the same thread, same two discriminators (so the
 * invisibility argument above covers it verbatim), distinguished only by
 * subjectLabel "support reply" instead of "support thread". subjectLabel is a
 * varchar(200); both labels fit with room to spare.
 *
 * A STATUS CHANGE from our side (Mark done, Reopen) is one more row again, same two
 * discriminators, labelled "support status" with the body "closed" or "open". It is not a
 * message: neither side's thread shows it, and it never counts against the owner's hourly
 * budget. Where a thread stands is read from its rows in order (threadStatus), so a new
 * message from the owner reopens a closed thread by itself, with no second place to update.
 */
import { TRPCError } from "@trpc/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { notes } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { protectedProcedure, router } from "./_core/trpc";
import {
  getBusinessById,
  getBusinessByUserId,
  getBusinessesByIds,
  getDb,
  getNotesByBusinessId,
  getSuperAdmins,
  getUserById,
  insertNote,
} from "./db";
import { NOTE_PAGE_KINDS } from "./entities/horizontal/note";
import { subjectKeyOf } from "./notes";
import { outsideScope } from "./tenant";
import { backgroundWriteFailed } from "./notRead";
import { sendPush, sendPushToUsers } from "./push";
import { ownerInbox, type SendEmailOptions } from "./sendgrid";
import type { OwnMailTo } from "./sendDoor";
import {
  SUPPORT_KIND, SUPPORT_TAKEN, deskMeta, exchangesOf, isOpenExchange, isTaken, lastExchangeMessages, nameSupportKind, takenBody, weekRead,
  type DeskRow,
} from "./supportDesk";
import { namePossessive } from "../shared/possessive";

/**
 * OUR SIDE OF SUPPORT: a superadmin, or a login with the admin role (an account manager). It
 * was the admin role alone, so a superadmin without that role could open /staff and not answer
 * a customer (New feature 59). Past this, a manager still sees only their accounts (managesAccount).
 */
const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  const u = ctx.user as { role?: string | null; isSuperAdmin?: boolean | null };
  if (u.role !== "admin" && u.isSuperAdmin !== true) throw new TRPCError({ code: "FORBIDDEN", message: "This is for our team." });
  return next({ ctx });
});

/** Where every message lands so a human reads it without opening the app. */
const SUPPORT_INBOX = (process.env.SUPPORT_EMAIL ?? "").trim() || "support@example.com";
const SUPPORT_SUBJECT = "support thread";
/** The marker on OUR rows. Same subjectType, same status; only the label differs. */
const REPLY_SUBJECT = "support reply";
/** Our Mark done / Reopen. Not a message; see the header. */
const STATUS_SUBJECT = "support status";
/** Not "active": active is what every other reader of the notes table selects on. */
const SUPPORT_STATUS = NOTE_PAGE_KINDS.support;
export const SUPPORT_SUBJECT_TYPE = "support";

const SENDS_PER_HOUR = 10;

/** One delayed retry for a failed support email. Long enough to ride out a mail
 *  provider blip, short enough that "replies land right here" stays honest. */
export const MAIL_RETRY_DELAY_MS = 30_000;

type SupportRow = {
  id: number;
  body: string;
  subjectType: string;
  subjectLabel?: string | null;
  status: string;
  createdAt?: Date | string;
};

/** Is this row ours (a reply) rather than the customer's? */
const isFromUs = (r: Pick<SupportRow, "subjectLabel">): boolean => r.subjectLabel === REPLY_SUBJECT;
/** Is this row a status change, or a desk row (who has it, what it was about), rather than a message? */
const isStatusRow = (r: Pick<SupportRow, "subjectLabel">): boolean =>
  r.subjectLabel === STATUS_SUBJECT || r.subjectLabel === SUPPORT_TAKEN || r.subjectLabel === SUPPORT_KIND;

/** Where a thread stands: waiting on us, answered (waiting on them), or closed by us. */
export type ThreadStatus = "waiting" | "answered" | "closed";

/**
 * Read from the rows oldest first, the last one deciding: the owner's message means it waits
 * on us, our reply means it is answered, our Mark done closes it and our Reopen puts it back
 * on us. So the owner writing again after Mark done reopens it without anyone remembering to.
 */
export function threadStatus(rows: Array<Pick<SupportRow, "subjectLabel" | "body">>): ThreadStatus {
  let status: ThreadStatus = "answered";
  for (const r of rows) {
    // Who has it and what it was about change nothing about where the thread stands.
    if (r.subjectLabel === SUPPORT_TAKEN || r.subjectLabel === SUPPORT_KIND) continue;
    if (isStatusRow(r)) status = r.body === "closed" ? "closed" : "waiting";
    else status = isFromUs(r) ? "answered" : "waiting";
  }
  return status;
}

/** A desk row (who has it, what it was about): the same two off-path marks as every support row. */
async function insertDeskRow(businessId: number, label: string, body: string) {
  return insertNote({
    businessId, body, subjectType: SUPPORT_SUBJECT_TYPE, subjectKey: subjectKeyOf(label), subjectLabel: label,
    source: "manual", status: SUPPORT_STATUS,
  });
}

/** Text as it is safe to put inside an email's markup: the five characters, and line breaks. */
export function asText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/\r?\n/g, "<br>"); // parse-only: HTML escaping
}

/** Where a customer's message opens on our side: the thread, in /staff. */
export const staffThreadLink = (businessId: number): string => `${(ENV.appUrl || "https://app.example.com").replace(/\/+$/, "")}/staff?support=${businessId}`; // parse-only: URL syntax

/**
 * A CUSTOMER WROTE: OUR PHONES RING (New feature 59). Every superadmin and the account's own
 * manager get it at once, on their own phones and at their own addresses, beside the shared
 * inbox. A tap or a click opens that thread in /staff. Never throws: the message is already
 * saved, and a failed notice must not fail the customer's send.
 */
export async function notifyOurTeam(biz: { id: number; name: string; accountManagerId?: number | null }, message: string, replyTo?: string): Promise<{ people: number; phones: number }> {
  // Our own team's logins and phones are not this account's rows: outside the wall, on purpose.
  return outsideScope(() => tellOurTeam(biz, message, replyTo));
}

async function tellOurTeam(biz: { id: number; name: string; accountManagerId?: number | null }, message: string, replyTo?: string): Promise<{ people: number; phones: number }> {
  try {
    // A team list that cannot be read is not "nobody to tell": it throws to the catch below, which says so (G8, 10-17).
    const supers = await getSuperAdmins();
    // The account's manager, only while that login is still one of ours: a manager who was made
    // an ordinary login kept getting the full text of the account's support messages (the review).
    const assigned = biz.accountManagerId != null ? await getUserById(biz.accountManagerId) : undefined;
    const manager = assigned && (assigned.role === "admin" || (assigned as { isSuperAdmin?: boolean | null }).isSuperAdmin === true) ? assigned : undefined;
    const people = new Map<number, { id: number; email: string }>();
    for (const u of [...supers, ...(manager ? [manager] : [])]) if (u?.id && u.email) people.set(u.id, { id: u.id, email: String(u.email) });
    if (!people.size) return { people: 0, phones: 0 };
    const link = staffThreadLink(biz.id);
    const phones = await sendPushToUsers(Array.from(people.keys()), {
      title: `Support: ${biz.name}`, body: message.slice(0, 140), data: { url: link, staffSupport: biz.id },
    });
    await Promise.all(Array.from(people.values())
      .filter((p) => p.email.toLowerCase() !== SUPPORT_INBOX)
      .map((p) => sendSupportMail("team notification", { kind: "staff", userId: p.id }, {
        subject: `[Support] ${biz.name}`,
        text: `${message}\n\n${biz.name} (#${biz.id}) wrote to Support.\nOpen the thread and answer: ${link}`,
        // The customer's words are shown as words: markup in a message must not become a link
        // or a button in the mail our own people open (the review, 10-01).
        html: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto">${asText(message)}<br><br>${asText(biz.name)} (#${biz.id}) wrote to Support.<br>Open the thread and answer: <a href="${link}">${link}</a></div>`,
        fromName: "Cram Support",
        replyTo,
      })));
    return { people: people.size, phones };
  } catch (e) {
    console.error(`[Support] our team was not told of business ${namePossessive(biz.id)} message: ${(e as Error)?.message ?? e}`);
    return { people: 0, phones: 0 };
  }
}

/** This business's support messages, oldest first, both sides of the conversation. */
async function supportRows(businessId: number): Promise<SupportRow[]> {
  // The database picks the support rows (the review, 10-01). This loaded EVERY note the account
  // has, archived ones too, and sifted them here: fifteen times a minute for an open thread.
  // includeArchived=true is "whatever their status"; the filter is kept here as well.
  const all = (await getNotesByBusinessId(businessId, true, { subjectType: SUPPORT_SUBJECT_TYPE })) as unknown as SupportRow[];
  return all
    .filter((n) => n.subjectType === SUPPORT_SUBJECT_TYPE)
    .sort((a, b) => a.id - b.id);
}

/** The wire shape both apps render. `fromUs` absent/false = the customer's message. */
function toWire(r: SupportRow): { id: number; message: string; at: string; fromUs: boolean } {
  return {
    id: r.id,
    message: r.body,
    at: new Date(r.createdAt as Date | string).toISOString(), // notes.createdAt is NOT NULL (Rule 4: no stand-in)
    fromUs: isFromUs(r),
  };
}

type MailResult = { success: boolean; error?: string };

/**
 * Send a support email with ONE delayed retry. The first attempt is awaited (so the
 * caller can keep its latency and its logging honest); a failure schedules a single
 * retry that nobody waits on. Both failures are logged loudly, because an unwatched
 * inbox is the failure mode this whole feature exists to prevent. The timer is
 * unref'd so a shutting-down process is never held open for a courtesy email.
 */
export async function sendSupportMail(
  label: string,
  to: OwnMailTo,
  mail: Omit<SendEmailOptions, "to">,
  retryDelayMs = MAIL_RETRY_DELAY_MS,
): Promise<MailResult> {
  // Our own mail, by the one door (sendDoor.ts sendOwnMail, DECISIONS 1dj): its address is read there from `to`.
  const attempt = () =>
    import("./sendDoor").then((d) => d.sendOwnMail(to, mail)).catch((e): MailResult => ({ success: false, error: String(e) }));
  const opts = { to: to.kind === "staff" ? `staff #${to.userId}` : to.kind };
  const first = await attempt();
  if (first.success) return first;
  console.error(
    `[Support] ${label} email to ${opts.to} failed (${first.error}); retrying once in ${Math.round(retryDelayMs / 1000)}s`,
  );
  const timer = setTimeout(() => {
    void attempt().then((second) => {
      if (second.success) {
        console.error(`[Support] ${label} email to ${opts.to} delivered on retry`);
      } else {
        console.error(
          `[Support] ${label} email to ${opts.to} failed on retry too (${second.error}). ` +
            `The message row IS saved; check the mail provider.`,
        );
      }
    });
  }, retryDelayMs);
  timer.unref?.();
  return first;
}

/**
 * WHICH ACCOUNTS A MANAGER MAY READ (Bug 84). Any admin read every account's support thread.
 * A super admin sees them all; any other admin only the accounts whose accountManagerId is
 * theirs. An account nobody is assigned to is the super admin's until someone is.
 */
export function managesAccount(
  user: { id: number; isSuperAdmin?: boolean | null } | null | undefined,
  biz: { accountManagerId?: number | null } | null | undefined,
): boolean {
  if (!user || !biz) return false;
  if (user.isSuperAdmin) return true;
  return biz.accountManagerId != null && biz.accountManagerId === user.id;
}

export const supportRouter = router({
  send: protectedProcedure
    .input(z.object({ message: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const message = input.message.trim();
      if (!message) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Write a message first." });
      }
      const biz = await getBusinessByUserId(ctx.user.id);
      if (!biz) throw new TRPCError({ code: "NOT_FOUND", message: "No business on this account yet." });

      // Rate limit, counted from the DB so it survives restarts: more than ten in an
      // hour is almost always a stuck retry loop, and the refusal says so honestly.
      // Only the CUSTOMER's rows count, a burst of replies from our side must never
      // spend the owner's budget and lock them out of answering us.
      const hourAgo = Date.now() - 60 * 60 * 1000;
      const recent = (await supportRows(biz.id)).filter((r) => {
        if (isFromUs(r) || isStatusRow(r)) return false;
        const t = new Date(r.createdAt as Date | string).getTime(); // notes.createdAt is NOT NULL (Rule 4: no stand-in)
        return Number.isFinite(t) && t > hourAgo;
      });
      if (recent.length >= SENDS_PER_HOUR) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message:
            `That's ${SENDS_PER_HOUR} messages in the last hour, so I'm pausing sends briefly. ` +
            `Everything you already sent is with us and a human will reply here soon.`,
        });
      }

      // Persist FIRST. The email is the notification; the row is the record.
      const row = await insertNote({
        businessId: biz.id,
        body: message,
        subjectType: SUPPORT_SUBJECT_TYPE,
        subjectKey: subjectKeyOf(SUPPORT_SUBJECT),
        subjectLabel: SUPPORT_SUBJECT,
        source: "manual",
        status: SUPPORT_STATUS,
      });
      if (!row?.id) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save your message. Try again." });
      }

      // The same transactional path and FROM domain the daily brief uses (sendEmail →
      // Resend, ENV.resendFromEmail). Reply-To is the owner, so answering the
      // notification in a mail client answers the actual person. One delayed retry
      // rides out a provider blip; the row above is the record either way.
      let ownerUnread = false;
      const owner = await getUserById(biz.userId).catch((e: unknown) => {
        console.error(`[Support] the owner of business ${biz.id} could not be read for the inbox notice: ${(e as Error)?.message ?? e}`);
        ownerUnread = true;
        return undefined;
      });
      const replyTo = ownerInbox(biz, owner) ?? undefined;
      await sendSupportMail("inbox notification", { kind: "team" }, {
        subject: `[Support] ${biz.name}`,
        text:
          `${message}\n\n\nBusiness: ${biz.name} (#${biz.id})\n` +
          `Owner email: ${replyTo ?? (ownerUnread ? "could not be read just now" : "not on file")}\n` +
          `Reply in the app (/support-ops) or reply to this email to reply to them.`,
        fromName: "Cram Support",
        replyTo,
      });
      // And our own phones and inboxes, at once (New feature 59). Not awaited: the customer's
      // send has already been saved and answered for.
      void notifyOurTeam(biz, message, replyTo);

      return { ok: true as const };
    }),

  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [] as Array<{ id: number; message: string; at: string; fromUs: boolean }>;
    const rows = await supportRows(biz.id);
    return rows.filter((r) => !isStatusRow(r)).map(toWire);
  }),

  // ── Our side: the ops console (/support-ops). adminProcedure is the security
  // boundary, the role check happens here, on the DB-loaded user, not in the client.
  // Past it, a manager sees and answers only the accounts assigned to them (Bug 84);
  // see managesAccount below.

  /** A reply from us into a business's thread, plus a heads-up email to the owner. */
  reply: adminProcedure
    .input(z.object({ businessId: z.number().int().positive(), message: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const message = input.message.trim();
      if (!message) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Write a reply first." });
      }
      const biz = await getBusinessById(input.businessId);
      if (!biz || !managesAccount(ctx.user, biz)) throw new TRPCError({ code: "NOT_FOUND", message: "No such business." });

      // Persist FIRST, same two off-path discriminators as the customer's rows, so
      // the invisibility argument at the top of this file covers replies verbatim.
      const row = await insertNote({
        businessId: biz.id,
        body: message,
        subjectType: SUPPORT_SUBJECT_TYPE,
        subjectKey: subjectKeyOf(REPLY_SUBJECT),
        subjectLabel: REPLY_SUBJECT,
        source: "manual",
        status: SUPPORT_STATUS,
      });
      if (!row?.id) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save the reply. Try again." });
      }
      // The first of us to reply has the thread (New feature 59); "Take it" names someone else.
      if (!isTaken((await supportRows(biz.id)) as DeskRow[])) {
        await insertDeskRow(biz.id, SUPPORT_TAKEN, takenBody(ctx.user)).catch((e) => backgroundWriteFailed(`marking business ${biz.id}'s support thread taken`, e));
      }

      // Tell the owner a reply is waiting where they asked their question. Reply-To is
      // our inbox, so answering the email by email still lands with the same humans.
      // Where it goes is read by the door (sendDoor.ts OwnMailTo owner_support_reply: his inbox, or SUPPORT_REPLY_NOTIFY_TO's redirect or "off").
      const ownerNotice: OwnMailTo = { kind: "owner_support_reply", businessId: biz.id };
      let to: string | null;
      try { to = await (await import("./sendDoor")).ownMailAddress(ownerNotice); } catch (e) {
        console.error(`[Support] the owner of business ${biz.id} could not be read; the reply is saved but they were not emailed: ${(e as Error)?.message ?? e}`);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The reply is saved, but the owner's email could not be read just now, so they were not emailed about it." });
      }
      if (!to) {
        console.log(
          `[Support] reply notification for business ${biz.id} suppressed ` +
            `(SUPPORT_REPLY_NOTIFY_TO=off); would have sent: ${message.slice(0, 120)}`,
        );
      } else {
        await sendSupportMail("reply notification", ownerNotice, {
          subject: `We replied to your support message`,
          text:
            `You have a reply from the Cram team. The full thread is in the app, under Support.\n\n` +
            `Our reply:\n\n${message}\n\n` +
            `If email is easier, just answer this message. It lands with the same humans.`,
          fromName: "Cram Support",
          replyTo: SUPPORT_INBOX,
        });
        // And the owner's phone (New feature 35): a tap opens Support. Not awaited; a phone
        // with no app installed simply gets nothing, and the email above still went.
        void sendPush(biz.id, { title: "Cram replied", body: message.slice(0, 140), data: { tab: "support" } })
          .catch((e) => backgroundWriteFailed("the phone notification", e));
      }

      return { ok: true as const };
    }),

  /** Every business with a support thread, newest activity first. A thread whose last
   *  word is the customer's is unread-ish: it is waiting on us. */
  opsThreads: adminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) return [];
    // One pass over support rows only; the notes table has no cross-business helper
    // and does not need one for this. Newest first, so each business's rows come
    // latest first (a status row included; the thread's last message skips those).
    const rows = await db
      .select({
        id: notes.id,
        businessId: notes.businessId,
        body: notes.body,
        subjectLabel: notes.subjectLabel,
        createdAt: notes.createdAt,
      })
      .from(notes)
      .where(eq(notes.subjectType, SUPPORT_SUBJECT_TYPE))
      .orderBy(desc(notes.id));

    type Row = (typeof rows)[number];
    // Newest first per business, the same order the scan came in.
    const byBusiness = new Map<number, Row[]>();
    for (const r of rows) {
      const list = byBusiness.get(r.businessId);
      if (list) list.push(r);
      else byBusiness.set(r.businessId, [r]);
    }
    const bizRows = await getBusinessesByIds(Array.from(byBusiness.keys()));
    const mine = bizRows.filter((b) => managesAccount(ctx.user, b));
    const byId = new Map(mine.map((b) => [b.id, b]));
    // Who the account belongs to on our side (its account manager), by name.
    const managerIds = Array.from(new Set(mine.map((b) => b.accountManagerId).filter((n): n is number => n != null)));
    const managers = new Map<number, string>();
    await Promise.all(managerIds.map(async (id) => {
      let u: { name?: string | null; email?: string | null } | undefined;
      try { u = await getUserById(id) as typeof u; } catch (e) {
        console.error(`[Support] manager #${id} could not be read: ${(e as Error)?.message ?? e}`);
        managers.set(id, "could not be read just now");
        return;
      }
      managers.set(id, u?.name || u?.email || `User #${id}`);
    }));

    const out: Array<{
      businessId: number; businessName: string; lastMessage: string; lastAt: string;
      lastFromUs: boolean; waitingOnUs: boolean; messageCount: number;
      status: ThreadStatus; manager: string;
      takenBy: string | null; firstReplyMinutes: number | null; waitingMinutes: number | null;
      kind: string | null; about: string | null;
    }> = [];
    // Map insertion order followed the id-desc scan, so this is already newest first.
    byBusiness.forEach((list, businessId) => {
      const biz = byId.get(businessId);
      if (!biz) return;
      const messages = list.filter((r) => !isStatusRow(r));
      const last = messages[0];
      if (!last) return;
      const oldestFirst = [...list].reverse();
      const status = threadStatus(oldestFirst);
      const meta = deskMeta(oldestFirst as DeskRow[]);
      out.push({
        takenBy: meta.takenBy?.name ?? null,
        firstReplyMinutes: meta.firstReplyMinutes,
        waitingMinutes: meta.waitingMinutes,
        kind: meta.kind,
        about: meta.about,
        businessId,
        businessName: biz.name || `Business #${businessId}`,
        lastMessage: last.body,
        lastAt: new Date(last.createdAt).toISOString(), // notes.createdAt is NOT NULL (Rule 4: no stand-in)
        lastFromUs: isFromUs(last),
        waitingOnUs: status === "waiting",
        messageCount: messages.length,
        status,
        manager: biz.accountManagerId != null ? managers.get(biz.accountManagerId) ?? `User #${biz.accountManagerId}` : "Unassigned",
      });
    });
    return out;
  }),

  /** Mark done, or Reopen: a status row, never a message (see the header). */
  opsSetStatus: adminProcedure
    .input(z.object({ businessId: z.number().int().positive(), status: z.enum(["closed", "open"]) }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz || !managesAccount(ctx.user, biz)) throw new TRPCError({ code: "NOT_FOUND", message: "No such business." });
      const before = input.status === "closed" ? await supportRows(biz.id) : [];
      // Marked done: Claude names what the exchange was about, in a typed field (New feature
      // 59). It is named BEFORE the thread is closed and written straight after, so a message
      // the customer sends in between cannot take the kind for a new exchange (the review,
      // 10-01). The thread is closed whether or not the naming works; when it fails, no kind is
      // filed and our team gets the direct error (the owner, 10-05).
      let kind: { kind: string; about: string | null } | null = null;
      let kindError = "";
      if (input.status === "closed") {
        try {
          kind = await nameSupportKind(biz.id, lastExchangeMessages(before as DeskRow[]));
        } catch (e) {
          kindError = String((e as Error)?.message ?? e).slice(0, 300);
        }
      }
      const row = await insertNote({
        businessId: biz.id,
        body: input.status,
        subjectType: SUPPORT_SUBJECT_TYPE,
        subjectKey: subjectKeyOf(STATUS_SUBJECT),
        subjectLabel: STATUS_SUBJECT,
        source: "manual",
        status: SUPPORT_STATUS,
      });
      if (!row?.id) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save that. Try again." });
      if (kind) {
        try { await insertDeskRow(biz.id, SUPPORT_KIND, JSON.stringify(kind)); } catch (e) {
          console.error(`[Support] business ${biz.id}: the thread's kind could not be saved: ${(e as Error)?.message ?? e}`);
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The thread is closed, but its kind was not saved. Try naming it again." });
        }
      }
      if (kindError) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `The thread is closed, but its kind was not named: ${kindError}` });
      return { ok: true as const, kind };
    }),

  /** "Take it": this thread is mine now. Shown on the thread and in the list. */
  opsTake: adminProcedure
    .input(z.object({ businessId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz || !managesAccount(ctx.user, biz)) throw new TRPCError({ code: "NOT_FOUND", message: "No such business." });
      // A thread that is done has nobody on it; taking it would write a row nothing reads.
      if (!isOpenExchange((await supportRows(biz.id)) as DeskRow[])) throw new TRPCError({ code: "BAD_REQUEST", message: "That thread is done. Reopen it first." });
      const row = await insertDeskRow(biz.id, SUPPORT_TAKEN, takenBody(ctx.user));
      if (!row?.id) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save that. Try again." });
      return { ok: true as const };
    }),

  /** One thread as the desk shows it: the messages, and who has it, how long, what kind. */
  opsDesk: adminProcedure
    .input(z.object({ businessId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz || !managesAccount(ctx.user, biz)) throw new TRPCError({ code: "NOT_FOUND", message: "No such business." });
      const rows = await supportRows(input.businessId);
      return {
        business: { id: biz.id, name: biz.name || `Business #${biz.id}` },
        status: threadStatus(rows),
        messages: rows.filter((r) => !isStatusRow(r)).map(toWire),
        ...deskMeta(rows as DeskRow[]),
        exchanges: exchangesOf(rows as DeskRow[]).length,
      };
    }),

  /** The week's support across the accounts I may see: by kind, by account, slowest, most recent. */
  opsWeek: adminProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) return weekRead([]);
    const rows = await db
      .select({ id: notes.id, businessId: notes.businessId, body: notes.body, subjectLabel: notes.subjectLabel, createdAt: notes.createdAt })
      .from(notes)
      .where(eq(notes.subjectType, SUPPORT_SUBJECT_TYPE))
      .orderBy(notes.id);
    const byBusiness = new Map<number, DeskRow[]>();
    for (const r of rows) {
      const list = byBusiness.get(r.businessId);
      if (list) list.push(r); else byBusiness.set(r.businessId, [r]);
    }
    const mine = (await getBusinessesByIds(Array.from(byBusiness.keys()))).filter((b) => managesAccount(ctx.user, b));
    return weekRead(mine.map((b) => ({ businessId: b.id, business: b.name || `Business #${b.id}`, rows: byBusiness.get(b.id) ?? [] })));
  }),

  /** One business's full thread, oldest first, the same wire shape list() speaks. */
  opsThread: adminProcedure
    .input(z.object({ businessId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      const biz = await getBusinessById(input.businessId);
      if (!biz || !managesAccount(ctx.user, biz)) throw new TRPCError({ code: "NOT_FOUND", message: "No such business." });
      const rows = await supportRows(input.businessId);
      return rows.filter((r) => !isStatusRow(r)).map(toWire);
    }),
});
