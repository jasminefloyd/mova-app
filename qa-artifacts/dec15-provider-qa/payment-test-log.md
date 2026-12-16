# Stripe sandbox test log

All provider records came from Stripe sandbox. The harness fetched actual Stripe events and signed them with the isolated callback secret for replay to the real local Mova webhook handler. The replay proves processing and idempotency. Hosted webhook forwarding was outside this setup.

| Scenario | Redacted Stripe references | Webhook and final app state |
|---|---|---|
| Rooted Beauty charge-enabled sandbox account | `acct_1UhLB…qKMcI` | Sandbox account attached to the isolated demo fixture. |
| Browser guest deposit, $10.00 | `cs_test_a0…K9H45`, `pi_3Un9ZlG…sfITE`, `evt_1Un9Zn…batHz` | Checkout completion processed. Appointment confirmed, $40.00 due. |
| Separate deposit and balance | `cs_test_a0…Xl7Dm`, `pi_3Un9USG…a8xXg`, `evt_1Un9UT…WsHBL` | Slot was held before deposit. Two succeeded records after paying the $40.00 balance, with $0 due. |
| Payment from UI-generated QR, $50.00 | `cs_test_a0…W1kXe`, `pi_3Un9aHG…ujG6U`, `evt_1Un9aJ…VSpaj` | Checkout completion replayed twice. Mova showed $0 due. Browser showed Payment received. |
| Full $10.00 deposit refund | `re_3Un9USG…EYGWj`, `evt_3Un9US…sTLU0` | Succeeded in Stripe and Mova. Duplicate refund event replay processed. |
| Partial $12.00 refund | `re_3Un9WeG…hsxk9`, `evt_3Un9We…2Y7Ol` | Succeeded in Stripe and Mova. Duplicate refund event replay processed. |
| Partial $3.00 refund after UI fix | `re_3Un9WeG…RCjdE`, `evt_3Un9We…d5PUB` | Stripe and local ledger agreed. The browser showed the exact amount. |
| Full remaining $25.00 refund after UI fix | `re_3Un9WeG…spGOU`, `evt_3Un9We…rMXQA` | Provider success and local confirmation. History remained visible after reload. |

[Guest browser evidence](guest-browser.json) · [Full payment and initial refunds](follow-up.json) · [QR retest](qr-retry.json) · [Refund browser retest](refund-ui.json)
