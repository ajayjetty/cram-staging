# Marketing, campaigns, social, co-marketing, offers

Back to [index](README.md). Related: [command-bar-orchestrator.md](command-bar-orchestrator.md), [infra.md](infra.md).

> **Naming trap:** `server/sendgrid.ts` and `isSendGridConfigured()` are **Resend** now (kept for import stability; logs say `[Resend]`). Env reads `RESEND_*` first. Social auto-publish is wired for an **Ayrshare-style** aggregator but currently inert (no key).

Routers mounted in `server/routers.ts` (~`:3430-3453`): `marketer`, `socialPosts`, `coMarketing`, `offers`.

---

## 1. Email / SMS campaigns (the Marketer)
- **What it does:** AI drafts email/SMS/social copy grounded in business + account context + active offers; owner reviews/edits, then **approves-and-sends** (HITL). Email personalizes per recipient; SMS via Twilio.
- **UI entry:** `client/src/pages/Marketer.tsx` (`/marketer`, deep-link `?focus=<campaignId>`).
- **tRPC procedures** (`marketerRouter`, `server/routers.ts:2690`): `getCampaigns` (`:2691`), `generateCampaign` (`:2796`), `updateCampaign` (`:2859`), `regenerateCampaign` (`:2873`), `approveCampaign` (`:2901`), `rejectCampaign` (`:3020`), `deleteCampaign` (`:3039`), `scheduleCampaignSend` (`:2742`), `updateScheduledRecipients` (`:2711`).
- **Server files:** `server/routers.ts:2690-3056` (router); `:504` `buildCampaignCopy`; `:554` `execCreateCampaign` (orchestrator); `:1149` `execSendCampaign` (orchestrator "send" with `all_customers` confirmation gateway); `:2949-3000` (real send loop). `server/sendgrid.ts`, `sendEmail` (`:25`, Resend REST), `personalizeEmail` (`:97`), `extractSubject` (`:118`). `server/twilio.ts`, `sendSms`.
- **Flow (approve email):**
  1. `generateCampaign` → LLM writes `Subject: …\n\n<body>` with a literal `{customer_name}` token; row saved `draft`.
  2. Owner edits/regenerates in Marketer.
  3. `approveCampaign` requires ≥1 recipient (email) / phone (SMS).
  4. Per recipient: `extractSubject` → `personalizeEmail(content, name)` → `sendEmail({fromName: biz.name, replyTo: biz.email})`.
  5. Status → `sent` if ≥1 delivered, else stays `approved` for retry; feed item + activity log.
