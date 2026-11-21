/**
 * Google Business Profile (GMB) OAuth2 integration
 * Handles the OAuth2 flow to connect a business's Google Business Profile,
 * fetches reviews, and manages token refresh.
 */
import { moduleOff } from "./_core/modules";
import { Request, Response } from "express";
import { ENV } from "./_core/env";
import { getBusinessByUserId, getDb } from "./db";
import { businesses } from "../drizzle/schema";
import { eq } from "drizzle-orm";
import { verifyToken } from "./_core/auth";
import { COOKIE_NAME } from "../shared/const";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMB_ACCOUNTS_URL = "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";

const SCOPES = [
  "https://www.googleapis.com/auth/business.manage",
].join(" ");

function getRedirectUri(req: Request): string {
  // Use the origin from the Referer or X-Forwarded-Proto headers for correct redirect
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
  return `${proto}://${host}/api/auth/google/callback`;
}

/**
 * Step 1: Redirect user to Google OAuth consent screen
 * Requires the user to be logged in (reads JWT cookie to embed userId in state)
 */
export async function startGmbOAuth(req: Request, res: Response) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const user = await verifyToken(token);
  if (!user) {
    return res.status(401).json({ error: "Invalid session" });
  }

  // No keys → no redirect to Google. Sending an empty client_id lands the owner on Google's
  // "Access blocked: Authorization Error" page with nothing to do; say it in our own UI.
  if (!ENV.googleClientId || !ENV.googleClientSecret) {
    console.warn("[gmb] connect attempted but GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set");
    return res.redirect("/settings?gmb=unconfigured");
  }

  const redirectUri = getRedirectUri(req);
  const state = Buffer.from(JSON.stringify({ userId: user.userId, redirectUri })).toString("base64url");

  const params = new URLSearchParams({
    client_id: ENV.googleClientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent", // force refresh token every time
    state,
  });

  return res.redirect(`${GOOGLE_AUTH_URL}?${params.toString()}`);
}

/**
 * Step 2: Handle OAuth callback, exchange code for tokens, store in DB
 */
export async function handleGmbCallback(req: Request, res: Response) {
  const { code, state, error } = req.query as Record<string, string>;

  if (error) {
    console.error("[GMB] OAuth error:", error);
    return res.redirect("/settings?gmb=error");
  }

  if (!code || !state) {
    return res.redirect("/settings?gmb=error");
  }

  let userId: number;
  let redirectUri: string;
  try {
    const decoded = JSON.parse(Buffer.from(state, "base64url").toString());
    userId = decoded.userId;
    redirectUri = decoded.redirectUri;
  } catch {
    return res.redirect("/settings?gmb=error");
  }

  // Validate the decoded state (#6 hardening): userId must be a real id, and the
  // embedded redirectUri must match THIS server's callback, otherwise the state
  // was tampered with or replayed from another origin.
  if (typeof userId !== "number" || !Number.isFinite(userId) || userId <= 0) {
    console.warn("[GMB] Invalid userId in OAuth state");
    return res.redirect("/settings?gmb=error");
  }
  if (redirectUri !== getRedirectUri(req)) {
    console.warn("[GMB] OAuth state redirectUri mismatch");
    return res.redirect("/settings?gmb=error");
  }

  // Exchange code for tokens
  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: ENV.googleClientId,
      client_secret: ENV.googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    console.error("[GMB] Token exchange failed:", err);
    return res.redirect("/settings?gmb=error");
  }

  const tokens = await tokenRes.json() as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  // Fetch GMB account info
  let accountId: string | null = null;
  let locationId: string | null = null;
  try {
    const accountsRes = await fetch(GMB_ACCOUNTS_URL, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (accountsRes.ok) {
      const accountData = await accountsRes.json() as { accounts?: Array<{ name: string }> };
      if (accountData.accounts && accountData.accounts.length > 0) {
        accountId = accountData.accounts[0].name; // e.g. "accounts/123456"

        // Fetch first location
        const locRes = await fetch(
          `https://mybusinessbusinessinformation.googleapis.com/v1/${accountId}/locations?readMask=name`,
          { headers: { Authorization: `Bearer ${tokens.access_token}` } }
        );
        if (locRes.ok) {
          const locData = await locRes.json() as { locations?: Array<{ name: string }> };
          if (locData.locations && locData.locations.length > 0) {
            locationId = locData.locations[0].name; // e.g. "locations/987654"
          }
        }
      }
    }
  } catch (e) {
    console.warn("[GMB] Could not fetch account/location info:", e);
  }

  // Store tokens on the account this login works in: its own, or the one it was added to
  // (New feature 83). Keyed on the account holder, a person added to it updated nothing.
  const db = await getDb();
  const biz = await getBusinessByUserId(userId);
  if (db && biz) {
    await db.update(businesses)
      .set({
        gmbAccessToken: tokens.access_token,
        gmbRefreshToken: tokens.refresh_token ?? undefined,
        gmbAccountId: accountId ?? undefined,
        gmbLocationId: locationId ?? undefined,
        gmbConnectedAt: new Date(),
      })
      .where(eq(businesses.id, biz.id));
  }

  return res.redirect("/settings?gmb=connected");
}

