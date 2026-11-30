# Secrets and configuration

## Browser-safe configuration

Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are read by the browser client. These are public client settings; database row security and the application authorization model must protect data. The browser bundle must never contain server credentials.

## Server and deployment credentials

Keep `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `SUPABASE_ACCESS_TOKEN`, and Vercel deployment credentials in ignored local `.env` files for local use, or in environment-scoped GitHub/Vercel secret stores for hosted use. Do not add real values to `.env.example`, source code, logs, pull requests, or build output.

Use separate credentials for development and production. The product owner has directed that this project will not use staging. Grant each deployment only its environment's credentials. Production values must never be copied into local development.

## Variables in the root example

| Variable | Intended scope | Exposed to browser |
|---|---|---|
| `VITE_SUPABASE_URL` | Supabase API URL for the selected environment | Yes |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable/anon key for the selected environment | Yes |
| `VITE_CLIENT_PROFILES_ENABLED` / `MOVA_CLIENT_PROFILES_ENABLED` | Client profile rollout gate; both default to `false` | Browser flag / server gate |
| `VITE_WALLET_CLIENT_CARD_ENABLED` / `MOVA_WALLET_CLIENT_CARD_ENABLED` | Client wallet pass rollout gates; both default to `false` | Browser flag / server gate |
| `SUPABASE_PROJECT_REF_DEV` / `_PROD` | Supabase CLI project identifiers | No |
| `SUPABASE_ACCESS_TOKEN` | Supabase CLI authentication | No |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side Supabase administration only | No |
| `MOVA_PROVIDER_TOKENS_KEK_HEX` | Separate AES-256 key for Google refresh-token/OAuth-verifier encryption | No |
| `MOVA_CLIENT_CARD_TOKENS_HMAC_HEX` | Separate HMAC-SHA-256 key used to derive client-card QR tokens | No |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` | Supabase Edge Function OAuth configuration | No |
| `DATABASE_URL` | Server-side database tooling only | No |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Vercel deployment tooling | No |

The root `.env.example` contains placeholder values only. Hosted secrets are configured separately in each platform's secret store.

## Admin Discovery

Apply migrations 0119 through 0122 before releasing the web app. The first-party collector uses the existing server-side `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Overview shows the last 28 days through the current time. Discovery supports rolling periods and inclusive custom UTC dates. Its calculator data is collected at UTC calendar-day resolution.

The collector respects Global Privacy Control. It stores a random browser identifier, public page paths, referrer hostnames, browser family, device class, and city, state or region code, and country code from Vercel request headers. It does not store IP addresses or raw user-agent strings. Earlier sessions and page views remain available, with visitor identity and audience details shown only when collected.

The active UTM pair is `utm_campaign=aig_pp_search` and `utm_content=pricepilot`. Traffic sources are derived separately from referrals and recognized ad click markers. Published guides use their canonical URLs and remain reportable by landing page.

## Stripe plan subscriptions

Plan billing has a separate mode from Stripe Connect checkout for stylist deposits and pay links. Set `MOVA_STRIPE_BILLING_MODE=live` and `STRIPE_API_KEY` to a platform Stripe secret or restricted live key with permission to create/retrieve Checkout Sessions and Billing Portal Sessions. Set `MOVA_STRIPE_PRICE_PRO` and `MOVA_STRIPE_PRICE_AI_GROWTH` to active monthly USD price IDs in that same live account. The configured prices should be $19/month and $39/month. Configure an active default Stripe Billing Portal with both prices available for subscription updates. `OPERATOR_BASE_URL` must be the same origin stylists sign in on (`https://mova-beauty.co`) so Stripe returns to the existing browser session. The local sample defaults plan billing to test mode; production live mode is enabled only by the production Edge Function secrets.

## Free trial (CR-018)

