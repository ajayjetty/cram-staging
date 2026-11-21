/**
 * SEVERAL PEOPLE ON ONE ACCOUNT (New feature 83).
 *
 * The account holder adds a person by name and email. That makes a sign-up link, shown once to
 * the holder, which they send themselves: nothing leaves the app. The person opens it, picks a
 * password, and is signed in to the same account. Everything on the account is already the
 * account's (clients, deals, files, what it remembers), so they see the same book; each person
 * has their own chat list (server/db.ts, threadsOfLogin).
 *
 * Removing a person deletes their login at once (their next request is signed out), forgets
 * their phone for alerts, and keeps their row so their name stays on what they did.
 *
 * Who may manage people is asked of server/access.ts, never decided here.
 */
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { inList } from "./inList";
import { accountInvites, accountMembers, businesses, pushTokens, users } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { can, ROLE_LABEL, roleOf, type Action, type Role } from "./access";
import { getBusinessByUserId, getDb } from "./db";
import { ACCOUNT_KEYS } from "./entities/horizontal/business";

/** How long a sign-up link works. */
export const LINK_DAYS = 7;
const MIN_PASSWORD = 8;

export const hashCode = (code: string): string => createHash("sha256").update(code).digest("hex");

/** A plain email check: one @, something on each side, a dot after it. Not a judgement. */
export function looksLikeEmail(s: string): boolean {
  // parse-only: email address format
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 320;
}

export type Person = {
  /** The accountMembers row, null for an account holder who has none (an account made after 0018). */
  id: number | null;
  userId: number;
  name: string;
  email: string;
  role: Role;
  roleLabel: string;
  lastSignedIn: string | null;
  holder: boolean;
};

export type OpenLink = { id: number; name: string; email: string; expiresAt: string };

/** Everyone on the account, the holder first, and the links not yet used. */
export async function listPeople(businessId: number): Promise<{ people: Person[]; links: OpenLink[] }> {
  const db = await getDb();
  if (!db) return { people: [], links: [] };
  const biz = await ACCOUNT_KEYS.first(businessId);
  if (!biz) return { people: [], links: [] };
  const rows = await db.select().from(accountMembers)
    .where(and(eq(accountMembers.businessId, businessId), isNull(accountMembers.removedAt)))
    .orderBy(accountMembers.createdAt);
  const ids = Array.from(new Set([biz.userId, ...rows.map((r) => r.userId)]));
  const logins = await db.select({ id: users.id, name: users.name, email: users.email, lastSignedIn: users.lastSignedIn })
    .from(users).where(inList(users.id, ids));
  const loginOf = new Map(logins.map((l) => [l.id, l]));
  const iso = (d: unknown) => (d ? new Date(d as never).toISOString() : null);

  const holderRow = rows.find((r) => r.userId === biz.userId);
  const holderLogin = loginOf.get(biz.userId);
  const people: Person[] = [];
  if (holderLogin) {
    people.push({
      id: holderRow?.id ?? null, userId: biz.userId,
      name: holderRow?.name || holderLogin.name || holderLogin.email, email: holderLogin.email,
      role: "owner", roleLabel: ROLE_LABEL.owner, lastSignedIn: iso(holderLogin.lastSignedIn), holder: true,
    });
  }
  for (const r of rows) {
    if (r.userId === biz.userId) continue;
    const login = loginOf.get(r.userId);
    if (!login) continue;
    const role = roleOf(r.role);
    people.push({
      id: r.id, userId: r.userId, name: r.name, email: login.email,
      role, roleLabel: ROLE_LABEL[role], lastSignedIn: iso(login.lastSignedIn), holder: false,
    });
  }
  const links = await db.select().from(accountInvites)
    .where(and(eq(accountInvites.businessId, businessId), isNull(accountInvites.usedAt), isNull(accountInvites.cancelledAt), gt(accountInvites.expiresAt, new Date())))
    .orderBy(desc(accountInvites.createdAt));
  return {
    people,
    links: links.map((l) => ({ id: l.id, name: l.name, email: l.email, expiresAt: new Date(l.expiresAt as never).toISOString() })),
  };
}

/**
 * Every name a "who did it" column can point at on this account, the removed included, so a
 * line someone wrote before they left still says who.
 */
