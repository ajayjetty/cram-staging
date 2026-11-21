# CRM / Contacts, Loyalty, Offers, Vertical (Garage)

Back to [index](README.md). Related: [reputation.md](reputation.md) (review-requests customer path), [marketing.md](marketing.md) (offers usage).

> **Two routers share the `customers` table:** `retention` (CRM view + persona + consent) and `reviewRequests` (see [reputation.md](reputation.md)). Vertical features are **capability-gated** via `server/capabilities.ts`.

---

## Contacts (CRM spine), `retention` router
- **What it does:** Central customer list per business; auto-classifies each into a persona (new/regular/occasional/lapsed/lost) from visit history; tracks per-channel consent.
- **UI entry:** Sidebar "Contacts" → `/contacts` → `client/src/pages/Retention.tsx`.
- **tRPC** (`retention`, `routers.ts:3429`): `listContacts`, `stats`, `addContact`, `importContacts`, `updateContact`, `deleteContact`; events: `listEvents`, `createEvent`, `generateEventCampaign`.
- **Files:** `server/routers/retention.ts:48` (router), `:24` `computePersona`, `:57` `stats`. Table `customers` (`drizzle/schema.ts:813`): `tags`, `persona`, `optInSms`/`optInEmail` (default true), `lastVisitDate`, `totalVisits`, `source`.
- **Persona flow:** `computePersona` buckets by days-since-lastVisit (>90 lost, >30 lapsed) and totalVisits; computed on read unless stored.

## Consent toggles (email / SMS opt-in)
- **UI:** two toggle buttons per contact row (`Retention.tsx:179`/`:182`) → `updateContact.mutate({ optInEmail|optInSms })`.
- **Gotchas:** Opt-in defaults **true** (opt-out model). ⚠️ Consent flags are **stored but not enforced** in every send path, `sendReviewRequest`/auto-reminders don't currently filter on them. (Enforcement is a known gap.)

## Auto-capture from calls
- **Contacts are NOT auto-inserted from calls.** The only call-driven auto-create is a **pending appointment** (see [appointments.md](appointments.md)); it stores `customerName`/`customerPhone` on the appointment row but creates no `customers` row. Customers come from manual/CSV/assistant only.

---

## Loyalty (punch-card), capability-gated
- **What it does:** "Buy N, get a reward" punch card; owner configures threshold/reward/earn-label; logs visits; members earn/redeem.
- **UI entry:** Sidebar "Loyalty" (gated `"loyalty"`) → `/loyalty` → `client/src/pages/Loyalty.tsx`.
- **tRPC** (`loyalty`, `routers.ts:3434`): `get` (`{supported, program}`), `save`, `members`, `eligibleCustomers`, `recordVisit`, `redeem`.
- **Files:** `server/routers/loyalty.ts:22`; `recordLoyaltyVisit` (`db.ts`); tables `loyaltyPrograms` (`schema.ts:567`, threshold default 10), `loyaltyMembers` (`:581`).
- **Who has it:** capability `"loyalty"` in `server/capabilities.ts:30-37`. **Excluded:** dental, legal, medical, realestate. Always on: restaurant, retail; else vertical regex (café/coffee/bar/salon/spa/barber/gym/fitness/bakery/dispensary…). Gate: `supportsLoyalty` (`capabilities.ts:59`).
- **recordVisit flow:** `recordLoyaltyVisit` increments punches; at threshold → `earned:true`, resets, `rewardsEarned++`, feed "🎉 …earned".
- **Gotchas:** `get` returns `supported:false` for gated verticals (page shows a "not a fit" state). Visits can also be logged **by voice** via the command bar (`record_loyalty_visit`).

---

## Offers (promotions), `offers` router
- **What it does:** Time-boxed promos (percent_off/bogo/freebie/bundle/event/other, audience all/new/lapsed/vip/loyalty). Active offers are injected into **marketing + receptionist** context; expired ones auto-tidied.
- **UI entry:** Sidebar "Offers" → `/offers` → `client/src/pages/Offers.tsx`.
- **tRPC** (`offers`, `routers.ts:3433`): `list` (`:33`), `create` (`:39`), `update` (`:55`), `remove` (`:76`). Command bar: `execCreateOffer` (`routers.ts:1342`).
- **Files:** table `offers` (`schema.ts:449`); `buildOffersContext` (`businessContext.ts:86`); expiry `scheduler.ts:153` `processExpiredOffers`.
- **Gotchas:** `getActiveOffers` already date-filters, so a not-yet-DB-expired offer stops being promoted on time; the scheduler only tidies stored `status` + notifies. The end from the command bar is `endsOn`, an ISO day Claude typed (owner tz, end of day; 10-05). See [marketing.md](marketing.md) for how offers feed every channel.

---

## Vertical, Garage (Auto), capability-gated `"auto"`
Router `auto` (`routers.ts:3436`), page `client/src/pages/Garage.tsx`, gate `supportsAuto` (`capabilities.ts:62`).

### Vehicle-aware CRM
- **tRPC:** `auto.status/vehicles/customers/addVehicle/updateMileage/remove/history/addService`.
- **Files:** `server/routers/auto.ts:118` (router), `:127` vehicles (overdue-first via `predictNextService`), `:149` addVehicle (can inline-create owner), `:201` addService. Prediction/`draftServiceReminder` in `server/autoService.ts`. Tables `vehicles` (`schema.ts:471`), `vehicleServices` (`:495`, status completed|declined|recommended).
- **Gotchas:** Completed service resets the maintenance clock. Vehicle owner is nullable (walk-in).

### VIN decode (NHTSA)
- `auto.decodeVin` (`auto.ts:272`) → `autoService.ts:87` → `GET vpic.nhtsa.dot.gov/api/vehicles/decodevin/{vin}?format=json`.
- **APIs:** NHTSA vPIC, **free, no key.** Input 11–20 chars.

### Declined-job win-back + service reminders (direct-send)
- **What it does:** Highest-ROI follow-ups. Preview the exact recipient/channel/copy, then **direct-send** (email/SMS, no Marketer round-trip) or **draft** into the Marketer HITL queue.
- **UI:** inline `FollowupPreview` (`Garage.tsx:27`) with Email/SMS toggle + editable body.
- **tRPC:** `auto.declined`, `previewWinback`, `sendWinback`, `draftWinback`; `previewReminder`, `sendReminder`, `draftReminder`.
- **Files:** `auto.ts:280` declined (newest-first), `:72` shared `sendDirect` (records a `campaign` for history + feed).
- **APIs:** `TWILIO_*` (SMS, gated `isTwilioConfigured`); `RESEND_API_KEY`/`SENDGRID_API_KEY` + from-email (gated `isSendGridConfigured`).
- **Gotchas:** `sendDirect` throws `BAD_REQUEST` if no email/phone on file. If a provider is unconfigured, it records the campaign as `approved` (not `sent`) and is **honest in the feed** ("nothing was sent"). `send*` = direct (no HITL); `draft*` = Marketer approval.

### AI Digital Vehicle Inspection
- **tRPC:** `auto.listInspections`, `createInspection`, `publicInspection` (public), `decideItem` (public).
- **Files:** `auto.ts:369` createInspection (LLM explanations, share link `${APP_URL}/inspection/{token}`), `:432` decideItem (declined → `insertVehicleService status:"declined"`). Public report `/inspection/:token` → `client/src/pages/InspectionReport.tsx`.
- **Gotcha:** A customer **decline auto-logs a declined service**, closing the loop back into the win-back list.
