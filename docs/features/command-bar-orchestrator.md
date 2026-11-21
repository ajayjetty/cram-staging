# Command Bar → Orchestrator

Back to [index](README.md). This is the heart of the product: one free-text box → the AI crew does real work.

Anchors: `server/routers.ts` (`dashboard.chat` + all `exec*` handlers) and `client/src/pages/Dashboard.tsx` (command bar, AI Crew feed, clarify popup). Route `/dashboard`.

---

## Orchestrator shell, `dashboard.chat`
- **What it does:** One tRPC mutation turns a single owner message into 0–N validated actions, a clarify popup, or a plain answer. One LLM "router" call plans; deterministic guards/overrides correct it; `exec*` handlers run.
- **UI entry:** command bar `<Textarea>` (`Dashboard.tsx:608`), `sendChat` (`:181`), `chat = trpc.dashboard.chat.useMutation` (`:145`).
- **tRPC:** `dashboard.chat` (input `{ message, timezone? }`, `routers.ts:1704`). Return `{ reply, actions, pendingConfirmations, clarification }` (`:2127`).
- **Flow:**
  1. Load business (404 if none).
  2. Parallel: persist user msg + feed item, read last 10 history turns, build account/analytics/offers context (`:1717`).
  3. Build system prompt (`:1727`).
  4. Parallel: `classifyDomainFit` (only if content-intent & not a question) + routing LLM call (`:1793`, forces `response_format: json_object`).
  5. Off-topic → short-circuit with a server-built clarify (`:1809`).
  6. Parse router JSON → `reply`, optional `clarify`, validated `planned[]` (`:1825`).
  7. Override blocks in order: **Microsites → Design → Paid Ads → time-clarify** (`:1868-2065`).
  8. If any clarification → `planned = []` (`:2068`).
  9. Execute planned steps; collect notes + pending confirmations (`:2098`).
  10. `finalReply` = joined notes else the reply; assistant msg → chat history always, → visible feed only when no action ran (each action posts its own card).
- **Gotchas:** History is **prior** turns only (current message passed separately). Max 6 actions accepted; unknown/`none` skipped. Args from nested `args` (fallback legacy `args_json`). Any routing error → empty plan (chat-only fallback).

