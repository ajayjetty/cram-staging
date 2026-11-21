# Infrastructure, DB, storage, image-gen, LLM, email, bootstrap

Back to [index](README.md). For the **verified env table**, see [README](README.md).

---

## Database, Drizzle over Supabase Postgres (postgres.js)
- **File:** `server/db.ts` (`getDb:88`). Lazy singleton.
- **Config:** `postgres(url, { ssl, prepare: isLocal, max: isLocal?10:5, idle_timeout: 20 })`. SSL `"require"` for remote unless `DATABASE_SSL==="false"`.
- **`prepare:false`** for remote/Supabase, avoids "cached plan must not change result type" after `db:push` on pooled connections.
- **Env:** `DATABASE_URL`, `DATABASE_SSL`.
- ⚠️ **Gotchas (documented in-file):** Supabase **session pooler (:5432)** free tier has a **15-client cap**; prod + a concurrent local dev share it, so `max:5` + `idle_timeout:20` keeps them under 15 (previously `max:10` each → 20 collisions → `EMAXCONNSESSION` → random "Failed query" toasts). Scale fix: point `DATABASE_URL` at the **transaction pooler (:6543)**, higher limit, compatible since queries are already unprepared. Greenfield, `pnpm db:push`, no migration files. Every helper no-ops if DB unconfigured.

## Object storage, Supabase Storage REST
- **File:** `server/storage.ts` (`storagePut:48`, `storageGetSignedUrl:89`). Raw REST, no SDK.
- **Buckets:** `SUPABASE_IMAGE_BUCKET` (default `generated-images`, **public**) for generated/brand images; `SUPABASE_DOCS_BUCKET` (default `business-documents`, **private**, signed URLs) for uploaded docs.
- **Env:** `SUPABASE_URL` (**derived** from `DATABASE_URL` project ref via `env.ts:2 deriveSupabaseUrl` when unset), `SUPABASE_SERVICE_ROLE_KEY` (backend-only, never sent to client).
- **Gotcha:** `appendHashSuffix` adds an 8-char suffix so re-uploading a filename never collides. Also served via `storageProxy` (`_core/storageProxy.ts`).

## Image generation & editing, Google Imagen + Gemini
- **File:** `server/_core/imageGeneration.ts`.
- `generateImage` (`:22`), Imagen 4 `:predict` (`IMAGE_MODEL` default `imagen-4.0-generate-001`), 1:1. `editImage` (`:66`), Gemini image model ("nano banana", `IMAGE_EDIT_MODEL` default `gemini-2.5-flash-image`), image+text→image. `persistImage` (`:126`) → `storagePut` else inline `data:` URI fallback.
- **Env:** `GEMINI_API_KEY` (required, **throws** if missing), `IMAGE_MODEL`, `IMAGE_EDIT_MODEL`. Header `x-goog-api-key`. ✅ **Verified working** (see [README](README.md)).
- **Gotcha:** Gemini responses use both `inlineData` and `inline_data` casings, code checks both.

## LLM invocation, `server/_core/llm.ts` (`invokeLLM:372`)
- **What it does:** Provider-agnostic OpenAI-compatible chat completions with retry/backoff, provider fallback, and a keyless demo/mock mode.
- **URL resolution** (`:219`): full `/chat/completions`, `/openai` base, or bare host → `/v1/chat/completions`. Default base `https://forge.manus.im`.
- **Retries:** `MAX_ATTEMPTS=5`, backoff 400ms·2^n; transient `{408,429,500,502,503,504}`. 429 with a fallback → switch provider.
- **Fallback:** `LLM_FALLBACK_API_URL/_KEY/_MODEL`; only when the caller didn't pin `apiUrl`.
- ⚠️ **`response_format` quirk:** some free providers (GPT-OSS/OpenRouter) return **empty content whenever `response_format` is set** (output stuck in `reasoning`). On empty content + response_format → drops response_format and retries; structured callers parse JSON from content themselves. The orchestrator routing call *does* force `json_object`; `classifyDomainFit` and receptionist pass none.
- **`max_tokens`** default 4096 (Groq counts requested max vs TPM). `thinking` only when `LLM_THINKING_BUDGET>0`.
- **Demo/mock mode** (`isLlmDemoMode`, `env.ts:107`): no key → `mockInvoke` returns believable prose / schema-shaped JSON so all AI features work keyless.
- **Env:** `LLM_API_URL`/`LLM_API_KEY`/`LLM_MODEL` (env.ts **default** `gemini-2.5-flash`, but `.env` sets **`gpt-4o-mini`**, the live value), `LLM_FALLBACK_*`, `BUILT_IN_FORGE_API_URL/_KEY`, `LLM_THINKING_BUDGET`.
- **Gotcha:** Per-call `model`/`apiUrl`/`apiKey` override lets one feature (the receptionist, on OpenAI gpt-4o-mini) pin a different model, which disables fallback for that call.

## Email, `server/sendgrid.ts` (**Resend**)
- File named `sendgrid.ts` and `isSendGridConfigured()` for import stability, but it uses **Resend** REST (logs `[Resend]`). `sendEmail` (`:25`), `personalizeEmail` (`:97`).
- **Env:** `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (env.ts default → `SENDGRID_FROM_EMAIL` → a fallback address). Legacy `SENDGRID_API_KEY`/`SENDGRID_FROM_EMAIL` still referenced. See [marketing.md](marketing.md) for from/reply rules.

## Environment config, `server/_core/env.ts`
- All keys read here into `ENV`. Notable **derived** values: `deriveSupabaseUrl()` parses the project ref from `DATABASE_URL`; `appUrl` resolves explicit `APP_URL` → Railway domain → localhost and **deliberately never reads `PUBLIC_URL`** (so a Twilio ngrok host can't leak into owner-facing email/invite links, `publicUrl` is only for Twilio webhooks).
- Helpers: `isLlmDemoMode()`, `isMapsDemoMode()`.

## Server bootstrap & route order, `server/_core/index.ts`
Registration order is **load-bearing**:
1. `POST /api/stripe/webhook` with `express.raw`, **before** `express.json` (raw body for signature).
2. `express.json({limit:"50mb"})` + urlencoded + `cookieParser`.
3. storage proxy, auth routes, GMB OAuth (`/api/auth/google/*`), connectors.
4. `GET /api/social-image/:id`, cookie-scoped image streamer (serves data-URI images as tiny URLs).
5. Twilio voice/sms webhooks; `POST /api/stripe/checkout`.
6. CORS for `/api/trpc`, `Access-Control-Allow-Origin:*`, **credential-less** (for the cross-origin Web Assistant widget).
7. tRPC at `/api/trpc`.
8. **Public server-rendered routes BEFORE the SPA catch-all:** microsite (`/s/:slug`), print (`/print/:id`), review-media, so crawlers get real HTML/meta/JSON-LD, not the React shell.
9. Vite (dev) / `serveStatic` (prod) SPA fallback.
- **Port:** `findAvailablePort` scans `PORT`(default 3000)..+20. `import "dotenv/config"` is the first line.
- ⚠️ **Dev has NO server hot-reload**, dev script is plain `tsx server/_core/index.ts` (not `tsx watch`). **Restart after any `server/` edit** (client hot-reloads via Vite).