- `STRIPE_BILLING_WEBHOOK_SECRET` (Edge secret, required for `billing-webhook`): the signing secret of the Stripe webhook endpoint `https://<project>.supabase.co/functions/v1/billing-webhook`, in the same Stripe account and mode as `STRIPE_API_KEY`. Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.trial_will_end`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `payment_method.attached`, `customer.updated`. The function verifies the signature, re-reads the subscription from Stripe and ignores events from the other mode.
- `MOVA_ACCOUNT_SMS_FROM` (Edge secret, optional): the platform's E.164 Twilio number for trial and billing texts to stylists. Without it, or with `MOVA_MESSAGING_LIVE_SMS` not `true`, account texts are skipped and logged; email and push still go.
- `MOVA_TRIAL_DAYS` (Edge secret, optional, tests only): trial length in days, default 30.
- `VITE_TRIAL_ENABLED` (Vercel, optional): `true` switches the pricing page, sign-up pitch and FAQ to the trial copy. Set it when the `trial_enabled` platform switch goes on.
- Stripe dashboard: Smart Retries for 7 days, then cancel the subscription; customer emails for receipts on; Billing Portal lets customers update payment methods, switch between the Pro and AI + Growth prices and cancel at period end.

`MOVA_NOTES_KEK_HEX` is a server-only 32-byte AES-256 key encoded as 64 hexadecimal characters. Generate a deployment-specific key with `openssl rand -hex 32`, then store it in the local ignored `.env` and the production Edge Function secret store. Never place the key in a `VITE_` variable. Sensitive client-note operations fail closed when the key is absent or invalid. Keep a protected backup and do not rotate or replace the key without a key-version migration plan; existing ciphertext uses key version `v1`.

Calendar provider credentials are Edge Function secrets. Set `MOVA_PROVIDER_TOKENS_KEK_HEX` to a separate, deployment-specific 32-byte AES-256 key encoded as 64 hexadecimal characters; do not reuse the notes key. Set `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and the exact registered `GOOGLE_OAUTH_REDIRECT_URI` for the Supabase `calendar-google-callback` function. Enable the Google Calendar API in the OAuth client’s Google Cloud project. The Calendar consent request uses only `https://www.googleapis.com/auth/calendar.app.created` and syncs to a secondary calendar named Mova Appointments. Business Profile requests `business.manage` through its own connection action. Existing calendar grants keep working until the stylist switches to the dedicated calendar. Set `MOVA_GOOGLE_PROVIDER=live` and `MOVA_GOOGLE_LIVE_ENABLED=true` when enabling the approved live integration. Never add these values to `VITE_` variables or commit populated `.env` files. Calendar connect stays unavailable until the key and OAuth settings are configured.

Client-card QR tokens are derived with HMAC-SHA-256 from a random token-row ID and its client × stylist scope; the database stores only the token hash. Set `MOVA_CLIENT_CARD_TOKENS_HMAC_HEX` to its own deployment-specific 32-byte key encoded as 64 hexadecimal characters. Keep it separate from both the notes and calendar keys. A key change rotates a client's active card link on their next signed-in profile load, so previously saved QR images for that client stop working. The card flow fails closed if the key is missing or invalid; profile and wallet rollout flags remain off until the identity decision and local integration review are complete.

## Email (Resend)

