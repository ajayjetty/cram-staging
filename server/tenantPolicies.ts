/**
 * THE WALL'S RULES FOR THE TABLES THAT HAD NONE (Improvement 36).
 *
 * Migration 0003 put a policy on the 61 tables that had a business column then, and 0014 on the
 * two listing tables. Twenty tables had none: thirteen that gained a business column later and
 * seven that have none at all. This file says what each of the twenty gets, and writes the SQL;
 * `drizzle/migrations/0016_tenant_wall.sql` is that SQL, and a test fails if the two drift or
 * if a table in the schema has no rule in any migration.
 *
 * Five kinds of rule, each a comparison against `current_business_id()`, which reads the
 * business the transaction was scoped to (server/tenant.ts) and is NULL when there is none, so
 * an unscoped connection on the restricted role sees nothing:
 *
 *   own        rows whose "businessId" is the current business. The usual case.
 *   ownOrNone  as `own` to read; a row with no business may also be WRITTEN (a model call made
 *              for nobody in particular is still counted), never read.
 *   twoSided   rows that belong to two businesses (a partnership): either side.
 *   via        a child table with no business column of its own: its parent's rule.
 *   shared     the same for every account, with nothing of any account's in it (a cache of
 *              public places).
 *   readOnly   the same for every account to READ, and only ours to write (our published
 *              feature list).
 *   platform   ours alone (the website's visitor chat): a scoped connection reads and writes nothing.
 *
 * Pure. No database, no model.
 */

export type Rule =
  | { table: string; kind: "own" }
  | { table: string; kind: "ownOrNone" }
  | { table: string; kind: "twoSided"; other: string }
  | { table: string; kind: "via"; using: string; check?: string }
  | { table: string; kind: "shared" }
  | { table: string; kind: "readOnly" }
  | { table: string; kind: "platform" };

const CUR = "current_business_id()";

/** The role a scoped transaction becomes. It cannot bypass row level security; 0003 made it. */
export const TENANT_ROLE = "cram_app";

/**
 * SEVERAL PEOPLE ON ONE ACCOUNT (New feature 83, migration 0018). Two new tables, each the
 * account's own, and the rule on logins widened: an account sees its holder's login AND the
 * logins of the people added to it, and may change a person's login only while it stays an
 * ordinary one (never staff, never superadmin). A test fails if 0018 and this list differ.
 */
const ON_THIS_ACCOUNT = `EXISTS (SELECT 1 FROM "accountMembers" m WHERE m."userId" = "users"."id" AND m."businessId" = ${CUR} AND m."removedAt" IS NULL)`;

export const PEOPLE_RULES: Rule[] = [
  { table: "accountMembers", kind: "own" },
  { table: "accountInvites", kind: "own" },
  { table: "users", kind: "via",
    using: `"id" = tenant_owner() OR ${ON_THIS_ACCOUNT}`,
    check: `("id" = tenant_owner() AND ("role"::text || ':' || coalesce("isSuperAdmin", false)::text) = tenant_login_marks()) OR (${ON_THIS_ACCOUNT} AND "role"::text = 'user' AND coalesce("isSuperAdmin", false) = false)` },
];


/**
 * THE 39 TABLES THAT HAD NO RULE (MASTER 11-03 item 2.9, case T; migration 0225). scripts/tenant-check.ts found them on the two-account
 * gate run; each gets the rule its readers call for (plan-1103/impact-2.9/readers-39.md). scripts/check-wall-1103.ts fails if 0225 and
 * this list differ, or if a reader that crosses accounts on purpose moves into a scope.
 *   own        read and written through the entity store or a direct query, each filtered on the caller's account.
 *   ownOrNone  chatRounds: its one writer (roundTrace.ts flushRounds) runs outside any scope, and a row may carry no business.
 *   shared     parser_cache: the upload job's cached programs, by fingerprint; no account's data.
 *   platform   storageQuarantine: touched only by the hand-run quarantine script, as the app's own login.
 */
export const WALL_39_RULES: Rule[] = [
  ...[
    "carryItems", "carryRecords", "clientTalkEntries", "clientTalkRecords", "clientTalkTerms", "closingRecords", "closingStepFiles",
    "closingSteps", "entityAttributeDefs", "entityAttributeValues", "exchangeItems", "exchangeRecords", "followUpRecords", "intakeItems",
    "intakeRecords", "leadNotes", "leadRecords", "leadSteps", "leadTerms", "leasingProspectNotes", "leasingProspects", "leasingRecords",
    "leasingShowings", "listingChecks", "moveInDeductions", "moveInItems", "moveInRecords", "ourCommissionRecords", "ownerFiles",
    "repeatJobRecords", "searchRankings", "signatureBlocks", "signatureRecords", "signatureWords", "teamMembers", "workHandoffs",
  ].map((table) => ({ table, kind: "own" as const })),
  { table: "chatRounds", kind: "ownOrNone" },
  { table: "parser_cache", kind: "shared" },
  { table: "storageQuarantine", kind: "platform" },
];
