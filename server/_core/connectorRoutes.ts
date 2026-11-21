/**
 * OAuth connect/callback routes for social connectors. Generic across platforms -
 * the per-platform specifics live in server/connectors.ts. Flow:
 *   GET /api/connectors/:platform/start    → redirect owner to the platform's consent screen
 *   GET /api/connectors/:platform/callback → exchange code, store tokens, back to /social-media
 */
import type { Express, Request, Response } from "express";
import crypto from "crypto";
import { COOKIE_NAME } from "../../shared/const";
import { verifyToken } from "./auth";
import { getBusinessByUserId, upsertSocialConnection } from "../db";
import { getPlatform, isPlatformConfigured, buildAuthUrl, exchangeCodeForToken, fetchAccountInfo } from "../connectors";

const STATE_COOKIE = "connector_oauth_state";

async function businessFromCookie(req: Request) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload) return null;
  return getBusinessByUserId(payload.userId);
}

export function registerConnectorRoutes(app: Express) {
  // Kick off OAuth: redirect the owner to the platform's consent screen.
  app.get("/api/connectors/:platform/start", async (req: Request, res: Response) => {
    try {
      const p = getPlatform(req.params.platform);
      if (!p) return res.status(404).send("Unknown platform");
      const biz = await businessFromCookie(req);
      if (!biz) return res.redirect("/signin?return=%2Fsocial-media");
      if (!isPlatformConfigured(p)) {
        return res.redirect(`/social-media?connect_error=${p.key}_not_configured`);
      }
      // CSRF: random nonce echoed back via state, verified against a short-lived cookie.
      const nonce = crypto.randomBytes(16).toString("hex");
      res.cookie(STATE_COOKIE, `${p.key}:${nonce}`, { httpOnly: true, sameSite: "lax", maxAge: 10 * 60 * 1000 });
      return res.redirect(buildAuthUrl(p, nonce));
    } catch (err) {
      console.error("[Connectors] start error:", err);
      return res.redirect("/social-media?connect_error=start_failed");
    }
  });

  // OAuth callback: validate, exchange the code for tokens, persist the connection.
  app.get("/api/connectors/:platform/callback", async (req: Request, res: Response) => {
    try {
      const p = getPlatform(req.params.platform);
      if (!p) return res.status(404).send("Unknown platform");
      const biz = await businessFromCookie(req);
      if (!biz) return res.redirect("/signin?return=%2Fsocial-media");

      const { code, state, error } = req.query as { code?: string; state?: string; error?: string };
      if (error) return res.redirect(`/social-media?connect_error=${encodeURIComponent(error)}`);

      const cookieState = req.cookies?.[STATE_COOKIE] as string | undefined;
      res.clearCookie(STATE_COOKIE);
      if (!code || !state || !cookieState || cookieState !== `${p.key}:${state}`) {
        return res.redirect("/social-media?connect_error=state_mismatch");
      }

      const tokens = await exchangeCodeForToken(p, code);
      if (!tokens) return res.redirect(`/social-media?connect_error=${p.key}_token_failed`);

      const account = await fetchAccountInfo(p, tokens.accessToken);
      await upsertSocialConnection(biz.id, p.key, {
        status: "connected",
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken ?? null,
        tokenExpiresAt: tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000) : null,
        externalAccountId: account?.id ?? null,
        externalAccountName: account?.name ?? null,
        scopes: p.scopes.join(" "),
        connectedAt: new Date(),
      });
      return res.redirect(`/social-media?connected=${p.key}`);
    } catch (err) {
      console.error("[Connectors] callback error:", err);
      return res.redirect("/social-media?connect_error=callback_failed");
    }
  });
}
