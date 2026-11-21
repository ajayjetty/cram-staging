/**
 * CRAM INSIDE CHATGPT, CLAUDE AND GEMINI (New feature 87; the owner's priority 3 among
 * integrations, 10-03). Built on the official MCP TypeScript library (@modelcontextprotocol/sdk,
 * pinned 1.30.1): its OAuth authorization-server router (metadata, client registration, authorize,
 * token, revocation, with PKCE checked by the library), its bearer-token check, and its
 * Streamable HTTP server transport. Ours is only what the library asks a server to supply:
 *
 *   the stores     registered apps (mcpClients), the one-use codes (in memory, five minutes), and
 *                  one grant per app he allows (mcpGrants); every token names its grant, and an
 *                  ended grant stops that app at once
 *   the consent    the library's authorize hands the request to our page (/mcp/consent): Cram's
 *                  own sign-in, then "Let <app> read your Cram account?" Allow or Don't allow
 *   the tools      READ ONLY: a short list, and only those the trade or the shared layer marks as
 *                  reads, run through the same door as a step the owner approved (runSavedStep)
 *
 * Nothing here changes a record of the business, drafts, or sends. Research and sources:
 * ~/Downloads/RESEARCH-integrations-84-to-88.md.
 */
import { randomBytes, randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { InvalidClientMetadataError, InvalidGrantError, InvalidTargetError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { OAuthServerProvider, AuthorizationParams } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { OAuthClientInformationFull, OAuthTokens, OAuthTokenRevocationRequest } from "@modelcontextprotocol/sdk/shared/auth.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { mcpClients, mcpGrants } from "../drizzle/schema";
import { COOKIE_NAME } from "../shared/const";
import { ENV } from "./_core/env";
import { verifyToken } from "./_core/auth";
import { getBusinessById, getBusinessByUserId, getDb } from "./db";
import { namePossessive } from "../shared/possessive";
import { backgroundWriteFailed } from "./notRead";

const KEY = () => new TextEncoder().encode(`mcp:${ENV.jwtSecret}`);
export const ACCESS_SECONDS = 3600;
const REFRESH_SECONDS = 30 * 86_400;
const CODE_MS = 5 * 60_000;
const SCOPE = "read";

/**
 * THE TOOLS AN OUTSIDE ASSISTANT MAY RUN: reads only. A name here runs only when this business has
 * the tool AND its trade or the shared layer marks it as a read, so a list that drifts can never
 * offer a write. A capability that writes nothing is open by its own declaration (`reads`), never by a name listed here.
 */
export const OUTSIDE_TOOLS = [
  // The one read of his records (records/queryTool.ts): lists, counts and named views (a deal's status, his documents, a
  // property's file). It reads only: no view writes.
  "query_records",
];

/** Where the resource and the sign-in live: the app's public address. */
// parse-only: trailing slash on a URL
export const issuer = () => new URL(ENV.appUrl.replace(/\/+$/, ""));
// parse-only: trailing slash on a URL
export const resourceUrl = () => new URL(`${ENV.appUrl.replace(/\/+$/, "")}/mcp`);

const sign = (claims: Record<string, unknown>, seconds: number) =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${seconds}s`).sign(KEY());
async function verify<T>(token: string, typ: string): Promise<(T & { exp?: number }) | null> {
  try {
    const { payload } = await jwtVerify(token, KEY());
    return payload.typ === typ ? (payload as unknown as T & { exp?: number }) : null;
  } catch {
    return null;
  }
}

/** A return address an app may register: https, or a loopback address for a desktop app. Pure. */
export function redirectAllowed(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]");
  } catch {
    return false;
  }
}

// ── The stores the library reads ───────────────────────────────────────────────────

export const clientsStore: OAuthRegisteredClientsStore = {
  async getClient(clientId: string) {
    const db = await getDb();
    if (!db) return undefined;
    const [row] = await db.select({ info: mcpClients.info }).from(mcpClients).where(eq(mcpClients.clientId, clientId)).limit(1);
    return (row?.info as OAuthClientInformationFull | undefined) ?? undefined;
  },
  async registerClient(client) {
    const full = client as OAuthClientInformationFull;
    if (!full.redirect_uris?.length || full.redirect_uris.length > 10 || !full.redirect_uris.every((u) => redirectAllowed(String(u)))) {
      throw new InvalidClientMetadataError("Each return address must be https, or a loopback address for a desktop app.");
    }
    const info = { ...full, client_name: String(full.client_name ?? "").slice(0, 120) || "An assistant" };
    const db = await getDb();
    if (!db) throw new InvalidClientMetadataError("Not available just now.");
    await db.insert(mcpClients).values({ clientId: info.client_id, info } as never);
    return info;
  },
};

/** One-use codes: who allowed it, for which app and return address, with which challenge. Five minutes. */
type Code = { grantId: number; clientId: string; challenge: string; redirectUri: string; resource?: string; until: number };
const codes = new Map<string, Code>();
function sweep(now = Date.now()) { for (const [k, c] of Array.from(codes)) if (c.until < now) codes.delete(k); }

async function activeGrant(id: number): Promise<{ id: number; businessId: number; userId: number } | null> {
  const db = await getDb();
  if (!db) return null;
  const [g] = await db.select({ id: mcpGrants.id, businessId: mcpGrants.businessId, userId: mcpGrants.userId }).from(mcpGrants)
    .where(and(eq(mcpGrants.id, id), isNull(mcpGrants.revokedAt))).limit(1);
  return g ?? null;
}

async function tokensFor(grantId: number, clientId: string): Promise<OAuthTokens> {
  const aud = resourceUrl().href;
  return {
    access_token: await sign({ typ: "mcp_access", g: grantId, c: clientId, aud, jti: randomUUID() }, ACCESS_SECONDS),
    token_type: "Bearer",
    expires_in: ACCESS_SECONDS,
    refresh_token: await sign({ typ: "mcp_refresh", g: grantId, c: clientId, aud, jti: randomUUID() }, REFRESH_SECONDS),
    scope: SCOPE,
  };
}

/** The provider the library's router calls: our consent page, our codes, our grants. */
export const provider: OAuthServerProvider = {
  get clientsStore() { return clientsStore; },

  /** The library has checked the app and its return address; the request goes to our own page. */
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    const request = await sign({
      typ: "mcp_request", c: client.client_id, n: client.client_name ?? "An assistant", ru: params.redirectUri,
      cc: params.codeChallenge, st: params.state ?? "", rs: params.resource?.href ?? "",
    }, 600);
    res.redirect(`/mcp/consent?r=${encodeURIComponent(request)}`);
  },

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string) {
    sweep();
    const c = codes.get(code);
    if (!c || c.clientId !== client.client_id) throw new InvalidGrantError("The code is not good: it was used, it expired, or it was given to another app.");
    return c.challenge;
  },

  async exchangeAuthorizationCode(client: OAuthClientInformationFull, code: string, _verifier?: string, redirectUri?: string, resource?: URL) {
    sweep();
    const c = codes.get(code);
    codes.delete(code); // one use, whatever happens next
    if (!c || c.clientId !== client.client_id) throw new InvalidGrantError("The code is not good: it was used, it expired, or it was given to another app.");
    if (redirectUri !== undefined && redirectUri !== c.redirectUri) throw new InvalidGrantError("The return address is not the one the code was given for.");
    if (resource && resource.href !== resourceUrl().href) throw new InvalidTargetError("The code is not for this resource.");
    if (!(await activeGrant(c.grantId))) throw new InvalidGrantError("The access was ended.");
    return tokensFor(c.grantId, client.client_id);
  },

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string, _scopes?: string[], resource?: URL) {
    const r = await verify<{ g: number; c: string; aud: string }>(refreshToken, "mcp_refresh");
    if (!r || r.c !== client.client_id || r.aud !== resourceUrl().href) throw new InvalidGrantError("The refresh is not good.");
    if (resource && resource.href !== resourceUrl().href) throw new InvalidTargetError("Not for this resource.");
    if (!(await activeGrant(r.g))) throw new InvalidGrantError("The access was ended.");
    return tokensFor(r.g, client.client_id);
  },

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const a = await verify<{ g: number; c: string; aud: string }>(token, "mcp_access");
    if (!a || a.aud !== resourceUrl().href) throw new InvalidTokenError("The access token is not good.");
    const grant = await activeGrant(a.g);
    if (!grant) throw new InvalidTokenError("The access was ended.");
    return { token, clientId: a.c, scopes: [SCOPE], expiresAt: a.exp, resource: resourceUrl(), extra: { grantId: grant.id, businessId: grant.businessId, userId: grant.userId } };
  },

  /** A token sent back by its own app ends the grant it carries. */
  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest) {
    const t = (await verify<{ g: number; c: string }>(request.token, "mcp_refresh")) ?? (await verify<{ g: number; c: string }>(request.token, "mcp_access"));
    if (!t || t.c !== client.client_id) return;
    const db = await getDb();
    await db?.update(mcpGrants).set({ revokedAt: new Date() } as never).where(and(eq(mcpGrants.id, t.g), isNull(mcpGrants.revokedAt)));
  },
};

// ── The consent page ───────────────────────────────────────────────────────────────

// parse-only: HTML escaping
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function consentPage(o: { app: string; business: string; request: string; consent: string }): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Allow ${esc(o.app)}?</title>
<style>body{font-family:system-ui,sans-serif;max-width:460px;margin:12vh auto;padding:0 20px;color:#111}h1{font-size:20px}p{color:#444;line-height:1.5}button{font:inherit;padding:10px 18px;border-radius:8px;border:1px solid #ccc;background:#fff;margin-right:8px;cursor:pointer}.go{background:#111;color:#fff;border-color:#111}</style></head>
<body><h1>Let ${esc(o.app)} read your Cram account?</h1>
<p>${esc(o.app)} will be able to read ${namePossessive(esc(o.business))} deals, clients, properties, documents and what needs you, and answer your questions there with Cram's own tools.</p>
<p>It cannot change anything, draft anything or send anything. You can end it any time in Settings, Connections.</p>
<form method="post" action="/mcp/consent"><input type="hidden" name="r" value="${esc(o.request)}"><input type="hidden" name="consent" value="${esc(o.consent)}"><button class="go" name="decision" value="allow">Allow</button><button name="decision" value="deny">Don't allow</button></form></body></html>`;
}

const back = (redirect: string, params: Record<string, string>) => {
  const u = new URL(redirect);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return u.toString();
};

type Asked = { c: string; n: string; ru: string; cc: string; st: string; rs: string };

/** GET: signed in, he is asked. Not signed in, he signs in first and comes back here. */
export async function consentGet(req: Request, res: Response) {
  const asked = await verify<Asked>(String(req.query.r ?? ""), "mcp_request");
  if (!asked) return res.status(400).send("This sign-in request expired or could not be checked. Start again from the assistant.");
  const session = req.cookies?.[COOKIE_NAME] ? await verifyToken(req.cookies[COOKIE_NAME]) : null;
  if (!session) return res.redirect(`/signin?return=${encodeURIComponent(req.originalUrl)}`);
  const biz = await getBusinessByUserId(session.userId);
  if (!biz) return res.status(403).send("This sign-in has no business on Cram yet.");
  // Bound to this person and this request: a page posted by anyone else, or for another request, is refused.
  const consent = await sign({ typ: "mcp_consent", u: session.userId, r: String(req.query.r).slice(-24) }, 600);
  return res.type("html").send(consentPage({ app: asked.n, business: biz.name, request: String(req.query.r), consent }));
}

/** POST: his answer. Allow writes one grant and returns a one-use code to the app. */
export async function consentPost(req: Request, res: Response) {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const asked = await verify<Asked>(String(b.r ?? ""), "mcp_request");
  const session = req.cookies?.[COOKIE_NAME] ? await verifyToken(req.cookies[COOKIE_NAME]) : null;
  const consent = await verify<{ u: number; r: string }>(String(b.consent ?? ""), "mcp_consent");
  if (!asked || !session || !consent || consent.u !== session.userId || consent.r !== String(b.r).slice(-24)) {
    return res.status(403).send("This page expired. Start again from the assistant.");
  }
  if (b.decision !== "allow") return res.redirect(back(asked.ru, { error: "access_denied", state: asked.st }));
  const biz = await getBusinessByUserId(session.userId);
  const db = await getDb();
  if (!biz || !db) return res.status(503).send("Not available just now. Try again in a moment.");
  let grantId: number;
  try {
    const [g] = await db.insert(mcpGrants).values({ businessId: biz.id, userId: session.userId, clientName: asked.n.slice(0, 120) } as never).returning({ id: mcpGrants.id });
    grantId = g.id;
  } catch {
    return res.status(503).send("Connecting another assistant is not set up on Cram yet.");
  }
  sweep();
  const code = randomBytes(32).toString("base64url");
  codes.set(code, { grantId, clientId: asked.c, challenge: asked.cc, redirectUri: asked.ru, ...(asked.rs ? { resource: asked.rs } : {}), until: Date.now() + CODE_MS });
  // parse-only: trailing slash on a URL
  return res.redirect(back(asked.ru, { code, state: asked.st, iss: issuer().href.replace(/\/$/, "") }));
}

// ── The tools ──────────────────────────────────────────────────────────────────────

/** The tools this business may run from outside: the list, as reads the trade or the shared layer marks. */
export async function outsideTools(businessId: number): Promise<Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>> {
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  const { toolSpecsFor } = await import("./chatRouter");
  const mod = moduleById(await moduleForBusiness(businessId) as never);
  const { QUERY_RECORDS } = await import("./records/queryTool");
  // A capability of this business that writes nothing (its `reads`) is open from outside too, by its declaration.
  // One declared insideOnly (the outside list never had it) stays inside.
  const { capabilityReadsOutside } = await import("./capabilities/registry");
  const capReads = capabilityReadsOutside(mod as never);
  const reads = new Set<string>([...Array.from(capReads), QUERY_RECORDS]);
  return toolSpecsFor(mod as never)
    // parse-only: checks a tool name against our own list
    .filter((s) => (OUTSIDE_TOOLS.includes(s.function.name) || capReads.has(s.function.name)) && reads.has(s.function.name))
    .map((s) => ({ name: s.function.name, description: String(s.function.description ?? ""), inputSchema: (s.function.parameters as Record<string, unknown>) ?? { type: "object", properties: {} } }));
}

/** One call, as the person who allowed it: refused unless it is one of the reads open from outside. */
export async function callOutsideTool(grant: { businessId: number; userId: number }, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const allowed = await outsideTools(grant.businessId);
  if (!allowed.some((t) => t.name === name)) return { text: `${name} is not open from outside Cram: only reading tools are.`, isError: true };
  const biz = await getBusinessByUserId(grant.userId);
  if (!biz || biz.id !== grant.businessId) return { text: "This account is not reachable now.", isError: true };
  const said = Object.values(args).map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" ");
  const { runSavedStep } = await import("./routers");
  const { withLogin } = await import("./_core/loginScope");
  const owner = (await getBusinessById(grant.businessId)) as { userId?: number; timezone?: string | null } | null;
  // As a signed-in request runs: behind this business's wall, as the person who allowed it.
  const { withBusinessScope } = await import("./tenant");
  // HIS RECORDS, READ BY THE ONE READ (query_records): its rows or a named view, behind his wall, as the person who allowed it.
  const { QUERY_RECORDS, runQueryRecords } = await import("./records/queryTool");
  if (name === QUERY_RECORDS) {
    const { recordsFor } = await import("./verticalModule");
    const { safeZone } = await import("./timezone");
    const found = await withBusinessScope(grant.businessId, () => withLogin({ userId: grant.userId, holder: owner?.userId === grant.userId }, async () =>
      runQueryRecords(grant.businessId, args as never, await recordsFor(grant.businessId), safeZone(owner?.timezone))));
    return { text: found.text || "Nothing came back.", isError: false }; // rule4-ok: a tool result's reply text, not a record value
  }
  const out = await withBusinessScope(grant.businessId, () =>
    withLogin({ userId: grant.userId, holder: owner?.userId === grant.userId }, () => runSavedStep(biz as never, { tool: name, args, said } as never)));
  return { text: out.text || "Nothing came back.", isError: !!out.refused }; // rule4-ok: a tool result's reply text, not a record value
}

