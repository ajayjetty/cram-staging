# Brand Kit, the shared brand identity

Back to [index](README.md). Feeds: [design-studio.md](design-studio.md), [microsites.md](microsites.md).

Owner-set brand identity stored on the `businesses` row and read by every generated design, print render, and microsite. Set once → everything comes out on-brand.

---

## Fields (on `businesses`)
| Field | Set by | Used for |
|---|---|---|
| `logoUrl` | owner upload | logo on print designs + microsite hero |
| `brandColorPrimary` / `brandColorSecondary` | owner (color pickers) | design accent + microsite palette |
| `brandStyleNotes` | owner (free text) | design **image** prompt + copy tone |
| `brandPhotos` (string[]) | owner upload (≤12) | preferred hero image on designs + microsites |
| `brandTone` | onboarding | image + copy tone |
| `imageStyleMemory` | **AI-learned** (from social-image ratings) | image prompt, distinct from owner's `brandStyleNotes`; both concatenated |

Schema: `drizzle/schema.ts:168` (logo), `:187-193` (tone, imageStyleMemory, brand colors/notes/photos).

## Editing + upload
- **UI entry:** `client/src/pages/Settings.tsx` "Brand Kit" card (`Settings.tsx:335-441`): logo upload, two color pickers + hex inputs, style/vibe textarea, brand-photos grid (max 12).
- **tRPC procedures:**
  - `business.update`, accepts `logoUrl`, `brandColorPrimary/Secondary` (max 16), `brandStyleNotes` (max 1000), `brandPhotos` (array max 12), `server/routers.ts:1449-1476`.
  - `business.uploadImage`, image → Supabase **public** bucket → returns URL, `server/routers.ts:1618-1641`.
- **Server files:** `server/routers.ts:1615-1641` (uploadImage, validates image mime, ≤8 MB, `storagePut(brand/${biz.id}/${fileName})`); `server/storage.ts:48-77` (`storagePut`).
- **Flow (upload):** client file → base64 (strip data-URL prefix) → `business.uploadImage` → server validates + `storagePut` → returns `{url}` → client puts URL into `form.logoUrl` or appends to `form.brandPhotos` → a separate **Save Profile** (`business.update`) persists.

## How the Brand Kit feeds output
- **Design image prompt:** `buildDesignImagePrompt` injects `brandStyleNotes` + `imageStyleMemory` + `brandTone` (`design.ts:21-33`).
- **Design hero:** `resolveHeroImage` prefers `brandPhotos[0]` over AI generation (`design.ts:40-41`).
- **Design accent:** `brandColorPrimary` overrides the model color at generation (`design.ts:105`) and again in print render (`printPublic.ts:37`).
- **Print render:** logo + primary/secondary colors (`printPublic.ts:37-39`).
- **Microsite render:** `brandPhotos[0]`→`googlePhotoUrl` hero, `logoUrl`, primary/secondary, read **live** at render (`micrositePublic.ts:60-65`).

## External APIs (names only)
Supabase Storage, `SUPABASE_URL` (derived from `DATABASE_URL` if unset), `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_IMAGE_BUCKET` (public, default `generated-images`), `SUPABASE_DOCS_BUCKET` (private).

## Gotchas
- Brand photos land in the **public** bucket keyed `brand/${biz.id}/…`, publicly reachable (fine, they're used on public pages).
- Brand fields have **no server-side format validation**, invalid hex is silently ignored downstream by `^#[0-9a-fA-F]{6}$` guards. Only `email` on `business.update` rejects bad input.
- Brand-Kit uploads have **no keyless fallback**, if Supabase is unconfigured, `uploadImage` returns `INTERNAL_SERVER_ERROR` (unlike generated images, which fall back to `data:` URIs).
- `imageStyleMemory` is AI-maintained (from image feedback, see [marketing.md](marketing.md)), separate from owner-set `brandStyleNotes`.
