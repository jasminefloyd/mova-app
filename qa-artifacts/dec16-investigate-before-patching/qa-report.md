# Final R4 investigation

Tested the local working tree based on `ba13302`, including the previously pending QA changes. Browser API fixtures cover the interactions. Local PostgreSQL fixtures cover persistence and ledger arithmetic. The supplied R4 results still describe the original run.

| Case | Finding | Evidence |
| --- | --- | --- |
| S05-002 | The service form rejected Save when no location was selected and made zero writes. After selecting the location, mouse, emulated touch and keyboard each saved one inactive $85 service with a 60-minute duration and 10-minute buffer. The fixture-backed list still showed the service after a fresh navigation. The first run’s result locator matched both the name and the fallback description. The retest used a distinct description. | [Chromium](chromium.log) · [WebKit](webkit.log) · [Earlier local API and DB evidence](../dec16-qa-follow-up/ordinary-tenant.json) |
| W01-010 | The Terms article link reached the correctly titled Privacy page by mouse, emulated touch and keyboard. The email links have the configured `mailto:` target, and Google’s external policy destination resolved. A physical phone and a configured external mail app were outside the local run. | [Chromium](chromium.log) · [WebKit](webkit.log) · [Google policy destination](https://developers.google.com/terms/api-services-user-data-policy) |
| S10-008 | Fixed the static 1.5% Money label. The month displays the posted fee amount and explains the distinction between bookings and recorded payments. A synthetic month reproduced $1,110 service value and $900 collections with $110 unpaid and $100 previously posted before cancellation. Deleting the synthetic client retained the totals. The fixture demonstrates one way the gap occurs. The specific production records behind the R4 totals were outside this run. | [Browser](chromium.log) · [Rollback fixture](ledger-and-reschedule.sql) · [Database output](fixture.log) |
| S09-005 | The stylist picker accepted a supplied alternative and posted the selected time. PostgreSQL accepted an independently eligible slot during studio hours and stored the new time with the original duration. The prior Stripe sandbox run also confirmed the original slot reopened and the deposit and balance carried over. The R4 demo appointment had no independently established alternative. The stylist picker currently queries public booking availability, which can exclude paused services or locations with an unavailable deposit checkout. These are separate edge cases to check if the empty result recurs. | [Browser](chromium.log) · [Database output](fixture.log) · [Earlier sandbox evidence](../dec16-qa-follow-up/reschedule-expiry.json) |

Recorded-payment switch coverage includes disabling Other, reading it after reload and in a separate tab, and verifying the database rejects recording a payment through that disabled method. The existing guide, location editor, legal titles, and Growth redirect regressions ran alongside these checks.

The final runs passed 57 Chromium tests, 10 WebKit tests, and 706 database assertions. [Database regression suite](database.log) · [Service, payment settings, and client persistence](persistence.log)

The Money fix is a display change. Whether canceled bookings should be excluded from service value is an accounting policy decision. This pass leaves the original financial records as observed. The current changes are local.

## Reproduce

Use Node 24 and local PostgreSQL with pgTAP. Run browser checks from the repo root.

```sh
VITE_AUTH_HCAPTCHA_SITE_KEY='' VITE_AI_CONCIERGE_ENABLED=true VITE_TRIAL_ENABLED=true \
  VITE_SEAT_FILLER_ENABLED=false VITE_REBOOKING_AUTOPILOT_ENABLED=false \
  node scripts/run-e2e.mjs tests/e2e/r4-investigation.spec.ts \
  tests/e2e/booking-time-suggestion.spec.ts tests/e2e/payment-settings.spec.ts \
  tests/e2e/money-activity.spec.ts tests/e2e/core-qa-fixes.spec.ts \
  tests/e2e/website.spec.ts tests/e2e/scheduling-screens.spec.ts \
  tests/e2e/autopilot-design-routes.spec.ts --workers=4
```

Run the focused WebKit checks with the same Playwright runner. An initial direct invocation omitted the synthetic Supabase environment and failed at fixture setup.

```sh
VITE_AUTH_HCAPTCHA_SITE_KEY='' node scripts/run-e2e.mjs --browser=webkit \
  tests/e2e/r4-investigation.spec.ts tests/e2e/booking-time-suggestion.spec.ts \
  tests/e2e/money-activity.spec.ts --workers=2
```

For the database checks, set `PGHOST`, `PGPORT` and `PGUSER` for a disposable local server, then run:

```sh
node scripts/db-test.mjs 00
node scripts/db-test.mjs 0152
psql -X -d mova_test_template -f qa-artifacts/dec16-investigate-before-patching/ledger-and-reschedule.sql
```
