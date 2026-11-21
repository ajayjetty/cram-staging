# AI Receptionist (Twilio inbound voice)

Back to [index](README.md). Related: [appointments.md](appointments.md).

A conversational phone agent: resolves the business → greets → `<Gather>` loop → per-turn LLM reply → on hangup writes a call summary to the feed + CRM, and can auto-capture a pending appointment. The engine (`server/receptionist.ts`) is **transport-agnostic** (no Twilio/HTTP imports) with 4 seams so Media Streams can swap in later.

REST webhooks registered in `server/_core/index.ts:99-103`. tRPC `receptionist` router at `server/routers.ts:3444`.

---

## Inbound business routing (4-tier)
- **What it does:** Resolves an inbound call to a `Business`.
- **Route:** `POST /api/twilio/voice` → `handleIncomingCall` (`server/twilio.ts:94`).
- **File:** `resolveBusinessFromInboundCall` (`server/receptionist.ts:47`); DB matches on **last-10-digits**.
- **Tiers:** (1) `To` ≠ shared number → `getBusinessByTwilioNumber(To)` (**Model B** dedicated); (2) `ForwardedFrom` present → `getBusinessByPhone(forwardedFrom)` (**Model A** shared); (3) `To` (non-shared) → `getBusinessByPhone(To)` fallback; (4) `To` is shared + `DEMO_BUSINESS_ID` set → demo business.
- **APIs:** `TWILIO_PHONE_NUMBER`, `DEMO_BUSINESS_ID`.
- **Gotchas:** When the dialed number IS the shared platform number, matching against `businesses.phone` is deliberately skipped so a business that saved the shared number can't hijack routing. `businessId` may be `null`, still answered with a generic message-taker. Demo fallback only for direct (non-forwarded) calls.

## Persona (name / greeting / voice)
- **UI:** Settings → "AI Receptionist" card (`client/src/pages/Settings.tsx`): name, greeting, voice `<Select>` (Amazon Polly).
- **tRPC:** `business.update` (`receptionistName/Greeting/Voice`, `routers.ts:1469-1471`).
- **Files:** helpers `receptionist.ts:133-142` (`DEFAULT_VOICE = "Polly.Joanna"`). Schema `drizzle/schema.ts:170-172`.
- **APIs:** Amazon Polly rendered by Twilio TTS (no separate key, billed via Twilio).

## System-prompt builder
- `buildReceptionistSystemPrompt` (`receptionist.ts:154`) merges persona + tone + `buildBusinessContext` + `buildAccountContext` + active offers + `buildDocumentsContext` (uploaded docs) + mandatory-collection rules (name, callback number, reason) + callback-number safety.
- **Gotchas:** Reference documents are declared **source of truth**, forbids rounding/recomputing figures.

## Turn engine (fast-LLM override)
- `nextReceptionistReply` (`receptionist.ts:224`) → `fastReceptionistLLM` (`:209`): when `OPENAI_API_KEY` set, routes to a fast OpenAI model (default `gpt-4o-mini`, override `RECEPTIONIST_LLM_MODEL`) to beat Twilio's ~15s webhook timeout; falls back to the default provider.
- **APIs:** `OPENAI_API_KEY`, `RECEPTIONIST_LLM_MODEL`.
- **Gotchas:** No `response_format` (avoids empty-content quirk); `maxTokens:220` for short replies. **Only the receptionist** uses this fast override.

## Conversation flow (Gather / re-gather / close)
- `handleIncomingCall` (`twilio.ts:94`) + `handleVoiceTurn` (`:147`); `MAX_TURNS = 8` (`:49`).
- **Routes:** `POST /api/twilio/voice` → `POST /api/twilio/voice/turn` (loop) → `POST /api/twilio/voice/status`.
- **Flow:** `/voice` resolves biz, persists `callSessions` (greeting = first agent turn), mirrors a `callLogs` "in progress" row, `<Gather>` greeting → `/voice/turn` loads session, handles transfer/empty/normal, ends on caller "bye"/agent closing/`MAX_TURNS` → `<Say>`+`<Hangup>`+background `finalizeCall`.
- **Gotchas:** The `<Gather action>` URL derives from the actual forwarded host (`x-forwarded-*`), not `PUBLIC_URL`, to survive stale ngrok. `actionOnEmptyResult:true` so silence still posts. `finalizeCall` is fire-and-forget.

