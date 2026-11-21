# Web Assistant + Support/Sales chat

Back to [index](README.md).

> **Two distinct chat systems** share similar UI but different backends:
> - **Web Assistant** (`webAssistant.*`), a per-business chat bubble embedded on the *customer's own* website (stateless).
> - **Support/Sales chat** (`supportChat.*`), the Cram marketing-site sales bot with agent inbox (persistent, DB-backed).
> Do not conflate them. Both are separate from the [review-wall embed widget](reputation.md).

---

## Embeddable Web Assistant widget (per-business)
- **What it does:** Self-contained vanilla-JS chat bubble injected on a customer's site via one script tag; answers using that business's context and captures leads.
- **UI entry:** `client/public/widget.js`, `<script src=".../widget.js" data-business-id="123">`. Reads `data-business-id`, derives `apiBase` from its own src, renders bubble + panel + lead form.
- **tRPC:** POSTs raw to `POST /api/trpc/webAssistant.chat` (`routers.ts:3288`, public); reads `result.data.json.reply`.
- **Flow:** lead form appears after the visitor's 2nd message → each send → `webAssistant.chat` → server builds system prompt with `buildBusinessContext`, single-turn `invokeLLM`, returns concise reply → if `visitorEmail` present → `insertLead(source:"web_assistant")` + feed (`lead_captured`) + `notifyOwner`.
- **APIs:** `invokeLLM` (`LLM_*`).
- **Gotchas:**
  - CORS: `/api/trpc` sends `Access-Control-Allow-Origin: *` **credential-less** so the widget works cross-origin without exposing cookie-auth endpoints (`index.ts:135`).
  - `webAssistant.chat` is **stateless**, no session/history (each message is a fresh single-turn call).
  - Embed base uses `VITE_PUBLIC_URL` (baked at build), not the dashboard origin.

## Web Assistant dashboard (owner: embed code + leads)
- **UI:** `client/src/pages/WebAssistant.tsx`, embed snippet + captured-leads list.
- **tRPC:** `webAssistant.getLeads` (`routers.ts:3281`).
- **Gotcha:** Leads appear only once a visitor provides an email (lead capture is email-gated).

## Public sales chat ("Cram AI" on the marketing site)
- **What it does:** Marketing-site sales chatbot answering Cram product/pricing questions, email-gate lead capture, human escalation. **Persistent, multi-turn, DB-backed.**
- **UI:** `client/src/components/SupportChat.tsx` (only on marketing pages via `MarketingSupportChat`). Steps: `gate` (email required) → `intro` → `chat`.
- **tRPC:** `supportChat.startSession`, `sendMessage`, `getMessages`, `escalateToHuman` (all public). `CRAM_SYSTEM_PROMPT` (`supportChat.ts:17`).
- **Flow:** email-gate → `startSession` (LLM reply, `notifyOwner`) → `sendMessage` loads last 10 messages for context → replies unless status `escalated`. Client polls `getMessages` every 5s only when escalated.
- **APIs:** `invokeLLM`; email for escalation.
- **Gotcha:** Once `escalated`, AI auto-reply stops entirely.

## Human handoff / escalation email
- **tRPC:** `supportChat.escalateToHuman` (`supportChat.ts:160`).
- **Flow:** status → `escalated` → AI hold message → email full transcript via `sendEmail(replyTo=visitorEmail)`.
- **APIs:** `SUPPORT_ESCALATION_EMAIL` (recipient; falls back to `SENDGRID_FROM_EMAIL`) + email key.
- **Gotcha:** The Agent Inbox is not actively staffed, the escalation **email** is the real alert. If neither recipient env is set, escalation is warn-logged only.

## Agent inbox (staff console for sales chat)
- **UI:** `client/src/pages/AgentInbox.tsx`, session list (10s poll), transcript (5s poll), reply box; **admin/super-admin gated**.
- **tRPC:** `supportChat.listActiveSessions`, `getSessionWithMessages`, `agentReply`, `closeSession` (all role-checked → `FORBIDDEN`).
- **Gotcha:** `agentReply` inserts role `agent` + forces status `escalated`, suppressing AI auto-reply on the visitor side.

## Lead capture (two different mechanisms)
- `webAssistant.chat` writes to the **leads table** (surfaced in the WebAssistant dashboard, `routers.ts:3316`).
- `supportChat` captures the email on the **chat session** + via the escalation email, **not** the leads table.
- Microsite lead forms also write the leads table (`source:"landing_page"`), see [microsites.md](microsites.md).
