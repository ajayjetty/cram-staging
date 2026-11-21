/**
 * Social connector registry + generic OAuth2 (authorization-code) helpers.
 *
 * The whole point: build the architecture once, provider-agnostically, so onboarding
 * a real client later is just (a) dropping that platform's app credentials into env
 * and (b) the owner clicking "Connect" → OAuth → a row in `socialConnections`.
 *
 * Reality (see research): actually auto-publishing on each platform is gated behind
 * that platform's app review / access approval (Meta 2–4 wks, Google access request,
 * LinkedIn partner program, X is paid). `liveAutoPublish` flips per platform once we
 * have credentials AND approval; until then a connected channel still works for the
 * "generate → land in Content Calendar as ready" flow.
 */

import { isAggregatorConfigured } from "./socialPublisher";

export type PlatformKey = "google" | "instagram" | "facebook" | "linkedin" | "twitter";

export type PlatformConfig = {
  key: PlatformKey;
  label: string;
  brandColor: string;
  authUrl: string;
  tokenUrl: string;
  scopes: string[];
  clientIdEnv: string;
  clientSecretEnv: string;
  /** Real auto-publishing built + approved for this platform? (false until app review passes) */
  liveAutoPublish: boolean;
  /** One-line owner-facing note about availability. */
  note: string;
};

export const PLATFORMS: Record<PlatformKey, PlatformConfig> = {
  google: {
    key: "google", label: "Google Business Profile", brandColor: "#4285F4",
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    // openid/email/profile let the connect succeed + show the real account immediately
    // (no review). business.manage is the posting scope (needs GBP API approval later).
    scopes: ["openid", "email", "profile", "https://www.googleapis.com/auth/business.manage"],
    clientIdEnv: "GOOGLE_CLIENT_ID", clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    liveAutoPublish: false,
    note: "Posts to Google Search and Maps. Connecting works now; posting by itself is waiting on Google's approval.",
  },
  instagram: {
    key: "instagram", label: "Instagram", brandColor: "#E1306C",
    authUrl: "https://www.facebook.com/v21.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v21.0/oauth/access_token",
    scopes: ["instagram_basic", "instagram_content_publish", "pages_show_list", "business_management"],
    clientIdEnv: "META_APP_ID", clientSecretEnv: "META_APP_SECRET",
    liveAutoPublish: false,
    note: "Needs an Instagram business account, and Meta's approval of ours (2 to 4 weeks).",
  },
  facebook: {
    key: "facebook", label: "Facebook Page", brandColor: "#1877F2",
    authUrl: "https://www.facebook.com/v21.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v21.0/oauth/access_token",
    scopes: ["pages_manage_posts", "pages_show_list", "pages_read_engagement"],
    clientIdEnv: "META_APP_ID", clientSecretEnv: "META_APP_SECRET",
    liveAutoPublish: false,
    note: "Posts to your Facebook Page. It waits on the same approval from Meta as Instagram.",
  },
  linkedin: {
    key: "linkedin", label: "LinkedIn", brandColor: "#0A66C2",
    authUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    scopes: ["w_organization_social", "r_organization_social"],
    clientIdEnv: "LINKEDIN_CLIENT_ID", clientSecretEnv: "LINKEDIN_CLIENT_SECRET",
    liveAutoPublish: false,
    note: "Posting to a company page is waiting on LinkedIn's approval of ours.",
  },
  twitter: {
    key: "twitter", label: "X (Twitter)", brandColor: "#000000",
    authUrl: "https://twitter.com/i/oauth2/authorize",
    tokenUrl: "https://api.twitter.com/2/oauth2/token",
    scopes: ["tweet.read", "tweet.write", "users.read", "offline.access"],
    clientIdEnv: "TWITTER_CLIENT_ID", clientSecretEnv: "TWITTER_CLIENT_SECRET",
    liveAutoPublish: false,
    note: "Posting to X costs about a cent and a half a post.",
  },
};

export function getPlatform(key: string): PlatformConfig | undefined {
  return PLATFORMS[key as PlatformKey];
}