/**
 * Refresh an expired access token using the stored refresh token
 */
export async function refreshGmbToken(refreshToken: string): Promise<string | null> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: ENV.googleClientId,
      client_secret: ENV.googleClientSecret,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    console.error("[GMB] Token refresh failed:", await res.text());
    return null;
  }

  const data = await res.json() as { access_token: string };
  return data.access_token;
}

/**
 * Fetch reviews for a business location using stored tokens
 * Returns array of review objects or empty array on failure
 */
export async function fetchGmbReviews(
  accessToken: string,
  refreshToken: string | null,
  locationId: string,
  businessDbId: number
): Promise<Array<{
  reviewId: string;
  reviewer: string;
  /** The stars Google gave; null when Google gave none (STAR_RATING_UNSPECIFIED): never a figure made up (rule 3). */
  rating: number | null;
  comment: string;
  createTime: string;
}>> {
  const makeRequest = async (token: string) => {
    return fetch(
      `https://mybusiness.googleapis.com/v4/${locationId}/reviews`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
  };

  let res = await makeRequest(accessToken);

  // If 401, try refreshing the token
  if (res.status === 401 && refreshToken) {
    const newToken = await refreshGmbToken(refreshToken);
    if (newToken) {
      // Update the stored token
      const db = await getDb();
      if (db) {
        await db.update(businesses)
          .set({ gmbAccessToken: newToken })
          .where(eq(businesses.id, businessDbId));
      }
      res = await makeRequest(newToken);
    }
  }

  if (!res.ok) {
    console.warn("[GMB] Failed to fetch reviews:", res.status, await res.text());
    return [];
  }

  const data = await res.json() as {
    reviews?: Array<{
      reviewId: string;
      reviewer: { displayName: string };
      starRating: "STAR_RATING_UNSPECIFIED" | "ONE" | "TWO" | "THREE" | "FOUR" | "FIVE";
      comment?: string;
      createTime: string;
    }>;
  };

  const starMap: Record<string, number> = {
    ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5,
  };

  return (data.reviews ?? []).map((r) => ({
    reviewId: r.reviewId,
    reviewer: r.reviewer.displayName,
    rating: starMap[r.starRating] ?? null,
    comment: r.comment ?? "",
    createTime: r.createTime,
  }));
}

// ═══ The WRITE side (priority §4) ═══════════════════════════════════════════════
//
// Everything above reads the listing. These post to it. Three facts shaped this code and
// are worth keeping in front of whoever changes it:
//
//  1. **Zero quota until Google says otherwise.** A new Cloud project can hold valid keys,
//     complete OAuth, and still get 429/403 on every write, because the Business Profile
//     APIs start at zero quota until the access request is approved. So a failure here is
//     NOT proof the code is wrong, and it must never be reported to the owner as "posted".
//     Every function below returns a discriminated result the caller reports verbatim.
//  2. **Verified locations only.** `updateReply` works only on a verified location; an
//     unverified one 403s. That is the owner's to fix, so the message says so.
//  3. **The eight-API split.** Reviews and local posts stayed on the legacy v4 host;
//     Q&A moved to its own host. One base URL for all three would silently 404.

const GMB_V4 = "https://mybusiness.googleapis.com/v4";
const GMB_QANDA = "https://mybusinessqanda.googleapis.com/v1";

export type GmbWriteResult =
  | { ok: true; id?: string; url?: string }
  | { ok: false; reason: "not_connected" | "no_quota" | "not_verified" | "auth" | "error" | "too_long"; detail: string };

/**
 * GOOGLE'S OWN LIMITS, IN CHARACTERS. Text over one is never cut to fit (the owner's rule 1, 10-13: what he
 * approves is exactly what goes, whole): it is not sent, and he is told how long it is and what Google takes.
 */
export const GOOGLE_MAX = { reviewReply: 4096, post: 1500, answer: 4096 } as const;

/** Null when it fits; else the refusal, nothing sent. Pure. */
export function overGoogleMax(kind: keyof typeof GOOGLE_MAX, text: string): Extract<GmbWriteResult, { ok: false }> | null {
  const max = GOOGLE_MAX[kind];
  return text.length > max ? { ok: false, reason: "too_long", detail: `it is ${text.length.toLocaleString("en-US")} characters and Google takes at most ${max.toLocaleString("en-US")} here` } : null;
}

/** What the owner is told for each failure, plain, and never "try again" for a gate. */
export function gmbFailureMessage(r: Extract<GmbWriteResult, { ok: false }>): string {
  switch (r.reason) {
    case "not_connected": return "Your Google Business Profile isn't connected yet, so I can't post to it.";
    case "no_quota": return "Google hasn't approved our Business Profile API access for posting yet, the request is in. Until it lands I can draft, but not post.";
    case "not_verified": return "Google says that listing isn't verified yet. Once you finish verification in Google Business Profile, I can post to it.";
    case "too_long": return `Nothing was posted: ${r.detail}. It needs to be shorter; I never cut it to fit.`;
    case "auth": return "Google rejected our access to your listing, reconnecting it on the Reputation page should fix it.";
    default: return `Google refused the post: ${r.detail}`;
  }
}

type GmbBiz = { id: number; gmbAccessToken?: string | null; gmbRefreshToken?: string | null; gmbAccountId?: string | null; gmbLocationId?: string | null; gmbConnectedAt?: Date | string | null };

/** Is this business's listing usable for a write right now? */
export function gmbConnected(biz: GmbBiz): boolean {
  return !!(biz.gmbAccessToken && biz.gmbLocationId);
}

/** One authed call with a single refresh-and-retry, mapping Google's statuses onto the
 *  reasons above. Shared by all three writers so they cannot disagree about what a 403 means. */
async function gmbFetch(biz: GmbBiz, url: string, init: RequestInit): Promise<GmbWriteResult & { body?: unknown }> {
  // A write to the Google profile (a post, a reply, an answer) is front of house: refused while that module is off.
  const off = (init.method ?? "GET").toUpperCase() === "GET" ? null : moduleOff("front-of-house");
  if (off) return { ok: false, reason: "error", detail: off };
  if (!gmbConnected(biz)) return { ok: false, reason: "not_connected", detail: "no token or location on file" };
  const call = (token: string) => fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });

  let res = await call(biz.gmbAccessToken!);
  if (res.status === 401 && biz.gmbRefreshToken) {
    const fresh = await refreshGmbToken(biz.gmbRefreshToken);
    if (fresh) {
      const db = await getDb();
      if (db) await db.update(businesses).set({ gmbAccessToken: fresh }).where(eq(businesses.id, biz.id));
      biz.gmbAccessToken = fresh;
      res = await call(fresh);
    }
  }

  const text = await res.text();
  if (res.ok) {
    let body: unknown = undefined;
    try { body = text ? JSON.parse(text) : undefined; } catch { /* a 200 with no body is fine */ }
    const id = (body as { name?: string } | undefined)?.name;
    const searchUrl = (body as { searchUrl?: string } | undefined)?.searchUrl;
    return { ok: true, ...(id ? { id } : {}), ...(searchUrl ? { url: searchUrl } : {}), body };
  }

  // 429 is rate; 403 is either the zero-quota gate or an unverified location, the body
  // says which, and telling them apart is the difference between "wait for Google" and
  // "finish your verification".
  const lower = text.toLowerCase();
  const reason: Extract<GmbWriteResult, { ok: false }>["reason"] =
    // parse-only: the Google API's error text for its status
    res.status === 429 || (res.status === 403 && /quota|rate limit|not been used|disabled/.test(lower)) ? "no_quota"
    // parse-only: the Google API's error text for its status
    : res.status === 403 && /verif/.test(lower) ? "not_verified"
    : res.status === 401 || res.status === 403 ? "auth"
    : "error";
  console.warn(`[GMB] write failed ${res.status} (${reason}) ${url}: ${text.slice(0, 300)}`);
  return { ok: false, reason, detail: `${res.status} ${text.slice(0, 200)}` };
}

