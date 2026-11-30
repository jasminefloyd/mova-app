# Rooted Beauty demo data

## Daily refresh

The production Vercel cron runs at 10:37 UTC (5:37 a.m. Eastern Standard Time or 6:37 a.m. Eastern Daylight Time). In the admin portal, open **Stylists → Rooted Beauty (BID-1) → Demo data → Refresh demo now** for an on-demand refresh. The card shows the last refresh and audits manual runs.

The refresh fills available times over the last 14 days and the upcoming week. It maintains two pending appointment requests when the salon has availability, adds fictional client history, manual receipts, private reviews, Reports traffic and a current Revenue Center estimate. Concierge gets two examples per week. Runs preserve existing bookings and stylist changes, including edits to generated visits. Fixture contact endpoints are blank, fixture outbox events are suppressed, and the external calendar functions omit newly generated bookings. The account keeps its admin-assigned AI + Growth license. The refresh refuses any linked Stripe account, subscription or active trial.

## Full reset

The renderer assembles a transaction for the existing Rooted Beauty demo tenant, BID-1. It verifies the business, public handle, and active owner. It refuses subscription and live financial records and refuses to reset while tenant jobs are pending. Back up the target tenant and verify its current identity and counts before running against a hosted database.

The transaction replaces the working dataset, retains the owner, tenant, public handle, and portfolio, and reseeds the 12-client and 41-appointment walkthrough. It keeps fictional contacts on example.invalid and clears generated outbox events before commit. The recorded payments use local ledger methods. Admin-assigned AI + Growth gives this tenant the paid plan without a subscription or trial. Other businesses retain the platform settings.

Rehearse on a disposable database that already contains the Rooted Beauty demo fixture. Run with a PostgreSQL client or the approved SQL deployment mechanism. Use a local connection for the example below.

```sh
python3 -B scripts/demo/render-rooted-beauty-reset.py |
  psql -X -v ON_ERROR_STOP=1 -d mova_rooted_demo_local
```
