# Mova QA release report

December 15, 2026, Eastern Time.

## Release

GitHub main and Vercel production shipped `9e9d53e` for explicit Free, Pro and optional AI + Growth trial signup and accurate rollout copy. `fa0d781` adds the refund UI fix found during Stripe QA. The final production deployment is `mova-2j1ppx7u3-fds-ai-projects.vercel.app` and serves the production aliases. Neither release requires a migration or Edge Function redeploy.

## Results

QA-01 has **5 passed and 2 blocked**. Stripe Connect authorization and actual text receipt remain open. The website and billing changes passed 24 Playwright cases. Ten more browser cases checked refunds, appointment actions and payment settings. The full local database suite passed 1,711 assertions in 100 files. The web unit suite passed 534 tests, and 33 Deno tests passed. Typecheck, lint and build passed. [Case results](test-results.md) · [Defect and retest](defects.md) · [Payment test log](payment-test-log.md)

The messaging pass verified signed Resend delivery, rejection of an invalid signature, duplicate bounce suppression, out-of-order event handling, and a signed Twilio receipt with recorded cost. The SQL tests covered SMS STOP/START and consent. Email inbox receipt, SMS device delivery, OTP and push delivery remain unverified. The local QA stack used no production app data, customer recipients or real funds. [Messaging results](messaging.json)

## Environment and commands

Chromium and Playwright against a local Mova web app, native PostgREST and PostgreSQL, local Edge Function gateway, a seeded copy of Rooted Beauty, and Stripe sandbox. Stylist identity used a disposable local JWT. Provider webhook payloads were replayed into the app locally. Public pages received read-only checks after production deployment. [Provider reproduction setup and commands](repro/README.md)

```sh
corepack pnpm db:test
corepack pnpm fn:check
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm build
corepack pnpm exec vitest run --config apps/web/vitest.config.ts \
  --exclude supabase/functions/_shared/marketing-email.test.ts \
  --exclude supabase/functions/_shared/tenant.test.ts
VITE_AUTH_HCAPTCHA_SITE_KEY='' VITE_AI_CONCIERGE_ENABLED=true VITE_TRIAL_ENABLED=true \
  VITE_SEAT_FILLER_ENABLED=false VITE_REBOOKING_AUTOPILOT_ENABLED=false \
  node scripts/run-e2e.mjs tests/e2e/website.spec.ts tests/e2e/free-trial.spec.ts --workers=3
VITE_AUTH_HCAPTCHA_SITE_KEY='' node scripts/run-e2e.mjs \
  tests/e2e/completed-appointment-payment.spec.ts tests/e2e/payment-settings.spec.ts --workers=2
```

## Remaining release verification

- Fresh Connect authorization needs a sandbox OAuth client ID and matching isolated callback. Rooted Beauty's existing sandbox account verified payments independently.
- A controlled SMS phone and recipient plus controlled email and push destinations are needed for device receipt. Signed callbacks covered Mova's inbound delivery handling.
- Reproduce the remaining QA feedback in this order. Check Settings links during fast navigation (MV-007), guest invalid-email submission (MV-008), and the View my page link (MV-011). Confirm whether Calculator Reset (MV-010) is still part of the intended design.
