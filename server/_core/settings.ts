/**
 * EVERY SETTING THE SERVER READS, IN ONE LIST, CHECKED AT START (Improvement 42).
 *
 * What was wrong: about 140 setting names were read across fifty files and none was checked
 * when the server started. A misspelt name, a missing key or a value the code does not accept
 * was found out when a customer hit it. Two names were still set in production long after the
 * code stopped reading them, and the sign-in secret was doing three other jobs.
 *
 * Now each name is here once, with what it is for and what a valid value looks like. At start
 * the server says, in plain lines: what is missing that it cannot run without, what is set to a
 * value it will not accept, what is set but no longer read, what is set under a name nothing
 * reads (a likely misspelling), and which jobs still share one secret. It does not refuse to
 * start: a line in the log is safer than a server that is down over an optional key.
 *
 * A test fails when code reads a setting that is not in this list, and when a row here is read
 * nowhere (server/_core/settings.test.ts). This file imports nothing of ours.
 */

export type Kind = "secret" | "address" | "number" | "choice" | "switch" | "text" | "model" | "path" | "list";

export type Setting = {
  name: string;
  kind: Kind;
  /** What it is for, in one line. */
  what: string;
  /** For a choice: the values the code accepts (lower case). */
  choices?: string[];
  /** It must be set in production, or the server cannot do its job. */
  required?: true;
  /** Set by the platform or the test runner, not by us. */
  ambient?: true;
};

const S = (name: string, kind: Kind, what: string, extra: Partial<Setting> = {}): Setting => ({ name, kind, what, ...extra });