// Platforms an aggregator (Ayrshare) can post to on the business's behalf once
// linked, lets us offer auto-posting BEFORE our own Meta/Google app review lands.
const AGGREGATOR_PLATFORMS = new Set<string>(["google", "instagram", "facebook", "twitter", "linkedin"]);

/** Can this platform be CONNECTED right now?, either our own OAuth app is set up,
 *  or an aggregator is configured that covers this platform. */
export function connectAvailable(p: PlatformConfig): boolean {
  return isPlatformConfigured(p) || (isAggregatorConfigured() && AGGREGATOR_PLATFORMS.has(p.key));
}

/** Is real AUTO-PUBLISHING available for this platform?, our own approved
 *  integration, or a configured aggregator. If false, connected posts are still
 *  drafted and published in ASSISTED mode (a human on the team posts them). */
export function autoPublishAvailable(p: PlatformConfig): boolean {
  return p.liveAutoPublish || (isAggregatorConfigured() && AGGREGATOR_PLATFORMS.has(p.key));
}

/** Our app credentials for a platform, from env (set once per platform when we register the app). */
export function getClientCreds(p: PlatformConfig): { clientId?: string; clientSecret?: string } {
  return { clientId: process.env[p.clientIdEnv] || undefined, clientSecret: process.env[p.clientSecretEnv] || undefined };
}

/** True once we've registered our app with the platform (credentials present in env). */
export function isPlatformConfigured(p: PlatformConfig): boolean {
  const { clientId, clientSecret } = getClientCreds(p);
  return !!clientId && !!clientSecret;
}

/** The OAuth redirect URI we register with each platform. CONNECTORS_BASE_URL lets
 *  us point it at prod/local independently of PUBLIC_URL (which Twilio also uses). */
export function redirectUri(platform: string): string {
  const base = (process.env.CONNECTORS_BASE_URL || process.env.PUBLIC_URL || "http://localhost:3000").replace(/\/$/, ""); // parse-only: a URL's trailing slash
  return `${base}/api/connectors/${platform}/callback`;
}

/** Build the platform's authorization URL to redirect the owner's browser to. */
export function buildAuthUrl(p: PlatformConfig, state: string): string {
  const { clientId } = getClientCreds(p);
  const params = new URLSearchParams({
    client_id: clientId ?? "",
    redirect_uri: redirectUri(p.key),
    response_type: "code",
    scope: p.scopes.join(" "),
    state,
    access_type: "offline", // Google: get a refresh token
    prompt: "consent",
  });
  return `${p.authUrl}?${params.toString()}`;
}

/** Exchange an authorization code for tokens (generic OAuth2 token endpoint). */
export async function exchangeCodeForToken(
  p: PlatformConfig, code: string,
): Promise<{ accessToken: string; refreshToken?: string; expiresIn?: number } | null> {
  const { clientId, clientSecret } = getClientCreds(p);
  if (!clientId || !clientSecret) return null;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri(p.key),
  });
  try {
    const res = await fetch(p.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: body.toString(),
    });
    if (!res.ok) {
      console.error(`[Connectors] ${p.key} token exchange failed: ${res.status} ${await res.text()}`);
      return null;
    }
    const data = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresIn: data.expires_in };
  } catch (err) {
    console.error(`[Connectors] ${p.key} token exchange error:`, err);
    return null;
  }
}

/** Fetch the connected account's id + display name so the UI can show who's linked.
 *  Implemented per-platform as each goes live; Google works today via OpenID userinfo. */
export async function fetchAccountInfo(
  p: PlatformConfig, accessToken: string,
): Promise<{ id?: string; name?: string } | null> {
  try {
    if (p.key === "google") {
      const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) return null;
      const u = (await res.json()) as { id?: string; email?: string; name?: string };
      return { id: u.id, name: u.email || u.name };
    }
    // facebook/instagram → /me, linkedin → /userinfo, twitter → /2/users/me (wired per platform later)
    return null;
  } catch {
    return null;
  }
}
