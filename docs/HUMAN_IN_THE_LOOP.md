# Human-in-the-Loop (HITL), Approvals & Escalations Spec

> Living spec. When you add an AI action, decide its HITL path here first.
> Companion to [PROJECT_PLAN.md](../PROJECT_PLAN.md) and [ARCHITECTURE.md](./ARCHITECTURE.md).

## Core principle

An AI action needs a human when **any** of these is true:

1. **Externally visible**, a customer or the public sees it.
2. **Hard to reverse**, can't be cleanly undone (a sent email, a posted review, a charge).
3. **Low confidence / ambiguous**, the AI isn't sure what's being asked.
4. **High stakes**, legal, financial, medical, or reputation risk.
5. **Shared blast radius**, a change that affects many/all businesses at once.

If none are true → the AI may act autonomously (and log it). Otherwise it routes to one of the two humans below.

## The two humans

- **Human #1, the Business Owner.** Owns their data, their customers, their brand. Approves anything that goes out under their name and verifies the facts the AI speaks.
- **Human #2, Cram Engineering.** Owns the platform, model/prompt quality, infrastructure, integrations, and compliance. Approves anything with a shared blast radius or technical risk.

Most consequential actions pass through **both** at different points (owner approves the content; engineering guarantees the system that produced it).

## Status legend
✅ built · ⚠️ partial · 🔲 planned · ❌ not started

---

## A. Owner approval, outward, customer-facing

| # | Situation | Routes to | Mechanism | Status |
|---|-----------|-----------|-----------|--------|
| A1 | Bulk email/SMS campaign send | Owner | Confirmation gateway modal w/ deselectable recipients (`PendingConfirmation` in `server/routers.ts`) | ✅ |
| A2 | Bulk review-request send | Owner | Same gateway | ✅ |
| A3 | Public **social post** publish | Owner | Draft → `manual_required`; **no auto-publish yet** | ⚠️ |
| A4 | **Review response** posted to Google | Owner | Draft + approve in Reputation; **posting to GMB is a stub** (status flips, no API call) | ⚠️ |
| A5 | **Negative / 1–2★ review** response | Owner | Needs a **higher-bar gate** (extra confirm, never auto) | 🔲 |
| A6 | **Live-call commitments** (booking, price quote, promise) | Owner | Receptionist captures requests; owner needs booking review + guardrails on what it may promise | ⚠️ |
| A7 | **Generated customer review** (friction-free flow) | Customer + Owner | The *customer* edits & posts it themselves, **never auto-submit** (Google policy). Owner/eng audits | 🔲 |
| A8 | First outreach to a **high-value lead** | Owner | Flag for personal touch | 🔲 |

## B. Owner data-verification, the "garbage in" guard

| # | Situation | Mechanism | Status |
|---|-----------|-----------|--------|
| B1 | Facts the AI quotes **verbatim** (hours, services, **prices**) | Code never "corrects" owner facts → accuracy is on the owner. Needs an explicit **"confirm your facts"** step | ⚠️ |
| B2 | **Uploaded docs / knowledge base** used on calls & chat | Owner approves what the AI may say (`businessDocuments`) | ⚠️ |
| B3 | **Website-enriched description** | Owner reviews before live; Enrich is grounded (never invents) + timestamped | ✅ grounded / ⚠️ review step |
| B4 | **Customer-list import** | Consent + compliance check (TCPA/CAN-SPAM) | ⚠️ |
| B5 | **Account connections** (GBP OAuth, phone forwarding, Stripe) | Owner action, explicit | ⚠️ |

## C. Escalation, low-confidence / sensitive (→ Agent Inbox / Task Queue)

| # | Situation | Mechanism | Status |
|---|-----------|-----------|--------|
| C1 | Caller wants a human / angry / refund | `wantsHuman()` (deterministic) → `<Dial>` handoff | ✅ |
| C2 | AI low-confidence or **off-domain** request | Domain guard + escalated tasks (`awaiting_approval`) + clarification modal | ✅ |
| C3 | Negative review / PR- or legal-sensitive moment | Route to owner before any public action | 🔲 |
| C4 | **Anything touching money** (refunds, discounts) | Always human | 🔲 |
| C5 | Support chat the AI can't resolve | Hand off to Agent Inbox | ✅ |

## D. Engineering-side, platform & technical ("API changes etc.")  ⚠️ *mostly not built*

| # | Situation | Mechanism | Status |
|---|-----------|-----------|--------|
| D1 | **Third-party API breakage/change** (Twilio, SendGrid, OpenAI, Perplexity, Gemini, Google GBP) | **Integration health checks + alerts** so a human is pulled in; today these fail silently | ❌ |
| D2 | **Credential/token lifecycle**, OAuth refresh fail, key rotation/expiry | Alert + human rotates (incl. the GitHub PAT) | ❌ |
| D3 | **Prompt / persona / policy change** affecting all businesses | Staged rollout + review (one bad prompt regresses everyone) | ❌ |
| D4 | **Model / provider swap** (cost vs quality) | Engineering decision; see `docs/LLM_PROVIDER_COST.md` | ⚠️ |
| D5 | **Infra limits**, DB pool exhaustion, rate limits, quotas | Alert + human (already hit the 15-client Supabase cap) | ⚠️ |
| D6 | **Deliverability / registration**, DMARC, A2P 10DLC SMS | Human config | ⚠️ |
| D7 | **DB migrations & deploys** | Engineering approval | ⚠️ |

## E. Compliance / safety, designed-in, both humans

| # | Area | Rule | Status |
|---|------|------|--------|
| E1 | **HIPAA** | PII in call transcripts handled/retained correctly; no diagnosis | 🔲 |
| E2 | **Legal/medical advice** | Receptionist/web-assistant refuse-and-escalate, never improvise advice | ⚠️ |
| E3 | **Review policy** | No fake/incentivized reviews; generated reviews are customer-edited & customer-posted | 🔲 |
| E4 | **TCPA / CAN-SPAM** | SMS consent; email unsubscribe | 🔲 |
| E5 | **Call-recording consent** | 2-party-consent states | 🔲 |

---

## Top gaps to build (priority order)
1. **Integration health monitoring + alerting** (D1/D2), the biggest blind spot; nothing pulls a human in when an API changes or starts erroring.
2. **Negative-review extra-approval gate** (A5/C3).
3. **Generated-review guardrail**, customer-edits-before-post, never auto-submit (A7/E3).
4. **"Confirm your facts" onboarding/settings step** (B1).
5. **Staged prompt/persona rollout** with review (D3).

_Last updated: 2026-06-28._
