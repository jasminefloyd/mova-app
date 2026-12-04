# Environments

P01 separates local development and production configuration. The product owner directed that this project will not use a staging environment and will target production for hosted deployment. Do not copy credentials between environments.

## Local development

Copy the blank variables from the repository root `.env.example` into the ignored root `.env` file. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the development Supabase project values. Set `SUPABASE_PROJECT_REF_DEV` for local Supabase CLI commands. `VITE_` values are included in browser builds and must contain only the public Supabase URL and publishable/anon key.

No value from `.env` is required to build or run the P01 shell. Supabase client creation fails explicitly if the public URL or key is missing; the shell does not simulate a successful provider connection.

## Production deployment

Use separate development and production Supabase projects. Use the matching `SUPABASE_PROJECT_REF_*` when linking or deploying database changes. This phase creates no migrations or database objects.

Configure Vercel production with the production `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Do not configure a staging project or use the Preview scope as staging. Do not place service-role keys, database passwords, or Supabase access tokens in Vite variables. The repository release gate still requires a written production GO before any production deployment.

The repository's Vercel build uses the workspace root, `pnpm build`, and `apps/web/dist`; the root rewrite supports client-side deep links. This configuration does not deploy a project or create environment variables.

Provider project IDs, linked Vercel project, local `.env`, and hosted production secrets have not been supplied or verified in this repository. Add local CLI values to the ignored `.env`, and configure hosted production values in provider dashboards or deployment secrets only after the required GO. They do not belong in this document or Git.

## PWA install guidance

- **Android / desktop Chromium:** open the deployed app in a secure context and use the browser's install action when it is offered. The manifest start URL is `/app/home`.
- **iOS / iPadOS:** open the site in Safari, use Share, then choose **Add to Home Screen**. iOS does not use the Chromium install prompt.

The app icon in this phase is a temporary technical mark made from the approved brand wordmark/color tokens. Replace it when the final logo decision (A-15) is approved.

## Local Supabase integration

The approved development path is a local Supabase stack; CR-007 explicitly rules out a hosted staging project. Install Docker Desktop and the Supabase CLI, then run `supabase start`, `supabase db reset --no-seed` for empty-database pgTAP checks, and `supabase db reset` to validate the seed. Run `supabase stop` when finished. Local function secrets belong in ignored `supabase/.env.local` or the local CLI secret store; never copy production values into them. CI exercises isolated local stacks.

The production project must not be used for development, fixture cleanup, or test writes. The existing production demo-tenant cleanup remains unperformed and requires an owner-approved production release plan.

## Local tests without Docker (Phase 1, task 1.1)

When Docker and the Supabase CLI are not available in an agent session, run the database and function checks against a plain local PostgreSQL instead. This is the minimum before committing any migration, SQL test or Edge Function change.

1. **PostgreSQL 16 with pgTAP.** On Debian/Ubuntu: `apt-get install postgresql-16 postgresql-16-pgtap`. Start a throwaway cluster, for example `pg_ctl -D /tmp/mova-pg -o "-p 54329 -k /tmp" start` after `initdb -D /tmp/mova-pg -U postgres`.
2. **Database tests.** `PGHOST=/tmp PGPORT=54329 pnpm db:test` builds a template database from `scripts/local-db/bootstrap.sql` (local stand-ins for Supabase's roles, `auth` and `storage` schemas) plus every migration, then runs each `supabase/tests/*.sql` file in its own copy and prints a pass count per file. Add `--with-seed` to run the same suite with `supabase/seed.sql` loaded. The script refuses any non-local `PGHOST`.
3. **Edge Functions.** `pnpm fn:check` runs `deno check` on every `supabase/functions/*/index.ts` and runs the Deno tests (`*.test.ts` files that are not Vitest). If no Deno binary is installed, `npm i deno` provides one; point `DENO` at it. Offline, set `MOVA_DENO_IMPORT_MAP` to an import map that rewrites `https://esm.sh/@supabase/supabase-js@<version>` to `npm:@supabase/supabase-js@<version>`.

`scripts/local-db/bootstrap.sql` exists only for these local runs. It is never applied to a hosted project, and CI keeps using the Supabase CLI stack.

## Rules for testing and production (Phase 1, task 1.11)

- Tests, fixture setup and "rollback-only" checks run on a local or development database only. Never against production, including inside a transaction that is rolled back.
- Migrations reach production only through the reviewed runbook in `docs/runbooks/production-catch-up.md` (or its successor), after the owner approves those exact versions.
- An agent that cannot run `pnpm db:test` and `pnpm fn:check` reports its SQL or Edge changes as unverified and does not mark the task done.

## hCaptcha (owner decision O1, 2026-11-08)

The waitlist and public booking forms use hCaptcha once it is switched on. It stays off until all of these are set:

| Where | Setting | Value |
| --- | --- | --- |
| Supabase function secrets | `MOVA_CAPTCHA_PROVIDER` | `hcaptcha` |
| Supabase function secrets | `HCAPTCHA_SITE_KEY` | the site key from the hCaptcha dashboard |
| Supabase function secrets | `HCAPTCHA_SECRET` | the account secret from the hCaptcha dashboard |
| Vercel | `VITE_HCAPTCHA_SITE_KEY` | the same site key |

