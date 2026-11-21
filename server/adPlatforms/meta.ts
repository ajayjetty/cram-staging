/**
 * Meta (Facebook / Instagram) ad-account adapter.
 *
 * Before the founder's app review lands, `adsDryRun("meta")` is true and `launch()`
 * BUILDS every payload but sends nothing, so the whole path is exercisable today. Once
 * META_* is set and PAID_ADS_LIVE=on, the identical code posts to the Graph API.
 * See docs/paid-ads-implementation.md §10, approval is a permission flip, not a rebuild.
 */
import { ENV, isMetaAdsConfigured, adsDryRun } from "../_core/env";
import {
  buildMetaCampaign, buildMetaAdSet, buildMetaAdCreative, buildMetaAd,
  buildMetaLaunchPlan, metaCreatives,
} from "./metaPayloads";
import type { AdPlatformAdapter, LaunchContext, LaunchResult, LaunchCreative } from "./types";

const graph = () => `https://graph.facebook.com/${ENV.metaApiVersion}`;

/** POST to the Graph API; throws with Meta's own error message (which is usually precise). */
async function post(path: string, token: string, body: Record<string, unknown>) {
  const res = await fetch(`${graph()}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, access_token: token }),
  });
  const json: any = await res.json();
  if (!res.ok || json?.error) {
    throw new Error(`Meta ${path}: ${json?.error?.error_user_msg || json?.error?.message || res.status}`);
  }
  return json;
}

export const metaAdapter: AdPlatformAdapter = {
  platform: "meta",

  isConfigured: () => isMetaAdsConfigured(),

  connectUrl(state: string) {
    const p = new URLSearchParams({
      client_id: ENV.metaAppId,
      redirect_uri: ENV.metaRedirectUri,
      state,
      response_type: "code",
      scope: "ads_management,ads_read,business_management",
    });
    // Facebook Login for Business uses a config id when one is set.
    if (ENV.metaLoginConfigId) p.set("config_id", ENV.metaLoginConfigId);
    return `https://www.facebook.com/${ENV.metaApiVersion}/dialog/oauth?${p}`;
  },

  async exchangeCode(code: string) {
    const p = new URLSearchParams({
      client_id: ENV.metaAppId,
      client_secret: ENV.metaAppSecret,
      redirect_uri: ENV.metaRedirectUri,
      code,
    });
    const tokRes = await fetch(`${graph()}/oauth/access_token?${p}`);
    const tok: any = await tokRes.json();
    if (!tokRes.ok || tok?.error) throw new Error(`Meta token exchange: ${tok?.error?.message ?? tokRes.status}`);

    const accessToken: string = tok.access_token;
    const expiresAt = tok.expires_in ? new Date(Date.now() + Number(tok.expires_in) * 1000) : null;

    // Which ad accounts can this person actually use?
    const accRes = await fetch(`${graph()}/me/adaccounts?fields=name,account_id&access_token=${accessToken}`);
    const acc: any = await accRes.json();
    const accounts = (acc?.data ?? []).map((a: any) => ({ id: `act_${a.account_id}`, name: a.name ?? `act_${a.account_id}` }));

    return { accessToken, refreshToken: null, expiresAt, scopes: "ads_management,ads_read,business_management", accounts };
  },

  async launch(ctx: LaunchContext, accessToken: string | null): Promise<LaunchResult> {
    // ── DRY RUN: build everything, send nothing. This is what runs until approval. ──
    if (adsDryRun("meta") || !accessToken) {
      return {
        dryRun: true,
        payloads: buildMetaLaunchPlan(ctx) as unknown as Record<string, unknown>,
        note: "Dry run, Meta isn't connected yet, so nothing was sent. These are the exact requests we'd make.",
      };
    }

    // ── LIVE: campaign → ad set → creatives → ads, all PAUSED. ──
    const acct = ctx.externalAccountId; // act_<id>
    const campaign = await post(`/${acct}/campaigns`, accessToken, buildMetaCampaign(ctx));
    const adSet = await post(`/${acct}/adsets`, accessToken, buildMetaAdSet(ctx, campaign.id));

    const creatives = metaCreatives((Array.isArray(ctx.strategy.creatives) ? ctx.strategy.creatives : []) as LaunchCreative[]);
    const adIds: string[] = [];
    for (let i = 0; i < creatives.length; i++) {
      const cr = await post(`/${acct}/adcreatives`, accessToken, buildMetaAdCreative(ctx, creatives[i], i));
      const ad = await post(`/${acct}/ads`, accessToken, buildMetaAd(ctx, adSet.id, cr.id, i));
      adIds.push(ad.id);
    }

    return {
      dryRun: false,
      payloads: { campaignId: campaign.id, adSetId: adSet.id, adIds },
      externalCampaignId: campaign.id,
      externalAdsetId: adSet.id,
      note: `Created a PAUSED Meta campaign with ${adIds.length} ad(s). Turn it on in Ads Manager when you're happy.`,
    };
  },
};
