# Microsites, SEO/AI-search landing pages

Back to [index](README.md). Related: [brand-kit.md](brand-kit.md), [paid-ads.md](paid-ads.md).

AI-written landing pages that publish to a live server-rendered URL `/s/:slug`, optimized for Google SEO + AI-search. Templates: **event, neighborhood, seasonal, persona, post_event**.

---

## Microsite generation + publishing
- **What it does:** LLM writes `targetKeyword`, `metaDescription`, hero headline/subhead, CTA, and 3–6 body sections into a `microsites` row (status `draft`); owner publishes to `/s/:slug`.
- **UI entry:** `client/src/pages/Microsites.tsx`, "New landing page" card (template `<select>` + title + optional extra details) → "Generate page" (`Microsites.tsx:54-72`); Publish/Unpublish/Delete/Responses per card. Also via the command bar (`create_microsite`), see [command-bar-orchestrator.md](command-bar-orchestrator.md).
- **tRPC procedures:** `microsites.list` (with per-site `leadCount`), `get`, `leads`, `create`, `publish`, `unpublish`, `remove`, `generateFromEvent` (`server/routers/microsites.ts:113-203`).
- **Public routes:** `GET /s/:slug`, `POST /s/:slug/register` (`server/micrositePublic.ts:44`, `:16`).
- **Server files:**
  - `server/routers/microsites.ts:41-84`, `generateContent` (LLM → structured page).
  - `server/routers/microsites.ts:89-111`, `generateMicrosite` (orchestrator-shared).
  - `server/routers/microsites.ts:24-32`, `slugify` / `uniqueSlug` (nanoid suffix on collision).
  - `server/micrositePublic.ts:44-156`, public render.
  - `drizzle/schema.ts:658-678`, `microsites` table.
- **Flow (create):** `microsites.create` → `generateContent` (SEO + AI-search prompt) → `uniqueSlug(${biz.name}-${title})` → `createMicrosite({... status:"draft"})`. `publish` sets `status:"published"` + `publishedAt`.
- **Flow (public `/s/:slug`):**
  1. `getPublishedMicrositeBySlug` (404 if not published) → `getBusinessById` → `incrementMicrositeViews`.
  2. **Brand Kit at render:** hero `photo` = `biz.brandPhotos[0]` → else `biz.googlePhotoUrl`; `logo` = `biz.logoUrl`; colors from `brandColorPrimary/Secondary` (defaults `#4f46e5`/`#7c3aed`).
  3. Emits SEO meta + canonical + OpenGraph + Twitter + JSON-LD `LocalBusiness`.
  4. Hero (logo, badge, headline, subhead, CTA, call button) + section cards + lead form.
- **External APIs:** LLM via `invokeLLM`; Google Fonts (Sora/Inter); no image API (reuses the stored brand/Google photo URL).
- **Gotchas:**
  - Microsites store **no** own image/color, they read the **live Brand Kit at render**, so changing the kit changes every published page instantly.
  - Slug is globally unique; collisions append `-${nanoid(5)}`.
  - `list` computes `leadCount` by scanning all business leads in memory (O(leads) per call).
  - Draft `/s/:slug` → 404 (only published renders).

## Lead capture (microsite form)
- **What it does:** Form POST inserts a `leads` row (`source: "landing_page"`, `micrositeId` set) + owner feed/bell notification; redirects with a success banner.
- **Public route:** `POST /s/:slug/register` (`server/micrositePublic.ts:16-42`). Owner views via the "Responses" modal (`microsites.leads`).
- **Flow:** resolve published site → sanitize name/email/phone → `insertLead` (if any field present) → `insertFeedItem` (`lead_captured`, link `/microsites`) → redirect `?registered=1#register`.
- **Gotchas:** No CAPTCHA/rate-limit (spam-open); HTML `required` on name only, server accepts any single field; feed-insert failure is swallowed.