export const SETTINGS: Setting[] = [
  // ── The server itself ──
  S("DATABASE_URL", "address", "The Postgres database.", { required: true }),
  S("DATABASE_SSL", "text", "\"false\" turns TLS off for a remote database; anything else leaves it on."),
  S("DB_POOL_MAX", "number", "How many database connections this process may hold (5 remote, 10 local; scripts set 1)."),
  S("JWT_SECRET", "secret", "Signs sign-ins. Changing it signs everyone out.", { required: true }),
  S("LINK_SIGNING_SECRET", "secret", "Signs the links and addresses we hand out (the import address, a site draft, an owner's review link, an off-market acknowledgment, an ad sign-in in flight). Unset, the sign-in secret does it. Setting it changes every such link once."),
  S("AD_TOKEN_ENC_KEY", "secret", "Encrypts stored ad-account tokens. Unset, the sign-in secret does it. Setting it later makes tokens stored before unreadable: the ad accounts are connected again."),
  S("ALLOW_SIGNUP", "choice", "\"on\" lets anyone create an account at the sign-up address.", { choices: ["on", "off"] }),
  S("APP_URL", "address", "Where the app is reached (links in emails and notices)."),
  S("PUBLIC_URL", "address", "The server's public address, for callbacks and document links."),
  S("CONNECTORS_BASE_URL", "address", "The address third-party sign-ins come back to; PUBLIC_URL when unset."),
  S("DEMO_BUSINESS_ID", "number", "The account public demo pages read."),
  S("SCHEDULER_DISABLED", "switch", "Stops the timed jobs in this process."),
  S("JOB_PLACE", "text", "Where this server runs, stamped on the work it leaves on the database; it takes over only work of its own place (fix 1). Unset: a Railway deployment's environment name, else local-<NODE_ENV>."),
  S("MANY_SERVERS", "switch", "Set to 1 on every server once a second one takes requests: only one of them runs the timed jobs (a lease in the database), a Stop pressed on one is checked before each tool on the other, and the answer as it is written goes to the turn's row (Improvement 38)."),
  S("DISABLE_BRIEFING_JOB", "switch", "Stops the morning briefing job."),
  S("BRIEFING_EMAIL_OFF_BIZ", "list", "Accounts (by id) the briefing email is not sent to: test accounts."),
  S("NODE_ENV", "choice", "production, development or test.", { choices: ["production", "development", "test"], ambient: true }),
  S("PORT", "number", "The port to listen on.", { ambient: true }),
  S("TZ", "text", "The process time zone; the server sets UTC itself.", { ambient: true }),
  S("VITEST", "text", "Set by the test runner.", { ambient: true }),
  S("RAILWAY_PUBLIC_DOMAIN", "text", "The host's public name, used when PUBLIC_URL is unset.", { ambient: true }),
  S("RAILWAY_ENVIRONMENT_NAME", "text", "The host's environment name.", { ambient: true }),
  S("RAILWAY_DEPLOYMENT_DRAINING_SECONDS", "number", "How long the host waits for a running turn before it stops the old server.", { ambient: true }),
  S("RAILWAY_GIT_COMMIT_SHA", "text", "The commit this server was built from, shown on the health path.", { ambient: true }),
  S("RAILWAY_DEPLOYMENT_ID", "text", "Set by the host inside a deployment only (never by railway run): the environment's name is a deployment's place.", { ambient: true }),
  S("DEPLOY_HOOK_KEY", "secret", "The key in the address the host calls when a deploy fails, so our team is told (Improvement 41). Unset, that address is off."),

  // ── Reading files ──
  S("UPLOAD_STUCK_MS", "number", "How long a file read may hear nothing from the model before it is taken as stuck, in milliseconds. Unset: 600000 (ten minutes)."),
  S("UPLOAD_FIX_MINUTES_MOST", "number", "The most minutes a file read may spend fixing its own parser. Unset: 12. When it is reached, the best read so far is kept and the file is held for review, and the user is told."),
  S("UPLOAD_FIX_ROUNDS_MOST", "number", "The most fix rounds a file read may take after its first run. Unset: 3. Reached, it ends as the minutes do."),
  S("EMBEDDINGS_ALARM", "choice", "\"on\" tells the team when a search vector call fails. Unset: it is only written to the log.", { choices: ["on", "off"] }),
  S("INDEXNOW_KEY", "secret", "The key for telling search engines a published page changed (IndexNow). Unset: they are not told."),

  // ── Scanning uploads ──
  S("FILE_SCAN_CMD", "text", "A command that scans one file for viruses: it gets the file's path as its last argument, exits 0 when clean and 1 when infected (for example: clamscan --no-summary). Unset: uploads are not scanned."),

  // ── Who may approve a send ──
  S("SEND_APPROVERS", "choice", "Who may say yes to a send: everyone (any signed-in person of the account, the default) or owner (only the account's owner).", { choices: ["everyone", "owner"] }),

  // ── Where files are kept ──
  S("FILE_STORAGE", "choice", "Where uploaded and made files are kept: local (this machine's disk) or supabase (the hosted storage service). Unset: local, unless a storage key is set.", { choices: ["local", "supabase"] }),
  S("FILE_STORAGE_DIR", "path", "The folder for FILE_STORAGE=local. Unset: data/files."),

  // ── The modules ──
  S("CRAM_MODULES", "list", "The modules switched on, by name with commas between: file-reading, form-filling, real-estate, inbox, phone-answering, front-of-house. Unset: file-reading, form-filling and real-estate."),

  // ── The account wall ──
  S("TENANT_RLS", "choice", "The account wall in the database: on (the default when unset), audit (logs what it would change), or off.", { choices: ["on", "audit", "off"] }),
  S("TENANT_UNSCOPED", "choice", "What a query sees when no account was named and nothing said it crosses accounts: nothing (the default when unset; it reads no rows and its writes are refused), log (it runs as before and the caller is written down), or all (as before).", { choices: ["nothing", "log", "all"] }),
  S("TENANT_UNSCOPED_LOG", "text", "A file to write each such caller to, one line each. Unset, they go to the server log."),
  S("MODEL_SPEND_LIMIT_USD", "number", "A hard limit in dollars on model calls by this one process, for a paid test run. Unset: none."),
  S("MODEL_SPEND_RESERVE_USD", "number", "Room kept for the next call under that limit. Unset: 0.10."),
  S("TENANT_RLS_DEBUG", "choice", "\"1\" logs one line for each scoped request.", { choices: ["1", "0"] }),

  // ── The model ──
  S("LLM_CACHE_TTL", "choice", "\"1h\" keeps the stored prompt for an hour instead of five minutes.", { choices: ["1h", "5m"] }),
  S("CHAT_FIXED_CACHE_TTL", "choice", "The chat turn's fixed part (the tools sent up front, the rules and the index): kept an hour unless \"5m\" (the owner, 10-25). The conversation stays five minutes either way.", { choices: ["1h", "5m"] }),
  S("ANTHROPIC_API_KEY", "secret", "Claude's own service: where every words model call goes, the brain and every other (10-05). Unset, the built-in stand-in answers (standInModel.ts): simple lookups only, for a demo."),
  S("MODEL_MODE", "choice", "Which model answers: live (the real one, needs ANTHROPIC_API_KEY) or stand-in (the built-in one, no key). Unset: live when a key is set, else stand-in.", { choices: ["live", "stand-in", "standin", "demo"] }),
  S("GENERAL_MODEL", "model", "The Claude model for calls that name none; the default is in server/_core/models.ts."),
  S("ANTHROPIC_WORKSPACE_ID", "text", "Optional (Bug 374): the Claude workspace a key that is not scoped to one should use. Set, it is sent as the anthropic-workspace-id header on every call to Claude's own service. A key made inside a workspace needs none."),
  S("ORCHESTRATOR_MODEL", "model", "The brain's Claude model when CHAT_ROUTER_MODEL is unset; also the research brief and run report."),
  S("CHAT_ROUTER", "choice", "\"off\" switches the brain off: every turn says so and runs nothing.", { choices: ["on", "1", "true", "off", "0", "false"] }),
  S("CUSTOMER_TEXT_LIVE", "choice", "\"on\" lets a text to one of his customers go on his yes (New feature 92). Off (the default): his yes sends nothing and he is told.", { choices: ["on", "1", "true", "off", "0", "false"] }),
  S("APOLLO_API_KEY", "secret", "Outreach (New feature 91): our Apollo key, for finding new people and their checked work emails. Unset: outreach says it is not set up yet."),
  S("OTEL_EXPORTER_OTLP_ENDPOINT", "address", "Where the chat's OpenTelemetry traces go (Improvement 123): a trace viewer's OTLP address. Unset: none are sent."),
  S("OTEL_EXPORTER_OTLP_HEADERS", "secret", "The trace viewer's key, as its OTLP headers (\"Authorization=Bearer ...\")."),
  S("OTEL_SERVICE_NAME", "text", "The name the traces carry (cram)."),
  S("CHAT_TURN_SECONDS", "number", "How long one chat turn may work before it answers (120). Each model call keeps its own 30-second limit (Improvement 119)."),
  S("REPORT_CODE_READER_MODEL", "model", "The model of a PDF report's one sandbox call: Claude reads the whole report and hands over every space (the big Claude by default, models.ts)."),
  S("REPORT_CODE_READER_MS", "number", "How long a PDF report's sandbox call may take before it is closed and the report is said as not read (720000, twelve minutes)."),
  S("REPORT_READ_MAX_USD", "number", "What one report's read is expected to stay under (4.00); over it our team is told the figure and the read carries on. Never a stop (the owner, 10-07)."),
  S("CHAT_TURN_USD", "number", "The mark one chat turn's model calls are watched against (0.75): past it the turn is logged and our team is told (at most once an hour per account); it is never stopped (Improvement 119; the owner, 10-19)."),
  S("CHAT_HISTORY_WHOLE_TOKENS", "number", "How much of a conversation goes to the model word for word, in estimated tokens (600000): every message until then; past it the running summary covers the oldest messages and the newest stay whole up to it (the owner, 10-19)."),
  S("CHAT_ROUTER_MODEL", "model", "The brain's model."),
  S("CHAT_CONTEXT_TOKENS", "number", "The brain model's context window in tokens (1000000 for Claude Opus 5.5): a file whose whole text does not fit beside the turn goes to the model in its code sandbox, whole (documentLimits.ts)."),
  S("CHAT_ROUTER_EFFORT", "choice", "How hard the brain thinks on Claude's own service.", { choices: ["low", "medium", "high", "xhigh", "max"] }),
  S("CHAT_ROUTER_BIZ", "list", "Emergency only: the accounts the brain answers. Unset is every account."),
  S("UNSAID_SOURCE_NAMES", "list", "Data vendors never named to the owner, comma separated: a chat answer that names one says \"the report\" in its place, and the trace says which. Unset, no answer is checked (the instruction to the model stands either way)."),
  S("CHAT_ROUTER_STRICT", "choice", "\"off\" lets tools take arguments outside their schema.", { choices: ["on", "off"] }),
  S("CHAT_COMPOSE_MODEL", "model", "The model that writes long pieces (pages, posts)."),
  S("SITE_MODEL", "model", "The Claude model that builds websites; CHAT_COMPOSE_MODEL when unset, then the general one."),
  S("WEBSITE_READ_MODEL", "model", "The Claude model that reads a business's whole website into its notes; the default is in server/_core/models.ts."),
  S("CHAT_STREAM", "text", "\"on\" (or a list of account ids): replies arrive word by word."),
  S("MODEL_CAP_USD", "number", "What one account may spend on model calls in one cap period, a month unless MODEL_CAP_PERIOD=day (49)."),
  S("MODEL_CAP_PERIOD", "choice", "What the cap counts over: \"day\" (a Pacific calendar day) or \"month\" (the default).", { choices: ["day", "month"] }),
  S("MODEL_CAP_SCOPE", "choice", "Whose spend the cap counts: \"account\" (each account on its own, the default) or \"platform\" (every account together).", { choices: ["account", "platform"] }),
  S("MODEL_CAP_MODE", "choice", "\"alert\" only tells us at the cap and never stops an account.", { choices: ["alert", "stop"] }),
  S("VISITOR_CHAT_DAILY_USD", "number", "What the website's visitor chat may spend on model calls in one Pacific day (2); past it the visitor is offered a person."),
  S("MODEL_CREDIT_LOW_USD", "number", "We are warned when the model key has less than this left (10)."),
  S("AI_USAGE_OFF", "choice", "\"1\" stops usage rows being written.", { choices: ["1", "0"] }),
  S("GROWTH_LOOP", "choice", "\"on\" runs the growth loop that scores what to do next.", { choices: ["on", "off"] }),
  S("GROWTH_BRAIN", "choice", "\"off\" keeps the growth loop's scoring to arithmetic, with no model call.", { choices: ["on", "off"] }),

  // ── Models and model vendors by job (server/_core/models.ts) ──
  S("GEO_GEMINI_MODEL", "model", "The Google model asked in visibility probes."),
  S("GEO_OPENAI_MODEL", "model", "The OpenAI model asked in visibility probes."),
  S("GEO_PERPLEXITY_MODEL", "model", "The Perplexity model asked in visibility probes."),
  S("RESEARCH_MODEL", "model", "The Perplexity model for web research."),
  S("RESEARCH_OPENAI_MODEL", "model", "The OpenAI model for web research."),
  S("RESEARCH_GEMINI_MODEL", "model", "The Google model for web research."),
  S("RECEPTIONIST_LLM_MODEL", "model", "The phone receptionist's Claude model; the default is in server/_core/models.ts."),
  S("IMAGE_MODEL", "model", "The first-choice picture model."),
  S("IMAGE_GEN_MODEL", "model", "The model that draws when the first is gone."),
  S("IMAGE_EDIT_MODEL", "model", "The model that edits a photo."),
  S("EMBED_MODEL", "model", "The model that turns text into vectors for search."),
  S("TRANSCRIBE_MODEL", "model", "The model that writes down a recording."),
  S("VOICE_NOTE_MODEL", "model", "The model that writes down a voice note from the phone."),
  S("VENDOR_OPENAI_URL", "address", "Reach OpenAI somewhere else."),
  S("VENDOR_PERPLEXITY_URL", "address", "Reach Perplexity somewhere else."),
  S("VENDOR_GEMINI_URL", "address", "Reach Google's models somewhere else."),
  S("OPENAI_API_KEY", "secret", "OpenAI direct: visibility probes, research, the receptionist."),
  S("PERPLEXITY_API_KEY", "secret", "Perplexity: visibility probes and research."),
  S("GEMINI_API_KEY", "secret", "Google's models: pictures, probes, voice notes."),
  S("TAVILY_API_KEY", "secret", "Web search for research."),

  // ── Email, texts, phone ──
  S("RESEND_API_KEY", "secret", "Sends email."),
  S("RESEND_FROM_EMAIL", "text", "The address email goes from when a business has no domain of its own."),
  S("RESEND_WEBHOOK_SECRET", "secret", "Proves a delivery report came from the email provider."),
  S("RESEND_INBOUND_SECRET", "secret", "Proves an inbound email came from the email provider."),
  S("INBOUND_EMAIL_DOMAIN", "text", "The domain accounts' import addresses are on."),
  S("SENDGRID_API_KEY", "secret", "The old name for the email key, still read when RESEND_API_KEY is unset."),
  S("SENDGRID_FROM_EMAIL", "text", "The old name for the from address, still read when RESEND_FROM_EMAIL is unset."),
  S("SUPPORT_EMAIL", "text", "Where a customer's reply to us goes (support@example.com)."),
  S("ENQUIRY_ORIGINS", "list", "The sites whose pages may send the website's contact form from a browser, comma separated (https://www.example.com and https://example.com when unset)."),
  S("SUPPORT_ESCALATION_EMAIL", "text", "Who is told when something needs a person."),
  S("SUPPORT_REPLY_NOTIFY_TO", "text", "Emergency only: send every support-reply notice to this address."),
  S("TWILIO_ACCOUNT_SID", "secret", "Texts and calls: the account."),
  S("TWILIO_AUTH_TOKEN", "secret", "Texts and calls: the key."),
  S("TWILIO_PHONE_NUMBER", "text", "The number texts go from."),
  S("TENANT_OPS_LIVE_SEND", "choice", "Arms held tenant and vendor messages to really send on a yes.", { choices: ["on", "1", "true", "off", "0", "false"] }),

  // ── Files, pictures, documents ──
  S("SUPABASE_URL", "address", "Storage; worked out from DATABASE_URL when unset."),
  S("SUPABASE_SERVICE_ROLE_KEY", "secret", "The storage key. Unset, files are not stored."),
  S("SUPABASE_IMAGE_BUCKET", "text", "The public bucket for generated pictures."),
  S("SUPABASE_MEDIA_BUCKET", "text", "The public bucket for a business's photos and videos."),
  S("SUPABASE_DOCS_BUCKET", "text", "The private bucket for documents."),
  S("PDF_EXPORT_DISABLED", "choice", "\"1\" turns PDF making off on this server.", { choices: ["1", "0"] }),
  S("PUPPETEER_EXECUTABLE_PATH", "path", "The browser that makes PDFs, when the host supplies its own."),
  S("GOTENBERG_URL", "address", "A service that turns Word files into PDFs."),
  S("SOFFICE_PATH", "path", "LibreOffice, for the same job on this machine."),
  S("FFMPEG_BIN", "path", "The video tool."),
  S("MEDIA_CLIPPING_ENABLED", "switch", "Lets videos be cut into clips."),
  S("MEDIA_CLIP_CONCURRENCY", "number", "How many clips are cut at once."),
  S("ASSET_EXTRACTION_DISABLED", "switch", "Stops photos being read for captions."),

  // ── Maps, places, public data ──
  S("GOOGLE_MAPS_API_KEY", "secret", "Places and maps."),
  S("CENSUS_API_KEY", "secret", "US Census figures for an area."),
  S("EVENTBRITE_API_KEY", "secret", "Local events."),

  // ── Google profile, ads, social ──
  S("GOOGLE_CLIENT_ID", "secret", "Connecting a Google Business Profile: the app."),
  S("GOOGLE_CLIENT_SECRET", "secret", "Connecting a Google Business Profile: its key."),
  S("GOOGLE_CLOUD_PROJECT_NUMBER", "text", "Choosing files from Google Drive (New feature 85): the Google Cloud project's number, the picker's App ID."),
  S("GOOGLE_PICKER_API_KEY", "secret", "Choosing files from Google Drive (New feature 85): Google's file picker key. Unset: Drive shows as coming."),
  S("GMB_SYNC_DISABLED", "switch", "Stops the Google profile sync."),
  S("GOOGLE_ADS_CLIENT_ID", "secret", "Google Ads: the app."),
  S("GOOGLE_ADS_CLIENT_SECRET", "secret", "Google Ads: its key."),
  S("GOOGLE_ADS_DEVELOPER_TOKEN", "secret", "Google Ads: the developer token."),
  S("GOOGLE_ADS_LOGIN_CUSTOMER_ID", "text", "Google Ads: our manager account."),
  S("GOOGLE_ADS_REDIRECT_URI", "address", "Google Ads: where its sign-in comes back."),
  S("META_APP_ID", "secret", "Facebook and Instagram ads: the app."),
  S("META_APP_SECRET", "secret", "Facebook and Instagram ads: its key."),
  S("META_LOGIN_CONFIG_ID", "text", "Facebook sign-in: the configuration."),
  S("META_REDIRECT_URI", "address", "Facebook sign-in: where it comes back."),
  S("META_API_VERSION", "text", "The Facebook API version."),
  S("PAID_ADS_LIVE", "choice", "\"on\" lets a launched ad really reach the ad platform.", { choices: ["on", "off"] }),
  S("AYRSHARE_API_KEY", "secret", "Posting to social accounts (an older provider)."),
  S("SOCIAL_CONNECTOR_ENABLED", "switch", "Turns the social posting connector on or off."),
  S("SOCIAL_CONNECTOR_BASE_URL", "address", "The social posting connector."),
  S("SOCIAL_CONNECTOR_API_KEY", "secret", "Its key."),
  S("ZERNIO_API_URL", "address", "Social posting provider."),
  S("ZERNIO_API_KEY", "secret", "Its key."),
  S("ZERNIO_WEBHOOK_SECRET", "secret", "Proves its reports came from it."),
  S("LATE_API_URL", "address", "Social posting provider (the earlier name)."),
  S("LATE_API_KEY", "secret", "Its key."),
  S("LATE_WEBHOOK_SECRET", "secret", "Proves its reports came from it."),

  // ── Payments ──
  S("STRIPE_SECRET_KEY", "secret", "Payments."),
  S("STRIPE_WEBHOOK_SECRET", "secret", "Proves a payment report came from Stripe."),

  // ── Switches for parts of the product ──
  S("VIC_DISABLED", "switch", "Stops the sales assistant."),
  S("SIGNALS_DISABLED", "switch", "Stops growth signals being gathered."),
  S("LEARNING_DISABLED", "switch", "Stops what was learned from outcomes being kept."),
  S("REPAIR_APPROVAL_USD", "number", "A vendor's quote over this waits for the owner, for accounts with no limit of their own. Unset: no limit, every quote waits."),
  S("AUTOPILOT_DISABLED", "choice", "\"1\" stops the crew taking plan steps by itself.", { choices: ["1", "0"] }),
  S("AUTOPILOT_STEPS_PER_DAY", "number", "How many plan steps the crew may take for one account in a day (3)."),
  S("SITE_GROWTH", "choice", "\"on\" lets the crew update a hosted site by itself.", { choices: ["on", "off"] }),
  S("SITE_GROWTH_ONLY_BIZ", "list", "Emergency only: the accounts whose sites it may touch. Unset is every account."),
  S("DOMAIN_CHECK_DISABLED", "switch", "Stops the check that a business's sending domain is still verified."),
];