Turn it on in this order: set the Vercel key and deploy (the widget appears), then set the three function secrets (the server starts requiring a token). Switching the server on first would reject every waitlist and booking submission. When the provider is on but a key is missing, `waitlist-signup` and `booking-create` fail closed with `CAPTCHA_UNAVAILABLE`. Only the token and site key are sent to hCaptcha; Mova does not forward visitor IP addresses. The Privacy Policy must name hCaptcha as a service provider before this goes live.

## Admin portal (admin.mova-beauty.co)

The platform admin portal is part of the web app and is served only on the admin subdomain. Every route lives under `/admin`, and the server returns 404 for `/admin` on any other host (localhost, 127.0.0.1 and `*.vercel.app` stay open for development and previews).

Routing (`apps/web/vercel.json`): requests on `admin.mova-beauty.co` redirect to `/admin/...` on the same host. Asset, API and icon paths are excluded. Redirects, not rewrites, so the client router sees the real `/admin/...` path and the sign-in return address works.

DNS and Vercel (owner steps; this change does not touch DNS):
- Add the domain `admin.mova-beauty.co` to the Vercel project for the web app.
- Create a DNS record for `admin` in the mova-beauty.co zone, using the target Vercel shows for that domain (CNAME to `cname.vercel-dns.com` unless Vercel gives another value).
- Confirm that `https://admin.mova-beauty.co/` redirects to `/admin` and that `/admin/signin` loads.

Bootstrap (once, after migrations 0066 to 0071 are applied):
1. Create the staff user in Supabase Auth with a work email and a strong password.
2. Grant platform admin in SQL (service role): `select public.mova_grant_platform_admin('<auth user uuid>', 'Jasmine F.');`
3. Sign in at `/admin/signin` with that email. The first sign-in asks the user to scan an authenticator QR code and enter the six-digit code. Admin functions require this two-step session; the database checks it on every call.

Admin actions are written to `mova_admin_activity`, which is append-only.

## Concierge channels at launch (2026-11-29)

Owner decision: Concierge answers in the **portfolio chat only** at launch. Texts, missed calls and Instagram/Facebook stay hidden and off.

| Where | Setting | Launch value |
|---|---|---|
| Website (Vercel) | `VITE_CONCIERGE_WEB_CHAT_ENABLED` | `true`: chat button on stylists' public pages and the "Chat on your page" channel in Concierge |
| Edge Functions | `MOVA_CONCIERGE_WEB_CHAT_ENABLED` | `true` (redeploy `concierge-web-chat`) |
| Website | `VITE_SMS_ENABLED` | `false`: hides the text and missed-call channels and pricing rows |
| Website | `VITE_META_CONCIERGE_ENABLED` | `false`: hides the Meta row in Connections, the Instagram channel and the Instagram Concierge pricing row |

`concierge-artist` saves any channel whose provider is not switched on (`MOVA_CONCIERGE_WEB_CHAT_ENABLED`, `MOVA_SMS_PROVIDER` + `MOVA_MESSAGING_LIVE_SMS`, `MOVA_MISSED_CALL_TEXTBACK_ENABLED`, `MOVA_META_CONNECT_ENABLED`) as off.

## Mova Help (2026-12-04)

Mova Help is the help sheet in the stylist app (the **?** button in screen headers, Home and Settings › Help). Articles, search, "Take me there", "Show me" walkthroughs and screen tips work as soon as migrations 0144–0147 are applied and articles are **published** in Admin › Support articles (the 29 starter articles load as drafts). AI answers are off by default.

| Where | Setting | Default | Meaning |
|---|---|---|---|
| Admin › Feature switches | `mova_help` | off | Turns AI answers on or off for everyone. Off: Help shows search results instead. |
| Edge Functions | `MOVA_HELP_AI` | `off` | `live` calls Claude (OpenAI fallback); `fake` is for local tests only. |
| Edge Functions | `MOVA_HELP_CLAUDE_MODEL` / `MOVA_HELP_OPENAI_MODEL` | `MOVA_CLAUDE_MODEL` / `MOVA_OPENAI_MODEL` | Optional model override for Help. Uses the existing `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`. |
| Edge Functions | `MOVA_HELP_MONTHLY_CAP_MICROS` | `20000000` ($20) | Monthly spend cap for answers. Past it, Help falls back to search until next month. |

Answers come only from published articles plus a read-only snapshot of the stylist's own settings (`mova_help_account_context`: plan, page, locations, services, Stripe status, payment and review settings; no client data). "Talk to a person" writes to the Support inbox. Deploy `help-chat` after applying the migrations. Usage, cost, gaps and hand-offs are in Admin › Help usage.

## Connections › Meta (CN-D1, 2026-11-24)

Meta stays off until the owner switches it on after Meta approves the app (owner decision O6). Edge Function secrets:

