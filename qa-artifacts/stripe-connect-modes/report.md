# Stripe Connect mode QA

November 30, 2026. Local Mova web, Supabase Auth, PostgREST, and Deno gateway with a verified Stripe sandbox key and a test connected account. Chromium used separate stylist and mobile client sessions. The checkout fixture used Rooted Beauty’s fixed business ID in the isolated database and an attached sandbox account.

| Check | Result | Evidence |
| --- | --- | --- |
| Demo routing and audit | PASS | pgTAP verifies admin-only access, an audit reason, Rooted’s sandbox-only route, and rejection of sandbox on another stylist. |
| Demo refresh | PASS | pgTAP verifies scheduled refresh with a sandbox connection. The refresh preserves that connection and refuses a live one. |
| Booking hold and deposit checkout | PASS | The $10 sandbox checkout created an active hold. Stripe forwarded a signed completion event, Mova confirmed the appointment, and the remaining balance was $40. |
| Deposit shown in the app | FAIL → PASS | Both screens initially mislabeled a successful deposit. The same appointment showed **Deposit paid $10.00** in both views after the fix. [Client](retest-client-deposit.png) · [Stylist](retest-stylist-deposit.png) |
| Reschedule | PASS | A client reschedule changed the appointment time, restored the original slot, and carried the $10 deposit forward. |
| Balance checkout | PASS | The stylist generated a QR for $40. Stripe forwarded the completion event, Mova posted the payment, and the balance reached $0 with two successful charges. |
| Fee allocation | PASS | Stripe applied Mova fees of $0.15 and $0.60. The local reconciliation worker posted the separate Stripe fees of $0.59 and $1.46 to the ledger. |
| Sandbox refund | PASS | The stylist issued a $1 partial refund. Stripe and Mova recorded success. The actual Stripe `refund.created` event was retrieved from the sandbox and replayed with the local signing secret. Mova marked it processed. |
| Stripe-hosted sandbox onboarding | BLOCKED | The Standard OAuth sandbox Connect client ID and a registered callback are required to prove the full redirect and code exchange. Payment QA used an already-active sandbox fixture. |
| Live pilot | BLOCKED | Requires live Connect credentials, a connected pilot stylist, and approval for the live test and production rollout. Existing subscription credentials identify the Jasmine Floyd platform account. |

The database suite passed 1,553 assertions across 89 files. Browser-facing unit tests and provider fixtures passed 515 tests. Typecheck, lint, locale validation, the production build, and Deno checks passed.

Run from the repository root with local PostgreSQL available and `PGHOST`, `PGPORT`, and `PGUSER` set for the local server.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm db:test
pnpm fn:check
```

Use the Stripe Connect instructions to configure a real sandbox OAuth redirect and both Connect endpoints. [Environment setup](../../docs/operations/environments.md#stylist-stripe-connect)
