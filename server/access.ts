/**
 * WHO MAY DO WHAT ON AN ACCOUNT (New feature 83).
 *
 * An account can have several people, each with a login of their own, sharing one book. Each
 * person has a role; this file is the one place that says what a role may do. A check anywhere
 * in the app asks `can(role, action)`; it never compares a login to the account holder itself.
 *
 * Adding a role (an assistant who may only draft, a manager who may also approve sends) is a
 * new entry in ROLES and in ALLOWED, and nothing else. Adding a guarded action is a new name in
 * ACTIONS, given to the roles that may do it.
 *
 * Today two roles: the owner may do everything; a member may do everything except manage the
 * people, the plan and the account itself. Who may say yes to a send is not split yet (the
 * roadmap's step 2): when it is, it is one action here.
 *
 * Pure. No database.
 */

export const ROLES = ["owner", "member"] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = [
  /** See the People list, add a person, remove one, cancel a link. */
  "people.manage",
  /** Change or pay for the plan. */
  "billing.manage",
  /** Close the account. */
  "account.close",
] as const;
export type Action = (typeof ACTIONS)[number];

const ALLOWED: Record<Role, ReadonlySet<Action>> = {
  owner: new Set(ACTIONS),
  member: new Set<Action>([]),
};

/** A stored role name the code does not know is treated as the least a person may do. */
export function roleOf(stored: string | null | undefined): Role {
  return (ROLES as readonly string[]).includes(stored ?? "") ? (stored as Role) : "member"; // parse-only: membership in a typed list, our own keys or ids
}

export function can(role: Role | string | null | undefined, action: Action): boolean {
  return ALLOWED[roleOf(role)].has(action);
}

/** What a role may do, for the screens: they show a control only when it is allowed. */
export function allowedActions(role: Role | string | null | undefined): Action[] {
  return ACTIONS.filter((a) => can(role, a));
}

/** The words a screen shows for a role. */
export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", member: "Member" };
