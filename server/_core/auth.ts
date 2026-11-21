import { createHash } from "node:crypto";
import type { Express, Request, Response } from "express";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { createUser, getUserByEmail, getUserById, updateUserLastSignedIn, crossAccountDb } from "../db";
import { users, businesses, accountMembers } from "../../drizzle/schema";
import { ACCOUNT_KEYS } from "../entities/horizontal/business";
import { and, eq, isNull, ne } from "drizzle-orm";
import { inList } from "../inList";
import { COOKIE_NAME } from "../../shared/const";
import { getSessionCookieOptions } from "./cookies";
import { addressOf, countLoginTry, EMAIL_MAX, loginGate, maskEmail, noteLoginSuccess } from "./loginLimit";

/** A hash of nothing anyone knows, made once: what a sign-in for an email with no account is compared against. */
let dummy: Promise<string> | null = null;
const dummyHash = (): Promise<string> => (dummy ??= bcrypt.hash(`no-such-account-${Math.random()}-${Date.now()}`, 12));
import { tellTeam } from "../modelCredit";
import { activeMembership } from "../db";
import { joinWithLink, lookAtLink } from "../people";
import { backgroundWriteFailed } from "../notRead";

/**
 * The plan a login works under. A person added to an account (New feature 83) has no plan of
 * their own: they work under the account holder's, so the trial notice and the paywall read
 * the holder's, never the person's own empty one.
 */
async function planOf(user: { id: number; subscriptionStatus: string | null; trialEndsAt: Date | null }) {
  const own = { subscriptionStatus: user.subscriptionStatus ?? "trialing", trialEndsAt: user.trialEndsAt ? user.trialEndsAt.getTime() : null, accountRole: "owner" as string };
  const member = await activeMembership(user.id);
  if (!member) return own;
  const db = await crossAccountDb();
  const [holder] = db ? await db.select({ subscriptionStatus: users.subscriptionStatus, trialEndsAt: users.trialEndsAt })
    .from(users).innerJoin(businesses, eq(businesses.userId, users.id)).where(eq(businesses.id, member.businessId)).limit(1) : [];
  return {
    subscriptionStatus: holder?.subscriptionStatus ?? own.subscriptionStatus,
    trialEndsAt: holder?.trialEndsAt ? holder.trialEndsAt.getTime() : own.trialEndsAt,
    accountRole: member.role,
  };
}
import { tellsLive } from "../watch";

// A SERVER THAT TAKES REAL TRAFFIC MUST HAVE ITS OWN SIGN-IN SECRET. In production with none set, the server refuses to start:
// a well-known default would let anyone sign in as anyone.
if (process.env.NODE_ENV === "production" && !(process.env.JWT_SECRET ?? "").trim()) {
  throw new Error("JWT_SECRET is not set. Set a long random value in .env (openssl rand -base64 48) before starting in production.");
}
const JWT_SECRET_KEY = new TextEncoder().encode(
  process.env.JWT_SECRET ?? "dev-secret-change-in-production"
);
const TOKEN_TTL = "30d";

/**
 * A SIGN-IN IS TIED TO THE PASSWORD IT WAS MADE WITH. Each session carries a short fingerprint of the login's password hash.
 * When the password changes, the fingerprint no longer matches and every session made before, on every device, stops working
 * at its next request. Nothing is stored for it and nothing needs clearing.
 */
export function passwordMark(passwordHash: string | null | undefined): string {
  return createHash("sha256").update(String(passwordHash ?? "")).digest("hex").slice(0, 16);
}

async function signToken(userId: number, role: string): Promise<string> {
  const user = await getUserById(userId);
  return new SignJWT({ userId, role, pv: passwordMark(user?.passwordHash) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(TOKEN_TTL)
    .sign(JWT_SECRET_KEY);
}

export async function verifyToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET_KEY);
    const p = payload as { userId: number; role: string; pv?: string };
    // The login as it is now: gone, or with another password than the one this session was made with, and the session is over.
    const user = await getUserById(p.userId);
    if (!user || p.pv !== passwordMark(user.passwordHash)) return null;
    return p as { userId: number; role: string };
  } catch {
    return null;
  }
}

