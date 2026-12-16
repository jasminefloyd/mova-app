# QA-01 case results

December 15, 2026, Eastern Time. The case IDs and use cases come from the supplied QA ledger. Guest and stylist browser checks used English.

| Case | Use case | Result | Evidence |
|---|---|---|---|
| S06-005 | Connect Stripe | BLOCKED | An existing charge-enabled sandbox Connect account was attached to the isolated Rooted Beauty fixture. A new OAuth connection needs a Stripe sandbox OAuth client ID, a matching callback for the isolated deployment, and a test account available to authorize it. |
| S06-007 | Turn deposits on or off | PASS | The stylist switched deposits off, verified the setting after reload, and switched them back on. Only the missing OAuth availability flag was supplied by the browser fixture. Stripe status and settings writes used the actual endpoints. With deposits off, a booking confirmed with $0 due up front. With deposits on, Checkout captured $10 and left $40 due. [Switch evidence](deposit-switch.json) · [Booking state](qr-and-sms.json) · [Captured deposit](guest-browser.json) |
| S09-010 | Refund a card payment in full | PASS | Stripe refunded an entire $10 test deposit. The real browser retest refunded the full remaining amount on a separate payment and showed the result after reload. Browser regression also covers a single full refund against the function response shape. [Provider result](follow-up.json) · [Browser retest](refund-ui.json) |
| S09-011 | Refund part of a payment | PASS | Stripe returned a $12 partial refund. The corrected browser flow created an additional $3 partial refund, showed confirmation, and matched the provider record. [Provider result](follow-up.json) · [Browser retest](refund-ui.json) |
| S10-001 | Send a pay link by text | BLOCKED | The app generated an SMS compose link containing the payment URL, and the link resolved to sandbox Checkout. Confirming delivery requires a controlled SMS-capable device and recipient. [Compose evidence](qr-and-sms.json) |
| S10-002 | Show a pay QR | PASS | The browser generated the QR. Its decoded URL opened Stripe Checkout. A fresh-browser retry of the same link captured $50, showed Payment received, and left $0 due. [QR evidence](qr-and-sms.json) · [Retest](qr-retry.json) · [Receipt](qr-payment-received.png) |
| C02-009 | Book and pay a deposit | PASS | From the public booking page, the guest selected a time and paid $10 in Stripe Checkout. Mova showed confirmation and $40 due. A separate booking test verified that the initial slot hold excluded another client. [Browser steps and payment](guest-browser.json) · [Hold](results.json) |

The two website fixes separately passed 18 website and six billing browser cases. See the release assessment for delivery and locale coverage.