/** Set in production long after the code stopped reading them. Named so they can be removed. */
export const DEAD: Array<{ name: string; why: string }> = [
  { name: "CHAT_ONE_BRAIN", why: "the one tool loop is the only path since Improvement 35" },
  { name: "ORCHESTRATOR_PLANNER", why: "the old planner was removed in Improvement 35" },
  { name: "ORCHESTRATOR_PROPOSE", why: "the old planner was removed in Improvement 35" },
  { name: "CHAT_ONE_LAYER", why: "one layer is the only path since Improvement 121" },
  { name: "CHAT_NO_REGEX", why: "no regex deciding is the only path since Improvement 121" },
  { name: "CHAT_TOOL_AREAS", why: "tool categories are the only path since Improvement 121" },
  { name: "CHAT_COMPOSE", why: "the step that rewrote tool output into a reply was removed in Improvement 121" },
  { name: "CHAT_REWRITE", why: "the rewrite step was removed before Improvement 121" },
  { name: "CHAT_SHORTLIST", why: "the shortlist was removed in Improvement 121" },
  { name: "CHAT_ROUTER_MODEL_FAST", why: "the fast-model tiering was removed in Improvement 121" },
];

/** The sign-in secret a developer machine runs on. It must never be production's. */
export const DEV_SECRET = "dev-secret-change-in-production";

