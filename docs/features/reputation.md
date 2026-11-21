# Reputation, reviews, replies, requests, review wall

Back to [index](README.md). Related: [command-bar-orchestrator.md](command-bar-orchestrator.md), [marketing.md](marketing.md).

Router `reputation` (`server/routers.ts:2360`), `reviewRequests` (`server/routers/reviewRequests.ts`), `reviewAssist` (`server/routers/reviewAssist.ts`).

---

## Reviews, listing & dashboard
- **What it does:** Lists a business's reviews (GMB sync / sample generation / seed) + AI-drafted responses; star-breakdown/sentiment report; per-platform aggregation.
- **UI entry:** `client/src/pages/Reputation.tsx` (`/reputation`, `?focus=<reviewId>`).
- **tRPC:** `reputation.getReviews` (`:2361`), `getResponses` (`:2367`), `getReputationReport` (`:2592`), `getGmbStatus` (`:2630`); mutations `seedMockReviews` (`:2374`), `aggregateReviews` (`:2491`), `syncGmbReviews` (`:2642`).
- **GMB sync flow:** `syncGmbReviews` → guards `gmbAccessToken`/`gmbLocationId` → `fetchGmbReviews` (`server/gmb.ts:233`) → de-dup by `externalId` → `insertReview` → feed item.
- **External APIs:** `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (GMB, **not configured**, see [README](README.md)); LLM.
- **Gotchas:** `aggregateReviews`/`seedMockReviews` produce **simulated/sample** reviews (`externalId:"sample"`, labeled "Sample" in UI), not real. `getReputationReport` returns `null` with zero reviews.

## Review response drafting & approve/post (HITL)
- **What it does:** AI drafts a reply; owner edits/approves/rejects; approval → `approved` → `posted`. Also via orchestrator actions `draft_review_response` / `approve_review_response`.
- **tRPC:** `reputation.generateResponse` (`:2391`), `approveResponse` (`:2443`), `editResponse` (`:2468`), `rejectResponse` (`:2483`). Orchestrator: `execDraftReviewResponse` (`server/routers.ts:705`), `execApproveReviewResponse` (`:1231`).
- **Gotchas:** **Posting to Google is NOT implemented**, `approveResponse` only flips DB status to `posted` (comment at `server/routers.ts:2449`: "In production: post to GMB API here"). `editResponse` allowed only while `draft`. `execApproveReviewResponse` defaults to the most recent draft when no id given.

## Review requests, customers & sending
- **What it does:** Customer address book (add/import CSV/delete) + per-customer AI-personalized review-request emails linking to the friction-free collect page. Each send = a `review_request` row (sent/failed).
- **UI entry:** `client/src/pages/ReviewRequests.tsx` (`/review-requests`). Also orchestrator `send_review_requests` → confirmation modal.
- **tRPC** (`server/routers/reviewRequests.ts`): `listCustomers` (`:31`, **not** `getCustomers`), `addCustomer` (`:37`), `importCustomers` (`:57`), `deleteCustomer` (`:82`), `listRequests` (`:92`), `sendReviewRequest` (`:98`), `markCompleted` (`:230`). `PLATFORM_URLS` (`:19-27`): google/yelp/healthgrades/avvo/zillow/facebook/tripadvisor.
- **Flow (send):** guard `isSendGridConfigured()` → filter customers with email → `assistUrl = {APP_URL}/review/{biz.id}` → per customer×platform: `invokeLLM` personalized email (fallback template) → `sendEmail` → `insertReviewRequest` sent/failed → feed + activity.
- **External APIs:** `RESEND_API_KEY`/`RESEND_FROM_EMAIL` (via `sendgrid.ts`); `APP_URL`; LLM.
- **Gotchas:** Emails route to the **internal assist page** `/review/{bizId}`, not directly to the platform URL. `sendEmail` resolves `{success:false}` rather than throwing. One request row per customer×platform.

## Review requests, HITL confirmation (orchestrator)
- **What it does:** "Send review requests" via the assistant is held as a `PendingConfirmation`; a modal lets the owner pick recipients + platforms + note before the real send.
- **UI entry:** Command bar → `ConfirmSendModal` (`client/src/components/ConfirmSendModal.tsx:38`).
- **Server:** `execSendReviewRequests` (`server/routers.ts:1210`) returns `{note, pending:{kind:"send_review_requests", …}}`; scheduled variant `sendScheduledReviewRequests` (`:1116`).
- **Gotchas:** The confirm is **executed on the client** (modal re-invokes `reviewRequests.sendReviewRequest`), there is no server `confirmSend` endpoint.

## Public collect page, `/review/:businessId`
- **What it does:** Landing page from a request email. Star rating → **happy (≥4)** drafts an AI first-person review + "Copy & post on Google"; **unhappy (≤3)** routes to PRIVATE owner feedback (never public). Review-gating, compliant.
- **UI entry:** public `/review/:businessId` → `client/src/pages/ReviewAssist.tsx` (no auth).
- **tRPC (public):** `reviewAssist.info` (`:31`), `generate` (`:48`), `privateFeedback` (`:239`).
- **Gotchas:** Client-rendered SPA, **no server-side OG meta** (unlike microsites). `generate` forbids inventing specifics. Google deep-link uses `biz.googlePlaceId`.

## Public review wall, `/reviews/:businessId`
- **What it does:** Public multimodal wall: per-platform + in-app stats, review list with inline owner replies, live public feedback (text/audio/video), AI Q&A over reviews, cached AI insights/themes, helpful voting. Polls every 4s.
- **UI entry:** public `/reviews/:businessId` → `client/src/pages/ReviewWall.tsx`. Owner share/QR/embed via `ReviewWallShare` on `/reputation`.
- **tRPC (public):** `reviewAssist.wall` (`:82`), `insights` (`:155`), `ask` (`:130`), `postPublic` (`:217`), `markHelpful` (`:124`).
- **Gotchas:** `wall` is deliberately **LLM-free** (hot polled path). `insights` uses a 10-min in-memory cache; theme LABELS from LLM but COUNTS computed deterministically. Google stats prefer `biz.googleReviewCount`/`googleRating`. `postPublic` low ratings DO post here (open wall), gating happens only on `/review`.

## Embeddable review-wall widget, `/embed/reviews/:businessId`
- **What it does:** Compact self-sizing badge (avg stars + rotating 5★ snippet) for an `<iframe>` on the business's site, linking to the full wall.
- **UI entry:** public `/embed/reviews/:businessId` → `client/src/pages/EmbedReviews.tsx`; snippet from `ReviewWallShare.tsx:23`.
- **tRPC:** reuses `reviewAssist.wall` (30s poll). **Distinct** from the web-assistant `widget.js` (see [web-assistant.md](web-assistant.md)).

> Adjacent: `server/reviewSms.ts` handles inbound Twilio SMS review replies that post to the wall (`:47`).
