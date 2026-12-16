# December 15 QA closeout

The original report, the implementation checklist, and all 331 supplied case IDs were reviewed. This closeout distinguishes product remediation from case coverage. [Updated case ledger](case-ledger.csv)

## Findings

| Finding | Result | Evidence |
|---|---|---|
| MV-001 · Service creation | Live since `e237da7`; ordinary business retest passed | Active and paused service saves survived reload. The active service appeared only at the selected location. A separate active-service save in Spanish also passed. [Ordinary business evidence](ordinary-tenant.json) |
| MV-002 · Client deletion | Live since `e237da7`; ordinary business retest passed | The client disappeared on reload and from the database. The appointment and its service value remained. [Ordinary business evidence](ordinary-tenant.json) |
| MV-003 · Recorded payment settings | Live since `e237da7`; ordinary business retest passed | Other persisted off across reload and was absent in a new payment tab. The SQL suite also covered toggling it back on. [Ordinary business evidence](ordinary-tenant.json) |
| MV-004 · Signup policy links | Live since `ac17549`; browser regression passed | Terms and Privacy opened by keyboard without clearing signup fields. [Focused browser run](browser-final.log) |
| MV-005 · Quick-add validation | Live since `ac17549`; browser regression passed | Invalid contact fields block submission. A lost response can be retried without a duplicate, and phone-only and email-only clients can be saved and searched. [Focused browser run](browser-final.log) |
| MV-006 · Free versus trial | Live since `9e9d53e`; browser regression passed | Free, Pro, and optional trial have separate destinations. Website copy and the account UI agree about when a card is required. [Focused browser run](browser-final.log) |
| MV-007 · Settings startup | Fixed and verified locally | Settings used the unresolved business UUID for navigation and temporarily assigned `/login` to all eight links. Links now use the verified workspace route. Verified with delayed identity and back navigation in two workspaces. [Before](browser-before.log) · [After](browser-final.log) |
| MV-008 · Guest contact validation | Fixed and verified locally | Invalid email could enable the button. The booking button now stays disabled and indicates the invalid field. The Edge Function shares the same rules and returns 422 before creating an appointment. Valid email-only and phone-only paths were exercised in the instant and request browser fixtures. The actual local endpoint confirmed an email-only booking. The public booking UI is English-only per product settings. [Browser](browser-final.log) · [Actual server and database](ordinary-tenant.json) |
| MV-009 · Automation availability copy | Live since `9e9d53e`; browser regression passed | The Home and Features pages present Seat Filler and Rebooking Autopilot as coming soon with rollout off. [Focused browser run](browser-final.log) |
| MV-010 · Calculator Reset | Owner-approved, implemented and verified locally | Reset restores the original sample values, setup choices, and yearly view, and closes the breakdown. Keyboard and narrow-viewport tests cover a $1,600 estimate, the break-even result, and reset. WebKit also uncovered a focus-return issue when dismissing the breakdown offer. The trigger now retains focus after dismissal. [WebKit before](webkit-before.log) · [WebKit after](webkit-after.log) |
| MV-011 · View my page | Fixed and verified locally | The published profile opens from a real link in the same tab, including with keyboard and popup scripts blocked. The unpublished fixture still offers Publish. [Before](browser-before.log) · [After](browser-final.log) |
| QA-01 · Refund confirmation defect found during verification | Live since `fa0d781`; browser regression passed | A successful refund closes the confirmation dialog and survives reload, including a full refund. [Provider defect and retest](../dec15-provider-qa/defects.md) |

## Remaining coverage

The updated ledger shows **20 passed, 18 partial, 2 blocked, and 291 not run** against the case-specific evidence. Playwright, Vitest, and database suite totals describe their own coverage and do not replace the workbook outcomes.

- **S06-005** needs a test-mode Stripe Connect OAuth client ID, registered isolated callback, and a test account to authorize. Stripe payment tests passed using an already connected sandbox account.
- **S10-001** needs a controlled SMS device and recipient. The real app composed the SMS and the URL opened Stripe Checkout. Actual OTP, email inbox, SMS and push delivery also remain unverified. The signed receipt and suppression tests remain valid. [Provider QA](../dec15-provider-qa/qa-report.md)
- Physical mobile devices, native Safari, and untested language and workbook combinations remain outside the verified scope. Playwright WebKit covered the Safari engine with mobile-size layouts.
- The local fixes need a web deployment and a `booking-create` Edge Function redeploy for production. They require no database migrations.

## Verification runs

- Production reference `fa0d781`, plus the local fixes reviewed here. No production test writes or live payments.
- Browser regressions used loopback, locally controlled API fixtures, and either Chromium or WebKit. For ordinary-business retests, the UI used Deno and PostgREST against PostgreSQL with an actual non-demo membership and disposable local auth. Track the earliest harness selector failures separately. [First attempt](ordinary-tenant-first-attempt.json) · [Verified ordinary tenant](ordinary-tenant.json)
- Full Chromium regression first pass ran 198 cases, with 188 passes. Ten failed because they expected features to be enabled, used stale calculator URLs, or depended on an incomplete payment response fixture. The relevant regressions all passed in the 21-case targeted run with the applicable flags and corrected fixtures. [Initial sweep](browser-broad-first-run.log) · [Targeted retry](browser-flag-retests.log)
- The final focused Chromium suite passed 74 cases. [Focused browser run](browser-final.log)
- WebKit retest passed the 26 website, locator, and calculator cases. [WebKit output](webkit-after.log)
- Typecheck, lint, 534 Vitest tests, four Node checks, and 33 Deno tests passed. The default Vitest glob also picked up the Deno marketing email test and failed to load it in Node. The command below runs that file through the existing Deno suite.
- PostgreSQL passed 100 files and 1,711 assertions. [Database output](database.log)

```sh
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm fn:check
corepack pnpm db:test
corepack pnpm exec vitest run --config apps/web/vitest.config.ts \
  --exclude supabase/functions/_shared/marketing-email.test.ts
node --test scripts/check-direct-reads.test.mjs scripts/check-public-locale-contrast.test.mjs
VITE_AUTH_HCAPTCHA_SITE_KEY='' VITE_AI_CONCIERGE_ENABLED=true VITE_TRIAL_ENABLED=true \
  VITE_SEAT_FILLER_ENABLED=false VITE_REBOOKING_AUTOPILOT_ENABLED=false \
  node scripts/run-e2e.mjs tests/e2e/qa-followup.spec.ts tests/e2e/calculator-cta.spec.ts \
  tests/e2e/core-qa-fixes.spec.ts tests/e2e/free-trial.spec.ts tests/e2e/stylist-auth.spec.ts \
  tests/e2e/website.spec.ts tests/e2e/payment-settings.spec.ts tests/e2e/completed-appointment-payment.spec.ts \
  --workers=4
```
