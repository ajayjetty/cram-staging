/**
 * A DRAFT IS HIS ALONE UNTIL HE PUBLISHES IT (tracker 21-25 W4; the desk's 1ck: documents private until sent): a draft page or his
 * website's draft opens only for a signed-in login of its business (his own account or his crew's), read from the session cookie,
 * never from a token in the address that anyone holding the link could open. One check for every draft route.
 */
import type { Request } from "express";
import { verifyToken } from "./_core/auth";
import { COOKIE_NAME } from "../shared/const";
import { getBusinessByUserId } from "./db";

/** The business of the signed-in login on this request, or null signed out. A failed read throws (the route says something went wrong). */
export async function signedInBusinessOf(req: Request): Promise<number | null> {
  const token = (req as { cookies?: Record<string, string> }).cookies?.[COOKIE_NAME];
  const user = token ? await verifyToken(token) : null;
  if (!user) return null;
  const biz = await getBusinessByUserId(user.userId);
  return biz?.id ?? null;
}