## Press-0 / "talk to a human" transfer
- Detectors: `wantsHuman` (broad, `:100`), `wantsLiveTransfer` (strict, used for the actual `<Dial>`, `:120`); transfer branch `twilio.ts:170-199`.
- **UI:** Settings "Human Handoff Phone".
- **Flow:** strict detect → `<Say>` "connecting you" → `twiml.dial({callerId: TWILIO_PHONE_NUMBER, timeout:25}).number(handoff)` → mark session `completed` "Transferred to human". No handoff number → take a detailed message instead.
- **Gotchas:** `business.update` **rejects** a handoff number equal to the business's effective phone (else press-0 loops back to the AI). `TWILIO_PHONE_NUMBER` is the `callerId` so the outbound dial is authorized.

## Call finalize, summary → feed + CRM (+ missed-call auto-text)
- `finalizeCall` (`twilio.ts:263`, idempotent), `handleCallStatus` (`:353`); `summarizeCall` (`receptionist.ts:249`).
- **Flow:** `/voice/status` → if `turnCount===0` (missed) and Twilio configured + caller ≠ business line → auto-text the caller; else `summarizeCall` → `{summary, outcome, headline, callerName, appointment}` → update session/callLog + feed item (`call_summary`, agent `receptionist`).
- **APIs:** `OPENAI_API_KEY`/`RECEPTIONIST_LLM_MODEL` (summary); `TWILIO_*` (SMS).
- **Gotchas:** Idempotent (dedups on `session.status`). Summary = headline + `• ` bullets + `➡️ Next:` line, re-parsed in the UI (`Receptionist.tsx` `parseSummary`).

## Appointment auto-capture
- In `finalizeCall` (`twilio.ts:319-340`): if the summary's `appointment.requested && appointment.when` resolves via `parseWhen`/`resolveDueAt` in `BUSINESS_TZ` → `bookAppointment(status:"requested", sendConfirmation:false)` + "needs your approval" feed item. See [appointments.md](appointments.md).
- **Gotchas:** Vague/absent times are NOT guessed. Customer notified only on owner approval.

## Reference documents (call context)
- `extractDocumentText` (`documents.ts:33`, PDF via `pdf-parse`), `buildDocumentsContext` (`:64`, per-doc ≤4k / total ≤8k).
- **tRPC:** `business.addDocument` (`routers.ts:1535`), `listDocuments`, `deleteDocument`; raw file → **private** docs bucket (`SUPABASE_DOCS_BUCKET`).
- **Gotchas:** DB stores extracted text (cap 100k); scanned image-only PDFs rejected.

## In-app call simulator
- `receptionist.simulateCall` (`routers.ts:3223`) runs the real engine (prompt → turn → summarize) without telephony → writes callLog + feed + activity. Faithful test of the live path.

## Forwarding info + call history
- `receptionist.getForwardingInfo` (`:3203`) returns `{forwardTo: dedicated twilioNumber || TWILIO_PHONE_NUMBER, isDedicated}`; carrier forwarding codes computed client-side (US only). `getCallLogs` / `clearCallLogs`.
- **Gotcha:** `clearCallLogs` wipes `callLogs` (dashboard) only, not `callSessions` (engine state), decoupled by design.

## Data model
- `callSessions` (`schema.ts:400`), machine state (transcript jsonb, status, turnCount). `callLogs` (`:380`), dashboard-facing (full summary, actionTaken). `businessDocuments` (`:428`). Persona/routing columns on `businesses` (`:170-179`).
- Legacy no-op webhooks kept to avoid 404s: `handleRecordingComplete`, `handleTranscription`.
