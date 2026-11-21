import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { COOKIE_NAME } from "../../shared/const";
import { verifyToken } from "./auth";
import { getUserById } from "../db";

// The authenticated user as exposed to tRPC resolvers. We deliberately omit
// `passwordHash` so the credential can never leak out of a procedure, e.g.
// `auth.me` returns `ctx.user` verbatim to the browser.
export type SessionUser = Omit<User, "passwordHash">;

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: SessionUser | null;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: SessionUser | null = null;

  try {
    // The web app authenticates via the session cookie; the MOBILE app sends the
    // same JWT as "Authorization: Bearer <token>" (React Native has no cookie jar
    // worth trusting). Cookie wins when both are present.
    const bearer = opts.req.headers.authorization?.startsWith("Bearer ")
      ? opts.req.headers.authorization.slice(7)
      : undefined;
    const token = opts.req.cookies?.[COOKIE_NAME] ?? bearer;
    if (token) {
      const payload = await verifyToken(token);
      if (payload) {
        const dbUser = await getUserById(payload.userId);
        if (dbUser) {
          // Never surface the password hash to resolvers or the client.
          const { passwordHash: _passwordHash, ...safeUser } = dbUser;
          user = safeUser;
        }
      }
    }
  } catch {
    user = null;
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
  };
}