/**
 * The secret that signs the links and addresses we hand out. Its own setting when there is
 * one; else the caller's own secret (the sign-in secret), so nothing changes until the
 * owner sets it. One job, one name (Improvement 42).
 */
export function linkSecret(signIn: string): string {
  return (process.env.LINK_SIGNING_SECRET ?? "").trim() || signIn;
}

// ── The check ────────────────────────────────────────────────────────────────────

type SettingsReport = {
  /** Required and not set: the server cannot do its job. */
  missing: string[];
  /** Set to a value the code will not accept. */
  invalid: Array<{ name: string; why: string }>;
  /** Set, and nothing reads them any more. */
  dead: Array<{ name: string; why: string }>;
  /** Set under a name nothing reads, close to a name something does: a likely misspelling. */
  unknown: Array<{ name: string; near: string | null }>;
  /** Jobs still done by the sign-in secret. */
  shared: string[];
};

const byName = new Map(SETTINGS.map((s) => [s.name, s] as const));

/** How many single-letter edits turn one name into the other, up to `max`. */
function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

/**
 * First words that are ours alone. A set name that starts with one and is read by nothing is
 * worth a line. Vendors' own words (ANTHROPIC, OPENAI, GOOGLE, STRIPE, TWILIO, SUPABASE,
 * PUPPETEER) are left out on purpose: their libraries read settings of their own, such as
 * ANTHROPIC_BASE_URL, that this list does not know and must not call unread.
 */
