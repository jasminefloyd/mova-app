# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: completed-appointment-payment.spec.ts >> refund confirmation reads the actual Edge Function response and updates the appointment
- Location: tests/e2e/completed-appointment-payment.spec.ts:109:5

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByRole('dialog', { name: 'Confirm this refund' })
Expected: 0
Received: 1
Timeout:  5000ms

Call log:
  - Expect "toHaveCount" getByRole('dialog', { name: 'Confirm this refund' }) with timeout 5000ms
  - waiting for getByRole('dialog', { name: 'Confirm this refund' })
    14 × locator resolved to 1 element
       - unexpected value "1"

```

# Page snapshot

```yaml
- main [ref=f1e2]:
  - main [ref=f1e4]:
    - generic [ref=f1e5]:
      - button "Back to calendar" [ref=f1e6] [cursor=pointer]
      - strong [ref=f1e8]: Appointment
      - generic [ref=f1e9]:
        - button "Help with this screen" [ref=f1e10] [cursor=pointer]
        - button "More options" [ref=f1e14] [cursor=pointer]
    - group [ref=f1e17]:
      - generic [ref=f1e18]:
        - generic [ref=f1e19]: Confirmed · booked instantly
        - heading "Hydration treatment" [level=1] [ref=f1e21]
        - generic [ref=f1e22]: AID 1
      - generic [ref=f1e24]:
        - generic [ref=f1e25]:
          - term [ref=f1e26]: When
          - definition [ref=f1e27]: Tue, Dec 15 · 11:39 PM – 12:39 AM ET
        - generic [ref=f1e28]:
          - term [ref=f1e29]: Where
          - definition [ref=f1e30]:
            - generic [ref=f1e31]: Luxe Salon
        - generic [ref=f1e33]:
          - term [ref=f1e34]: Client
          - definition [ref=f1e35]: Jordan Lee
      - generic [ref=f1e36]:
        - generic [ref=f1e37]:
          - heading "Payment" [level=2] [ref=f1e38]
          - generic [ref=f1e39]: You collect here
        - generic [ref=f1e40]:
          - generic [ref=f1e41]: Service value
          - strong [ref=f1e42]: $95.00
        - generic [ref=f1e43]:
          - generic [ref=f1e44]: No deposit required
          - strong [ref=f1e45]: $0.00
        - generic [ref=f1e47]:
          - strong [ref=f1e48]: Balance due at visit
          - strong [ref=f1e49]: $95.00
      - generic [ref=f1e50]:
        - heading "Refund a Stripe payment" [level=2] [ref=f1e51]
        - paragraph [ref=f1e52]: You can refund payments processed through Mova. Refunds return to the original payment method.
        - generic [ref=f1e53]:
          - generic [ref=f1e54]:
            - strong [ref=f1e55]: $10.00
            - generic [ref=f1e56]: Card · Refund to original payment method
            - generic [ref=f1e57]: Refund confirmed by Stripe · $3.50
          - button "Refund" [ref=f1e58] [cursor=pointer]
        - alert [ref=f1e59]: Stripe could not confirm the refund. Check the payment status before trying again.
    - group [ref=f1e61]:
      - button "Mark complete" [ref=f1e62] [cursor=pointer]
      - generic [ref=f1e63]:
        - button "Record payment" [ref=f1e64] [cursor=pointer]
        - button "Reschedule" [ref=f1e68] [cursor=pointer]
    - dialog [ref=f1e70]:
      - generic [ref=f1e71]:
        - generic [ref=f1e74]:
          - heading "Confirm this refund" [level=2] [ref=f1e75]
          - button "Cancel appointment" [ref=f1e76] [cursor=pointer]
        - generic [ref=f1e79]:
          - paragraph [ref=f1e80]: Stripe will be asked to refund $3.50. This action cannot be undone.
          - paragraph [ref=f1e81]: "Destination: original card or wallet through Stripe."
          - generic [ref=f1e82]:
            - button "Back to review" [ref=f1e83] [cursor=pointer]
            - button "Submit refund" [ref=f1e84] [cursor=pointer]
