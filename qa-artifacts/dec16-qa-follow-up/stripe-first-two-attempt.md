# Stripe QA attempt: Connect and hosted trial

Run date: December 16, 2026 (America/New_York)

This attempt did not change production, deploy functions, or create Stripe objects. Both requested end-to-end checks are **BLOCKED** in the current workspace.

| Check | Status | Evidence and remaining requirement |
|---|---|---|
| Rooted Beauty Stripe Connect sandbox onboarding | BLOCKED | The current local environment has no `STRIPE_CONNECT_TEST_SECRET_KEY`, `STRIPE_CONNECT_TEST_CLIENT_ID`, or `STRIPE_CONNECT_TEST_WEBHOOK_SECRET` in `.env` or `.env.local`. The Connect flow also requires the registered HTTPS callback URL and a Stripe test identity to authorize it. Without the client ID, Mova cannot start the OAuth redirect; this is not a testable end-to-end flow yet. |
| Hosted trial and payment-failure flow | BLOCKED | A Stripe test-mode `STRIPE_SECRET_KEY` is present in `.env.local`, but the isolated local Supabase API (`127.0.0.1:55427`), web app (`127.0.0.1:4177`), and DB port (`55421`) are not listening. Docker and Stripe CLI are not installed in this environment, so there is no local Auth/DB/Edge Function stack or signed Stripe webhook forwarder to exercise Mova's UI and persisted state. A read-only Stripe API connectivity check also failed before receiving an HTTP response because this environment could not connect to Stripe. |

## Evidence checked

- Repository is clean at `4f70ff730e87f6dd8c27ddc05627f340bd32b97e` (`main` aligned with `origin/main`).
- Inspected current Stripe Connect requirements in `supabase/functions/_shared/stripe-connect-routing.ts` and `docs/operations/environments.md`.
- Confirmed the expected Connect settings are the sandbox platform key, Standard OAuth client ID, registered redirect URI, and Connect webhook signing secret.
- Confirmed no local QA listeners are running and no prior isolated QA pointer files are present in `/tmp`.
- The historical [Nov 23 trial report](../trial-sandbox-report.md) records a successful earlier hosted trial and payment-failure run. It is useful evidence of the earlier release, but it does not verify the current release and is not counted as a pass in this attempt.
- The [Nov 30 Connect mode report](../stripe-connect-modes/report.md) records payment flow coverage through an already-connected sandbox fixture. Fresh Stripe-hosted OAuth onboarding remained blocked there as well.

## To unblock

1. Provide the Stripe sandbox Connect platform secret, Standard OAuth client ID, and connected-account webhook signing secret in the local QA environment. Register the HTTPS callback for the QA deployment and provide an authorized Stripe test identity.
2. Start the isolated local Supabase/Postgres/Edge Function stack and the Mova web app, and start the Stripe CLI test listener forwarding signed events to the local billing webhook.
3. Rerun Connect onboarding and hosted trial branches (`free`, `paid-conversion`, and `payment-failed`) against only that isolated environment. Capture the OAuth state, hosted Checkout, webhook, and final UI/DB evidence.
