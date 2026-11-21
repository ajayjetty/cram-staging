# Vertical Architecture, how Cram scales across industries

> The question this answers: *"Can we keep a shared base for everyone, go DEEP
> into one industry, and reuse features across industries, without it turning
> into spaghetti?"* Yes, if we hold to the three-layer model below. This doc is
> the spec the Python backend should mirror.

## The three layers

```
┌──────────────────────────────────────────────────────────────┐
│ 1. CORE PLATFORM  (shared by every business, vertical-agnostic)│
│    auth · businesses · customers (the CRM spine) · the AI       │
│    orchestrator · cross-cutting services (LLM, email, SMS,      │
│    storage, scheduler)                                          │
├──────────────────────────────────────────────────────────────┤
│ 2. CAPABILITY MODULES  (reusable, opt-in features)             │
│    reviews · reviewWall · campaigns · offers · receptionist ·   │
│    appointments · social · geo · coMarketing · analytics ·      │
│    loyalty · auto(vehicles+DVI) · …                             │
│    Each = its own tables + router + UI page + orchestrator      │
│    actions. Self-contained. Knows nothing about "which vertical"│
├──────────────────────────────────────────────────────────────┤
│ 3. VERTICAL PACKS  (thin config per industry, NOT code)       │
│    declares which capabilities are ON + vertical defaults       │
│    (terminology, schedules, templates, seed content)            │
└──────────────────────────────────────────────────────────────┘
```

**The golden rule:** industry-specificity lives ONLY in layer 3 (and in a
capability's *config*, never its core logic). If a `if (vertical === "auto")`
leaks into layer 1 or 2, that's the bug that eventually rots the platform.

## The capability registry (the spine)

`server/capabilities.ts` is the single source of truth for *what a business gets*:

```ts
capabilitiesFor(industry, vertical) -> Capability[]   // base + unlocked verticals
hasCapability("auto", industry, vertical) -> boolean
```

Every gate, a router guard, a nav item, a page, an orchestrator action, asks
the registry. Adding a vertical feature = **add a Capability + a matcher here**,
then gate on `hasCapability()`. Do NOT sprinkle new `supportsX()` functions around
(we consolidated the old `supportsLoyalty`/`supportsAuto` into the registry;
they're now thin wrappers over it).

This keeps gating O(1 lookup) instead of O(verticals × features) scattered checks
- which is exactly what stops it becoming spaghetti at 20+ verticals.

## Going DEEP into a vertical (without one-off code)

"Deep" should mostly mean **composing capability modules + config**, not new
bespoke code. The Auto vertical is really:

- a **vehicle capability** (vehicles table + Garage UI), CRM spine extension
- a **predictive-service capability** = generic engine + auto's *config* (the
  maintenance schedule), `server/autoService.ts`
- a **digital-inspection capability** (photo → AI explanation → customer approve)
- + base capabilities everyone has (reviews, campaigns, receptionist…)

When you go deeper (dealership tools, tire-specific flows), you add another
capability or extend one, you don't fork the platform.

## Reusing a feature ACROSS verticals ("add something from here to there")

This is the highest-leverage move and the reason to keep capabilities
vertical-agnostic. Examples of primitives that serve many verticals:

| Primitive (build once) | Auto | Medical/Dental | Home services | Legal |
|---|---|---|---|---|
| **AI Approval Flow** (findings → plain-English AI explanation → customer approve/decline + running total) | Digital Vehicle Inspection | Treatment plan | Repair estimate | Engagement/scope approval |
| **Predictive reminders** (from usage/time + a schedule) | Service due | Recall/physical due | Filter/tune-up due | Annual review |
| **Loyalty** |, |, | membership |, |
| **Review wall / DVI-style trust page** | inspection report |, | quote page |, |

Today the DVI is auto-specific. The moment a 2nd vertical needs it (dental
treatment plans is the obvious next), **generalize it into an `approvalFlow`
capability** and have both verticals configure it. That refactor is cheap now,
expensive after it's copy-pasted three times.

## Data model principle

- **Core owns the spine:** `businesses`, `customers`. One customer record, many
  capabilities hang off it.
- **Capabilities extend via FK, never fork:** `vehicles.customerId → customers.id`,
  `loyaltyMembers.customerId → customers.id`. A vertical adds tables that
  reference the spine; it does not duplicate the customer.
- Every query stays scoped by `businessId` (multi-tenant).

## How to add a NEW vertical (the checklist)

1. **Onboarding** maps it to an `industry` + `vertical` string.
2. **Registry**: add any new `Capability` + its matcher in `capabilities.ts`.
3. **Capability modules**: reuse existing ones; build a new module only if the
   vertical needs something genuinely new (own tables + router + page + actions).
4. **Vertical pack / config**: defaults, templates, schedules, seed content.
5. **Gate** the nav/page/router/actions on `hasCapability()`.

No existing vertical's code is touched. That's the scalability test, adding
industry #15 must not require editing industry #3.

## Python mapping (for the mirrored backend)

The pattern is framework-agnostic; in FastAPI:

- **Core** = the app + shared SQLAlchemy models (`Business`, `Customer`) + shared
  services (LLM/email/SMS/storage) + the orchestrator.
- **Capability module** = a package with its own `APIRouter`, models, and
  orchestrator-action handlers. Mounted once; self-contained.
- **Registry** = `capabilities.py` with `capabilities_for(industry, vertical)` and
  a FastAPI dependency `require_capability("auto")` used to guard routes.
- **Vertical pack** = a config/manifest module (dict or Pydantic model) per
  industry: enabled capabilities + defaults + templates.
- **Gating** = the `require_capability` dependency + a `GET /capabilities`
  endpoint the frontend uses to build the nav in ONE call (replacing per-feature
  `loyalty.get`/`auto.status` probes).

**Advice:** have the Python version start from the registry + capability-module
structure directly, don't mirror the older ad-hoc `supportsX()` gates.

## Current state & recommended next steps

- ✅ Additive vertical features (own router/tables/page), already the pattern.
- ✅ Shared CRM spine; verticals extend via FK.
- ✅ Capability registry (`server/capabilities.ts`), consolidated the gates.
- ⏭️ **Frontend**: replace per-feature nav probes with one `GET /capabilities`.
- ⏭️ **Generalize the DVI** into a reusable `approvalFlow` capability when the 2nd
  vertical needs it (dental/medical treatment plans, contractor estimates).
- ⏭️ **Orchestrator actions**: keep registering vertical actions through the same
  capability gate so the AI only offers what the business actually has.
