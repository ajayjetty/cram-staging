# Cram, Feature Reference (source of truth)

> **Read this before assuming anything about features or config.** This folder is the
> current, verified map of what Cram does and how each feature flows. It exists
> because older docs (`CLAUDE.md`, hand-written notes) drifted out of date, e.g. they
> claimed the LLM was `gpt-oss`, email was SendGrid, and image-gen keys were missing.
> **None of that was true.** When in doubt, trust this folder and the live `.env`/code
> over prose written earlier.

**Rule:** every feature lists its API dependencies by **env-var name + set/unset status**.
No secret values ever appear here, names only.

---

## ✅ Verified Environment & Integrations
_Checked against `.env` on **2026-07-08**. Values masked/omitted by policy, status only._

| Capability | Status | Env vars (names only) | Notes |
|---|---|---|---|
| **LLM (text)** | ✅ configured | `LLM_MODEL`, `LLM_API_URL`, `LLM_API_KEY` | **`LLM_MODEL = gpt-4o-mini`** via OpenAI-compatible endpoint. `server/_core/llm.ts` `invokeLLM`, OpenAI-compatible, retries, strips `response_format` on the GPT-OSS empty-content quirk. Optional `LLM_FALLBACK_*`, `LLM_THINKING_BUDGET` (not set). |
| **Image generation** | ✅ configured + **verified working** | `GEMINI_API_KEY`, opt. `IMAGE_MODEL`, `IMAGE_EDIT_MODEL` | Google **Imagen 4** (`imagen-4.0-generate-001`) for new images + **Gemini** (`gemini-2.5-flash-image`) for edits. `server/_core/imageGeneration.ts`. A live `:predict` call returned real image bytes (HTTP 200). |
| **Email** | ✅ configured | `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | **Resend** (migrated OFF SendGrid). `server/sendgrid.ts` (name kept, uses Resend). Legacy `SENDGRID_*` referenced in code but NOT the active path. |
| **Object storage** | ✅ configured | `SUPABASE_SERVICE_ROLE_KEY`, opt. `SUPABASE_URL`/`SUPABASE_IMAGE_BUCKET`/`SUPABASE_DOCS_BUCKET` | Supabase Storage, **public** image bucket (generated/uploaded images) + **private** docs bucket (signed URLs). `server/storage.ts`. `SUPABASE_URL` derived from `DATABASE_URL` when unset. |
| **Database** | ✅ configured | `DATABASE_URL` | Supabase Postgres via `postgres.js` (`server/db.ts`). ⚠️ **Session-pooler 15-client cap** → keep pool `max` modest (remote 5). Transaction pooler (`:6543`) is the pending scale fix. Greenfield, `pnpm db:push`, no migration files. |
| **Voice + SMS (Twilio)** | ✅ **fully** configured | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` | Both SID **and** auth token present → **inbound voice AND outbound SMS work** (older notes said SMS wasn't set up, stale). Webhook target = `PUBLIC_URL` (ngrok persistent domain). |
| **GEO engines** | ✅ fully keyed | `OPENAI_API_KEY`, `PERPLEXITY_API_KEY`, `GEMINI_API_KEY` | Multi-engine GEO probes (ChatGPT/OpenAI web search, Perplexity Sonar, Google AI). Platform-level keys (founder-set); owners never see key UI. `server/geoEngines.ts`. |
| **Maps / Places** | ✅ configured | `GOOGLE_MAPS_API_KEY` | Onboarding autofill / Places. |
| **Billing** | ✅ configured (test) | `STRIPE_SECRET_KEY` | Stripe **test** key. `server/stripe.ts`, `server/products.ts`. Trial currently cosmetic (enforcement pending). |
| **Google Business Profile** | ❌ not configured | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Referenced in `env.ts` but not set → GMB OAuth off. |
| **Social auto-publish** | ❌ not configured | `AYRSHARE_API_KEY`, `AYRSHARE_API_URL` | Referenced but not set → social posts are drafted/manual, not auto-published. |
| **Auth** | ✅ configured | `JWT_SECRET` | JWT via `jose`, cookie `app_session_id`. `server/_core/auth.ts`. |
| **Misc** |, | `PUBLIC_URL`, `VITE_PUBLIC_URL`, `DEMO_BUSINESS_ID`, `SUPPORT_ESCALATION_EMAIL`, `NODE_TLS_REJECT_UNAUTHORIZED` | `DEMO_BUSINESS_ID` = fallback business for main Twilio number. `NODE_TLS_REJECT_UNAUTHORIZED` is a **local dev** cert workaround, never set on Railway. |

> To re-verify: `grep -vE '^\s*#|^\s*$' .env | sed -E 's/=.*/= (set)/'` (never print values).

---

## Stack (one line)
React 19 + Vite 7 client (`client/`, tRPC React Query, wouter, Tailwind, shadcn) · Express + tRPC 11 server (`server/`, bootstrap `server/_core/index.ts`) · Drizzle ORM on Supabase Postgres (`drizzle/schema.ts` pg-core) · pnpm · Node 24 · Windows. Dev: `pnpm dev` (= `tsx server/_core/index.ts`, **no hot-reload for server code, restart after `server/` edits**). Serves on `http://localhost:3000`.

## Feature index
| Doc | Covers |
|---|---|
| [command-bar-orchestrator.md](command-bar-orchestrator.md) | The dashboard command bar → orchestrator → sub-agent actions, domain guard, HITL, deep-links |
| [receptionist.md](receptionist.md) | Twilio inbound-voice AI receptionist, persona, handoff, call→CRM/appointment capture |
| [marketing.md](marketing.md) | Email/SMS campaigns, social posts + AI images, co-marketing, offers |
| [reputation.md](reputation.md) | Reviews, AI review replies, review requests, public review wall |
| [design-studio.md](design-studio.md) | Print collateral (flyer/poster/menu/card/tent), hero images, templates |
| [microsites.md](microsites.md) | SEO/AI-search landing pages, lead capture, public render |
| [paid-ads.md](paid-ads.md) | Paid-ads strategy generator, landing-page magnet |
| [brand-kit.md](brand-kit.md) | Logo/colors/photos/style, the shared kit designs + microsites read |
| [geo-seo.md](geo-seo.md) | Multi-engine GEO visibility, website analysis + enrich |
| [web-assistant.md](web-assistant.md) | Embeddable widget, support/sales chat, agent inbox, escalation |
| [crm-loyalty-offers.md](crm-loyalty-offers.md) | Contacts/consent, loyalty punches, vertical (garage) win-back |
| [appointments.md](appointments.md) | Booking, receptionist pending vs dashboard direct, PST/PDT, reminders |
| [tasks-scheduler.md](tasks-scheduler.md) | Task Queue, urgency, the 60s in-process scheduler |
| [auth-onboarding-billing.md](auth-onboarding-billing.md) | Auth/JWT, onboarding wizard, Settings, Stripe billing |
| [infra.md](infra.md) | DB, storage, image-gen, LLM, email, env bootstrap, route order |

## How to keep this current
When you add/change a feature, update its file here **in the same change**. If config
changes (a new key, a model swap), update the **Verified Environment** table above with a
fresh date. Never let this drift, that drift is exactly what this folder fixes.
