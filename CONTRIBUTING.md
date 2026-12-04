# Contributing to Guestle

Thanks for helping! Guestle is used by student clubs, schools and communities to run real events, so small, careful improvements are very welcome — bug fixes, translations, docs and features alike.

- [Ground rules](#ground-rules)
- [Ways to contribute](#ways-to-contribute)
- [Development setup](#development-setup)
- [Project tour](#project-tour)
- [Making a change](#making-a-change)
- [Testing your change](#testing-your-change)
- [Pull requests](#pull-requests)
- [Common tasks](#common-tasks)
- [Code style](#code-style)

## Ground rules

1. **It must fit the Cloudflare Workers Free plan.** That means at most 10 ms of CPU per request, 50 outbound requests per request, and modest D1 reads. Anything heavier (PDF generation, image processing, big loops) belongs in the browser or in the cron-driven outbox. [docs/architecture.md](docs/architecture.md) explains the budget.
2. **No event-specific code.** If one organisation might want something differently, it's a setting (`shared/settings.ts`), not a constant.
3. **Few dependencies.** Prefer a small function over a new package, especially in the Worker.
4. **Personal data is sensitive.** Don't log answers or emails, keep sensitive answers encrypted, and keep the public endpoints from revealing who is registered.
5. **Be kind.** Assume good intent, explain your reasoning, and keep reviews about the code.

## Ways to contribute

| You want to… | Do this |
| --- | --- |
| Report a bug | Open an issue with steps to reproduce, what you expected, what happened, and your browser / phone if it's UI-related. Screenshots help. |
| Report a security problem | **Don't open an issue** — follow [SECURITY.md](SECURITY.md). |
| Suggest a feature | Open an issue first describing the problem it solves for organisers or staff. Agreeing on the approach before writing code saves everyone time. |
| Add or fix a translation | See [Translations](#translations). No other setup knowledge needed. |
| Improve the docs | Edit the Markdown in `README.md` or `docs/` and open a pull request. |
| Fix a bug or build a feature | Comment on the issue so others know you're on it, then follow the steps below. |

Look for issues labelled **good first issue**: they're small and well-scoped, a good place to start.

## Development setup

You need **Node.js 22.18 or later** and Git. No Cloudflare account is needed for local development: the Worker runs in the real Workers runtime (`workerd`) with a local D1 database.

```bash
git clone https://github.com/<your-username>/guestle.git
cd guestle
npm install
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` and set at least:

```ini
APP_SECRET=any-long-random-string-for-local-use
OWNER_EMAILS=owner@example.com
DEV_LOGIN=true
```

Then:

```bash
npm run db:migrate   # create the local D1 database
npm run dev          # http://localhost:5173
npm run seed         # optional: demo event, 64 guests, check-ins and staff requests
```

Open <http://localhost:5173/login> and use **Local development login** with `owner@example.com`. Sign in with any other address to see what a pending staff member sees.

`DEV_LOGIN` only works on `localhost`, so it can't be switched on in production by accident.

## Project tour

```
worker/                 The Cloudflare Worker (Hono)
  index.ts              Routes, CSRF check, error handling, cron handler
  routes/               public · auth · guests & check-in · admin · webhooks
  lib/                  crypto, sessions, settings, guests, outbox, QR, email providers
  emails/templates.ts   HTML emails (tickets, certificates, sign-in links)
src/                    The React app (Vite, Tailwind CSS v4, TanStack Query, React Router)
  components/ui.tsx     Buttons, inputs, cards, dialogs… built on design tokens
  pages/public/         Event page, ticket, certificate
  pages/app/            Scanner and guest list (staff)
  pages/admin/          Dashboard, emails, certificates, team, settings
shared/                 Code used by both: types, settings schema, i18n, translations
migrations/             D1 schema (SQL)
tests/                  Unit tests (Vitest)
scripts/                Demo seed, translation check, Google Forms script
```

**How a request flows:** the browser loads the static React app, which calls `/api/*`. Only those paths start the Worker (`run_worker_first` in `wrangler.jsonc`). Handlers read and write D1, and anything that sends email inserts rows into the `outbox` table. The cron trigger, or a `waitUntil` right after the request, sends those rows in small batches.

## Making a change

1. **Fork** the repository and create a branch from `main`: `git switch -c fix/scanner-offline-banner`.
2. Make your change. Keep it focused — one bug or feature per pull request.
3. If you changed user-visible text, add the Turkish translation (and any other locale) — see [Translations](#translations).
4. If you changed the database, add a migration — see [Database changes](#database-changes).
5. Run the checks and test it by hand (next section).
6. Commit with a clear message in the imperative mood, e.g. `Show who checked a guest in on the ticket page`. Explain the *why* in the body when it isn't obvious.

## Testing your change

Run everything CI runs:

```bash
npm run check    # type-check (app + Worker), translation check, unit tests
npm run build    # production build of the Worker and the app
```

Then try it in the browser. Useful tricks:

- **Emails** are printed to the `npm run dev` terminal while `EMAIL_PROVIDER` is `console` (the default). Admins can also open the HTML version from **Settings → Tickets & email → Preview**.
- **The email queue** runs every minute in production. Locally, run a production build with `npm run build && npm run preview`, then trigger the cron by hand:
  ```bash
  curl "http://localhost:4173/cdn-cgi/handler/scheduled?cron=*+*+*+*+*"
  ```
  **Emails → Send next batch now** in the admin panel does the same.
- **The scanner** needs a camera, and browsers only allow cameras on `https://` or `localhost`. On a laptop, the webcam works at `localhost`. To scan with a phone, deploy your branch as a separate test Worker with its own database ([docs/deploy.md](docs/deploy.md), using a different `name` and `database_name`). **Enter code** on the scanner works everywhere without a camera.
- **Mobile layouts:** use your browser's device toolbar; staff mostly use phones.
- **Dark mode:** switch your OS or browser to dark — every screen should stay readable.
- **The database:** `npx wrangler d1 execute DB --local --command "SELECT * FROM guests LIMIT 5"`.
- **A clean slate:** delete `.wrangler/state`, then run `npm run db:migrate` and `npm run seed` again.

Add unit tests in `tests/` for logic that can break quietly: validation, parsing, crypto, date and time-zone handling.

## Pull requests

Open the pull request against `main` and fill in:

- **What and why** — the problem, and how this solves it. Link the issue (`Fixes #123`).
- **How you tested it** — commands you ran and what you clicked through.
- **Screenshots** for UI changes (phone and desktop if the layout differs).
- **Free-plan impact** — for Worker changes: does it add outbound requests, CPU-heavy work, or D1 reads per request?

Before requesting review, check that:

- [ ] `npm run check` and `npm run build` pass
- [ ] New UI text is wrapped in `t('…')` and translated
- [ ] Database changes come with a new migration file
- [ ] New settings have defaults and validation
- [ ] No secrets, personal data or `.dev.vars` in the diff

Maintainers may suggest changes or push small fixes to your branch, and merge it once it's approved.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).

## Common tasks

### Database changes

Add a new numbered file to `migrations/` (for example `0002_add_guest_notes.sql`) — **never edit a migration that's already released**. Apply it locally with `npm run db:migrate`; production deploys apply it automatically (`npm run deploy`).

Keep migrations additive (new tables and nullable columns) so the previous Worker version keeps working during a deploy. D1 is SQLite: `ALTER TABLE … ADD COLUMN` works, while renaming or dropping columns needs a table rebuild.

### Adding a setting

1. Add the field and its default to `Settings` and `DEFAULT_SETTINGS` in `shared/settings.ts`.
2. Validate and clamp it in `sanitizeSettings` (`worker/lib/settings.ts`), and add a test in `tests/settings.test.ts`.
3. Add the control to `src/pages/admin/SettingsPage.tsx`.

Stored settings are merged with the defaults on every read, so existing installations pick up the new option without a migration.

### Adding an API endpoint

Add it to the right router in `worker/routes/`, protect it with `requireRole('staff' | 'admin' | 'owner')`, read input with `readJson` and the `str`/`normalizeEmail` helpers, and throw `HttpError` with a short `code` the UI can translate. Shared request and response types go in `shared/types.ts`.

### Adding an email provider

Add a case to `sendEmail` in `worker/lib/email.ts` and its configuration check to `emailConfigProblem`. Throw `EmailError` with `retryable: true` for rate limits and server errors, so the outbox tries again. Document it in [docs/email.md](docs/email.md).

### Translations

UI and email text is written in English and wrapped in `t('…')`; the English text itself is the key. Translations live in `shared/locales/`.

**To improve an existing language**, edit its file, e.g. `shared/locales/tr.ts`.

**To add a language**, e.g. German:

1. Copy `shared/locales/tr.ts` to `shared/locales/de.ts`, rename the export to `de`, and translate the values. Keep `{placeholders}` exactly as they are.
2. Register it in `shared/i18n.ts` (the `dictionaries` object and the `LOCALES` list) and add `'de'` to the `Locale` type in `shared/settings.ts`.
3. Run `npm run i18n:check`. It lists missing translations and mismatched placeholders.

Whenever you add a new string anywhere, add its translations in the same pull request. CI fails otherwise.

## Code style

- TypeScript in strict mode; avoid `any` and non-null assertions where a check is easy.
- Match the surrounding code: naming, comment density, and patterns used in neighbouring files.
- UI components use the semantic colour tokens (`bg-surface`, `text-muted`, `border-line`, `bg-brand` …), never raw colours, so dark mode and each organisation's brand colour keep working.
- Every user-provided value in an email template goes through `esc()`.
- Write comments for the *why*, not the *what*.
- Keep functions small and files focused; split a file before it becomes hard to navigate.

Questions? Open an issue — there are no silly questions.
