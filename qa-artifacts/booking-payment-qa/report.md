# Booking and payment QA

The banner fix was pushed to GitHub `main` as `108f58e` and verified Ready in Vercel production deployment `dpl_GDmzHdf3JVTiY4iPeRuZ2qJPt1AG`.

**QA result — 5 passed, 1 failed, 0 blocked.** The payment and scheduling systems completed the walkthrough. The paid-deposit display remains open before signoff.

| Step | Result | Verified outcome and evidence |
| --- | --- | --- |
| 1. Sign up | PASS | A fresh account received a six-digit code in the local SMTP inbox and entered onboarding after verifying it in Chromium. [Onboarding](01-email-verified.png) |
| 2. Publish and show the QR | PASS | Published a profile and created a $50 service with a $10 fixed deposit through the UI. Decoded the generated PNG and verified it pointed to the matching local public QR route. [QR](02-profile-qr.png) |
| 3. Book and hold | PASS | Opened the decoded URL from an independent mobile session and booked Dec 1 at 9:00 a.m. ET. The appointment entered `pending_payment`. The active hold had a future expiration and the availability function excluded that slot. [Booking details](03-booking-details.png) |
| 4. Pay the deposit | FAIL | Stripe collected $10 in sandbox and Mova processed the signed webhook, confirmed the booking, and recorded a $40.00 balance. The client page displayed “Deposit due: $0.00.” The stylist view displayed “No deposit required” instead of “Deposit paid” with the $10 amount. [Stripe Checkout](04-deposit-checkout.png) · [Client confirmation](04-confirmed.png) · [Stylist payment panel](05-stylist-rescheduled.png) |
| 5. Reschedule | PASS | Moved the same appointment to Nov 30 at 11:00 a.m. ET from the client’s management link. Both browser sessions showed the new time. Availability reopened the original slot, the balance stayed $40, and Mova still had one successful payment. [Client view](05-client-rescheduled.png) · [Stylist view](05-stylist-rescheduled.png) |
| 6. Collect the balance | PASS | Generated and decoded the stylist’s Get paid QR and used it in the mobile session. The client saw “Payment received” and the stylist saw $0.00 due. Stripe and Mova each recorded exactly two successful payments on the appointment, for $10 and $40. The Mova payment ledger matched. [Get paid QR](06-pay-qr.png) · [Stripe Checkout](06-balance-checkout.png) · [Client receipt](06-payment-received.png) · [Zero balance](06-zero-balance.png) |

## Open defect — Paid deposit reads “No deposit required”

**Severity — Medium.** The booking and settlement worked. The payment panel can lead the stylist to believe a deposit was never taken.

1. Create and publish a $50 service with a $10 fixed deposit at an instant-booking location where the stylist collects payments.
2. Book as a guest, complete the deposit on Stripe Checkout, and wait for confirmation.
3. Open the appointment as the stylist. Check the payment panel, then check the client’s confirmation.

Expected result — The stylist sees $10 paid toward the appointment and $40 due at the visit. The client has clear confirmation that the deposit was paid.

Actual result — The stylist sees “No deposit required” and “$40.00” due. The client sees “Deposit due: $0.00.” Both successful payments and their ledger entries reconciled by the end of the test.

Fix status — Open. No application change was made during this QA pass.

## Stripe sandbox payment log

| Scenario | Amount | Checkout Session | Payment Intent | Webhook | Final Mova state |
| --- | ---: | --- | --- | --- | --- |
| Deposit | $10.00 | `cs_test_a…HuDRmX` | `pi_3UhLOa…shuvt9` | `evt_1UhLO…wvuWqt` | Signed `checkout.session.completed` processed. Payment succeeded, appointment confirmed, $40.00 due. |
| Balance QR | $40.00 | `cs_test_a…ur7dLS` | `pi_3UhLOq…qx898v` | `evt_1UhLO…Sq1ERc` | Signed `checkout.session.completed` processed. Client receipt shown, $0.00 due, two payments total. |

Both Checkout Sessions and their Payment Intents were verified in test mode. The test used synthetic records and Stripe’s test card. The traces omit the hosted payment form and its entered card data. The balance QR is masked in the screenshot.

## Environment and reproduction

Tested commit `108f58e` using the local install as staging at `http://localhost:4177`. Playwright used Chromium with a 1200 px stylist session and a separate 390 px mobile guest session. The disposable stack used local Postgres, Supabase Auth, PostgREST, an SMTP inbox, and a Deno gateway running the repository’s Edge Functions. The gateway adapts the entry points for local Deno. The Stripe CLI forwarded real Connect sandbox webhook events. An active sandbox Connect account was attached to the isolated stylist fixture. Stripe Connect OAuth and photo storage were outside the tested flow.

Run from the repository root with the isolated local services running and a fresh local database or an unused sandbox connection fixture. The settings and checkpoint files live in the private temp directory and contain test access values.

```sh
source /tmp/mova-booking-qa-tools/settings.sh
node qa-artifacts/booking-payment-qa/run.mjs
# Resume from a checkpoint after a harness interruption
QA_RESUME=true node qa-artifacts/booking-payment-qa/run.mjs
# Verify the completed appointment without creating or submitting a payment
node qa-artifacts/booking-payment-qa/verify-final.mjs
python3 qa-artifacts/booking-payment-qa/sanitize-trace.py
```

The completed run resumed from its existing Checkout Session after correcting the Playwright locator for Stripe’s payment iframe. The final read-only check reverified the receipt, both rescheduled displays, both test payments, and both ledger entries.

[Machine-readable results](results.json) · [Sanitized local requests](local-requests.json) · [Stylist trace](stylist-trace.zip) · [Client booking trace](client-booking-trace.zip)