Email goes through Resend (owner decision, 2026-11-13; approval A-03). `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `MOVA_EMAIL_FROM`, `MOVA_EMAIL_PROVIDER=resend` and `MOVA_MESSAGING_LIVE_EMAIL=true` are Supabase Edge Function secrets; none is read by the browser. `MOVA_EMAIL_PROPOSED_ENABLED=false` gates proposed messages (moved, cancelled and stylist request); keep false until those templates are approved. `MOVA_EMAIL_STYLIST_WELCOME_ENABLED=false` independently gates the stylist onboarding welcome email, allowing it to run without enabling other proposed email templates. The welcome switch requires the Resend provider and sender address, but does not require the global live-email switch. `MOVA_EMAIL_REVIEW_REQUESTS_ENABLED=false` is an additional gate for review requests; it also requires A-29 approval and a real `MOVA_EMAIL_POSTAL_ADDRESS`. `MOVA_EMAIL_PUBLIC_BASE_URL` is the canonical HTTPS public origin used to build email links. These flags default off in code when absent. Supabase Auth email uses Resend through Auth's custom SMTP settings, configured in the Supabase dashboard; local Auth templates live under `supabase/templates`. Setup and the delivery-receipt webhook are in `supabase/functions/_shared/providers/email/README.md`. `SENDGRID_API_KEY`, `SENDGRID_WEBHOOK_PUBLIC_KEY` and `MOVA_SENDGRID_SANDBOX` are no longer read; remove them from production if they were ever set.

System log alert email uses the existing Resend configuration plus `MOVA_LOG_ALERT_EMAIL` (the designated owner/support recipient). `job-dispatch` checks every run and sends at most one alert per hour when 20+ errors occur in 15 minutes or at least one background job is dead. Alerts include counts and a link only; they do not contain request payloads or client information. Leaving `MOVA_LOG_ALERT_EMAIL` unset keeps outbound alerts disabled.

## Environment-specific encryption keys

Generate each key independently for development and production; do not reuse a key across environments or purposes. For each environment, generate 32 random bytes as hex with `openssl rand -hex 32` for `MOVA_NOTES_KEK_HEX`, `MOVA_DOOR_CODE_KEK_HEX`, `MOVA_PROVIDER_TOKENS_KEK_HEX`, and `MOVA_CLIENT_CARD_TOKENS_HMAC_HEX`. Store development values only in the local development Supabase function secret store and production values only in the production Supabase function secret store. Never commit or print values. Before rotating a key, use the feature's documented key-version/rotation process so existing ciphertext or derived tokens remain readable.

The four names are documented, but environment-specific values have not been generated or installed. Production secret changes require the separate owner release process. Sensitive note save/read authorization must be verified against local Supabase before A11 acceptance.

## PricePilot market sources
Google Places (New) supplies competitor profiles (name, address, website, rating, price level) alongside the web search above. Set `MOVA_GOOGLE_PLACES_API_KEY` for the function with Places API (New) enabled on the key's Google Cloud project. Without it, the discovery response reports the Google Places provider as not configured and returns no Google results. Google supplies no service prices; prices still come from verified menus.

The approved discovery order is Claude Haiku 5.5 web search, then the least-cost OpenAI API model supported by web search (GPT-6 Luna). Use `MOVA_ANTHROPIC_API_KEY` and `MOVA_OPENAI_API_KEY`; ChatGPT subscriptions do not provide API access. Set `MOVA_PRICE_PILOT_PRIMARY_PROVIDER`, `MOVA_PRICE_PILOT_PRIMARY_MODEL`, `MOVA_PRICE_PILOT_FALLBACK_PROVIDER`, `MOVA_PRICE_PILOT_FALLBACK_MODEL`, and `MOVA_PRICE_PILOT_MAX_SEARCH_CALLS` in the Edge Function secret store. Yelp, Google Places, and SerpAPI discovery are not used by PricePilot. Firecrawl may extract a stylist-submitted HTTPS menu URL only after the stylist confirms authorization. Web-search results are candidate discovery context, never price observations: keep source links and extract only prices explicitly stated on linked menus. Do not infer missing prices. Log provider outcomes and bounded search-call counts without prompts, raw results, or page contents. These secrets must never use a `VITE_` prefix. Provider keys alone do not enable the feature; the feature gate remains off by default.

PricePilot to boards PP1–PP8 (CR-019, 2026-11-23) changes the above. Mova now finds nearby salons itself with Google Places and reads their public menu pages with Firecrawl every week, from `job-dispatch`; stylists can also add a competitor menu link after ticking that they're allowed to have Mova check it. Both `price-pilot` and `job-dispatch` need `MOVA_GOOGLE_PLACES_API_KEY` and `FIRECRAWL_API_KEY`. Google ratings are read live for PP2/PP5 and never stored; salon coordinates from Google are kept 30 days and refreshed weekly. Stylist locations are geocoded with the free U.S. Census geocoder (no key). BLS pay comes from the BLS Public Data API: optional `MOVA_BLS_API_KEY` (free registration) raises the daily limit; without it the unregistered limit applies and results are cached 180 days. The AI web-search discovery above is no longer called by the app.

Account closure mail uses the same Resend sender and system email shell. The account closure worker accepts the existing live-email setting or the dedicated `MOVA_EMAIL_ACCOUNT_CLOSURE_ENABLED=true` Edge secret. The dedicated switch enables only deletion-request and farewell mail. `MOVA_ACCOUNT_REQUEST_ADMIN_EMAIL` can route deletion notices to an explicit mailbox. By default the worker uses the oldest confirmed System Admin email. `MOVA_JOB_DISPATCH_SECRET` authenticates the job and signs feedback and reactivation links. Rotating it invalidates links issued with the former secret.

Review replies (RV-D1/RV-D2, 2026-11-23). `MOVA_EMAIL_REVIEW_REPLIES_ENABLED=false` gates the email that sends a stylist's first reply to a client's Mova review; it also needs the live email provider and a real `MOVA_EMAIL_POSTAL_ADDRESS`, and links use `MOVA_EMAIL_PUBLIC_BASE_URL`. `MOVA_REVIEW_REPLY_AI` turns on the one-tap suggested reply: unset or `off` (default) hides it, `fake` uses a local writer, `live` calls Claude with OpenAI as the fallback. Live mode reads the same provider keys as the AI Concierge. Set `MOVA_REVIEW_REPLY_CLAUDE_MODEL=claude-haiku-5-5` for the primary writer and `MOVA_REVIEW_REPLY_OPENAI_MODEL=gpt-6-luna` for the fallback. Without these overrides, the writers use `MOVA_CLAUDE_MODEL` and `MOVA_OPENAI_MODEL`, respectively. The provider keys are `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`, plus the optional `MOVA_CLAUDE_*_MICROS_PER_TOKEN` and `MOVA_OPENAI_*_MICROS_PER_TOKEN` prices. With only one provider configured, that one is used alone. None of these may use a `VITE_` prefix. The review text sent to the provider is the rating, tags, body, service name and the reviewer's first name; nothing is logged beyond which provider answered.
