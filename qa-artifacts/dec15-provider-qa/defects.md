# Defects and retests

## Refund succeeds at Stripe while Mova leaves the confirmation open

**Severity** High. A stylist could interpret an accepted refund as failed and retry.

1. Open a confirmed sandbox appointment with a card payment.
2. Select Refund, choose a partial amount, and submit.
3. Return the current Edge Function response with its status in `data.status`.

**Expected** The dialog closes, a confirmed or pending status appears, and the payment history reflects the refund. A fully refunded payment remains visible in the history after reloading the appointment.

**Observed** The original UI looked for the top-level `status` and left the confirmation dialog open. Its refreshed history could show the successful refund behind the dialog. [Original browser failure](refund-browser-before.md)

**Fixed and verified** The UI now reads `data.status` and retains full refund history. Browser regressions covered full and partial refunds and reload. In the sandbox retest, Stripe returned and Mova showed a $3 partial refund and a $25 full-remaining refund. [Sandbox browser retest](refund-ui.json) · [Saved history](refund-confirmed.png)

## Intermittent hosted Checkout completion in automation

Two deposit submissions timed out in hosted Stripe Checkout before the desktop retry succeeded. A QR checkout showed a retry message and remained unpaid on its first attempt. A fresh Chromium session paid the same link and the app recorded one payment. No Mova code change was attributed to the initial Checkout timeouts. [First attempt](first-attempt.json) · [Second attempt](second-attempt.json) · [QR first attempt](qr-and-sms.json) · [Verified QR retest](qr-retry.json)