/** Post (or replace) the owner-approved reply to one review. `reviewName` is the review's
 *  full resource name, `accounts/x/locations/y/reviews/z`. */
export async function postGmbReviewReply(biz: GmbBiz, reviewId: string, comment: string): Promise<GmbWriteResult> {
  const tooLong = overGoogleMax("reviewReply", comment);
  if (tooLong) return tooLong;
  const name = reviewId.startsWith("accounts/") ? reviewId : `${biz.gmbLocationId}/reviews/${reviewId}`;
  const r = await gmbFetch(biz, `${GMB_V4}/${name}/reply`, { method: "PUT", body: JSON.stringify({ comment }) });
  return r.ok ? { ok: true } : r;
}

/** A "What's new" / offer post on the listing. Google expires these after seven days, which
 *  is exactly why row 14 is a WEEKLY job rather than a one-off. */
export async function createGmbLocalPost(
  biz: GmbBiz,
  post: { summary: string; ctaType?: "LEARN_MORE" | "BOOK" | "CALL" | "ORDER" | "SHOP" | "SIGN_UP"; ctaUrl?: string; topicType?: "STANDARD" | "OFFER" | "EVENT" },
): Promise<GmbWriteResult> {
  const tooLong = overGoogleMax("post", post.summary);
  if (tooLong) return tooLong;
  const body: Record<string, unknown> = {
    languageCode: "en-US",
    summary: post.summary,
    topicType: post.topicType ?? "STANDARD",
  };
  // CALL takes no url; every other action needs one, and Google 400s on the mismatch.
  if (post.ctaType) {
    body.callToAction = post.ctaType === "CALL" ? { actionType: "CALL" } : { actionType: post.ctaType, url: post.ctaUrl };
  }
  return await gmbFetch(biz, `${GMB_V4}/${biz.gmbLocationId}/localPosts`, { method: "POST", body: JSON.stringify(body) });
}

