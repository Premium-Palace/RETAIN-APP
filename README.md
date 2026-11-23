# Retain

Retain is a policy-retention desk for life insurance agents. Nate Nguyen built it for Premium Palace, and agents subscribe at $20 a month. Each agent sees only their own book. The app is an installable PWA, so it works on a phone and on a desktop. A manager can white-label the desk for their team. People without a team see the defaults in `src/domain/brand.ts`: app name Retain and agency label Premium Palace.

## Why Cloudflare Workers

The app runs as one Cloudflare Worker.

- D1 stores accounts, policies, messages, consent, assistant chats, and the morning email outbox.
- KV stores sign-in sessions.
- Cron Triggers run the morning lapse check.
- The same Worker serves the API and the built PWA.

Stripe, Twilio, the language model, and email are ordinary HTTPS calls. There is no second server to host. A Worker is a better fit than a long-running Node app because the morning job, the database, and the webhook endpoints all live in the same project Nate can deploy from the Cloudflare account he already has.

Local development uses the same runtime through the Cloudflare Vite plugin. Nothing here is deployed, and live Stripe keys are refused.

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

Open [http://127.0.0.1:43217](http://127.0.0.1:43217).

The first request creates the D1 tables if they are missing and, with the sample `.dev.vars`, loads a fictional book. `npm run db:migrate` applies the same SQL through Wrangler when you want the migration history recorded locally.

### Demo accounts

Both use the password `DemoPass123!`. The people and policies are invented.

| Email | What you see |
| --- | --- |
| casey.mora@northwind.example | Active preview subscription and the demo book |
| jordan.pike@northwind.example | Signed in, with the book locked until billing |

`BILLING_MODE=preview` in `.dev.vars` unlocks the app without a card. It does not talk to Stripe. Set `BILLING_MODE=stripe` and add test keys when you want Checkout.

To install the PWA, use the browser's install control after the production build (`npm run build && npm run preview`) or after deploy. The manifest, icons, and service worker are part of the client build.

## What the app does

- Email sign-up and sign-in. Passwords are hashed with PBKDF2. Sessions are HttpOnly cookies.
- Every policy query is scoped to the signed-in agent. A client id from another book returns "not found".
- Stripe Checkout, the Customer Portal, and signed webhooks. Only `sk_test_` keys are accepted.
- `ALLOW_FREE_TRIAL=true` starts a trial on sign-up. The trial length is `FREE_TRIAL_DAYS`. The book stays locked when the trial ends, the same as an inactive or past-due subscription. The flag does not bypass the lock by itself.
- Book of business with search, status filter, sort, and add, edit, and delete.
- At Risk shows Initial premium failed, Lapsed, and Active policies flagged as a potential lapse.
- Pending shows Pending and Pending issuance.
- KPI cards: book persistency, lapse rate, count at risk, and saves (policies marked Reinstated).
- CSV and Excel import. An Aetna policySummary file is detected from its header row. Any other report, including TruStage, uses a column-mapping wizard that can be saved as a named preset for that agent. Rows match on carrier + policy # + writing agent inside that agent's book only. A re-import updates status and paid-to date and logs changes such as Active to Lapsed. Those lapse changes are included in the daily alert. `public/demo-book.csv`, `public/aetna-sample.csv`, and `public/custom-report.csv` are fictional practice files.
- My Carriers lists the carriers an agent is appointed with, with policy counts and a portal link marked verify. A carrier with no import in over 7 days shows a stale badge. The daily cron also sends "Upload fresh carrier reports" once a week when email is configured.
- Follow-up texts use the friendly and firm templates. Placeholders are `{FirstName}`, `{AgentName}`, `{Carrier}`, `{Phone}`, and `{GraceDate}`. Every draft ends with `Reply STOP to opt out.` If `LLM_API_KEY` is set, the draft comes from the configured provider and falls back to the template when the call fails. The agent edits the text, then clicks Approve and send on that message. There is no send-all.
- Twilio sends only after that approval. Each agent can store their own Account SID, auth token, and from-number. Tokens are encrypted with `TOKEN_ENCRYPTION_KEY`. If an agent has not connected a number, Retain uses the platform `TWILIO_*` variables. If neither is set, sending stays off and drafts still work.
- Inbound STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, and QUIT opt that phone out for the agent who owns the number, clear consent, and block later sends. START or UNSTOP clears the opt-out and still requires consent to be recorded again. Every inbound and outbound message is logged.
- The cron at 14:00 UTC flags Active policies whose paid-to date is past due, whose grace period has ended, or whose grace end is inside `GRACE_WARNING_DAYS`. It emails only the policies flagged for the first time that morning. Without an email key, the summary stays on the Alerts page. `POST /api/dev/run-alerts` runs the same job when `SEED_ENABLED=true`.
- An assistant sits on every page for agents with an active subscription. It can answer questions about retention and Retain, and it can search this agent's book, summarize at-risk and pending policies, explain a flag, preview a CSV import, and propose a new policy, a note, or a follow-up draft. Every write shows a confirm card before it runs. Sending a text still uses Approve and send on that message. Chats are stored per agent. With no `LLM_API_KEY`, the panel says the assistant is not configured and offers a short guide instead of an error.
- Teams have a manager and agents. A manager creates the team, shares an invite code (no email is sent), and can remove someone. Removing a person does not delete their book. Agents never see another agent's clients. Managers see team counts only: people, active seats, policies, at risk, pending, and lapsed. Billing stays $20 a month per person. A team does not add a shared seat.
- Branding is a manager page. It sets the app name, agency label, logo (PNG, JPG, or WebP, 512KB), primary and accent colors, support email and phone, the sign-in link `/t/<slug>`, and the Powered by Retain line. The signed-in desk, assistant name, page title, and manifest use that brand. `{AgencyName}` in a follow-up template is replaced with the agency label. The demo team is Premium Palace, with Casey as manager and Jordan as an agent. Its sign-in is `/t/premium-palace` and the sample app name is Palace Desk.
- The platform owner is separate from a team manager. Set `OWNER_EMAILS` to a comma-separated list. Do not commit a personal address. While `SEED_ENABLED=true`, the fictional demo account casey.mora@northwind.example is also an owner. Admin sits apart from the agent navigation and opens onto Overview, Accounts, Subscriptions, Free access, Managers, and Audit log. A comp unlocks the desk, assistant, texts, and alerts with no Stripe subscription. Revoking it, or passing the expiry, locks the app again and keeps their book. People invited by a comped manager still need their own subscription unless they are comped too. The manager view shows downline counts only, never client names. Grants, revokes, and role changes are stored in `admin_audit`.

## Environment variables

Put secrets in `.dev.vars` locally and in Wrangler secrets for deploy. Do not commit them. Do not put a live Stripe key in either place.

| Variable | Purpose |
| --- | --- |
| `ALLOW_FREE_TRIAL` | `true` or `false`. New accounts start a trial only when this is `true`. |
| `FREE_TRIAL_DAYS` | Trial length. Default 14. |
| `BILLING_MODE` | `preview` unlocks locally without Stripe. `stripe` is the real test-mode path. Production config defaults to `stripe`. |
| `GRACE_WARNING_DAYS` | How many days before grace end an active policy is flagged. Default 7. |
| `APP_URL` | Public origin, used for Checkout return URLs. Example: `http://127.0.0.1:43217`. |
| `SEED_ENABLED` | `true` shows demo accounts and the manual morning check. Leave unset in production. |
| `SEED_ON_BOOT` | `true` loads the fictional book on startup. Leave unset in production. |
| `OWNER_EMAILS` | Comma-separated platform owner emails. Not a secret, but do not commit a personal address. With `SEED_ENABLED=true`, casey.mora@northwind.example is an owner as well. |
| `STRIPE_SECRET_KEY` | Stripe secret. Must start with `sk_test_`. |
| `STRIPE_WEBHOOK_SECRET` | Signing secret from `stripe listen` or the test webhook endpoint. |
| `STRIPE_PRICE_ID` | Price id for the $20 monthly test price. |
| `LLM_PROVIDER` | `openai`, `anthropic`, or `template`. Any OpenAI-compatible host works through `LLM_BASE_URL`. The same setting drives follow-up drafts and the assistant tool calls. |
| `LLM_API_KEY` | Provider key. Empty means follow-up drafts use templates, and the assistant shows that it is not configured. |
| `LLM_MODEL` | Model name. Default `gpt-4o-mini` for OpenAI. Used for drafts and the assistant. |
| `LLM_BASE_URL` | Optional. Default `https://api.openai.com`. Used for OpenAI-compatible drafts and assistant tool calls. |
| `TWILIO_ACCOUNT_SID` | Platform account, used when an agent has not connected their own. |
| `TWILIO_AUTH_TOKEN` | Platform auth token. |
| `TWILIO_FROM_NUMBER` | Platform from-number, E.164. |
| `TWILIO_WEBHOOK_URL` | Exact public URL Twilio signs, if it differs from the request URL. |
| `TOKEN_ENCRYPTION_KEY` | Required before an agent can save their own Twilio token. |
| `EMAIL_PROVIDER` | `resend` sends mail. Anything else keeps the summary in the app. |
| `EMAIL_API_KEY` | Resend API key. |
| `EMAIL_FROM` | From address Resend has verified. Example: `Retain <alerts@example.com>`. |

### Stripe test mode

1. In the Stripe test dashboard, create a $20/month recurring price and copy the price id.
2. Put `sk_test_...`, the price id, and `BILLING_MODE=stripe` in `.dev.vars`.
3. Forward webhooks:

```bash
stripe listen --forward-to localhost:43217/api/stripe/webhook
```

4. Put the `whsec_...` value in `STRIPE_WEBHOOK_SECRET`.
5. Subscribe with test card `4242 4242 4242 4242`. The webhook sets the subscription to active. The Customer Portal updates and cancels it.

Handled events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, and `invoice.payment_failed`.

### Twilio

Point the phone number's inbound webhook at `https://<your-host>/api/twilio/inbound` with HTTP POST. For a local tunnel, set `TWILIO_WEBHOOK_URL` to the exact URL Twilio calls so the signature matches.

An agent number is used when that agent's Account SID matches the inbound `AccountSid`. Otherwise the platform number is used, and the opt-out applies to every agent who sends from that shared number.

### Email and the morning job

The cron is `0 14 * * *`, which is 9:00am US Eastern during standard time and 6:00am Pacific. Change `triggers.crons` in `wrangler.jsonc` if you want a different hour. The job skips agents who do not have an active subscription or an unexpired trial.

## Deploy

Do not deploy with live payment keys.

```bash
npx wrangler d1 create retain
npx wrangler kv namespace create SESSIONS
```

Replace the placeholder `database_id` and KV `id` in `wrangler.jsonc`. Keep `BILLING_MODE` as `stripe`. Do not set `SEED_ENABLED` or `SEED_ON_BOOT`.

```bash
npx wrangler d1 migrations apply retain --remote
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
npx wrangler secret put STRIPE_PRICE_ID
npx wrangler secret put LLM_API_KEY
npx wrangler secret put TWILIO_ACCOUNT_SID
npx wrangler secret put TWILIO_AUTH_TOKEN
npx wrangler secret put TWILIO_FROM_NUMBER
npx wrangler secret put TOKEN_ENCRYPTION_KEY
npx wrangler secret put EMAIL_API_KEY
npm run deploy
```

Set `APP_URL` to the workers.dev or custom hostname. In the Stripe test dashboard, add the webhook endpoint `https://<host>/api/stripe/webhook` for the events listed above. Add the Twilio inbound webhook the same way.

## Tests

```bash
npm test
```

The suite covers tenant isolation, subscription gating (including the Stripe test-key refusal and webhook signatures), CSV mapping and de-duplication, STOP / START opt-out handling, assistant tenant isolation, the confirm-before-write rule, and branding permissions. `npm run typecheck` checks the Worker and the client.

## Carrier files

Do not commit carrier exports. They contain client personal data. Map them in the app and leave them off the disk you commit. The practice file in `public/demo-book.csv` is fictional and is safe to keep.

## Project layout

- `worker/index.ts` routes, sessions, webhooks, and the cron entry.
- `src/domain` rules that do not touch the database: statuses, KPIs, CSV planning, templates, opt-out, billing, the morning flag rules, assistant tools, and the default brand.
- `src/server` SQL, seed data, and the Stripe, Twilio, model, and email calls.
- `src/client` the PWA.
- `migrations/0001_init.sql` the original D1 migration. It is kept identical to `MIGRATION_SQL` in `src/server/schema.ts`.
- `migrations/0002_assistant.sql` assistant threads, messages, and confirmations. It is kept identical to `ASSISTANT_SQL`.
- `migrations/0003_teams.sql` teams, memberships, and invite codes. It is kept identical to `TEAMS_SQL`. Apply it on the remote D1 database before the next deploy. Logos live in that table, not in KV.
- `migrations/0004_comp.sql` complimentary access and the owner audit log. It is kept identical to `COMP_SQL`. Apply it with the other remote migrations before the next deploy. Set `OWNER_EMAILS` in the Worker vars at that time.
- `migrations/0005_sign_ins.sql` records the last sign-in time. It is kept identical to `SIGN_IN_SQL`.
- `migrations/0006_account_controls.sql` adds a disabled flag, session rows for force sign-out, and one-time password reset links. It is kept identical to `ACCOUNT_CONTROL_SQL`. Apply it before the next deploy.
- `migrations/0007_documents.sql` stores policy packet metadata, prior coverage, secure links, and the document send log. PDF files up to 512KB are stored in D1. Larger PDFs, up to 15MB, go to the existing KV binding under a `doc:` key. If you add an R2 bucket, bind it as `FILES` and the worker will use that instead of KV. No R2 binding is configured yet.
- `migrations/0008_carriers.sql` stores each agent's carriers, import presets, and import change log. Apply it on the remote D1 database before the next deploy. No new bindings or environment variables.
- `migrations/0009_owner_invites.sql` adds a parent team link and owner invite links. Apply it before the next deploy. Joining through `/join/<token>` places the person in the owner's downline.
- `migrations/0010_pipeline.sql` adds the sales pipeline, daily KPIs, expenses, CRM tasks, and the carrier product catalog. Apply it before the next deploy.
- `migrations/0011_agency.sql` adds recruiting records for Agency HQ. Apply it before the next deploy.
- `migrations/0012_workspace.sql` adds CRM contacts, the licensing table, confidential worksheets, and carrier agent-service fields. Apply it before the next deploy. Worksheets are stored per agent and are not written to the audit log.
- `public/_headers` sets Content-Type on static files when an upload did not store one.