const OUR_FAMILIES = new Set([
  "CHAT", "LLM", "TENANT", "MODEL", "GEO", "RESEARCH", "VENDOR", "SUPPORT", "GROWTH", "IMAGE", "ORCHESTRATOR", "BRIEFING",
  "AUTOPILOT", "RECEPTIONIST", "SCHEDULER", "INBOUND", "REPAIR", "EMBED", "TRANSCRIBE", "RESEND", "ZERNIO", "GMB", "VIC",
  "SIGNALS", "LEARNING", "CONNECTORS",
]);

function valueProblem(s: Setting, raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (s.kind === "number") return Number.isFinite(Number(v)) ? null : `"${v}" is not a number`;
  if (s.kind === "address") {
    try { new URL(v); return null; } catch { return "it is not a web or database address"; }
  }
  if (s.kind === "choice" && s.choices) {
    // parse-only: a typed setting checked against its own choices
    return s.choices.includes(v.toLowerCase()) ? null : `"${v}" is not one of ${s.choices.join(", ")}`;
  }
  return null;
}

/** What is wrong with the settings as they stand. Pure: pass the environment in. */
function checkSettings(env: Record<string, string | undefined> = process.env): SettingsReport {
  const production = (env.NODE_ENV ?? "").toLowerCase() === "production";
  const set = (name: string) => (env[name] ?? "").trim() !== "";
  const report: SettingsReport = { missing: [], invalid: [], dead: [], unknown: [], shared: [] };

  for (const s of SETTINGS) {
    // The two old names stand in for the model's address and key.
    if (s.required && production && !set(s.name)) report.missing.push(s.name);
    if (set(s.name)) {
      const why = valueProblem(s, env[s.name] ?? "");
      if (why) report.invalid.push({ name: s.name, why });
    }
  }
  if (production && (env.JWT_SECRET ?? "") === DEV_SECRET) report.invalid.push({ name: "JWT_SECRET", why: "it is the developer default, which anyone can read in the code" });

  for (const d of DEAD) if (set(d.name)) report.dead.push(d);

  const dead = new Set(DEAD.map((d) => d.name));
  for (const name of Object.keys(env)) {
    // parse-only: environment variable name format
    if (byName.has(name) || dead.has(name) || !set(name) || !/^[A-Z][A-Z0-9_]*$/.test(name)) continue;
    let near: string | null = null;
    for (const s of SETTINGS) {
      if (s.ambient) continue;
      if (editDistance(name, s.name, 2) <= 2) { near = s.name; break; }
    }
    if (near || OUR_FAMILIES.has(name.split("_")[0])) report.unknown.push({ name, near });
  }

  if (set("JWT_SECRET")) {
    if (!set("LINK_SIGNING_SECRET")) report.shared.push("signing the links and addresses we hand out (LINK_SIGNING_SECRET)");
    if (!set("AD_TOKEN_ENC_KEY")) report.shared.push("encrypting stored ad-account tokens (AD_TOKEN_ENC_KEY)");
  }
  return report;
}