export function registerAuthRoutes(app: Express) {
  // ── POST /api/auth/signup ──────────────────────────────────────────────────
  app.post("/api/auth/signup", async (req: Request, res: Response) => {
    // No public sign-up (the owner, 2026-09-27): every account is created by our team with
    // a secure login. ALLOW_SIGNUP=on reopens it without a deploy, for an emergency only.
    if ((process.env.ALLOW_SIGNUP ?? "").trim().toLowerCase() !== "on") {
      return res.status(403).json({ error: "Cram accounts are set up by our team. Write to support@example.com and we will get you access." });
    }
    try {
      const { email, password, name } = req.body as {
        email?: string;
        password?: string;
        name?: string;
      };

      if (!email || !password) {
        return res.status(400).json({ error: "Email and password are required" });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters" });
      }
      const emailLower = email.toLowerCase().trim();

      const existing = await getUserByEmail(emailLower);
      if (existing) {
        return res.status(409).json({ error: "An account with this email already exists" });
      }

      const passwordHash = await bcrypt.hash(password, 12);
      await createUser({ email: emailLower, passwordHash, name: name?.trim() });

      const user = await getUserByEmail(emailLower);
      if (!user) return res.status(500).json({ error: "Failed to create account" });

      const token = await signToken(user.id, user.role);
      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, token, cookieOptions);

      return res.json({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isSuperAdmin: user.isSuperAdmin ?? false,
      });
    } catch (err) {
      console.error("[Auth] Signup error:", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // ── POST /api/auth/login ───────────────────────────────────────────────────
  app.post("/api/auth/login", async (req: Request, res: Response) => {
    try {
      const { email, password } = (req.body ?? {}) as { email?: unknown; password?: unknown };

      // Anything that is not text is a missing field, for an email with an account and one
      // without alike: a number for a password used to answer 500 only when the account existed.
      if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
        return res.status(400).json({ error: "Email and password are required" });
      }
      // Longer than an email or a password can be: it is neither, and nothing of it is kept
      // (an email of megabytes was stored as a counter's key, and a stranger could fill memory).
      if (email.length > EMAIL_MAX || password.length > 1024) {
        return res.status(401).json({ error: "Invalid email or password" });
      }

      // Tries are counted for the email from this address, for the address, and for the email
      // from everywhere; past a limit nothing is checked (server/_core/loginLimit.ts). The gate
      // and the count run together before anything is awaited, so tries sent at once are each counted.
      const who = email.toLowerCase().trim();
      const from = addressOf(req);
      const gate = loginGate(who, from);
      if (gate.blocked) {
        res.setHeader("Retry-After", String(gate.minutes * 60));
        return res.status(429).json({ error: `Too many sign-in attempts. Try again in ${gate.minutes} minute${gate.minutes === 1 ? "" : "s"}.` });
      }
      const tripped = countLoginTry(who, from);
      const wrong = () => {
        if (tripped && tellsLive()) {
          void tellTeam("login-limit", "Sign-in attempts are being blocked",
            `Too many wrong passwords in fifteen minutes for ${maskEmail(who)}. Sign-in for it from that address, or from that address at all, is refused until the fifteen minutes pass.`,
            60 * 60_000, { email: false }).catch((e) => backgroundWriteFailed("sign-in block alert to the team", e));
        }
        return res.status(401).json({ error: "Invalid email or password" });
      };

      const user = await getUserByEmail(who);
      // The same work whether or not the email has an account, so the time taken says nothing.
      const valid = await bcrypt.compare(password, user?.passwordHash ?? (await dummyHash()));
      if (!user || !valid) return wrong();

      noteLoginSuccess(who, from);
      await updateUserLastSignedIn(user.id);

      const token = await signToken(user.id, user.role);
      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, token, cookieOptions);

      return res.json({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isSuperAdmin: !!user.isSuperAdmin,
        ...(await planOf(user)),
        // The mobile app stores this in SecureStore and sends it back as a
        // Bearer header (see _core/context.ts). Same JWT the cookie carries.
        token,
      });
    } catch (err) {
      console.error("[Auth] Login error:", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // ── POST /api/auth/impersonate ───────────────────────────────────────────
  // Super admin only: sets a new session cookie as the target user
  app.post("/api/auth/impersonate", async (req: Request, res: Response) => {
    try {
      const callerToken = req.cookies?.[COOKIE_NAME];
      if (!callerToken) return res.status(401).json({ error: "Not authenticated" });
      const callerPayload = await verifyToken(callerToken);
      if (!callerPayload) return res.status(401).json({ error: "Invalid session" });
      const caller = await getUserById(callerPayload.userId);
      if (!caller || !caller.isSuperAdmin) return res.status(403).json({ error: "Super admin access required" });

      const { userId } = req.body as { userId?: number };
      if (!userId) return res.status(400).json({ error: "userId required" });
      const target = await getUserById(userId);
      if (!target) return res.status(404).json({ error: "User not found" });

      const token = await signToken(target.id, target.role);
      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: 60 * 60 * 1000 }); // 1h
      return res.json({
        id: target.id,
        email: target.email,
        name: target.name,
        role: target.role,
        isSuperAdmin: target.isSuperAdmin ?? false,
        _impersonatedBy: caller.email,
      });
    } catch (err) {
      console.error("[Auth] Impersonate error:", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // ── POST /api/auth/change-password: a signed-in person changes their own password ──
  // The current password is asked again. Every other session of theirs ends (the session's password mark no longer matches);
  // this one is given a new cookie, so they stay signed in here.
  app.post("/api/auth/change-password", async (req: Request, res: Response) => {
    try {
      const token = req.cookies?.[COOKIE_NAME];
      const payload = token ? await verifyToken(token) : null;
      if (!payload) return res.status(401).json({ error: "Not signed in" });
      const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
      if (!currentPassword || !newPassword) return res.status(400).json({ error: "Your current password and a new one are needed" });
      if (newPassword.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters" });
      const user = await getUserById(payload.userId);
      if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash ?? ""))) return res.status(403).json({ error: "The current password is not right" });
      const db1 = await crossAccountDb();
      if (!db1) return res.status(500).json({ error: "Database not available" });
      await db1.update(users).set({ passwordHash: await bcrypt.hash(newPassword, 12) }).where(eq(users.id, user.id));
      res.cookie(COOKIE_NAME, await signToken(user.id, user.role), { ...getSessionCookieOptions(req), maxAge: 30 * 24 * 60 * 60 * 1000 });
      return res.json({ success: true });
    } catch (err) {
      console.error("[Auth] Change own password error:", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // ── POST /api/auth/admin/change-password ──────────────────────────────────
  app.post("/api/auth/admin/change-password", async (req: Request, res: Response) => {
    try {
      const callerToken = req.cookies?.[COOKIE_NAME];
      if (!callerToken) return res.status(401).json({ error: "Not authenticated" });
      const callerPayload = await verifyToken(callerToken);
      if (!callerPayload) return res.status(401).json({ error: "Invalid session" });
      const caller = await getUserById(callerPayload.userId);
      if (!caller || !caller.isSuperAdmin) return res.status(403).json({ error: "Super admin access required" });

      const { userId, newPassword } = req.body as { userId?: number; newPassword?: string };
      if (!userId || !newPassword) return res.status(400).json({ error: "userId and newPassword required" });
      if (newPassword.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters" });

      const passwordHash = await bcrypt.hash(newPassword, 12);
      const db1 = await crossAccountDb();
      if (!db1) return res.status(500).json({ error: "Database not available" });
      await db1.update(users).set({ passwordHash }).where(eq(users.id, userId));
      return res.json({ success: true });
    } catch (err) {
      console.error("[Auth] Change password error:", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // ── POST /api/auth/admin/pause-account ────────────────────────────────────
  app.post("/api/auth/admin/pause-account", async (req: Request, res: Response) => {
    try {
      const callerToken = req.cookies?.[COOKIE_NAME];
      if (!callerToken) return res.status(401).json({ error: "Not authenticated" });
      const callerPayload = await verifyToken(callerToken);
      if (!callerPayload) return res.status(401).json({ error: "Invalid session" });
      const caller = await getUserById(callerPayload.userId);
      if (!caller || !caller.isSuperAdmin) return res.status(403).json({ error: "Super admin access required" });

      const { userId, pause } = req.body as { userId?: number; pause?: boolean };
      if (userId === undefined || pause === undefined) return res.status(400).json({ error: "userId and pause required" });

      const db2 = await crossAccountDb();
      if (!db2) return res.status(500).json({ error: "Database not available" });
      await db2.update(users)
        .set({ subscriptionStatus: pause ? "cancelled" : "active" })
        .where(eq(users.id, userId));
      // Also pause/unpause the business (status field is a free-form text column)
      await (db2 as any).update(businesses)
        .set({ status: pause ? "paused" : "active" })
        .where(eq(businesses.userId, userId));
      return res.json({ success: true, paused: pause });
    } catch (err) {
      console.error("[Auth] Pause account error:", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // ── DELETE /api/auth/admin/delete-account ─────────────────────────────────
  app.delete("/api/auth/admin/delete-account", async (req: Request, res: Response) => {
    try {
      const callerToken = req.cookies?.[COOKIE_NAME];
      if (!callerToken) return res.status(401).json({ error: "Not authenticated" });
      const callerPayload = await verifyToken(callerToken);
      if (!callerPayload) return res.status(401).json({ error: "Invalid session" });
      const caller = await getUserById(callerPayload.userId);
      if (!caller || !caller.isSuperAdmin) return res.status(403).json({ error: "Super admin access required" });

      const { userId } = req.body as { userId?: number };
      if (!userId) return res.status(400).json({ error: "userId required" });
      if (userId === caller.id) return res.status(400).json({ error: "Cannot delete your own account" });

      // Delete business first (FK constraint), then user
      const db3 = await crossAccountDb();
      if (!db3) return res.status(500).json({ error: "Database not available" });
      // The people added to that account (New feature 83) lose their logins with it: a login
      // left with no account would land in onboarding and make a new one.
      const held = await ACCOUNT_KEYS.acrossAccounts([eq(businesses.userId, userId)]);
      if (held.length) {
        const added = await db3.select({ userId: accountMembers.userId }).from(accountMembers)
          .where(and(inList(accountMembers.businessId, held.map((b) => b.id)), isNull(accountMembers.removedAt), ne(accountMembers.userId, userId)));
        if (added.length) await db3.delete(users).where(inList(users.id, added.map((a) => a.userId)));
        await db3.update(accountMembers).set({ removedAt: new Date() }).where(inList(accountMembers.businessId, held.map((b) => b.id)));
      }
      await db3.delete(businesses).where(eq(businesses.userId, userId));
      await db3.delete(users).where(eq(users.id, userId));
      return res.json({ success: true });
    } catch (err) {
      console.error("[Auth] Delete account error:", err);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  // ── The sign-up link a person was given (New feature 83, server/people.ts) ──────
  // GET says whose account and whose name; POST picks the password and signs them in. The
  // tries are counted like sign-in tries, so a stranger cannot guess codes without end.
  app.get("/api/join/:code", async (req: Request, res: Response) => {
    try {
      return res.json(await lookAtLink(String(req.params.code ?? "")));
    } catch (err) {
      console.error("[Auth] Join look error:", err);
      return res.status(500).json({ ok: false, why: "Something went wrong on our side. Try again in a moment." });
    }
  });

  app.post("/api/join", async (req: Request, res: Response) => {
    try {
      const { code, password } = (req.body ?? {}) as { code?: unknown; password?: unknown };
      if (typeof code !== "string" || typeof password !== "string") return res.status(400).json({ error: "The link and a password are required." });
      const from = addressOf(req);
      const gate = loginGate("join-link", from);
      if (gate.blocked) {
        res.setHeader("Retry-After", String(gate.minutes * 60));
        return res.status(429).json({ error: `Too many tries. Try again in ${gate.minutes} minute${gate.minutes === 1 ? "" : "s"}.` });
      }
      const out = await joinWithLink(code, password);
      if (!out.ok) {
        countLoginTry("join-link", from);
        return res.status(out.status).json({ error: out.why });
      }
      const user = await getUserById(out.userId);
      if (!user) return res.status(500).json({ error: "Something went wrong on our side. Try again in a moment." });
      await updateUserLastSignedIn(user.id);
      const token = await signToken(user.id, user.role);
      res.cookie(COOKIE_NAME, token, getSessionCookieOptions(req));
      console.log(`[Auth] user ${user.id} joined an account by its sign-up link`);
      return res.json({
        id: user.id, email: user.email, name: user.name, role: user.role, isSuperAdmin: false,
        ...(await planOf(user)),
        token,
      });
    } catch (err) {
      console.error("[Auth] Join error:", err);
      return res.status(500).json({ error: "Something went wrong on our side. Try again in a moment." });
    }
  });

  // ── POST /api/auth/logout ──────────────────────────────────────────────────
  app.post("/api/auth/logout", (req: Request, res: Response) => {
    const cookieOptions = getSessionCookieOptions(req);
    // No maxAge, Express expires the cleared cookie itself; passing it is deprecated.
    res.clearCookie(COOKIE_NAME, cookieOptions);
    return res.json({ success: true });
  });

  // ── GET /api/auth/me ───────────────────────────────────────────────────────
  app.get("/api/auth/me", async (req: Request, res: Response) => {
    try {
      const token = req.cookies?.[COOKIE_NAME];
      if (!token) return res.json(null);

      const payload = await verifyToken(token);
      if (!payload) return res.json(null);

      const user = await getUserById(payload.userId);
      if (!user) return res.json(null);

      return res.json({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isSuperAdmin: user.isSuperAdmin ?? false,
        ...(await planOf(user)),
      });
    } catch (err) {
      console.error("[Auth] Me error:", err);
      return res.json(null);
    }
  });
}