| Secret | Value |
|---|---|
| `MOVA_META_CONNECT_ENABLED` | `true` to let stylists connect Meta (default off: the Meta page explains the steps and Connect is disabled) |
| `MOVA_META_PROVIDER` | `meta` for the live Graph API, `fake` for local runs |
| `MOVA_META_APP_ID`, `MOVA_META_APP_SECRET` | the Meta app's id and secret (the secret also verifies webhooks) |
| `MOVA_META_REDIRECT_URI` | `https://<project>.supabase.co/functions/v1/meta-connect` (add it to the app's Valid OAuth Redirect URIs) |
| `MOVA_META_VERIFY_TOKEN` | any long random string; enter the same one as the webhook verify token in the Meta app |
| `MOVA_META_GRAPH_VERSION` | optional, defaults to `v23.0` |

Webhook callback URL in the Meta app: `https://<project>.supabase.co/functions/v1/instagram-webhook`, subscribed to `messages` for both Instagram and Page. Concierge replies also need `MOVA_INSTAGRAM_CONCIERGE_ENABLED=true` and the Concierge switched on.

### Stylist Stripe Connect

The **Stripe sandbox** control on the Rooted Beauty stylist record in Admin is on after migration 0133. Only this business can accept sandbox payments. Turning it off pauses new card payments for Rooted Beauty. All other businesses use the live route when activated. Subscription settings and the subscription webhook are independent.

Set these values in the Supabase Edge Function secrets for the environment being tested. Keep the corresponding variables in the local `.env` for local testing.

| Setting | Sandbox | Live |
| --- | --- | --- |
| Stripe platform secret key | `STRIPE_CONNECT_TEST_SECRET_KEY` from the sandbox | `STRIPE_CONNECT_LIVE_SECRET_KEY` from Jasmine Floyd |
| Standard OAuth Connect client ID | `STRIPE_CONNECT_TEST_CLIENT_ID` | `STRIPE_CONNECT_LIVE_CLIENT_ID` |
| Registered OAuth redirect URL | `STRIPE_CONNECT_TEST_REDIRECT_URI` | `STRIPE_CONNECT_LIVE_REDIRECT_URI` |
| Signing secret for Connect events | `STRIPE_CONNECT_TEST_WEBHOOK_SECRET` | `STRIPE_CONNECT_LIVE_WEBHOOK_SECRET` |
| Expected platform account ID | | `STRIPE_CONNECT_LIVE_PLATFORM_ACCOUNT_ID` for Jasmine Floyd |

Register the full HTTPS Edge Function URL ending in `/functions/v1/stripe-connect-onboard` in the corresponding Stripe Connect settings. Configure the Stripe endpoint to listen to **Events on connected accounts** at `/functions/v1/stripe-webhook?mode=test` or `/functions/v1/stripe-webhook?mode=live` on the corresponding Supabase host. Subscribe to `checkout.session.completed`, `checkout.session.expired`, `refund.created` and `refund.updated`. The subscription endpoint continues using its separate billing webhook secret.

Keep `MOVA_STRIPE_CONNECT_LIVE_ENABLED=false` while configuring Stripe. Confirm the live Connect and subscription billing keys resolve to the Jasmine Floyd account. Leave `MOVA_STRIPE_CONNECT_LIVE_PILOT_BUSINESS_ID` unset for the beta rollout. Once live Connect is configured, set `MOVA_STRIPE_CONNECT_LIVE_ENABLED=true` to let eligible stylists connect in onboarding or under **Settings → Connections → Stripe**. Rooted Beauty continues to use its sandbox setting.

Verify the first beta payments and any refunds against Stripe and Mova’s ledger. Stripe deducts both fees from the connected stylist and transfers Mova’s application fee to the platform balance.

## Stylist marketing email

Set `MOVA_MARKETING_EMAIL_FROM_DOMAIN` to the marketing domain after verifying it in Resend. Stylist campaigns share `hello@mova-beauty.co` when the domain is set to `mova-beauty.co`. The display name comes from the stylist’s profile. Set the Reply-To address in Edit profile. Direct replies use that address, or the stylist’s sign-up email when the field is blank. System mail uses the independently configured system sender.

Each stylist enters their business mailing address in Edit profile before sending or scheduling a campaign. Set a dedicated, randomly generated `MOVA_MARKETING_UNSUBSCRIBE_SECRET` of at least 32 characters. Set `MOVA_MARKETING_EMAIL_RESEND_API_KEY` if the existing `RESEND_API_KEY` lacks permission to send from the marketing domain. Confirm the Resend delivery webhook is signed with the configured `RESEND_WEBHOOK_SECRET`.

Migration 0149 adds the campaign delivery queue. Deploy `marketing-campaign`, `job-worker`, and `email-unsubscribe` before deploying the web app. Set `MOVA_MARKETING_LIVE_EMAIL=true` when the sender and footer are ready and delivery is approved. Both the campaign and worker check the marketing email platform switch. Campaigns may queue up to 500 recipients. Break larger audiences into smaller segments before queueing.

For the profile Reply-To and mailing-address fields, apply migrations 0150 and 0151 before deploying the web app. Redeploy `marketing-campaign` and `job-worker` for the shared From address. Direct replies delivered to an external Reply-To mailbox are handled by that email provider.
