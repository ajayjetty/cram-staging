# Auth, Onboarding, Settings, Billing

Back to [index](README.md). Related: [infra.md](infra.md).

> **Single-tenancy:** exactly **one business per user** (`getBusinessByUserId`; all writes scoped by userId/businessId).

---

## Auth, email/password, JWT cookie
- **What it does:** Signup/login/logout/session via bcrypt + a JWT in an httpOnly cookie. No OAuth for *app* login (Google OAuth is separate, GMB-only).
- **UI:** `client/src/pages/SignUp.tsx` (→ `/onboarding`), `SignIn.tsx` (→ `/dashboard` or `/super-admin`). `useAuth` hook (module-level cache), `ProtectedRoute` (redirects to `/signin?return=<path>`).
- **REST** (`server/_core/auth.ts`): `POST /api/auth/signup` (`:34`, min 8-char pw, 409 on dupe, `bcrypt.hash(pw,12)`), `login` (`:79`), `logout` (`:232`), `GET /api/auth/me` (`:240`, returns user or `null`, never 401).
- **JWT:** `jose` HS256, `TOKEN_TTL="30d"`, secret `JWT_SECRET`. Cookie `app_session_id` (`shared/const.ts:1`); options `server/_core/cookies.ts:20`, `httpOnly`, `sameSite: isSecure?"none":"lax"`, `secure: isSecure`.
- **tRPC procedures** (`server/_core/trpc.ts`): `publicProcedure`, `protectedProcedure` (`UNAUTHORIZED "Please login (10001)"`), `adminProcedure` (role `admin`). `superAdminProcedure` is **not centralized**, redefined identically in `superAdmin.ts`, `socialPosts.ts`, `tasks.ts`, `activityLogs.ts` (checks `isSuperAdmin`).
- **Admin REST:** `POST /api/auth/impersonate` (`:120`, 1-hr cookie), `admin/change-password` (`:152`), `admin/pause-account` (`:177`, flips `users.subscriptionStatus` + `businesses.status`), `DELETE admin/delete-account` (`:206`, refuses self-delete).
- **Gotchas:** On local **HTTP**, `SameSite=None` cookies get dropped → cookies.ts uses `Lax` on HTTP deliberately. `me` swallows errors → null. `adminProcedure` (role) vs `superAdminProcedure` (flag) are distinct authz layers. Admin guard logic is duplicated inline per handler.

## Onboarding, 7-step wizard
- **What it does:** Guided setup: Google-Places autofill → confirm details (email required) → goals → tools → tone/radius/channels/languages → AI 30-day strategy → start trial.
- **UI:** `client/src/pages/Onboarding.tsx` (`/onboarding`, `TOTAL_STEPS=7`). Resumes from `onboardingStep`; bounces to `/dashboard` if `onboardingCompletedAt` (unless `?redo=1`).
- **tRPC** (`onboarding`, `routers.ts:3428`): `placesConfigured`, `searchBusiness`, `getPlaceDetails`, `saveProfile` (upserts one business per user), `generateStrategy` (LLM → 6 `TOOL_KEYS`, fallback items), `getStrategy`/`addStrategyItem`/`setItemStatus`, `complete` (requires valid `biz.email`, sets `onboardingCompletedAt`).
- **APIs:** `GOOGLE_MAPS_API_KEY` (`server/places.ts`, autocomplete/details/textsearch; `industryFromTypes`/`verticalFromTypes` map Google types → enum); LLM.
- **Gotchas:** Places failures never hard-fail (resolvers catch → `[]`/`null`, user types manually). **Trial (14 days) is set at user creation** (`db.ts:143`), not at `complete`, signup starts the clock. Industry normalized to a fixed enum (unknown → `other`).

## Settings
- **UI:** `client/src/pages/Settings.tsx`, form hydrates once (`hydrated` ref guards against background refetch clobbering unsaved edits).
- **tRPC** (`business`, `routers.ts:3427`): `getMine`, `update` (`:1449`, name/industry/website/phone/email(validated)/address/knowledgeBase + [Brand Kit](brand-kit.md) fields + receptionist persona + `twilioNumber`), `enrichDescription` (`:1500`, see [geo-seo.md](geo-seo.md)), `listDocuments`/`addDocument` (see [receptionist.md](receptionist.md)).
- **Validations:** email must be valid when provided (can't be cleared); phone can't be the shared receptionist number; `humanHandoffPhone` must differ from the effective business phone.

## Billing, Stripe ($99/mo)
- **What it does:** Single-plan subscription via Stripe Checkout; webhook flips `users.subscriptionStatus`.
- **UI:** `client/src/pages/Pricing.tsx` → POST `/api/stripe/checkout` → opens `data.url`.
- **REST:** `POST /api/stripe/checkout` (`index.ts:107`, auth from **cookie** not body → `createCheckoutSession`), `POST /api/stripe/webhook` (`index.ts:50`, `express.raw` **before** json middleware).
- **Files:** `server/stripe.ts`, `createCheckoutSession` (`:17`, inline `price_data` $9900/mo, `success_url=/dashboard?subscribed=1`), `handleStripeWebhook` (`:87`, verifies `STRIPE_WEBHOOK_SECRET`; handles `checkout.session.completed` + `customer.subscription.updated/deleted`). `server/products.ts` (`PRODUCTS.aiCrew`, `STRIPE_PRICE_ID` currently unused, price is inline).
- **APIs:** `STRIPE_SECRET_KEY` (test), `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` (optional/unused).
- **Trial enforcement:** ⚠️ **soft/client-side only.** `TrialBanner.tsx` shows a reminder/`trial ended` banner; there is **no server-side gate** blocking tRPC after expiry (nothing checks `trialEndsAt` in `trpc.ts`/routers). See [[trial-enforcement-pending]].
- **Gotchas:** Webhook MUST be mounted before `express.json` (raw body for signature). Checkout identity from the session cookie, never client body. Two different Stripe API versions across files (`stripe.ts` `2026-04-22.dahlia` vs `superAdmin.ts` `2025-04-30.basil`).