## System prompt / context (the "knowledge bank")
- `buildBusinessContext` (`businessContext.ts:62`), identity + `knowledgeBase` + `imageStyleMemory`; "no bracketed placeholders" rule.
- `buildAccountContext` (`:118`), "ACCOUNT KNOWLEDGE BANK": newest 6 campaigns, 10 emailable customers, review avg + 3 recent, 3 calls, 6 open tasks, 5 posts (with id + has-image flag so "that post" resolves), GEO score.
- `buildAnalyticsContext` (`analytics.ts:266`), "LIVE ANALYTICS".
- `buildOffersContext` (`businessContext.ts:86`), only currently-active offers, so expired deals never leak.
- **Time handling:** the model emits local wall-clock `YYYY-MM-DDTHH:MM` with **no Z/offset**; system converts using the owner's IANA tz.
- `extractJsonObject` (`businessContext.ts:100`) tolerates ```` ```json ```` fences.

## Deterministic domain guard, `classifyDomainFit`
- **What it does:** Narrow yes/no cross-industry classifier (e.g. "oil change" for a dentist). Runs **in parallel** with routing (no latency), **fails open** on error.
- **Files:** `routers.ts:470-499`; gates `CONTENT_INTENT_RE` (`:312`), `QUESTION_INTENT_RE` (`:461`).
- **Flow:** `wantsContent = CONTENT_INTENT_RE && !isQuestion` → tiny classifier LLM (`maxTokens:60`, whitelists "generate an image/post" as on-topic) → if `fits===false` → clarify `["Tailor it to my <industry> services", "Keep it exactly as I wrote it"]`, run nothing.
- **Gotchas:** Data/analytics questions bypass the guard. Reads `content` else `reasoning` (weak models dump JSON into reasoning).

## Clarification mechanism
- Any turn can return `{ question, options[] }` → popup. Owner clicks an option **or types free text**, re-sent as the next message.
- **UI:** clarify `<Dialog>` (`Dashboard.tsx:656-701`), option buttons (`:667`), **free-text box** (`:684`), `pickClarifyOption` (`:191`).
- **Gotchas:** Server-built clarify **overrides** model-emitted clarify on strong signals. `if (clarification) planned = []`.

## Override blocks (server-built, correct the weak model)
Run in this order so a mis-route can't hijack the right feature:
1. **Microsites** (`routers.ts:1873`), "make a landing page for X" → `create_microsite`; template picker matching the manual dropdown. Runs **before** Design.
2. **Design** (`:1910`), flyer/poster/menu/card/tent → Design Studio; type once (from words/picker/history *only when continuing*), then ONE context question if the topic is thin. Guards the "clicking Flyer twice" + "re-ask what kind?" loops. See [design-studio.md](design-studio.md).
3. **Paid Ads** (`:1973`), goal picker → "what are you promoting?" → generate. See [paid-ads.md](paid-ads.md).
4. **Time-clarify** (`:2010`), weekday-vs-date conflicts, ambiguous/unresolvable/past times for `schedule_action`/`create_task`/`create_appointment`.

## HITL confirmation gateway, `pendingConfirmations`
- **What it does:** Risky **outward bulk** actions never execute directly, the handler returns a `PendingConfirmation`; the client shows `<ConfirmSendModal>` for explicit recipient/platform selection. The model can't bypass it.
- **Producers:** `execSendCampaign` (all_customers, `:1170`), `execSendReviewRequests` (`:1218`), `execScheduleAction` (scheduled send-to-all email, `:842`).
- **On confirm (client):** `marketer.approveCampaign` / `reviewRequests.sendReviewRequest` / `marketer.scheduleCampaignSend`.
- **Gotchas:** A pending confirmation **supersedes** any open clarify (two Radix dialogs would collide). Single named-email `send_campaign` sends immediately (no modal); only `all_customers` holds.

## Actions (`runStep` switch `routers.ts:2074`)
Each posts a feed item (agent per `ACTION_AGENT` `:153`) with `{link, cta}` → the feed's "View X" deep-link. Arg schemas `orchestratorArgSchemas` (`:194`), catalog text `ORCHESTRATOR_CATALOG` (`:290`).

| Action | Handler | Notes |
|---|---|---|
| `create_campaign` | `:554` | email/SMS/social draft; `{customer_name}` only placeholder |
| `send_campaign` | `:1149` | email only; `all_customers`→HITL; single email→immediate |
| `send_review_requests` | `:1210` | always HITL modal |
| `create_social_post` | `:662` | + background image (`GEMINI_API_KEY`) |
| `generate_post_image` | `:595` | image for an existing post |
| `create_design` | `:627` | → `generateDesignAsset` ([design](design-studio.md)) |
| `create_microsite` | `:640` | → `generateMicrosite` ([microsites](microsites.md)) |
| `create_ad_plan` | `:652` | → `generateAdStrategy` ([paid ads](paid-ads.md)) |
| `draft_review_response` | `:705` | newest unanswered by default |
| `approve_review_response` | `:1231` | approved→posted (Google post not wired) |
| `run_geo_analysis` | `:1250` | multi-engine ([geo](geo-seo.md)) |
| `add_customer` | `:1280` | source `manual` |
| `update_business_profile` | `:1295` | name/phone/address/website |
| `update_knowledge_base` | `:1318` | **appends** facts (dedup, cap 8000) |
| `create_offer` | `execCreateOffer` | `endsOn`: the last day as ISO, typed by Claude → `endOfDay` (10-05) |
| `record_loyalty_visit` | `:1368` | gated by `supportsLoyalty` |
| `create_appointment` | `:744` | direct book + notify ([appointments](appointments.md)) |
| `create_task` | `:774` | reminder → Task Queue |
| `schedule_action` | `:815` | campaign/social/GEO later; drafts campaign now as `scheduled` |

- **External APIs:** LLM (`LLM_*` + `LLM_FALLBACK_*`, `BUILT_IN_FORGE_*`); images `GEMINI_API_KEY`/`IMAGE_MODEL`; GEO `OPENAI_API_KEY`/`PERPLEXITY_API_KEY`/`GEMINI_API_KEY`; email `RESEND_API_KEY`/`RESEND_FROM_EMAIL` (or `SENDGRID_*`); SMS `TWILIO_*`; places `GOOGLE_MAPS_API_KEY`.
- **Router LLM quirk:** the routing call forces `response_format: json_object`, BUT `classifyDomainFit` and gpt-oss paths pass **no** `response_format` (that model returns empty content otherwise → dumps to `reasoning`); both parse `content` else `reasoning`. See [infra.md](infra.md).
- **Client UX:** optimistic `pendingMsg`/`pendingReply` echo instantly while the slow orchestrator runs; `crew:working`/`crew:idle` events drive the top-bar Crew Island; voice input via `useSpeechToText` feeds the same bar.