/** Answer a question on the listing AS THE OWNER. Q&A lives on its own host and its own
 *  version, `locations/{id}/questions/{qid}/answers:upsert`, not under v4. */
export async function upsertGmbAnswer(biz: GmbBiz, questionName: string, text: string): Promise<GmbWriteResult> {
  const tooLong = overGoogleMax("answer", text);
  if (tooLong) return tooLong;
  return await gmbFetch(biz, `${GMB_QANDA}/${questionName}/answers:upsert`, {
    method: "POST",
    body: JSON.stringify({ answer: { text } }),
  });
}

/** The questions people have asked on the listing, unanswered first. Read-side of row 15. */
export async function fetchGmbQuestions(biz: GmbBiz): Promise<Array<{ name: string; text: string; answered: boolean }>> {
  if (!gmbConnected(biz)) return [];
  const loc = (biz.gmbLocationId ?? "").split("/").slice(-2).join("/"); // "locations/123"
  const r = await gmbFetch(biz, `${GMB_QANDA}/${loc}/questions?pageSize=50`, { method: "GET" });
  if (!r.ok) return [];
  const qs = (r.body as { questions?: Array<{ name: string; text: string; totalAnswerCount?: number }> } | undefined)?.questions ?? [];
  return qs.map((q) => ({ name: q.name, text: q.text, answered: (q.totalAnswerCount ?? 0) > 0 }));
}
