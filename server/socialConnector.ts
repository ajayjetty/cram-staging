/**
 * Managed social connector, the ONLY file that knows which vendor we publish through.
 *
 * Provider: **Zernio** (zernio.com), formerly "Late" (getlate.dev). Chosen in
 * docs/social-media-connectors-review.md over Ayrshare (no $599/mo floor). They hold
 * the Meta/TikTok/YouTube/X app approvals, so we never own platform app review.
 * The rebrand is cosmetic, same company, same servers, and a key issued under either
 * brand works on both domains.
 *
 * ── THEIR MODEL, AND THE ONE THING IT DOESN'T DO FOR US ────────────────────────
 * Zernio's tenancy unit is a PROFILE ("one profile per customer"). Each business gets
 * one; its connected accounts live inside it. But their own docs are explicit:
 *
 *     "Posts validate accountId against your whole team, not against a profile.
 *      The API doesn't prevent cross-tenant account access, your application
 *      layer must enforce this boundary."
 *
 * That is the direct answer to the review doc's #1 open question. Isolation is OURS to
 * guarantee. Every function here therefore takes a `businessId` and resolves the
 * profile/account from THAT business's own rows, an account id is never accepted from
 * a caller, so there is no code path where business A can name business B's account.
 *
 * ── THE OTHER TWO RULES ────────────────────────────────────────────────────────
 * • DEGRADE, NEVER FAIL LOUD. Any problem returns `assisted`, which the scheduler turns
 *   into `manual_required`. A post is never silently dropped, success is never faked.
 * • NO PLATFORM TOKENS. We store Zernio's account reference, never a Meta/TikTok token.
 *   A leak of our DB hands over no social account.
 *
 * NOT CONFIGURED YET: the API key is unset (placeholder values like "0" read as unset -
 * see `envValue`). Everything below is wired; the day a real key lands, it works.
 *
 * API reference: https://docs.zernio.com
 */
import { moduleOff } from "./_core/modules";
import { ENV } from "./_core/env";
import { getBusinessById, updateBusiness, getSocialConnection, upsertSocialConnection } from "./db";
import { optionalRead } from "./notRead";

/** Platforms we publish to, in OUR vocabulary (matches socialPostPlatformEnum). */
export type OurPlatform = "facebook" | "instagram" | "twitter" | "google" | "yelp";

/**
 * Our platform names → Zernio's. `null` = cannot auto-publish, stays assisted:
 *  - `yelp`  , no public posting API exists, for anyone.
 *  - `google`, Google Business Profile has its own direct GMB OAuth in this codebase;
 *               routing it through the connector would duplicate a working path.
 */
const PLATFORM_MAP: Record<OurPlatform, string | null> = {
  facebook: "facebook",
  instagram: "instagram",
  twitter: "twitter",
  google: null,
  yelp: null,
};

/**
 * PLATFORMS HE MAY NAME THAT NOTHING HERE POSTS TO (the bridge, 10-06). LinkedIn was missing
 * from every list, so "post it on LinkedIn" read as another platform or as nothing. It is
 * listed, and what it does is said as a fact: a post's own table holds the five platforms
 * above, so a LinkedIn post can be neither saved nor posted.
 */
export const NOT_POSTED_PLATFORMS: Record<string, string> = { linkedin: "LinkedIn" };
export function notPostedHere(platform: string | null | undefined): string | null {
  const name = NOT_POSTED_PLATFORMS[String(platform ?? "").trim().toLowerCase()];
  return name
    ? `Posting to ${name} is not available here: a ${name} post cannot be saved or posted from this account. Posts are drafted for Facebook, Instagram, X (Twitter), Google and Yelp (Yelp is posted by hand).`
    : null;
}

/** Platforms that reject a text-only post outright. Instagram is a media-first network:
 *  there is no such thing as a caption without a photo or video. */
const REQUIRES_MEDIA = new Set(["instagram"]);

export type ConnectorResult =
  | { mode: "published"; id?: string }
  | { mode: "assisted"; error?: string };

