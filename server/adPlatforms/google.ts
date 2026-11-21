/**
 * Google Ads adapter.
 *
 * Same contract as Meta: until GOOGLE_ADS_* is set and PAID_ADS_LIVE=on, `launch()`
 * DRY-RUNS, it builds every mutate body and returns them without sending. Google's
 * dev flow also allows a TEST developer token against test accounts, so this code is
 * exercisable against a real API before Basic access is granted.
 */
import { ENV, isGoogleAdsConfigured, adsDryRun } from "../_core/env";
import {
  buildGoogleCampaignBudget, buildGoogleCampaign, buildGoogleProximityCriterion,
  buildGoogleAdGroup, buildGoogleKeywords, buildGoogleAdGroupAd, buildGoogleLaunchPlan, checkGoogleAdCopy,
} from "./googlePayloads";
import type { AdPlatformAdapter, LaunchContext, LaunchResult } from "./types";
import { optionalRead } from "../notRead";

const API = "https://googleads.googleapis.com/v17";

/** One `:mutate` call. Google returns `results[0].resourceName`, which the next call needs. */
async function mutate(customerId: string, resource: string, token: string, operations: unknown[]) {
  const res = await fetch(`${API}/customers/${customerId}/${resource}:mutate`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "developer-token": ENV.googleAdsDeveloperToken,
      ...(ENV.googleAdsLoginCustomerId ? { "login-customer-id": ENV.googleAdsLoginCustomerId } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify({ operations }),
  });
  // A success that cannot be read is a failure; an error body that is not JSON still reports the status below.
  const json: any = await res.json().catch((e) => { if (res.ok) throw e; return optionalRead("Google Ads error body", e); });
  if (!res.ok) {
    const msg = json?.error?.details?.[0]?.errors?.[0]?.message || json?.error?.message || res.status;
    throw new Error(`Google ${resource}: ${msg}`);
  }
  return json?.results?.[0]?.resourceName as string;
}

export const googleAdapter: AdPlatformAdapter = {
  platform: "google",

  isConfigured: () => isGoogleAdsConfigured(),

  connectUrl(state: string) {
    const p = new URLSearchParams({
      client_id: ENV.googleAdsClientId,
      redirect_uri: ENV.googleAdsRedirectUri,
      response_type: "code",
      scope: "https://www.googleapis.com/auth/adwords",
      access_type: "offline", // we need a refresh token, ad tokens are long-lived work
      prompt: "consent",
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
  },

  async exchangeCode(code: string) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: ENV.googleAdsClientId,
        client_secret: ENV.googleAdsClientSecret,
        redirect_uri: ENV.googleAdsRedirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tok: any = await res.json();
    if (!res.ok) throw new Error(`Google token exchange: ${tok?.error_description ?? tok?.error ?? res.status}`);

    const accessToken: string = tok.access_token;
    const expiresAt = tok.expires_in ? new Date(Date.now() + Number(tok.expires_in) * 1000) : null;

    // Which Google Ads customer ids can they use?
    let accounts: Array<{ id: string; name: string }> = [];
    try {
      const listRes = await fetch(`${API}/customers:listAccessibleCustomers`, {
        headers: { authorization: `Bearer ${accessToken}`, "developer-token": ENV.googleAdsDeveloperToken },
      });
      const list: any = await listRes.json();
      accounts = (list?.resourceNames ?? []).map((rn: string) => {
        const id = rn.split("/").pop() ?? rn;
        return { id, name: `Google Ads ${id}` };
      });
    } catch { /* non-fatal: the owner can still pick an account manually */ }

    return { accessToken, refreshToken: tok.refresh_token ?? null, expiresAt, scopes: "adwords", accounts };
  },

  async launch(ctx: LaunchContext, accessToken: string | null): Promise<LaunchResult> {
    // ── DRY RUN: build every mutate body, send nothing. ──
    if (adsDryRun("google") || !accessToken) {
      return {
        dryRun: true,
        payloads: buildGoogleLaunchPlan(ctx) as unknown as Record<string, unknown>,
        note: "Dry run, Google Ads isn't connected yet, so nothing was sent. These are the exact mutations we'd make.",
      };
    }

    // ── LIVE: budget → campaign → proximity → ad group → keywords → ad. ──
    // The ad's copy is checked first: an ad Google would refuse creates nothing in his account.
    checkGoogleAdCopy(ctx);
    // parse-only: Google Ads customer id, digits only
    const cid = ctx.externalAccountId.replace(/\D/g, ""); // customer id, digits only
    const budgetRn = await mutate(cid, "campaignBudgets", accessToken, [{ create: buildGoogleCampaignBudget(ctx) }]);
    const campaignRn = await mutate(cid, "campaigns", accessToken, [{ create: buildGoogleCampaign(ctx, budgetRn) }]);

    const prox = buildGoogleProximityCriterion(ctx, campaignRn);
    if (prox) await mutate(cid, "campaignCriteria", accessToken, [{ create: prox }]);

    const adGroupRn = await mutate(cid, "adGroups", accessToken, [{ create: buildGoogleAdGroup(ctx, campaignRn) }]);

    const kws = buildGoogleKeywords(ctx, adGroupRn);
    if (kws.length) await mutate(cid, "adGroupCriteria", accessToken, kws.map((k) => ({ create: k })));

    await mutate(cid, "adGroupAds", accessToken, [{ create: buildGoogleAdGroupAd(ctx, adGroupRn) }]);

    return {
      dryRun: false,
      payloads: { budget: budgetRn, campaign: campaignRn, adGroup: adGroupRn },
      externalCampaignId: campaignRn,
      externalAdsetId: adGroupRn,
      note: "Created a PAUSED Google Ads campaign. Turn it on in Google Ads when you're happy.",
    };
  },
};
