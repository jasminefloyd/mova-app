# December 16 QA follow-up

Local Mova web build based on GitHub main `775e3a4`, with the changes below. Production was not changed. The attached rerun ledger is preserved with updated acceptance criteria and evidence columns for this pass. [331-case ledger](case-ledger.csv)

## Product fixes

| Case | Change |
|---|---|
| C01-008, C02-011 | Fixed the QR scan locale to English to match the existing public profile and booking policy. Removed the scan language toggle. Older Spanish URLs and stored preferences still open the English public flow. The signed-in locale remains available. |
| W01-007 | The homepage card now describes its existing Guides index destination. |
| S04-011 | The existing-location form identifies Edit hours & rules and the saved location name. English and Spanish browser regressions cover the heading and targeted save payload. |
| W01-006 | Terms and Privacy keep their own browser titles on navigation, reload, and Back. |
| S14-006, S14-007 | Legacy links reach the corresponding tools with query and fragment intact. The separate Autopilot settings page remains gated by the rollout flag. |

## Local verification

- 66 focused Chromium checks and 38 additional lifecycle, signup, and calculator browser checks passed. Typecheck, lint, locale validation, 534 Vitest cases and 1,711 database assertions passed. The DB suite includes trial state transitions, booking expiry, SMS consent, push settings and account closure. [Focused browser](browser.log) · [Additional browser](lifecycle.log) · [Database](database.log)
- Editing the ordinary studio closing time persisted through reload. Cancel wrote nothing, the other location and existing appointments were unchanged, and the test restored the original hours. The initial fixture lacked a street address, so the retest supplied a synthetic one. [Location edit](location-edit.json)
- Ordinary-studio service creation in English and Spanish, persisted payment settings, guest contact validation and client deletion passed against the local API and PostgreSQL. The original report did not establish the historical outcome of CID-153. No production client record was changed. [Ordinary tenant](ordinary-tenant.json)
- Stripe test-mode holds, a $10 deposit, a $40 balance and full and partial refunds were recorded in Stripe and the local database. The local function processed signed replays of the Stripe events. The first run reached a different local workspace for the pay-link API because the synthetic stylist had two memberships. Adding the intended workspace header allowed the retest to reach $0 due with two successful payments. [First attempt](stripe-first-attempt.json) · [Retest](stripe-results.json)
- Rescheduling a paid-deposit booking released its original slot and preserved the payment and balance. Expiring unpaid Stripe Checkout recorded a failed payment, expired the appointment and released its slot. [Reschedule and expiration](reschedule-expiry.json)
- The browser generated and decoded a payment QR and the client paid through its Stripe test checkout. SMS compose opened Stripe Checkout. Signed Resend and Twilio callback fixtures passed, including bounce suppression and duplicate delivery handling. [QR and SMS](qr-and-sms.json) · [Messaging](messaging.json)

## Open verification

- Fresh Stripe Connect OAuth requires a test client ID, a matching registered callback usable from the QA environment, and a consenting test identity.
- Hosted Stripe subscription trial transitions and payment failure by card still need a provider run. The local DB and browser verify their supported state and UI paths.
- Actual OTP, booking email, SMS and push receipt require a controlled delivery environment, owned recipients, and an enrolled device. Local signed callbacks and consent tests exercise backend handling.
- The old CID-153 report has no authoritative delete result in the supplied evidence. The current ordinary-studio delete passed. No production record needs to be changed to resolve the test.
- The 331-case workbook has additional partial, blocked, and unrun rows. This pass keeps the original live results and records current local evidence alongside them.

## Reproduce

Use Node 24.22.2. The browser run uses local API fixtures. The real database and provider checks use the isolated setup from the [prior provider QA](../dec15-provider-qa/repro/README.md). For direct stylist API calls, include the QA workspace header once the disposable stylist has more than one membership.

```sh
corepack pnpm typecheck
corepack pnpm lint
node scripts/check-locales.mjs
corepack pnpm exec vitest run --config apps/web/vitest.config.ts \
  --exclude supabase/functions/_shared/marketing-email.test.ts
PGHOST=/path/to/local/socket PGPORT=55457 PGUSER=postgres corepack pnpm db:test
VITE_AUTH_HCAPTCHA_SITE_KEY='' VITE_AI_CONCIERGE_ENABLED=true VITE_TRIAL_ENABLED=true \
  VITE_SEAT_FILLER_ENABLED=false VITE_REBOOKING_AUTOPILOT_ENABLED=false \
  node scripts/run-e2e.mjs tests/e2e/pwa.spec.ts tests/e2e/website.spec.ts \
  tests/e2e/scheduling-screens.spec.ts tests/e2e/autopilot-design-routes.spec.ts \
  tests/e2e/qa-followup.spec.ts tests/e2e/payment-settings.spec.ts \
  tests/e2e/core-qa-fixes.spec.ts tests/e2e/free-trial.spec.ts --workers=4
VITE_AUTH_HCAPTCHA_SITE_KEY='' VITE_AI_CONCIERGE_ENABLED=true VITE_TRIAL_ENABLED=true \
  node scripts/run-e2e.mjs tests/e2e/account-closure.spec.ts \
  tests/e2e/booking-time-suggestion.spec.ts tests/e2e/stylist-auth.spec.ts \
  tests/e2e/calculator-cta.spec.ts --workers=4
```