const TIMEOUT_MS = 20_000;

export function isConnectorConfigured(): boolean {
  return !!ENV.socialConnectorKey && ENV.socialConnectorEnabled;
}

export function supportsPlatform(platform: string): boolean {
  return PLATFORM_MAP[platform as OurPlatform] != null;
}

/** Why auto-publish isn't available, in words an owner can act on. Null = it is. */
export function unavailableReason(platform: string, accountId?: string | null): string | null {
  if (!ENV.socialConnectorEnabled) return "Auto-publishing is switched off for now.";
  if (!ENV.socialConnectorKey) return "Social auto-publishing isn't set up yet.";
  if (!supportsPlatform(platform)) {
    return platform === "yelp"
      ? "Yelp has no posting API. This one always has to be posted by hand."
      : platform === "google"
        ? "Google Business posts go out through your Google connection."
        : `We can't auto-publish to ${platform} yet.`;
  }
  if (!accountId) return "That account isn't connected yet.";
  return null;
}

// ─── HTTP ────────────────────────────────────────────────────────────────────

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** One place for auth, timeouts and error shaping. Never throws. */
async function api<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  if (!ENV.socialConnectorKey) return { ok: false, error: "Social connector isn't configured." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${ENV.socialConnectorUrl.replace(/\/$/, "")}${path}`, { // parse-only: a URL's trailing slash
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${ENV.socialConnectorKey}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json().catch((e) => optionalRead("the social connector's answer body", e))) as any;
    if (!res.ok) {
      // Surface the provider's own words, "failed" alone is unactionable when an owner
      // is trying to work out why their post didn't go out.
      return { ok: false, error: body?.message || body?.error || `Connector returned ${res.status}` };
    }
    return { ok: true, data: body as T };
  } catch (e: unknown) {
    return {
      ok: false,
      error: (e as Error)?.name === "AbortError"
        ? "The connector took too long to respond."
        : (e as Error)?.message ?? "Connector request failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

// ─── Profiles (Zernio's per-customer container) ──────────────────────────────

/**
 * This business's Zernio profile, creating it on first use.
 *
 * Lazy on purpose: the review doc's cost plan says not to provision speculatively -
 * a business that never connects an account should never appear at the provider.
 */
export async function ensureProfile(businessId: number): Promise<ApiResult<string>> {
  const biz = await getBusinessById(businessId);
  if (!biz) return { ok: false, error: "Business not found." };
  const existing = (biz as any).socialProfileId as string | null | undefined;
  if (existing) return { ok: true, data: existing };

  const created = await api<{ profile?: { _id?: string }; _id?: string }>("/profiles", {
    method: "POST",
    body: JSON.stringify({
      // Name it by id, not by business name: profile names are visible provider-side
      // and a business name can change (or be sensitive). The id is stable and inert.
      name: `cram_biz_${businessId}`,
      description: biz.name ?? `Business ${businessId}`,
    }),
  });
  if (!created.ok) return created;
  const id = created.data?.profile?._id ?? created.data?._id;
  if (!id) return { ok: false, error: "Connector did not return a profile id." };

  await updateBusiness(businessId, { socialProfileId: id } as any);
  return { ok: true, data: id };
}

// ─── Connect / list / disconnect ─────────────────────────────────────────────

/**
 * Begin linking a platform. Returns the URL to send the owner to.
 *
 * NOTE the shape: Zernio does NOT take a redirect we construct, you call
 * `GET /connect/{platform}?profileId=…` and it hands back an `authUrl`. Building that
 * URL ourselves (my first attempt) would simply 404.
 */
export async function initiateConnect(
  businessId: number,
  platform: OurPlatform,
): Promise<ApiResult<string>> {
  if (!isConnectorConfigured()) return { ok: false, error: "Social auto-publishing isn't set up yet." };
  if (!supportsPlatform(platform)) {
    return { ok: false, error: unavailableReason(platform, "x") ?? "Unsupported platform." };
  }
  const profile = await ensureProfile(businessId);
  if (!profile.ok) return profile;

  const target = PLATFORM_MAP[platform]!;
  const res = await api<{ authUrl?: string; url?: string }>(
    `/connect/${encodeURIComponent(target)}?profileId=${encodeURIComponent(profile.data)}`,
  );
  if (!res.ok) return res;
  const url = res.data?.authUrl ?? res.data?.url;
  return url ? { ok: true, data: url } : { ok: false, error: "Connector did not return an authorization URL." };
}

export type ConnectedAccount = { accountId: string; platform: string; name?: string; username?: string };

/**
 * Accounts inside THIS business's profile.
 *
 * Filtered by our stored profile id rather than trusting the caller, because the
 * provider will happily return team-wide accounts, see the isolation note at the top.
 */
export async function listConnectedAccounts(businessId: number): Promise<ApiResult<ConnectedAccount[]>> {
  if (!isConnectorConfigured()) return { ok: true, data: [] };
  const biz = await getBusinessById(businessId);
  const profileId = (biz as any)?.socialProfileId as string | null | undefined;
  // No profile means this business has never connected anything, not an error.
  if (!profileId) return { ok: true, data: [] };

  const res = await api<{ accounts?: any[] } | any[]>(`/accounts?profileId=${encodeURIComponent(profileId)}`);
  if (!res.ok) return res;
  const raw = Array.isArray(res.data) ? res.data : (res.data?.accounts ?? []);
  const accounts: ConnectedAccount[] = raw
    // Belt and braces: drop anything the provider returns that isn't in OUR profile.
    //
    // ⚠️ `profileId` comes back POPULATED, `{_id, name}`, not as a bare id string.
    // This filter used to do `String(a.profileId) === profileId`, which stringifies the
    // object to "[object Object]" and therefore matched NOTHING: every account was
    // dropped, `syncConnections` saved zero rows, the Connectors list stayed on
    // "Connect" after a successful login, and approving a post fell through to
    // manual_required forever. Read the id out of either shape.
    .filter((a: any) => {
      const pid = String(a?.profileId?._id ?? a?.profileId ?? "");
      return !pid || pid === profileId;
    })
    .map((a: any) => ({
      accountId: String(a?._id ?? a?.id ?? ""),
      platform: String(a?.platform ?? ""),
      name: a?.name ?? a?.displayName ?? undefined,
      username: a?.username ?? a?.handle ?? undefined,
    }))
    .filter((a) => a.accountId && a.platform);
  return { ok: true, data: accounts };
}

/**
 * How many accounts are connected at the provider but sit OUTSIDE every profile we
 * manage, i.e. linked to the provider's own default profile rather than to a business.
 *
 * This exists because the failure it detects is silent and deeply confusing: connect an
 * account in the provider's dashboard instead of through our button and it lands in
 * their "Default" profile, `listConnectedAccounts` correctly filters it out for tenant
 * isolation, and the owner sees "nothing connected" while staring at a dashboard that
 * says otherwise. Worse, those accounts still consume the plan's account allowance, so
 * the next connect attempt fails with a billing error that names no cause.
 *
 * Returns a COUNT ONLY, never names or usernames: with one provider account behind many
 * businesses, an unassigned account may belong to a different tenant, and leaking who
 * they are to fix a setup problem would be a worse bug than the one being reported.
 */
export async function unlinkedAccountCount(): Promise<number> {
  if (!isConnectorConfigured()) return 0;
  const profiles = await api<{ profiles?: any[] } | any[]>("/profiles");
  if (!profiles.ok) return 0;
  const rawProfiles = Array.isArray(profiles.data) ? profiles.data : (profiles.data?.profiles ?? []);
  const ours = new Set(
    rawProfiles
      .filter((p: any) => String(p?.name ?? "").startsWith("cram_biz_"))
      .map((p: any) => String(p?._id)),
  );

  const accounts = await api<{ accounts?: any[] } | any[]>("/accounts");
  if (!accounts.ok) return 0;
  const rawAccounts = Array.isArray(accounts.data) ? accounts.data : (accounts.data?.accounts ?? []);
  return rawAccounts.filter((a: any) => {
    // `profileId` comes back either as a bare id or as a populated object.
    const pid = String(a?.profileId?._id ?? a?.profileId ?? "");
    return !pid || !ours.has(pid);
  }).length;
}

/**
 * Ad platforms the connector can link, keyed by OUR platform name.
 *
 * These are ADVERTISING accounts, not posting channels, deliberately separate from
 * `PLATFORM_MAP` so an ad account can never be mistaken for somewhere we can publish a
 * post (that mix-up is why `metaads` showed up under social connectors, where it could
 * do nothing).
 */
/**
 * ⚠️ There is NO separate "ads" login. Verified against the live API, `/connect/metaads`,
 * `/connect/meta_ads`, `/connect/googleads` and `/connect/google_ads` all answer
 * `400 Platform not supported`; only real social platforms mint an auth URL:
 *
 *     400  metaads     Platform not supported      200  facebook   → authUrl
 *     400  googleads   Platform not supported      200  instagram  → authUrl
 *
 * Meta ad accounts are reached THROUGH the Facebook login (which is also why linking
 * Instagram alone returns "A connected Facebook account is required to manage Instagram
 * ads"). So connecting Meta ads means running the Facebook OAuth, one login, both
 * capabilities. We guessed `metaads` earlier because a 402 billing error fires before
 * platform validation, which made an unsupported name look like a supported one.
 *
 * Google Ads has no connect route on this API at all; it is not offered rather than
 * offered-and-broken.
 */
const AD_PLATFORM_MAP: Record<string, string> = {
  // Meta ads ride on the FACEBOOK login: its auth URL always requests `ads_management`
  // and `ads_read` (verified, the scopes are present with or without the dashboard's
  // `adsConnect` hint). There is no `meta-ads` slug; every spelling of it 400s.
  meta: "facebook",
  // Google Ads IS its own connector, and the slug is HYPHENATED. `googleads` and
  // `google_ads` both answer "Platform not supported", which is what sent an earlier
  // version of this file down the wrong path.
  google: "google-ads",
};

export function supportsAdPlatform(platform: string): boolean {
  return platform in AD_PLATFORM_MAP;
}

/**
 * Start linking an AD account through the connector's hosted OAuth.
 *
 * The point of routing ads through Zernio: they hold an approved Meta Marketing Partner
 * status and their own Google Ads developer token, so the owner connects their existing
 * ad account without us needing Meta app review or a Google token application. Spend
 * still lands on the owner's own ad account, we never front money.
 */
export async function initiateAdConnect(
  businessId: number,
  platform: string,
): Promise<ApiResult<string>> {
  if (!isConnectorConfigured()) return { ok: false, error: "Ad connections aren't set up yet." };
  const target = AD_PLATFORM_MAP[platform];
  if (!target) return { ok: false, error: `We don't support ${platform} ad accounts yet.` };

  const profile = await ensureProfile(businessId);
  if (!profile.ok) return profile;

  const res = await api<{ authUrl?: string; url?: string }>(
    `/connect/${encodeURIComponent(target)}?profileId=${encodeURIComponent(profile.data)}`,
  );
  if (!res.ok) return res;
  const url = res.data?.authUrl ?? res.data?.url;
  return url ? { ok: true, data: url } : { ok: false, error: "Connector didn't return an authorization URL." };
}

