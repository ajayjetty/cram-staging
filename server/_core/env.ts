import { modelFor } from "./models";
import { networkInterfaces } from "node:os";

/** Derive the Supabase project URL (https://<ref>.supabase.co) from DATABASE_URL. */
function deriveSupabaseUrl(): string {
  const url = process.env.DATABASE_URL ?? "";
  // Matches the pooler user "postgres.<ref>" or a direct "@db.<ref>.supabase.co".
  // parse-only: reads the project ref out of the database URL
  const m = url.match(/postgres\.([a-z0-9]{16,})/i) || url.match(/@db\.([a-z0-9]{16,})\.supabase\.co/i);
  return m ? `https://${m[1]}.supabase.co` : "";
}

/**
 * Read an env var, treating common PLACEHOLDER values as unset.
 *
 * Railway (and most dashboards) encourage creating a variable before you have the real
 * value, so keys routinely sit as "0" or "TODO" for days. A plain truthiness check gets
 * this dangerously wrong, `!!"0"` is `true` in JavaScript, so the app would believe an
 * integration is live and start making authenticated calls with a junk credential.
 *
 * For an integration that PUBLISHES on a customer's behalf, "configured with nonsense"
 * is far worse than "not configured": the latter leaves the owner a documented manual
 * step, the former produces a stream of failures against the real platform.
 *
 * Deliberately narrow, only values no real credential would ever be.
 */
export function envValue(raw: string | undefined): string {
  const v = (raw ?? "").trim();
  if (!v) return "";
  // parse-only: treats placeholder env values as unset (configuration, not words)
  return /^(0|false|off|no|none|null|undefined|todo|changeme|placeholder|xxx+)$/i.test(v) ? "" : v;
}

/**
 * In local development, the machine's own LAN address, never "localhost".
 *
 * Every document link we hand the owner ("Open it: …/d/<slug>") is built from appUrl.
 * On the phone, "localhost:3000" means THE PHONE, so a survey that built perfectly came
 * back as a dead link, which is how the owner found this. The phone and the Mac share a
 * network (wifi or the phone's own hotspot), so the Mac's LAN address is the one host
 * that works from both. Resolved at startup; a network change is picked up by the
 * restart we do anyway. Production never reaches this, APP_URL or Railway's domain
 * takes precedence.
 *
 * ⚠️ `node:os` is imported STATICALLY, and that is the whole point. This first shipped
 * as a lazy `require("node:os")` inside the try, and the package is `"type": "module"`,
 * so under the ESM loader `require` is not defined at all. Every call threw
 * ReferenceError, the bare catch swallowed it, and the function returned the very
 * "localhost" it exists to avoid: the fix looked applied, typechecked, and did nothing.
 * It only appeared to work when probed with `tsx -e`, which compiles to CJS.
 */
function devBaseUrl(port = 3000): string {
  try {
    for (const addrs of Object.values(networkInterfaces())) {
      for (const a of addrs ?? []) {
        if (a.family === "IPv4" && !a.internal && a.address) return `http://${a.address}:${port}`;
      }
    }
  } catch { /* no interfaces readable — fall through to localhost */ }
  return `http://localhost:${port}`;
}

/**
 * The first of these that is actually set to something. NOT `??`.
 *
 * `??` only falls through on null and undefined, so `APP_URL=""`, which is what an
 * emptied field in a deploy dashboard produces, WINS, and every document link the owner
 * is handed is built on an empty base. Whitespace counts as empty here for the same
 * reason.
 */
const firstSet = (...vals: Array<string | undefined>): string =>
  vals.map((v) => (v ?? "").trim()).find((v) => v.length > 0) ?? "";

/**
 * Where the product actually lives, for a link a PERSON will open.
 *
 * ⚠️ A LAN address must never reach production. `devBaseUrl()` answers with this
 * machine's own IPv4, `http://10.250.4.7:3000` inside a container, which is correct on
 * a laptop (the phone and the Mac share a network) and catastrophic anywhere else. Both
 * halves of that resolution are env-driven, so a missing RAILWAY_PUBLIC_DOMAIN on a service
 * with a custom domain silently handed owners links to the container's private address.
 * Every document link opened on one of those was a dead page, which read as the
 * DOCUMENT being empty rather than the link being wrong.
 *
 * So production stops at a known public host instead of guessing. APP_URL still overrides
 * everything, which is how a staging deploy names itself.
 */
const PROD_APP_URL = `http://localhost:${process.env.PORT || "3000"}`;

