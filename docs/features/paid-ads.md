# Paid Ads, strategy generator

Back to [index](README.md). Related: [microsites.md](microsites.md).

AI produces a ready-to-run **paid-ads strategy** (not a launched campaign): campaign name, objective, platforms, audience targeting, creatives, daily budget, duration. The owner runs the ads manually per ad account. A strategy can spawn a matching landing-page "magnet."

---

## AI paid-ads strategy generation
- **What it does:** LLM writes a strategy JSON (platforms, audience, 3–4 creatives, budget, duration); persists an `adStrategies` row (status `draft`). **Nothing is actually launched**, advisory only.
- **UI entry:** `client/src/pages/PaidAds.tsx`, "New paid strategy" card (goal `<select>` + focus + quick-prompt chips) → "Build strategy" (`PaidAds.tsx:46-64`). Also via command bar (`create_ad_plan`, goal picker → "what are you promoting?" → generate).
- **tRPC procedures:** `paidStrategy.list`, `get`, `generate`, `setStatus`, `remove`, `createMagnet` (`server/routers/paidStrategy.ts:91-162`).
- **Server files:**
  - `server/routers/paidStrategy.ts:30-89`, `generateAdStrategy` (orchestrator-shared).
  - `server/routers/paidStrategy.ts:136-161`, `createMagnet`.
  - `drizzle/schema.ts:685-703`, `adStrategies` table.
- **Flow:** `paidStrategy.generate` → `generateAdStrategy(biz, goal, focus)` → LLM prompt (goal, location, service radius, tone) → strict JSON with platforms/audience/creatives/budget/duration (defaults applied on failure) → `createAdStrategy({... status:"draft"})` → feed item (marketer, link `/paid-ads`). Optional `eventId` links an event.
- **Goals:** `foot_traffic | leads | event | awareness`.
- **External APIs:** LLM via `invokeLLM` only, **no ad-platform API** (Google/Meta launch is pending; see `drizzle/schema.ts:680-684`).
- **Gotchas:** `setStatus` (draft/live/archived) is manual bookkeeping, nothing launches. LLM failure → default platforms `["google_search","meta_feed"]`, budget 25, 14 days.

## Create magnet (strategy → microsite)
- **What it does:** Converts a strategy into a landing-page magnet (a [microsite](microsites.md)) **without** an extra LLM call, reuses the strategy's creatives/objective as sections/hero. Links `adStrategies.micrositeId`.
- **UI entry:** `PaidAds.tsx:122-127`, "Create a matching landing page" → navigates to `/microsites`.
- **tRPC:** `paidStrategy.createMagnet` (`paidStrategy.ts:136-161`).
- **Flow:** fetch strategy → map first 4 creatives to `{heading, body}` → slugify `${biz.name}-${s.name}` → `createMicrosite({templateType:"seasonal", ... status:"draft"})` → `updateAdStrategy({micrositeId})` → feed item.
- **Gotchas:** Microsite is created as **draft**, owner still publishes it; `targetKeyword` from `audience.keywords[0]` (fallback strategy name); hero headline from `creatives[0].headline`.