export type ConnectorAdAccount = {
  /** The provider's id for the linked ACCOUNT (what /ads/accounts is queried with). */
  accountId: string;
  /** The platform's own ad-account id, e.g. Meta's `act_123`. */
  externalAccountId: string;
  name: string;
  /** ⚠️ The ad account's OWN currency and daily minimum, NOT assumed to be USD. */
  currency: string | null;
  minimumDailyBudget: number | null;
  timezone: string | null;
  usable: boolean;
  unusableReason: string | null;
};

/**
 * The ad accounts reachable for this business, read live from the provider.
 *
 * We store no tokens for these: the provider holds them, and we hold only ids. That is
 * the whole security benefit of the managed route, there is no ad-account credential
 * in our database to leak.
 */
export async function listAdAccounts(
  businessId: number,
  platform: string,
): Promise<ApiResult<ConnectorAdAccount[]>> {
  if (!isConnectorConfigured()) return { ok: true, data: [] };
  const target = AD_PLATFORM_MAP[platform];
  if (!target) return { ok: true, data: [] };

  const linked = await listConnectedAccounts(businessId);
  if (!linked.ok) return linked;
  // Instagram ads are managed through the Facebook account, so accept any surface the
  // provider maps to this billing platform rather than requiring an exact name match.
  const candidates = linked.data.filter((a) =>
    platform === "meta"
      ? /^(metaads|facebook|instagram)$/.test(a.platform) // parse-only: a typed platform enum
      : a.platform.startsWith("google"));
  if (!candidates.length) return { ok: true, data: [] };

  const out: ConnectorAdAccount[] = [];
  const seen = new Set<string>();
  for (const acct of candidates) {
    const res = await api<any>(`/ads/accounts?accountId=${encodeURIComponent(acct.accountId)}`);
    // A surface that can't manage ads on its own (e.g. Instagram without Facebook)
    // answers 422, that's expected, not an error worth failing the whole read for.
    if (!res.ok) continue;
    const rows: any[] = Array.isArray(res.data) ? res.data : (res.data?.adAccounts ?? res.data?.accounts ?? []);
    for (const r of rows) {
      const externalAccountId = String(r?.id ?? r?.accountId ?? "");
      if (!externalAccountId || seen.has(externalAccountId)) continue;
      seen.add(externalAccountId);
      out.push({
        accountId: acct.accountId,
        externalAccountId,
        name: String(r?.name ?? externalAccountId),
        currency: r?.currency ?? null,
        minimumDailyBudget: typeof r?.minimumDailyBudget === "number" ? r.minimumDailyBudget : null,
        timezone: r?.timezoneName ?? null,
        usable: r?.selectable !== false && !r?.unusableReason,
        unusableReason: r?.unusableReason ?? null,
      });
    }
  }
  return { ok: true, data: out };
}

