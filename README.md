<div align="center">

<img src="docs/assets/banner.svg" width="100%" alt="Guestle: free, open-source event registration, QR tickets and door check-in" />

**Free, open-source event registration, QR tickets and door check-in that runs entirely on Cloudflare's free tier.**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Kababey/guestle)

[Features](#features) · [Deploy](#deploy) · [Organiser guide](docs/usage.md) · [Configuration](#configuration) · [Documentation](#documentation) · [Contributing](CONTRIBUTING.md)

</div>

<p align="center">
  <img src="docs/screenshots/event-page.jpg" alt="Event page with the registration form" width="100%" />
</p>
<p align="center">
  <img src="docs/screenshots/mobile.jpg" alt="Phone screens: the check-in scanner, a successful scan, a ticket and the event page" width="100%" />
</p>

Guestle started life as the check-in system of the **Milli Teknoloji Zirvesi** (National Technology Summit), where it registered and admitted hundreds of guests with fifteen volunteers scanning tickets at the door. This version is generic: every event detail lives in the admin panel, so any club, school, conference or community can run it for their own event — for free.

## Features

- **Registration page** — a branded event page with agenda, venue and an editable registration form (text, choices, conditional questions, consent text). Optional Cloudflare Turnstile bot protection.
- **QR tickets by email** — sent instantly, on a schedule, or when you decide. Each ticket also has a web page with *Add to calendar*.
- **Door check-in** — a fast phone scanner with big green / amber / red results, vibration and sound, manual code entry, and race-proof check-in (two scanners can never admit the same ticket twice).
- **Guest list** — search (accent-insensitive, e.g. `sule` finds *Şule*), filters, manual check-in, resend or replace tickets, CSV import and export.
- **Sensitive data** — mark questions such as national ID numbers as *sensitive*: they're encrypted with AES-256-GCM, hidden from door staff and only revealed to admins.
- **Team** — staff sign in with Google or an emailed link; admins approve them. Roles: *staff*, *admin*, *owner*.
- **Certificates** — issue certificates of attendance to everyone who checked in (or anyone else), design them on your own background, and email personal links. Recipients download a PNG or PDF and anyone can verify them.
- **Dashboard** — live registrations, arrivals, email delivery and recent scans.
- **Integrations** — a webhook for Google Forms, Tally, Typeform or Zapier ([guide](docs/integrations.md)).
- **Languages** — English and Turkish included; adding a language is one file ([guide](CONTRIBUTING.md#translations)).

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/dashboard.jpg" alt="Dashboard" /></td>
    <td width="50%"><img src="docs/screenshots/guests.jpg" alt="Guest list" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/form-builder.jpg" alt="Registration form builder" /></td>
    <td><img src="docs/screenshots/certificate.jpg" alt="Certificate of attendance" /></td>
  </tr>
</table>

## Why it's free

Guestle is a single Cloudflare Worker with a D1 database. The web app is served as static assets, which are free and unmetered on every plan.

| Cloudflare product | Used for | Free plan allowance |
| --- | --- | --- |
| Workers | API, email sending, scheduled jobs | 100,000 requests/day, 10 ms CPU per request |
| Workers Static Assets | The whole web app | Unlimited |
| D1 | Guests, settings, sessions, uploads | 5 GB storage, 5M row reads and 100k writes per day |
| Cron Triggers | Draining the email queue every minute | 1 of 5 |
| Turnstile (optional) | Bot protection on the form | Unlimited |

An event with a few thousand guests uses a small fraction of these limits. The design choices that keep it that way are explained in [docs/architecture.md](docs/architecture.md).

Email is the one thing Cloudflare's free plan doesn't include (Cloudflare Email Service needs Workers Paid), so Guestle works with **Brevo** (300 emails/day free) or **Resend** (100/day free) as well. See [docs/email.md](docs/email.md).

## Deploy

### One click

1. Click **Deploy to Cloudflare** above. Cloudflare copies the repository to your GitHub or GitLab account, creates the D1 database and sets up automatic deploys.
2. Fill in the variables it asks for. At minimum:
   - `APP_SECRET` — a long random string (`openssl rand -hex 32`). Never change it later.
   - `OWNER_EMAILS` — your email address.
3. Open your new `*.workers.dev` URL, sign in, and follow **Get your event ready** on the dashboard. The [organiser guide](docs/usage.md) walks through the rest, from the registration form to event-day check-in.

### From the command line

```bash
git clone https://github.com/Kababey/guestle.git && cd guestle
npm install
npx wrangler login
npx wrangler d1 create guestle          # copy the database_id it prints into wrangler.jsonc
npx wrangler secret put APP_SECRET      # paste the output of: openssl rand -hex 32
# set OWNER_EMAILS (and your email settings) under "vars" in wrangler.jsonc
npm run build && npm run deploy
```

Keep variables in `wrangler.jsonc` rather than the Cloudflare dashboard: every deploy resets them to the file's values. Step-by-step instructions, custom domains and upgrading are in [docs/deploy.md](docs/deploy.md).

## Configuration

Everything about the event — name, dates, venue, agenda, form questions, emails, branding, language — is edited in **Settings** inside the app. The Worker itself only needs:

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `APP_SECRET` | secret | yes | Signs sessions and encrypts sensitive answers. 32+ random characters. |
| `OWNER_EMAILS` | var | yes | Comma-separated emails that become owners on first sign-in. |
| `EMAIL_PROVIDER` | var | | `brevo`, `resend`, `cloudflare` or `console` (log only, the default). |
| `EMAIL_FROM` | var | for email | Sender address on a domain verified with your provider. |
| `EMAIL_API_KEY` | secret | for Brevo/Resend | Provider API key. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | secrets | | Enables *Sign in with Google*. Redirect URI: `https://<domain>/api/auth/google/callback`. |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | var / secret | | Turnstile bot protection on the registration form. |
| `WEBHOOK_SECRET` | secret | | Enables the registration webhook. |
| `APP_URL` | var | | Public URL used in emails, if it differs from the request host. |
| `EMAIL_BATCH_SIZE` | var | | Emails per batch (default 20, max 40). |
| `EMAIL_DAILY_LIMIT` | var | | Stop sending after this many emails per UTC day (e.g. `300` for Brevo free). |

Staff can sign in with Google, or with an emailed link once an email provider is configured.

## Local development

Requires Node.js 22.18+.

```bash
npm install
cp .dev.vars.example .dev.vars   # then set APP_SECRET, and add:
#   OWNER_EMAILS=owner@example.com
#   DEV_LOGIN=true                # passwordless login, only works on localhost
npm run db:migrate               # creates the local D1 database
npm run dev                      # http://localhost:5173
npm run seed                     # optional: demo event, 64 guests and check-ins
```

`npm run dev` runs the Worker in the real Workers runtime (`workerd`) through the [Cloudflare Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/), with a local D1 database. Emails are printed to the terminal while `EMAIL_PROVIDER=console`.

| Command | |
| --- | --- |
| `npm run check` | Type-check, translation check and unit tests |
| `npm run build` | Production build of the Worker and the web app |
| `npm run deploy` | Apply D1 migrations and deploy |
| `npm run cf-typegen` | Regenerate Workers runtime types after changing `wrangler.jsonc` |

## Project structure

```
worker/            Cloudflare Worker (Hono): API, auth, email outbox, cron
  routes/          public · auth · guests & check-in · admin · webhooks
  lib/             crypto, sessions, settings, QR codes, email providers
  emails/          HTML email templates
src/               React web app (Vite, Tailwind CSS, TanStack Query)
  pages/public/    event page, ticket, certificate
  pages/app/       scanner, guest list (staff)
  pages/admin/     dashboard, emails, certificates, team, settings
shared/            types, settings schema and translations used by both
migrations/        D1 schema
scripts/           demo seed, translation check, Google Forms script
```

## Documentation

| Guide | For |
| --- | --- |
| [Organiser guide](docs/usage.md) | Running an event: setup, registration form, tickets, door team, check-in day, certificates, troubleshooting |
| [Deploying](docs/deploy.md) | Installing Guestle on Cloudflare, sign-in, custom domains, upgrades, backups |
| [Email delivery](docs/email.md) | Choosing and configuring Brevo, Resend or Cloudflare Email Service |
| [Integrations](docs/integrations.md) | Registration webhook, Google Forms, Turnstile, exports |
| [Architecture](docs/architecture.md) | How it stays on the free plan, data model, security |
| [Contributing](CONTRIBUTING.md) | Development setup, project tour, pull requests, translations |

## Contributing

Bug reports, translations and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Please report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