export async function peopleNames(businessId: number): Promise<{ holder: number | null; names: Map<number, string> }> {
  const names = new Map<number, string>();
  const db = await getDb();
  if (!db) return { holder: null, names };
  const biz = await ACCOUNT_KEYS.first(businessId);
  const rows = await db.select({ userId: accountMembers.userId, name: accountMembers.name })
    .from(accountMembers).where(eq(accountMembers.businessId, businessId));
  for (const r of rows) if (r.name) names.set(r.userId, r.name);
  if (biz && !names.has(biz.userId)) {
    const [h] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, biz.userId)).limit(1);
    if (h) names.set(biz.userId, h.name || h.email);
  }
  return { holder: biz?.userId ?? null, names };
}

export type AddResult = { ok: true; link: string; expiresAt: string; name: string; email: string } | { ok: false; why: string };

/**
 * Make a sign-up link for one person. Nothing is sent: the link comes back for the holder to
 * pass on. A second link for the same email replaces the first.
 */
export async function addPerson(businessId: number, by: number, input: { name: string; email: string }): Promise<AddResult> {
  // parse-only: whitespace / typography
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 255);
  const email = input.email.trim().toLowerCase();
  if (!name) return { ok: false, why: "Give the person's name." };
  if (!looksLikeEmail(email)) return { ok: false, why: "That email does not look complete. Check it and try again." };
  const db = await getDb();
  if (!db) return { ok: false, why: "Something went wrong on our side. Try again in a moment." };

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    const holds = await ACCOUNT_KEYS.firstAcrossAccounts([eq(businesses.userId, existing.id)]);
    const [member] = await db.select({ businessId: accountMembers.businessId }).from(accountMembers)
      .where(and(eq(accountMembers.userId, existing.id), isNull(accountMembers.removedAt))).limit(1);
    const here = holds?.id === businessId || member?.businessId === businessId;
    return { ok: false, why: here ? "This person is already on your account." : "This email already has its own Cram login, so it cannot be added. Use another email for them." };
  }

  const code = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + LINK_DAYS * 86_400_000);
  await db.transaction(async (tx) => {
    await tx.update(accountInvites).set({ cancelledAt: new Date() })
      .where(and(eq(accountInvites.businessId, businessId), eq(accountInvites.email, email), isNull(accountInvites.usedAt), isNull(accountInvites.cancelledAt)));
    await tx.insert(accountInvites).values({ businessId, name, email, role: "member", codeHash: hashCode(code), invitedBy: by, expiresAt });
  });
  // parse-only: URL / tel link format
  return { ok: true, link: `${ENV.appUrl.replace(/\/$/, "")}/join/${code}`, expiresAt: expiresAt.toISOString(), name, email };
}

/** Stop a link that has not been used. */
export async function cancelLink(businessId: number, linkId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const done = await db.update(accountInvites).set({ cancelledAt: new Date() })
    .where(and(eq(accountInvites.id, linkId), eq(accountInvites.businessId, businessId), isNull(accountInvites.usedAt), isNull(accountInvites.cancelledAt)))
    .returning({ id: accountInvites.id });
  return done.length > 0;
}

export type RemoveResult = { ok: true; name: string; userId: number } | { ok: false; why: string };

/** Take a person off the account. Their login is deleted; their row and their work stay. */
export async function removePerson(businessId: number, by: number, memberId: number): Promise<RemoveResult> {
  const db = await getDb();
  if (!db) return { ok: false, why: "Something went wrong on our side. Try again in a moment." };
  const biz = await ACCOUNT_KEYS.first(businessId);
  const [row] = await db.select().from(accountMembers)
    .where(and(eq(accountMembers.id, memberId), eq(accountMembers.businessId, businessId), isNull(accountMembers.removedAt))).limit(1);
  if (!biz || !row) return { ok: false, why: "That person is not on your account any more." };
  if (row.userId === biz.userId) return { ok: false, why: "The account's owner cannot be removed." };
  if (row.userId === by) return { ok: false, why: "You cannot remove yourself." };
  await db.transaction(async (tx) => {
    await tx.update(accountMembers).set({ removedAt: new Date() }).where(eq(accountMembers.id, row.id));
    await tx.delete(pushTokens).where(eq(pushTokens.userId, row.userId));
    await tx.delete(users).where(eq(users.id, row.userId));
  });
  return { ok: true, name: row.name, userId: row.userId };
}

