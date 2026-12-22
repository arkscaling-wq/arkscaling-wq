# AI CRM

A multi-client CRM for businesses that run on bookings. It answers leads by text, email, website chat and phone, books them in, and brings past customers back.

## Try it

Needs Node 22 or newer. No accounts required.

```bash
cd crm && npm install
```

```bash
npm run demo
```

Open http://localhost:3000 and sign in as `owner@example.com` (one business) or `agency@example.com` (all clients). The password is `demo-password`. All sample people are invented.

Without an API key the chat assistant is a keyword script, labelled "Scripted" in the inbox, that really checks the calendar and really books. Add Claude to get the real one.

## Go live

1. Create a Postgres database and set `DATABASE_URL`. Tables are created on first start. Don't run the seed there.
2. Copy `.env.example` to `.env` and fill in the connections you want. For Claude: `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`. A deployed server needs the key.
3. Create your agency login: `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run setup`
4. `npm run build && npm start`, sign in, and add a client. Set the client's number, sending address and Stripe account under Settings.

A server that stays running does scheduled work itself. On serverless hosts, call `/api/cron` every minute.

## How it's put together

| Where | What |
|---|---|
| `lib/schema.sql` | All tables. A database constraint makes double-booking a provider impossible |
| `lib/messaging.ts` | The only way a message goes out. Consent, opt-outs, sending hours and duplicates are checked here |
| `lib/schedule.ts` | Open times, booking, moving, and unsold gaps |
| `lib/automations.ts`, `lib/jobs.ts` | Triggers and the job runner |
| `lib/ai/tools.ts` | What the assistant may do for one customer, shared by text and voice |
| `lib/ai/receptionist.ts`, `lib/ai/ask.ts` | The texting assistant, and Ask |
| `lib/auth.ts` | Sign-in, and which single business a session may touch |

## Connect other tools

All take `Authorization: Bearer <the client's connection key>`.

- `POST /api/v1/leads` with `{ name, phone, email, source, campaign, interest, sms_consent, email_consent }`. Google Ads lead forms can post here directly with the key as `google_key`.
- `POST /api/v1/ad-spend` with `{ rows: [{ day, source, campaign, spend, clicks }] }`
- `POST /api/voice/tools/<action>` for the phone agent. Settings has a download with its script and tools.

## Checks

```bash
npm run typecheck && npm test
```