/**
 * Unlink an AD account at the provider.
 *
 * Necessary because "connected" for ads is read LIVE from the provider, so clearing
 * only our own row left the account still linked there, and the UI (correctly) kept
 * showing it as connected. The owner clicks Disconnect, nothing changes, and the
 * account keeps consuming a paid slot. Same failure the social disconnect had.
 *
 * Removes every provider account that maps to this billing platform, since Meta ads can
 * be reached through more than one linked surface.
 */
export async function disconnectAdAccounts(
  businessId: number,
  platform: string,
): Promise<ApiResult<number>> {
  if (!isConnectorConfigured()) return { ok: true, data: 0 };
  if (!AD_PLATFORM_MAP[platform]) return { ok: true, data: 0 };

  const linked = await listConnectedAccounts(businessId);
  if (!linked.ok) return linked;
  // The two platforms need OPPOSITE handling, because one shares a login with posting
  // and the other doesn't:
  //
  //   meta  , reached through the FACEBOOK login, which is also the owner's posting
  //            channel. Deleting it here would silently stop their social posts going
  //            out. A disconnect in one tab must never break a feature in another, so
  //            we leave it: clearing OUR row is what stops us launching campaigns, and
  //            that is the whole meaning of "disconnect" on the Paid Ads tab.
  //   google, `google-ads` is its own ads-only connector with nothing else riding on
  //            it, so a real disconnect should actually remove it.
  if (platform !== "google") return { ok: true, data: 0 };

  const targets = linked.data.filter((a) => a.platform.startsWith("google"));
  let removed = 0;
  for (const a of targets) {
    const res = await api(`/accounts/${encodeURIComponent(a.accountId)}`, { method: "DELETE" });
    // Already gone is the outcome we wanted, not a failure.
    if (res.ok || /not found/i.test(res.error)) removed++; // parse-only: the connector API's error text
    else return { ok: false, error: res.error };
  }
  return { ok: true, data: removed };
}

