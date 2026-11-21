# Design Studio, print collateral

Back to [index](README.md). Related: [brand-kit.md](brand-kit.md), [infra.md](infra.md).

AI-generated, print-ready marketing collateral: **flyer, poster, menu, business card, table tent**. Each asset = AI copy + a hero image + on-brand colors + a QR code, rendered as a self-contained print page.

---

## AI design asset generation
- **What it does:** LLM writes the copy (headline, subhead, body bullets / menu items, CTA), then a hero image is attached and an on-brand accent applied; persists a `designAssets` row.
- **UI entry:** `client/src/pages/DesignStudio.tsx`, "New design" card: asset-type `<select>` + topic input → "Design it" (`DesignStudio.tsx:40-53`). Also via the **command bar** ("make me a flyer") which calls the same exported `generateDesignAsset`, see [command-bar-orchestrator.md](command-bar-orchestrator.md).
- **tRPC procedures:** `design.list`, `design.get`, `design.generate`, `design.remove` (`server/routers/design.ts:127-155`).
- **Server files:**
  - `server/routers/design.ts:70-125`, `generateDesignAsset` (copy → hero image → persist → feed).
  - `server/routers/design.ts:21-33`, `buildDesignImagePrompt` (Brand-Kit-driven image prompt).
  - `server/routers/design.ts:38-49`, `resolveHeroImage` (brand photo, else Imagen).
  - `server/routers/design.ts:57-65`, `typeBrief` (per-type JSON instructions).
  - `server/_core/imageGeneration.ts:22-50`, `generateImage` (Imagen predict).
  - `drizzle/schema.ts:750-765`, `designAssets` (incl. `imageUrl`, `accent`, `qrData`, `bodyJson`).
- **Flow:**
  1. `design.generate` → `requireBiz` → `generateDesignAsset(biz, assetType, topic)`.
  2. Build copy prompt with `typeBrief(assetType)` → `invokeLLM` → `extractJsonObject`.
  3. `resolveHeroImage`: `business_card` → none; else first `biz.brandPhotos[0]` if any; else `generateImage({ prompt: buildDesignImagePrompt(...) })`.
  4. QR payload = `biz.website` or `tel:${biz.phone}`.
  5. Accent: valid `biz.brandColorPrimary` wins over the model's `out.accent`, else `#4f46e5`.
  6. `createDesignAsset` → `insertFeedItem` (briefing, link `/design`).
- **External APIs (names only):** `GEMINI_API_KEY` (+ optional `IMAGE_MODEL`) via `generateImage`; LLM via `invokeLLM`; Supabase storage (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_IMAGE_BUCKET`) to persist generated images.
- **Gotchas:**
  - Image gen is **best-effort**, `resolveHeroImage` swallows errors → null, so a missing image never blocks the asset.
  - Copy gen also swallows LLM errors; falls back to `topic` for title/headline.
  - Hero image is **awaited serially** → adds seconds of latency to generation.
  - **Business cards never get a hero image** by design.
  - If storage is unconfigured, generated images fall back to inline `data:` URIs that bloat the DB `imageUrl` (see [brand-kit.md](brand-kit.md), Brand-Kit *uploads* have no such fallback).

## Print render, `GET /print/:id`
- **What it does:** Server-renders a self-contained, print-optimized HTML page, layout branching by asset type, pulling Brand-Kit logo + colors + the asset hero image; owner prints to PDF.
- **UI entry:** "Open / Print" → `${origin}/print/${a.id}` (`DesignStudio.tsx:73`). List shows the hero thumbnail.
- **Public route:** `registerPrintRoutes` → `GET /print/:id` (`server/printPublic.ts:28-29`), registered **before** the SPA catch-all.
- **Server files:** `server/printPublic.ts:29-173` (handler), `:19-26` (`shade` hex-tint helper), `:61-106` (layout branches).
- **Flow:**
  1. `getDesignAssetById` (404 if missing) → `getBusinessById`.
  2. `primary` = `brandColorPrimary` → `a.accent` → `#4f46e5`; `secondary` = `brandColorSecondary` → `shade(primary,-0.35)`.
  3. `logo` = `biz.logoUrl` (http(s) only); `hero` = `a.imageUrl` (http(s) or data:).
  4. QR via `api.qrserver.com` (no key).
  5. Layout: **poster/table_tent** → full-bleed hero + gradient + centered headline; **business_card** → two-tone landscape, logo+contact+QR, no hero; **flyer/menu** → logo header + hero band + content/CTA/footer (menu = priced rows).
  6. Google Fonts (Poppins/Inter); `@media print` strips the toolbar.
- **Gotchas:**
  - **No auth on `/print/:id`**, anyone with an id can view a design.
  - QR only renders when `a.qrData` is non-empty (needs website/phone at generation time).
  - Text is escaped via `esc`; hero/logo/QR URLs rely on the http(s)/`data:` regex guards for safety.
