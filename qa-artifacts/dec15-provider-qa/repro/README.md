# Reproduce the isolated provider QA

Use Node 24, Deno, PostgreSQL 17 with pgTAP, PostgREST 16 and Chromium for Playwright. Commands run from the repository root. The repository's Stripe sandbox secret is read from `.env.local`. The setup rejects live keys. All messages are local fixtures. Use a new disposable directory and a PostgreSQL instance bound to loopback or a local socket.

```sh
qa_scripts="$PWD/qa-artifacts/dec15-provider-qa/repro"
qa_work="$(mktemp -d /tmp/mova-qa-repro.XXXXXX)"
cp "$qa_scripts"/* "$qa_work/"
umask 077
python3 "$qa_work/configure.py" > "$qa_work/env.sh"
npm --prefix "$qa_work" install jsqr pngjs --no-audit --no-fund
. "$qa_work/env.sh"
export QA_EVIDENCE="$qa_work/evidence"
mkdir "$QA_EVIDENCE"
corepack pnpm db:test
createdb --template=mova_test_template mova_provider_qa
psql -v ON_ERROR_STOP=1 -d mova_provider_qa -f supabase/seed.sql
```

Start these three services in separate terminals with the same generated environment. Set the PostgREST database URI to your local PostgreSQL host and port.

```sh
PGRST_DB_URI='postgresql://postgres@localhost:5432/mova_provider_qa' \
  PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon \
  PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=55426 postgrest
deno run --no-lock --allow-env --allow-read --allow-net "$qa_work/gateway.ts"
VITE_SUPABASE_URL="$SUPABASE_URL" VITE_SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY" \
  VITE_AUTH_HCAPTCHA_SITE_KEY='' VITE_TRIAL_ENABLED=true \
  corepack pnpm --filter @mova/web dev --host localhost --port 4177
```

Run the scenarios from the repository root with the generated environment loaded. The follow-up harness uses prior fixtures and expects the preceding steps to have reached their corresponding states. Run the QR retry only for the existing unpaid QR fixture. Use separate evidence directories for repeat attempts so results stay intact.

```sh
node "$qa_work/run.cjs.mjs"
node "$qa_work/follow-up.mjs"
node "$qa_work/get-paid.mjs"
node "$qa_work/guest-browser.mjs"
node "$qa_work/refund-ui.mjs"
node "$qa_work/qr-retry.mjs"
node "$qa_work/deposit-switch.mjs"
```

Run the local messaging callback service in a fourth terminal, then run its probe from the repository root.

```sh
sed 's/port:55421/port:55422/' "$qa_work/gateway.ts" > "$qa_work/messaging-gateway.ts"
export RESEND_WEBHOOK_SECRET="whsec_$(python3 -c 'import base64, secrets; print(base64.b64encode(secrets.token_bytes(32)).decode())')"
export TWILIO_AUTH_TOKEN=local-qa-twilio-key TWILIO_ACCOUNT_SID=AC00000000000000000000000000000001
export MOVA_TWILIO_STATUS_CALLBACK_URL='http://127.0.0.1:55422/functions/v1/messaging-status?provider=twilio'
deno run --no-lock --allow-env --allow-read --allow-net "$qa_work/messaging-gateway.ts"
```

From another terminal with the generated QA environment loaded:

```sh
node "$qa_work/messaging.mjs"
```

The callback credentials above are disposable fixture values. Never expose the local QA gateway to the internet.