export type LinkLook = { ok: true; name: string; email: string; account: string } | { ok: false; why: string };

const DEAD_LINK = "This link has already been used or has expired. Ask the account's owner for a new one.";

async function openLink(code: string) {
  const db = await getDb();
  if (!db || !code || code.length > 200) return null;
  const [l] = await db.select().from(accountInvites).where(eq(accountInvites.codeHash, hashCode(code))).limit(1);
  if (!l || l.usedAt || l.cancelledAt || new Date(l.expiresAt as never).getTime() <= Date.now()) return null;
  return l;
}

/** What the sign-up page shows before the person picks a password. */
export async function lookAtLink(code: string): Promise<LinkLook> {
  const l = await openLink(code);
  if (!l) return { ok: false, why: DEAD_LINK };
  const biz = await ACCOUNT_KEYS.first(l.businessId);
  if (!biz) return { ok: false, why: DEAD_LINK };
  return { ok: true, name: l.name, email: l.email, account: biz.name };
}

export type JoinResult = { ok: true; userId: number } | { ok: false; why: string; status: number };

/** The person picked a password: their login is made and put on the account, and the link is spent. */
export async function joinWithLink(code: string, password: string): Promise<JoinResult> {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    return { ok: false, why: `Pick a password of at least ${MIN_PASSWORD} characters.`, status: 400 };
  }
  if (password.length > 1024) return { ok: false, why: "That password is too long.", status: 400 };
  const l = await openLink(code);
  if (!l) return { ok: false, why: DEAD_LINK, status: 410 };
  const db = await getDb();
  if (!db) return { ok: false, why: "Something went wrong on our side. Try again in a moment.", status: 500 };
  const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, l.email)).limit(1);
  if (taken) return { ok: false, why: "This email already has its own Cram login. Ask the account's owner to add you with another email.", status: 409 };
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const userId = await db.transaction(async (tx) => {
      // Spent first, and only if still open: two presses at once make one login.
      const spent = await tx.update(accountInvites).set({ usedAt: new Date() })
        .where(and(eq(accountInvites.id, l.id), isNull(accountInvites.usedAt), isNull(accountInvites.cancelledAt)))
        .returning({ id: accountInvites.id });
      if (!spent.length) throw new Error("spent");
      const [u] = await tx.insert(users).values({ email: l.email, passwordHash, name: l.name, role: "user" }).returning({ id: users.id });
      await tx.insert(accountMembers).values({ businessId: l.businessId, userId: u.id, role: roleOf(l.role), name: l.name, email: l.email, addedBy: l.invitedBy });
      return u.id;
    });
    return { ok: true, userId };
  } catch (e) {
    if ((e as Error)?.message === "spent") return { ok: false, why: DEAD_LINK, status: 410 };
    // Two links for one email used at once: the email's unique rule refused the second.
    const code23 = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
    if (code23 === "23505") return { ok: false, why: "This email already has its own Cram login. Ask the account's owner to add you with another email.", status: 409 };
    throw e;
  }
}

/** A login's role on the account it works in: the holder is the owner; anyone else, their row's role. */
export async function roleOnAccount(userId: number, biz: { id: number; userId: number }): Promise<Role> {
  if (biz.userId === userId) return "owner";
  const db = await getDb();
  if (!db) return "member";
  const [row] = await db.select({ role: accountMembers.role }).from(accountMembers)
    .where(and(eq(accountMembers.userId, userId), eq(accountMembers.businessId, biz.id), isNull(accountMembers.removedAt))).limit(1);
  return roleOf(row?.role);
}

/** What a person is told when their role may not do something, in plain words. */
const REFUSED: Record<Action, string> = {
  "people.manage": "Only the account's owner can add or remove people.",
  "billing.manage": "Only the account's owner can change or pay for the plan.",
  "account.close": "Only the account's owner can close the account. Ask them to remove you from People.",
};

/**
 * Null when this login may do `action` on the account it works in; otherwise the words that say
 * why not. A login with no account yet is its own owner (onboarding, a first payment).
 */
export async function refusedFor(userId: number, action: Action): Promise<string | null> {
  const biz = await getBusinessByUserId(userId);
  if (!biz) return null;
  return can(await roleOnAccount(userId, biz), action) ? null : REFUSED[action];
}
