/**
 * Storing and reading standing permissions.
 *
 * The rules live in shared/standing.ts so they can be reasoned about without a database.
 * This is the thin layer that persists them, and the one place that refuses to write a
 * grant naming nothing. A blanket yes must be impossible to create, not merely ignored
 * when read, because a row that exists and does nothing is a bug waiting to be "fixed"
 * by someone who does not know why it was inert.
 */
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "./db";
import { standingPermissions } from "../drizzle/schema";
import { isTerminalApproval } from "../shared/approvals";
import { scopeIsNamed, type GrantScope, type StandingPermission } from "../shared/standing";

export async function listGrants(businessId: number): Promise<StandingPermission[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(standingPermissions)
    .where(eq(standingPermissions.businessId, businessId))
    .orderBy(desc(standingPermissions.grantedAt));
  return rows.map(r => ({
    id: r.id, businessId: r.businessId,
    action: r.action as StandingPermission["action"],
    scope: (r.scope ?? {}) as GrantScope,
    grantedBy: r.grantedBy, grantedAt: r.grantedAt,
    expiresAt: r.expiresAt, revokedAt: r.revokedAt,
  }));
}

export async function grantPermission(input: {
  businessId: number; userId: number; action: string; scope: GrantScope;
  expiresAt?: Date | null;
}) {
  if (!isTerminalApproval(input.action)) {
    throw new Error(`${input.action} is not something that needs permission in the first place.`);
  }
  if (!scopeIsNamed(input.scope)) {
    // The invariant. There is no "stop asking me".
    throw new Error("A standing permission has to name what it covers. A blanket yes is the same as no gate.");
  }
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.insert(standingPermissions).values({
    businessId: input.businessId,
    action: input.action,
    scope: input.scope as never,
    grantedBy: input.userId,
    expiresAt: input.expiresAt ?? null,
  } as never).returning();
  return row;
}

export async function revokeGrant(businessId: number, id: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(standingPermissions)
    .set({ revokedAt: new Date() } as never)
    .where(and(eq(standingPermissions.businessId, businessId), eq(standingPermissions.id, id)));
}

/** Plain words for a scope, so the ledger reads like a sentence and not like JSON. */
export function describeScope(action: string, scope: GrantScope): string {
  const what = action.replace(/_/g, " "); // parse-only: our own enum key shown as words
  const bits: string[] = [];
  if (scope.audience === "past_customers") bits.push("to past customers");
  if (scope.audience === "own_listings") bits.push("for your own listings");
  if (scope.audience === "named_segment") bits.push("to one saved group");
  if (scope.audience === "one_deal") bits.push("on one deal");
  if (scope.maxRecipients != null) bits.push(`up to ${scope.maxRecipients} at a time`);
  return bits.length ? `${what} ${bits.join(", ")}` : what;
}