/** Zernio platform name → ours, for writing accounts back to socialConnections. */
function ourPlatformFor(theirs: string): OurPlatform | null {
  const entry = Object.entries(PLATFORM_MAP).find(([, v]) => v === theirs);
  return (entry?.[0] as OurPlatform) ?? null;
}

/**
 * Reconcile the provider's account list into our own rows.
 *
 * Called after the owner returns from the hosted OAuth. We ask the provider what's in
 * OUR profile rather than trusting anything on the callback URL, a callback is
 * attacker-reachable, an authenticated API read is not.
 */
export async function syncConnections(businessId: number): Promise<ApiResult<number>> {
  const listed = await listConnectedAccounts(businessId);
  if (!listed.ok) return listed;
  let saved = 0;
  for (const acct of listed.data) {
    const ours = ourPlatformFor(acct.platform);
    if (!ours) continue; // a platform we don't model — ignore rather than guess
    await upsertSocialConnection(businessId, ours, {
      status: "connected",
      providerProfileKey: acct.accountId,
      externalAccountId: acct.accountId,
      externalAccountName: acct.name ?? acct.username ?? null,
      connectedAt: new Date(),
    } as any);
    saved++;
  }
  return { ok: true, data: saved };
}

/**
 * Stop publishing to a platform, AT THE PROVIDER as well as here.
 *
 * This used to clear only our own row, on the belief that Zernio had no delete-account
 * endpoint, true of their documentation, false of their API. `DELETE /accounts/{id}`
 * exists (a fake id returns a JSON "Account not found"; every other shape returns an
 * HTML 404). Local-only disconnect was therefore a BILLING bug as much as a confusing
 * one: the account stayed linked provider-side, kept occupying one of the plan's paid
 * account slots, and still showed as connected in their dashboard, so an owner who
 * disconnected everything here kept paying, and the next connect could fail with
 * "add a payment method" for accounts they thought they'd removed.
 *
 * If the remote delete fails we still clear locally. Publishing stops either way, which
 * is the safety-critical half; we just have to be honest that the link may survive at
 * the provider so the owner knows to check.
 */