- **External APIs:** `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (fallback `SENDGRID_FROM_EMAIL`); legacy `SENDGRID_API_KEY`; `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`/`TWILIO_PHONE_NUMBER`; LLM.
- **Gotchas:**
  - **From/reply rules:** `From` = `"<biz.name> <RESEND_FROM_EMAIL>"`, display name is the business, address MUST be on the Resend-verified domain. `reply_to` = `biz.email`. A real `List-Unsubscribe` header is added.
  - **`{customer_name}` is the ONLY placeholder**, `personalizeEmail` replaces it and strips any leaked `[First Name]`/`{name}` variants.
  - Only **email** can be orchestrator-sent (`execSendCampaign`); SMS/social are approve-only. `all_customers` → confirmation modal, never an immediate blast.
  - Scheduled sends draft the copy **now** (status `scheduled`) so the owner can edit; the scheduler reuses that exact draft (`runDueScheduledActions`, `server/routers.ts:942-974`).

## 2. Social posts (draft, AI image, learning loop)
- **What it does:** AI drafts platform-specific posts; auto-generates a matching image in the background; owner rates the image (1–5) which **trains a per-business visual-taste memory** (`imageStyleMemory`); regenerate copy or image (image-to-image edit); approve → queued (Google) or manual_required (others).
- **UI entry:** `client/src/pages/SocialMediaQueue.tsx` (`/social-media`, `?focus=<postId>`) + `client/src/pages/SocialCalendar.tsx` (Content Calendar).
- **tRPC procedures** (`socialPostsRouter`, `server/routers/socialPosts.ts:105`): `listMine` (`:119`), `requestPost` (`:126`), `approve` (`:204`), `editContent` (`:251`), `rateImage` (`:264`), `reject` (`:288`), `regenerateContent` (`:379`), `regenerateImage` (`:416`).
- **Server files:** `server/routers/socialPosts.ts`, `buildImagePrompt` (`:28`, folds `imageStyleMemory`), `learnImageStyle` (`:45`), `socialImageUrl`/`withLightImageUrl` (`:90`,`:98`). `server/_core/imageGeneration.ts`, `generateImage` (`:22`, Imagen), `editImage` (`:66`, Gemini). `server/socialPublish.ts` `maybeAutoPublish` (`:39`); `server/socialPublisher.ts` `publishPost` (`:37`, aggregator).
- **Flow:** `requestPost` → LLM copy → row `draft`, `imagePending:true` → background `generateImage(buildImagePrompt)` → `updateSocialPost({imageUrl})` → owner `rateImage` → `learnImageStyle` distills ≤12 recent rated posts (needs ≥2) into a ≤800-char `imageStyleMemory` → future prompts track taste. `regenerateImage` with instruction + existing image → `editImage` (image-to-image).
- **External APIs:** `GEMINI_API_KEY` (Imagen + Gemini edit; `IMAGE_MODEL`/`IMAGE_EDIT_MODEL` overrides); `AYRSHARE_API_KEY`/`AYRSHARE_API_URL` (aggregator); Supabase storage.
- **Gotchas:**
  - `generateImage` **throws** without `GEMINI_API_KEY` (no keyless fallback); callers clear `imagePending`.
  - List payloads never ship the ~1.2 MB data-URI, `withLightImageUrl` rewrites `data:` images to `/api/social-image/:id?v=<hash>` (fixes flicker/disappear).
  - **Auto-publish is complete but inert**, `liveAutoPublish` is false, so posts land as ready/`manual_required` until the aggregator/direct API is wired. `yelp` unsupported.

## 3. Co-marketing (partners, joint campaigns, invites)
- **What it does:** Suggest complementary local partners (LLM categories + Google Places), propose partnerships, AI-draft a joint offer + shared message, email a branded invite (viral loop), and push a joint campaign into the Marketer.
- **UI entry:** `client/src/pages/CoMarketing.tsx` (`/co-marketing`) + public invite landing `client/src/pages/InviteLanding.tsx` (`/invite/:token`).
- **tRPC procedures** (`coMarketingRouter`, `server/routers/coMarketing.ts:52`): `discoverPartners`, `suggestPartners` (`:89`), `listPartnerships`, `propose` (`:151`), `setStatus`, `getInvite` (`:63`, **public**), `claimInvite` (`:191`), `invitePartner` (`:241`), `listCampaigns`, `generateJointCampaign` (`:279`), `updateCampaign`, `deleteCampaign`, `sendOfferToCustomers` (`:392`).
- **Flow:** `suggestPartners` (LLM 5 complementary categories → Places real businesses) → `propose` (on-platform `proposed` / off-platform `active`) → `generateJointCampaign` (strict JSON `{title, offer, sharedMessage}`, `draft`) → `invitePartner` (`nanoid(24)` token → `${APP_URL}/invite/<token>` emailed) → `claimInvite` (links partner, copies campaign) → `sendOfferToCustomers` (creates a Marketer email campaign → HITL send).
- **External APIs:** `APP_URL` (invite links, deliberately **not** `PUBLIC_URL` so a Twilio ngrok host can't leak); `RESEND_API_KEY`/`RESEND_FROM_EMAIL`; `GOOGLE_MAPS_API_KEY` (Places); LLM.
- **Gotchas:** `asText` (`coMarketing.ts:342`) coerces object-shaped `offer`/`sharedMessage` to text (fixes `[object Object]`). `sharedMessage` starts with `{customer_name}`. "Co-branded poster" produces text only (`posterImageUrl` exists but isn't populated here). `getInvite` is **public** (no auth).

## 4. Offers (shared with marketing + receptionist)
- **What it does:** Promotional deals (percent_off/bogo/freebie/bundle/event/other) with audience + optional window. **Active offers are injected into both marketing generation AND the receptionist** so every channel promotes the same live deals; expired ones never leak.
- **UI entry:** `client/src/pages/Offers.tsx` (`/offers`).
- **tRPC procedures** (`offersRouter`, `server/routers/offers.ts:32`): `list` (`:33`, derives a `live` status), `create` (`:39`), `update` (`:55`), `remove` (`:76`).
- **Server files:** `server/routers/offers.ts`; `server/routers.ts:1342` `execCreateOffer` (command bar, the end is the ISO day Claude typed in `endsOn`, read by `timezone.endOfDay`; 10-05); `server/db.ts:537` `getActiveOffers`, `:763` scheduler expiry; `server/businessContext.ts:86` `buildOffersContext` (the shared block).
- **Flow:** owner/command-bar creates → `getActiveOffers` → `buildOffersContext` renders a prompt block (with a "do NOT invent offers" guardrail) → spliced into campaign copy, social copy, co-marketing, and the receptionist prompt. Background scheduler flips expired offers.
- **Gotchas:** Two status notions, stored `status` + derived `live`. The end is `endsOn`, an ISO day Claude typed, ended at 23:59 in the owner timezone (10-05). Receptionist **may** mention active offers but must never invent one.

## Cross-cutting
- **Agent attribution** (`ACTION_AGENT`, `server/routers.ts:153`): campaigns/offers/designs/ads → `marketer`; social → `social`; microsites → `geo_seo`.
- **Scheduling:** future actions run via `runDueScheduledActions` (`server/routers.ts:918`) driven by [the scheduler](tasks-scheduler.md); copy is pre-drafted and reused, not regenerated, at send.
