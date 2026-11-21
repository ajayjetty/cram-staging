/**
 * PLAIN WEB ROUTES THAT START WITH NO ACCOUNT, ON PURPOSE.
 *
 * A signed-in request through tRPC is put in its account's scope before any handler runs
 * (server/_core/trpc.ts). The routes below are not: a webhook, a public page opened by a link,
 * sign-in. Each first has to find out whose it is, and that lookup crosses accounts. They are
 * declared here, as a group, so that they are told apart from a forgotten scope (TENANT_UNSCOPED
 * in server/tenant.ts). A route under /api that is NOT on this list starts with no declaration:
 * a query it runs without entering an account's scope reads no rows.
 *
 * This list may only shrink. The better shape for each entry is to find its account with one
 * declared lookup and then enter that account's scope (withBusinessScopeIf); the webhooks of
 * the inbox already do. quality/cross-account-entry-points.json holds the reviewed count.
 */
import { outsideScope } from "../tenant";

/** Under /api: each prefix, and why it starts with no account. */
export const API_ENTRY_POINTS: ReadonlyArray<readonly [prefix: string, why: string]> = [
  ["/api/auth", "sign-in, sign-up and our staff's account pages: the login is looked up before any account is known"],
  ["/api/join", "a person joins an account by a link: the link is looked up across accounts"],
  ["/api/health", "asks the database only whether it answers"],
  ["/api/hooks", "a deploy notice, checked by its key"],
  ["/api/modules", "reads settings, no account"],
  ["/api/stripe", "the payment provider's notice names a customer, who is then looked up"],
  ["/api/resend", "the mail provider's delivery notice names a message, which is then looked up"],
  ["/api/twilio", "a call or text names a number, whose account is then looked up"],
  ["/api/email", "inbound mail names an address, whose account is then looked up"],
  ["/api/sam", "the website chat names its account in the address"],
  ["/api/social", "a social network's notice names a page, whose account is then looked up"],
  ["/api/ads", "an ad network sends the owner back with a signed state"],
  ["/api/connectors", "an outside service sends the owner back with a signed state"],
  ["/api/site", "a public site's own address names its account"],
  ["/api/place-photo", "a picture by its place id, no account"],
  ["/api/social-image", "a public picture by its id"],
  ["/api/chat/stream", "a running answer by its run id: the reader checks the login itself"],
  ["/api/business-file", "a file by its id: the handler checks the login itself"],
  ["/api/review-file", "a file by its id: the handler checks the login itself"],
  ["/api/upload-workbook", "a file by its id: the handler checks the login itself"],
];

/** True when a plain web route at this path is a declared cross-account entry point. */
export function declaredEntryPoint(path: string): boolean {
  const p = (path || "").toLowerCase();
  // tRPC scopes its own requests, one procedure at a time.
  if (p === "/api/trpc" || p.startsWith("/api/trpc/")) return false;
  // Everything outside /api is a page: the app's own files, or a public page opened by its link
  // (a shared document, an owner's page, a published site), which finds its account by that link.
  if (!p.startsWith("/api/")) return true;
  return API_ENTRY_POINTS.some(([prefix]) => p === prefix || p.startsWith(`${prefix}/`));
}

/** Mounted before every route: a declared entry point runs outside any scope, and says so. */
export function entryPointGate(req: { path: string }, _res: unknown, next: () => void): void {
  if (declaredEntryPoint(req.path)) { void outsideScope(async () => { next(); }); return; }
  next();
}