export async function disconnect(businessId: number, platform: OurPlatform): Promise<ApiResult<true>> {
  // Read the provider's id BEFORE we clear our own reference to it.
  const existing = await getSocialConnection(businessId, platform);
  const accountId = (existing as any)?.providerProfileKey ?? (existing as any)?.externalAccountId ?? null;

  let remote: ApiResult<unknown> = { ok: true, data: null };
  if (accountId && isConnectorConfigured()) {
    remote = await api(`/accounts/${encodeURIComponent(String(accountId))}`, { method: "DELETE" });
    // Already gone provider-side is the outcome we wanted, not a failure.
    if (!remote.ok && /not found/i.test(remote.error)) remote = { ok: true, data: null }; // parse-only: the connector API's error text
  }

  await upsertSocialConnection(businessId, platform, {
    status: "disconnected",
    providerProfileKey: null,
    autoPublish: false,
  } as any);

  if (!remote.ok) {
    return {
      ok: false,
      error: `Disconnected here, but the account may still be linked (and billed) at the provider: ${remote.error}`,
    };
  }
  return { ok: true, data: true };
}

// ─── Publish ─────────────────────────────────────────────────────────────────

/**
 * Publish one post for ONE business.
 *
 * The account id is read from that business's own connection row, never passed in.
 * That is the isolation guarantee the provider explicitly does not give us.
 *
 * Deliberately no retries: the scheduler re-runs on its next tick, and retrying here
 * risks double-posting to a real audience, which is worse than a delayed post.
 */