/** Where files are kept: on this machine's disk ("local"), or in the hosted storage service ("supabase"). */
function fileStorageMode(): "local" | "supabase" {
  const v = (process.env.FILE_STORAGE ?? "").trim().toLowerCase();
  if (v === "local" || v === "supabase") return v;
  return (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim() ? "supabase" : "local";
}
/** This server's own address, for the links to files kept on its disk. */
function localBase(): string {
  return firstSet(process.env.APP_URL, process.env.PUBLIC_URL, `http://localhost:${process.env.PORT || "3000"}`).replace(/\/+$/, ""); // parse-only: a trailing slash on an address
}

export const ENV = {
  jwtSecret: process.env.JWT_SECRET ?? "dev-secret-change-in-production",
  databaseUrl: process.env.DATABASE_URL ?? "",
  isProduction: process.env.NODE_ENV === "production",
  // Public base URL. Only ever used as the LAST-RESORT base for Twilio callback
  // URLs (the live multi-turn URL is derived from the request host, see
  // server/twilio.ts), so it rarely matters. Resolution order: explicit
  // PUBLIC_URL → Railway's auto-injected RAILWAY_PUBLIC_DOMAIN (so the deployed
  // app needs ZERO manual config and no ngrok) → localhost for local dev.
  publicUrl: firstSet(
    process.env.PUBLIC_URL,
    process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "",
    process.env.NODE_ENV === "production" ? PROD_APP_URL : "http://localhost:3000",
  ),

  // User-facing base URL for links we put in EMAILS / share (co-marketing invite
  // landing, etc.). Deliberately SEPARATE from publicUrl: publicUrl may be pointed
  // at an ngrok domain for Twilio voice webhooks, and we must NEVER send owners a
  // link to that. Resolution: explicit APP_URL → Railway's auto domain → localhost.
  // (Intentionally does NOT read PUBLIC_URL, so a Twilio ngrok value can't leak in.)
  appUrl: firstSet(
    process.env.APP_URL,
    process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "",
    // The LAN address is a DEVELOPMENT answer and only ever a development answer.
    // On the port this app listens on (index.ts: PORT, else 3000), never a fixed 3000 (R1 round 2 item 7: the owner's app on 3200 handed
    // out links to :3000, where nothing answers).
    process.env.NODE_ENV === "production" ? PROD_APP_URL : devBaseUrl(parseInt(process.env.PORT || "3000")),
  ),

  // ── Model calls ───────────────────────────────────────────────────────────
  // Every words model call goes to Claude through its own service (ANTHROPIC_API_KEY,
  // server/_core/llm.ts); the model is named by job in server/_core/models.ts. LLM_API_URL,
  // LLM_API_KEY and LLM_MODEL are retired (settings.ts DEAD). ORCHESTRATOR_MODEL: the brain's
  // Claude model when CHAT_ROUTER_MODEL is unset, also read by the research brief and run report.
  orchestratorModel: process.env.ORCHESTRATOR_MODEL ?? "",
  // ORCHESTRATOR_PLANNER and ORCHESTRATOR_PROPOSE went with the old planner (Improvement 35).

  // MEMORY_AUTOCAPTURE and MEMORY_COMPACT_THRESHOLD went with the old planner's background
  // fact capture (Improvement 35); facts said in passing come in the answer's own note.

  // ── Google Maps / Places ──────────────────────────────────────────────────
  // A direct Google Maps Platform key (GOOGLE_MAPS_API_KEY) hits Google directly.
  // Otherwise the Forge proxy is used. When neither is set, map.ts returns demo data.
  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY ?? "",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",

  // ── Google Business Profile OAuth ─────────────────────────────────────────
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",

  // ── Paid Ads: real launch into the owner's OWN Meta/Google ad account ──────
  // ALL UNSET until the founder completes the one-time platform app review
  // (Meta: Business Verification → Advanced Access for ads_management → App Review.
  //  Google: Manager/MCC → developer-token Basic access → OAuth consent verification).
  // The launch CODE is identical before/after approval, approval is a permission flip
  // on their side, so shipping = paste these + turn PAID_ADS_LIVE on. Never log values.
  metaAppId: process.env.META_APP_ID ?? "",
  metaAppSecret: process.env.META_APP_SECRET ?? "",
  metaLoginConfigId: process.env.META_LOGIN_CONFIG_ID ?? "", // Facebook Login for Business config
  metaRedirectUri: process.env.META_REDIRECT_URI ?? "",
  metaApiVersion: process.env.META_API_VERSION ?? "v21.0",
  googleAdsDeveloperToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "",
  googleAdsClientId: process.env.GOOGLE_ADS_CLIENT_ID ?? "",
  googleAdsClientSecret: process.env.GOOGLE_ADS_CLIENT_SECRET ?? "",
  googleAdsLoginCustomerId: process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? "", // MCC id
  googleAdsRedirectUri: process.env.GOOGLE_ADS_REDIRECT_URI ?? "",
  // Master gate. OFF = the public "Connect ad account" button is hidden and every
  // launch runs in DRY-RUN (payloads built + returned, nothing hits the platform).
  paidAdsLive: (process.env.PAID_ADS_LIVE ?? "off").toLowerCase() === "on",

  // ── GEO visibility engines (each probed live; gated on its own key) ────────
  // Gemini falls back to LLM_API_KEY when it's a Google key, so a single Gemini
  // key can power both the main brain and Google-AI visibility.
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  openaiApiKey: process.env.OPENAI_API_KEY ?? "",
  // The team alarm for a failed embeddings call (retrieval/embeddings.ts failureAlarm). Muted unless "on" (the owner 10-28:
  // muted until he sets the new OpenAI key; he sets EMBEDDINGS_ALARM=on in Railway with it). Muted, the log line still says it.
  embeddingsAlarmOn: (process.env.EMBEDDINGS_ALARM ?? "").toLowerCase() === "on",
  perplexityApiKey: process.env.PERPLEXITY_API_KEY ?? "",
  // Fourth research index. Unset is a supported state: web research falls back to the other
  // three engines, which is exactly how it behaved before this key existed.
  tavilyApiKey: process.env.TAVILY_API_KEY ?? "",
  // Free key, created by hand at eventbrite.com -> Developer Links -> API Keys.
  // Unset is a supported state: the market feed runs news-only until it exists.
  eventbriteApiKey: process.env.EVENTBRITE_API_KEY ?? "",

  // ── Social publishing (managed connector) ─────────────────────────────────
  // Optional. When set, social posts AUTO-PUBLISH through a managed connector that
  // already holds the Meta/TikTok/YouTube/X app approvals, so Instagram/Facebook
  // posting works without us owning app review. Without it, posts fall back to
  // ASSISTED mode (drafted + flagged `manual_required` for a human to publish).
  //
  // Provider is Zernio, formerly "Late" (getlate.dev), rebranded 2026; same company,
  // same servers, and existing keys work on both domains. Chosen in
  // docs/social-media-connectors-review.md. LATE_API_KEY is accepted as an alias so a
  // key issued under the old brand still works. AYRSHARE_* is kept as a last alias
  // so an existing deployment doesn't break, same precedent as RESEND_* ?? SENDGRID_*.
  //
  // ⚠️ PLACEHOLDER-SAFE: these are read through `envValue()`, which treats "0",
  // "false", "off", "none", "todo" and "changeme" as UNSET. Railway variables are
  // often pre-created with a dummy value before the real key arrives, and a naive
  // truthiness check would read "0" as configured (`!!"0" === true` in JS) and try
  // to publish with a bogus credential, turning "not set up yet" into a stream of
  // failed posts. Unset means assisted mode, which is the safe, honest behaviour.
  socialConnectorKey: envValue(
    process.env.ZERNIO_API_KEY ?? process.env.LATE_API_KEY ?? process.env.SOCIAL_CONNECTOR_API_KEY ?? process.env.AYRSHARE_API_KEY,
  ),
  socialConnectorUrl: envValue(process.env.ZERNIO_API_URL ?? process.env.LATE_API_URL ?? process.env.SOCIAL_CONNECTOR_BASE_URL)
    || "https://zernio.com/api/v1",
  // Signing secret for Zernio's webhooks (post published/failed, account disconnected).
  // Unset → the route stays mounted but rejects every delivery, so we never trust an
  // unverified POST. Same posture as the Resend webhook.
  socialConnectorWebhookSecret: envValue(process.env.ZERNIO_WEBHOOK_SECRET ?? process.env.LATE_WEBHOOK_SECRET),
  // Kill switch. Set to "false"/"off"/"0" to force every business back to assisted
  // mode instantly, no deploy, no code change, if the connector misbehaves or
  // costs spike. Defaults ON so setting a key is all that's needed to go live.
  // parse-only: reads a boolean-ish env switch
  socialConnectorEnabled: !/^(false|off|0|no)$/i.test((process.env.SOCIAL_CONNECTOR_ENABLED ?? "").trim()),

  // ── Twilio ────────────────────────────────────────────────────────────────
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN ?? "",
  twilioPhoneNumber: process.env.TWILIO_PHONE_NUMBER ?? "",
  // DEMO ONLY: when set, a DIRECT call to our shared Twilio number (no call
  // forwarding) is answered AS this business, so the receptionist can be demoed
  // by just dialing the number, with no one having to forward a real line.
  // Forwarded calls still route normally by ForwardedFrom. Leave UNSET in normal
  // production. See resolveBusinessFromInboundCall.
  demoBusinessId: process.env.DEMO_BUSINESS_ID ?? "",

  // ── Email (Resend) ────────────────────────────────────────────────────────
  // Switched from SendGrid → Resend (domain already verified there). The from
  // address MUST be on the Resend-verified domain. Falls back to the SendGrid
  // from-email for continuity if RESEND_FROM_EMAIL isn't set.
  resendApiKey: process.env.RESEND_API_KEY ?? "",
  resendFromEmail: process.env.RESEND_FROM_EMAIL ?? process.env.SENDGRID_FROM_EMAIL ?? "hello@example.com",
  // Svix signing secret for the Resend webhook (open/click events). Set it in the
  // Resend dashboard when adding the endpoint. UNSET → the route stays mounted but
  // rejects every delivery, so we never trust an unverified POST.
  resendWebhookSecret: process.env.RESEND_WEBHOOK_SECRET ?? "",
  /** Email in (customer support push 3): the signing secret of the Resend webhook for
   *  email.received, and the domain whose MX points at Resend. Either unset: inert. */
  resendInboundSecret: process.env.RESEND_INBOUND_SECRET ?? "",
  inboundEmailDomain: (process.env.INBOUND_EMAIL_DOMAIN ?? "").trim().toLowerCase(),

  // ── SendGrid (legacy, kept so old env doesn't break; Resend is primary) ────
  sendgridApiKey: process.env.SENDGRID_API_KEY ?? "",
  sendgridFromEmail: process.env.SENDGRID_FROM_EMAIL ?? "hi@example.com",

  // Where "Talk to a human" requests from the website support chat are emailed
  // (no admin dashboard is staffed yet). Set to whoever should pick these up
  // (e.g. owner@example.com). Falls back to the SendGrid from-address so the
  // handoff is never silently dropped. Replace per preference; future = an inbox UI.
  supportEscalationEmail: process.env.SUPPORT_ESCALATION_EMAIL ?? "",

  // ── Supabase Storage (object storage: generated images + uploaded docs) ─────
  // Direct REST access to Supabase Storage (replaces the dead Manus Forge S3).
  // SUPABASE_URL is derived from the project ref in DATABASE_URL when not set.
  // The service-role key is a backend-only secret, NEVER expose it to the client.
  // Generated images → PUBLIC image bucket; uploaded docs → PRIVATE docs bucket.
  // FILE_STORAGE=local (the default when no storage key is set) keeps every file on this machine's disk instead, under
  // FILE_STORAGE_DIR, and serves it from this server's own /files address (server/_core/localFiles.ts). The address has the
  // same shape as the hosted service's, so the code that recognises "one of our own files" by its prefix needs no second path.
  fileStorage: fileStorageMode(),
  fileStorageDir: (process.env.FILE_STORAGE_DIR ?? "").trim() || "data/files",
  supabaseUrl: fileStorageMode() === "local" ? `${localBase()}/files` : (process.env.SUPABASE_URL ?? deriveSupabaseUrl()),
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  supabaseImageBucket: process.env.SUPABASE_IMAGE_BUCKET ?? "generated-images",
  supabaseDocsBucket: process.env.SUPABASE_DOCS_BUCKET ?? "business-documents",
  // Owner-uploaded media (brand photos + videos) → PUBLIC bucket. Used by the Media
  // Library and as microsite/social/content source. Only the URL is stored in the DB.
  supabaseMediaBucket: process.env.SUPABASE_MEDIA_BUCKET ?? "business-media",
};

/** Meta/Google ad credentials present? (Independent, one platform can be live first.) */
export const isMetaAdsConfigured = (): boolean => !!ENV.metaAppId && !!ENV.metaAppSecret;
export const isGoogleAdsConfigured = (): boolean =>
  !!ENV.googleAdsClientId && !!ENV.googleAdsClientSecret && !!ENV.googleAdsDeveloperToken;
/** A launch only hits the real platform when the gate is ON *and* that platform is keyed.
 *  Otherwise it DRY-RUNS: we build the exact payloads and return them, sending nothing. */
export const adsDryRun = (platform: "meta" | "google"): boolean =>
  !ENV.paidAdsLive || !(platform === "meta" ? isMetaAdsConfigured() : isGoogleAdsConfigured());