function serverFor(grant: { businessId: number; userId: number }): Server {
  const server = new Server({ name: "Cram", version: "1.0.0" }, {
    capabilities: { tools: { listChanged: false } },
    instructions: "Cram is this business's own book: deals, clients, properties, documents, tenants and what needs the owner. These tools read it. Nothing here changes, drafts or sends anything.",
  });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: (await outsideTools(grant.businessId)).map((t) => ({ ...t, inputSchema: { ...t.inputSchema, type: "object" as const }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (r) => {
    const out = await callOutsideTool(grant, r.params.name, (r.params.arguments ?? {}) as Record<string, unknown>);
    return { content: [{ type: "text" as const, text: out.text }], ...(out.isError ? { isError: true } : {}) };
  });
  return server;
}

// ── Settings: who is let in, and ending one ────────────────────────────────────────

export async function grantsOf(businessId: number): Promise<Array<{ id: number; app: string; since: Date; lastUsed: Date | null }>> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(mcpGrants).where(and(eq(mcpGrants.businessId, businessId), isNull(mcpGrants.revokedAt))).orderBy(desc(mcpGrants.id));
  return rows.map((r) => ({ id: r.id, app: r.clientName || "An assistant" /* rule4-ok: an assistant app's own name as it connected, not a client record's name */, since: r.createdAt, lastUsed: r.lastUsedAt ?? null }));
}

export async function endGrant(businessId: number, id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const rows = await db.update(mcpGrants).set({ revokedAt: new Date() } as never)
    .where(and(eq(mcpGrants.id, id), eq(mcpGrants.businessId, businessId), isNull(mcpGrants.revokedAt))).returning({ id: mcpGrants.id });
  return rows.length === 1;
}

// ── The routes ─────────────────────────────────────────────────────────────────────

/** Behind Railway's proxy every request comes from the proxy: the limit is kept per caller, by the first forwarded address. */
const byCaller = { validate: false, keyGenerator: (req: Request) => String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim() || "unknown" };
const ALLOWED_ORIGINS = [/^https:\/\/claude\.ai$/, /^https:\/\/([a-z0-9-]+\.)?chatgpt\.com$/, /^https:\/\/chat\.openai\.com$/, /^https:\/\/gemini\.google\.com$/];

export function registerMcpRoutes(app: Express) {
  // The sign-in standard asks for an https address (this machine is allowed, for testing). A
  // development server on a network address has neither: the connector is off there, said once.
  const at = issuer();
  if (at.protocol !== "https:" && at.hostname !== "localhost" && at.hostname !== "127.0.0.1") {
    console.log(`[mcp] connector off: ${at.origin} is not https`);
    return;
  }
  app.use(mcpAuthRouter({
    provider,
    issuerUrl: issuer(),
    resourceServerUrl: resourceUrl(),
    scopesSupported: [SCOPE],
    resourceName: "Cram",
    authorizationOptions: { rateLimit: byCaller as never },
    clientRegistrationOptions: { rateLimit: byCaller as never, clientSecretExpirySeconds: 0 },
    tokenOptions: { rateLimit: byCaller as never },
    revocationOptions: { rateLimit: byCaller as never },
  }));
  app.get("/mcp/consent", (req, res) => { void consentGet(req, res).catch((e) => { console.error("[mcp] consent page failed:", (e as Error)?.message); res.status(500).send("Something went wrong."); }); });
  app.post("/mcp/consent", (req, res) => { void consentPost(req, res).catch((e) => { console.error("[mcp] consent answer failed:", (e as Error)?.message); res.status(500).send("Something went wrong."); }); });

  const bearer = requireBearerAuth({ verifier: provider, requiredScopes: [SCOPE], resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resourceUrl()) });
  app.all("/mcp", (req, res, next) => {
    const origin = req.headers.origin;
    // parse-only: CORS origin URL patterns
    if (origin && !ALLOWED_ORIGINS.some((r) => r.test(origin)) && origin !== issuer().origin) return res.status(403).json({ error: "origin not allowed" });
    return next();
  }, bearer as never, async (req: Request, res: Response) => {
    const extra = ((req as { auth?: { extra?: Record<string, unknown> } }).auth?.extra ?? {}) as { grantId?: number; businessId?: number; userId?: number };
    if (!extra.businessId || !extra.userId) return res.status(401).json({ error: "invalid_token" });
    void (async () => { const db = await getDb(); await db?.update(mcpGrants).set({ lastUsedAt: new Date() } as never).where(eq(mcpGrants.id, extra.grantId!)); })().catch((e) => backgroundWriteFailed("outside assistant last used time", e));
    const server = serverFor({ businessId: extra.businessId, userId: extra.userId });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void transport.close(); void server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req as never, res as never, req.body);
    } catch {
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "It could not be done just now." }, id: null });
    }
  });
}