export async function publishForBusiness(opts: {
  businessId: number;
  platform: string;
  content: string;
  imageUrl?: string | null;
}): Promise<ConnectorResult> {
  const off = moduleOff("front-of-house");
  if (off) return { mode: "assisted", error: off };
  const conn = await getSocialConnection(opts.businessId, opts.platform);
  const accountId = (conn as any)?.providerProfileKey as string | null | undefined;

  const blocked = unavailableReason(opts.platform, accountId);
  if (blocked) return { mode: "assisted", error: blocked };

  const target = PLATFORM_MAP[opts.platform as OurPlatform]!;

  const resolved = await resolveMedia(opts.imageUrl);
  // Media trouble used to be swallowed, drop the image, post the text, "a text post
  // that goes out beats an image post that doesn't". That is exactly backwards for
  // Instagram, which REFUSES text-only posts: silently dropping the image guaranteed
  // the post failed, and the owner was told "Instagram posts require media content" for
  // a post that visibly had an image. Say what actually went wrong instead.
  if (!resolved.ok) return { mode: "assisted", error: resolved.error };
  const media = resolved.media;
  if (!media && REQUIRES_MEDIA.has(opts.platform)) {
    return { mode: "assisted", error: `${opts.platform} won't accept a post without an image or video, add one and approve again.` };
  }

  const res = await api<{ id?: string; _id?: string; status?: string; message?: string }>("/posts", {
    method: "POST",
    body: JSON.stringify({
      content: opts.content,
      platforms: [{ platform: target, accountId }],
      ...(media ? { mediaItems: [media] } : {}),
      publishNow: true,
    }),
  });
  if (!res.ok) return { mode: "assisted", error: res.error };

  const body = res.data;
  if (body?.status && /fail|error/i.test(body.status)) { // parse-only: the connector API's error text
    return { mode: "assisted", error: body.message || `Connector status: ${body.status}` };
  }
  const id = body?.id ?? body?._id;
  return { mode: "published", ...(id ? { id } : {}) };
}

/**
 * Turn our image URL into something Zernio will accept.
 *
 * ⚠️ Their media guide says a post's `mediaItems` URLs must come from THEIR presigned
 * upload, arbitrary public URLs are rejected. So we fetch our own image and re-upload.
 * Returns null on any problem, which drops the image rather than failing the post: a
 * text post that goes out beats an image post that doesn't.
 */
async function resolveMedia(
  imageUrl?: string | null,
): Promise<{ ok: true; media: { url: string; type: "image" } | null } | { ok: false; error: string }> {
  if (!imageUrl || !/^https?:\/\//.test(imageUrl)) return { ok: true, media: null }; // parse-only: a URL's scheme
  try {
    // Fetch OUR image first: its real content type and filename are what the presign
    // call needs. We used to hardcode "image/jpeg" and send no filename at all, so
    // presign answered 400 "Missing required fields: filename and contentType", every
    // time, for every post.
    const src = await fetch(imageUrl);
    if (!src.ok) return { ok: false, error: `Couldn't read the post image (${src.status}).` };
    const contentType = src.headers.get("content-type") || "image/png";
    // Their key is prefixed with a unique id, so a plain name is safe here.
    const filename = (() => {
      const last = new URL(imageUrl).pathname.split("/").pop() || "";
      return /\.[a-z0-9]{2,5}$/i.test(last) ? last : `post.${contentType.split("/")[1] || "png"}`; // parse-only: a file name's extension
    })();

    const presign = await api<{ uploadUrl?: string; publicUrl?: string }>("/media/presign", {
      method: "POST",
      body: JSON.stringify({ filename, contentType }),
    });
    if (!presign.ok) return { ok: false, error: `Media upload was refused: ${presign.error}` };
    if (!presign.data?.uploadUrl || !presign.data?.publicUrl) {
      return { ok: false, error: "Media upload didn't return a usable URL." };
    }

    const bytes = await src.arrayBuffer();
    const put = await fetch(presign.data.uploadUrl, {
      method: "PUT",
      body: bytes,
      headers: { "Content-Type": contentType },
    });
    if (!put.ok) return { ok: false, error: `Media upload failed (${put.status}).` };
    return { ok: true, media: { url: presign.data.publicUrl, type: "image" } };
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? "Media upload failed." };
  }
}
