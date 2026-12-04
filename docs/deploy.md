# Deploying Guestle

Guestle is one Cloudflare Worker plus one D1 database. Everything below works on the **Workers Free** plan.

## Option A — Deploy to Cloudflare button

1. Click **Deploy to Cloudflare** in the README.
2. Sign in to Cloudflare and connect GitHub or GitLab. Cloudflare creates a copy of the repository in your account.
3. Cloudflare reads `wrangler.jsonc` and creates the D1 database for you.
4. Fill in the variables (descriptions are shown next to each one):
   - `APP_SECRET` (required) — run `openssl rand -hex 32` and paste the result. **Keep it safe and never change it**: it encrypts sensitive answers.
   - `OWNER_EMAILS` (required) — your email address. Several addresses can be separated with commas.
   - Email settings — see [email.md](email.md). You can leave them for later.
5. Deploy. The deploy command applies the database migrations and publishes the Worker.
6. Open the `https://guestle.<your-subdomain>.workers.dev` URL, sign in, and complete the checklist on the dashboard.

Every push to your repository's main branch now redeploys automatically ([Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)).

## Option B — Command line

```bash
git clone https://github.com/guestle/guestle.git
cd guestle
npm install
npx wrangler login
```

Create the database and paste the printed `database_id` into the `d1_databases` entry in `wrangler.jsonc`:

```bash
npx wrangler d1 create guestle
```

Set the required secret and your owner email:

```bash
openssl rand -hex 32 | npx wrangler secret put APP_SECRET
```

Edit `vars.OWNER_EMAILS` in `wrangler.jsonc`, then build and deploy:

```bash
npm run build
npm run deploy
```

`npm run deploy` runs `wrangler d1 migrations apply DB --remote` and then `wrangler deploy`.

## Where settings live

| Kind | Examples | Where to change it |
| --- | --- | --- |
| Event settings | name, dates, form, emails, branding | **Settings** in the app (stored in D1) |
| Variables | `OWNER_EMAILS`, `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_DAILY_LIMIT` | `vars` in `wrangler.jsonc` in your repository |
| Secrets | `APP_SECRET`, `EMAIL_API_KEY`, `GOOGLE_*`, `WEBHOOK_SECRET` | `wrangler secret put` or the dashboard |

`wrangler deploy` (and every automatic deploy after a push) resets variables to the values in `wrangler.jsonc`. A variable changed only in the dashboard is lost on the next deploy, so edit the file instead. Secrets are never touched by a deploy.

Optional secrets can be left empty. If a form insists on a value, enter `none`; Guestle treats that as not set.

## Signing in

At least one sign-in method must be configured:

- **Email link** — works as soon as an email provider is set up (see [email.md](email.md)).
- **Google** — create an OAuth client ID (type *Web application*) at <https://console.cloud.google.com/apis/credentials> with the redirect URI `https://<your-domain>/api/auth/google/callback`, then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as secrets. If the OAuth consent screen is in *Testing* mode, add your staff as test users or publish the app.

Accounts listed in `OWNER_EMAILS` are approved automatically. Everyone else appears under **Team** as *waiting for approval*.

## Custom domain

In the Cloudflare dashboard open **Workers & Pages → guestle → Settings → Domains & Routes → Add → Custom domain** and enter e.g. `tickets.example.org` (the domain must be on Cloudflare). If you use Google sign-in, add the new redirect URI to your OAuth client. Set `APP_URL` if you want emails to always use that domain.

## Setting secrets later

```bash
npx wrangler secret put EMAIL_API_KEY
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put WEBHOOK_SECRET
```

Or in the dashboard under **Settings → Variables and Secrets**.

## Upgrading

Pull the latest changes into your copy (or merge upstream), then deploy as usual. New database migrations in `migrations/` are applied by `npm run deploy`. Settings stored in the database are merged with new defaults automatically.

## Backups

D1 keeps a 7-day point-in-time history on the Free plan ([Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)). To keep your own copy:

```bash
npx wrangler d1 export guestle --remote --output backup.sql
```

The **Export** button on the Guests page downloads a CSV of all guests at any time.

## After the event

- Issue and email certificates from **Certificates**.
- Export the guest list.
- Close registration in **Settings → Registration**.
- To delete all personal data, delete the D1 database (`npx wrangler d1 delete guestle`) or the guests individually.