/** The report as the lines the log shows. Empty when there is nothing to say. */
function settingsLines(r: SettingsReport): string[] {
  const out: string[] = [];
  for (const name of r.missing) out.push(`MISSING: ${name} is not set. ${byName.get(name)?.what ?? ""}`.trim());
  for (const i of r.invalid) out.push(`NOT ACCEPTED: ${i.name}: ${i.why}. ${byName.get(i.name)?.what ?? ""}`.trim());
  for (const d of r.dead) out.push(`NO LONGER READ: ${d.name} is set, and ${d.why}. It can be removed.`);
  for (const u of r.unknown) out.push(`NOT READ BY ANYTHING: ${u.name} is set${u.near ? `; did you mean ${u.near}?` : ", and no code reads that name."}`);
  if (r.shared.length) out.push(`ONE SECRET, SEVERAL JOBS: the sign-in secret also does: ${r.shared.join("; ")}. Each has its own setting; read what setting it changes before you do.`);
  return out;
}

/** Said once at start. Never throws and never stops the server. */
export function announceSettings(env: Record<string, string | undefined> = process.env): SettingsReport {
  const report = checkSettings(env);
  const lines = settingsLines(report);
  const serious = report.missing.length + report.invalid.length;
  if (!lines.length) console.log(`[Settings] ${SETTINGS.length} settings known; nothing to report.`);
  else {
    const log = serious ? console.error : console.warn;
    log(`[Settings] ${lines.length} thing${lines.length === 1 ? "" : "s"} to look at:`);
    for (const l of lines) log(`[Settings]   ${l}`);
  }
  return report;
}