```

# Test source

```ts
  28  |     if (route.request().method() === 'OPTIONS') return json(route, null);
  29  |     expect(route.request().postDataJSON()).toEqual({ appointment_id: appointmentId, to_status: 'completed' });
  30  |     booking.status = 'completed';
  31  |     return json(route, { data: { status: booking.status }, error: null });
  32  |   });
  33  |   await page.route('**/functions/v1/manual-payment-record', (route) => {
  34  |     if (route.request().method() === 'OPTIONS') return json(route, null);
  35  |     const payment = route.request().postDataJSON();
  36  |     expect(payment).toMatchObject({ appointment_id: appointmentId, method: 'cash', collector: 'artist' });
  37  |     expect(booking.status).toBe('completed');
  38  |     amounts.push(payment.amount_minor);
  39  |     booking.balance_due_minor -= payment.amount_minor;
  40  |     return json(route, { data: { status: 'succeeded' }, error: null }, 201);
  41  |   });
  42  | 
  43  |   await page.goto('/BID-1/appointments/AID-1');
  44  |   await page.getByRole('button', { name: 'Mark complete' }).click();
  45  |   await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  46  |   await expect(page.getByRole('button', { name: 'Mark complete' })).toHaveCount(0);
  47  |   const paymentButton = page.getByRole('button', { name: 'Record payment' });
  48  | 
  49  |   await paymentButton.click();
  50  |   await expect(page.getByRole('heading', { name: 'Get paid' })).toBeVisible();
  51  |   await page.getByRole('radio', { name: 'Cash', exact: true }).check();
  52  |   await page.getByRole('textbox', { name: 'Amount' }).fill('30');
  53  |   await page.getByRole('button', { name: 'Save cash payment' }).click();
  54  | 
  55  |   await expect(page.getByText('$50.00', { exact: true })).toBeVisible();
  56  |   await paymentButton.click();
  57  |   await page.getByRole('radio', { name: 'Cash', exact: true }).check();
  58  |   await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('50.00');
  59  |   await page.getByRole('button', { name: 'Save cash payment' }).click();
  60  | 
  61  |   await expect(page.getByText('Completed', { exact: true })).toBeVisible();
  62  |   await expect(page.locator('.mova-appointment-detail__balance')).toHaveText('Balance due$0.00');
  63  |   await expect(paymentButton).toHaveCount(0);
  64  |   expect(amounts).toEqual([3000, 5000]);
  65  | });
  66  | 
  67  | test('the narrow appointment footer aligns its actions and cancellation requires confirmation from More', async ({ page }) => {
  68  |   await page.setViewportSize({ width: 320, height: 760 });
  69  |   await openOperatorPage(page, '/appointments/AID-1');
  70  |   const transitions: unknown[] = [];
  71  |   await page.route('**/functions/v1/booking-transition', (route) => {
  72  |     if (route.request().method() === 'OPTIONS') return json(route, null);
  73  |     transitions.push(route.request().postDataJSON());
  74  |     return json(route, { data: { status: 'cancelled' }, error: null });
  75  |   });
  76  | 
  77  |   const footer = page.locator('.mova-appointment-detail__actions');
  78  |   const complete = footer.getByRole('button', { name: 'Mark complete' });
  79  |   const payment = footer.getByRole('button', { name: 'Record payment' });
  80  |   const reschedule = footer.getByRole('button', { name: 'Reschedule' });
  81  |   await expect(payment).toBeVisible();
  82  |   await expect(reschedule).toBeVisible();
  83  |   await expect(footer.getByRole('button')).toHaveCount(3);
  84  |   const [primary, left, right] = await Promise.all([complete.boundingBox(), payment.boundingBox(), reschedule.boundingBox()]);
  85  |   expect(left?.width).toBeCloseTo(right?.width ?? 0);
  86  |   expect(left?.height).toBeCloseTo(right?.height ?? 0);
  87  |   expect(left?.x).toBeCloseTo(primary?.x ?? 0);
  88  |   expect((right?.x ?? 0) + (right?.width ?? 0)).toBeCloseTo((primary?.x ?? 0) + (primary?.width ?? 0));
  89  |   expect(right?.x ?? 0).toBeGreaterThan((left?.x ?? 0) + (left?.width ?? 0));
  90  |   await expect(payment.locator('.mova-icon')).toBeVisible();
  91  |   await expect(reschedule.locator('.mova-icon')).toBeVisible();
  92  | 
  93  |   async function openCancellation() {
  94  |     await page.getByRole('button', { name: 'More options', exact: true }).click();
  95  |     await page.getByRole('dialog', { name: 'More' }).getByRole('button', { name: 'Cancel appointment' }).click();
  96  |     return page.getByRole('dialog', { name: 'Cancel this appointment?' });
  97  |   }
  98  |   const confirmation = await openCancellation();
  99  |   await expect(confirmation).toBeVisible();
  100 |   expect(transitions).toHaveLength(0);
  101 |   await confirmation.getByRole('button', { name: 'Keep appointment', exact: true }).last().click();
  102 |   await expect(confirmation).toHaveCount(0);
  103 |   expect(transitions).toHaveLength(0);
  104 |   await openCancellation();
  105 |   await confirmation.getByRole('button', { name: 'Confirm cancellation' }).click();
  106 |   await expect.poll(() => transitions).toEqual([{ appointment_id: appointmentId, to_status: 'cancelled' }]);
  107 | });
  108 | 
  109 | test('refund confirmation reads the actual Edge Function response and updates the appointment', async ({ page }) => {
  110 |   await openOperatorPage(page, '/');
  111 |   const payment = { id: 'e2500000-0000-4000-8000-000000000081', provider: 'stripe', collector: 'mova_processed', provider_payment_id: 'pi_test', method: 'card', status: 'succeeded', amount_minor: 1000 };
  112 |   const refunds: Record<string, unknown>[] = [];
  113 |   await page.route('**/rest/v1/mova_payments?*', (route) => json(route, [payment]));
  114 |   await page.route('**/rest/v1/mova_payment_refunds?*', (route) => json(route, refunds));
  115 |   await page.route('**/functions/v1/refund-request', (route) => {
  116 |     if (route.request().method() === 'OPTIONS') return json(route, null);
  117 |     expect(route.request().postDataJSON()).toEqual({ payment_id: payment.id, amount_minor: 350 });
  118 |     refunds.push({ id: 'e2500000-0000-4000-8000-000000000082', payment_id: payment.id, status: 'succeeded', amount_minor: 350 });
  119 |     payment.status = 'partially_refunded';
  120 |     return json(route, { data: { refund_id: refunds[0]?.id, status: 'succeeded' }, error: null, request_id: 'qa-refund' });
  121 |   });
  122 |   await page.goto('/BID-1/appointments/AID-1');
  123 |   await page.getByRole('button', { name: 'Refund', exact: true }).click();
  124 |   await page.getByRole('button', { name: 'Partial refund' }).click();
  125 |   await page.getByRole('textbox', { name: 'Refund amount' }).fill('3.50');
  126 |   await page.getByRole('button', { name: 'Review confirmation' }).click();
  127 |   await page.getByRole('button', { name: 'Submit refund' }).click();
> 128 |   await expect(page.getByRole('dialog', { name: 'Confirm this refund' })).toHaveCount(0);
      |                                                                           ^ Error: expect(locator).toHaveCount(expected) failed
  129 |   await expect(page.getByRole('status').filter({ hasText: 'Refund confirmed by Stripe · $3.50' })).toBeVisible();
  130 |   await expect(page.getByText('Stripe could not confirm the refund', { exact: false })).toHaveCount(0);
  131 | });
  132 | 
```