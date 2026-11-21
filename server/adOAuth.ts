/**
 * Paid Ads, OAuth connect flow for the owner's OWN Meta / Google ad account.
 *
 *   GET /api/ads/connect/:platform   → (auth'd) redirect the owner to the platform
 *   GET /api/ads/callback/:platform  → platform redirects back with ?code → store tokens
 *
 * The `state` is a short-lived signed JWT carrying the businessId, so a callback can't
 * be forged or replayed against another business. Tokens are ENCRYPTED before storage
 * (server/crypto.ts) and never leave the server.
 *
 * Gated by PAID_ADS_LIVE: until the founder's Meta/Google app review lands, this returns
 * a friendly "not available yet" instead of dumping the owner at a half-open door.
 */
import type { Express, Request, Response } from "express";
import { SignJWT, jwtVerify } from "jose";
import { COOKIE_NAME } from "../shared/const";
import { ENV } from "./_core/env";
import { verifyToken } from "./_core/auth";
import { getBusinessByUserId, upsertAdConnection } from "./db";
import { encryptSecret } from "./crypto";
import { getAdapter, type AdPlatform } from "./adPlatforms";
import { DEV_SECRET, linkSecret } from "./_core/settings";

// The state of an ad sign-in in flight is one of the links we sign (Improvement 42: one secret per job).
const KEY = new TextEncoder().encode(linkSecret(process.env.JWT_SECRET ?? DEV_SECRET));
const isPlatform = (p: string): p is AdPlatform => p === "meta" || p === "google";

const signState = (businessId: number, platform: string) =>
  new SignJWT({ businessId, platform, kind: "ads_oauth" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m") // a connect flow that takes >10 min is a replay
    .sign(KEY);

async function readState(state: string) {
  try {
    const { payload } = await jwtVerify(state, KEY);
    if (payload.kind !== "ads_oauth") return null;
    return payload as unknown as { businessId: number; platform: string };
  } catch { return null; } // parse-only: a state that does not verify is not one of ours
}

const page = (title: string, body: string) => `<!doctype html><meta charset="utf-8">
<title>${title}</title>
<body style="font-family:system-ui;background:#0b0b0f;color:#e7e7ea;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center;max-width:28rem;padding:2rem">
  <h1 style="font-size:1.1rem;margin:0 0 .5rem">${title}</h1>
  <p style="color:#9a9aa5;font-size:.9rem;line-height:1.5">${body}</p>
  <a href="/paid-ads" style="display:inline-block;margin-top:1.25rem;background:#3b82f6;color:#fff;text-decoration:none;padding:.55rem 1rem;border-radius:.5rem;font-size:.9rem">Back to Paid Ads</a>
</div></body>`;

export function registerAdOAuthRoutes(app: Express) {
  // ── Start: send the owner to Meta/Google to authorize their ad account ──────
  app.get("/api/ads/connect/:platform", async (req: Request, res: Response) => {
    const platform = String(req.params.platform);
    if (!isPlatform(platform)) return res.status(400).send(page("Unknown platform", "That ad platform isn't supported."));

    const adapter = getAdapter(platform);
    if (!ENV.paidAdsLive || !adapter.isConfigured()) {
      return res.status(503).send(page(
        "Ad connections aren't live yet",
        "We're completing Meta/Google's one-time app review. Until then, approve a plan and paste the launch checklist into your Ads Manager. It takes a minute.",
      ));
    }

    // Who's connecting? (cookie auth, this is a top-level GET from our own UI)
    const token = req.cookies?.[COOKIE_NAME];
    const user = token ? await verifyToken(token) : null;
    if (!user) return res.status(401).send(page("Please sign in", "Sign in and try connecting again."));
    const biz = await getBusinessByUserId(user.userId);
    if (!biz) return res.status(400).send(page("Finish onboarding first", "Set up your business, then connect an ad account."));

    const state = await signState(biz.id, platform);
    return res.redirect(adapter.connectUrl(state));
  });

  // ── Callback: exchange the code, store an ENCRYPTED connection ──────────────
  app.get("/api/ads/callback/:platform", async (req: Request, res: Response) => {
    const platform = String(req.params.platform);
    if (!isPlatform(platform)) return res.status(400).send(page("Unknown platform", "That ad platform isn't supported."));

    const err = req.query.error_description || req.query.error;
    if (err) return res.status(400).send(page("Connection cancelled", String(err)));

    const code = String(req.query.code ?? "");
    const st = await readState(String(req.query.state ?? ""));
    if (!code || !st || st.platform !== platform) {
      return res.status(400).send(page("That link expired", "Start the connection again from the Paid Ads page."));
    }

    try {
      const adapter = getAdapter(platform);
      const { accessToken, refreshToken, expiresAt, scopes, accounts } = await adapter.exchangeCode(code);
      const first = accounts[0]; // owner can switch accounts later in the UI

      await upsertAdConnection({
        businessId: st.businessId,
        platform,
        externalAccountId: first?.id ?? null,
        accountName: first?.name ?? null,
        accessToken: encryptSecret(accessToken),   // never stored in plaintext
        refreshToken: encryptSecret(refreshToken),
        tokenExpiresAt: expiresAt ?? null,
        scopes: scopes ?? null,
        status: "active",
      } as any);

      return res.send(page(
        `${platform === "meta" ? "Meta" : "Google"} Ads connected`,
        first ? `Linked to <strong>${first.name}</strong>. You can now launch approved campaigns straight into it.`
              : "Connected. Pick which ad account to use on the Paid Ads page.",
      ));
    } catch (e: any) {
      console.error(`[ads.oauth:${platform}]`, e?.message);
      return res.status(500).send(page("Couldn't finish connecting", "Something went wrong on the platform's side. Try again."));
    }
  });
}
